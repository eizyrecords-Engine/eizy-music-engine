const test=require('node:test')
const assert=require('node:assert/strict')
const engine=require('../studio/harmony-engine.js')
const comping=require('../studio/harmony-comping.js')
const reading=require('../studio/harmony-reading.js')
const audio=require('../studio/harmony-audio.js')
const midi=require('../studio/harmony-midi.js')
require('../studio/harmony-score.js')
const {xml}=globalThis.EizyHarmonyScore

const pickup=.75, beats=pickup+8
const written=[{at:0,midi:72,dur:.75},...Array.from({length:32},(_,i)=>({midi:76,at:pickup+i/4,dur:.25}))]
const score={title:'Ejercicio de pulso',reading:'text',bpm:90,key:'C',meter:'4/4',barBeats:4,pickup,beats,
  notes:written,written,chords:[{name:'Cmaj7',at:pickup,dur:8}],warnings:[]}
const source=engine.arrange(score,'base')
const t=(pulse,groove='salsa',opts={})=>comping.play(score,source,{pulse,groove,hand:'atril',style:'base',...opts})
const offsets=rows=>rows.map(n=>n.at-pickup)
const grid=rows=>rows.map(n=>[n.name,n.at,n.dur])

test('A sixteenth-note score keeps its timeline while piano and bass use one or two clave cycles',()=>{
  const prev=structuredClone({score,source})
  for(const groove of ['salsa','timba'])for(const bpm of [89,101,170]){
    const slow=t('quarter',groove,{bpm}),fast=t('eighth',groove,{bpm})
    for(const version of [slow,fast])assert.deepEqual(grid(version.chords),grid(source.chords))
    const one=offsets(slow.piano).map(x=>x/2)
    assert.deepEqual(offsets(fast.piano),[...one,...one.map(x=>x+4)])
    assert.deepEqual(offsets(slow.bassLine),[0,1.5,3,5.5,7])
    assert.deepEqual(offsets(fast.bassLine),[0,.75,1.5,2.75,3.5,4.75,5.5,6.75,7.5])
    assert.deepEqual(audio.hands(score,fast),audio.hands(score,slow))
  }
  assert.deepEqual({score,source},prev)
})

test('Original respects independent additions, including a printed left hand and MusicXML',()=>{
  const both={...score,lower:[{at:0,midi:45,dur:beats}]}
  for(const pulse of ['quarter','eighth']){
    const band=t(pulse)
    for(const piano of [true,false])for(const bass of [true,false]){
      const take=reading.original(both,band,{piano,bass})
      assert.deepEqual(take.piano,piano?band.piano:[])
      assert.deepEqual(take.bassLine,bass?band.bassLine:[])
      assert.deepEqual(audio.hands(both,take).lower,both.lower)
      const str=xml(both,take,{bpm:90})
      assert.equal(str.match(/<part id=/g).length,2+Number(piano)+Number(bass))
      assert.equal(str.match(/<measure number="0"/g).length,2+Number(piano)+Number(bass))
    }
  }
})
test('Hold, pedal bass, silent chords, and other grooves keep their own behavior',()=>{
  assert.equal(t('eighth','salsa',{bassMode:'hold'}).bassLine.length,1)
  assert.equal(t('eighth','timba',{style:'pedal'}).bassLine.length,1)
  for(const other of ['jazz','bossa','none'])
    assert.deepEqual(t('eighth',other),t('quarter',other))
  const chart={chords:[{...source.chords[0],dur:2},
    {at:pickup+2,dur:3,name:'N.C.',voicing:[],bass:null},{...source.chords[0],at:pickup+5,dur:3}]}
  for(const pulse of ['quarter','eighth']){
    const band=comping.play(score,chart,{groove:'salsa',pulse})
    for(const line of [band.piano,band.bassLine])for(const [i,n] of line.entries()){
      assert.ok(n.at>=pickup&&n.at+n.dur<=beats&&n.dur>0)
      assert.ok(n.at+n.dur<=pickup+2||n.at>=pickup+5)
      if(i>0)assert.ok(line[i-1].at+line[i-1].dur<=n.at+1e-6)
    }
  }
})
test('Live pulse swap preserves rendered hands exactly and exports the current rhythmic take',async()=>{
  const s={...score,lower:[{at:0,midi:48,dur:beats}]}
  const one=reading.original(s,t('quarter'),{piano:true,bass:true})
  const two=reading.original(s,t('eighth'),{piano:true,bass:true})
  const a=await audio.render(s,one)
  const before=[a.lead.slice(),a.lower.slice()]
  const b=await audio.render(s,two,{writtenStems:a})
  assert.equal(b.lead,a.lead)
  assert.equal(b.lower,a.lower)
  assert.deepEqual(before,[b.lead,b.lower])
  assert.ok(b.piano.some((v,i)=>v!==a.piano[i]))
  assert.ok(b.bass.some((v,i)=>v!==a.bass[i]))
  assert.ok((await midi.encode(s,two)).length>(await midi.encode(s,one)).length)
})
test('A saved pulse round-trips as a known setting',async()=>{
  const {sanitize}=await import('../web/library.mjs')
  for(const pulse of ['quarter','eighth','unsafe',123,undefined]){
    const saved=sanitize({score,settings:{pulse,groove:'salsa'}})
    assert.equal(saved.settings.pulse,['quarter','eighth'].includes(pulse)?pulse:undefined)
  }
})
