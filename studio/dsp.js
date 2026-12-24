/* EIZY Studio. Pure offline DSP. The same functions run in a worker and in Node. */
(function (root) {
  'use strict'
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
  const names = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']
  const pitchName = midi => names[midi % 12] + (Math.floor(midi / 12) - 1)
  const hzMidi = (freq, a) => 69 + 12 * Math.log2(freq / a)

  // Low-pass before decimation. Use the stronger channel if a stereo sum cancels.
  function mono(channels, rate) {
    const step = Math.max(1, Math.round(rate / 11025))
    const x = new Float32Array(Math.floor(channels[0].length / step))
    const [l, r = l] = channels
    let energy = 0, left = 0
    for (let i = 0; i < l.length; i += 23) {
      energy += (l[i] + r[i]) ** 2
      left += l[i] ** 2
    }
    const right = energy < left * 0.04 ? l : r
    for (let i = 0; i < x.length; i++) {
      let s = 0
      for (let j = i * step, end = j + step; j < end; j++) s += l[j] + right[j]
      x[i] = s / (2 * step)
    }
    return { x, rate: rate / step }
  }

  // In-place radix-2 FFT. Tables are reused by all frames of a given size.
  function spectrum(n) {
    const real = new Float64Array(n), imag = new Float64Array(n)
    const bit = new Uint32Array(n), cos = new Float64Array(n), sin = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      bit[i] = (bit[i >> 1] >> 1) | ((i & 1) * (n >> 1))
      cos[i] = Math.cos(2 * Math.PI * i / n)
      sin[i] = -Math.sin(2 * Math.PI * i / n)
    }
    return (x, start, length = n) => {
      imag.fill(0)
      for (let i = 0; i < n; i++) {
        real[bit[i]] = i < length ? (x[start + i] || 0) * (0.5 - 0.5 * cos[Math.floor(i * n / length)]) : 0
      }
      for (let w = 2; w <= n; w *= 2) {
        for (let base = 0; base < n; base += w) {
          for (let a = base, k = 0; a < base + w / 2; a++, k += n / w) {
            const b = a + w / 2
            const re = real[b] * cos[k] - imag[b] * sin[k]
            const im = real[b] * sin[k] + imag[b] * cos[k]
            real[b] = real[a] - re
            imag[b] = imag[a] - im
            real[a] += re
            imag[a] += im
          }
        }
      }
      for (let i = 0; i < n / 2; i++) real[i] = Math.sqrt(real[i] ** 2 + imag[i] ** 2)
      return real
    }
  }

  function tempo(x, rate) {
    if (x.length < 3 * rate) return null
    const hop = Math.round(rate / 200), flux = []
    const previous = new Float32Array(128), fft = spectrum(256)
    for (let i = 0; i + 256 <= x.length; i += hop) {
      const mag = fft(x, i)
      let value = 0
      for (let k = 1; k < 128; k++) {
        const v = Math.log1p(mag[k] * 4)
        value += Math.max(0, v - previous[k])
        previous[k] = v
      }
      flux.push(value)
    }
    const onsets = flux.map((v, i) => {
      let sum = 0
      for (let j = -12; j <= 12; j++) sum += flux[i + j] || 0
      return Math.max(0, v - sum / 25 * 1.2)
    })
    const norm = onsets.reduce((s, v) => s + v * v, 0)
    if (norm < 1e-6) return null
    const corr = lag => {
      let sum = 0
      for (let i = lag; i < onsets.length; i++) sum += onsets[i] * onsets[i - lag]
      return sum / norm
    }
    const frequency = 60 * rate / hop
    let best = 0, bpm = null
    for (let lag = Math.ceil(frequency / 205); lag <= frequency / 55; lag++) {
      const middle = corr(lag), before = corr(lag - 1), after = corr(lag + 1)
      if (middle < before || middle < after || middle < 0.08) continue
      const refined = lag + 0.5 * (before - after) / (before + after - 2 * middle || 1)
      const score = (middle + 0.4 * corr(Math.round(2 * refined)) + 0.2 * corr(Math.round(3 * refined)))
        * Math.exp(-0.45 * Math.log2(frequency / refined / 115) ** 2)
      if (score > best) { best = score; bpm = Math.round(frequency / refined) }
    }
    return best > 0.115 ? bpm : null
  }

  const profiles = [
    [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
    [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]
  ]
  function classify(chroma, key) {
    const total = chroma.reduce((s, n) => s + n, 0)
    if (total < 1e-5 || Math.max(...chroma) > total * 0.85) return null
    let best = key ? 0.32 : 0.54, label = null
    for (let root = 0; root < 12; root++) {
      for (let m = 0; m < 2; m++) {
        const values = chroma.map((_, k) => chroma[(root + k) % 12])
        let score
        if (key) {
          const mean = profiles[m].reduce((s, n) => s + n, 0) / 12
          let dot = 0, a = 0, b = 0
          for (let k = 0; k < 12; k++) {
            const v = values[k] - total / 12, w = profiles[m][k] - mean
            dot += v * w; a += v * v; b += w * w
          }
          score = dot / (Math.sqrt(a * b) || 1)
        } else {
          const triad = [values[0], values[m ? 3 : 4], values[7]]
          if (Math.min(...triad) < 0.048 * total) continue
          score = (triad[0] + triad[1] + triad[2]) / total
        }
        if (score > best) {
          best = score
          label = names[root] + (key ? (m ? ' menor' : ' mayor') : (m ? 'm' : ''))
        }
      }
    }
    return label
  }

  function analyze(channels, sampleRate, a = 440) {
    const { x, rate } = mono(channels, sampleRate)
    const bpm = tempo(x.subarray(0, Math.round(rate * 90)), rate)
    const n = 4096, fft = spectrum(n), global = Array(12).fill(0), chords = []
    const block = Math.round(rate * 120 / (bpm || 120))
    for (let start = 0; start < x.length; start += block) {
      const chroma = Array(12).fill(0)
      for (let pos = start; pos < Math.min(start + block, x.length); pos += 1024) {
        const mag = fft(x, pos, 3072)
        let peak = 0
        for (let k = 1; k < n / 2; k++) peak = Math.max(peak, mag[k])
        if (peak < 0.05) continue
        for (let k = Math.ceil(53 * n / rate); k < Math.min(n / 2 - 1, 1250 * n / rate); k++) {
          const l = mag[k - 1], c = mag[k], r = mag[k + 1]
          if (c < peak * 0.11 || c <= l || c <= r) continue
          const freq = (k + 0.5 * (l - r) / (l + r - 2 * c)) * rate / n
          const pitch = hzMidi(freq, a), note = Math.round(pitch)
          const value = Math.sqrt(c) * (1 - Math.abs(note - pitch))
          chroma[note % 12] += value
          global[note % 12] += value
        }
      }
      const label = classify(chroma, false) || '—'
      if (chords.at(-1)?.label !== label) chords.push({ start: start / rate, label })
    }
    return { bpm, key: classify(global, true), chords: chords.some(c => c.label !== '—') ? chords : [] }
  }

  // Normalized autocorrelation with an early-peak rule for monophonic takes.
  function transcribe(channels, sampleRate, a = 440) {
    const { x, rate } = mono(channels, sampleRate)
    const hop = Math.round(rate * 0.02), width = Math.round(rate * 0.042)
    const hi = Math.ceil(rate / 58), lo = Math.floor(rate / 1300)
    const corr = new Float32Array(hi + 2), frames = []
    for (let pos = 0; pos + width + hi + 1 < x.length; pos += hop) {
      let energy = 0
      for (let i = pos; i < pos + width; i += 2) energy += x[i] ** 2
      let midi = null
      if (energy > width * 0.000003) {
        let max = 0
        for (let d = lo - 1; d <= hi + 1; d++) {
          let dot = 0, other = 0
          for (let i = pos; i < pos + width; i += 2) {
            dot += x[i] * x[i + d]; other += x[i + d] ** 2
          }
          corr[d] = 2 * dot / (energy + other)
          if (d >= lo && d <= hi) max = Math.max(max, corr[d])
        }
        for (let d = lo; d <= hi; d++) {
          const l = corr[d - 1], c = corr[d], r = corr[d + 1]
          if (c < Math.max(0.72, max * 0.93) || l >= c || r >= c) continue
          const period = d + 0.5 * (l - r) / (l + r - 2 * c)
          midi = Math.round(hzMidi(rate / period, a))
          break
        }
      }
      frames.push({ midi, velocity: clamp(Math.round(250 * Math.sqrt(energy * 2 / width)), 20, 120) })
    }
    const notes = []
    for (let i = 0; i < frames.length;) {
      const { midi, velocity } = frames[i]
      let j = i + 1
      while (j < frames.length && frames[j].midi === midi) j++
      if (midi !== null && j - i >= 4) {
        notes.push({ midi, velocity, start: i * hop / rate, end: j * hop / rate })
      }
      i = j
    }
    return notes
  }

  // WSOLA chooses one shared offset for both channels. Anchor every grain
  // to absolute source time to avoid accumulation of local alignment errors.
  function transform(channels, rate, speed, semitones, tuning, source = 440) {
    if (![speed, semitones, tuning, source].every(Number.isFinite) ||
        speed < 0.5 || speed > 2 || Math.abs(semitones) > 12 ||
        ![432, 440, 444].includes(tuning) || ![432, 440, 444].includes(source)) {
      throw new RangeError('Parámetros de audio fuera de rango.')
    }
    const pitch = 2 ** (semitones / 12) * tuning / source
    const size = Math.round(channels[0].length / speed)
    const output = channels.map(() => new Float32Array(size))
    const half = Math.round(rate * 0.023), search = Math.round(rate * 0.011)
    const weights = Float32Array.from({ length: half }, (_, i) => (1 - Math.cos(Math.PI * i / half)) / 2)
    const interpolate = (x, p) => {
      const i = Math.floor(p), k = p - i
      return (x[i] || 0) * (1 - k) + (x[i + 1] || 0) * k
    }
    for (let dest = 0; dest < size; dest += half) {
      const target = dest * speed
      let start = target
      if (dest && Math.abs(speed - pitch) > 1e-8) {
        const score = pos => {
          let dot = 0, norm = 1e-8
          for (let i = 0; i < half && dest + i < size; i += 10) {
            const old = output[0][dest + i], next = channels[0][Math.round(pos + i * pitch)] || 0
            dot += old * next; norm += old * old + next * next
          }
          return 2 * dot / norm - 0.06 * Math.abs(target - pos) / search
        }
        let best = -Infinity
        for (let p = Math.max(0, target - search); p <= target + search; p += 8) {
          const s = score(p)
          if (s > best) { best = s; start = p }
        }
        const coarse = start
        for (let p = Math.max(0, coarse - 7); p <= coarse + 7; p++) {
          const s = score(p)
          if (s > best) { best = s; start = p }
        }
      }
      for (let ch = 0; ch < channels.length; ch++) {
        const y = output[ch], x = channels[ch]
        for (let i = 0; i < 2 * half && dest + i < size; i++) {
          const w = dest && i < half ? weights[i] : 1
          y[dest + i] = (1 - w) * y[dest + i] + w * interpolate(x, start + i * pitch)
        }
      }
    }
    return output
  }
  const api = { analyze, transcribe, transform, pitchName, tempo }
  root.EizyDSP = api
  if (typeof module === 'object') module.exports = api
  if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
    self.onmessage = ({ data: { action, args } }) => {
      try {
        const value = api[action](...args)
        self.postMessage({ value }, action === 'transform' ? value.map(v => v.buffer) : [])
      } catch (error) { self.postMessage({ error: error.message }) }
    }
  }
})(globalThis)
