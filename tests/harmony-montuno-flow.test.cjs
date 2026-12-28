const test=require('node:test')
const assert=require('node:assert/strict')
const engine=require('../studio/harmony-engine.js')
const comping=require('../studio/harmony-comping.js')
const reading=require('../studio/harmony-reading.js')
const audio=require('../studio/harmony-audio.js')
require('../studio/harmony-score.js')
const {xml}=globalThis.EizyHarmonyScore

// A held tone over one harmony isolates the two sides of the clave from
// chord changes. The alternate exercise introduces one silent bar.
function exercise(silence=false){
  const pickup=.5,beats=pickup+16
  const written=[{at:0,dur:pickup,midi:84},...Array.from({length:4},(_,i)=>
    ({at:pickup+i*4,dur:4,midi:84,tie:i<3}))]
  const chords=silence?[{at:pickup,dur:8,name:'C6/9'},{at:pickup+8,dur:4,name:'N.C.'},
    {at:pickup+12,dur:4,name:'Cmaj9/E'}]:[{at:pickup,dur:16,name:'C6/9'}]
  return {title:'Nota larga',meter:'4/4',barBeats:4,bpm:92,key:'C',reading:'text',warnings:[],
    pickup,beats,written,notes:reading.attacks(written),chords}
}
const pulses=['quarter','eighth'],claves=['son23','son32']
const grid=rows=>rows.map(({at,dur,name})=>[at,dur,name])
function take(score,mode,pulse,clave,backing={piano:true,bass:true}){
  const original=mode==='A', input=reading.harmonyInput(score)
  const style=original?'base':'sintesis'
  const chart=original?reading.base(input):engine.arrange(input,style)
  const band=comping.play(input,chart,{groove:'salsa',clave,pulse,style,comp:'montuno',
    hand:'clave',bassMode:'auto'})
  assert.deepEqual(grid(band.chords),grid(chart.chords))
  return original?reading.original(score,band,backing):reading.accompany(score,band,false)
}

test('A changes the rhythm and the sounding piano shapes when the clave reverses',()=>{
  const s=exercise(),before=structuredClone(s)
  for(const pulse of pulses){
    const span=pulse==='quarter'?4:2
    const [a,b]=claves.map(clave=>take(s,'A',pulse,clave))
    for(const start of [s.pickup,s.pickup+span]){
      const side=t=>t.piano.filter(n=>n.at>=start && n.at<start+span)
      const rhythm=t=>side(t).map(n=>n.at-start)
      const shapes=t=>side(t).map(n=>n.voicing.join(','))
      assert.notDeepEqual(rhythm(a),rhythm(b),pulse)
      // Compare equal numbers of attacks to rule out a mere rhythmic change.
      const n=Math.min(side(a).length,side(b).length)
      assert.ok(n>=2)
      assert.notDeepEqual(shapes(a).slice(0,n),shapes(b).slice(0,n),pulse)
    }
    for(const t of [a,b]){
      assert.deepEqual(grid(t.chords),grid(s.chords))
      assert.deepEqual(audio.hands(s,t).lead,s.notes)
      assert.ok(t.piano.every(n=>n.at>=s.pickup && n.voicing.length))
    }
  }
  assert.deepEqual(s,before)
})

test('A and B leave the pickup and N.C. clear and keep tied melody attacks in both pulses',()=>{
  const s=exercise(true),before=structuredClone(s)
  const {at,dur}=s.chords[1]
  for(const mode of ['A','B'])for(const pulse of pulses)for(const clave of claves){
    const t=take(s,mode,pulse,clave)
    assert.deepEqual(audio.hands(s,t).lead,s.notes)
    for(const line of [t.piano,t.bassLine]){
      assert.ok(line.some(n=>n.at<at) && line.some(n=>n.at>=at+dur))
      for(const n of line){
        assert.ok(n.at>=s.pickup && n.dur>0 && n.at+n.dur<=s.beats)
        assert.ok(n.at+n.dur<=at || n.at>=at+dur)
      }
    }
  }
  assert.deepEqual(s,before)
})

test('A can mute either generated part. Changing the pulse in B leaves the written clock fixed',()=>{
  const s=exercise()
  for(const clave of claves){
    const normal=take(s,'B','quarter',clave),fast=take(s,'B','eighth',clave)
    assert.deepEqual(grid(fast.chords),grid(normal.chords))
    assert.ok(fast.piano.length>normal.piano.length)
    assert.deepEqual(audio.hands(s,normal),audio.hands(s,fast))
    for(const pulse of pulses){
      const full=take(s,'A',pulse,clave)
      for(const piano of [true,false])for(const bass of [true,false]){
        const t=take(s,'A',pulse,clave,{piano,bass})
        assert.deepEqual(t.piano,piano?full.piano:[])
        assert.deepEqual(t.bassLine,bass?full.bassLine:[])
      }
    }
  }
})

// Read pitches and onsets from each exported part, independently of the
// score renderer. Tied continuations and stacked tones advance no extra time.
function attacks(part){
  const out=[],divisions=Number(part.match(/<divisions>(\d+)<\/divisions>/)[1])
  let tick=0,at=0
  for(const [,note] of part.matchAll(/<note>(.*?)<\/note>/g)){
    if(!note.includes('<chord/>')){
      at=tick
      tick+=Number(note.match(/<duration>(\d+)<\/duration>/)[1])
    }
    if(note.includes('<rest')||note.includes('<tie type="stop"'))continue
    const [,step,alter,octave]=note.match(/<step>([A-G])<\/step><alter>(-?\d+)<\/alter><octave>(\d+)<\/octave>/)
    const midi=12*(Number(octave)+1)+[0,2,4,5,7,9,11]['CDEFGAB'.indexOf(step)]+Number(alter)
    out.push([at/divisions,midi])
  }
  return out
}
test('MusicXML carries the actual montuno, original lead and bass selected in A or B',()=>{
  const s=exercise(true)
  for(const mode of ['A','B'])for(const pulse of pulses)for(const clave of claves){
    const t=take(s,mode,pulse,clave)
    const parts=Array.from(xml(s,t).matchAll(/<part id="P\d+">(.*?)<\/part>/g),m=>attacks(m[1]))
    assert.deepEqual(parts,[
      s.notes.map(n=>[n.at,n.midi]),
      t.piano.flatMap(n=>n.voicing.map(p=>[n.at,p])),
      t.bassLine.map(n=>[n.at,n.bass])
    ],[mode,pulse,clave].join(' '))
  }
})
