const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const preflight = require('../scripts/windows/paper-preflight');

const passingCheck = async () => ({ status: 0, stdout: '', stderr: '' });
const simulationConfig = { strategies: [{ symbol: 'BTCUSDT', interval: '1h' }] };

test('runPaperPreflight fails when sqlite database is missing', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-preflight-'));

  await assert.rejects(
    () => preflight.runPaperPreflight({
      projectRoot: tempRoot,
      dbPath: path.join(tempRoot, 'missing.sqlite'),
      nodeExecutable: process.execPath,
      coreScriptPath: path.join(tempRoot, 'live-trading-core-dual.js'),
      configPath: path.join(tempRoot, 'config-simulation.js'),
      nodeModulesPath: path.join(tempRoot, 'node_modules'),
    }),
    (error) => {
      assert.match(error.message, /缺少 SQLite 数据库/);
      assert.match(error.message, /market-data\.sqlite/);
      assert.doesNotMatch(error.message, /缂哄皯|鏁版嵁搴|妯℃嫙鐩/);
      return true;
    }
  );
});

test('runPaperPreflight reports readable Chinese when strategy bars still cannot be loaded after refill', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-preflight-'));
  const dbPath = path.join(tempRoot, 'market-data.sqlite');
  const coreScriptPath = path.join(tempRoot, 'live-trading-core-dual.js');
  const configPath = path.join(tempRoot, 'config-simulation.js');
  const nodeModulesPath = path.join(tempRoot, 'node_modules');

  fs.writeFileSync(dbPath, 'sqlite');
  fs.writeFileSync(coreScriptPath, 'console.log("ok");\n');
  fs.writeFileSync(configPath, 'module.exports = { strategies: [{ symbol: "BTCUSDT", interval: "1h" }] };\n');
  fs.mkdirSync(nodeModulesPath);

  await assert.rejects(
    () => preflight.runPaperPreflight({
      projectRoot: tempRoot,
      dbPath,
      nodeExecutable: process.execPath,
      coreScriptPath,
      configPath,
      nodeModulesPath,
      checkScript: passingCheck,
      simulationConfig,
      marketData: {
        async getKlinesFromCache() {
          return [];
        },
        async updateCache() {
          return [];
        },
      },
    }),
    (error) => {
      assert.match(error.message, /无法从 sqlite 读取或补齐 K 线/);
      assert.match(error.message, /BTCUSDT 1h/);
      return true;
    }
  );
});

test('runPaperPreflight passes when strategy data is readable without refill', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-preflight-'));
  const dbPath = path.join(tempRoot, 'market-data.sqlite');
  const coreScriptPath = path.join(tempRoot, 'live-trading-core-dual.js');
  const configPath = path.join(tempRoot, 'config-simulation.js');
  const nodeModulesPath = path.join(tempRoot, 'node_modules');

  fs.writeFileSync(dbPath, 'sqlite');
  fs.writeFileSync(coreScriptPath, 'console.log("ok");\n');
  fs.writeFileSync(configPath, 'module.exports = { strategies: [{ symbol: "BTCUSDT", interval: "1h" }] };\n');
  fs.mkdirSync(nodeModulesPath);

  let refillAttempts = 0;
  const result = await preflight.runPaperPreflight({
    projectRoot: tempRoot,
    dbPath,
    nodeExecutable: process.execPath,
    coreScriptPath,
    configPath,
    nodeModulesPath,
    checkScript: passingCheck,
    simulationConfig,
    marketData: {
      async getKlinesFromCache() {
        return [{ time: 1, open: 1, high: 1, low: 1, close: 1 }];
      },
      async updateCache() {
        refillAttempts += 1;
        return [];
      },
    },
  });

  assert.equal(result.ok, true);
  assert.equal(refillAttempts, 0);
});

test('runPaperPreflight attempts a refill when strategy data is empty', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-preflight-'));
  const dbPath = path.join(tempRoot, 'market-data.sqlite');
  const coreScriptPath = path.join(tempRoot, 'live-trading-core-dual.js');
  const configPath = path.join(tempRoot, 'config-simulation.js');
  const nodeModulesPath = path.join(tempRoot, 'node_modules');

  fs.writeFileSync(dbPath, 'sqlite');
  fs.writeFileSync(coreScriptPath, 'console.log("ok");\n');
  fs.writeFileSync(configPath, 'module.exports = { strategies: [{ symbol: "BTCUSDT", interval: "1h" }] };\n');
  fs.mkdirSync(nodeModulesPath);

  let refillAttempts = 0;
  const result = await preflight.runPaperPreflight({
    projectRoot: tempRoot,
    dbPath,
    nodeExecutable: process.execPath,
    coreScriptPath,
    configPath,
    nodeModulesPath,
    checkScript: passingCheck,
    simulationConfig,
    marketData: {
      async getKlinesFromCache() {
        return [];
      },
      async updateCache() {
        refillAttempts += 1;
        return [{ time: 1, open: 1, high: 1, low: 1, close: 1 }];
      },
    },
  });

  assert.equal(result.ok, true);
  assert.equal(refillAttempts, 1);
});
