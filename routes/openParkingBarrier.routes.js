const express = require('express');

const { openParkingBarrier } = require('../services/parking.service');

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    await openParkingBarrier();

    return res.status(200).json({
      success: true,
      message: 'Barriera aperta'
    });
  } catch (error) {
    console.error('Open parking barrier HTTP error', error);

    return res.status(500).json({
      success: false,
      message: 'Errore apertura barriera'
    });
  }
});

module.exports = router;