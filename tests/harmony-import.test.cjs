const test = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { read, estimatedKey } = require('../studio/harmony-import.js')
const { midi, musicXML } = require('../studio/formats.js')

// Node lacks the browser's XML DOM. Use the project's existing Python runtime
// for XML parsing and ZIP fixtures, without adding a production dependency.
function python(code, input) {
  return execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
    ['-c', code], { input })
}
class Element {
  constructor([tag, attributes, text, children]) {
    this.localName = tag
    this.attributes = attributes
    this.children = children.map(c => new Element(c))
    this.textContent = text + this.children.map(c => c.textContent).join('')
  }
  getAttribute(name) { return this.attributes[name] ?? null }
  hasAttribute(name) { return Object.hasOwn(this.attributes, name) }
  getElementsByTagNameNS(ns, name) {
    const found = []
    for (const c of this.children) {
      if (c.localName === name) found.push(c)
      found.push(...c.getElementsByTagNameNS(ns, name))
    }
    return found
  }
}
globalThis.DOMParser = class {
  parseFromString(input) {
    const tree = python(`
import json, sys, xml.etree.ElementTree as ET
def node(el):
    return [el.tag.split('}')[-1], el.attrib, el.text or '', [node(c) for c in el]]
try:
    print(json.dumps(node(ET.fromstring(sys.stdin.buffer.read()))))
except ET.ParseError:
    print('["parsererror", {}, "", []]')
`, input)
    const documentElement = new Element(JSON.parse(tree))
    return {
      documentElement,
      getElementsByTagNameNS: () => documentElement.localName === 'parsererror' ? [documentElement] : []
    }
  }
}
const file = (data, name = 'prueba.musicxml') => new File([data], name)
const note = (step, duration, extra = '') => '<note><pitch><step>' + step +
  '</step><octave>4</octave></pitch><duration>' + duration + '</duration>' + extra + '</note>'
const xml = measures => '<score-partwise><part id="A">' + measures + '</part></score-partwise>'
const one = xml('<measure>' + note('C', 4) + '</measure>')

