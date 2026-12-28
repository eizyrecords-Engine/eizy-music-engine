const {test}=require('node:test')
const assert=require('node:assert/strict')
require('../studio/harmony-import.js')
const {decode,annotate}=require('../studio/harmony-vector.js')
const {analyze}=require('../studio/harmony-scan.js')
const {pages}=require('../studio/harmony-reading.js')

// Isolated shapes and single-pitch counting exercises only. The coordinates
// are synthetic PDF baselines, with one staff space equal to ten units.
const glyph=(text,x,y=140,w=10)=>({text,x,y,w,h:40,font:'music'})
const label=(text,x,y=76)=>({text,x,y,w:23,h:13,font:'letters'})
function vector(tokens,edges=[260],time='\ue08a'){
  const horizontal=Array.from({length:5},(_,i)=>({x:0,y:100+10*i,end:edges.at(-1)}))
  const vertical=edges.map(x=>({x,y:100,end:140}))
  return decode({horizontal,vertical,arcs:[]},[glyph('\ue050',4,130),glyph(time,36,120),...tokens],'Ejercicio')
}

test('The PDF clock retains the pickup, simile and dots on both sides of the same bar',()=>{
  const score=vector([glyph('\ue0a4',80),glyph('\ue043',128),glyph('\ue0a2',165),
    glyph('\ue500',313,120),glyph('\ue044',368,115,4),glyph('\ue044',368,125,4),
    glyph('\ue043',385),glyph('\ue0a2',430),glyph('\ue041',490)], [120,260,380,500])
  assert.deepEqual(score.scan.form,[
    {at:0,dur:1},{at:1,dur:4,forward:true},{at:5,dur:4,repeatBars:1,backward:2},
    {at:9,dur:4,forward:true,backward:2}
  ])
  assert.equal(score.pickup,1)
  assert.equal(score.beats,13)
  assert.equal(score.scan.events[2].midi,null)
  assert.equal(score.notes.length,3)
  const playback=pages([{suggestion:score}])
  assert.equal(playback.beats,25)
  assert.equal(playback.written.filter(n=>n.midi!=null).length,7)
})

test('Two-bar simile, voltas and jump instructions keep their own written locations',()=>{
  const score=vector([glyph('\ue040',56),glyph('\ue047',72,78),glyph('\ue0a2',80),
    glyph('\ue0a2',210),label('1.',183),label('To Coda',250),
    glyph('\ue501',390,120,20),glyph('\ue041',510),label('2.',525),
    glyph('\ue0a2',550),label('D.S. al Coda',583),glyph('\ue048',655,78),
    glyph('\ue0a2',700),label('Fine',730)], [180,300,400,520,650,780])
  assert.deepEqual(score.scan.form.map(b=>b.repeatBars),[undefined,undefined,2,2,undefined,undefined])
  assert.equal(score.scan.form[0].segno,true)
  assert.equal(score.scan.form[0].forward,true)
  assert.equal(score.scan.form[1].toCoda,true)
  assert.equal(score.scan.form[3].backward,2)
  assert.deepEqual(score.scan.form[1].endings,[1])
  assert.deepEqual(score.scan.form[4].endings,[2])
  assert.equal(score.scan.form[4].jump,'ds')
  assert.equal(score.scan.form[4].until,'coda')
  assert.equal(score.scan.form[5].coda,true)
  assert.equal(score.scan.form[5].fine,true)
})

test('Individual SMuFL notes, flags, rests and multiple dots preserve exact written durations',()=>{
  const s=vector([glyph('\ue0a3',70),glyph('\ue1e7',85,135),glyph('\ue1e7',93,135),
    glyph('\ue0a4',110),glyph('\ue242',120,105),glyph('\ue4e8',143,120),
    glyph('\ue1dd',181),glyph('\ue4e9',212,120)])
  assert.deepEqual(s.scan.events.map(n=>n.dur),[3.5,.25,.125,.0625,.0625])
  assert.equal(s.pickup,0)
  assert.equal(s.scan.events[0].dots,2)
  assert.equal(s.scan.events[0].figure,'half')
  assert.equal(s.scan.events[3].figure,'64th')
  assert.equal(s.scan.events[2].midi,null)
  const common=vector([glyph('\ue0a2',55),glyph('\ue4e3',288,120)],[200,370],'\ue08b')
  assert.equal(common.meter,'2/2')
  assert.equal(common.beats,8)
  const short=vector([glyph('\ue1d3',72),glyph('\ue1d7',103),glyph('𝅘𝅥𝅮',150),glyph('\ue4e3',265,120)],
    [200,340],'\ue08a')
  assert.deepEqual(short.scan.events.map(n=>n.dur),[2,.5,.5,4])
  assert.equal(short.pickup,3)
})

