// Build a single ES worker from the same sources used by the local Studio.
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {extname} from 'node:path'
const mime={'.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.html':'text/html; charset=utf-8','.woff':'font/woff','.woff2':'font/woff2','.svg':'image/svg+xml','.txt':'text/plain; charset=utf-8','.mp3':'audio/mpeg','.webp':'image/webp'}
const files=readFileSync('web/assets.txt','utf8').trim().split('\n')
const assets={}
for (const name of files){
  if(!/^[a-zA-Z0-9_.-]+$/.test(name)||!mime[extname(name)])throw Error(name)
  const buf=readFileSync(name==='LICENSE.txt'?'LICENSE':'studio/'+name)
  assets[name]=extname(name)==='.mjs'?[mime['.mjs'],buf.toString('utf8'),true]:[mime[extname(name)],buf.toString('base64')]
}
const api=readFileSync('web/library.mjs','utf8').replaceAll('export ','')
  .replace("import '../studio/harmony-signs.js'",()=>readFileSync('studio/harmony-signs.js','utf8'))
const worker=readFileSync('web/worker.mjs','utf8').replace("import { library } from './library.mjs'",()=>api).replace('/*ASSET_MAP*/{}',()=>JSON.stringify(assets))
mkdirSync('dist/server',{recursive:true})
writeFileSync('dist/server/index.js',worker)
if(existsSync('.openai/hosting.json')){
 mkdirSync('dist/.openai',{recursive:true})
 writeFileSync('dist/.openai/hosting.json',readFileSync('.openai/hosting.json'))
}
