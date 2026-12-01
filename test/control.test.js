const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const axios = require('axios');

const serverPath = require.resolve('../server');

function delay(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

async function waitForServer(url) {
  for (let i = 0; i < 30; i += 1) {
    try { await axios.get(`${url}/api/health`, { timeout: 500 }); return; } catch (_) { await delay(100); }
  }
  throw new Error('server did not start');
}

async function startServer(configDir, overrides = {}) {
  const port = 3200 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      PORT: String(port),
      CONTROL_CONTROLS_FILE_PATH: path.join(configDir, 'controls.json'),
      CONTROL_USERS_FILE_PATH: path.join(configDir, 'users.json'),
      ...overrides
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  await waitForServer(baseUrl);
  return { baseUrl, child, stop() { if (!child.killed) child.kill('SIGTERM'); } };
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, JSON.stringify(value), 'utf8');
}

function cookieFrom(response) {
  const setCookie = response.headers['set-cookie'];
  return setCookie ? setCookie[0].split(';')[0] : null;
}

function tokenHash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function configFixture(dir, options = {}) {
  const controls = {
    controls: [
      {
        id: 'parking', label: 'Parking', description: 'Apri', icon: 'car', enabled: options.disabledParking ? false : true,
        order: 10, type: 'internal', action: 'openParkingBarrier', timeout: 500,
        successMessage: 'Sbarra aperta', errorMessage: 'Errore apertura'
      },
      {
        id: 'remote', label: 'Remoto', description: 'Test', icon: 'door', enabled: options.disabledRemote ? false : true,
        order: 20, type: 'http', method: 'GET', url: options.remoteUrl || 'http://127.0.0.1:1/command',
        headers: {}, body: null, timeout: options.timeout || 500,
        successMessage: 'Remoto aperto', errorMessage: 'Errore remoto'
      }
    ]
  };
  const adminToken = 'admin-token-for-tests';
  const receptionToken = 'reception-token-for-tests';
  const users = {
    users: [
      { id: 'admin', name: 'Admin', enabled: options.disabledAdmin ? false : true, tokenHash: tokenHash(adminToken), allowedControls: ['*'] },
      { id: 'reception', name: 'Reception', enabled: true, tokenHash: tokenHash(receptionToken), allowedControls: ['parking'] }
    ]
  };
  writeJson(path.join(dir, 'controls.json'), controls);
  writeJson(path.join(dir, 'users.json'), users);
  return { adminToken, receptionToken };
}

async function remoteServer(statusCode, delayMs = 0) {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push({ method: req.method, url: req.url });
    setTimeout(() => { res.writeHead(statusCode, { 'Content-Type': 'text/plain' }); res.end(statusCode < 300 ? 'ok' : 'error'); }, delayMs);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    requests,
    url: `http://127.0.0.1:${server.address().port}/command`,
    async stop() { await new Promise((resolve) => server.close(resolve)); }
  };
}

