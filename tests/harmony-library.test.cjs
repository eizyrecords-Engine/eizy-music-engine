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
 assert.equal((await send(null,personal)).status,401)
 assert.equal((await send('A',personal,'PUT',song,'https://other.invalid')).status,403)
 assert.equal((await send('A',personal,'PUT',song)).status,200)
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
