/* EIZY Harmony: four sample-aligned mono stems. All times in the score are
   quarter notes. Oscillators and drum resonances are synthesized locally. */
;(function (root) {
  'use strict'
  const rate = 44100, tau = Math.PI * 2
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
  const near = x => Math.abs(x - Math.round(x)) < .00001
  const smooth = x => x >= 1 ? 1 : x <= 0 ? 0 : x * x * (3 - 2 * x)

  // Move a shared eighth-note boundary once. Leave a beat with tuplets or
  // finer subdivisions alone, preserve rests, and never swing the piano comp.
  function phrase(score, swing = 50) {
    const notes = score.notes || [], pickup = score.pickup || 0
    const amount = (clamp(Number(swing) || 50, 50, 67) - 50) / 100
    if (!amount || (score.meter && !score.meter.endsWith('/4'))) return notes
    const blocked = new Set()
    for (const n of notes) {
      for (const t of [n.at - pickup, n.at + n.dur - pickup]) {
        if (!near(t * 2)) blocked.add(Math.floor(t))
      }
    }
    function shift(t) {
      const u = t - pickup, beat = Math.floor(u)
      return near(u - .5) && beat + pickup >= 0 && beat + pickup + 1 <= score.beats + 1e-6 &&
        !blocked.has(beat) ? amount : 0
    }
    return notes.map(n => {
      const on = shift(n.at), off = shift(n.at + n.dur)
      return on || off ? { ...n, at: n.at + on, dur: n.dur + off - on } : n
    })
  }

  // One damped resonator. Stopping after eight decay constants saves most
  // of the work on upper harmonics without truncating the fundamental.
  function mode(x, hz, decay, gain, phase = 0) {
    if (hz >= rate * .45) return
    const w = hz * tau / rate, r = Math.exp(-1 / (decay * rate))
    let a = Math.sin(phase - w) * gain / r, b = Math.sin(phase) * gain
    const c = 2 * r * Math.cos(w), k = r * r
    const end = Math.min(x.length, Math.ceil(8 * decay * rate))
    for (let i = 0; i < end; i++) {
      x[i] += b
      const next = c * b - k * a
      a = b
      b = next
    }
  }

  function unitPeak(x) {
    let peak = 1e-9
    for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]))
    for (let i = 0; i < x.length; i++) x[i] /= peak
    return x
  }

  // A warm piano with a brief hammer transient, slightly stretched partials
  // and sympathetic unison strings. Bass uses a plucked, single-string model.
  function strings(f, bass, length) {
    const x = new Float32Array(length)
    const weights = bass ? [1, .61, .28, .10, .085, .04, .015] :
      [.96, .54, .29, .18, .11, .07, .038, .012, .018, .022, .016, .009]
    const sustain = clamp((261 / f) ** .37, .38, 1.55)
    const stretch = bass ? .000008 : .000043 + .000018 * (Math.min(4, f / 440)) ** 2
    weights.forEach((amp, j) => {
      const h = j + 1, hz = f * h * Math.sqrt(1 + stretch * (h * h - 1))
      const t = sustain * (bass ? .73 : 1.12) / (1 + .19 * j + .051 * j * j)
      const phase = h * (bass ? .64 : 1.36) + j * j * .17
      mode(x, hz, t, amp, phase)
      if (!bass && j < 4) {
        mode(x, hz * 1.00094, t * 1.22, .35 * amp, phase + .64)
        mode(x, hz * .99937, t * .87, .25 * amp, phase - .47)
      }
      mode(x, hz, .026 + .036 / h, .43 * Math.sqrt(amp), phase - .51)
    })
    // Band-limited early reflections from the soundboard.
    let body = 0
    for (let i = 0; i < x.length; i++) {
      body += .39 * ((i < 491 ? 0 : x[i - 491]) - body)
      x[i] = (x[i] + .112 * body - (i < 809 ? 0 : .056 * x[i - 809])) *
        smooth(i / (rate * (bass ? .005 : .0026)))
    }
    return unitPeak(x)
  }

  // A reed has both even and odd harmonics. The formants stay fixed as the
  // player changes notes. A second, softer spectrum colors each attack.
  const tableSize = 2048
  function reed(f, bright) {
    const x = new Float32Array(tableSize + 1)
    for (let h = 1; h <= 24 && (h === 1 || h * f < 11000); h++) {
      const hz = f * h
      const band = (center, width) => Math.exp(-(((hz - center) / width) ** 2))
      const level = (1 + 1.35 * band(620, 290) + 1.12 * band(1230, 360) +
        1.48 * band(2380, 790)) * Math.exp(-hz / (bright ? 4900 : 2300)) / h ** (bright ? .69 : 1.03)
      for (let i = 0; i < tableSize; i++) {
        x[i] += level * Math.sin(tau * h * i / tableSize + .42 * h * h)
      }
    }
    x[tableSize] = x[0]
    return unitPeak(x)
  }

  async function playReed(out, at, count, f, level, [dark, light], pause) {
    let pos = 0
    const attack = Math.min(count * .22, .035 * rate)
    const release = Math.min(count * .31, .06 * rate)
    for (let n = 0; n < count; n += 64) {
      if (n && n % 65536 === 0) await pause()
      const t = n / rate
      const vibrato = Math.sin(tau * 5.1 * t + .27 * Math.sin(tau * .73 * t)) * smooth((t - .14) / .29)
      const step = f * tableSize / rate * (1 + .0051 * vibrato - .012 * Math.exp(-t / .019))
      const brightness = .27 + .59 * Math.exp(-t / .21) + .062 * vibrato
      for (let i = n; i < Math.min(n + 64, count); i++) {
        const k = Math.floor(pos), u = pos - k
        const a = dark[k] + u * (dark[k + 1] - dark[k])
        const b = light[k] + u * (light[k + 1] - light[k])
        const env = smooth(i / attack) * smooth((count - i - 1) / release)
        out[at + i] += level * env * (a + brightness * (b - a))
        pos += step
        if (pos >= tableSize) pos -= tableSize
      }
    }
  }

  // Resonant drum bodies and filtered, deterministic stick/wire sounds.
  // Each line gives [duration, noise decay, ...[frequency, decay, strength]].
  const kit = {
    kick:  [.42, .007, [96, .046, .28]],
    rim:   [.14, .007, [555, .023, .88], [1190, .014, .48], [1795, .033, .42]],
    snare: [.3, .061, [190, .051, .57], [318, .07, .34], [558, .029, .22]],
    ride:  [.94, .143, [871, .126, .27], [2013, .171, .19], [3421, .147, .15], [4474, .098, .13], [6269, .24, .11]],
    hat:   [.14, .023, [4322, .028, .2], [6625, .019, .17], [8437, .034, .12]],
    shake: [.12, .033],
    scrape: [.29, .156],
    clave: [.17, .004, [1355, .026, 1], [2791, .014, .52], [4188, .021, .18]],
    shell: [.14, .012, [765, .021, .31], [1320, .027, .71], [2481, .026, .76], [3967, .009, .33]],
    edge:  [.10, .011, [944, .015, .43], [1471, .018, .82], [2778, .014, .67], [3294, .01, .21]],
    lowBell: [.33, .009, [511, .04, .64], [764, .071, 1], [1431, .031, .27], [2744, .03, .15]],
    bell:  [.24, .006, [829, .05, .8], [1210, .054, .9], [2488, .038, .26], [3540, .016, .11]],
    low:   [.38, .009, [147, .086, 1], [243, .072, .41], [371, .036, .31]],
    open:  [.33, .011, [202, .075, 1], [315, .046, .54], [461, .052, .23], [767, .011, .17]],
    slap:  [.13, .016, [306, .022, .61], [628, .019, .53], [1103, .025, .32]],
    mute:  [.089, .009, [249, .014, .61], [418, .012, .51], [903, .009, .32]]
  }
  const sounds = new Map()
  function drum(name) {
    if (sounds.has(name)) return sounds.get(name)
    const [duration, decay, ...modes] = kit[name]
    const x = new Float32Array(Math.round(duration * rate))
    for (const params of modes) mode(x, ...params)
    const strike = { kick: .11, ride: 1.07, snare: 1.12, hat: 1.8, shake: 1, slap: .92 }[name] || .32
    const rise = rate * (name === 'shake' ? .012 : name === 'kick' ? .002 : .00082)
    let low = 0, band = 0, seed = 1741 + x.length
    for (let i = 0; i < x.length; i++) {
      const t = i / rate
      if (name === 'kick') x[i] += Math.sin(tau * (54 * t + 1.62 * (1 - Math.exp(-t / .017)))) * Math.exp(-t / .092)
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const white = seed * (2 / 4294967296) - 1
      low += .39 * (white - low)
      band += .68 * (white - low - band)
      if (name === 'scrape') {
        // Changing speed over the ridges of a güiro.
        const tooth = .5 + .5 * Math.sin(tau * (97 * t - 101 * t * t))
        band *= (.24 + tooth ** 3) * smooth(t / .023) * smooth((duration - t) / .09)
      }
      x[i] += strike * band * Math.exp(-t / decay)
      x[i] *= smooth(i / rise) * smooth((x.length - 1 - i) / 317)
    }
    sounds.set(name, unitPeak(x))
    return x
  }

  const claves = {
    son32: [0, 1.5, 3, 5, 6], son23: [1, 2, 4, 5.5, 7],
    rumba32: [0, 1.5, 3.5, 5, 6], rumba23: [1, 2, 4, 5.5, 7.5]
  }
  async function percussion(out, score, beat, groove, clave, pause) {
    if (groove === 'none') return
    const bar = score.barBeats || 4, pickup = score.pickup || 0
    const latin = groove === 'salsa' || groove === 'timba'
    const code = clave ?? (groove === 'timba' ? 'rumba23' : latin ? 'son23' : '')
    const strokes = claves[groove === 'clave' && !code ? 'son23' : code] || []
    // Anchor the cycle at the first complete bar. Keep clave and cáscara
    // on the same side even when the first measure is a pickup.
    for (let b = 0; pickup + bar * b < score.beats; b++) {
      const start = pickup + bar * b
      const hit = (name, pos, gain, lag = 0) => {
        const at = Math.round((start + pos) * beat + lag * rate)
        if (at >= out.length || pos >= bar) return
        const x = drum(name), count = Math.min(x.length, out.length - at)
        for (let i = 0; i < count; i++) out[at + i] += x[i] * gain
      }
      const odd = b % 2, onThree = (code.endsWith('32') ? 0 : 1) === odd
      for (const stroke of strokes) {
        if (Math.floor(stroke / 4) === odd) hit('clave', (stroke % 4) * bar / 4, groove === 'clave' ? .255 : .10)
      }
      if (groove === 'jazz') {
        const pulse = /^(6|9|12)\/8$/.test(score.meter) ? 1.5 : 1
        for (let j = 0; j * pulse < bar; j++) {
          hit('ride', pulse * j, j % 2 ? .142 : .112)
          hit('kick', pulse * j, j % 2 ? .046 : .082)
          if (j % 2) {
            hit('hat', pulse * j, .116)
            hit('ride', pulse * (j + 2 / 3), .087)
          }
        }
        hit('snare', pulse * (odd ? 2 + 2 / 3 : 1 + 2 / 3), .082)
      } else if (groove === 'bossa') {
        for (let j = 0; j < bar; j += 2) {
          hit('kick', j, .134)
          hit('kick', j + 1.5, .083)
          hit('hat', j + 1, .08)
        }
        for (let j = 0; j / 2 < bar; j++) hit('shake', j / 2, j % 2 ? .036 : .061)
        for (const pos of odd ? [1, 2.5] : [0, 1.5, 3]) hit('rim', pos, .131)
      } else if (latin) {
        const play = (name, t, v, lag = .004) => hit(name, t * bar / 4, v, lag)
        const cut = groove === 'timba' && b % 8 === 7
        if (groove === 'salsa') {
          // Two stick articulations on the rim of the paila.
          for (const [i, t] of (onThree ? [0, 1, 1.5, 2.5, 3.5] : [0, 1, 2, 2.5, 3.5]).entries()) {
            const accent = onThree ? i % 2 === 0 : i === 1 || i === 2
            play(accent ? 'shell' : 'edge', t, accent ? .185 : .107, accent ? .001 : .002)
          }
          for (const t of [0, 2]) {
            play('scrape', t, .084, .001)
            play('shake', t + 1, .082)
            play('shake', t + 1.5, .061)
          }
        } else {
          // Campanas answer each other over a changing kick and snare.
          const pressure = b % 8 >= 4
          for (const t of onThree ? [0, 1.5, 2.5, 3.5] : [0, 1, 2.5, 3]) {
            if (!cut || t < 2) play('lowBell', t, .126)
          }
          for (const t of onThree ? [.5, 1, 2, 3] : [.5, 1.5, 2, 3.5]) {
            if (!cut || t < 2) play('bell', t, pressure ? .117 : .089)
          }
          for (const t of odd ? [0, 1.75, 2.5, 3.75] : [0, .75, 1.5, 3.25]) {
            if (!cut || t < 2) play('kick', t, t === 0 ? .176 : .129, 0)
          }
          play('snare', pressure ? 1.25 : 1, .133)
          if (!cut) play('snare', odd ? 3 : 2.75, .11)
          if (pressure && !cut) {
            play('rim', 2.25, .084)
            play('snare', 3.5, .082)
          }
        }
        play('mute', 0, .075)
        play('mute', .5, .036)
        play('slap', 1, .139)
        play(onThree ? 'low' : 'mute', 1.5, .103)
        if (!cut) {
          play(onThree ? 'low' : 'mute', 2, onThree ? .112 : .06)
          play('mute', 2.5, .037)
          play('open', 3, .153)
          play('open', 3.5, .123, .006)
        } else play('low', 2, .163)
      }
      if (b % 16 === 15) await pause()
    }
  }

  async function render(score, arrangement, options = {}) {
    const bpm = Number(options.bpm ?? score.bpm ?? 100), seconds = score.beats * 60 / bpm
    const tuning = Number(options.tuning ?? 432), up = Number(options.octave ?? 0)
    const { instrument = 'piano', groove = 'none', clave, signal } = options
    const bar = score.barBeats ?? 4, pickup = score.pickup ?? 0
    if (![bar, pickup, score.beats].every(Number.isFinite) ||
        !(bpm >= 24 && bpm <= 400) || !(seconds * rate >= 2 && seconds <= 300) ||
        !(bar >= .125 && bar <= 128) || !(pickup >= 0 && pickup <= score.beats)) {
      throw Error('Selecciona un fragmento de hasta cinco minutos y revisa el tempo y el compás.')
    }
    if (![432, 440, 444].includes(tuning) || ![0, 1].includes(up) ||
        !['piano', 'sax'].includes(instrument) || !['none', 'jazz', 'bossa', 'timba', 'salsa', 'clave'].includes(groove) ||
        (clave != null && clave !== '' && (typeof clave !== 'string' || !Object.hasOwn(claves, clave)))) {
      throw Error('Revisa los ajustes de sonido de Harmony.')
    }
    const check = () => {
      if (signal?.aborted) throw new DOMException('Render cancelado', 'AbortError')
    }
    check()
    const beat = rate * 60 / bpm, length = Math.round(seconds * rate)
    const stem = () => new Float32Array(length)
    const lead = stem(), piano = stem(), bass = stem(), drums = stem()
    const cache = new Map(), reeds = new Map(), notes = phrase(score, options.swing)
    const chords = arrangement.chords || []
    const toSample = t => Math.round(clamp(t, 0, score.beats) * beat)
    function note(out, midi, at, dur, volume) {
      if (!Number.isFinite(midi) || !Number.isFinite(at) || !Number.isFinite(dur) || !(dur > 0)) return
      const start = toSample(at), count = toSample(at + dur) - start
      if (count < 2) return
      const f = tuning * 2 ** ((midi - 69) / 12 + up)
      if (f < 8 || f >= rate * .45) return
      if (out === lead && instrument === 'sax') {
        if (!reeds.has(f)) reeds.set(f, [reed(f, false), reed(f, true)])
        return playReed(out, start, count, f, volume, reeds.get(f), pause)
      }
      const key = (out === bass ? 'b' : 'p') + midi
      // The key damper shortens a note, but doesn't hard-cut the vibration.
      const release = Math.round(rate * (out === bass ? .057 : .093))
      const samples = Math.min(count + release, rate * 5, length - start)
      let x = cache.get(key)
      if (!x || x.length < samples) {
        x = strings(f, out === bass, Math.ceil(samples / 8192) * 8192)
        if (cache.size >= 24) cache.delete(cache.keys().next().value)
        cache.set(key, x)
      }
      const fade = Math.max(1, Math.min(release, samples - 1, Math.max(samples - count, rate * .009)))
      for (let i = 0; i < samples; i++) {
        out[start + i] += x[i] * volume * smooth((samples - 1 - i) / fade)
      }
    }
    // Yield between batches on the main thread and respect changes of take.
    let next = Date.now() + 16
    async function pause() {
      check()
      if (Date.now() < next) return
      await new Promise(resolve => setTimeout(resolve, 0))
      check()
      next = Date.now() + 16
    }
    for (const n of notes) {
      await note(lead, n.midi, n.at, n.dur, instrument === 'sax' ? .128 : .28)
      await pause()
    }
    for (const c of chords) {
      note(bass, c.bass, c.at, c.dur, .228)
      const hand = c.voicing || []
      const level = .212 / Math.sqrt(Math.max(1, hand.length))
      for (const pitch of hand) note(piano, pitch, c.at, c.dur, level)
      await pause()
    }
    check()
    await percussion(drums, score, beat, groove, clave, pause)
    // One gain per stem keeps the level stable between rests and guarantees
    // headroom even with all four faders at unity and centered.
    const block = 262144
    for (const [x, ceiling] of [[lead, .248], [piano, .217], [bass, .195], [drums, .285]]) {
      check()
      let peak = 0
      for (let start = 0; start < x.length; start += block) {
        const end = Math.min(start + block, x.length)
        for (let i = start; i < end; i++) peak = Math.max(peak, Math.abs(x[i]))
        await pause()
      }
      if (peak > ceiling) {
        const gain = ceiling / peak
        for (let start = 0; start < x.length; start += block) {
          const end = Math.min(start + block, x.length)
          for (let i = start; i < end; i++) x[i] *= gain
          await pause()
        }
      }
      const fade = Math.min(x.length, Math.round(rate * .009))
      for (let i = 0; i < fade; i++) x[x.length - 1 - i] *= smooth(i / fade)
      await pause()
    }
    return { lead, piano, bass, drums }
  }

  root.EizyHarmonyAudio = { render, phrase }
  if (typeof module !== 'undefined') module.exports = root.EizyHarmonyAudio
})(globalThis)
