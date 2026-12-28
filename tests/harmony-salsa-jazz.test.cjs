const test=require('node:test')
const assert=require('node:assert/strict')
const comp=require('../studio/harmony-comping.js')
const engine=require('../studio/harmony-engine.js')
const audio=require('../studio/harmony-audio.js')
const pickup=.75,beats=pickup+16
const score={title:'Aire',meter:'4/4',barBeats:4,pickup,beats,bpm:94,key:'C',
  notes:[{at:0,dur:beats,midi:81}],chords:[{at:pickup,dur:16,name:'Cmaj9'}]}
const play=(s,opt={})=>comp.play(s,engine.arrange(s,'base'),{groove:'salsa',clave:'son23',hand:'clave',...opt})
test('Jazz en clave leaves space in son and rumba, retaining the optional dense montuno',()=>{
  for(const pulse of ['quarter','eighth'])for(const clave of ['son23','son32','rumba23','rumba32']){
    const opts={pulse,clave}
    const a=play(score,opts),b=play(score,{...opts,comp:'montuno'})
    assert.ok(a.piano.length>0&&a.piano.length<=b.piano.length*.45)
    assert.ok(a.piano.every(n=>n.velocity<.88&&n.softChord&&n.articulation!=='accent'))
    assert.ok(a.piano.some(n=>n.dur>=(pulse==='eighth'?1:2)&&n.gate>.9))
    assert.deepEqual(a.chords,b.chords)
    for(const hit of a.piano){
      const pos=(hit.at-pickup)*(pulse==='eighth'?2:1)
      assert.equal(hit.claveSide,Number(clave.slice(-2)[Math.floor(pos/4)%2]))
      assert.ok(hit.voicing.every(m=>engine.parseChord(hit.name).pcs.includes(m%12)))
    }
    assert.deepEqual(audio.hands(score,a),audio.hands(score,b))
    assert.deepEqual(a,play(score,opts))
  }
})
test('One soft inner answer only in space, no sixteenth fills beneath a busy melody',()=>{
  const spare=play(score)
  assert.ok(spare.piano.some(n=>n.velocity<.5&&n.voicing.length<=2))
  const busy={...score,notes:Array.from({length:64},(_,j)=>({at:pickup+j*.25,dur:.25,midi:79}))}
  const t=play(busy)
  assert.ok(t.piano.length<spare.piano.length)
  assert.ok(!t.piano.some(n=>n.velocity<.5))
  assert.ok(!play(score,{bpm:146,pulse:'eighth'}).piano.some(n=>n.velocity<.5))
})
test('Short changes, a gap, silence and an anticipated arrival all respect their actual limits',()=>{
  const s={...score,chords:[{at:pickup,dur:4,name:'Cmaj9'},{at:pickup+4,dur:3,name:'G13'},
    {at:pickup+7,dur:.25,name:'Am7'},{at:pickup+8,dur:4,name:'N.C.'},{at:pickup+12,dur:4,name:'Fmaj7'}]}
  for(const pulse of ['quarter','eighth'])for(const clave of ['son23','son32']){
    const t=play(s,{pulse,clave})
    assert.deepEqual([...new Set(t.piano.map(n=>n.chordIndex))],[0,1,2,4])
    let end=pickup
    for(const n of t.piano){
      assert.ok(n.at>=end&&n.dur>0&&n.at+n.dur<=s.beats)
      assert.ok(n.at+n.dur<=pickup+7.25||n.at>=pickup+12)
      assert.equal(n.early,n.at<t.chords[n.chordIndex].at)
      end=n.at+n.dur
    }
  }
  const early=play(s,{clave:'son32'}).piano.find(n=>n.early)
  assert.equal(early.at,pickup+3.5)
  assert.ok(early.dur>1)
})
test('Playback uses the soft sample layer without changing the melody audio or the length',async()=>{
  const a=await audio.render(score,play(score))
  const b=await audio.render(score,play(score,{comp:'montuno'}))
  assert.deepEqual(a.lead,b.lead)
  assert.equal(a.piano.length,b.piano.length)
  const rms=x=>Math.sqrt(x.reduce((s,y)=>s+y*y,0)/x.length)
  assert.ok(rms(a.piano)>.003&&rms(a.piano)<rms(b.piano))
})
