const test = require('node:test')
const assert = require('node:assert/strict')
require('../studio/harmony-engine.js')
require('../studio/harmony-score.js')
const {measures,xml,barSvg,clefs,height,ticks} = globalThis.EizyHarmonyScore
const study = {
  title:'Prueba de pulsos',meter:'4/4',key:'C',barBeats:4,bpm:104,beats:8,
  notes:[72,74,76,77,79,81,83,84].map((midi,i)=>({at:i*.5,midi,dur:.5}))
}
const chords = [
  {at:0,dur:4,name:'C6/9',bass:36,voicing:[55,57,62,64]},
  {at:4,dur:4,name:'A7b9b13',bass:33,voicing:[55,58,61,65]}
]
const event=(at,dur,chordIndex=0,articulation='')=>({at,dur,chordIndex,articulation,voicing:chords[chordIndex].voicing})
const piano=[event(.5,1,0,'accent'),event(2,.5,0,'staccato'),event(3.5,1.5,1,'tenuto'),event(6,1,1)]
const bassLine=[36,40,43,46,45,43,41,40].map((bass,at)=>({at,dur:1,bass}))
const take={chords,piano,bassLine,swing:60}
const attacks=(bars,i)=>bars.flatMap(bar=>bar.parts[i].filter(n=>n.keys.length&&!n.from).map(n=>n.at/ticks))
const part=(text,n)=>text.split('<part id="P'+n+'">')[1].split('</part>')[0]
const count=(s,re)=>(s.match(re)||[]).length

test('Independent piano and walking bass rhythms leave harmonic changes and melody intact',()=>{
  const snapshot=structuredClone([study,take])
  const bars=measures(study,take)
  assert.deepEqual(attacks(bars,0),study.notes.map(n=>n.at))
  assert.deepEqual(attacks(bars,1),piano.map(n=>n.at))
  assert.deepEqual(attacks(bars,2),bassLine.map(n=>n.at))
  assert.deepEqual(bars.flatMap(b=>b.chords),chords)
  assert.deepEqual(bars[0].parts[1].slice(0,3).map(n=>[n.at,n.d,n.from,n.to]),[
    [0,240,false,false],[240,240,false,true],[480,240,true,false]])
  assert.equal(bars[0].parts[1].at(-1).to,true)
  assert.equal(bars[1].parts[1][0].from,true)
  assert.equal(bars[1].parts[1][0].d,480)
  assert.deepEqual(bars[1].parts[1][0].pitches.map(p=>p.label),['Sol3','Si♭3','Do♯4','Fa4'])
  for(const bar of bars)for(const lane of bar.parts)assert.equal(lane.reduce((t,n)=>t+n.d,0),1920)
  assert.deepEqual([study,take],snapshot)
})

test('Export preserves anticipations, accidental spelling, ties, attacks and swing by part',()=>{
  const score=xml(study,take,{swing:50})
  const melody=part(score,1),keys=part(score,2),bass=part(score,3)
  assert.equal(count(score,/<harmony>/g),2)
  assert.equal(count(melody,/<harmony>/g),2)
  assert.equal(count(melody,/<swing>/g),0)
  for(const p of [keys,bass])assert.match(p,/<swing><first>3<\/first><second>2<\/second><swing-type>eighth/)
  assert.equal(count(keys,/<articulations>/g),3)
  assert.match(keys,/<accent\/>/)
  assert.match(keys,/<staccato\/>/)
  assert.match(keys,/<tenuto\/>/)
  assert.equal(count(keys,/<tie type="start"\/>/g),8)
  assert.equal(count(keys,/<tie type="stop"\/>/g),8)
  assert.equal(count(keys,/<tied type="stop"\/>/g),8)
  assert.match(keys,/<step>C<\/step><alter>1<\/alter><octave>4/)
  assert.equal(count(bass,/<pitch>/g),8)
  assert.equal(count(melody,/<beam number="1">begin/g),4)
  assert.equal(count(melody,/<beam number="1">end/g),4)
  assert.match(melody,/<rest measure="yes"\/>/)
  assert.equal(count(xml(study,{chords},{swing:63}),/<swing>/g),1)
})

test('A sustained fallback, a deliberate silent lane and a partial pickup remain distinct',()=>{
  const base=measures(study,{chords})
  assert.deepEqual(attacks(base,1),[0,4])
  assert.deepEqual(attacks(base,2),[0,4])
  assert.equal(base[0].parts[1].length,1)
  const muted=measures(study,{chords,piano:[],bassLine:[]})
  assert.deepEqual(attacks(muted,1),[])
  assert.deepEqual(attacks(muted,2),[])
  assert.equal(muted[0].parts[1][0].fullRest,true)
  const pickup=measures({...study,pickup:.5},take,12)
  assert.equal(pickup[0].end,240)
  assert.equal(pickup[0].parts[1][0].fullRest,undefined)
  assert.equal(pickup[1].parts[1][0].keys[0],67)
  for(const bar of pickup)for(const lane of bar.parts)
    assert.equal(lane.reduce((t,n)=>t+n.d,0),bar.end-bar.start)
})

test('Groups consecutive quavers and semiquavers, breaks beams at rests and compound beats',()=>{
  const beats=[event(0,.25),event(.25,.25),event(.5,.5),event(1,.5),event(1.5,.25),event(2,.25)]
  const [bar]=measures(study,{chords,piano:beats})
  assert.deepEqual(bar.parts[1].slice(0,6).map(n=>n.beams),[
    ['begin','begin'],['continue','end'],['end'],['begin'],['end','backward hook'],undefined])
  const meter={...study,meter:'6/8',barBeats:3,beats:3}
  const [compound]=measures(meter,{chords})
  assert.deepEqual(compound.parts[0].map(n=>n.beams[0]),['begin','continue','end','begin','continue','end'])
  assert.match(xml(study,{chords,piano:beats}),/<beam number="2">backward hook<\/beam>/)
})

