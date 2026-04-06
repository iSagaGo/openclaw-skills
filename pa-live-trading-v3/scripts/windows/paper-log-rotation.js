const {
  PROJECT_ROOT,
  getServicePaths,
  rotateLogFiles,
} = require('./paper-service-lib');

function rotateProjectLogs(projectRoot = PROJECT_ROOT, now = new Date()) {
  const paths = getServicePaths(projectRoot);
  return rotateLogFiles([
    paths.coreLogFile,
    paths.serviceLogFile,
    paths.webLogFile,
  ], { now });
}

if (require.main === module) {
  const projectRoot = process.argv[2] || PROJECT_ROOT;
  const result = rotateProjectLogs(projectRoot);
  console.log(JSON.stringify(result, null, 2));
}

module.exports = {
  rotateProjectLogs,
};