test('Estimation uses pitch class and duration without an explicit signature', () => {
  assert.equal(estimatedKey([60,64,67].map(midi => ({ midi, dur:1 }))), 'C')
  assert.equal(estimatedKey([57,60,64].map(midi => ({ midi, dur:1 }))), 'Am')
})
test('Studio XML export round trip preserves rests and ties at barlines', async () => {
  const result = await read(file(musicXML([{ start: 1, end: 5.5, midi: 61 }], 60)))
  assert.deepEqual(result.notes, [{ at: 1, dur: 4.5, midi: 61 }])
  assert.equal(result.beats, 8)
  assert.equal(result.meter, '4/4')
  assert.equal(result.bpm, 60)
  assert.equal(result.parts[0], 'Transcripción EIZY')
  assert.deepEqual(result.chords, [])
})
test('Namespaced XML, pickup, offset slash chord, degree alteration, rest, tie continuation and N.C.', async () => {
  const result = await read(file(`<?xml version="1.0"?>
    <!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
    <score-partwise xmlns="http://www.musicxml.org/ns/musicxml">
      <work><work-title>Estudio</work-title></work>
      <part id="A"><measure number="0" implicit="yes">
        <attributes><divisions>2</divisions><time><beats>6</beats><beat-type>8</beat-type></time>
          <key><fifths>-3</fifths><mode>minor</mode></key></attributes>
        <direction><direction-type><metronome><beat-unit>quarter</beat-unit><beat-unit-dot/>
          <per-minute>60</per-minute></metronome></direction-type></direction>
        ${note('G', 1, '<notations><tied type="start"/></notations>')}
      </measure>
      <measure><harmony><root><root-step>B</root-step><root-alter>-1</root-alter></root>
        <kind>dominant</kind><bass><bass-step>D</bass-step></bass>
        <degree><degree-value>9</degree-value><degree-alter>-1</degree-alter><degree-type>alter</degree-type></degree>
        <offset>1</offset></harmony>
        ${note('G', 2, '<notations><tied type="stop"/></notations>')}
        <harmony><kind>none</kind></harmony>
        <note><rest/><duration>4</duration></note>
      </measure></part>
    </score-partwise>`))
  assert.equal(result.title, 'Estudio')
  assert.equal(result.beats, 3.5)
  assert.equal(result.pickup, .5)
  assert.equal(result.key, 'Cm')
  assert.equal(result.bpm, 90)
  assert.equal(result.meter, '6/8')
  assert.equal(result.barBeats, 3)
  assert.deepEqual(result.notes, [{ at: 0, dur: 1.5, midi: 67 }])
  assert.deepEqual(result.chords, [{ at: 1, dur: .5, name: 'Bb7b9/D' }, { at: 1.5, dur: 2, name: 'N.C.' }])
})
test('Custom chord names, including explicit no-chord spans', async () => {
  const symbols = ['9sus4', '13sus4', '6/9', 'N.C.']
  for (const symbol of symbols) {
    const score = await read(file(xml(`<measure><harmony><root><root-step>F</root-step></root>
      <kind text="${symbol}">other</kind></harmony>${note('F', 4)}</measure>`)))
    assert.equal(score.chords[0].name, symbol === 'N.C.' ? symbol : 'F' + symbol)
  }
})
test('Part selection, transposition into concert pitch, aligned harmony and polyphony warning', async () => {
  const input = file(`<score-partwise><part-list><score-part id="P1"><part-name>Piano</part-name></score-part>
    <score-part id="P2"><part-name>Alto</part-name></score-part></part-list>
    <part id="P1"><measure><sound tempo="88"/><harmony><root><root-step>A</root-step></root>
      <kind>minor-seventh</kind></harmony>${note('C', 4)}
      <backup><duration>4</duration></backup>${note('G', 4)}</measure></part>
    <part id="P2"><measure><attributes><transpose><chromatic>-9</chromatic></transpose></attributes>
      ${note('C', 4)}</measure></part></score-partwise>`)
  const piano = await read(input)
  assert.deepEqual(piano.notes, [{ at: 0, dur: 4, midi: 67 }])
  assert.match(piano.warnings.join(), /polifónica/)
  const lead = await read(input, 1)
  assert.deepEqual(lead.parts, ['Piano', 'Alto'])
  assert.equal(lead.partIndex, 1)
  assert.equal(lead.bpm, 88)
  assert.equal(lead.notes[0].midi, 51)
  assert.deepEqual(lead.chords, [{ at: 0, dur: 4, name: 'Am7' }])
  await assert.rejects(read(input, 2), /parte/)
})
test('Stored and DEFLATE MXL use the declared root entry, including nested paths', async () => {
  for (const method of [0, 8]) {
    const zip = python(`
import io, sys, zipfile
out = io.BytesIO()
with zipfile.ZipFile(out,'w',compression=${method}) as z:
    z.writestr("ignore.xml", "not this file")
    z.writestr("META-INF/container.xml", '<container><rootfiles><rootfile full-path="score/test.xml"/></rootfiles></container>')
    z.writestr("score/test.xml", sys.stdin.buffer.read())
sys.stdout.buffer.write(out.getvalue())
`, one)
    const score = await read(file(zip, 'test.mxl'))
    assert.deepEqual(score.notes, [{ at: 0, dur: 4, midi: 60 }])
    await assert.rejects(read(file(zip.subarray(0, -3), 'test.mxl')), /MXL/)
  }
})
test('Type 0 MIDI from Studio respects PPQ', async () => {
  const result = await read(file(midi([{ start: .5, end: 2.25, midi: 64 }], 120), 'estudio.mid'))
  assert.equal(result.bpm, 120)
  assert.equal(result.title, 'estudio')
  assert.deepEqual(result.notes, [{ at: 1, dur: 3.5, midi: 64 }])
})
test('Type 1 MIDI reads key, meter, running status, channels and trailing silence, excluding percussion', async () => {
  const track = data => [...Buffer.from('MTrk'), 0, 0, 0, data.length, ...data]
  const end = [255, 47, 0]
  const bytes = Uint8Array.from([...Buffer.from('MThd'), 0,0,0,6, 0,1, 0,2, 0,96,
    ...track([0,255,88,4,3,2,24,8, 0,255,89,2,255,0, 0,...end]),
    ...track([0,153,38,100, 0,144,64,92, 96,64,0, 0,145,69,92, 48,69,0, 48,...end])])
  const result = await read(file(bytes, 'test.midi'), 1)
  assert.equal(result.parts.length, 2)
  assert.equal(result.meter, '3/4')
  assert.equal(result.key, 'F')
  assert.equal(result.beats, 2)
  assert.deepEqual(result.notes, [{ at: 1, dur: .5, midi: 69 }])
  await assert.rejects(read(file(bytes.slice(0, -5), 'test.mid')), /MIDI/)
})
test('Explicit format and size failures', async () => {
  await assert.rejects(read(file('')), /contenido/)
  await assert.rejects(read({ size: 9 * 1024 * 1024, arrayBuffer() {} }), /8 MB/)
  await assert.rejects(read(file('<score-partwise>')), /XML/)
  await assert.rejects(read(file('<!DOCTYPE score-partwise [<!ENTITY test "not allowed">]>' + one)), /entidades/)
  await assert.rejects(read(file('<hello/>')), /score-partwise/)
  await assert.rejects(read(file(xml('<measure><note><rest/><duration>4</duration></note></measure>'))), /altura/)
})

