const axios = require('axios');

const appConfig = require('../config/app.config');

async function getPuntiAddebito(data) {
  const url = `${appConfig.dnrBaseUrl}/getpuntiaddebito.aspx`;

  console.log(`Calling DNR URL: ${url}?data=${data}`);

  const response = await axios.get(url, {
    params: { data },
    timeout: appConfig.dnrTimeoutMs
  });

  return response.data;
}

module.exports = {
  getPuntiAddebito
};