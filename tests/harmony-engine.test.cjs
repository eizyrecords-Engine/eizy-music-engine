const test = require('node:test')
const assert = require('node:assert/strict')
const engine = require('../studio/harmony-engine.js')
const { arrange, parseChord, xmlChord } = engine
const styles = ['base', 'bajo', 'pedal', 'suspensiones', 'cromatico', 'cuartas', 'disminuidos', 'sintesis']
const chord = name => ({ beats:4, chords:[{name,at:0,dur:4}] })

// Short, original held-note exercise; all times are quarter-note units.
const score = {
  key:'D', barBeats:3, beats:12, bpm:94,
  chords:['Dmaj7','Em7','A7','D6'].map((name,i) => ({name,at:3*i,dur:3})),
  notes:[78,76,73,74].map((midi,i) => ({midi,at:3*i,dur:3}))
}

test('Exposes the same API in Studio and Node. Recognizes common chord symbols', () => {
  assert.equal(globalThis.EizyHarmonyEngine,engine)
  const suffixes=['','m','aug','dim','7','maj7','m7','dim7','aug7','m7b5','mMaj7','6','m6','9','maj9',
    'm9','11','maj11','m11','13','maj13','m13','sus2','sus4','7sus4','5','/E','6/9','add9','7#9',
    'sus4add9','9sus4','13sus4','M7','Δ','-7','ø','°7','+','7alt','mM7']
  for (const suffix of suffixes) assert.ok(parseChord('C'+suffix),suffix)
  assert.deepEqual(parseChord('Emaj7').intervals,[0,4,7,11])
  assert.deepEqual(parseChord('F♯ø7').intervals,[0,3,6,10])
  assert.deepEqual(parseChord('B♭7(♭9,♯11)/D').intervals,[0,4,7,10,13,18])
  assert.equal(parseChord('B♭7(♭9,♯11)/D').bass,2)
  assert.equal(parseChord('N.C.').root,null)
  for (const name of ['H','Czzz','C<','',null,'/', 'Emaj7(', 'Em7//G','G7b','B7b99']) {
    assert.equal(parseChord(name),null,name)
  }
})

test('MusicXML keeps roots, inversions, extensions and muted spans', () => {
  const name=xmlChord('Bb7(b9,#11)/F#')
  assert.match(name, /<root-step>B<\/root-step><root-alter>-1/)
  assert.match(name, /<kind>dominant<\/kind>/)
  assert.match(name, /<bass-step>F<\/bass-step><bass-alter>1/)
  assert.match(name, /<degree-value>9<\/degree-value><degree-alter>-1/)
  assert.match(name, /<degree-value>11<\/degree-value><degree-alter>1/)
  assert.doesNotMatch(name, /offset/)
  assert.match(xmlChord('G13sus4'), /<kind text="13sus4">other<\/kind>/)
  assert.match(xmlChord('C6/9'), /text="6\/9"/)
  assert.match(xmlChord('N.C.'), />none<\/kind>/)
  assert.doesNotMatch(xmlChord('<injected/>" &'), /<injected|&[^a-z]/)
})

test('Base and seven distinct treatments preserve the entire original timeline and input', () => {
  const original=structuredClone(score)
  const versions=new Set()
  for (const style of styles) {
    const output=arrange(score,style)
    assert.deepEqual(output.warnings,[],style)
    assert.deepEqual(output,arrange(score,style))
    const names=output.chords.map(c=>c.name)
    versions.add(names.join('|'))
    if (style==='base') assert.deepEqual(names,score.chords.map(c=>c.name))
    let cursor=0
    for (const c of output.chords) {
      assert.equal(c.at,cursor)
      assert.ok(c.dur>0)
      cursor+=c.dur
      const parsed=parseChord(c.name)
      assert.equal(c.bass%12,parsed.bass)
      assert.ok(c.voicing.length>=2 && c.voicing.length<=4)
      assert.ok(c.voicing[0]-c.bass>=7)
      assert.ok(c.voicing.at(-1)-c.voicing[0]<12)
      const notes=[c.bass,...c.voicing]
      for (let i=1;i<notes.length;i++) {
        assert.ok(notes[i]>notes[i-1] && parsed.pcs.includes(notes[i]%12))
        for (const n of notes.slice(0,i)) assert.ok(![1,13].includes(notes[i]-n))
      }
    }
    assert.equal(cursor,score.beats)
  }
  assert.equal(versions.size,8)
  assert.deepEqual(score,original)
})

