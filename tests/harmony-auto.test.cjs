const test=require('node:test')
const assert=require('node:assert/strict')
require('../studio/harmony-import.js')
const {decode}=require('../studio/harmony-vector.js')
const {pages,attacks,original}=require('../studio/harmony-reading.js')

// Artificial engraving in page coordinates, not a score file. The bottom
// staff line (y=140) is E4, and every five units is a diatonic step.
const glyph=(kind,x,y=140)=>({kind,x,y,h:40,w:10,font:'music',text:kind})
const text=(text,x,y=80)=>({text,x,y,h:12,w:26,font:'print'})
const header=()=>[glyph('treble',8,130),glyph('4',55,110),glyph('4',55,130)]
function page(edges,tokens,arcs=[]){
  const horizontal=Array.from({length:5},(_,i)=>({x:0,y:100+i*10,end:edges.at(-1)}))
  const vertical=edges.map(x=>({x,y:100,end:140}))
  return decode({horizontal,vertical,arcs},tokens,'Prueba de geometría')
}
function pickup(){
  return page([160,400,640],[...header(),text('♩ = 116',50,28),glyph('black',110),
    glyph('half',200),glyph('quarterRest',290),glyph('black',340,130),glyph('whole',440,125),
    text('Em7',200),text('A7',440),text('B♭7',540)],
    [{x:115,y:150,u:205,v:150}])
}

test('Digital scan preserves the pickup, tie, rest, tempo and changes over a held note',()=>{
  const suggestion=pickup()
  assert.ok(suggestion?.scan.vector)
  const score=pages([{suggestion,number:1}])
  assert.equal(score.pickup,1)
  assert.equal(score.beats,9)
  assert.equal(score.meter,'4/4')
  assert.equal(score.bpm,116)
  assert.equal(score.reading,'text')
  assert.equal(score.written[0].tie,true)
  assert.deepEqual(score.written.map(n=>[n.at,n.midi,n.dur]),
    [[0,64,1],[1,64,2],[3,null,1],[4,67,1],[5,69,4]])
  assert.deepEqual(attacks(score.written),[
    {at:0,midi:64,dur:3},{at:4,midi:67,dur:1},{at:5,midi:69,dur:4}
  ])
  assert.deepEqual(score.chords,[
    {at:1,name:'Em7',dur:4},{at:5,name:'A7',dur:2},{at:7,name:'Bb7',dur:2}
  ])
})

test('Page boundaries follow the first pickup and keep original offsets, chords and skipped-page report',()=>{
  const p1=pickup()
  const p2=page([400],[...header(),text('Dm7',100),glyph('whole',100,145)])
  const before=structuredClone(p2)
  const score=pages([{number:1,suggestion:p1},{number:3,suggestion:p2}],[2],3)
  assert.deepEqual(score.report,{method:'digital',total:3,skipped:[2]})
  assert.ok(score.warnings.some(w=>w.includes('2')))
  assert.equal(score.beats,13)
  assert.equal(score.pickup,1)
  assert.equal(score.bpm,116)
  assert.deepEqual(score.written.at(-1),{midi:62,at:9,dur:4})
  assert.deepEqual(score.chords.slice(-2),[{at:7,name:'Bb7',dur:2},{at:9,name:'Dm7',dur:4}])
  assert.deepEqual(p2,before)
})

test('An accidental lasts through one measure only. A printed dot and simultaneous notes survive assembly',()=>{
  const suggestion=page([320,640],[...header(),glyph('sharp',80),glyph('black',100),
    glyph('black',160),glyph('half',235),glyph('half',370,135),glyph('dot',390,135),
    glyph('black',565),glyph('black',565,130)])
  const score=pages([{suggestion}])
  assert.deepEqual(score.written.map(n=>[n.at,n.midi,n.dur]),
    [[0,65,1],[1,65,1],[2,65,2],[4,65,3],[7,67,1]])
  assert.deepEqual(score.written.at(-1).keys,[64,67])
  assert.equal(score.reading,'empty')
  assert.deepEqual(score.chords,[])
})

test('Incomplete internal bars and unsupported glyph geometry defer to optical recognition',()=>{
  const bar=[...header(),glyph('whole',100)]
  assert.equal(page([200,400,600],[...bar,glyph('half',255),glyph('whole',460)]),null)
  assert.equal(page([200,400,600],[...bar,glyph('whole',460)]),null)
  assert.equal(page([200],[...bar,glyph('black',155)]),null)
  assert.equal(page([200],[...bar,glyph('dot',180)]),null)
  assert.equal(page([200],[...header(),glyph('whole',100,137.5)]),null)
  assert.equal(page([200],[glyph('treble',8,130),glyph('whole',100)]),null)
  assert.equal(page([200],[...bar,glyph('bass',35,110)]),null)
  assert.throws(()=>pages([]),/notas/)
})

test('Independent voicings and bass modes never mutate either printed part',()=>{
  const s=pickup()
  s.scan.lower=[{at:1,dur:2,midi:43},{at:5,dur:4,midi:48}]
  const score=pages([{suggestion:s}]),snapshot=structuredClone(score)
  const support={chords:[{at:1,dur:4,voicing:[57,60,64],bass:40}]}
  for(const piano of [false,true])for(const bass of [false,true]){
    const result=original(score,support,{piano,bass})
    assert.equal(result.source,true)
    assert.equal(result.piano.length,Number(piano))
    assert.equal(result.bassLine.length,Number(bass))
    assert.deepEqual(score,snapshot)
  }
})

test('Later pages can inherit a printed meter without guessing on the first page',()=>{
  const ink={horizontal:Array.from({length:5},(_,i)=>({x:0,y:100+i*10,end:400})),vertical:[],arcs:[]}
  const tokens=[glyph('treble',8,130),glyph('half',120),glyph('black',250)]
  assert.equal(decode(ink,tokens,'Example'),null)
  const next=decode(ink,tokens,'Example','3/4')
  assert.equal(next.meter,'3/4')
  assert.equal(next.beats,3)
  assert.equal(next.pickup,0)
})
test('Browser scripts register the digital reader without a Node module loader',()=>{
  const fs=require('node:fs'),vm=require('node:vm')
  const source=file=>fs.readFileSync(require.resolve('../studio/'+file),'utf8')
  const files=Array.from(source('index.html').matchAll(/<script defer src="([^"]+)"/g),m=>m[1])
  const context=vm.createContext({})
  for(const file of files)if(/^harmony-(?:engine|symbols|vector|reading|pdf)\.js$/.test(file))
    vm.runInContext(source(file),context,{filename:file})
  assert.equal(typeof context.EizyVector.read,'function')
  assert.equal(typeof context.EizyReading.pages,'function')
  assert.equal(typeof context.EizyPDF.mount,'function')
})
