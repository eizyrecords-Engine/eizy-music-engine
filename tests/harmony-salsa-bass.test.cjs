const test=require('node:test')
const assert=require('node:assert/strict')
const {play}=require('../studio/harmony-comping.js')
const {parseChord}=require('../studio/harmony-engine.js')

// Harmony-only exercises. No recorded backing or score is required.
function chart(names,{pickup=0,span=4,voicing=[]}={}){
  const chords=names.map((name,i)=>{
    const pitch=parseChord(name).bass
    return {name,bass:pitch===null?null:30+(pitch+6)%12,
      at:pickup+i*span,dur:span,voicing:pitch===null?[]:voicing}
  })
  const beats=pickup+names.length*span
  const score={pickup,beats,meter:'4/4',barBeats:4,bpm:96,notes:[{at:0,dur:beats,midi:79}]}
  return {score,source:{chords}}
}
const perform=({score,source},opts={})=>play(score,source,{groove:'salsa',hand:'atril',...opts})
const end=n=>n.at+n.dur
function verify(take,input){
  let position=input.score.pickup
  const chords=input.source.chords
  assert.deepEqual(take.chords,chords)
  for(const n of take.bassLine){
    assert.ok(n.at>=position-1e-6&&n.dur>0&&end(n)<=input.score.beats+1e-6)
    assert.ok(n.gate>0&&n.gate<=1&&n.velocity>0&&n.velocity<1.3)
    const c=chords[n.chordIndex]
    assert.ok(c.bass!=null)
    assert.ok(Number.isInteger(n.bass)&&n.bass>=28&&n.bass<=47)
    if(n.early){
      assert.equal(n.bass,c.bass)
      assert.ok(n.at<c.at&&end(n)>=c.at)
    }
    if(parseChord(c.name).slash)assert.equal(n.bass,c.bass)
    if(n.passing){
      assert.ok(Math.abs(n.bass-chords[n.chordIndex+1].bass)<=2)
      assert.ok(n.dur<=.5)
    }
    position=end(n)
  }
}
test('Salsa takes over a previous jazz walk without moving the score or its pickups',()=>{
  const input=chart(['Cmaj7','Dm7','G7','C6'],{pickup:.75,voicing:[55,59,62]})
  const snapshot=structuredClone(input)
  const jazz=perform(input,{groove:'jazz',bassMode:'walk'})
  const band=perform(input,{bassMode:'walk'})
  assert.ok(band.tumbao)
  assert.equal(band.swing,50)
  assert.deepEqual(band,perform(input,{pulse:'quarter'}))
  assert.notDeepEqual(band.bassLine,jazz.bassLine)
  assert.ok(band.bassLine.some(n=>n.early))
  assert.deepEqual(band.bassLine.map(n=>n.at).slice(0,3),[.75,2.25,3.75])
  verify(band,input)
  assert.deepEqual(input,snapshot)
})

test('The two clave directions phrase differently. Approaches and anticipations recur deterministically',()=>{
  const input=chart(['C6','Dm7','G7','C6','Fmaj7','G7/B','Am7','Cmaj7'])
  for(const pulse of ['quarter','eighth']){
    const a=perform(input,{clave:'son23',pulse}),b=perform(input,{clave:'son32',pulse})
    assert.notDeepEqual(a.bassLine,b.bassLine)
    assert.deepEqual(a.bassLine,perform(input,{clave:'son23',pulse}).bassLine)
    for(const take of [a,b]){
      verify(take,input)
      assert.ok(take.bassLine.some(n=>n.passing))
      assert.ok(take.bassLine.some(n=>n.early))
      assert.ok(new Set(take.bassLine.map(n=>n.gate)).size>=3)
      assert.ok(new Set(take.bassLine.map(n=>n.velocity)).size>=3)
      for(const c of input.source.chords){
        const entry=take.bassLine.find(n=>n.at<=c.at&&end(n)>c.at)
        assert.equal(entry.bass,c.bass)
      }
    }
  }
})

test('A half-bar change arrives on the and of two. Silence and a rest stop the anticipation',()=>{
  const input=chart(['C6','Dm7','N.C.','G7/B','Cmaj7'],{span:2})
  const band=perform(input)
  verify(band,input)
  assert.ok(band.bassLine.some(n=>n.early&&n.at===1.5&&n.bass===38))
  assert.ok(band.bassLine.every(n=>end(n)<=4||n.at>=6))
  assert.equal(band.bassLine.find(n=>n.at===6).bass,35)
  const gap=structuredClone(input)
  gap.source.chords.splice(2,1)
  const line=perform(gap).bassLine
  assert.ok(line.every(n=>end(n)<=4||n.at>=6))
})

test('A clashing held voice blocks early arrival. Held and pedal choices are retained',()=>{
  const input=chart(['C6','Dm7','G7'])
  input.score.notes=[{at:3,dur:1,midi:51}]
  const take=perform(input)
  assert.ok(!take.bassLine.some(n=>n.chordIndex===1&&n.early))
  assert.equal(take.bassLine.find(n=>n.at===4).bass,38)
  for(const opts of [{bassMode:'hold'},{style:'pedal'}]){
    const line=perform(input,opts).bassLine
    assert.deepEqual(line.map(n=>[n.at,n.dur,n.bass]),input.source.chords.map(c=>[c.at,c.dur,c.bass]))
  }
})

test('Faster double-time phrases leave space, and a long static harmony changes its response',()=>{
  const changes=chart(['C6','Dm7','G7','C6','Dm7','G7','C6'])
  const fast=perform(changes,{bpm:148,pulse:'eighth',clave:'son32'})
  assert.ok(!fast.bassLine.some(n=>n.passing))
  verify(fast,changes)
  const held=chart(['C6'],{span:32})
  const band=perform(held,{clave:'son23'})
  verify(band,held)
  assert.ok(new Set(band.bassLine.map(n=>n.bass)).size>=3)
  assert.ok(band.bassLine.some(n=>n.at===28.5))
  assert.ok(!band.bassLine.some(n=>n.at>0&&n.at%4===0))
})
