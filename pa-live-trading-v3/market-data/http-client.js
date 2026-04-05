const https = require('https');
const http = require('http');
const tls = require('tls');
const net = require('net');
const dns = require('dns');

const { dedupeAndSortKlines, intervalToMs } = require('./common');

const BINANCE_FAPI = 'https://fapi.binance.com';
const DEFAULT_HTTP_PROXY_URL = 'http://127.0.0.1:8800';
const DEBUG_PROXY = process.env.KLINE_PROXY_DEBUG === '1';

function debugLog(...args) {
  if (DEBUG_PROXY) {
    console.log('[kline-cache]', ...args);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function httpGet(url) {
  const mode = (process.env.KLINE_PROXY_MODE || 'race').toLowerCase();
  const proxyUrl = resolveProxyUrl(mode);

  debugLog(`proxy mode=${mode}`, proxyUrl ? `proxy=${proxyUrl}` : 'proxy=none');

  const attempts = buildAttempts(url, proxyUrl, mode);
  if (mode === 'race') {
    return tryRace(attempts);
  }

  return trySequential(attempts);
}

function resolveProxyUrl(mode) {
  if (mode === 'race') {
    return DEFAULT_HTTP_PROXY_URL;
  }

  return process.env.KLINE_PROXY_URL
    || process.env.HTTPS_PROXY
    || process.env.HTTP_PROXY
    || DEFAULT_HTTP_PROXY_URL;
}

function buildAttempts(url, proxyUrl, mode) {
  const directAttempt = { label: 'direct', fn: (signal) => httpGetDirect(url, signal) };
  const proxyAttempt = proxyUrl ? { label: `proxy ${proxyUrl}`, fn: (signal) => httpGetViaProxy(url, proxyUrl, signal) } : null;

  if (mode === 'proxy-first') {
    return proxyAttempt ? [proxyAttempt, directAttempt] : [directAttempt];
  }

  if (mode === 'direct-first') {
    return proxyAttempt ? [directAttempt, proxyAttempt] : [directAttempt];
  }

  return proxyAttempt ? [directAttempt, proxyAttempt] : [directAttempt];
}

async function trySequential(attempts) {
  let lastErr = null;
  const failures = [];
  for (const attempt of attempts) {
    try {
      debugLog(`attempt: ${attempt.label}`);
      return await attempt.fn();
    } catch (err) {
      lastErr = err;
      failures.push(`${attempt.label}: ${err.message}`);
      console.warn(`[kline-cache] attempt failed (${attempt.label}): ${err.message}`);
    }
  }
  throw new Error(failures.length > 0 ? `All attempts failed: ${failures.join(' | ')}` : (lastErr?.message || 'All attempts failed'));
}

function tryRace(attempts) {
  if (attempts.length <= 1) {
    return attempts[0].fn();
  }

  return new Promise((resolve, reject) => {
    const controllers = attempts.map(() => new AbortController());
    const failures = new Array(attempts.length);
    let settled = false;
    let failureCount = 0;

    attempts.forEach((attempt, index) => {
      debugLog(`attempt(race): ${attempt.label}`);
      attempt.fn(controllers[index].signal)
        .then((result) => {
          if (settled) {
            return;
          }
          settled = true;
          controllers.forEach((controller, controllerIndex) => {
            if (controllerIndex !== index) {
              controller.abort();
            }
          });
          debugLog(`selected attempt: ${attempt.label}`);
          resolve(result);
        })
        .catch((error) => {
          if (isAbortError(error)) {
            return;
          }

          failures[index] = `${attempt.label}: ${error.message}`;
          console.warn(`[kline-cache] attempt failed (${attempt.label}): ${error.message}`);

          if (settled) {
            return;
          }

          failureCount += 1;

          if (failureCount === attempts.length) {
            const message = `All attempts failed: ${failures.filter(Boolean).join(' | ')}`;
            console.warn(`[kline-cache] ${message}`);
            reject(new Error(message));
          }
        });
    });
  });
}

function isAbortError(error) {
  return error?.name === 'AbortError' || error?.code === 'ABORT_ERR';
}

function httpGetDirect(url, signal) {
  return httpGetWithAgent(url, null, 'direct', signal);
}

function httpGetViaProxy(url, proxyUrl, signal) {
  return httpGetWithAgent(url, createProxyAgent(proxyUrl), 'proxy', signal);
}

function httpGetWithAgent(url, agent, label, signal) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const target = `${parsed.hostname}:${parsed.port || 443}`;
    const options = {
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: parsed.port || 443,
      path: parsed.pathname + parsed.search,
      timeout: 30000,
      agent: agent || undefined,
      signal,
    };

    debugLog(`httpGetWithAgent label=${label} agent=${agent ? agent.constructor.name : 'none'}`);

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        if (res.statusCode !== 200) {
          reject(new Error(`[${label}] ${target} HTTP ${res.statusCode}: ${data}`));
          return;
        }
        try {
          resolve(JSON.parse(data));
        } catch (error) {
          reject(new Error(`[${label}] ${target} JSON parse error: ${error.message}`));
        }
      });
    });

    req.on('error', (error) => {
      if (isAbortError(error) || signal?.aborted) {
        const abortError = new Error(error?.message || 'The operation was aborted');
        abortError.name = error?.name || 'AbortError';
        abortError.code = error?.code || 'ABORT_ERR';
        reject(abortError);
        return;
      }
      reject(new Error(`[${label}] ${target} ${error.code || ''} ${error.message}`.trim()));
    });
    req.on('timeout', () => {
      req.destroy();
      reject(new Error(`[${label}] ${target} Request timeout (30s)`));
    });
    req.end();
  });
}