test('Separate written and sounding figures round trip through MusicXML with rests, slurs and tie chains',async()=>{
  require('../studio/harmony-engine.js')
  require('../studio/harmony-score.js')
  const original=xml('<measure><attributes><divisions>2</divisions></attributes>'+
    '<note><rest/><duration>1</duration></note>'+
    note('C',3,'<tie type="start"/><notations><slur type="start" number="4"/></notations>')+
    note('C',4,'<tie type="stop"/><tie type="start"/>')+'</measure><measure>'+
    note('C',1,'<tie type="stop"/>')+
    note('D',2,'<notations><slur type="stop" number="4"/></notations>')+
    '<note><rest/><duration>3</duration></note><note><rest/><duration>2</duration></note></measure>')
  const score=await read(file(original))
  assert.deepEqual(score.notes,[{at:.5,dur:4,midi:60},{at:4.5,dur:1,midi:62}])
  assert.deepEqual(score.written,[
    {at:0,dur:.5,midi:null},{at:.5,dur:1.5,midi:60,tie:true,slurStart:true},
    {at:2,dur:2,midi:60,tie:true},{at:4,dur:.5,midi:60},{at:4.5,dur:1,midi:62,slurEnd:true},
    {at:5.5,dur:1.5,midi:null},{at:7,dur:1,midi:null}])
  const saved=globalThis.EizyHarmonyScore.xml(score,{chords:[]})
  const restored=await read(file(saved))
  assert.deepEqual(restored.written,score.written)
  assert.deepEqual(restored.notes,score.notes)
  assert.ok(!('figures' in score))
})

test('Written polyphony retains simultaneous lower notes and slurs, omitting overlapping rests',async()=>{
  const score=await read(file(xml('<measure>'+
    note('G',2,'<voice>1</voice>')+note('F',2,'<voice>1</voice>')+
    '<backup><duration>4</duration></backup>'+
    note('C',1,'<voice>2</voice><notations><slur type="start"/></notations>')+
    '<note><rest/><duration>1</duration><voice>2</voice></note>'+
    note('D',2,'<voice>2</voice><notations><slur type="stop"/></notations>')+
    '</measure>')))
  assert.deepEqual(score.notes,[{at:0,dur:2,midi:67},{at:2,dur:2,midi:65}])
  assert.deepEqual(score.written,[
    {at:0,dur:1,midi:67,keys:[60,67],slurStart:true,tie:true,tieKeys:[67]},
    {at:1,dur:1,midi:67},{at:2,dur:2,midi:65,keys:[62,65],slurEnd:true}
  ])
})

