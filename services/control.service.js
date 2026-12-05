const fs = require('fs/promises');
const crypto = require('crypto');
const axios = require('axios');
const appConfig = require('../config/app.config');
const { openParkingBarrier } = require('./parking.service');

const sessions = new Map();
const running = new Map();
const rateWindows = new Map();
const internalActions = Object.freeze({
  openParkingBarrier
});

function parseCookie(header) {
  const cookies = {};
  for (const part of (header || '').split(';')) {
    const index = part.indexOf('=');
    if (index > -1) cookies[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return cookies;
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

async function loadJson(filePath) {
  try {
    const text = await fs.readFile(filePath, 'utf8');
    return JSON.parse(text);
  } catch (error) {
    console.error(`Control configuration error: unable to read/parse ${filePath}`);
    return null;
  }
}

function validateControls(config) {
  if (!config || !Array.isArray(config.controls)) return null;
  const ids = new Set();
  for (const control of config.controls) {
    if (!control.id || !control.label || typeof control.enabled !== 'boolean' ||
        typeof control.order !== 'number' || !['internal', 'http'].includes(control.type)) return null;
    if (ids.has(control.id)) return null;
    ids.add(control.id);
    if (typeof control.timeout !== 'number' || control.timeout < 100 || control.timeout > 600000) return null;
    if (!control.successMessage || !control.errorMessage) return null;
    if (control.type === 'internal' && !Object.prototype.hasOwnProperty.call(internalActions, control.action)) return null;
    if (control.type === 'http') {
      if (!['GET', 'POST', 'PUT', 'DELETE'].includes(String(control.method || '').toUpperCase())) return null;
      if (control.headers != null && (typeof control.headers !== 'object' || Array.isArray(control.headers))) return null;
      if (control.auth != null) {
        if (!['basic', 'bearer'].includes(control.auth.type)) return null;
        if (control.auth.type === 'basic' &&
            (!control.auth.usernameEnv || !control.auth.passwordEnv)) return null;
        if (control.auth.type === 'bearer' && !control.auth.tokenEnv) return null;
      }
      let url = resolveEnvString(control.url || '');
      try {
        const parsed = new URL(url);
        if (!['http:', 'https:'].includes(parsed.protocol)) return null;
      } catch (_) { return null; }
    }
  }
  return config;
}

function validateUsers(config, controlsConfig) {
  if (!config || !Array.isArray(config.users) || !controlsConfig) return null;
  const ids = new Set();
  const controlIds = new Set(controlsConfig.controls.map((control) => control.id));
  for (const user of config.users) {
    if (!user.id || !user.name || typeof user.enabled !== 'boolean' ||
        !/^[a-f0-9]{64}$/i.test(user.tokenHash || '') ||
        !Array.isArray(user.allowedControls)) return null;
    if (ids.has(user.id)) return null;
    ids.add(user.id);
    for (const allowed of user.allowedControls) {
      if (allowed !== '*' && !controlIds.has(allowed)) return null;
    }
  }
  return config;
}

async function loadConfig() {
  const controls = validateControls(await loadJson(appConfig.controlControlsFilePath));
  const users = validateUsers(await loadJson(appConfig.controlUsersFilePath), controls);
  if (!controls || !users) return null;
  return { controls, users };
}

function findUser(config, token) {
  const suppliedHash = hashToken(token);
  return config.users.users.find((user) => user.enabled && safeEqualHex(suppliedHash, user.tokenHash));
}

function createSession(user) {
  const id = crypto.randomBytes(32).toString('base64url');
  const expiresAt = Date.now() + appConfig.controlSessionTtlMs;
  sessions.set(id, { userId: user.id, tokenHash: user.tokenHash, expiresAt });
  return { id, expiresAt };
}

function getSession(req) {
  const cookies = parseCookie(req.headers.cookie);
  const id = cookies.control_session;
  if (!id) return null;
  const session = sessions.get(id);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(id);
    return null;
  }
  return { id, ...session };
}

function deleteSession(req) {
  const cookies = parseCookie(req.headers.cookie);
  if (cookies.control_session) sessions.delete(cookies.control_session);
}

function findSessionUser(req, config) {
  const session = getSession(req);
  if (!session) return null;
  const user = config.users.users.find((candidate) => candidate.id === session.userId);
  if (!user || !user.enabled || !safeEqualHex(user.tokenHash, session.tokenHash)) {
    sessions.delete(session.id);
    return null;
  }
  return { user, session };
}

function resolveEnvString(value) {
  if (typeof value !== 'string') return value;
  return value.replace(/\$\{([A-Z0-9_]+)\}/g, (_, name) => process.env[name] || '');
}

function isAllowed(user, control) {
  return user.allowedControls.includes('*') || user.allowedControls.includes(control.id);
}

function publicControls(config, user) {
  return config.controls.controls
    .filter((control) => control.enabled && isAllowed(user, control))
    .sort((a, b) => a.order - b.order)
    .map(({ id, label, description = '', icon = 'command', order }) => ({ id, label, description, icon, order }));
}

function rateLimitAllowed(userId, controlId) {
  const key = `${userId}:${controlId}`;
  const now = Date.now();
  const window = rateWindows.get(key) || [];
  const recent = window.filter((timestamp) => now - timestamp < 60000);
  if (recent.length >= 10) {
    rateWindows.set(key, recent);
    return false;
  }
  recent.push(now);
  rateWindows.set(key, recent);
  return true;
}

async function executeControl(control) {
  if (control.type === 'internal') {
    await internalActions[control.action]();
    return;
  }
  const method = control.method.toUpperCase();
  let url = resolveEnvString(control.url);
  const headers = {};
  for (const [name, value] of Object.entries(control.headers || {})) {
    headers[name] = resolveEnvString(value);
  }
  if (control.auth) {
    if (control.auth.type === 'basic') {
      const username = control.auth.usernameEnv ? (process.env[control.auth.usernameEnv] || '') : '';
      const password = control.auth.passwordEnv ? (process.env[control.auth.passwordEnv] || '') : '';
      headers.Authorization = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
    } else if (control.auth.type === 'bearer') {
      const token = control.auth.tokenEnv ? (process.env[control.auth.tokenEnv] || '') : '';
      headers.Authorization = `Bearer ${token}`;
    }
  }
  let data = control.body == null ? undefined : control.body;
  if (typeof data === 'string') data = resolveEnvString(data);
  await axios.request({
    method,
    url,
    headers,
    data,
    timeout: control.timeout,
    maxRedirects: 0,
    validateStatus: (status) => status >= 200 && status < 300
  });
}

function logControl(userId, controlId, ip, result, durationMs, errorCode) {
  console.log(JSON.stringify({
    type: 'control',
    timestamp: new Date().toISOString(),
    userId: userId || null,
    controlId: controlId || null,
    ip,
    result,
    durationMs,
    error: errorCode || null
  }));
}

module.exports = {
  sessions,
  running,
  parseCookie,
  hashToken,
  loadConfig,
  findUser,
  createSession,
  getSession,
  deleteSession,
  findSessionUser,
  isAllowed,
  publicControls,
  rateLimitAllowed,
  executeControl,
  logControl
};
