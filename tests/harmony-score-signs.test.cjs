const test = require('node:test')
const assert = require('node:assert/strict')
require('../studio/harmony-engine.js')
require('../studio/harmony-score.js')
const {measures,barSvg,clefs,xml}=globalThis.EizyHarmonyScore
const original={source:true}
const count=(s,re)=>(s.match(re)||[]).length
const exercise=(written,extra={})=>({
  title:'Ejercicio',meter:'4/4',key:'C',bpm:90,beats:4,barBeats:4,written,...extra
})
function render(score,octave=0){
  const before=structuredClone(score)
  const bars=measures(score,original,octave*12)
  const svg=bars.map((b,i)=>barSvg(b,i+1,score.key,b.minScale)).join('')
  const text=xml(score,original,{octave})
  assert.doesNotMatch(svg+text,/undefined|NaN|Infinity/)
  assert.deepEqual(score,before)
  for(const bar of bars)for(const line of bar.parts)
    assert.equal(line.reduce((s,n)=>s+n.d,0),bar.end-bar.start)
  assert.ok(clefs(score.meter,bars[0].register).includes('height:'+bars[0].height+'px'))
  return {bars,svg,text}
}

test('Written flags and multiple dots on notes and rests survive the display grid',()=>{
  const {bars,svg,text}=render(exercise([
    {at:0,dur:1/16,midi:72,figure:'64th'},
    {at:1/16,dur:1/32,midi:72,figure:'128th'},
    {at:3/32,dur:1/64,midi:72,figure:'256th'},
    {at:7/64,dur:1/64,midi:72,figure:'256th'},
    {at:1/8,dur:1.875,midi:72,figure:'quarter',dots:3},
    {at:2,dur:1.75,midi:null,figure:'quarter',dots:2},
    {at:3.75,dur:.25,midi:null}
  ]))
  assert.deepEqual(bars[0].parts[0].map(n=>n.d),[30,15,8,7,900,840,120])
  assert.equal(count(svg,/<circle /g),5)
  assert.equal(count(text,/<dot\/>/g),5)
  assert.match(text,/<type>64th<\/type>/)
  assert.match(text,/<type>128th<\/type>/)
  assert.equal(count(text,/<type>256th<\/type>/g),2)
  assert.match(text,/<beam number="6">begin/)
  assert.match(text,/<rest\/><duration>840<\/duration><type>quarter<\/type><dot\/><dot\/>/)
})

test('Seven in four, including a rest, has one bracket and no accumulated rounding error',()=>{
  const written=Array.from({length:14},(_,j)=>({
    at:j/7,dur:1/7,midi:j===2?null:71,figure:'16th',tupletRatio:[7,4]
  }))
  const {text,svg,bars}=render(exercise(written))
  const first=bars[0].parts[0].slice(0,7)
  assert.ok(first.every(n=>n.index===4 && !n.odd))
  assert.equal(first.reduce((s,n)=>s+n.d,0),480)
  assert.equal(count(text,/<actual-notes>7<\/actual-notes><normal-notes>4<\/normal-notes>/g),14)
  assert.equal(count(text,/<tuplet type="start"/g),2)
  assert.equal(count(text,/<tuplet type="stop"/g),2)
  assert.equal(count(svg,new RegExp('&#'+0xe887+';','g')),2)
})

test('Nested slurs, glissando, tied pitches and grace notes stay independent across bars',()=>{
  const {text,svg}=render(exercise([
    {at:0,dur:2,midi:69,slurStarts:[1],grace:[68,67],dynamic:'sfz'},
    {at:2,dur:1,midi:72,slurStarts:[2],glissStart:'glissando'},
    {at:3,dur:1,midi:71,tie:true},
    {at:4,dur:1,midi:71},
    {at:5,dur:1,midi:73,slurEnds:[2],glissEnd:'glissando',glissStart:'slide'},
    {at:6,dur:2,midi:69,slurEnds:[1],glissEnd:'slide'}
  ],{beats:8,lower:[
    {at:0,dur:4,midi:null,marks:['fermata']},
    {at:4,dur:4,midi:48,dynamic:'pp',marks:['tenuto','down-bow']}
  ]}),1)
  assert.equal(count(svg,/class="h-slur"/g),4)
  assert.equal(count(svg,/class="h-gliss"/g),2)
  assert.equal(count(text,/<tie type=/g),2)
  assert.equal(count(text,/<slur type=/g),4)
  assert.equal(count(text,/<glissando type=/g),2)
  assert.equal(count(text,/<slide type=/g),2)
  assert.match(text,/<slur type="stop" number="2"/)
  assert.equal(count(text,/<grace\/>/g),2)
  assert.match(text,/<grace\/><pitch><step>A<\/step><alter>-1<\/alter><octave>5<\/octave><\/pitch><type>eighth<\/type><\/note>/)
  assert.match(text,/<dynamics><sfz\/><\/dynamics>/)
  const lower=text.split('<part id="P2">')[1]
  assert.match(lower,/<rest measure="yes"\/><duration>1920<\/duration><notations><fermata\/>/)
  assert.match(lower,/<dynamics><pp\/><\/dynamics>/)
  assert.match(lower,/<articulations><tenuto\/><\/articulations><technical><down-bow\/><\/technical>/)
})

