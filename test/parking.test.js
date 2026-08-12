const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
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

async function getResponse(url, acceptHeader) {
  try {
    const response = await axios.get(url, {
      headers: acceptHeader ? { Accept: acceptHeader } : undefined,
      responseType: 'text',
      transformResponse: [(value) => value],
      validateStatus: () => true,
      timeout: 2000
    });

    return {
      status: response.status,
      data: response.data,
      contentType: response.headers['content-type'] || ''
    };
  } catch (error) {
    throw new Error(`HTTP request failed for ${url}: ${error.message}`);
  }
}

function createCacheFile(rows) {
  const directoryPath = fs.mkdtempSync(path.join(os.tmpdir(), 'parking-cache-'));
  const filePath = path.join(directoryPath, 'cache_sync.txt');
  const fileContent = rows.map((row) => row.join(';')).join('\n');

  fs.writeFileSync(filePath, fileContent, 'utf8');

  return {
    directoryPath,
    filePath,
    cleanup() {
      fs.rmSync(directoryPath, {
        recursive: true,
        force: true
      });
    }
  };
}

async function startBarrierServer(statusCode = 200) {
  const requests = [];

  const server = http.createServer((req, res) => {
    requests.push({
      method: req.method,
      url: req.url
    });

    res.writeHead(statusCode, {
      'Content-Type': 'text/plain'
    });
    res.end('ok');
  });

  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

  const address = server.address();

  return {
    requests,
    url: `http://127.0.0.1:${address.port}/cgi-bin/ConfigManApp.com?key=F_LOCK&code=954621456`,
    async stop() {
      await new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }

          resolve();
        });
      });
    }
  };
}

