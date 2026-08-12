const express = require('express');

const { openParkingBarrier } = require('../services/parking.service');
const { sendParkingResponse } = require('./parkingResponse');

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    await openParkingBarrier();

    return sendParkingResponse(req, res, 200, {
      success: true,
      message: 'Barriera aperta'
    }, {
      color: '#2ecc71',
      icon: '✅',
      title: 'CANCELLO APERTO',
      subtitle: 'Operazione completata con successo'
    });
  } catch (error) {
    console.error('Open parking barrier HTTP error', error);

    return sendParkingResponse(req, res, 500, {
      success: false,
      message: 'Errore apertura barriera'
    }, {
      color: '#e74c3c',
      icon: '❌',
      title: 'ERRORE',
      subtitle: 'Impossibile aprire il cancello'
    });
  }
});

module.exports = router;