test('Each sign has an engraving and its own MusicXML notation family',()=>{
  const families={
    articulations:'staccato staccatissimo tenuto accent strong-accent detached-legato spiccato breath-mark caesura scoop plop doit falloff stress unstress soft-accent',
    ornaments:'trill-mark mordent inverted-mordent turn inverted-turn delayed-turn delayed-inverted-turn vertical-turn inverted-vertical-turn shake schleifer',
    technical:'up-bow down-bow snap-pizzicato harmonic open-string stopped'
  }
  const baseline=render(exercise([{at:0,dur:4,midi:72}]))
  for(const [family,list] of Object.entries(families))for(const mark of list.split(' ')){
    const {text,svg}=render(exercise([{at:0,dur:4,midi:72,marks:[mark,mark]}]))
    assert.ok(text.includes('<'+family+'><'+mark+'/></'+family+'>'),mark)
    assert.equal(count(svg,/class="h-glyph"/g),count(baseline.svg,/class="h-glyph"/g)+1,mark)
  }
  const {text,svg}=render(exercise([
    {at:0,dur:1,keys:[60,64,67],marks:['arpeggiate','accent']},
    {at:1,dur:1,keys:[60,64,67],marks:['non-arpeggiate']},
    {at:2,dur:1,midi:72,marks:['pizzicato','bend'],bendAlter:1.5},
    {at:3,dur:1,midi:72,tremolo:5}
  ]))
  assert.equal(count(text,/<arpeggiate\/>/g),3)
  assert.equal(count(text,/<accent\/>/g),1)
  assert.equal(count(text,/<non-arpeggiate type=/g),2)
  assert.match(text,/<note pizzicato="yes">/)
  assert.match(text,/<bend><bend-alter>1.5<\/bend-alter><\/bend>/)
  assert.match(text,/<tremolo type="single">5<\/tremolo>/)
  assert.match(svg,/>pizz\.<\/text>/)
})

test('Unknown names and malformed metadata never become XML elements or SVG',()=>{
  const payload='x/><script>alert(1)</script><x'
  const {svg,text}=render(exercise([
    {at:0,dur:1,midi:72,marks:[payload,'constructor','__proto__','accent'],dynamic:payload,
      slurStarts:[payload],tremolo:payload,glissStart:payload,grace:[payload,-1,128]},
    {at:1,dur:1,midi:72,slurEnds:[payload],glissEnd:payload,figure:payload,dots:Infinity,
      tupletRatio:[payload,4],marks:[['accent']]},
    {at:2,dur:2,midi:72,glissStart:'slide',slurStarts:[1]}
  ]))
  assert.doesNotMatch(svg+text,/script|constructor|__proto__|<slide |<slur |<grace|<tremolo|<glissando/)
  assert.equal(count(text,/<accent\/>/g),1)
})

test('A quarter and an eighth together complete a triplet before the next group',()=>{
  const written=[0,2,3,4,5].map((pulse,i)=>({
    at:pulse/3,dur:(i?1:2)/3,midi:72,figure:i?'eighth':'quarter',tupletRatio:[3,2]
  }))
  const {bars,text}=render(exercise(written))
  const track=bars[0].parts[0]
  assert.deepEqual(track.filter(n=>n.tupletStart).map(n=>n.at),[0,480])
  assert.deepEqual(track.filter(n=>n.tupletEnd).map(n=>n.at+n.d),[480,960])
  assert.equal(count(text,/<time-modification>/g),5)
})
