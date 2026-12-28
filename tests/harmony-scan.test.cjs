const { test } = require('node:test')
const assert = require('node:assert/strict')
require('../studio/harmony-import.js')
const { read, supports, analyze } = require('../studio/harmony-scan.js')

// Synthetic treble scale. Generate ink pixels directly, with neither a
// pre-existing score image nor any browser/font dependencies on the runner.
const pitches = [60,62,64,65,67,69,71,72]
function sheet({rows=1, rise=0, dark=false, blank=false, empty=false, shade=false, gap=14, beam=false, rest=false, dot=false, four=false, tie=false, double=false, omit=[], connect=false}={}) {
  const width=40*gap, height=(12*rows+2)*gap
  const data=new Uint8ClampedArray(width*height*4)
  for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
    const g=gap, top=g*5, staff=Math.floor(y/(g*12))
    const v=(y-Math.round(rise*(x-width/2)/width)-top)/g-staff*12, u=x/g
    let black=false
    if (staff<rows && u>=1 && u<=39 && !blank) {
      for (let line=0; line<5; line++) if (Math.abs(v-line)<.064) black=true
      if (v>=0 && v<=4 && [1,21,39].some(bar=>Math.abs(u-bar)<.07)) black=true
      if (connect && Math.abs(u-1)<.07 && (staff%2?v<0:v>4)) black=true
      const k=Math.round((u-4)/4.5)
      if(four && u>1.4 && u<3.12 && v>=0 && v<4){
        const shape=['   ###  ','   ###  ','  ###   ','  ##    ',' ##  #  ',' ##  #  ','##  ##  ','########','    ##  ','    ##  ','    ##  ','   #### ']
        if(shape[Math.floor(v%2*6)][Math.floor((u-1.4)*8/1.72)]==='#')black=true
      }
      if(rest && k===1){
        if(Math.abs(u-8.5)<.56&&v>=1.46&&v<2)black=true
      }else if (k>=0 && k<8 && !empty && !omit.includes(staff*8+k) && !(four && k===5)) {
        const i=tie && k===1?0:staff%2?7-k:k
        const r=u-4-k*4.5, t=v-5+i*.5, up=i<6
        const half=!beam && !four && i===3, whole=!beam && !four && i===7

        if(double && i===2){
          if((r/.58)**2+((t+2.5+.24*r)/.49)**2<1)black=true
          if(Math.abs(r-.52)<.08 && t<=0 && t>=-6)black=true
        }
        if (dot && i===0 && (r-1.15)**2+(t+.5)**2<.17**2)black=true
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

test('Rests and augmentation dots affect written positions without creating pitched notes',()=>{
  const s=analyze(sheet({rest:true,dot:true}))
  assert.equal(s.scan.events[0].dur,1.5)
  assert.equal(s.scan.events[1].midi,null)
  assert.equal(s.scan.events[1].dur,2)
  assert.equal(s.scan.events[1].at,1.5)
  assert.equal(s.notes.length,7)
  assert.equal(s.notes[1].at,3.5)
  assert.deepEqual(s.scan.systems[0].measures.map(m=>[m.at,m.dur]),[[0,6.5],[6.5,7]])
})
test('A visible meter and bar lines allow a missing beat to be marked for review',()=>{
  const s=analyze(sheet({four:true,rows:2}))
  assert.equal(s.meter,'4/4')
  assert.equal(s.scan.events.filter(e=>e.inferred).length,2)
  assert.deepEqual(s.scan.systems.flatMap(sys=>sys.measures.map(m=>[m.at,m.dur])),[[0,4],[4,4],[8,4],[12,4]])
  assert.ok(s.scan.events.every(n=>!n.inferred||(n.midi===null && n.dur===1)))
  assert.ok(s.warnings.some(w=>w.includes('silencios donde faltaban')))
})
test('Shared references keep ties and expression slurs in sync with timed events',t=>{
  const {EizyTies,EizyChordOCR}=globalThis
  t.after(()=>Object.assign(globalThis,{EizyTies,EizyChordOCR}))
  const fixture=sheet({tie:true})
  globalThis.EizyTies={detect({systems}){
    const [a,b,c,d]=systems[0].notes
    return [[a,b],[c,d]]
  }}
  globalThis.EizyChordOCR={read({pixels,width,height,systems,rgba,rotation}){
    assert.equal(pixels.length,width*height)
    assert.equal(rgba,fixture.data)
    assert.equal(rotation,0)
    assert.ok(systems[0].notes[0].tie)
    return [{x:42,y:16,text:'C'}]
  }}
  const {notes,scan}=analyze(fixture)
  assert.equal(notes[0],scan.events[0])
  assert.equal(notes[0].tie,true)
  assert.equal(notes[1].tie,undefined)
  assert.equal(notes[2].slurStart,true)
  assert.equal(notes[3].slurEnd,true)
  assert.equal(scan.ink[0].text,'C')
  assert.equal('pixels' in scan,false)
})

test('A second head on an upward shared stem selects the upper voice without adding beats',()=>{
  const s=analyze(sheet({double:true}))
  assert.equal(s.notes.length,8)
  assert.equal(s.notes[2].midi,72)
  assert.equal(s.notes[3].at,3)
})


test('Two-hand scan keeps every left-hand attack when the right hand enters on the second beat',()=>{
  const {assemble,attacks}=require('../studio/harmony-reading.js')
  const input=sheet({rows:2,four:true,double:true,omit:[0]})
  const s=analyze(input,'Piano','pair')
  assert.equal(s.scan.paired,1)
  assert.deepEqual(s.scan.systems[0].measures.map(m=>m.at),[0,4])
  assert.deepEqual(s.scan.lowerSystems[0].measures.map(m=>m.at),[0,4])
  assert.equal(s.scan.events[0].inferred,true)
  assert.equal(s.scan.events[0].midi,null)
  assert.deepEqual(s.scan.events[2].keys,[64,72])
  assert.equal(s.scan.events[2].dur,1)
  assert.deepEqual(s.scan.lower.map(n=>n.midi),[52,50,48,47,45,41,40,null])
  const score=assemble(s.scan.events,[],s.meter,s.scan.lower)
  assert.equal(score.beats,8)
  assert.deepEqual(attacks(score.written).filter(n=>n.at===2).map(n=>n.midi),[64,72])
  assert.deepEqual(attacks(score.lower).map(n=>n.at),[0,1,2,3,4,5,6])
})

test('Two piano systems preserve missing left-hand beats. An upper-only scan skips connected staves.',()=>{
  const input=sheet({rows:4,four:true,double:true,connect:true,omit:[9,24]})
  const s=analyze(input,'Piano','pair')
  assert.equal(s.scan.paired,2)
  assert.equal(s.beats,16)
  assert.deepEqual(s.scan.lower.map(n=>n.at),Array.from({length:16},(_,i)=>i))
  assert.equal(s.scan.lower[1].midi,null)
  assert.equal(s.scan.lower[2].midi,48)
  assert.equal(s.scan.lower[8].midi,null)
  assert.equal(s.scan.lower[9].midi,50)
  const upper=analyze(input,'Voz','upper')
  assert.equal(upper.scan.bassSkipped,2)
  assert.equal(upper.scan.lower.length,0)
  assert.deepEqual(upper.scan.events.map(n=>n.midi),s.scan.events.map(n=>n.midi))
  assert.equal(analyze(input).scan.paired,2)
})

test('A real pickup shared by both hands is not padded to a whole measure',()=>{
  const input=sheet({rows:2,four:true,omit:[0,1,8,9]})
  const s=analyze(input,'Piano','pair')
  assert.deepEqual(s.scan.systems[0].measures.map(m=>m.at),[0,2])
  assert.deepEqual(s.scan.lowerSystems[0].measures.map(m=>m.at),[0,2])
  assert.equal(s.scan.events[0].midi,64)
  assert.equal(s.scan.lower[0].midi,48)
})

test('An empty first treble measure cannot erase a left-hand intro or the next bar',()=>{
  const input=sheet({rows:2,four:true,omit:[0,1,2,3]})
  const s=analyze(input,'Piano','pair')
  assert.equal(s.beats,8)
  assert.equal(s.scan.events[0].midi,null)
  assert.equal(s.scan.events[0].dur,4)
  assert.equal(s.scan.events[1].at,4)
  assert.deepEqual(s.scan.lower.map(n=>n.midi),[52,50,48,47,45,41,40,null])
})
