const test = require('node:test')
const assert = require('node:assert/strict')
const { render, phrase } = require('../studio/harmony-audio.js')
const rate = 44100

const note = (at, dur, midi = 69) => ({ at, dur, midi })
const eighths = { beats: 2, meter: '4/4', bpm: 120, notes: [note(0, .5), note(.5, .5), note(1, 1)] }
const chord = { chords: [{ at: 0, dur: 2, bass: 38, voicing: [53, 60, 64, 69] }] }
const silent = x => x.every(s => s === 0)
const rms = x => Math.sqrt(x.reduce((sum, s) => sum + s * s, 0) / x.length)

test('El swing desplaza juntos el ataque y el cierre. Respeta anacrusas, tresillos y compás compuesto', () => {
  const notes = [note(0, .5), note(.5, .5), note(1, .5), note(1.5, 1/3),
    note(1.5 + 1/3, 1/3), note(1.5 + 2/3, 1/3), note(2.5, .5), note(3, .25), note(3.25, .25)]
  const score = { pickup: .5, meter: '4/4', beats: 3.5, notes }
  const before = JSON.stringify(score)
  const swung = phrase(score, 67)
  assert.ok(Math.abs(swung[1].dur - .67) < 1e-9)
  assert.ok(Math.abs(swung[2].at - 1.17) < 1e-9)
  assert.equal(swung[1].at + swung[1].dur, swung[2].at)
  assert.equal(swung[2].at + swung[2].dur, 1.5)
  assert.deepEqual(swung[0], notes[0])
  assert.deepEqual(swung.slice(3), notes.slice(3))
  assert.deepEqual(phrase(score, 50), notes)
  assert.deepEqual(phrase({ ...score, meter: '6/8' }, 67), notes)
  assert.equal(JSON.stringify(score), before)
})

test('Cuatro pistas mono de 44,1 kHz, alineadas y con margen en la suma a 200 BPM', async () => {
  const mix = await render(eighths, chord, { bpm: 200, groove: 'timba', clave: 'rumba32' })
  assert.deepEqual(Object.keys(mix), ['lead', 'piano', 'bass', 'drums'])
  const length = Math.round(rate * 2 * 60 / 200)
  for (const x of Object.values(mix)) {
    assert.ok(x instanceof Float32Array)
    assert.equal(x.length, length)
    assert.ok(rms(x) > .01)
    assert.ok(x[0] === 0 && x.at(-1) === 0)
  }
  for (let i = 0; i < length; i++) {
    const bound = Math.abs(mix.lead[i]) + Math.abs(mix.piano[i]) + Math.abs(mix.bass[i]) + Math.abs(mix.drums[i])
    assert.ok(bound < .95)
  }
})

// Measure the energy at the expected fundamental and at neighboring frequencies.
function amplitude(x, hz) {
  let re = 0, im = 0
  for (let i = 0; i < x.length; i++) {
    const angle = 2 * Math.PI * i * hz / rate
    re += x[i] * Math.cos(angle)
    im += x[i] * Math.sin(angle)
  }
  return 2 * Math.hypot(re, im) / x.length
}
test('La afinación y la octava se aplican a las tres pistas tonales, sin alterar la percusión', async () => {
  const score = { beats: 1, bpm: 60, notes: [note(0, 1)] }
  const arr = { chords: [{ at: 0, dur: 1, bass: 45, voicing: [57] }] }
  let drum
  for (const [tuning, octave] of [[432, 0], [440, 1], [444, 0]]) {
    const tracks = await render(score, arr, { groove: 'jazz', octave, tuning })
    const a = tuning * 2 ** octave
    for (const [x, hz] of [[tracks.lead, a], [tracks.piano, a/2], [tracks.bass, a/4]]) {
      const level = amplitude(x, hz)
      assert.ok(level > .014)
      assert.ok(level > 2.5 * Math.max(amplitude(x, hz + 2), amplitude(x, hz - 2)))
    }
    if (drum) assert.deepEqual(tracks.drums, drum)
    drum = tracks.drums
  }
})

