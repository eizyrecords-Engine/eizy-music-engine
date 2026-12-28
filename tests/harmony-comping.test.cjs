const test = require('node:test')
const assert = require('node:assert/strict')
const { arrange, parseChord } = require('../studio/harmony-engine.js')
const { play, degree, explain } = require('../studio/harmony-comping.js')

// A held upper pedal keeps the rhythmic decisions under test independent
// of phrasing in a reference melody. One chord lasts one four-beat bar.
const score = {
  key:'C', beats:16, barBeats:4, meter:'4/4', bpm:108,
  notes:[{at:0,dur:16,midi:79}],
  chords:['Cmaj7','Dm7','G7','C6'].map((name,i)=>({at:4*i,dur:4,name}))
}
const chart = {chords:[
  {name:'Cmaj9',at:0,dur:4,bass:36,voicing:[52,55,59,62]},
  {name:'Dm9',at:4,dur:4,bass:38,voicing:[53,57,60,64]},
  {name:'G13',at:8,dur:4,bass:31,voicing:[53,57,59,64]},
  {name:'C6/9',at:12,dur:4,bass:36,voicing:[52,55,57,62]}
]}
const styles=['bajo','pedal','suspensiones','cromatico','cuartas','disminuidos','sintesis']
const pcs=hand=>hand.map(n=>n%12).sort((a,b)=>a-b)
const end=n=>n.at+n.dur
const timing=c=>[c.at,c.dur,c.name,c.bass]
function valid(take,beats) {
  for(const line of [take.piano,take.bassLine]) {
    let stop=0
    for(const n of line) {
      assert.ok(n.at>=stop-1e-6 && n.dur>0 && end(n)<=beats+1e-6,'event outside its timeline')
      stop=end(n)
    }
  }
  for(const n of take.piano) {
    const c=take.chords[n.chordIndex]
    assert.equal(n.name,c.name)
    assert.equal(!!n.early,n.at<c.at-1e-6)
    assert.ok(end(n)<=end(c)+1e-6)
    assert.ok(n.voicing.length>0)
    const tones=parseChord(c.name).pcs
    assert.ok(n.voicing.every((m,i)=>Number.isInteger(m) && tones.includes(m%12) && (!i||m>n.voicing[i-1])))
  }
  for(const n of take.bassLine)assert.ok(Number.isInteger(n.bass))
}

test('Seven treatments, three hands and four grooves preserve the chart, source and melody',()=>{
  const copy=structuredClone(score)
  for(const style of styles) {
    const source=arrange(score,style), original=structuredClone(source)
    for(const hand of ['atril','rootless','drop'])for(const groove of ['jazz','bossa','salsa','timba']) {
      const take=play(score,source,{style,hand,groove})
      assert.ok(take.piano.length && take.bassLine.length)
      assert.deepEqual(take.chords.map(timing),source.chords.map(timing))
      assert.ok(take.piano.some(n=>!Number.isInteger(n.at)))
      valid(take,score.beats)
    }
    assert.deepEqual(source,original)
  }
  assert.deepEqual(score,copy)
})

test('Jazz leaves space, accents safe anticipations and responds to the soloist',()=>{
  const jazz=play(score,chart), space=play(score,chart,{comp:'space'})
  assert.ok(jazz.swing>50 && jazz.swing<=67)
  assert.ok(jazz.anticipated>0)
  assert.equal(jazz.anticipated,jazz.piano.filter(n=>n.early).length)
  assert.ok(jazz.piano.some(n=>n.early && end(n)>chart.chords[n.chordIndex].at))
  assert.ok(jazz.piano.filter(n=>n.early).every(n=>n.articulation==='accent'))
  for(const n of jazz.piano) {
    assert.ok(n.velocity>0 && n.gate>0 && n.gate<=1)
    assert.ok(['tenuto','staccato','accent'].includes(n.articulation))
  }
  assert.ok(new Set(jazz.piano.map(n=>n.velocity)).size>1)
  assert.ok(space.piano.length<jazz.piano.length)
  assert.ok(space.piano.reduce((total,n)=>total+n.dur,0)<score.beats)
  valid(space,score.beats)
  const first=jazz.piano.find(n=>n.early)
  const blocked=play({...score,notes:[{midi:first.voicing.at(-1)+1,at:first.at,dur:.5}]},chart)
  assert.ok(!blocked.piano.some(n=>n.chordIndex===first.chordIndex && n.early))
})

