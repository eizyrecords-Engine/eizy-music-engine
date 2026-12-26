/* Export only decoded takes and notes detected in a recording. No synthesis. */
(function (root) {
  'use strict'
  // EIZY01 embeds canonical PCM16 WAV files with a fixed 44-byte header.
  function pcmHeader(n, rate, dataSize) {
    const bytes = new ArrayBuffer(44)
    const view = new DataView(bytes)
    const u16 = (i, v) => view.setUint16(i, v, true)
    const u32 = (i, v) => view.setUint32(i, v, true)
    const tag = (i, s) => new Uint8Array(bytes, i, s.length).set(new TextEncoder().encode(s))
    tag(0, 'RIFF'); u32(4, dataSize + 36); tag(8, 'WAVEfmt '); u32(16, 16)
    u16(20, 1); u16(22, n); u32(24, rate); u32(28, 2 * n * rate)
    u16(32, 2 * n); u16(34, 16); tag(36, 'data'); u32(40, dataSize)
    return new Uint8Array(bytes)
  }
  function wav(buffer) {
    const n = buffer.numberOfChannels
    const channels = Array.from({ length: n }, (_, i) => buffer.getChannelData(i))
    const dataSize = buffer.length * n * 2
    const bytes = new ArrayBuffer(44 + dataSize)
    const view = new DataView(bytes)
    new Uint8Array(bytes).set(pcmHeader(n, buffer.sampleRate, dataSize))
    let offset = 44
    for (let i = 0; i < buffer.length; i++) {
      for (const channel of channels) {
        // Match PCM16 decoding on both sides of zero, then saturate +1.
        const sample = Math.round(channel[i] * 32768)
        view.setInt16(offset, Math.min(32767, Math.max(-32768, sample)), true)
        offset += 2
      }
    }
    return new Blob([bytes], { type: 'audio/wav' })
  }

  const ascii = s => Array.from(new TextEncoder().encode(s))
  const be = x => [x >>> 24, (x >>> 16) & 255, (x >>> 8) & 255, x & 255]
  function vlq(x) {
    const bytes = [x & 127]
    while ((x >>>= 7)) bytes.unshift((x & 127) | 128)
    return bytes
  }
  function validate(notes, bpm) {
    if (!Number.isFinite(bpm) || bpm < 30 || bpm > 400 || !notes.length || notes.length > 30000 ||
        notes.some(n => !Number.isInteger(n.midi) || n.midi < 0 || n.midi > 127 ||
          !Number.isFinite(n.start) || !Number.isFinite(n.end) || n.start < 0 ||
          n.end <= n.start || n.end > 3600)) throw Error('Revisa las notas y el tempo antes de exportar.')
  }
  function midi(notes, bpm) {
    validate(notes, bpm)
    const tick = s => Math.round(s * 480 * bpm / 60)
    const tempo = Math.round(60000000 / bpm)
    const data = [0, 255, 81, 3, ...be(tempo).slice(1), 0, 255, 88, 4, 4, 2, 24, 8]
    const events = []
    for (const note of notes) {
      const start = tick(note.start)
      events.push([start, 144, note.midi, Math.max(1, Math.min(127, Math.round(note.velocity || 85)))])
      events.push([Math.max(start + 1, tick(note.end)), 128, note.midi, 0])
    }
    let previous = 0
    for (const [at, code, pitch, velocity] of events.sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
      data.push(...vlq(at - previous), code, pitch, velocity)
      previous = at
    }
    data.push(0, 255, 47, 0)
    return new Uint8Array([...ascii('MThd'), ...be(6), 0, 0, 0, 1, 1, 224, ...ascii('MTrk'), ...be(data.length), ...data])
  }

  function xmlPitch(midi) {
    const step = 'CCDDEFFGGAAB'[midi % 12]
    const sharp = [1, 3, 6, 8, 10].includes(midi % 12)
    return '<pitch><step>' + step + '</step>' + (sharp ? '<alter>1</alter>' : '') +
      '<octave>' + (Math.floor(midi / 12) - 1) + '</octave></pitch>'
  }
  // Allocate independent voices for overlapping notes. Complete each measure,
  // including pickup silence, and tie notes across barlines and split durations.
  function musicXML(notes, bpm) {
    validate(notes, bpm)
    const tick = t => Math.round(t * bpm / 15)
    const voices = [], measures = new Map()
    let count = 0
    for (const note of [...notes].sort((a, b) => a.start - b.start)) {
      const start = tick(note.start), end = Math.max(start + 1, tick(note.end))
      let voice = voices.findIndex(t => t <= start)
      if (voice < 0) voice = voices.length
      if (voice >= 32) throw Error('Demasiadas voces para la partitura. Prueba una pista aislada.')
      voices[voice] = end
      for (let i = Math.floor(start / 16); i < Math.ceil(end / 16); i++) {
        if (!measures.has(i)) measures.set(i, new Map())
        const bar = measures.get(i)
        if (!bar.has(voice)) bar.set(voice, [])
        bar.get(voice).push({ start: start - i * 16, end: end - i * 16, pitch: xmlPitch(note.midi) })
        count = Math.max(count, i + 1)
      }
    }
    const xml = ['<?xml version="1.0" encoding="UTF-8"?>',
      '<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Transcripción EIZY</part-name></score-part></part-list><part id="P1">']
    const types = { 16: 'whole', 8: 'half', 4: 'quarter', 2: 'eighth', 1: '16th' }
    for (let i = 0; i < count; i++) {
      xml.push('<measure number="' + (i + 1) + '">')
      if (!i) xml.push('<attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time>' +
        '<clef><sign>G</sign><line>2</line></clef></attributes><sound tempo="' + bpm + '"/>')
      const bar = measures.get(i) || new Map([[0, []]])
      let first = true
      for (const [voice, entries] of bar) {
        if (!first) xml.push('<backup><duration>16</duration></backup>')
        first = false
        let cursor = 0
        function emit(end, note) {
          while (cursor < end) {
            const d = [16, 8, 4, 2, 1].find(v => v <= end - cursor && cursor % v === 0)
            const ties = []
            if (note && cursor > note.start) ties.push('stop')
            if (note && cursor + d < note.end) ties.push('start')
            xml.push('<note>', note?.pitch || '<rest/>', '<duration>' + d + '</duration>',
              ...ties.map(t => '<tie type="' + t + '"/>'), '<voice>' + (voice + 1) + '</voice><type>' + types[d] + '</type>')
            if (ties.length) xml.push('<notations>', ...ties.map(t => '<tied type="' + t + '"/>'), '</notations>')
            xml.push('</note>')
            cursor += d
          }
        }
        for (const note of entries) {
          emit(note.start)
          emit(Math.min(16, note.end), note)
        }
        emit(16)
      }
      xml.push('</measure>')
    }
    return xml.join('') + '</part></score-partwise>'
  }

  const limit = 256 * 1024 * 1024
  function session(title, bpm, master, tracks) {
    const audio = tracks.map(t => wav(t.original))
    const meta = { title, bpm, master, tracks: tracks.map((t, i) => ({
      name: t.name, pan: t.pan, volume: t.volume, offset: t.offset, solo: t.solo,
      muted: t.muted, params: t.params, size: audio[i].size
    })) }
    const header = new TextEncoder().encode(JSON.stringify(meta))
    const blob = new Blob(['EIZY01', new Uint8Array(be(header.length)), header, ...audio])
    if (blob.size > limit) throw Error('La sesión supera los 256 MB. Exporta la mezcla WAV.')
    return blob
  }
  async function openSession(file) {
    const fail = () => { throw Error('Sesión EIZY dañada o incompatible.') }
    if (file.size > limit || file.size < 10 || await file.slice(0, 6).text() !== 'EIZY01') fail()
    const length = new DataView(await file.slice(6, 10).arrayBuffer()).getUint32(0)
    if (length > 65536 || length + 10 >= file.size) fail()
    let offset = length + 10
    const header = await file.slice(10, offset).text()
    let meta
    try { meta = JSON.parse(header) } catch { fail() }
    const inRange = (v, a, b) => Number.isFinite(v) && v >= a && v <= b
    if (!meta || typeof meta.title !== 'string' || !inRange(meta.bpm, 30, 400) || !inRange(meta.master, 0, 1.5) ||
        !Array.isArray(meta.tracks) || !inRange(meta.tracks.length, 1, 12)) fail()
    for (const track of meta.tracks) {
      if (!track) fail()
      const p = track.params
      if (!Number.isInteger(track.size) || track.size <= 44 || offset + track.size > file.size ||
          !inRange(track.pan, -1, 1) || !inRange(track.volume, 0, 1.5) || !inRange(track.offset, 0, 600) ||
          typeof track.name !== 'string' || typeof track.solo !== 'boolean' || typeof track.muted !== 'boolean' ||
          !p || ![432, 440, 444].includes(p.tuning) || ![432, 440, 444].includes(p.source) ||
          !inRange(p.semitones, -12, 12) || !inRange(p.speed, 0.5, 2)) fail()
      track.audio = file.slice(offset, offset + track.size)
      const bytes = await track.audio.slice(0, 44).arrayBuffer()
      const view = new DataView(bytes)
      const channels = view.getUint16(22, true), rate = view.getUint32(24, true)
      const dataSize = track.size - 44
      if (![1, 2].includes(channels) || !rate || dataSize % (2 * channels)) fail()
      const expected = pcmHeader(channels, rate, dataSize)
      if (expected.some((byte, i) => byte !== view.getUint8(i))) fail()
      track.channels = channels
      track.sampleRate = rate
      offset += track.size
    }
    if (offset !== file.size) fail()
    return meta
  }
  const api = { wav, midi, musicXML, session, openSession }
  root.EizyFormats = api
  if (typeof module === 'object') module.exports = api
})(globalThis)
