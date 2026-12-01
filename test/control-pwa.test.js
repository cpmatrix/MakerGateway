const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const express = require('express');
const axios = require('axios');
const appConfig = require('../config/app.config');
const routes = require('../routes/control.routes');

const publicRoot = path.join(__dirname, '..', 'public', 'control');

test('PWA resources and activation preserve authenticated API boundaries', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'control-pwa-'));
  const previous = {
    controlControlsFilePath: appConfig.controlControlsFilePath,
    controlUsersFilePath: appConfig.controlUsersFilePath,
    controlSessionTtlMs: appConfig.controlSessionTtlMs
  };
  appConfig.controlControlsFilePath = path.join(dir, 'controls.json');
  appConfig.controlUsersFilePath = path.join(dir, 'users.json');
  const token = crypto.randomBytes(32).toString('base64url');
  const users = { users: [{
    id: 'TESTUSER', name: 'Utente PWA', enabled: true,
    tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
    allowedControls: []
  }] };
  await fs.writeFile(appConfig.controlControlsFilePath, '{"controls":[]}');
  await fs.writeFile(appConfig.controlUsersFilePath, JSON.stringify(users));
  const app = express();
  app.use(routes);
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    Object.assign(appConfig, previous);
    await fs.rm(dir, { recursive: true, force: true });
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const client = axios.create({ baseURL: origin, validateStatus: () => true, maxRedirects: 0 });
  const csrf = { 'X-Control-CSRF': '1', Origin: origin };
  const link = `${origin}/control?token=${token}`;
  let cookie;

  await t.test('public shell and manifest expose no private data; icons have the required PNG dimensions', async () => {
    const shell = await client.get('/control');
    assert.equal(shell.status, 200);
    assert.match(shell.headers['cache-control'], /no-store/);
    assert.equal(shell.headers['referrer-policy'], 'no-referrer');
    assert.ok(!shell.data.includes(token) && !shell.data.includes('Utente PWA'));
    for (const reference of ['apple-touch-icon', 'apple-mobile-web-app-capable', 'apple-mobile-web-app-title', 'apple-mobile-web-app-status-bar-style', '/control/manifest.webmanifest']) {
      assert.ok(shell.data.includes(reference));
    }
    const manifest = await client.get('/control/manifest.webmanifest');
    assert.equal(manifest.status, 200);
    assert.match(manifest.headers['content-type'], /application\/manifest\+json/);
    assert.equal(manifest.data.start_url, '/control');
    assert.equal(manifest.data.scope, '/control');
    assert.equal(manifest.data.display, 'standalone');
    for (const size of [180, 192, 512]) {
      const icon = await client.get(`/control/icons/icon-${size}.png`, { responseType: 'arraybuffer' });
      assert.equal(icon.status, 200);
      assert.match(icon.headers['content-type'], /image\/png/);
      assert.equal(icon.data.readUInt32BE(16), size);
      assert.equal(icon.data.readUInt32BE(20), size);
    }
    const sw = await client.get('/control/sw.js');
    assert.equal(sw.headers['service-worker-allowed'], '/control');
    assert.equal(sw.headers['cache-control'], 'no-cache');
    assert.equal((await client.get('/api/control/buttons')).status, 401);
  });

  await t.test('activation rejects CSRF, foreign origins, malformed links and invalid tokens', async () => {
    assert.equal((await client.post('/control/activate', { link })).status, 403);
    assert.equal((await client.post('/control/activate', { link }, { headers: { ...csrf, Origin: 'https://other.example' } })).status, 403);
    for (const invalid of ['not-a-link', 'javascript:alert(1)', `https://other.example/control?token=${token}`, `${origin}/api/health?token=${token}`, `${link}&token=duplicate`, `${link}&url=http://other.example`, `${link}#fragment`]) {
      const result = await client.post('/control/activate', { link: invalid }, { headers: csrf });
      assert.equal(result.status, 400);
      assert.ok(!JSON.stringify(result.data).includes(token));
    }
    const invalid = await client.post('/control/activate', { link: `${origin}/control?token=invalid` }, { headers: csrf });
    assert.equal(invalid.status, 401);
    assert.equal(invalid.headers['set-cookie'], undefined);
  });

  await t.test('activation creates a session without navigation or token reflection', async () => {
    const result = await client.post('/control/activate', { link }, { headers: csrf });
    assert.equal(result.status, 200);
    assert.deepEqual(result.data, { success: true });
    assert.match(result.headers['cache-control'], /no-store/);
    const setCookie = result.headers['set-cookie'][0];
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Strict/);
    cookie = setCookie.split(';')[0];
    const buttons = await client.get('/api/control/buttons', { headers: { Cookie: cookie } });
    assert.equal(buttons.status, 200);
    assert.equal(buttons.data.user.name, 'Utente PWA');
    assert.match(buttons.headers['cache-control'], /no-store/);
  });

  await t.test('forwarded HTTPS sets Secure cookies and accepts only the external same origin', async () => {
    const externalOrigin = origin.replace('http:', 'https:');
    const headers = { 'X-Control-CSRF': '1', Origin: externalOrigin, 'X-Forwarded-Proto': 'https' };
    const activated = await client.post('/control/activate', { link: `${externalOrigin}/control?token=${token}` }, { headers });
    assert.equal(activated.status, 200);
    assert.match(activated.headers['set-cookie'][0], /;\s*Secure/);
    const legacy = await client.get(`/control?token=${token}`, { headers: { 'X-Forwarded-Proto': 'https' } });
    assert.equal(legacy.status, 302);
    assert.equal(legacy.headers.location, '/control');
    assert.match(legacy.headers['set-cookie'][0], /;\s*Secure/);
  });

  await t.test('expired sessions show the shell but cannot read or execute commands', async () => {
    appConfig.controlSessionTtlMs = 20;
    const result = await client.post('/control/activate', { link }, { headers: csrf });
    appConfig.controlSessionTtlMs = previous.controlSessionTtlMs;
    const expiredCookie = result.headers['set-cookie'][0].split(';')[0];
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal((await client.get('/control', { headers: { Cookie: expiredCookie } })).status, 200);
    assert.equal((await client.get('/api/control/buttons', { headers: { Cookie: expiredCookie } })).status, 401);
    assert.equal((await client.post('/api/control/execute', { id: 'does-not-exist' }, { headers: { ...csrf, Cookie: expiredCookie } })).status, 401);
  });

  await t.test('disabling a user revokes the active session and prevents reactivation', async () => {
    users.users[0].enabled = false;
    await fs.writeFile(appConfig.controlUsersFilePath, JSON.stringify(users));
    assert.equal((await client.get('/api/control/buttons', { headers: { Cookie: cookie } })).status, 401);
    assert.equal((await client.post('/control/activate', { link }, { headers: csrf })).status, 401);
  });
});

