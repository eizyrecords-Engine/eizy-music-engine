const test = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { join } = require('node:path')
const { analyze, transcribe, transform } = require('../studio/dsp.js')
const { midi, musicXML, wav, session, openSession } = require('../studio/formats.js')

const rate = 44100
const demo = execFileSync('ffmpeg', ['-v', 'error', '-i', join(__dirname, '../studio/demo.mp3'),
  '-ar', String(rate), '-ac', '1', '-f', 'f32le', '-'], { maxBuffer: 8 * 1024 * 1024 })
const x = new Float32Array(demo.buffer, demo.byteOffset, demo.length / 4)
const audio = { sampleRate: rate, numberOfChannels: 1, length: x.length, getChannelData: () => x }
const params = { speed: 1, source: 440, tuning: 440, semitones: 0 }
const track = { original: audio, name: 'Sesión', pan: -.5, muted: false, solo: true, volume: 1, offset: 3, params }

test('demo tempo, time-ordered chord markers and key estimate', () => {
  const { bpm, chords, key } = analyze([x], rate)
  assert.ok(Math.abs(bpm - 120) <= 1)
  assert.ok(chords.length > 1 && key)
  assert.ok(chords.every((c,i) => !i || c.start > chords[i - 1].start))
})
test('silence offers neither speculative pitches nor false tempo', () => {
  const silence = [new Float32Array(rate * 4)]
  assert.deepEqual(analyze(silence, rate), { bpm: null, key: null, chords: [] })
  assert.deepEqual(transcribe(silence, rate), [])
})
test('anti-phase stereo input still analyzes', () => {
  assert.equal(analyze([x, x.map(v => -v)], rate).bpm, 120)
})
test('normal settings leave every sample unchanged', () => {
  assert.deepEqual(transform([x], rate, 1, 0, 440)[0], x)
})
test('tempo alters duration without channel drift', () => {
  const [l, r] = transform([x, x], rate, 1.25, 0, 440)
  assert.equal(l.length, Math.round(x.length / 1.25))
  assert.deepEqual(l, r)
  assert.ok(Math.abs(analyze([l],rate).bpm - 150) <= 2)
})
test('tuning and transposition keep duration', () => {
  for (const hz of [432, 444]) {
    const y = transform([x], rate, 1, -2, hz)[0]
    assert.equal(y.length, x.length)
    assert.notDeepEqual(y, x)
    assert.ok(y.every(Number.isFinite))
  }
  assert.throws(() => transform([x], rate, 0, 0, 440))
})
test('recording-derived notes produce MIDI and MusicXML', () => {
  const notes = transcribe([x], rate)
  assert.ok(notes.length > 0)
  const smf = Buffer.from(midi(notes, 120))
  assert.equal(smf.toString('ascii',0,4), 'MThd')
  assert.equal(smf.readUInt32BE(18), smf.length - 22)
  assert.deepEqual([...smf.slice(-3)], [255,47,0])
  const xml = musicXML(notes,120)
  assert.match(xml, /<pitch>/)
  assert.match(xml, /<\/score-partwise>$/)
  assert.throws(() => midi([],120))
})
test('MusicXML splits sustained notes at barlines and handles simultaneous events', () => {
  const n = transcribe([x], rate)[0]
  const xml = musicXML([{...n, start: 0, end: 2.5}, {...n, start: 1, end: 1.5}],120)
  assert.match(xml, /<tie type="start"/)
  assert.match(xml, /<tie type="stop"/)
  assert.match(xml, /<backup>/)
  assert.equal((xml.match(/<measure /g) || []).length, 2)
})
test('WAV header matches PCM payload', async () => {
  const bytes = Buffer.from(await wav(audio).arrayBuffer())
  assert.equal(bytes.readUInt32LE(24), rate)
  assert.equal(bytes.readUInt32LE(40), x.length * 2)
  assert.equal(bytes.length, 44 + 2 * x.length)
})
test('session round trip retains PCM and mix parameters', async () => {
  const blob = session('Mi sesión', 164, .8, [track,track])
  const saved = await openSession(blob)
  assert.equal(saved.tracks.length, 2)
  assert.equal(saved.tracks[1].name, track.name)
  assert.equal(saved.tracks[0].pan, -.5)
  assert.equal(saved.bpm, 164)
  assert.deepEqual(await saved.tracks[0].audio.arrayBuffer(), await wav(audio).arrayBuffer())
  await assert.rejects(openSession(blob.slice(0,-1)))
  await assert.rejects(openSession(session('X', 120, 1, [{...track, offset: -1}])))
})
