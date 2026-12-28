const test = require('node:test')
const assert = require('node:assert/strict')
const {parseChord,arrange}=require('../studio/harmony-engine.js')
const {fromText}=require('../studio/harmony-symbols.js')

// Independent geometric exercises in the coordinate system of the cropped page.
const text=(text,x,y=67,w=Math.max(8,8*text.length),h=14)=>({text,x,y,w,h})
const row=(top,at=0)=>({
  top,gap:10,left:10,right:900,bars:[10,446,450,899],
  notes:Array.from({length:8},(_,i)=>({x:80+i*100,y:top+20,at:at+i,dur:1,midi:72}))
})
function sheet(...systems){
  const notes=systems.flatMap(s=>s.notes),last=notes.at(-1)
  return {notes,beats:last.at+last.dur,key:'C',barBeats:4,scan:{systems}}
}
const scan=sheet(row(100))
const names=(items,s=scan)=>fromText(items,s).map(c=>c.name)

test('Printed chord changes follow notes and barlines, including an explicit silent region',()=>{
  const items=[text('N.C.',675),text('D−7',75),text('B♭Δ⁷/D',462),text('G⁷(♭⁹,♯¹¹)',272)]
  const original=structuredClone([items,scan])
  const chords=fromText(items,scan)
  assert.deepEqual(chords,[
    {name:'Dm7',at:0,dur:2},{name:'G7b9#11',at:2,dur:2},
    {name:'Bbmaj7/D',at:4,dur:2},{name:'N.C.',at:6,dur:2}
  ])
  assert.deepEqual(arrange({...scan,chords},'base').chords.map(c=>c.name),chords.map(c=>c.name))
  assert.deepEqual([items,scan],original)
})

test('Fragmented PDF text runs, superscripts, SMuFL and bass separators form single symbols',()=>{
  const items=[
    text('F',76),text('♯',84),text('ø',93),text('⁷',100,62,6,9),
    text('D',276),text('\ue260',285),text('\ue873',294),text('\ue87b',302),text('F',311),
    text('C',477),text('m',486),text('7',497,60,7,10),text('(♭5)',506,60,19,10),
    text('N.',680),text('C.',697)
  ].reverse()
  assert.deepEqual(names(items),['F#m7b5','Dbmaj7/F','Cm7b5','N.C.'])
  assert.deepEqual(names([text('E\ue262\ue8707',80),text('A\ue871',280),text('G\ue872',480),text('F\ue8749',680)]),
    ['E#dim7','Am7b5','Gaug','Fm9'])
})

test('Text run containing more than one harmony, with no spurious title or lyrics',()=>{
  const items=[text('A',10,30,30,32),text('A Major Study',50,64,140),text('Allegro',18),
    text('C6/9      Dm7',80,67,260),text('G7sus4   |  G7alt',480,67,287),
    text('F',638,132),text('G',750,192),text('D',1012)]
  const chords=fromText(items,scan)
  assert.deepEqual(chords.map(c=>[c.name,c.at]),[['C6/9',0],['Dm7',2],['G7sus4',4],['G7alt',6]])
  assert.ok(chords.every(c=>parseChord(c.name)))
})

test('Each row keeps global time. No invented opening chord or time shift at a page break',()=>{
  const s=sheet(row(100),row(251,8))
  const items=[text('DΔ',78,217),text('G7',270),text('F/A',475,217),text('E7',730,137)]
  assert.deepEqual(fromText(items,s),[
    {name:'G7',at:2,dur:6},{name:'Dmaj7',at:8,dur:4},{name:'F/A',at:12,dur:4}
  ])
})

test('Respect pickup notes and interpolate a change inside a sustained tone',()=>{
  const staff=row(100)
  staff.notes=[{x:89,at:0,dur:.5,midi:72},{x:160,at:.5,dur:4,midi:72},
    {x:510,at:4.5,dur:4,midi:72}]
  staff.bars=[10,140,460,900]
  const c=fromText([text('Am',156),text('E7',310),text('Am',480)],sheet(staff))
  assert.deepEqual(c,[{name:'Am',at:.5,dur:2},{name:'E7',at:2.5,dur:2},{name:'Am',at:4.5,dur:4}])
})

test('Bad input, unsupported text, rehearsal letters and duplicate layers do not create changes',()=>{
  assert.deepEqual(fromText([],null),[])
  assert.deepEqual(fromText([text('C7',80)],{notes:[],beats:8}),[])
  assert.deepEqual(fromText([null,text('ABC',70),text('Dale',150),text('No hay cifrado',270),
    text('B',11),text('C',180,1,40,36),text('G',120,112),text('F',-200),text('D99',480)],scan),[])
  assert.deepEqual(names([text('Am7',80),text('Am7',80.3)]),['Am7'])
})

test('A chord on a printed rest keeps its position before the first sung note',()=>{
  const s=row(100)
  s.events=s.notes
  s.notes=s.events.slice(1)
  s.events[0].midi=null
  const input=sheet(s)
  const chords=fromText([text('Fmaj9',80),text('C/E',180)],input)
  assert.deepEqual(chords,[{name:'Fmaj9',at:0,dur:1},{name:'C/E',at:1,dur:7}])
})

test('A large chord lifted above a stem stays on its row and can begin just before a barline',()=>{
  const s=row(100)
  s.measures=[{left:10,right:446,at:0,dur:4},{left:446,right:900,at:4,dur:4}]
  const marks=[text('Cm9',80,59,51,28),text('Bb7',273,55,48,28),text('AbMaj7',440,44,73,28)]
  assert.deepEqual(fromText(marks,sheet(s)).map(c=>[c.name,c.at]),[['Cm9',0],['Bb7',2],['Abmaj7',4]])
})

test('Measured staff anchors absorb small timing errors while keeping real syncopations',()=>{
  const s=row(100)
  s.measures=[{left:10,right:446,at:0,dur:4},{left:446,right:900,at:4,dur:4}]
  s.notes[0].dur=.125
  s.notes[1]={...s.notes[1],x:96,at:.125,dur:1.875}
  s.notes[2].at=2+1/12
  s.notes[3].at=3.25
  const marks=[text('C7',96),text('Dm7',280),text('G7',380)]
  assert.deepEqual(fromText(marks,sheet(s)).map(c=>c.at),[0,2,3.25])
})
