const test=require('node:test')
const assert=require('node:assert/strict')
const salsa=require('../studio/salsa.js')
const score={title:'Dúo',meter:'4/4',barBeats:4,bpm:90,beats:19,pickup:.5,key:'C',
  notes:[{at:.5,dur:4,midi:72}],chords:[{at:.5,dur:4,name:'C'}]}
test('Balanced sets keep the phase and restore their actual samples and levels from a saved song',async()=>{
  const {sanitize}=await import('../web/library.mjs')
  for(const name of ['jazz','funk','duo'])for(const key of ['son32','rumba23']){
    const state=salsa.clean({mix:{on:false},pattern:key})
    salsa.blend(state,name)
    assert.equal(salsa.direction(state),key)
    assert.ok(salsa.matches(state,name))
    assert.equal(state.mix.on,false)
    assert.equal(salsa.clave(state),name==='duo'?'':key)
    const saved=sanitize({score,settings:{groove:'salsa',salsa:state,hand:'clave',comp:'auto'}})
    assert.deepEqual(salsa.clean(saved.settings.salsa),state)
    state.conga.level++
    assert.ok(!salsa.matches(state,name))
  }
})
test('All supplemental recordings use the slower grid at eighth pulse, with an intact pickup',async()=>{
  const beat=44100*60/90
  for(const k of salsa.names)for(const meta of salsa.bank[k].filter(m=>m.slow)){
    const s=salsa.clean()
    salsa.choose(s,[k]);s[k].id=meta.id
    const clock=salsa.kitClock(s,90,'eighth')
    assert.equal(clock.rates[k],90)
    assert.ok(clock.preview>=meta.beats)
    const x=new Float32Array(beat*score.beats)
    await salsa.fill(x,score,beat,s,undefined,async m=>{
      const buf=new Float32Array(m.frames);buf[0]=1;return buf
    },null,'eighth')
    const hits=[]
    x.forEach((v,i)=>{if(v)hits.push(i)})
    const wanted=[]
    for(let at=score.pickup;at<score.beats;at+=meta.beats)wanted.push(Math.round(beat*at))
    assert.deepEqual(hits,wanted)
    if(k==='mix')assert.equal(salsa.clave(s),'')
  }
})
test('A half time kit and offbeat bongo can coexist with fast salsa clave and conga',()=>{
  const s=salsa.clean()
  salsa.blend(s,'funk')
  const clock=salsa.kitClock(s,90,'eighth')
  assert.deepEqual([s.kit.id,s.bongo.id,s.conga.id,s.clave.id],[25,9,67,168])
  assert.deepEqual(['kit','bongo','conga','clave'].map(k=>clock.rates[k]),[90,90,180,180])
  s.kitRate='full'
  assert.equal(salsa.kitClock(s,90,'eighth').rates.bongo,90)
  assert.equal(salsa.kitClock(s,90,'eighth').rates.kit,180)
})