test('Grand-staff MusicXML keeps simultaneous hands, fourths, sixths, partial ties and independent rests',async()=>{
  require('../studio/harmony-engine.js')
  require('../studio/harmony-score.js')
  const group=(step,duration,staff,extra='',add=false)=>{
    const text=note(step,duration,extra+'<staff>'+staff+'</staff>')
      .replace('<octave>4','<octave>'+(staff===1?4:3))
    return add?text.replace('<note>','<note><chord/>'):text
  }
  const input=xml('<measure><attributes><staves>2</staves></attributes>'+
    group('C',2,1,'<tie type="start"/>')+group('F',2,1,'',true)+
    group('C',2,1,'<tie type="stop"/>')+group('A',2,1,'',true)+
    '<backup><duration>4</duration></backup>'+
    '<note><rest/><duration>1</duration><staff>2</staff></note>'+
    group('E',1,2,'<notations><slur type="start"/></notations>')+
    group('G',2,2,'<notations><slur type="stop"/></notations>')+
    group('B',2,2,'',true)+'</measure>')
  const s=await read(file(input))
  assert.deepEqual(s.notes,[{at:0,dur:2,midi:65},{at:2,dur:2,midi:69}])
  assert.deepEqual(s.written,[
    {at:0,dur:2,midi:65,keys:[60,65],tieKeys:[60]},
    {at:2,dur:2,midi:69,keys:[60,69]}])
  assert.deepEqual(s.lower,[
    {at:0,dur:1,midi:null},{at:1,dur:1,midi:52,slurStart:true},
    {at:2,dur:2,midi:59,keys:[55,59],slurEnd:true}])
  const restored=await read(file(globalThis.EizyHarmonyScore.xml(s,{source:true})))
  assert.deepEqual(restored.written,s.written)
  assert.deepEqual(restored.lower,s.lower)
  assert.deepEqual(restored.parts,['Mano derecha','Mano izquierda'])
  assert.equal(restored.beats,4)
  assert.equal(restored.reading,'empty')
})

test('Overlapping voices prolong held fingers while equally pitched repeated attacks stay separate',async()=>{
  const s=await read(file(xml('<measure>'+note('C',4)+
    '<backup><duration>4</duration></backup>'+
    note('E',1)+note('E',1)+note('G',2)+'</measure>')))
  assert.deepEqual(s.written.map(n=>n.keys),[[60,64],[60,64],[60,67]])
  assert.deepEqual(s.written.map(n=>n.tieKeys),[[60],[60],undefined])
  assert.deepEqual(s.notes.map(n=>n.midi),[64,64,67])
})

test('MIDI named hand tracks are paired on the original timeline with independent note-offs',async()=>{
  const named=(name,data)=>{
    const label=Buffer.from(name)
    const bytes=[0,255,3,label.length,...label,...data,0,255,47,0]
    return [...Buffer.from('MTrk'),0,0,0,bytes.length,...bytes]
  }
  const bytes=Uint8Array.from([...Buffer.from('MThd'),0,0,0,6,0,1,0,2,0,96,
    ...named('Mano derecha',[0,255,6,4,...Buffer.from('Idea'),0,255,6,3,...Buffer.from('Fm7'),0,144,60,96,0,144,65,96,96,128,65,0,0,144,69,90,96,128,69,0,0,128,60,0]),
    ...named('Mano izquierda',[96,145,42,87,96,129,42,0,96,145,40,87,96,129,40,0])])
  const s=await read(file(bytes,'dos-manos.mid'))
  assert.equal(s.beats,4)
  assert.equal(s.reading,'text')
  assert.deepEqual(s.chords,[{at:0,dur:4,name:'Fm7'}])
  assert.deepEqual(s.written,[
    {at:0,dur:1,midi:65,keys:[60,65],tieKeys:[60]},
    {at:1,dur:1,midi:69,keys:[60,69]}])
  assert.deepEqual(s.lower,[{at:1,dur:1,midi:42},{at:3,dur:1,midi:40}])
  const solo=await read(file(bytes,'dos-manos.mid'),1)
  assert.deepEqual(solo.notes,s.lower)
  assert.equal(solo.lower,undefined)
})

test('Volver a abrir el MIDI y MusicXML de A conserva los ataques por mano, silencios y cifrado',async()=>{
  const reading=require('../studio/harmony-reading.js')
  const {encode}=require('../studio/harmony-midi.js')
  require('../studio/harmony-score.js')
  const notation=globalThis.EizyHarmonyScore
  const hands=reading.assemble([{midi:72,dur:1,keys:[64,72],tieKeys:[64]},{midi:74,keys:[64,74],dur:3}],
    [{name:'Cmaj7',at:0}],'4/4',[{midi:null,dur:1},{midi:55,dur:3,keys:[48,55]}])
  const score={...hands,key:'C',bpm:104,title:'Ejercicio de enlaces',reading:'text'}
  const source={...reading.base(score),source:true}
  const mid=await encode(score,source,{groove:'none'})
  for(const f of [file(mid,'piano.mid'),file(notation.xml(score,source))]){
    const r=await read(f)
    assert.deepEqual(reading.attacks(r.written),reading.attacks(score.written))
    assert.deepEqual(reading.attacks(r.lower),reading.attacks(score.lower))
    assert.deepEqual(r.chords,score.chords)
    assert.equal(r.bpm,104)
  }
})