test('One system per measure with three lanes, Bravura heads and no invalid coordinates',()=>{
  const bars=measures(study,take)
  assert.equal(height,344)
  assert.match(clefs(study.meter,bars[0].register),/h-glyph/)
  for(const [i,bar] of bars.entries()){
    const svg=barSvg(bar,i+1,study.key,bar.minScale)
    assert.equal(count(svg,/<svg/g),1)
    assert.doesNotMatch(svg,/NaN|Infinity|undefined/)
    assert.match(svg,/#d5b2fb/)
    assert.match(svg,/#83dbc9/)
    assert.match(svg,/&#57508;/)
    assert.ok(bar.minScale>=46 && bar.minScale<=200)
  }
  const text=barSvg(bars[0],1,'C',90)
  assert.match(text,/stroke-width="4.1"/)
  assert.match(text,/stroke-linecap="round"/)
})

test('Exact tick totals for irregular performed notes, triplets, rests and long sustains',()=>{
  const source={...study,beats:12,notes:[{at:0,midi:61,dur:1/3},{at:1/3,midi:62,dur:1/3},
    {at:2/3,midi:63,dur:1/3},{at:1.125,midi:64,dur:.096},{at:1.375,midi:65,dur:10.625}]}
  const bars=measures(source,{chords})
  assert.equal(bars[0].parts[0].filter(n=>n.triplet).length,3)
  assert.deepEqual(attacks(bars,0),source.notes.map(n=>n.at))
  for(const bar of bars)for(const lane of bar.parts)
    assert.equal(lane.reduce((t,n)=>t+n.d,0),1920)
})

test('Each clef has the key signature. Naturals cancel sharps only until the barline',()=>{
  const piece={...study,key:'D',notes:[66,65,65,66,66].map((midi,at)=>({midi,at,dur:1}))}
  const bars=measures(piece,take)
  assert.equal(count(clefs(piece.meter,bars[0].register),/&#57954;/g),6)
  assert.deepEqual(bars[0].parts[0].map(n=>n.acc.map(a=>a.alter)),[[],[0],[],[1]])
  assert.deepEqual(bars[1].parts[0][0].acc,[])
  assert.match(xml(piece,take),/<fifths>2<\/fifths>/)
  const {pitch}=globalThis.EizyHarmonyScore
  assert.equal(pitch(65,'F#').label,'Mi♯4')
  assert.equal(pitch(59,'Gb').label,'Do♭4')
  assert.equal(pitch(60,'C#').label,'Si♯3')
})

test('Written syncopations, dotted rests and ties remain separate even for one sustained audio note',()=>{
  const written=[
    {at:0,dur:.5,midi:null},{at:.5,dur:1.5,midi:70,tie:true,slurStart:true},
    {at:2,dur:2,midi:70,tie:true},{at:4,dur:.5,midi:70},
    {at:4.5,dur:1,midi:72,slurEnd:true},{at:5.5,dur:1.5,midi:null},{at:7,dur:1,midi:null}
  ]
  const score={...study,written,notes:[{at:.5,dur:4,midi:70},{at:4.5,dur:1,midi:72}]}
  const before=structuredClone(score)
  const bars=measures(score,take,12)
  const track=bars.flatMap(bar=>bar.parts[0])
  assert.deepEqual(track.map(n=>[n.at/480,n.d/480,n.keys[0]??null]),
    written.map(n=>[n.at,n.dur,n.midi===null?null:n.midi+12]))
  assert.deepEqual(track.slice(1,4).map(n=>[n.from,n.to]),[[false,true],[true,true],[true,false]])
  assert.equal(track[5].dot,true)
  assert.deepEqual(attacks(bars,0),[.5,4.5])
  for(const [i,b] of bars.entries()){
    const svg=barSvg(b,i+1,'C',82)
    assert.match(svg,/class="h-slur"/)
    assert.doesNotMatch(svg,/NaN|Infinity|undefined/)
  }
  const melody=part(xml(score,take),1)
  assert.equal(count(melody,/<note>/g),written.length)
  assert.equal(count(melody,/<rest\/>/g),3)
  assert.equal(count(melody,/<dot\/>/g),2)
  for(const mark of ['start','stop']){
    assert.equal(count(melody,new RegExp('<tie type="'+mark+'"','g')),2)
    assert.equal(count(melody,new RegExp('<slur type="'+mark+'"','g')),1)
  }
  assert.deepEqual(score,before)
})

test('Only a barline subdivides a written duration. Invalid, unmatched marks stay silent',()=>{
  const written=[{at:0,dur:3,midi:66,slurStart:true},
    {at:3,dur:3,midi:67,tie:true},{at:6,dur:2,midi:69,slurEnd:true}]
  const s={...study,written}
  const bars=measures(s,take)
  assert.deepEqual(bars.flatMap(b=>b.parts[0]).map(n=>[n.at,n.d,n.from,n.to]),[
    [0,1440,false,false],[1440,480,false,true],[1920,960,true,false],[2880,960,false,false]])
  assert.equal(count(part(xml(s,take),1),/<tie type="start"/g),1)
  const orphan={...study,written:[{at:0,dur:4,midi:60,tie:true,slurStart:true},{at:4,dur:4,midi:null}]}
  assert.doesNotMatch(part(xml(orphan,take),1),/<tie |<slur /)
})
