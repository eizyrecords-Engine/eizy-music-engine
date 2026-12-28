const test=require('node:test')
const assert=require('node:assert/strict')
const {decode,collect}=require('../studio/harmony-engraved.js')
const {pages,original,base}=require('../studio/harmony-reading.js')
const {play}=require('../studio/harmony-comping.js')
const audio=require('../studio/harmony-audio.js')
const line=(x,y,u,v,weight=.48)=>({x,y,u,v,w:u-x,h:Math.abs(y-v),weight})
const mask=(x,y,w,h)=>({x,y,w,h})
// Independent geometry for one pitch and a chord symbol, at two staff sizes.
function exercise(scale=1){
  const lines=[80,128].flatMap(y=>[0,6,12,18,24].map(k=>line(15,y+k,485,y+k)))
  for(const x of [220,375,485])lines.push(line(x,80,x,152))
  const images=[mask(22,70,15.84,44.4),mask(22,128,16.56,19.2),
    mask(49,81,7.92,10.08),mask(49,93,7.92,10.08)]
  for(let i=0;i<4;i++){
    const x=76+16*i
    images.push(mask(x,89,7.2,6.24))
    lines.push(line(x,93,x,114))
  }
  lines.push(line(76,114,124,114,2.88),line(76,109,124,109,2.88))
  images.push(mask(148,89,7.2,6.24),mask(176,89,7.68,6.48))
  lines.push(line(148,93,148,113),line(176,93,176,113))
  images.push(mask(233,95,10.32,6.24),mask(257,134,15.36,12.24),mask(427,86,15.36,12.24))
  const boxes=[{x:75,y:149,w:20,h:18,text:'Dm7'},{x:386,y:149,w:25,h:18,text:'G7'}]
  const scaled=list=>list.map(s=>Object.fromEntries(Object.entries(s).map(([k,v])=>[k,typeof v==='number'?scale*v:v])))
  return decode({images:scaled(images),lines:scaled(lines),curves:[]},scaled(boxes),'Práctica')
}
test('Hybrid masks and two beams give four sixteenths. Only the lower percent repeats the chart',()=>{
  for(const scale of [.8,1,1.5]){
    const s=pages([{suggestion:exercise(scale)}])
    assert.deepEqual(s.written.map(n=>n.dur),[.25,.25,.25,.25,1,2,4,4])
    assert.deepEqual(s.written.map(n=>n.midi),[71,71,71,71,71,71,67,67])
    assert.deepEqual(s.chords.map(c=>c.name),['Dm7','Dm7','G7'])
    assert.equal(s.lower,undefined)
    const band=play(s,base(s),{groove:'salsa',pulse:'eighth',clave:'son32'})
    const take=original(s,band,{piano:true,bass:true})
    assert.ok(audio.accompaniment(s,take).piano.length>3&&take.bassLine.length>3)
  }
})
test('PDF mask transforms are restored before the next stroke',()=>{
  const codes={save:0,restore:1,transform:2,paintImageMaskXObject:3,constructPath:4,stroke:20}
  const result=collect({fnArray:[0,2,2,3,1,4],argsArray:[[],[1,0,0,1,8,45],[9,0,0,8,0,0],[],[],[20,[[0,0,55,1,240,55]]]]},
    codes,{convertToViewportPoint:(x,y)=>[x,100-y]})
  assert.deepEqual(result.images,[mask(8,47,9,8)])
  assert.equal(result.lines[0].w,240)
})
test('A D.S. with unpaired end dots takes the explicit jump once. Key changes follow the return',()=>{
  const form=[{segno:true,key:'C'},{toCoda:true},{backward:2,jump:'ds',key:'Bb'},{coda:true,key:'C'}]
    .map((bar,i)=>({...bar,at:i*4,dur:4}))
  const suggestion={meter:'4/4',key:'C',beats:16,bpm:100,chords:[],scan:{vector:true,form,
    events:form.map(({at})=>({midi:60,at,dur:4}))}}
  const s=pages([{suggestion}])
  assert.deepEqual(s.form.order,[0,1,2,0,1,3])
  assert.deepEqual(s.barKeys,['C','C','Bb','C','C','C'])
  assert.equal(form[2].backward,2)
  assert.match(s.warnings.join(),/salto/)
})
