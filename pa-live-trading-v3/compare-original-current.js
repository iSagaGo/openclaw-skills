#!/usr/bin/env node

const { main } = require('./strategy-version-compare');

async function run(argv = process.argv.slice(2)) {
  return main(['--compare-set', 'original-current', '--mode', 'simple', ...argv]);
}

module.exports = {
  run,
};

if (require.main === module) {
  run().catch((error) => {
    console.error('[compare-original-current] error:', error.message);
    process.exit(1);
  });
}