test('Drop 2 opens the chord while retaining its pitch classes. Unsafe drops keep a playable fallback',()=>{
  const take=play(score,chart,{hand:'drop',comp:'held'})
  const open=take.chords.filter(c=>c.voicing.at(-1)-c.voicing[0]>=12)
  assert.ok(open.length>0)
  assert.equal(take.fallback,chart.chords.length-open.length)
  take.chords.forEach((c,i)=>{
    assert.deepEqual(pcs(c.voicing),pcs(chart.chords[i].voicing))
    if(open.includes(c)) {
      const [a,b,d,e]=c.voicing
      assert.ok(a>=c.bass+7 && b<d && d<a+12 && a+12<e)
    }
  })
  const triad={chords:[{...chart.chords[0],voicing:[52,55,59]}]}
  const fallback=play(score,triad,{hand:'drop'})
  assert.equal(fallback.fallback,1)
  assert.deepEqual(fallback.chords[0].voicing,triad.chords[0].voicing)
})

test('Rootless voicings retain guides and report the actual altered degrees',()=>{
  const voiced={chords:[{...chart.chords[0],voicing:[48,52,55,59]}]}
  const hand=play(score,voiced,{hand:'rootless'}).chords[0].voicing
  assert.ok(!pcs(hand).includes(0))
  assert.ok([4,11].every(p=>pcs(hand).includes(p)))
  assert.deepEqual([55,58,61,65].map(m=>degree('A7b9b13',m)),['♭7','♭9','3','♭13'])
  assert.equal(degree('G13#11',61),'♯11')
  assert.equal(degree('N.C.',60),'')
})

test('Walking bass targets each chord. A pedal remains fixed even when walking is requested',()=>{
  const walk=play(score,chart,{bassMode:'walk'})
  assert.ok(walk.bassLine.length>chart.chords.length)
  for(const c of chart.chords)assert.equal(walk.bassLine.find(n=>n.at===c.at).bass,c.bass)
  assert.ok(walk.bassLine.some(n=>n.at%4 && n.bass!==chart.chords[Math.floor(n.at/4)].bass))
  const pedal=play(score,arrange(score,'pedal'),{style:'pedal',bassMode:'walk'})
  assert.equal(new Set(pedal.bassLine.map(n=>n.bass)).size,1)
  assert.equal(pedal.bassLine.length,pedal.chords.length)
  const held=play(score,chart,{comp:'held',hand:'atril',bassMode:'hold'})
  assert.deepEqual(held.piano.map(timing),chart.chords.map(timing))
  assert.deepEqual(held.bassLine.map(n=>[n.at,n.dur,n.bass]),chart.chords.map(c=>[c.at,c.dur,c.bass]))
})

test('No ghost attacks over a pickup, a gap or N.C. in compound meter at fast tempo',()=>{
  const part={...score,meter:'6/8',barBeats:3,pickup:.5,beats:9.5,notes:[]}
  const piece={chords:[{...chart.chords[0],at:.5,dur:2},
    {at:3.5,name:'N.C.',dur:3,bass:null,voicing:[]},{...chart.chords[2],at:6.5,dur:3}]}
  for(const groove of ['jazz','salsa','timba','bossa']) {
    const take=play(part,piece,{groove,bpm:200})
    valid(take,part.beats)
    assert.equal(take.swing,50)
    for(const n of [...take.piano,...take.bassLine])
      assert.ok(n.at>=.5 && (end(n)<=2.5 || n.at>=6.5))
  }
})

test('Taller distinguishes minor cadences, guide tones, suspension and an unknown destination',()=>{
  const phrase=['Em11b5','A7b9b13','Dm11','G13sus4','G13','C6/9','N.C.'].map(name=>({name}))
  assert.match(explain(phrase,0),/iiø–V–i/)
  assert.match(explain(phrase,1),/alterada hacia D menor/)
  assert.match(explain(phrase,3),/4–3/)
  assert.equal(explain(phrase,5),'')
  assert.equal(explain(phrase,6),'')
  const take=play({...score,notes:[{at:0,dur:4,midi:81}]},{chords:[{at:0,dur:4,bass:36,voicing:[52,55,58,62],name:'C13#11'}]})
  assert.deepEqual(pcs(take.chords[0].voicing),[4,6,9,10])
})