function createProxyAgent(proxyUrl) {
  if (!proxyUrl) {
    return null;
  }

  try {
    const proxy = new URL(proxyUrl);
    if (proxy.protocol === 'http:' || proxy.protocol === 'https:') {
      return createHttpProxyAgent(proxy);
    }
    if (proxy.protocol === 'socks5:' || proxy.protocol === 'socks5h:') {
      return createSocksProxyAgent(proxy);
    }
    throw new Error(`Unsupported proxy protocol: ${proxy.protocol}`);
  } catch (error) {
    console.error(`[kline-cache] proxy parse failed: ${error.message}`);
    return null;
  }
}

function createHttpProxyAgent(proxy) {
  const proxyHost = proxy.hostname;
  const proxyPort = proxy.port ? parseInt(proxy.port, 10) : (proxy.protocol === 'https:' ? 443 : 80);
  const proxyAuth = proxy.username
    ? Buffer.from(`${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString('base64')
    : null;
  const proxyModule = proxy.protocol === 'https:' ? https : http;

  const agent = new https.Agent({ keepAlive: true });
  agent.createConnection = (options, callback) => {
    debugLog(`http CONNECT createConnection -> ${options.host}:${options.port}`);
    const headers = { Host: `${options.host}:${options.port}` };
    if (proxyAuth) {
      headers['Proxy-Authorization'] = `Basic ${proxyAuth}`;
    }

    const req = proxyModule.request({
      host: proxyHost,
      port: proxyPort,
      method: 'CONNECT',
      path: `${options.host}:${options.port}`,
      headers,
    });

    req.once('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        callback(new Error(`Proxy CONNECT failed (${proxy.protocol}//${proxyHost}:${proxyPort} -> ${options.host}:${options.port}): ${res.statusCode} ${res.statusMessage || ''}`.trim()));
        return;
      }

      debugLog(`proxy CONNECT ok ${proxyHost}:${proxyPort} -> ${options.host}:${options.port}`);
      const tlsSocket = tls.connect({ socket, servername: options.servername || options.host });
      callback(null, tlsSocket);
    });

    req.once('error', (error) => callback(new Error(`Proxy CONNECT error (${proxyHost}:${proxyPort} -> ${options.host}:${options.port}): ${error.code || ''} ${error.message}`.trim())));
    req.setTimeout(30000, () => {
      req.destroy(new Error(`Proxy CONNECT timeout (${proxy.protocol}//${proxyHost}:${proxyPort} -> ${options.host}:${options.port})`));
    });
    req.end();
  };

  return agent;
}