async function workerFixture() {
  const handlers = {};
  const stored = new Map();
  const deleted = [];
  const precached = [];
  const cache = {
    async addAll(requests) {
      for (const request of requests) {
        precached.push(request);
        const url = new URL(request.url);
        stored.set(url.pathname, new Response(url.pathname === '/control/offline.html' ? 'MakerGateway non raggiungibile. Verificare la connessione di rete.' : 'public asset'));
      }
    },
    async put(key, response) { stored.set(key, response); },
    async match(key) { return stored.get(key)?.clone(); }
  };
  const origin = 'https://gateway.example.com';
  const network = { calls: [], offline: false };
  const context = vm.createContext({
    URL, Response,
    Request: class extends Request {
      constructor(url, options) { super(new URL(url, origin), options); }
    },
    self: {
      location: { origin },
      addEventListener(name, callback) { handlers[name] = callback; },
      async skipWaiting() {},
      clients: { async claim() {} }
    },
    caches: {
      async open() { return cache; },
      async keys() { return ['unrelated-cache', 'makergateway-control-static-old']; },
      async delete(key) { deleted.push(key); }
    },
    async fetch(request) {
      network.calls.push(request);
      if (network.offline) throw new Error('offline');
      return new Response('network response');
    }
  });
  vm.runInContext(await fs.readFile(path.join(publicRoot, 'sw.js'), 'utf8'), context);
  await new Promise((resolve, reject) => handlers.install({ waitUntil: (promise) => promise.then(resolve, reject) }));
  function intercept(pathname, { method = 'GET', mode = 'cors' } = {}) {
    let response;
    handlers.fetch({
      request: { url: `${origin}${pathname}`, method, mode },
      respondWith(promise) { response = promise; }
    });
    return response;
  }
  return { handlers, stored, deleted, precached, network, intercept };
}

