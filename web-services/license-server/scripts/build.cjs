const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
if(!process.argv[2])throw Error('Specify an isolated output directory')
const source=path.resolve(__dirname,'../src'),output=path.resolve(process.argv[2])
fs.mkdirSync(output,{recursive:true})
for(const name of ['payee-directory.js','fpgl-invoice-sync.js','invoice-workflow.js','invoice-workflow-routes.js','invoice-attachments.js','invoice-registration-rules.cjs']){
const file=path.join(output,name),bytes=fs.readFileSync(path.join(source,name))
fs.writeFileSync(file,bytes)
console.log(JSON.stringify({file,sha256:crypto.createHash('sha256').update(bytes).digest('hex')}))
}
