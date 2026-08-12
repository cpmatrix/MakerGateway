const fs = require('fs/promises');
const axios = require('axios');

const appConfig = require('../config/app.config');

async function verifyParkingCode(code) {
  console.log(`Parking code received: ${code}`);

  const isValid = await verifyCode(code);

  console.log(`Parking code verification result: ${isValid}`);

  if (!isValid) {
    return false;
  }

  console.log('Sending barrier open command');

  const barrierOpened = await openBarrier();

  console.log(`Barrier open command result: ${barrierOpened}`);

  if (!barrierOpened) {
    throw new Error('Barrier open command failed');
  }

  return true;
}

async function openParkingBarrier() {
  console.log('Sending barrier open command');

  const barrierOpened = await openBarrier();

  console.log(`Barrier open command result: ${barrierOpened}`);

  if (!barrierOpened) {
    throw new Error('Barrier open command failed');
  }

  return true;
}

async function verifyCode(code) {
  if (process.env.PARKING_FORCE_INVALID_CODE === code) {
    return false;
  }

  const fileContent = await fs.readFile(appConfig.parkingCacheFilePath, 'utf8');
  const rows = fileContent.split(/\r?\n/);
  const now = Math.floor(Date.now() / 1000);

  for (const row of rows) {
    const trimmedRow = row.trim();

    if (!trimmedRow) {
      continue;
    }

    const fields = trimmedRow.split(';');

    if (fields.length < 8) {
      continue;
    }

    const bookingId = fields[0].trim();
    const dataFrom = Number(fields[6]);
    const dataTo = Number(fields[7]);
    const dataToEndOfDay = dataTo + 86399;

    if (bookingId.slice(-4) !== code) {
      continue;
    }

    if (Number.isNaN(dataFrom) || Number.isNaN(dataTo)) {
      continue;
    }

    if (dataFrom <= now && now <= dataToEndOfDay) {
      return true;
    }
  }

  return false;
}

async function openBarrier() {
  
  await axios.get(appConfig.parkingBarrierUrl, {
    timeout: appConfig.parkingTimeoutMs
  });

  if (process.env.PARKING_FORCE_OPEN_ERROR === 'true') {
    throw new Error('Simulated barrier opening error');
  }

  if (process.env.PARKING_SKIP_OPEN_BARRIER === 'true') {
    return true;
  }

  

  return true;
}

module.exports = {
  verifyParkingCode,
  openParkingBarrier
};