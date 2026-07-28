const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');

const axios = require('axios');

const serverPath = require.resolve('../server');

function delay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function waitForServer(baseUrl) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      await axios.get(`${baseUrl}/api/health`, { timeout: 500 });
      return;
    } catch (error) {
      if (attempt === 29) {
        throw error;
      }

      await delay(100);
    }
  }
}

async function startServer(overrides = {}) {
  const port = 3100 + Math.floor(Math.random() * 1000);
  const env = {
    ...process.env,
    PORT: String(port),
    ...overrides
  };

  const child = spawn(process.execPath, [serverPath], {
    env,
    stdio: ['ignore', 'pipe', 'pipe']
  });

  const output = [];

  child.stdout.on('data', (chunk) => {
    output.push(chunk.toString());
  });

  child.stderr.on('data', (chunk) => {
    output.push(chunk.toString());
  });

  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    await waitForServer(baseUrl);
  } catch (error) {
    child.kill('SIGTERM');
    throw new Error(`Unable to start server: ${output.join('')}`);
  }

  return {
    baseUrl,
    child,
    async stop() {
      if (!child.killed) {
        child.kill('SIGTERM');
      }
    }
  };
}

async function getJson(url) {
  try {
    const response = await axios.get(url, {
      validateStatus: () => true,
      timeout: 2000
    });

    return {
      status: response.status,
      data: response.data
    };
  } catch (error) {
    throw new Error(`HTTP request failed for ${url}: ${error.message}`);
  }
}

test('GET /api/parking_code_verification with valid code returns 200', async () => {
  const server = await startServer();

  try {
    const response = await getJson(`${server.baseUrl}/api/parking_code_verification?code=12345`);

    assert.equal(response.status, 200);
    assert.deepEqual(response.data, {
      success: true,
      message: 'Accesso autorizzato'
    });
  } finally {
    await server.stop();
  }
});

test('GET /api/parking_code_verification without code returns 400', async () => {
  const server = await startServer();

  try {
    const response = await getJson(`${server.baseUrl}/api/parking_code_verification`);

    assert.equal(response.status, 400);
    assert.deepEqual(response.data, {
      success: false,
      message: "Parametro 'code' mancante"
    });
  } finally {
    await server.stop();
  }
});

test('GET /api/parking_code_verification with invalid code returns 403', async () => {
  const server = await startServer({
    PARKING_FORCE_INVALID_CODE: '99999'
  });

  try {
    const response = await getJson(`${server.baseUrl}/api/parking_code_verification?code=99999`);

    assert.equal(response.status, 403);
    assert.deepEqual(response.data, {
      success: false,
      message: 'Codice non valido'
    });
  } finally {
    await server.stop();
  }
});

test('GET /api/parking_code_verification when barrier opening fails returns 500', async () => {
  const server = await startServer({
    PARKING_FORCE_OPEN_ERROR: 'true'
  });

  try {
    const response = await getJson(`${server.baseUrl}/api/parking_code_verification?code=12345`);

    assert.equal(response.status, 500);
    assert.deepEqual(response.data, {
      success: false,
      message: 'Errore interno'
    });
  } finally {
    await server.stop();
  }
});

test('Existing APIs keep deterministic behavior', async () => {
  const server = await startServer();

  try {
    const healthResponse = await getJson(`${server.baseUrl}/api/health`);
    const spiaggiaResponse = await getJson(`${server.baseUrl}/api/spiaggia/stati`);

    assert.equal(healthResponse.status, 200);
    assert.deepEqual(healthResponse.data, {
      status: 'ok',
      service: 'MakerGateway'
    });

    assert.equal(spiaggiaResponse.status, 400);
    assert.deepEqual(spiaggiaResponse.data, {
      error: 'Il parametro data è obbligatorio'
    });
  } finally {
    await server.stop();
  }
});