test('Grace notes, accidentals, marks and dynamics do not add beats or extra attacks',()=>{
  const score=vector([glyph('\ue560',55,135),glyph('\ue0a4',75),glyph('\ue4b0',75,95),
    glyph('\ue52d',75,165),glyph('\ue263',105),glyph('\ue0a4',120),glyph('\ue566',119,88),
    glyph('\ue0a4',165),glyph('\ue56d',165,90),glyph('\ue612',165,70),
    glyph('\ue4e5',203,120),glyph('\ue4c1',203,150),label('B♭7',120)])
  assert.equal(score.beats,4)
  assert.deepEqual(score.notes.map(n=>n.midi),[64,66,66])
  assert.deepEqual(score.notes[0].grace,[65])
  assert.equal(score.notes[0].dynamic,'mf')
  assert.deepEqual(score.scan.events.map(n=>n.marks),[['accent','staccato'],['trill-mark'],['mordent','up-bow'],['fermata']])
  assert.deepEqual(score.chords,[{name:'Bb7',at:1}])
})

test('A lone dot, a word in prose and a percent in the margin cannot create a repeat',()=>{
  const s=vector([glyph('\ue0a2',108),glyph('\ue044',249,115),label('Fine art',190),label('%',193)])
  assert.deepEqual(s.scan.form,[{at:0,dur:4}])
})

// Use geometric primitives independent of the engraving masks in the reader.
function image({repeat=true,simile=true,marks=true,dots=0,double=false}={}){
  const g=16,width=40*g,height=14*g
  const data=new Uint8ClampedArray(width*height*4).fill(255)
  for(let y=0;y<height;y++)for(let x=g;x<=39*g;x++){
    const u=x/g,v=y/g-5
    const circle=(a,b,r)=>((u-a)**2+(v-b)**2)<r**2
    let ink=v>=0&&v<=4&&[1,21,39].some(a=>Math.abs(u-a)<.07)
    if(double&&v>=0&&v<=4&&Math.abs(u-38)<.07)ink=true
    for(let i=0;i<5;i++)if(Math.abs(v-i)<.065)ink=true
    for(const a of [4,8,12,16]){
      if(((u-a)/.58)**2+((v-3.5+.24*(u-a))/.49)**2<1)ink=true
      if(Math.abs(u-a-.52)<.07&&v>=0&&v<=3.5)ink=true
    }
    for(let j=0;j<dots;j++)if(circle(5.18+j*.65,3.5,.18))ink=true
    if(marks&&(circle(4,4.7,.17)||Math.abs(u-8)<.66&&Math.abs(v-4.6)<.11))ink=true
    for(const a of [2,double?37.4:38])if(circle(a,1.5,.2)||repeat&&circle(a,2.5,.2))ink=true
    if(simile&&(Math.abs(u-30+v-2)<.31&&Math.abs(v-2)<1||
      circle(29.24,1.45,.24)||circle(30.76,2.55,.24)))ink=true
    if(ink){
      const p=(y*width+x)*4
      data[p]=data[p+1]=data[p+2]=0
    }
  }
  return {data,width,height}
}
test('Ink alone detects repeat dots, one-bar simile and detached articulations',()=>{
  const s=analyze(image(),'Prueba','auto',{initialMeter:'4/4'})
  assert.deepEqual(s.scan.form,[{at:0,dur:4,forward:true},{at:4,dur:4,repeatBars:1,backward:2}])
  assert.deepEqual(s.notes.map(n=>n.marks),[['staccato'],['tenuto'],undefined,undefined])
  assert.deepEqual(s.notes.map(n=>n.dur),[1,1,1,1])
  const double=analyze(image({double:true}),'Prueba','auto',{initialMeter:'4/4'})
  assert.deepEqual(double.scan.form,s.scan.form)
})
test('Unpaired dots do not cause repeats. Mixed PDFs enrich the optical clock without moving notes',()=>{
  const s=analyze(image({repeat:false,simile:false,marks:false}),'Prueba','auto',{initialMeter:'4/4'})
  assert.deepEqual(s.scan.form,[{at:0,dur:4},{at:4,dur:4}])
  assert.ok(s.notes.every(n=>!n.marks))
  annotate(s,[{text:'\ue560',x:32,y:66,w:12,h:10},{text:'\ue567',x:54,y:58,w:20,h:10},
    {text:'\ue52b',x:119,y:161,w:18,h:10},{text:'D.C. al Fine',x:549,y:51,w:60,h:14}])
  assert.deepEqual(s.notes[0].marks,['turn'])
  assert.equal(s.notes[1].dynamic,'pp')
  assert.equal(s.scan.form[1].jump,'dc')
  assert.deepEqual(s.notes.map(n=>n.at),[0,1,2,3])
})
test('Aligned optical augmentation dots lengthen the note but a staccato below it does not',()=>{
  for(const [dots,dur] of [[1,1.5],[2,1.75],[3,1.875]]){
    const s=analyze(image({dots,repeat:false,simile:false}))
    assert.equal(s.notes[0].dur,dur)
    assert.deepEqual(s.notes[0].marks,['staccato'])
    assert.equal(s.notes[1].at,dur)
  }
})
