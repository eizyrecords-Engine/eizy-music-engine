const test=require('node:test')
const assert=require('node:assert/strict')
const {assemble,detect,base}=require('../studio/harmony-reading.js')
const engine=require('../studio/harmony-engine.js')

test('A preserves the written rhythm, joining only tied attacks in playback',()=>{
  const rows=[{midi:null,dur:.25},{midi:62,dur:.75,tie:true},{midi:62,dur:3,tie:true},
    {midi:62,dur:1,slurStart:true},{midi:64,dur:.5,slurEnd:true}]
  const r=assemble(rows,[{at:4,name:'G7'},{at:0,name:'Dm7'}],'4/4')
  assert.deepEqual(r.written.map(({at,...n})=>n),rows)
  assert.deepEqual(r.notes,[{at:.25,midi:62,dur:4.75},{at:5,midi:64,dur:.5}])
  assert.equal(r.beats,8)
  assert.deepEqual(r.chords,[{name:'Dm7',at:0,dur:4},{name:'G7',at:4,dur:4}])
  assert.throws(()=>assemble([rows[1],rows[4]],[],'4/4'),/prolongación/)
  assert.throws(()=>assemble(rows,[{at:0,name:'C'},{at:0,name:'F'}],'4/4'),/pulso/)
})

test('Ternary subdivisions add up exactly, A never silently estimates the original chart',()=>{
  const s={...assemble(Array.from({length:9},()=>({midi:65,dur:1/3})),[],'3/4'),key:'F',reading:'empty'}
  assert.equal(s.beats,3)
  assert.deepEqual(base(s).chords.map(c=>c.name),['N.C.'])
  assert.ok(engine.arrange(s,'bajo').chords.some(c=>c.name!=='N.C.'))
  assert.deepEqual(s.chords,[])
})

test('Embedded PDF text wins over OCR, a scanned measure fills an empty one',()=>{
  const box=(text,x)=>({text,x,y:67,h:14,w:25})
  const staff={top:100,gap:10,left:10,right:900,bars:[10,450,899],
    notes:Array.from({length:8},(_,at)=>({x:80+100*at,y:120,at,dur:1,midi:65}))}
  const page={beats:8,scan:{systems:[staff],text:[box('Dm7',77)],ink:[box('D7',75),box('G7',480)]}}
  const info=detect(page)
  assert.equal(info.source,'mixed')
  assert.deepEqual(info.marks.map(c=>c.name),['Dm7','G7'])
  delete page.scan.text
  assert.equal(detect(page).source,'optical')
  delete page.scan.ink
  assert.equal(detect(page).source,'empty')
})
