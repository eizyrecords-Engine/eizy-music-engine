const test=require('node:test')
const assert=require('node:assert/strict')
const {play}=require('../studio/harmony-comping.js')
const pickup=.75, beats=pickup+16
const score={meter:'4/4',pickup,barBeats:4,beats,bpm:100,notes:[{at:0,dur:beats,midi:84}]}
const chord={name:'Cmaj9',at:pickup,dur:16,bass:36,voicing:[52,55,59,62]}
const run=(clave,opts={},chords=[chord],s=score)=>play(s,{chords},{groove:'salsa',hand:'clave',comp:'montuno',clave,...opts})

test('En clave accents each half of son or rumba and inserts moving responses between the strokes',()=>{
  for(const [clave,pattern] of Object.entries({
    son23:[1,2,4,5.5,7],son32:[0,1.5,3,5,6],rumba23:[1,2,4,5.5,7.5],rumba32:[0,1.5,3.5,5,6]
  }))for(const pulse of ['quarter','eighth']){
    const unit=pulse==='eighth'?.5:1
    const take=run(clave,{pulse,comp:'montuno'})
    const hits=take.piano.filter(n=>n.at<pickup+8*unit)
    assert.equal(take.feel,'salsa')
    assert.deepEqual(hits.filter(n=>n.articulation==='accent').map(n=>(n.at-pickup)/unit),pattern)
    assert.ok(hits.length>5)
    assert.ok(new Set(hits.map(n=>n.voicing.join(','))).size>=4)
    assert.ok(hits.some(n=>n.voicing.includes(64)))
    for(const n of hits){
      assert.equal(n.claveSide,Number(clave.slice(-2)[Math.floor((n.at-pickup)/unit/4)]))
      assert.ok(n.voicing.every(p=>chord.voicing.some(m=>m%12===p%12)))
    }
    assert.notDeepEqual(take.piano,run(clave,{pulse,hand:'rootless'}).piano)
    assert.deepEqual(take.chords,[chord])
  }
})

test('Son 3–2 exchanges the two phrases and the higher answer yields to the melody',()=>{
  const slice=(t,i)=>t.piano.filter(n=>n.at>=pickup+i*4&&n.at<pickup+i*4+4)
    .map(n=>[n.at-pickup-i*4,n.dur,n.voicing,n.velocity])
  const a=run('son23'), b=run('son32')
  assert.deepEqual(slice(a,0),slice(b,1))
  assert.deepEqual(slice(a,1),slice(b,0))
  const low={...score,notes:[{at:0,midi:66,dur:beats}]}
  assert.ok(run('son23',{},[chord],low).piano.every(n=>n.voicing.at(-1)<=62))
})

test('An anticipation crosses into side two only across a safe adjacent change',()=>{
  const next={...chord,name:'Dm7',bass:38,voicing:[53,57,60],at:pickup+4,dur:4}
  const changes=[{...chord,dur:4},next]
  const a=run('son32',{},changes)
  const hit=a.piano.find(n=>n.early)
  assert.equal(hit.at,next.at-.5)
  assert.equal(hit.chordIndex,1)
  assert.equal(hit.claveSide,3)
  assert.ok(!run('son23',{},changes).piano.some(n=>n.early))
  const block={...score,notes:[{at:next.at-.5,dur:.5,midi:61}]}
  assert.ok(!run('son32',{},changes,block).piano.some(n=>n.early))
  const short=[{...chord,dur:1.25},{...next,at:pickup+1.25,dur:.125},{...chord,at:pickup+4,dur:2}]
  const t=run('son23',{},short)
  assert.ok(t.piano.some(n=>n.chordIndex===1&&n.at===short[1].at&&n.dur===.125))
  assert.equal(t.piano.at(-1).claveSide,3)
  assert.ok(t.piano.every((n,i)=>n.dur>0&&(!i||t.piano[i-1].at+t.piano[i-1].dur<=n.at)))
})

test('The other three hand choices still play the complete voicing on the salsa grid',()=>{
  for(const hand of ['rootless','drop','atril']){
    const t=run('son32',{hand})
    assert.ok(t.piano.length)
    for(const hit of t.piano)assert.deepEqual(hit.voicing,t.chords[hit.chordIndex].voicing)
  }
})
