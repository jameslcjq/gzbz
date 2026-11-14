const path=require('node:path'),{createRequire}=require('node:module')
const appRequire=createRequire(path.join(__dirname,'../app/package.json'))
appRequire('esbuild').buildSync({entryPoints:[path.join(__dirname,'hr-excel-source.cjs')],outfile:path.join(__dirname,'public/hr-excel.js'),bundle:true,platform:'browser',format:'iife',globalName:'HrExcel',target:'es2020',banner:{js:'// Generated from hr-excel-source.cjs; do not edit.'}})