test('Methods have audible structural differences, including stepwise arrivals and fourths', () => {
  const bass=arrange(score,'bajo').chords
  assert.ok(bass.some(c=>parseChord(c.name).slash))
  assert.ok(bass.every((c,i)=>!i || Math.abs(bass[i-1].bass-c.bass)<=7))
  const pedal=arrange(score,'pedal').chords
  assert.equal(new Set(pedal.map(c=>c.bass)).size,1)
  assert.equal(pedal[0].bass%12,2)
  for (const style of ['disminuidos','cromatico']) {
    const passage=arrange(score,style).chords
    for (let i=1;i<passage.length;i+=2) {
      if (style==='disminuidos') assert.match(passage[i].name,/dim7$/)
      assert.equal(Math.abs(passage[i].bass-passage[i+1].bass),1)
    }
  }
  const [sus,resolution]=arrange(chord('G7'),'suspensiones').chords
  assert.match(sus.name,/sus4/)
  assert.ok(sus.voicing.some(p=>p%12===0 && resolution.voicing.includes(p-1)))
  const {voicing}=arrange(chord('Cmaj7'),'cuartas').chords[0]
  assert.equal(voicing.length,3)
  assert.ok(voicing.every((p,i)=>!i || p-voicing[i-1]===5))
})

test('The piano respects chord spelling and separates tensions from the bass', () => {
  for (const [name,expected] of [['Emaj7',[4,8,11,3]], ['F13',[9,3,2]], ['G7b9#11',[11,5,8,1]]]) {
    const {bass,voicing}=arrange(chord(name)).chords[0]
    const played=[bass,...voicing].map(m=>m%12)
    for (const p of expected) assert.ok(played.includes(p),name)
  }
})

test('No minor seconds or flat ninths with held melody, including a tie across changes', () => {
  const notes=[{at:0,dur:4,midi:71},{at:4,dur:6,midi:65},{at:10,dur:2,midi:69}]
  for (const style of styles) for (const c of arrange({...score,notes},style).chords) {
    for (const n of notes) if (n.at<c.at+c.dur && n.at+n.dur>c.at) {
      for (const p of [c.bass,...c.voicing]) assert.ok(![1,13].includes(Math.abs(n.midi-p)),style+' '+c.name)
    }
  }
})

test('Estimate by measure, keep the pickup and trailing silence, flag estimates', () => {
  const input={beats:8, pickup:1, barBeats:3, key:'Am', notes:[{at:0,dur:4,midi:69}]}
  const {chords,warnings}=arrange(input)
  assert.deepEqual(chords.map(c=>c.at),[0,1,4,7])
  assert.deepEqual(chords.map(c=>c.dur),[1,3,3,1])
  assert.equal(chords[0].name,'Am7')
  assert.equal(chords.at(-1).name,'N.C.')
  assert.match(warnings[0],/estimado/)
})

test('Missing symbols stay silent with a warning. N.C. explicitly mutes each treatment', () => {
  const input={beats:4,chords:[{at:0,name:'???'},{at:1,name:'N.C.'},{at:2,name:'Dm'}]}
  for (const style of styles) {
    const {chords,warnings}=arrange(input,style)
    assert.match(warnings[0],/sin reconocer/)
    for (const c of chords.slice(0,2)) {
      assert.equal(c.bass,null)
      assert.deepEqual(c.voicing,[])
    }
    assert.ok(chords[2].voicing.length)
  }
})

test('Reject invalid times, pitches and unknown treatments', () => {
  assert.throws(()=>arrange(score,'other'),/tratamiento/)
  assert.throws(()=>arrange({...score,beats:Infinity}),/duración/)
  assert.throws(()=>arrange({...score,barBeats:-3}),/duración/)
  assert.throws(()=>arrange({...score,chords:[{at:0,dur:0,name:'C'}]}),/duraciones/)
  assert.throws(()=>arrange({...score,notes:[{at:0,dur:2,midi:190}]}),/melodía/)
})

test('Secondary minor turnaround, tritone and upper extensions resolve into the next bass', () => {
  const input = {key:'C',beats:8,chords:[{name:'Cmaj7',at:0},{name:'Dm',at:4}]}
  const chain = arrange(input,'sintesis').chords
  assert.deepEqual(chain.map(c=>c.at),[0,2,3,4])
  assert.deepEqual(chain.map(c=>c.name),['C6/9','Em11b5','A7b9b13','Dm11'])
  const altered = chain[2].voicing.map(p=>p%12)
  for (const p of [1,7,10,5]) assert.ok(altered.includes(p))
  const sub = arrange(input,'cromatico').chords[1]
  assert.equal(sub.name,'Eb13#11')
  assert.ok([7,1,9,0].every(p=>sub.voicing.some(n=>n%12===p)))
  assert.match(xmlChord(sub.name),/dominant-13th.*degree-value>11<.*degree-alter>1</)
})

