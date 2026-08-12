const express = require('express');

const { verifyParkingCode } = require('../services/parking.service');
const { sendParkingResponse } = require('./parkingResponse');

const router = express.Router();

router.get('/', async (req, res) => {
  const { code } = req.query;

  console.log('Parking code verification request received');

  if (!code) {
    console.error("Missing required parameter 'code'");

    return sendParkingResponse(req, res, 400, {
      success: false,
      message: "Parametro 'code' mancante"
    }, {
      color: '#e74c3c',
      icon: '❌',
      title: 'ERRORE',
      subtitle: "Parametro 'code' mancante"
    });
  }

  try {
    const isAuthorized = await verifyParkingCode(code);

    if (!isAuthorized) {
      return sendParkingResponse(req, res, 403, {
        success: false,
        message: 'Codice non valido'
      }, {
        color: '#f39c12',
        icon: '⚠️',
        title: 'CODICE NON VALIDO',
        subtitle: 'Accesso non autorizzato'
      });
    }

    return sendParkingResponse(req, res, 200, {
      success: true,
      message: 'Accesso autorizzato'
    }, {
      color: '#2ecc71',
      icon: '✅',
      title: 'CANCELLO APERTO',
      subtitle: 'Operazione completata con successo'
    });
  } catch (error) {
    console.error('Parking code verification HTTP error', error);

    return sendParkingResponse(req, res, 500, {
      success: false,
      message: 'Errore interno'
    }, {
      color: '#e74c3c',
      icon: '❌',
      title: 'ERRORE',
      subtitle: 'Impossibile aprire il cancello'
    });
  }
});

module.exports = router;