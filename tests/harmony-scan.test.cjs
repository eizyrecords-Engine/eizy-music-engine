const { test } = require('node:test')
const assert = require('node:assert/strict')
require('../studio/harmony-import.js')
const { read, supports, analyze } = require('../studio/harmony-scan.js')

// Synthetic treble scale. Generate ink pixels directly, with neither a
// pre-existing score image nor any browser/font dependencies on the runner.
const pitches = [60,62,64,65,67,69,71,72]
function sheet({rows=1, rise=0, dark=false, blank=false, empty=false, shade=false, gap=14, beam=false}={}) {
  const width=40*gap, height=(12*rows+2)*gap
  const data=new Uint8ClampedArray(width*height*4)
  for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
    const g=gap, top=g*5, staff=Math.floor(y/(g*12))
    const v=(y-Math.round(rise*(x-width/2)/width)-top)/g-staff*12, u=x/g
    let black=false
    if (staff<rows && u>=1 && u<=39 && !blank) {
      for (let line=0; line<5; line++) if (Math.abs(v-line)<.064) black=true
      if (v>=0 && v<=4 && [1,21,39].some(bar=>Math.abs(u-bar)<.07)) black=true
      const k=Math.round((u-4)/4.5)
      if (k>=0 && k<8 && !empty) {
        const i=staff%2?7-k:k
        const r=u-4-k*4.5, t=v-5+i*.5, up=i<6
        const half=!beam && i===3, whole=!beam && i===7
        if (i===0 && Math.abs(t)<.06 && Math.abs(r)<1) black=true
        const oval=(r/(whole ? .81 : .58))**2 + ((t+(whole?0:.24)*r)/.49)**2
        const hole=(r/(whole ? .35 : .4))**2 + ((t+(whole?-.30:.55)*r)/(whole ? .36 : .18))**2
        if (oval<1 && ((!half && !whole) || hole>=1)) black=true
        if (!whole && Math.abs(r-(up ? .52 : -.52))<.08 && t*(up?-1:1)>=0 && Math.abs(t)<=3.3) black=true
        if (beam && u>=4.52 && u<=4.52+4.5*5 && Math.abs(v-(2-(u-4.52)/9))<.25) black=true
      }
    }
    let value=black?13:250
    if (dark) value=255-value
    if (shade) value*=.6+.4*x/width
    const i=4*(y*width+x)
    data[i]=data[i+1]=data[i+2]=value; data[i+3]=255
  }
  return {width,height,data}
}

test('Vertical treble positions include a ledger line, filled heads, half and whole notes',()=>{
  const s=analyze(sheet(),'Escala')
  assert.equal(s.title,'Escala')
  assert.deepEqual(s.notes.map(n=>n.midi),pitches)
  assert.deepEqual(s.notes.map(n=>n.dur),[1,1,1,2,1,1,1,4])
  assert.deepEqual(s.notes.map(n=>n.at),[0,1,2,3,5,6,7,8])
  assert.equal(s.beats,12)
  assert.equal(s.scan.staves,1)
  assert.ok(s.warnings.length)
  assert.deepEqual(s.chords,[])
})
test('A second line is read left to right, after the first',()=>{
  const score=analyze(sheet({rows:2}))
  assert.equal(score.scan.staves,2)
  assert.deepEqual(score.notes.map(n=>n.midi),pitches.concat([...pitches].reverse()))
})
test('Small changes in scale, page rotation, shadows and dark mode',()=>{
  for (const options of [{rise:22,shade:true},{rise:-14,dark:true},{gap:10},{gap:20,dark:true}]) {
    const s=analyze(sheet(options))
    assert.deepEqual(s.notes.map(n=>n.midi),pitches)
    if (options.rise) assert.equal(Math.sign(s.scan.rotation),Math.sign(options.rise))
  }
})
test('A thick beam changes the duration of its group',()=>{
  const s=analyze(sheet({beam:true}))
  assert.deepEqual(s.notes.map(n=>n.dur),[.5,.5,.5,.5,.5,.5,1,1])
})
test('Blank page, staff without notes and invalid inputs never fabricate a melody',async()=>{
  assert.throws(()=>analyze(sheet({blank:true})),/cinco líneas/)
  assert.throws(()=>analyze(sheet({empty:true})),/no notas/)
  assert.throws(()=>analyze(sheet({gap:5,empty:true})),/resolución/)
  assert.throws(()=>analyze({width:4000,height:4000}),/imagen/)
  assert.ok(supports({name:'scan.JPG'}))
  assert.ok(supports({type:'image/webp'}))
  assert.ok(!supports({name:'score.pdf'}))
  await assert.rejects(read(new File(['<svg></svg>'],'false.png')),/contenido/)
  await assert.rejects(read({name:'big.png',size:17*1024*1024}),/16 MB/)
})
test('File reader releases its object URL and returns a score without original image data',async t=>{
  const testSheet=sheet()
  t.after(()=>{ delete globalThis.document; delete globalThis.Image })
  let savedURL
  globalThis.Image=class {
    async decode() {
      savedURL=this.src
      this.naturalWidth=testSheet.width
      this.naturalHeight=testSheet.height
    }
    removeAttribute(name){delete this[name]}
  }
  globalThis.document={
    createElement(name) {
      assert.equal(name,'canvas')
      return { getContext:()=>({ drawImage(){}, getImageData:()=>testSheet }) }
    }
  }
  const fixture=new File([new Uint8Array([137,80,78,71,13,10,26,10])],'Mi escala.PNG')
  const s=await read(fixture)
  assert.equal(s.title,'Mi escala')
  assert.deepEqual(s.notes.map(n=>n.midi),pitches)
  assert.equal(JSON.stringify(s).includes(savedURL),false)
  assert.equal(require('node:buffer').resolveObjectURL(savedURL),undefined)
})
