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
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk.toString(); });
  child.stderr.on('data', (chunk) => { output += chunk.toString(); });
  const baseUrl = `http://127.0.0.1:${port}`;
  await waitForServer(baseUrl);
  return { baseUrl, child, getOutput() { return output; }, stop() { if (!child.killed) child.kill('SIGTERM'); } };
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
    assert.equal(valid.status, 200);
    assert.equal(valid.headers.location, undefined);
    assert.match(valid.data, /MakerGateway Universal Remote/);
    assert.match(valid.headers['cache-control'], /no-store/);
    assert.equal(valid.headers['referrer-policy'], 'no-referrer');
    assert.match(valid.headers['set-cookie'][0], /HttpOnly/);
    assert.match(valid.headers['set-cookie'][0], /SameSite=Strict/);
    assert.ok(cookieFrom(valid));
    const invalid = await axios.get(`${server.baseUrl}/control?token=wrong`, { validateStatus: () => true });
    assert.equal(invalid.status, 401);
    assert.match(invalid.data, /ACCESSO NON AUTORIZZATO/);
  } finally { server.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('personal links reauthenticate and invalid explicit tokens never fall back to a cookie', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'control-test-'));
  const tokens = configFixture(dir);
  const server = await startServer(dir, { CONTROL_SESSION_TTL_MS: '100' });
  try {
    const url = `${server.baseUrl}/control?token=${tokens.adminToken}`;
    const request = (target, headers = {}) => axios.get(target, { headers, maxRedirects: 0, validateStatus: () => true });
    const first = await request(url);
    const firstCookie = cookieFrom(first);
    assert.equal(first.status, 200);
    assert.ok(firstCookie);

    for (const suffix of ['?token=', '?token=wrong', `?token=${tokens.adminToken}&token=wrong`, '?token[x]=value']) {
      const invalid = await request(`${server.baseUrl}/control${suffix}`, { Cookie: firstCookie });
      assert.equal(invalid.status, 401);
      assert.equal(invalid.headers['referrer-policy'], 'no-referrer');
      assert.match(invalid.headers['cache-control'], /no-store/);
      assert.equal(invalid.headers['set-cookie'], undefined);
    }

    const noCookie = await request(url);
    assert.equal(noCookie.status, 200);
    assert.ok(cookieFrom(noCookie));
    assert.notEqual(cookieFrom(noCookie), firstCookie);
    const refreshed = await request(url, { Cookie: firstCookie });
    assert.equal(refreshed.status, 200);
    assert.notEqual(cookieFrom(refreshed), firstCookie);
    assert.equal((await request(`${server.baseUrl}/api/control/buttons`, { Cookie: firstCookie })).status, 401);

    await delay(150);
    assert.equal((await request(`${server.baseUrl}/control`, { Cookie: cookieFrom(refreshed) })).status, 401);
    const afterExpiry = await request(url, { Cookie: cookieFrom(refreshed) });
    assert.equal(afterExpiry.status, 200);
    assert.equal((await request(`${server.baseUrl}/api/control/buttons`, { Cookie: cookieFrom(afterExpiry) })).status, 200);
    assert.ok(!server.getOutput().includes(tokens.adminToken));
  } finally { server.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('token revocation and disabling invalidate existing sessions and reject personal links', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'control-test-'));
  const tokens = configFixture(dir);
  const server = await startServer(dir);
  try {
    const request = (target, headers = {}) => axios.get(target, { headers, maxRedirects: 0, validateStatus: () => true });
    const url = `${server.baseUrl}/control?token=${tokens.adminToken}`;
    const login = await request(url);
    const cookie = cookieFrom(login);
    assert.equal(login.status, 200);
    const userFile = path.join(dir, 'users.json');
    const users = JSON.parse(fs.readFileSync(userFile, 'utf8'));
    const newToken = 'replacement-test-token';
    users.users[0].tokenHash = tokenHash(newToken);
    writeJson(userFile, users);
    assert.equal((await request(url, { Cookie: cookie })).status, 401);
    assert.equal((await request(`${server.baseUrl}/control`, { Cookie: cookie })).status, 401);
    assert.equal((await request(`${server.baseUrl}/api/control/buttons`, { Cookie: cookie })).status, 401);
    const execute = await axios.post(`${server.baseUrl}/api/control/execute`, { id: 'parking' }, {
      headers: { Cookie: cookie, 'X-Control-CSRF': '1' }, validateStatus: () => true
    });
    assert.equal(execute.status, 401);
    const newLogin = await request(`${server.baseUrl}/control?token=${newToken}`);
    assert.equal(newLogin.status, 200);
    users.users[0].enabled = false;
    writeJson(userFile, users);
    assert.equal((await request(`${server.baseUrl}/control?token=${newToken}`, { Cookie: cookieFrom(newLogin) })).status, 401);
    assert.equal((await request(`${server.baseUrl}/api/control/buttons`, { Cookie: cookieFrom(newLogin) })).status, 401);
  } finally { server.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('personal page and client use token-free asset and API URLs with no-referrer headers', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'control-test-'));
  const tokens = configFixture(dir);
  const server = await startServer(dir);
  try {
    const page = await axios.get(`${server.baseUrl}/control?token=${tokens.adminToken}`, { validateStatus: () => true });
    assert.equal(page.status, 200);
    assert.equal(page.headers['referrer-policy'], 'no-referrer');
    assert.ok(!page.data.includes(tokens.adminToken));
    const assetPaths = Array.from(page.data.matchAll(/(?:src|href)="([^"]+)"/g), (match) => match[1]);
    assert.deepEqual(assetPaths.sort(), ['/control-assets/app.js', '/control-assets/style.css']);
    const script = await axios.get(`${server.baseUrl}/control-assets/app.js`);
    const fetchPaths = Array.from(script.data.matchAll(/fetch\('([^']+)'/g), (match) => match[1]);
    assert.deepEqual(fetchPaths.sort(), ['/api/control/buttons', '/api/control/execute']);
    assert.ok(fetchPaths.every((item) => !item.includes('?')));
    const secure = await axios.get(`${server.baseUrl}/control?token=${tokens.adminToken}`, {
      headers: { 'X-Forwarded-Proto': 'https' }, validateStatus: () => true
    });
    assert.match(secure.headers['set-cookie'][0], /;\s*Secure/);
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