test('A MusicXML simile borrows rhythm, while a new harmony and written second ending stay in place',async()=>{
  const harmony=step=>'<harmony><root><root-step>'+step+'</root-step></root><kind>major</kind></harmony>'
  const simile=type=>'<attributes><measure-style><measure-repeat type="'+type+'">1</measure-repeat></measure-style></attributes>'
  const music=xml('<measure><barline location="left"><repeat direction="forward"/></barline>'+harmony('C')+
    note('C',2,'<notations><articulations><accent/></articulations></notations>')+note('C',2)+'</measure>'+
    '<measure>'+simile('start')+harmony('F')+'<note><rest measure="yes"/><duration>4</duration></note></measure>'+
    '<measure>'+simile('stop')+'<barline location="left"><ending number="1" type="start"/></barline>'+
    note('D',4)+'<barline location="right"><ending number="1" type="stop"/><repeat direction="backward"/></barline></measure>'+
    '<measure><barline location="left"><ending number="2" type="start"/></barline>'+harmony('C')+note('C',4)+'</measure>')
  const s=await read(file(music))
  assert.deepEqual(s.form.order,[0,1,2,0,1,3])
  assert.deepEqual(s.form.source,[0,0,2,0,0,3])
  assert.deepEqual(s.chords.map(c=>[c.at,c.name]),[[0,'C'],[4,'F'],[12,'C'],[16,'F'],[20,'C']])
  assert.equal(s.written.filter(n=>n.marks?.includes('accent')).length,4)
  assert.equal(s.beats,24)
  const {sanitize}=await import('../web/library.mjs')
  assert.deepEqual(sanitize({score:s}).score.form,s.form)
})

test('Grace notes, an altered chord, simultaneous slurs and a tied attack survive import and playback',async()=>{
  const arc=(type,n)=>'<slur type="'+type+'" number="'+n+'"/>'
  const data=xml('<measure><direction><direction-type><dynamics><p/></dynamics></direction-type></direction>'+
    '<harmony><root><root-step>C</root-step></root><kind>dominant</kind>'+
    '<degree><degree-value>5</degree-value><degree-alter>0</degree-alter><degree-type>subtract</degree-type></degree></harmony>'+
    '<note><grace/><pitch><step>B</step><octave>3</octave></pitch></note>'+
    note('C',1,'<tie type="start"/><notations>'+arc('start',1)+'</notations>')+
    note('C',1,'<tie type="stop"/><notations>'+arc('start',2)+'</notations>')+
    note('D',1,'<notations>'+arc('stop',2)+'<articulations><staccato/></articulations></notations>')+
    note('E',1,'<notations>'+arc('stop',1)+'<ornaments><trill-mark/></ornaments></notations>')+'</measure>')
  const s=await read(file(data))
  assert.equal(s.chords[0].name,'C7no5')
  assert.deepEqual(s.written[0].grace,[59])
  assert.deepEqual(s.written[1].slurStarts,[2])
  assert.deepEqual(s.written[3].slurEnds,[1])
  assert.equal(s.notes.length,3)
  const rows=require('../studio/harmony-audio.js').hands(s,{source:true}).lead
  assert.deepEqual(rows.slice(0,3).map(n=>n.midi),[59,60,62])
  assert.equal(rows[2].gate,.45)
  assert.equal(rows[2].at,2)
  assert.ok(rows[0].velocity<rows[1].velocity&&rows[1].velocity<1)
  assert.equal(rows.length,11)
  assert.equal(rows.at(-1).at+rows.at(-1).dur,4)
  const {sanitize}=await import('../web/library.mjs')
  assert.deepEqual(sanitize({score:s}).score.written,s.written)
})
