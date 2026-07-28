const express = require('express');

const { verifyParkingCode } = require('../services/parking.service');

const router = express.Router();

router.get('/', async (req, res) => {
  const { code } = req.query;

  console.log('Parking code verification request received');

  if (!code) {
    console.error("Missing required parameter 'code'");

    return res.status(400).json({
      success: false,
      message: "Parametro 'code' mancante"
    });
  }

  try {
    const isAuthorized = await verifyParkingCode(code);

    if (!isAuthorized) {
      return res.status(403).json({
        success: false,
        message: 'Codice non valido'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Accesso autorizzato'
    });
  } catch (error) {
    console.error('Parking code verification HTTP error', error);

    return res.status(500).json({
      success: false,
      message: 'Errore interno'
    });
  }
});

module.exports = router;