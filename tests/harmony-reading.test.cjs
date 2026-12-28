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

test('Los huecos MIDI y las páginas sin pentagrama inferior no adelantan la izquierda',()=>{
  const {toEditor,attacks}=require('../studio/harmony-reading.js')
  const first=[{midi:62,dur:4,at:0}]
  const after=[{midi:64,dur:4,at:0}]
  const lower=[{at:1,midi:55,keys:[48,55],dur:1,tieKeys:[48]},{at:2,midi:57,keys:[48,57],dur:2}]
  const s=assemble([...toEditor(first),...toEditor(after)],[],'4/4',toEditor(lower,4).map(({at,...n})=>n))
  assert.equal(s.beats,8)
  assert.deepEqual(attacks(s.lower),[{midi:48,at:5,dur:3},{midi:55,at:5,dur:1},{midi:57,at:6,dur:2}])
  assert.throws(()=>assemble(first,[],'4/4',[{midi:40,dur:1,tie:true},{midi:41,dur:1}]),/izquierda.*prolongación/)
})

test('Revisar una anacrusa conserva el final y mantiene la elección del bajo',()=>{
  const {accompany}=require('../studio/harmony-reading.js')
  const original={meter:'4/4',pickup:1,beats:4}
  const s={...original,...assemble([{midi:72,dur:4}],[{at:0,name:'Cmaj7'}],'4/4',
    [{midi:55,dur:4,keys:[48,52,55]}],original),key:'C'}
  assert.equal(s.beats,4)
  const take={chords:[{name:'Cmaj7',at:0,dur:4,voicing:[52,59,62,64],bass:36}],piano:[],
    bassLine:[{at:0,dur:1,bass:36},{at:1,dur:1,bass:40}]}
  const kept=accompany(s,take,true)
  assert.equal(kept.keepLower,true)
  // Omit the low E already present and the B a minor ninth below the soprano.
  assert.deepEqual(kept.piano[0].voicing,[62,64])
  const generated=accompany(s,take,false)
  assert.equal(generated.keepLower,false)
  assert.deepEqual(generated.bassLine,take.bassLine)
})
