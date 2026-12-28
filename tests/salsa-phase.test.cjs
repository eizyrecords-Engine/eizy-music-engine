const test=require('node:test')
const assert=require('node:assert/strict')
const salsa=require('../studio/salsa.js')
test('Direction survives a silent clave, solo, stems and a premixed take',async()=>{
  const s=salsa.clean()
  salsa.choose(s,salsa.presets.stems)
  salsa.orient(s,'32')
  assert.equal(salsa.clave(s),'son32')
  assert.deepEqual(salsa.midi({beats:8},s).map(n=>n.at),salsa.patterns.son32)
  salsa.toggle(s,'clave',false)
  assert.equal(salsa.clave(s),'')
  assert.equal(salsa.direction(salsa.clean(s)),'son32')
  for(const keys of [['conga'],['mix'],['mix','kit']]){
    salsa.choose(s,keys)
    const x=new Float32Array(145986)
    x[0]=1;x[72993]=-.5
    const beat=44100*60/145
    const out=new Float32Array(x.length)
    await salsa.fill(out,{pickup:0},beat,s,undefined,async m=>m.id===78?new Float32Array(m.frames):x)
    assert.ok(out[0]<0&&out[72993]>0)
    assert.equal(x[0],1)
  }
  s.mix.id=161
  assert.equal(salsa.clave(s),'')
  assert.equal(salsa.direction(s),'son32')
  salsa.choose(s,['clave'])
  s.pattern='rumba23'
  salsa.orient(s,'32')
  assert.equal(salsa.direction(s),'rumba32')
  salsa.toggle(s,'clave',false)
  assert.equal(salsa.direction(salsa.clean(s)),'rumba32')
})
test('The longest kit plays through before preview repeats and settings round-trip',async()=>{
  const {sanitize}=await import('../web/library.mjs')
  const state=salsa.clean({kit:{id:82,on:true},order:'32',kitRate:'half'})
  const score={title:'Pulso',meter:'4/4',barBeats:4,bpm:100,pickup:0,key:'C',beats:4,
    notes:[{at:0,dur:4,midi:72}],chords:[{at:0,dur:4,name:'C'}]}
  const {settings}=sanitize({score,settings:{hand:'clave',groove:'salsa',salsa:state,pulse:'eighth'}})
  assert.deepEqual(settings.salsa,state)
  assert.equal(settings.hand,'clave')
  assert.equal(salsa.kitClock(state,100,'eighth').preview,16)
  assert.equal(salsa.kitClock(state,100,'quarter').preview,32)
  const bad=salsa.clean({order:'xx',kitRate:'8'})
  assert.equal(salsa.direction(bad),'son23')
  assert.equal(salsa.kitClock(bad,100,'eighth').bpm,100)
})
