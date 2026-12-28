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
async function libraryFixture(){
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
 return {sqlite,send,id,personal,publish}
}
test('Library separates accounts. Publishing freezes a revocable snapshot with an alias only',async()=>{
 const {sqlite,send,id,personal,publish}=await libraryFixture()
 const song={score:{title:'Escala',key:'C',meter:'4/4',beats:4,bpm:110,notes:[{at:0,dur:4,midi:60}],chords:[],secret:'private'},settings:{method:2},private:'foo'}
 const written=[{at:0,dur:1,midi:60,tie:true},{at:1,dur:3,midi:60}]
 Object.assign(song.score,{reading:'optical',written})
 assert.equal((await send(null,personal)).status,401)
 assert.equal((await send('A',personal,'PUT',song,'https://other.invalid')).status,403)
 assert.equal((await send('A',personal,'PUT',song)).status,200)
 const saved=await (await send('A',personal)).json()
 assert.deepEqual(saved.data.score.written,written)
 assert.equal(saved.data.score.reading,'optical')
 assert.equal(saved.data.score.lower,undefined)
 assert.equal(saved.data.settings.lowerInstrument,'piano')
 assert.equal(saved.data.settings.keepLower,false)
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

test('Two hands, chord symbols, individual ties and timbres survive save, load and resave',async t=>{
 const {sqlite,send,personal}=await libraryFixture()
 t.after(()=>sqlite.close())
 const {assemble,attacks}=require('../studio/harmony-reading.js')
 const score={title:'Dos manos',key:'C',reading:'reviewed',...assemble([
   {midi:65,keys:[60,65],dur:2,tieKeys:[60]},
   {midi:69,keys:[60,69],dur:2}
 ],[{at:0,name:'Fmaj7'},{at:2,name:'C6'}],'4/4',[
   {midi:null,dur:1},
   {midi:53,keys:[45,53],dur:1,tieKeys:[53],slurStart:true},
   {midi:53,keys:[48,53],dur:2,slurEnd:true}
 ])}
 const settings={instrument:'bass',lowerInstrument:'sax',keepLower:true,octave:1}
 const raw=structuredClone(score)
 raw.lower[1].heads=[{text:'private'}]
 raw.scan={text:'private'}
 assert.equal((await send('A',personal,'PUT',{score:raw,settings})).status,200)
 const {data}=await (await send('A',personal)).json()
 for(const k of ['written','lower','notes','chords'])assert.deepEqual(data.score[k],score[k])
 for(const [k,v] of Object.entries(settings))assert.equal(data.settings[k],v)
 assert.deepEqual(attacks(data.score.written).filter(n=>n.midi===60),[{at:0,dur:4,midi:60}])
 assert.deepEqual(attacks(data.score.lower).filter(n=>n.midi===53),[{at:1,dur:3,midi:53}])
 assert(!JSON.stringify(data).includes('private'))
 assert.equal((await send('A',personal,'PUT',data)).status,200)
 assert.deepEqual((await (await send('A',personal)).json()).data,data)
 data.score.lower[1].tieKeys=[45]
 assert.equal((await send('A',personal,'PUT',data)).status,400)
 assert.deepEqual((await (await send('A',personal)).json()).data.score.lower,score.lower)
})

test('Written hands reject malformed chords, overlapping events and impossible ties',async()=>{
 const {sanitize}=await import('../web/library.mjs')
 const score={title:'Control',key:'C',meter:'4/4',beats:4,notes:[{at:0,dur:4,midi:60}],chords:[]}
 const clean=(part,rows,settings)=>sanitize({score:{...score,[part]:rows},settings})
 const a={at:0,dur:1,midi:67,keys:[60,64,67]},b={at:1,dur:3,midi:69,keys:[60,69]}
 for(const part of ['written','lower']){
   for(const invalid of ['bad',Array(10001).fill(a),[a,a],[a,{...b,at:2}],
      [{...a,midi:null}],[{...a,keys:[]}],[{...a,keys:[60,60,67]}],[{...a,keys:[67,64]}],
      [{...a,keys:[-1,67]}],[{...a,keys:[60.5,67]}],[{...a,keys:[60,'67']}],
      [{...a,keys:Array.from({length:13},(_,i)=>55+i)}],
      [{...a,tieKeys:[60]}],[{...a,tieKeys:[60,60]},b],[{...a,tieKeys:[64]},b],
      [{...a,tieKeys:[69]},b],[{...a,tieKeys:[60]},{...b,at:2,dur:2}],
      [{...a,tieKeys:[60]},{at:1,dur:3,midi:null}],[{...a,tie:true,tieKeys:[60]},b]
   ])assert.throws(()=>clean(part,invalid))
   const fromSingle=[{at:0,dur:1,midi:60,tieKeys:[60]},b]
   assert.deepEqual(clean(part,fromSingle).score[part],fromSingle)
   assert.equal(clean(part,[{at:0,dur:1,midi:116}],{octave:1}).settings.octave,0)
 }
 const {settings}=clean('lower',[a,b],{instrument:'other',lowerInstrument:['bass'],keepLower:'true'})
 assert.equal(settings.instrument,'piano')
 assert.equal(settings.lowerInstrument,'piano')
 assert.equal(settings.keepLower,false)
})
