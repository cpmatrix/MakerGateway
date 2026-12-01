const path = require('path');

module.exports = {
  port: Number(process.env.PORT) || 3000,
  dnrBaseUrl: process.env.DNR_BASE_URL || 'http://192.168.15.11/wspa',
  dnrTimeoutMs: 8000,
  parkingValidCode: process.env.PARKING_VALID_CODE || '4444',
  parkingCacheFilePath: process.env.PARKING_CACHE_FILE_PATH || path.join(process.cwd(), 'cache_sync.txt'),
  parkingBarrierUrl: process.env.PARKING_BARRIER_URL || 'http://antonio:68nbEv6gxTzaST0h@192.168.200.113/cgi-bin/ConfigManApp.com?key=F_LOCK&code=954621456',
  parkingTimeoutMs: Number(process.env.PARKING_TIMEOUT_MS) || 8000,
  controlSessionTtlMs: Number(process.env.CONTROL_SESSION_TTL_MS) || 3600000,
  controlControlsFilePath: process.env.CONTROL_CONTROLS_FILE_PATH || path.join(process.cwd(), 'config', 'controls.json'),
  controlUsersFilePath: process.env.CONTROL_USERS_FILE_PATH || path.join(process.cwd(), 'config', 'control_users.json')
};