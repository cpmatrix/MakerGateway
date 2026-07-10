module.exports = {
  port: Number(process.env.PORT) || 3000,
  dnrBaseUrl: process.env.DNR_BASE_URL || 'http://192.168.15.11/wspa',
  dnrTimeoutMs: 8000
};