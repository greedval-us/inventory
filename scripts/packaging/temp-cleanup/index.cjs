const { rm, rmSync } = require('node:fs');

// temp@0.9.4 passes its generated paths and a Windows retry count to rimraf 2.
function removalOptions({ maxBusyTries }) {
  return { recursive: true, force: true, maxRetries: maxBusyTries };
}

module.exports = (path, options, callback) => rm(path, removalOptions(options), callback);
module.exports.sync = (path, options) => rmSync(path, removalOptions(options));
