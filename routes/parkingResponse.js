function expectsJson(req) {
  const acceptHeader = (req.get('accept') || '').toLowerCase();

  return acceptHeader.includes('application/json');
}

function buildHtmlPage({ color, icon, title, subtitle }) {
  return `<!DOCTYPE html>
<html lang="it">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title}</title>
    <style>
      :root {
        color-scheme: light;
      }

      * {
        box-sizing: border-box;
      }

      body {
        margin: 0;
        min-height: 100vh;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px;
        background: #ffffff;
        color: #ffffff;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      }

      .card {
        width: min(100%, 420px);
        padding: 32px 24px;
        border-radius: 24px;
        background: ${color};
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.12);
        text-align: center;
      }

      .icon {
        font-size: 72px;
        line-height: 1;
      }

      h1 {
        margin: 20px 0 12px;
        font-size: 32px;
        line-height: 1.1;
        letter-spacing: 0.04em;
      }

      p {
        margin: 0;
        font-size: 20px;
        line-height: 1.4;
      }

      @media (max-width: 480px) {
        body {
          padding: 16px;
        }

        .card {
          padding: 28px 20px;
          border-radius: 20px;
        }

        .icon {
          font-size: 64px;
        }

        h1 {
          font-size: 28px;
        }

        p {
          font-size: 18px;
        }
      }
    </style>
  </head>
  <body>
    <main class="card">
      <div class="icon" aria-hidden="true">${icon}</div>
      <h1>${title}</h1>
      <p>${subtitle}</p>
    </main>
  </body>
</html>`;
}

function sendParkingResponse(req, res, statusCode, jsonPayload, htmlPayload) {
  if (expectsJson(req)) {
    return res.status(statusCode).json(jsonPayload);
  }

  return res.status(statusCode).type('html').send(buildHtmlPage(htmlPayload));
}

module.exports = {
  sendParkingResponse
};