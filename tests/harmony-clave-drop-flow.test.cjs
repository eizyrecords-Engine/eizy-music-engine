const test=require('node:test')
const assert=require('node:assert/strict')
const engine=require('../studio/harmony-engine.js')
const comping=require('../studio/harmony-comping.js')
const reading=require('../studio/harmony-reading.js')
const audio=require('../studio/harmony-audio.js')
const {encode}=require('../studio/harmony-midi.js')
const {read}=require('../studio/harmony-import.js')

// A pickup and one tied upper voice leave the entire piano register clear.
function exercise(){
  const pickup=.5,beats=pickup+16
  const written=[{at:0,dur:pickup,midi:83},...Array.from({length:4},(_,i)=>
    ({at:pickup+i*4,dur:4,midi:84,tie:i<3}))]
  const chords=['Cmaj7','Am7','Fmaj7','G7'].map((name,i)=>({at:pickup+i*4,dur:4,name}))
  return {title:'Voz sostenida',meter:'4/4',barBeats:4,key:'C',reading:'text',warnings:[],
    bpm:92,pickup,beats,written,notes:reading.attacks(written),chords}
}

const rhythm=t=>t.piano.map(n=>[n.at,n.dur,n.gate,n.velocity,n.early,n.claveSide])
const chart=t=>t.chords.map(c=>[c.at,c.dur,c.name,c.bass])
const pitches=t=>t.map(n=>[n.at,n.midi])

for(const mode of ['A','B'])test(mode+' · Drop 2 uses the jazz clave clock, and its open voices survive MIDI export',async()=>{
  const s=exercise(),input=reading.harmonyInput(s),style=mode==='A'?'base':'sintesis'
  const source=mode==='A'?reading.base(input):engine.arrange(input,style)
  // A starts with three tones over the written bass. B already supplies
  // a four-note hand which should use the same inversions as regular Drop 2.
  assert.ok(source.chords.every(c=>c.voicing.length===(mode==='A'?3:4)))
  const before=structuredClone({s,source})
  const pulses=[]
  for(const pulse of ['quarter','eighth']){
    const patterns=[]
    for(const clave of ['son23','son32']){
      const band=hand=>comping.play(input,source,{style,groove:'salsa',pulse,clave,hand,comp:'auto'})
      const open=band('claveDrop'),normal=band('drop'),compact=band('clave')
      const take=mode==='A'?reading.original(s,open,{piano:true,bass:true}):reading.accompany(s,open,false)
      assert.deepEqual(chart(take),chart(source))
      if(mode==='B')assert.deepEqual(take.chords.map(c=>c.voicing),normal.chords.map(c=>c.voicing))
      assert.deepEqual(rhythm(take),rhythm(compact))
      assert.deepEqual(audio.hands(s,take).lead,s.notes)
      assert.ok(take.piano.every(n=>n.at>=s.pickup&&n.at+n.dur<=s.beats&&n.softChord))
      const wide=take.piano.filter(n=>n.voicing.length===4&&n.voicing[3]-n.voicing[0]>12)
      assert.ok(wide.length>0,'The sounding part must contain a real four-note spread')
      for(const n of take.piano){
        const c=take.chords[n.chordIndex]
        assert.deepEqual(n.voicing,c.voicing)
        if(mode==='A'){
          // Exactly the chord on the page. Reversing Drop 2 must recover
          // four distinct, ascending notes within a closed octave.
          const [bottom,second,third,top]=n.voicing
          assert.ok(bottom<second&&second<third&&third<bottom+12&&bottom+12<top&&top-second<12)
          const pcs=notes=>notes.map(m=>m%12).sort((x,y)=>x-y)
          assert.deepEqual(pcs(n.voicing),pcs(engine.parseChord(c.name).pcs))
        }
      }
      patterns.push(take.piano.map(n=>n.at))

      const data=await encode(s,take)
      const file={name:'clave.mid',size:data.byteLength,arrayBuffer:async()=>data.buffer}
      const lead=await read(file,0),piano=await read(file,1)
      assert.match(piano.parts[1],/^Voicings\b/)
      assert.deepEqual(pitches(lead.notes),pitches(s.notes))
      assert.deepEqual(pitches(reading.attacks(piano.written)),
        take.piano.flatMap(n=>n.voicing.map(midi=>[n.at,midi])))
    }
    assert.notDeepEqual(patterns[0],patterns[1])
    pulses.push(patterns)
  }
  for(const side of [0,1])assert.notDeepEqual(pulses[0][side],pulses[1][side])
  assert.deepEqual({s,source},before)
})

test('En clave · Drop 2 keeps simple triads and written rests in place',()=>{
  const s={barBeats:4,beats:12,bpm:95,notes:[{midi:80,at:0,dur:12}]}
  const source={chords:[
    {name:'C/E',at:0,dur:4,bass:40,voicing:[55,60,64]},
    {name:'N.C.',at:4,dur:4,bass:null,voicing:[]},
    {name:'F',at:8,dur:4,bass:41,voicing:[57,60,65]}]}
  for(const comp of ['auto','montuno']){
    const band=hand=>comping.play(s,source,{groove:'salsa',comp,hand,clave:'son32'})
    const open=band('claveDrop')
    assert.deepEqual(rhythm(open),rhythm(band('clave')))
    assert.deepEqual(open.chords.map(c=>c.voicing),source.chords.map(c=>c.voicing))
    assert.ok(open.piano.every(n=>n.at<4||n.at>=8))
  }
})
