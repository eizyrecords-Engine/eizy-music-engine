const test=require('node:test'),assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const fs=require('node:fs'), path=require('node:path')
const model=require('../studio/harmony-model.js')
test('Learning rewards a safe voicing and does not mutate the baseline',()=>{
 const args=[[48,53,57,63],35,68,[50,54,61]]
 const initial=model.ranker().rank(...args)
 const up=model.train({},...args,1)
 const down=model.train({},...args,-1)
 assert.equal(up.count,1)
 assert(model.ranker(up).rank(...args)>initial)
 assert(model.ranker(down).rank(...args)<initial)
 assert.equal(model.ranker().rank(...args),initial)
})
test('Library separates accounts. Publishing freezes a revocable snapshot with an alias only',async()=>{
 const {library}=await import('../web/library.mjs')
 const sqlite=new DatabaseSync(':memory:')
 sqlite.exec(fs.readFileSync(path.resolve(__dirname,'../web/schema.sql'),'utf8'))
 const db={prepare(sql){const s=sqlite.prepare(sql);return {bind(...args){return {first:()=>s.get(...args),all:()=>({results:s.all(...args)}),run:()=>({meta:s.run(...args)})}}}}}
 const origin='https://test.invalid',id=crypto.randomUUID(), personal='scores/'+id, publish='publish/'+id
 async function send(account,op,method='GET',data,from=origin){
  const body=JSON.stringify(data)
  const headers={'Content-Type':'application/json','X-Eizy':'studio',Origin:from,'Content-Length':String(body?.length??0)}
  return library(new Request(origin+'/studio/api/'+op,{method,headers,body}),db,account)
 }
 const song={score:{title:'Escala',key:'C',meter:'4/4',beats:4,bpm:110,notes:[{at:0,dur:4,midi:60}],chords:[],secret:'private'},settings:{method:2},private:'foo'}
 const written=[{at:0,dur:1,midi:60,tie:true},{at:1,dur:3,midi:60}]
 Object.assign(song.score,{reading:'optical',written})
 assert.equal((await send(null,personal)).status,401)
 assert.equal((await send('A',personal,'PUT',song,'https://other.invalid')).status,403)
 assert.equal((await send('A',personal,'PUT',song)).status,200)
 const saved=await (await send('A',personal)).json()
 assert.deepEqual(saved.data.score.written,written)
 assert.equal(saved.data.score.reading,'optical')
 assert.equal((await (await send('A','scores')).json()).items.length,1)
 assert.equal((await send('B',personal)).status,404)
 assert.equal((await send('B',personal,'PUT',song)).status,409)
 assert.equal((await send('B',personal,'DELETE')).status,404)
 assert.equal((await (await send(null,'world')).json()).items.length,0)
 const info={author:'Alumno',rights:true}
 assert.equal((await send('A',publish,'PUT',{author:'Alumno'})).status,400)
 assert.equal((await send('B',publish,'PUT',info)).status,404)
 const {share}=await (await send('A',publish,'PUT',info)).json()
 song.score.title='Otro nombre'
 await send('A',personal,'PUT',song)
 const world=await (await send(null,'world')).json()
 assert.equal(world.items[0].title,'Escala')
 const body=await (await send(null,'world/'+share)).json()
 assert.equal(body.data.score.title,'Escala')
 assert.deepEqual(body.data.score.written,written)
 assert.equal(body.data.score.reading,'optical')
 assert.equal(body.data.score.secret,undefined)
 assert.equal(body.data.settings.method,2)
 assert.equal(body.author,'Alumno')
 assert(!JSON.stringify(body).includes(id))
 assert.equal((await send('B',publish,'DELETE')).status,404)
 assert.equal((await send('A',publish,'DELETE')).status,200)
 assert.equal((await send(null,'world/'+share)).status,404)
 assert.equal((await send('A',personal)).status,200)
 assert.equal((await send('A',personal,'DELETE')).status,200)
 assert.equal((await send('A',personal)).status,404)
 sqlite.close()
})

test('Written rests and slurs persist independently of playback, without scan data',async()=>{
 const {sanitize}=await import('../web/library.mjs')
 const score={title:'Lectura',key:'C',meter:'4/4',beats:4,notes:[{at:1,dur:1,midi:64},{at:2,dur:2,midi:65}],chords:[]}
 const written=[{at:0,dur:1,midi:null},{at:1,dur:1,midi:64,slurStart:true},{at:2,dur:2,midi:65,slurEnd:true}]
 const clean=overrides=>sanitize({score:{...score,...overrides}}).score
 assert.equal(clean({}).written,undefined)
 assert.equal(clean({reading:'unknown'}).reading,undefined)
 for(const reading of ['text','optical','empty','reviewed','mixed']){
  const result=clean({reading,written:written.map(n=>({...n,x:45,raw:'private',tie:'true'}))})
  assert.equal(result.reading,reading)
  assert.deepEqual(result.written,written)
  assert.deepEqual(result.notes,score.notes)
 }
 for(const invalid of ['file',Array(10001).fill(written[0]),[{at:0,dur:2,midi:128}],
   [{at:3,dur:2,midi:null}],[written[0],written[0]]])assert.throws(()=>clean({written:invalid}))
 assert.throws(()=>clean({notes:written}))
})
