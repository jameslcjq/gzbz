const config = require('../package.json').build
module.exports = {
  ...config,
  forceCodeSigning: false,
  directories: { ...config.directories, output: 'release/unsigned-test' }
}