test('service worker caches only public static assets and never intercepts APIs, activation or tokens', async () => {
  const worker = await workerFixture();
  assert.ok(worker.precached.length > 0);
  for (const request of worker.precached) {
    assert.match(new URL(request.url).pathname, /^\/control\/.+\.(css|js|webmanifest|png|html)$/);
    assert.equal(request.credentials, 'omit');
    assert.equal(new URL(request.url).search, '');
  }
  for (const [pathname, options] of [
    ['/api/control/buttons'], ['/api/control/execute', { method: 'POST' }],
    ['/control/activate', { method: 'POST' }], ['/control?token=DEMO', { mode: 'navigate' }],
    ['/control/app.js?token=DEMO'], ['/api/open_parking_barrier', { mode: 'navigate' }]
  ]) {
    assert.equal(worker.intercept(pathname, options), undefined);
  }
  const before = [...worker.stored.keys()];
  assert.equal(await (await worker.intercept('/control', { mode: 'navigate' })).text(), 'network response');
  assert.deepEqual([...worker.stored.keys()], before);
  worker.network.offline = true;
  assert.match(await (await worker.intercept('/control', { mode: 'navigate' })).text(), /MakerGateway non raggiungibile/);
  assert.deepEqual([...worker.stored.keys()], before);
});

test('static assets prefer the network, fall back offline and worker updates only remove their own caches', async () => {
  const worker = await workerFixture();
  assert.equal(await (await worker.intercept('/control/app.js')).text(), 'network response');
  worker.network.offline = true;
  assert.equal(await (await worker.intercept('/control/app.js')).text(), 'network response');
  await new Promise((resolve, reject) => worker.handlers.activate({ waitUntil: (promise) => promise.then(resolve, reject) }));
  assert.deepEqual(worker.deleted, ['makergateway-control-static-old']);
});

async function installUiFixture({ standalone = false, ios = false } = {}) {
  const elements = new Map();
  const events = {};
  const workerEvents = {};
  let reloaded = false;
  for (const id of ['installApp', 'installHelp', 'updateApp', 'activateApp']) {
    elements.set(id, {
      hidden: true, disabled: false, textContent: '', handlers: {},
      addEventListener(name, callback) { this.handlers[name] = callback; }
    });
  }
  const context = vm.createContext({
    document: {
      getElementById: (id) => elements.get(id),
      querySelector: () => null
    },
    navigator: {
      userAgent: ios ? 'iPhone Safari' : 'Android Chrome',
      standalone,
      serviceWorker: {
        controller: null,
        addEventListener(name, callback) { workerEvents[name] = callback; },
        async register(url, options) {
          assert.equal(url, '/control/sw.js');
          assert.equal(options.scope, '/control');
          assert.equal(options.updateViaCache, 'none');
        }
      }
    },
    window: {
      isSecureContext: true,
      location: { reload() { reloaded = true; } },
      matchMedia: () => ({ matches: standalone, addEventListener() {} }),
      addEventListener(name, callback) { events[name] = callback; }
    }
  });
  vm.runInContext(await fs.readFile(path.join(publicRoot, 'pwa.js'), 'utf8'), context);
  return { elements, events, workerEvents, wasReloaded: () => reloaded };
}

test('installation is opt-in, uses beforeinstallprompt, provides iPhone instructions and hides in standalone', async () => {
  const ui = await installUiFixture({ ios: true });
  const install = ui.elements.get('installApp');
  const help = ui.elements.get('installHelp');
  assert.equal(install.hidden, false);
  assert.equal(help.hidden, true);
  await install.handlers.click();
  assert.equal(help.hidden, false);
  assert.match(help.textContent, /Safari.*Condividi.*Aggiungi alla schermata Home.*Conferma/);
  let prompts = 0;
  let prevented = false;
  ui.events.beforeinstallprompt({
    preventDefault() { prevented = true; },
    async prompt() { prompts += 1; },
    userChoice: Promise.resolve({ outcome: 'dismissed' })
  });
  assert.equal(prevented, true);
  assert.equal(prompts, 0);
  await install.handlers.click();
  assert.equal(prompts, 1);
  const standalone = await installUiFixture({ standalone: true });
  assert.equal(standalone.elements.get('installApp').hidden, true);
  assert.equal(standalone.elements.get('installHelp').hidden, true);
});

test('worker changes announce updates without auto reload and activation cannot be interrupted by update', async () => {
  const ui = await installUiFixture();
  ui.workerEvents.controllerchange();
  assert.equal(ui.elements.get('updateApp').hidden, true);
  ui.workerEvents.controllerchange();
  assert.equal(ui.elements.get('updateApp').hidden, false);
  assert.equal(ui.wasReloaded(), false);
  ui.elements.get('activateApp').disabled = true;
  ui.elements.get('updateApp').handlers.click();
  assert.equal(ui.wasReloaded(), false);
  ui.elements.get('activateApp').disabled = false;
  ui.elements.get('updateApp').handlers.click();
  assert.equal(ui.wasReloaded(), true);
});
