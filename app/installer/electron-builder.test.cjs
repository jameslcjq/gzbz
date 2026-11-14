const { build } = require('../package.json')
module.exports = {
  ...build,
  appId: 'com.laojiu.gongzibaozhang.test',
  productName: '老九工资报账测试版',
  extraMetadata: { productName: '老九工资报账测试版' },
  directories: { output: 'release-test' },
  nsis: {
    ...build.nsis,
    perMachine: false,
    shortcutName: '老九工资报账测试版',
    artifactName: '老九工资报账测试版安装包-${version}.${ext}',
    include: 'installer/installer.test.nsh',
    runAfterFinish: false
  }
}
