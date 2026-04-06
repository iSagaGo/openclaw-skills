const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootCache = require('../../../../kline-cache.js');

function defaultSyntaxCheck(scriptPath) {
  try {
    const source = fs.readFileSync(scriptPath, 'utf8');
    new vm.Script(source, { filename: scriptPath });
    return { status: 0, stdout: '', stderr: '' };
  } catch (error) {
    return {
      status: 1,
      stdout: '',
      stderr: error && error.stack ? error.stack : String(error),
    };
  }
}

async function runPaperPreflight({
  projectRoot,
  dbPath,
  nodeExecutable = process.execPath,
  coreScriptPath = path.join(projectRoot, 'live-trading-core-dual.js'),
  configPath = path.join(projectRoot, 'config-simulation.js'),
  nodeModulesPath = path.join(projectRoot, 'node_modules'),
  marketData = rootCache,
  checkScript = null,
  simulationConfig = null,
} = {}) {
  if (!fs.existsSync(dbPath)) {
    throw new Error(`缺少 SQLite 数据库: ${dbPath}（期望为 market-data.sqlite）`);
  }

  if (!fs.existsSync(nodeModulesPath)) {
    throw new Error(`缺少 node_modules: ${nodeModulesPath}`);
  }

  if (!fs.existsSync(coreScriptPath)) {
    throw new Error(`缺少交易核心脚本: ${coreScriptPath}`);
  }

  const syntaxCheck = checkScript || defaultSyntaxCheck;
  const syntaxResult = await syntaxCheck(coreScriptPath);
  if (syntaxResult.status !== 0) {
    throw new Error(`交易核心脚本语法检查失败: ${(syntaxResult.stderr || syntaxResult.stdout || '').trim()}`);
  }

  const loadedConfig = simulationConfig || require(configPath);
  if (!loadedConfig || !Array.isArray(loadedConfig.strategies) || loadedConfig.strategies.length === 0) {
    throw new Error(`模拟盘配置缺少 strategies: ${configPath}`);
  }

  const strategyChecks = [];
  for (const strategy of loadedConfig.strategies) {
    const { symbol, interval } = strategy;
    const readBars = await marketData.getKlinesFromCache(symbol, interval, 7, {
      dbPath,
      allowFetch: false,
      source: 'sqlite',
    });

    let usedRefill = false;
    let finalBars = readBars;
    if (!Array.isArray(finalBars) || finalBars.length === 0) {
      finalBars = await marketData.updateCache(symbol, interval, 7, {
        dbPath,
        allowFetch: true,
        source: 'sqlite',
      });
      usedRefill = true;
    }

    if (!Array.isArray(finalBars) || finalBars.length === 0) {
      throw new Error(`策略 ${symbol} ${interval} 无法从 sqlite 读取或补齐 K 线`);
    }

    strategyChecks.push({
      symbol,
      interval,
      bars: finalBars.length,
      usedRefill,
    });
  }

  return {
    ok: true,
    nodeExecutable,
    dbPath,
    strategyChecks,
  };
}

if (require.main === module) {
  const projectRoot = path.resolve(__dirname, '..', '..');
  const dbPath = path.resolve(projectRoot, '..', '..', 'market-data.sqlite');
  runPaperPreflight({
    projectRoot,
    dbPath,
  }).then((result) => {
    console.log(JSON.stringify(result, null, 2));
  }).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}

module.exports = {
  defaultSyntaxCheck,
  runPaperPreflight,
};