function createSocksProxyAgent(proxy) {
  const proxyHost = proxy.hostname;
  const proxyPort = proxy.port ? parseInt(proxy.port, 10) : 1080;
  const useRemoteDns = proxy.protocol === 'socks5h:';
  const username = proxy.username ? decodeURIComponent(proxy.username) : '';
  const password = proxy.password ? decodeURIComponent(proxy.password) : '';

  const agent = new https.Agent({ keepAlive: true });
  agent.createConnection = (options, callback) => {
    debugLog(`socks createConnection -> ${options.host}:${options.port}`);
    socksConnect(proxyHost, proxyPort, options.host, options.port, useRemoteDns, username, password)
      .then((socket) => {
        debugLog(`socks CONNECT ok ${proxyHost}:${proxyPort} -> ${options.host}:${options.port}`);
        const tlsSocket = tls.connect({ socket, servername: options.servername || options.host });
        callback(null, tlsSocket);
      })
      .catch((error) => callback(error));
  };
  return agent;
}

async function socksConnect(proxyHost, proxyPort, targetHost, targetPort, remoteDns, username, password) {
  const socket = await new Promise((resolve, reject) => {
    const rawSocket = net.connect(proxyPort, proxyHost);
    rawSocket.setTimeout(30000, () => {
      rawSocket.destroy(new Error(`SOCKS connect timeout (${proxyHost}:${proxyPort})`));
    });
    rawSocket.once('connect', () => {
      debugLog(`socks tcp connected ${proxyHost}:${proxyPort}`);
      resolve(rawSocket);
    });
    rawSocket.once('error', (error) => {
      reject(new Error(`SOCKS tcp error (${proxyHost}:${proxyPort}): ${error.code || ''} ${error.message}`.trim()));
    });
  });

  try {
    await socksHandshake(socket, username, password);
    await socksConnectCommand(socket, targetHost, targetPort, remoteDns);
    socket.setTimeout(0);
    return socket;
  } catch (error) {
    socket.destroy();
    throw error;
  }
}

async function socksHandshake(socket, username, password) {
  const hasAuth = username && password;
  const methods = hasAuth ? [0x00, 0x02] : [0x00];
  socket.write(Buffer.from([0x05, methods.length, ...methods]));
  const response = await readBytes(socket, 2);
  debugLog(`socks handshake response: ver=${response[0]} method=${response[1]}`);

  if (response[0] !== 0x05) {
    throw new Error('SOCKS handshake invalid version');
  }

  if (response[1] === 0x02) {
    if (!hasAuth) {
      throw new Error('SOCKS proxy requires authentication');
    }
    const userBuffer = Buffer.from(username, 'utf8');
    const passwordBuffer = Buffer.from(password, 'utf8');
    socket.write(Buffer.concat([Buffer.from([0x01, userBuffer.length]), userBuffer, Buffer.from([passwordBuffer.length]), passwordBuffer]));
    const authResponse = await readBytes(socket, 2);
    debugLog(`socks auth response: ver=${authResponse[0]} status=${authResponse[1]}`);
    if (authResponse[1] !== 0x00) {
      throw new Error('SOCKS auth failed');
    }
  } else if (response[1] !== 0x00) {
    throw new Error(`SOCKS unsupported auth method: ${response[1]}`);
  }
}

async function socksConnectCommand(socket, targetHost, targetPort, remoteDns) {
  let addressBuffer;
  let addressType;

  if (remoteDns) {
    const hostBuffer = Buffer.from(targetHost, 'utf8');
    addressType = 0x03;
    addressBuffer = Buffer.concat([Buffer.from([hostBuffer.length]), hostBuffer]);
  } else {
    const lookup = await dns.promises.lookup(targetHost, { family: 4 });
    addressType = 0x01;
    addressBuffer = Buffer.from(lookup.address.split('.').map((part) => parseInt(part, 10)));
  }

  const portBuffer = Buffer.alloc(2);
  portBuffer.writeUInt16BE(targetPort, 0);
  socket.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00, addressType]), addressBuffer, portBuffer]));

  const header = await readBytes(socket, 4);
  debugLog(`socks connect response: ver=${header[0]} rep=${header[1]} atyp=${header[3]}`);
  if (header[0] !== 0x05) {
    throw new Error('SOCKS connect invalid version');
  }
  if (header[1] !== 0x00) {
    throw new Error(`SOCKS connect failed: ${socksErrorMessage(header[1])}`);
  }

  let addressLength = 0;
  if (header[3] === 0x01) addressLength = 4;
  else if (header[3] === 0x04) addressLength = 16;
  else if (header[3] === 0x03) {
    const lengthBuffer = await readBytes(socket, 1);
    addressLength = lengthBuffer[0];
  }

  if (addressLength > 0) {
    await readBytes(socket, addressLength);
  }
  await readBytes(socket, 2);
}

