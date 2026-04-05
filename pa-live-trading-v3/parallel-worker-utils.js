const os = require('os');
const path = require('path');
const { fork } = require('child_process');

function normalizeJobs(options = {}) {
  if (options.noParallel) {
    return 1;
  }

  const cpuCount = Number(options.cpuCount || os.cpus().length || 1);
  const requested = options.jobs != null ? Number(options.jobs) : NaN;
  if (Number.isFinite(requested) && requested > 0) {
    return Math.max(1, Math.floor(requested));
  }

  return Math.min(4, Math.max(1, cpuCount - 1));
}

function buildBundles(definitions, keySelector) {
  const grouped = new Map();
  for (const definition of definitions) {
    const bundleId = String(keySelector(definition));
    if (!grouped.has(bundleId)) {
      grouped.set(bundleId, { bundleId, definitions: [] });
    }
    grouped.get(bundleId).definitions.push(definition);
  }
  return Array.from(grouped.values());
}

async function runBundlesInWorkers(options) {
  const scriptPath = path.resolve(options.scriptPath);
  const bundles = Array.isArray(options.bundles) ? options.bundles : [];
  const jobs = Math.max(1, normalizeJobs({ jobs: options.jobs, noParallel: options.noParallel }));
  const workerArgs = Array.isArray(options.workerArgs) ? options.workerArgs : ['--worker'];
  const cwd = options.cwd || process.cwd();
  const payload = options.payload || {};

  if (bundles.length === 0) {
    return [];
  }

  const results = new Array(bundles.length);
  let nextIndex = 0;
  let activeWorkers = 0;

  return new Promise((resolve, reject) => {
    function launchNext() {
      if (nextIndex >= bundles.length) {
        if (activeWorkers === 0) {
          resolve(results);
        }
        return;
      }

      const bundleIndex = nextIndex;
      const bundle = bundles[nextIndex];
      nextIndex += 1;
      activeWorkers += 1;

      const child = fork(scriptPath, workerArgs, {
        cwd,
        stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      });

      let settled = false;
      child.once('message', (message) => {
        settled = true;
        results[bundleIndex] = message;
        child.disconnect();
      });

      child.once('error', (error) => {
        reject(error);
      });

      child.once('exit', (code) => {
        activeWorkers -= 1;
        if (code !== 0 && !settled) {
          reject(new Error(`Worker exited with code ${code} for bundle ${bundle.bundleId}`));
          return;
        }
        launchNext();
      });

      child.send({ ...payload, bundle });
    }

    const initialWorkers = Math.min(jobs, bundles.length);
    for (let index = 0; index < initialWorkers; index += 1) {
      launchNext();
    }
  });
}

module.exports = {
  buildBundles,
  normalizeJobs,
  runBundlesInWorkers,
};
