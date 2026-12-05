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
    'Pragma': 'no-cache',
    'Expires': '0'
  });
}

function unauthorized(res) {
  preventCache(res);
  res.status(401).send(`<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ACCESSO NON AUTORIZZATO</title><body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#1f2328;color:#fff;font-family:sans-serif"><h1>ACCESSO NON AUTORIZZATO</h1></body></html>`);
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
    const forwardedHttps = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
    const protocol = forwardedHttps ? 'https' : req.protocol;
    const host = `${protocol}://${req.get('host')}`;
    return origin === host;
  } catch (_) {
    return false;
  }
}

router.get('/control', async (req, res) => {
  preventCache(res);
  const config = await control.loadConfig();
  if (!config) return unauthorized(res);

  if (Object.prototype.hasOwnProperty.call(req.query, 'token')) {
    if (typeof req.query.token !== 'string' || !req.query.token) return unauthorized(res);
    const user = control.findUser(config, req.query.token);
    if (!user) return unauthorized(res);
    control.deleteSession(req);
    const session = control.createSession(user);
    res.cookie('control_session', session.id, cookieOptions(req, session.expiresAt));
    return res.sendFile(path.join(__dirname, '..', 'public', 'control', 'index.html'));
  }

  const authenticated = control.findSessionUser(req, config);
  if (!authenticated) return unauthorized(res);

  res.sendFile(path.join(__dirname, '..', 'public', 'control', 'index.html'));
});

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
