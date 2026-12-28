const {test}=require('node:test')
const assert=require('node:assert/strict')
const {embedded,indications,printedTempo,pages,project}=require('../studio/harmony-pdf.js')

// A one-page PDF with a single local attachment, created from scratch.
// The embedded-file key and displayed name intentionally differ.
function wrapper(contents){
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(score-key) 4 0 R] >> >> >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> >>',
    '<< /Type /Filespec /F (Exercise.musicxml) /EF << /F 5 0 R >> >>',
    '<< /Type /EmbeddedFile /Length '+contents.length+' >>\nstream\n'+contents+'\nendstream'
  ]
  let data='%PDF-1.7\n'
  const offsets=[]
  objects.forEach((o,i)=>{offsets.push(data.length);data+=(i+1)+' 0 obj\n'+o+'\nendobj\n'})
  const xref=data.length
  data+='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'
  for(const o of offsets)data+=String(o).padStart(10,'0')+' 00000 n \n'
  data+='trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n'
  return new TextEncoder().encode(data)
}

test('The bundled PDF.js reads the embedded score by key and preserves both staves',async()=>{
  // Node lacks the browser drawing primitives. This is a metadata-only test.
  for(const name of ['DOMMatrix','ImageData','Path2D'])globalThis[name]??=class {}
  const pdf=await import('../studio/pdf.min.mjs')
  pdf.GlobalWorkerOptions.workerSrc=require('node:url').pathToFileURL(require.resolve('../studio/pdf.worker.min.mjs')).href
  const xml='<score-partwise><part id="P1"><measure number="1"/></part></score-partwise>'
  const task=pdf.getDocument({data:wrapper(xml),isEvalSupported:false,useWasm:false})
  try{
    const doc=await task.promise
    const notes=[{at:0,midi:69,dur:1}],lower=[{at:0,midi:45,dur:1}]
    let got
    globalThis.EizyHarmonyImport={async read(file){
      got=await file.text()
      return {notes,written:notes,lower,chords:[],warnings:[]}
    }}
    const result=await embedded(doc,'Exercise')
    assert.equal(got,xml)
    assert.equal(result.file.name,'Exercise.musicxml')
    assert.equal(result.score.reading,'empty')
    assert.equal(result.score.lower,lower)
    assert.equal(result.score.written,notes)
    assert.equal(result.total,1)
  }finally{await task.destroy()}
})

test('Missing, corrupt, unrelated or ambiguous attachments defer to the PDF pages',async()=>{
  const files={a:{filename:'one.mxl'},b:{filename:'two.musicxml'}}
  let count=0
  const doc={numPages:3,getAttachments:async()=>files,getAttachmentContent:async()=>{count++;return new Uint8Array([1])}}
  globalThis.EizyHarmonyImport={async read(){throw Error('Invalid XML')}}
  assert.equal(await embedded(doc,'Unknown'),undefined)
  assert.equal(count,0)
  assert.equal(await embedded(doc,'one'),undefined)
  assert.equal(count,1)
  assert.equal(await embedded(doc,'one',()=>false),undefined)
  files.a.filename='video.mp4';files.b.filename='arbitrary.txt'
  assert.equal(await embedded(doc,'one'),undefined)
  assert.equal(count,1)
})

test('Vector text projection respects the PDF crop, staff baselines and aligned SMuFL signatures',()=>{
  const view={width:100,height:200,convertToViewportPoint:(x,y)=>[x,200-y]}
  const item=(str,x,y)=>({str,transform:[1,0,0,1,x,y],height:20,width:8})
  const items=[item('out',5,190),item('Am7',32,130),item('\ue050',32,105),
    item('\ue083',55,115),item('\ue084',55,105),item('\ue062',32,65)]
  const converted=project(items,view,[.25,.25,.9,.95],2,130,280)
  assert.equal(converted.length,5)
  assert.deepEqual(converted[0],{text:'Am7',x:14,baseline:40,y:40-2*20*.88,w:16,h:40})
  const hints=indications(converted,'4/4')
  assert.equal(hints.initialMeter,'3/4')
  assert.equal(hints.clefs({top:60,gap:10,left:10}),'treble')
  assert.equal(hints.clefs({top:160,gap:10,left:10}),'bass')
  assert.equal(hints.clefs({top:120,gap:10,left:10}),null)
  assert.equal(indications([],'6/8').initialMeter,'6/8')
  assert.equal(indications([{text:'\ue08b'}]).initialMeter,'2/2')
  assert.equal(indications([{text:'2026'}]).initialMeter,'')
})

test('Metronome readings require an explicit quarter-note symbol or BPM label',()=>{
  const run=(text,x=10,baseline=10)=>({text,x,baseline,w:12,h:12})
  assert.equal(printedTempo([run('♩'),run('=',23),run('116',37)]),116)
  assert.equal(printedTempo([run('Allegro 132 BPM')]),132)
  assert.equal(printedTempo([run('112'),run('= 56',23)]),undefined)
  assert.equal(printedTempo([run('♩ = 96–124')]),undefined)
  assert.equal(printedTempo([run('200 BPM',20,170)],{top:90,gap:10}),undefined)
})

test('Auto scan accounts for all pages in order, preserving absolute page numbers',async()=>{
  const calls=[],status=[]
  const result=await pages({numPages:4},{active:()=>true,notice:t=>status.push(t),async read(i,meter){
    calls.push([i,meter])
    if(i===1||i===3)throw Error('No staves')
    return {number:i,suggestion:{scan:{events:[{}],lower:[{}],meterHint:'3/4'}}}
  }})
  assert.equal(result.total,4)
  assert.deepEqual(result.skipped,[1,3])
  assert.deepEqual(result.results.map(x=>x.number),[2,4])
  assert.deepEqual(calls,[[1,undefined],[2,undefined],[3,'3/4'],[4,'3/4']])
  assert.equal(status.length,4)
})

test('Cancellation and oversized scans cannot replace a previous arrangement with partial data',async()=>{
  let active=true
  const io={active:()=>active,notice(){},async read(){active=false;return {}}}
  assert.equal(await pages({numPages:3},io),undefined)
  active=true
  await assert.rejects(pages({numPages:25},io),/24 páginas/)
  io.read=async()=>({suggestion:{scan:{events:Array(1024)}}})
  await assert.rejects(pages({numPages:2},io),/1536/)
  io.read=async()=>undefined
  await assert.rejects(pages({numPages:2},io),/recortar/)
})