test('GET /api/parking_code_verification with valid code returns 200', async () => {
  const now = Math.floor(Date.now() / 1000);
  const cacheFile = createCacheFile([
    ['11112869', '0', '0', 'Mario', 'Rossi', 'O1', String(now - 2000), String(now - 1000)],
    ['22222869', '0', '0', 'Luigi', 'Verdi', 'O2', String(now - 1000), String(now + 1000)]
  ]);
  const barrierServer = await startBarrierServer();
  const server = await startServer({
    PARKING_CACHE_FILE_PATH: cacheFile.filePath,
    PARKING_BARRIER_URL: barrierServer.url
  });

  try {
    const response = await getJson(`${server.baseUrl}/api/parking_code_verification?code=2869`);

    assert.equal(response.status, 200);
    assert.deepEqual(response.data, {
      success: true,
      message: 'Accesso autorizzato'
    });
    assert.equal(barrierServer.requests.length, 1);
    assert.equal(barrierServer.requests[0].method, 'GET');
    assert.equal(barrierServer.requests[0].url, '/cgi-bin/ConfigManApp.com?key=F_LOCK&code=954621456');
  } finally {
    await server.stop();
    await barrierServer.stop();
    cacheFile.cleanup();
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
  const now = Math.floor(Date.now() / 1000);
  const startOfToday = now - (now % 86400);
  const yesterday = startOfToday - 86400;
  const cacheFile = createCacheFile([
    ['11112869', '0', '0', 'Mario', 'Rossi', 'O1', String(yesterday), String(yesterday)],
    ['33334000', '0', '0', 'Anna', 'Bianchi', 'O3', String(now - 1000), String(now + 1000)]
  ]);
  const barrierServer = await startBarrierServer();
  const server = await startServer({
    PARKING_CACHE_FILE_PATH: cacheFile.filePath,
    PARKING_BARRIER_URL: barrierServer.url
  });

  try {
    const response = await getJson(`${server.baseUrl}/api/parking_code_verification?code=2869`);

    assert.equal(response.status, 403);
    assert.deepEqual(response.data, {
      success: false,
      message: 'Codice non valido'
    });
    assert.equal(barrierServer.requests.length, 0);
  } finally {
    await server.stop();
    await barrierServer.stop();
    cacheFile.cleanup();
  }
});

test('GET /api/parking_code_verification when barrier opening fails returns 500', async () => {
  const now = Math.floor(Date.now() / 1000);
  const cacheFile = createCacheFile([
    ['44442869', '0', '0', 'Carla', 'Neri', 'O4', String(now - 1000), String(now + 1000)]
  ]);
  const barrierServer = await startBarrierServer(500);
  const server = await startServer({
    PARKING_CACHE_FILE_PATH: cacheFile.filePath,
    PARKING_BARRIER_URL: barrierServer.url
  });

  try {
    const response = await getJson(`${server.baseUrl}/api/parking_code_verification?code=2869`);

    assert.equal(response.status, 500);
    assert.deepEqual(response.data, {
      success: false,
      message: 'Errore interno'
    });
    assert.equal(barrierServer.requests.length, 1);
  } finally {
    await server.stop();
    await barrierServer.stop();
    cacheFile.cleanup();
  }
});

test('GET /api/parking_code_verification accepts same-day booking when data_from equals data_to', async () => {
  const now = Math.floor(Date.now() / 1000);
  const startOfToday = now - (now % 86400);
  const cacheFile = createCacheFile([
    ['55552869', '0', '0', 'Paolo', 'Blu', 'O5', String(startOfToday), String(startOfToday)]
  ]);
  const barrierServer = await startBarrierServer();
  const server = await startServer({
    PARKING_CACHE_FILE_PATH: cacheFile.filePath,
    PARKING_BARRIER_URL: barrierServer.url
  });

  try {
    const response = await getJson(`${server.baseUrl}/api/parking_code_verification?code=2869`);

    assert.equal(response.status, 200);
    assert.deepEqual(response.data, {
      success: true,
      message: 'Accesso autorizzato'
    });
    assert.equal(barrierServer.requests.length, 1);
  } finally {
    await server.stop();
    await barrierServer.stop();
    cacheFile.cleanup();
  }
});

test('GET /api/open_parking_barrier returns 200 when barrier opens successfully', async () => {
  const barrierServer = await startBarrierServer();
  const server = await startServer({
    PARKING_BARRIER_URL: barrierServer.url
  });

  try {
    const response = await getJson(`${server.baseUrl}/api/open_parking_barrier`);

    assert.equal(response.status, 200);
    assert.deepEqual(response.data, {
      success: true,
      message: 'Barriera aperta'
    });
    assert.equal(barrierServer.requests.length, 1);
    assert.equal(barrierServer.requests[0].method, 'GET');
    assert.equal(barrierServer.requests[0].url, '/cgi-bin/ConfigManApp.com?key=F_LOCK&code=954621456');
  } finally {
    await server.stop();
    await barrierServer.stop();
  }
});

test('GET /api/open_parking_barrier returns 500 when barrier opening fails', async () => {
  const barrierServer = await startBarrierServer(500);
  const server = await startServer({
    PARKING_BARRIER_URL: barrierServer.url
  });

  try {
    const response = await getJson(`${server.baseUrl}/api/open_parking_barrier`);

    assert.equal(response.status, 500);
    assert.deepEqual(response.data, {
      success: false,
      message: 'Errore apertura barriera'
    });
    assert.equal(barrierServer.requests.length, 1);
  } finally {
    await server.stop();
    await barrierServer.stop();
  }
});

test('GET /api/parking_code_verification returns HTML for browser requests on success', async () => {
  const now = Math.floor(Date.now() / 1000);
  const cacheFile = createCacheFile([
    ['66662869', '0', '0', 'Marta', 'Rosa', 'O6', String(now - 1000), String(now + 1000)]
  ]);
  const barrierServer = await startBarrierServer();
  const server = await startServer({
    PARKING_CACHE_FILE_PATH: cacheFile.filePath,
    PARKING_BARRIER_URL: barrierServer.url
  });

  try {
    const response = await getResponse(
      `${server.baseUrl}/api/parking_code_verification?code=2869`,
      'text/html,application/xhtml+xml'
    );

    assert.equal(response.status, 200);
    assert.match(response.contentType, /^text\/html/);
    assert.match(response.data, /CANCELLO APERTO/);
    assert.match(response.data, /Operazione completata con successo/);
    assert.match(response.data, /#2ecc71/i);
  } finally {
    await server.stop();
    await barrierServer.stop();
    cacheFile.cleanup();
  }
});

test('GET /api/parking_code_verification returns HTML for browser requests on invalid code', async () => {
  const now = Math.floor(Date.now() / 1000);
  const cacheFile = createCacheFile([
    ['77774000', '0', '0', 'Nina', 'Viola', 'O7', String(now - 1000), String(now + 1000)]
  ]);
  const barrierServer = await startBarrierServer();
  const server = await startServer({
    PARKING_CACHE_FILE_PATH: cacheFile.filePath,
    PARKING_BARRIER_URL: barrierServer.url
  });

  try {
    const response = await getResponse(
      `${server.baseUrl}/api/parking_code_verification?code=2869`,
      'text/html,application/xhtml+xml'
    );

    assert.equal(response.status, 403);
    assert.match(response.contentType, /^text\/html/);
    assert.match(response.data, /CODICE NON VALIDO/);
    assert.match(response.data, /Accesso non autorizzato/);
    assert.match(response.data, /#f39c12/i);
  } finally {
    await server.stop();
    await barrierServer.stop();
    cacheFile.cleanup();
  }
});

test('GET /api/open_parking_barrier returns HTML for browser requests on error', async () => {
  const barrierServer = await startBarrierServer(500);
  const server = await startServer({
    PARKING_BARRIER_URL: barrierServer.url
  });

  try {
    const response = await getResponse(
      `${server.baseUrl}/api/open_parking_barrier`,
      'text/html,application/xhtml+xml'
    );

    assert.equal(response.status, 500);
    assert.match(response.contentType, /^text\/html/);
    assert.match(response.data, /ERRORE/);
    assert.match(response.data, /Impossibile aprire il cancello/);
    assert.match(response.data, /#e74c3c/i);
  } finally {
    await server.stop();
    await barrierServer.stop();
  }
});

test('GET /api/open_parking_barrier keeps JSON when Accept application/json is sent', async () => {
  const barrierServer = await startBarrierServer();
  const server = await startServer({
    PARKING_BARRIER_URL: barrierServer.url
  });

  try {
    const response = await getResponse(
      `${server.baseUrl}/api/open_parking_barrier`,
      'application/json'
    );

    assert.equal(response.status, 200);
    assert.match(response.contentType, /^application\/json/);
    assert.equal(response.data, JSON.stringify({
      success: true,
      message: 'Barriera aperta'
    }));
  } finally {
    await server.stop();
    await barrierServer.stop();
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