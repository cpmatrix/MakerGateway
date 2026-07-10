const express = require('express');

const { getPuntiAddebito } = require('../services/dnr.service');

const router = express.Router();

router.get('/stati', async (req, res) => {
  const { data } = req.query;

  if (!data) {
    return res.status(400).json({
      error: 'Il parametro data è obbligatorio'
    });
  }

  try {
    const payload = await getPuntiAddebito(data);
    return res.json(payload);
  } catch (error) {
    return res.status(502).json({
      error: 'Il server DNR non risponde'
    });
  }
});

module.exports = router;