test('valid and invalid control tokens create or reject sessions', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'control-test-'));
  const tokens = configFixture(dir);
  const server = await startServer(dir, { PARKING_SKIP_OPEN_BARRIER: 'true' });
  try {
    const valid = await axios.get(`${server.baseUrl}/control?token=${tokens.adminToken}`, { maxRedirects: 0, validateStatus: () => true });
    assert.equal(valid.status, 302);
    assert.ok(cookieFrom(valid));
    const invalid = await axios.get(`${server.baseUrl}/control?token=wrong`, { validateStatus: () => true });
    assert.equal(invalid.status, 401);
    assert.match(invalid.data, /ACCESSO NON AUTORIZZATO/);
  } finally { server.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('authorized controls, wildcard, revocation and CSRF are enforced', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'control-test-'));
  const tokens = configFixture(dir);
  const remote = await remoteServer(200);
  writeJson(path.join(dir, 'controls.json'), {
    controls: [
      { id: 'parking', label: 'Parking', description: 'Apri', enabled: true, order: 10, type: 'internal', action: 'openParkingBarrier', timeout: 500, successMessage: 'Sbarra aperta', errorMessage: 'Errore' },
      { id: 'remote', label: 'Remote', description: 'Test', enabled: true, order: 20, type: 'http', method: 'GET', url: remote.url, headers: {}, timeout: 500, successMessage: 'OK', errorMessage: 'Errore remoto' }
    ]
  });
  const server = await startServer(dir, { PARKING_SKIP_OPEN_BARRIER: 'true', PARKING_BARRIER_URL: remote.url });
  try {
    const adminLogin = await axios.get(`${server.baseUrl}/control?token=${tokens.adminToken}`, { maxRedirects: 0, validateStatus: () => true });
    const cookie = cookieFrom(adminLogin);
    const receptionLogin = await axios.get(`${server.baseUrl}/control?token=${tokens.receptionToken}`, { maxRedirects: 0, validateStatus: () => true });
    const receptionCookie = cookieFrom(receptionLogin);

    const buttons = await axios.get(`${server.baseUrl}/api/control/buttons`, { headers: { Cookie: receptionCookie }, validateStatus: () => true });
    assert.deepEqual(buttons.data.controls.map((item) => item.id), ['parking']);

    const csrf = await axios.post(`${server.baseUrl}/api/control/execute`, { id: 'parking' }, { headers: { Cookie: cookie }, validateStatus: () => true });
    assert.equal(csrf.status, 403);

    const allowed = await axios.post(`${server.baseUrl}/api/control/execute`, { id: 'parking' }, { headers: { Cookie: cookie, 'X-Control-CSRF': '1' }, validateStatus: () => true });
    assert.equal(allowed.status, 200);
    assert.equal(allowed.data.success, true);

    const unauthorized = await axios.post(`${server.baseUrl}/api/control/execute`, { id: 'remote' }, { headers: { Cookie: receptionCookie, 'X-Control-CSRF': '1' }, validateStatus: () => true });
    assert.equal(unauthorized.status, 403);

    const users = JSON.parse(fs.readFileSync(path.join(dir, 'users.json'), 'utf8'));
    users.users[0].allowedControls = ['parking'];
    writeJson(path.join(dir, 'users.json'), users);
    const revoked = await axios.post(`${server.baseUrl}/api/control/execute`, { id: 'remote' }, { headers: { Cookie: cookie, 'X-Control-CSRF': '1' }, validateStatus: () => true });
    assert.equal(revoked.status, 403);
  } finally { await server.stop(); await remote.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('disabled control, nonexistent command, remote timeout and invalid config return proper responses', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'control-test-'));
  const tokens = configFixture(dir, { disabledParking: false, disabledRemote: true });
  const remote = await remoteServer(200, 300);
  const controls = JSON.parse(fs.readFileSync(path.join(dir, 'controls.json'), 'utf8'));
  controls.controls[1].enabled = false;
  controls.controls[1].url = remote.url;
  controls.controls[1].timeout = 100;
  writeJson(path.join(dir, 'controls.json'), controls);
  const server = await startServer(dir);
  try {
    const login = await axios.get(`${server.baseUrl}/control?token=${tokens.adminToken}`, { maxRedirects: 0, validateStatus: () => true });
    const cookie = cookieFrom(login);
    const missing = await axios.post(`${server.baseUrl}/api/control/execute`, { id: 'missing' }, { headers: { Cookie: cookie, 'X-Control-CSRF': '1' }, validateStatus: () => true });
    assert.equal(missing.status, 404);
    const disabled = await axios.post(`${server.baseUrl}/api/control/execute`, { id: 'remote' }, { headers: { Cookie: cookie, 'X-Control-CSRF': '1' }, validateStatus: () => true });
    assert.equal(disabled.status, 403);

    controls.controls[1].enabled = true;
    writeJson(path.join(dir, 'controls.json'), controls);
    const timedOut = await axios.post(`${server.baseUrl}/api/control/execute`, { id: 'remote' }, { headers: { Cookie: cookie, 'X-Control-CSRF': '1' }, validateStatus: () => true });
    assert.equal(timedOut.status, 504);

    fs.writeFileSync(path.join(dir, 'controls.json'), '{invalid', 'utf8');
    const invalid = await axios.get(`${server.baseUrl}/api/control/buttons`, { headers: { Cookie: cookie }, validateStatus: () => true });
    assert.equal(invalid.status, 500);
  } finally { await server.stop(); await remote.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});
