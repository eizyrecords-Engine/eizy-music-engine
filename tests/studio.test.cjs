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

test('PCM16 round trip preserves every signed sample and clamps both extremes', async () => {
  // A decoder maps signed PCM16 integers into [-1, 1) by dividing by 32768.
  const samples = Float32Array.from({ length: 65536 }, (_, i) => (i - 32768) / 32768)
  const original = { ...audio, length: samples.length, getChannelData: () => samples }
  const saved = await openSession(session('PCM', 82.5, 1, [{ ...track, original }]))
  const data = Buffer.from(await saved.tracks[0].audio.arrayBuffer())
  for (let i = 0; i < samples.length; i++) assert.equal(data.readInt16LE(44 + i * 2), i - 32768)

  const extremes = { ...audio, length: 4, getChannelData: () => [-2, -1, 1, 2] }
  const bytes = Buffer.from(await wav(extremes).arrayBuffer())
  assert.deepEqual([44, 46, 48, 50].map(i => bytes.readInt16LE(i)), [-32768, -32768, 32767, 32767])
})

test('a damaged second PCM track is rejected before the session is restored', async () => {
  const original = { ...audio, numberOfChannels: 2, length: 2, getChannelData: () => [0, 0] }
  const pair = [{ ...track, original }, { ...track, original }]
  const blob = session('Estéreo', 82.5, 1, pair)
  const saved = await openSession(blob)
  assert.equal(saved.bpm, 82.5)
  assert.equal(saved.tracks.length, 2)
  const offset = blob.size - saved.tracks[1].size
  for (const field of [0, 4, 8, 12, 16, 20, 22, 24, 28, 32, 34, 36, 40]) {
    const bytes = Buffer.from(await blob.arrayBuffer())
    bytes[offset + field] ^= 0xff
    await assert.rejects(openSession(new Blob([bytes])), /Sesión EIZY/, 'WAV byte ' + field)
  }
})

test('invalid JSON and missing metadata yield the session error', async () => {
  for (const json of ['{', 'null', '{"title":"x","bpm":120,"master":1,"tracks":[null]}']) {
    const size = Buffer.alloc(4)
    size.writeUInt32BE(Buffer.byteLength(json))
    await assert.rejects(openSession(new Blob(['EIZY01', size, json, 'x'])), /Sesión EIZY/)
  }
})