function socksErrorMessage(code) {
  const map = {
    0x01: 'general failure',
    0x02: 'connection not allowed by ruleset',
    0x03: 'network unreachable',
    0x04: 'host unreachable',
    0x05: 'connection refused',
    0x06: 'TTL expired',
    0x07: 'command not supported',
    0x08: 'address type not supported',
  };
  return map[code] || `unknown (${code})`;
}

function readBytes(socket, count) {
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);

    function onData(chunk) {
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length >= count) {
        cleanup();
        const output = buffer.slice(0, count);
        const rest = buffer.slice(count);
        if (rest.length > 0) {
          socket.unshift(rest);
        }
        resolve(output);
      }
    }

    function onError(error) {
      cleanup();
      reject(error);
    }

    function onClose() {
      cleanup();
      reject(new Error('SOCKS socket closed'));
    }

    function cleanup() {
      socket.off('data', onData);
      socket.off('error', onError);
      socket.off('close', onClose);
      socket.off('end', onClose);
    }

    socket.on('data', onData);
    socket.on('error', onError);
    socket.on('close', onClose);
    socket.on('end', onClose);
  });
}

async function fetchKlines(symbol, interval, startTime, endTime, limit = 1500) {
  const url = `${BINANCE_FAPI}/fapi/v1/klines?symbol=${symbol}&interval=${interval}&startTime=${startTime}&endTime=${endTime}&limit=${limit}`;
  const raw = await httpGet(url);
  return raw.map((kline) => ({
    time: kline[0],
    open: parseFloat(kline[1]),
    high: parseFloat(kline[2]),
    low: parseFloat(kline[3]),
    close: parseFloat(kline[4]),
    volume: parseFloat(kline[5]),
    closeTime: kline[6],
    quoteVolume: parseFloat(kline[7]),
    trades: kline[8],
    openTime: kline[0],
  }));
}

async function fetchAllKlines(symbol, interval, days, options = {}) {
  const logger = options.logger || console;
  const intervalMs = intervalToMs(interval);
  const now = options.now || Date.now();
  const startTime = now - days * 24 * 60 * 60 * 1000;
  const endTime = now;

  let allKlines = [];
  let cursor = startTime;
  let batch = 0;

  if (!options.silent) {
    logger.log(`[kline-cache] fetching ${symbol} ${interval} ${days}d data...`);
  }

  while (cursor < endTime) {
    batch += 1;
    const batchEnd = Math.min(cursor + 1500 * intervalMs, endTime);
    const klines = await fetchKlines(symbol, interval, cursor, batchEnd);

    if (klines.length === 0) {
      break;
    }

    allKlines = allKlines.concat(klines);
    cursor = klines[klines.length - 1].time + intervalMs;

    if (!options.silent) {
      logger.log(`[kline-cache] batch ${batch}: +${klines.length} bars, total ${allKlines.length}`);
    }

    if (cursor < endTime) {
      await sleep(options.batchDelayMs || 200);
    }
  }

  allKlines = dedupeAndSortKlines(allKlines);

  if (!options.silent) {
    logger.log(`[kline-cache] ${symbol} ${interval}: total ${allKlines.length} bars`);
  }

  return allKlines;
}

module.exports = {
  BINANCE_FAPI,
  DEBUG_PROXY,
  fetchAllKlines,
  fetchKlines,
  httpGet,
};
