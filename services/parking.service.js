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

async function verifyCode(code) {
  if (process.env.PARKING_FORCE_INVALID_CODE === code) {
    return false;
  }

  return true;
}

async function openBarrier() {
  if (process.env.PARKING_FORCE_OPEN_ERROR === 'true') {
    throw new Error('Simulated barrier opening error');
  }

  return true;
}

module.exports = {
  verifyParkingCode
};