test('El saxo y el swing modifican solo la melodía y coinciden con el cursor', async () => {
  const settings = { groove: 'bossa' }
  const base = await render(eighths, chord, settings)
  const sax = await render(eighths, chord, { ...settings, instrument: 'sax' })
  const swung = await render(eighths, chord, { ...settings, instrument: 'sax', swing: 67 })
  const cursor = phrase(eighths, 67)
  const attack = Math.round(cursor[1].at * rate * 60 / eighths.bpm)
  assert.ok(!base.lead.every((n, i) => n === sax.lead[i]))
  assert.ok(!sax.lead.every((n, i) => n === swung.lead[i]))
  assert.ok(swung.lead[attack] === 0 && swung.lead[attack - 1] === 0)
  assert.ok(rms(swung.lead.subarray(attack + 300, attack + 1500)) > .015)
  for (const key of ['piano', 'bass', 'drums']) {
    assert.deepEqual(base[key], sax[key])
    assert.deepEqual(base[key], swung[key])
  }
})

test('Cuatro claves de cinco golpes desde el primer compás completo', async () => {
  const patterns = {
    son23: [1, 2, 4, 5.5, 7], son32: [0, 1.5, 3, 5, 6],
    rumba23: [1, 2, 4, 5.5, 7.5], rumba32: [0, 1.5, 3.5, 5, 6]
  }
  for (const [clave, positions] of Object.entries(patterns)) {
    const score = { beats: 8.5, barBeats: 4, pickup: .5, bpm: 120 }
    const { drums } = await render(score, {}, { groove: 'clave', clave })
    const found = []
    for (let i = 0; i < 17; i++) {
      const cell = drums.subarray(i * rate/4, (i + 1) * rate/4)
      if (!silent(cell)) found.push(i/2 - .5)
    }
    assert.deepEqual(found, positions)
  }
})

test('Las bases tienen patrones distintos. La timba cambia de intensidad y hace un corte', async () => {
  const score = { beats: 32, barBeats: 4, bpm: 120 }
  const patterns = new Set()
  for (const groove of ['jazz', 'bossa', 'salsa', 'timba']) {
    const { drums } = await render(score, {}, { groove, clave: '' })
    assert.ok(rms(drums) > .016)
    const barLevel = at => rms(drums.subarray(at * rate/2, (at + 4) * rate/2))
    if (groove === 'timba') {
      assert.ok(barLevel(4) > barLevel(28))
      assert.ok(barLevel(0) < barLevel(16))
      assert.ok(silent(drums.subarray(31 * rate/2)))
    }
    patterns.add(Array.from({ length: 16 }, (_, i) => {
      const x = drums.subarray(i * rate/4, (i + 1) * rate/4)
      return Math.round(1000 * rms(x))
    }).join(','))
  }
  assert.equal(patterns.size, 4)
})

test('Los silencios y los compases sin acorde no producen señal residual', async () => {
  const score = { beats: 2, bpm: 120, notes: [note(.5, .5)] }
  const mix = await render(score, { chords: [{ at: 0, dur: 2, name: 'N.C.', bass: null, voicing: [] }] })
  assert.ok(silent(mix.drums) && silent(mix.bass) && silent(mix.piano))
  assert.ok(silent(mix.lead.subarray(0, rate/4)))
  assert.ok(silent(mix.lead.subarray(rate * .625)))
  assert.ok(!silent(mix.lead))
})

test('Los ajustes inválidos y las tomas canceladas se descartan', async () => {
  const controller = new AbortController()
  const options = { signal: controller.signal }
  const inProgress = render(eighths, chord, options)
  controller.abort()
  await assert.rejects(inProgress, { name: 'AbortError' })
  await assert.rejects(render(eighths, chord, options), { name: 'AbortError' })
  await assert.rejects(render({ beats: 301, bpm: 60 }, {}), /cinco minutos/)
  await assert.rejects(render(eighths, chord, { bpm: 0 }), /tempo/)
  await assert.rejects(render(eighths, chord, { clave: 'invalida' }), /ajustes/)
})
