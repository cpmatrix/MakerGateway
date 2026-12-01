const path = require('path');
const express = require('express');
const crypto = require('crypto');
const appConfig = require('../config/app.config');
const control = require('../services/control.service');

const router = express.Router();

function preventCache(res) {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Pragma': 'no-cache',
    'Expires': '0'
  });
}

function unauthorized(res) {
  preventCache(res);
  res.status(401).sendFile(path.join(__dirname, '..', 'public', 'control', 'index.html'));
}

function requestOrigin(req) {
  const forwardedHttps = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
  return `${forwardedHttps ? 'https' : req.protocol}://${req.get('host')}`;
}

function cookieOptions(req, expires) {
  const forwardedHttps = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
  return {
    httpOnly: true,
    sameSite: 'strict',
    secure: req.secure || forwardedHttps,
    path: '/',
    expires: new Date(expires)
  };
}

function csrfValid(req) {
  if (!['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) return true;
  if (req.headers['x-control-csrf'] !== '1') return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return origin === requestOrigin(req);
  } catch (_) {
    return false;
  }
}

router.get('/control', async (req, res) => {
  preventCache(res);

  if (Object.prototype.hasOwnProperty.call(req.query, 'token')) {
    const config = await control.loadConfig();
    if (!config || typeof req.query.token !== 'string' || !req.query.token) return unauthorized(res);
    const user = control.findUser(config, req.query.token);
    if (!user) return unauthorized(res);
    const session = control.createSession(user);
    res.cookie('control_session', session.id, cookieOptions(req, session.expiresAt));
    return res.redirect(302, '/control');
  }

  res.sendFile(path.join(__dirname, '..', 'public', 'control', 'index.html'));
});

router.post('/control/activate', express.json({ limit: '8kb' }), async (req, res) => {
  preventCache(res);
  if (!csrfValid(req)) return res.status(403).json({ success: false, message: 'Richiesta non autorizzata' });
  let token;
  try {
    const link = new URL(req.body && req.body.link);
    if (link.origin !== requestOrigin(req) || link.pathname !== '/control' ||
        link.username || link.password || link.hash ||
        link.searchParams.getAll('token').length !== 1 ||
        [...link.searchParams.keys()].some((key) => key !== 'token')) {
      throw new Error('Invalid personal link');
    }
    token = link.searchParams.get('token');
    if (!token) throw new Error('Missing token');
  } catch (_) {
    return res.status(400).json({ success: false, message: 'Inserisci un link personale valido per questo portale.' });
  }
  const config = await control.loadConfig();
  if (!config) return res.status(500).json({ success: false, message: 'Configurazione non disponibile' });
  const user = control.findUser(config, token);
  if (!user) return res.status(401).json({ success: false, message: 'ACCESSO NON AUTORIZZATO' });
  control.deleteSession(req);
  const session = control.createSession(user);
  res.cookie('control_session', session.id, cookieOptions(req, session.expiresAt));
  return res.json({ success: true });
});

router.use('/control', express.static(path.join(__dirname, '..', 'public', 'control'), {
  index: false,
  maxAge: 0,
  setHeaders(res, filePath) {
    res.set({ 'Cache-Control': 'no-cache', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' });
    if (filePath.endsWith(`${path.sep}sw.js`)) res.set('Service-Worker-Allowed', '/control');
    if (filePath.endsWith('.webmanifest')) res.type('application/manifest+json');
    if (filePath.endsWith('.html')) preventCache(res);
  }
}));

router.use('/public/control', express.static(path.join(__dirname, '..', 'public', 'control'), {
  maxAge: 0,
  setHeaders(res) { preventCache(res); }
}));
router.use('/control-assets', express.static(path.join(__dirname, '..', 'public', 'control'), {
  maxAge: 0,
  setHeaders(res) { preventCache(res); }
}));

router.get('/api/control/buttons', async (req, res) => {
  preventCache(res);
  const config = await control.loadConfig();
  if (!config) return res.status(500).json({ success: false, message: 'Configurazione non disponibile' });
  const authenticated = control.findSessionUser(req, config);
  if (!authenticated) return res.status(401).json({ success: false, message: 'ACCESSO NON AUTORIZZATO' });
  res.json({ success: true, user: { name: authenticated.user.name }, controls: control.publicControls(config, authenticated.user) });
});

router.post('/api/control/execute', express.json({ limit: '64kb' }), async (req, res) => {
  preventCache(res);
  if (!csrfValid(req)) return res.status(403).json({ success: false, message: 'Richiesta non autorizzata' });
  const config = await control.loadConfig();
  if (!config) return res.status(500).json({ success: false, message: 'Configurazione non disponibile' });
  const authenticated = control.findSessionUser(req, config);
  if (!authenticated) return res.status(401).json({ success: false, message: 'ACCESSO NON AUTORIZZATO' });

  const id = req.body && typeof req.body.id === 'string' ? req.body.id : null;
  if (!id) return res.status(400).json({ success: false, message: 'Parametro id mancante' });
  const controlItem = config.controls.controls.find((item) => item.id === id);
  if (!controlItem) return res.status(404).json({ success: false, id, message: 'Comando inesistente' });
  if (!controlItem.enabled) return res.status(403).json({ success: false, id, message: 'Comando disabilitato' });
  if (!control.isAllowed(authenticated.user, controlItem)) return res.status(403).json({ success: false, id, message: 'Comando non autorizzato' });
  if (!control.rateLimitAllowed(authenticated.user.id, id)) return res.status(429).json({ success: false, id, message: 'Richieste troppo frequenti' });
  if (control.running.has(id)) return res.status(409).json({ success: false, id, message: 'Comando già in esecuzione' });

  control.running.set(id, true);
  const started = Date.now();
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip;
  try {
    await control.executeControl(controlItem);
    const duration = Date.now() - started;
    control.logControl(authenticated.user.id, id, ip, 'success', duration, null);
    return res.status(200).json({ success: true, id, message: controlItem.successMessage });
  } catch (error) {
    const duration = Date.now() - started;
    let status = 500;
    let errorCode = 'INTERNAL';
    if (error.code === 'ECONNABORTED') {
      status = 504;
      errorCode = 'TIMEOUT';
    } else if (error.response) {
      status = 502;
      errorCode = 'REMOTE_HTTP_ERROR';
    } else if (error.code && String(error.code).startsWith('ENOTFOUND')) {
      status = 502;
      errorCode = 'REMOTE_CONNECTION_ERROR';
    }
    control.logControl(authenticated.user.id, id, ip, 'error', duration, errorCode);
    return res.status(status).json({ success: false, id, message: controlItem.errorMessage });
  } finally {
    control.running.delete(id);
  }
});

module.exports = router;
