const test = require('node:test')
const assert = require('node:assert/strict')
const staffReader = require('../studio/harmony-chord-staff.js')
const { read } = staffReader

// Synthetic staff space coordinates. The upper staff supplies its own
// measure lengths, including an anacrusis before the full measures.
const staff={ top:100, gap:10, left:0, right:900 }
const measures=[
  {left:0, right:100, at:0, dur:1},
  {left:100, right:400, at:1, dur:4},
  {left:400, right:650, at:5, dur:4},
  {left:650, right:900, at:9, dur:4}
]
const text=(x,w,s,y=100,h=37)=>({x,y,w,h,text:s})
const sharp=x=>({x,y:102,w:13,h:45})
const flat=x=>({x,y:100,w:12,h:40})
const percent=x=>({x,y:110,w:25,h:20})

test('Shared clock, chord fragments, image accidentals, changed bass and superscripts',()=>{
  assert.equal(globalThis.EizyChordStaff,staffReader)
  const boxes=[text(122,23,'D'),text(159,34,'Maj',109,28),text(194,14,'⁹',99,27),
    text(261,25,'C'),text(303,22,'m',110,28),text(325,10,'7',100,28),
    text(424,20,'G'),text(444,76,'7sus4',100,29),text(521,32,'/B'),
    text(680,29,'A7'),text(724,14,'9',99,28)].reverse()
  const images=[flat(146),sharp(287),flat(554),flat(710)]
  const original=structuredClone([staff,boxes,images,measures])
  assert.deepEqual(read(staff,boxes,images,measures),[
    {at:1,name:'Dbmaj9'}, {at:3,name:'C#m7'},
    {at:5,name:'G7sus4/Bb'}, {at:9,name:'A7b9'}
  ])
  assert.deepEqual([staff,boxes,images,measures],original)
})

test('One- and two-measure similes stay separate from the upper melody',()=>{
  const signs=[percent(233),{x:633,y:110,w:34,h:20}]
  assert.deepEqual(read(staff,[],signs,measures),[
    {at:1,repeatBars:1}, {at:5,repeatBars:2}, {at:9,repeatBars:2}
  ])
  assert.deepEqual(read(staff,[text(242,15,'\ue500'),text(636,28,'\ue501')],[],measures),
    read(staff,[],signs,measures))
  assert.deepEqual(read(staff,[text(126,53,'Fm11'),text(267,57,'C13')],signs,measures),[
    {at:1,name:'Fm11'}, {at:3,name:'C13'}, {at:5,repeatBars:2}, {at:9,repeatBars:2}
  ])
})

test('A blank pickup, clef, dots, barlines and surrounding directions produce no harmony',()=>{
  const images=[{x:7,y:100,w:28,h:32},{x:106,y:112,w:5,h:16},{x:400,y:100,w:10,h:40}]
  const boxes=[text(20,42,'Coda'),text(210,74,'D.S. al Coda',55,17),
    text(350,66,'D7',146,27),text(710,10,'1.'),text(780,12,'A',20)]
  assert.deepEqual(read(staff,boxes,images,measures),[])
  assert.deepEqual(read(null,[],[],[]),[])
})

test('A change on the last pulse and text-only alterations retain their positions at any zoom',()=>{
  const boxes=[text(120,66,'FØ7/A♭'),text(330,64,'N.C.'),text(420,75,'B♭Δ7(♯11)'),text(712,30,'%')]
  const expected=[{at:1,name:'Fm7b5/Ab'},{at:4,name:'N.C.'},{at:5,name:'Bbmaj7#11'},{at:9,repeatBars:1}]
  for(const z of [.6,1,3]){
    assert.deepEqual(read({...staff,top:100*z,gap:10*z,right:900*z},
      boxes.map(b=>({...b,x:b.x*z,y:b.y*z,w:b.w*z,h:b.h*z})),[],
      measures.map(m=>({...m,left:m.left*z,right:m.right*z}))), expected)
  }
})