test('The player model can favor an inversion without mutating the melody or the reference', () => {
  const input = {beats:8,chords:[{name:'G7',at:0},{name:'Cm',at:4}],
    notes:[{midi:75,dur:4,at:0},{midi:72,dur:4,at:4}]}
  const original=structuredClone(input)
  const model = sign => ({rank(hand,bass,lead,last) {
    assert.ok([75,72].includes(lead))
    assert.ok(hand.every(n=>n<lead-2 && n>=bass+7))
    const score = sign*(hand[0]>=55?1:-1)
    hand.fill(-1)
    last.fill(-1)
    return score
  }})
  const high=arrange(input,'sintesis',model(1))
  const low=arrange(input,'sintesis',model(-1))
  assert.notDeepEqual(high,low)
  assert.deepEqual(high.chords.map(c=>c.name),low.chords.map(c=>c.name))
  assert.ok([...high.chords,...low.chords].every(c=>c.voicing.every(p=>p>=46)))
  assert.deepEqual(arrange(input,'base',{rank(){assert.fail()}}),arrange(input,'base'))
  assert.deepEqual(arrange(input,'sintesis',{rank(){return NaN}}),arrange(input,'sintesis'))
  assert.deepEqual(input,original)
})

test('The soprano stays above the piano. A sustained line constrains every subdivision', () => {
  const input = {...score, notes:[{midi:71,at:0,dur:7},{midi:74,at:7,dur:5}]}
  for (const style of styles.slice(1)) {
    const take = arrange(input,style,{rank:hand=>hand.at(-1)/80})
    for (const c of take.chords) {
      const lead=Math.min(...input.notes.filter(n=>n.at<c.at+c.dur && n.at+n.dur>c.at).map(n=>n.midi))
      assert.ok(c.voicing.at(-1)<=lead-3,style+' '+c.name)
      assert.ok(c.voicing.length>=2 && c.voicing.length<=4)
      for (const n of c.voicing) assert.ok(parseChord(c.name).pcs.includes(n%12))
    }
  }
})

test('The search resets after silence and preserves different durations and rests', () => {
  const input={key:'C',beats:8,chords:[
    {name:'C7',at:0,dur:2},{name:'Fm7',at:3,dur:1},{name:'N.C.',at:4},{name:'C',at:6}]}
  for (const style of styles.slice(1)) {
    const result=arrange(input,style)
    assert.ok(!result.chords.some(c=>c.at<3 && c.at+c.dur>2))
    const rest=result.chords.find(c=>c.at===4)
    assert.deepEqual(rest,{name:'N.C.',at:4,dur:2,bass:null,voicing:[]})
    assert.ok(result.chords.filter(c=>c.at!==4).every(c=>c.voicing.length>=2))
  }
})

test('An explicit revoicing changes a single attack without disturbing the other hands', () => {
  const input={beats:8,key:'C',chords:[{name:'Cmaj7',at:0},{name:'Dm',at:4}]}
  const hands=arrange(input,'sintesis').chords.map(c=>c.voicing)
  const other=arrange(input,'sintesis',{edit:{index:0,hands}}).chords.map(c=>c.voicing)
  assert.notDeepEqual(other[0],hands[0])
  assert.deepEqual(other.slice(1),hands.slice(1))
})

test('Chord spelling in the keyboard readout, score and MusicXML respects altered degrees',()=>{
  require('../studio/harmony-score.js')
  const {chordPitch,xml}=globalThis.EizyHarmonyScore
  const name='A7b9b13'
  assert.deepEqual([55,58,61,65].map(m=>chordPitch(m,'C',name).label),['Sol3','Si♭3','Do♯4','Fa4'])
  assert.equal(chordPitch(63,'C','Emaj7').label,'Re♯4')
  const piece={...score,beats:4,meter:'4/4',barBeats:4,key:'C',title:'Ejercicio',notes:[]}
  const out=xml(piece,{chords:[{at:0,dur:4,name,bass:33,voicing:[55,58,61,65]}]},{octave:0,bpm:90})
  assert.match(out,/<step>C<\/step><alter>1<\/alter>/)
  assert.match(out,/<step>B<\/step><alter>-1<\/alter>/)
})
