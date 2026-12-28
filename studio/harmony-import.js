/* Read a local score into concert pitches and quarter-note positions.
   Original files never leave the browser. The selected part is zero based. */
(function (root) {
  'use strict'
  const MAX_BYTES = 8 * 1024 * 1024, MAX_BEATS = 4096, MAX_NOTES = 10000
  const signs=root.EizySigns||(typeof require==='function'&&require('./harmony-signs.js'))
  const form=root.EizyForm||(typeof require==='function'&&require('./harmony-form.js'))
  const EPS = 1e-6
  const pc = x => ((x % 12) + 12) % 12
  const clean = x => (x || '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 120)
  const sharp = 'C C# D D# E F F# G G# A A# B'.split(' ')
  const flat = 'C Db D Eb E F Gb G Ab A Bb B'.split(' ')
  const natural = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
  const round = x => Math.round(x * 1e8) / 1e8
  function check(ok, message) {
    if (!ok) throw Error(message)
  }
  function setMeter(score, num, den) {
    check(Number.isInteger(num) && num > 0 && num <= 32 && [1, 2, 4, 8, 16, 32].includes(den) &&
      num * 4 / den <= 32, 'El compás no es compatible con esta sala.')
    const meter = num + '/' + den
    check(!score.meter || score.meter === meter, 'Se detectó un cambio de compás. Importa un tramo de compás constante.')
    score.meter = meter
    score.barBeats = num * 4 / den
  }
  function tempo(score, bpm) {
    if (!Number.isFinite(bpm) || bpm <= 0) return
    if (!score.bpm) score.bpm = bpm
    else if (Math.abs(score.bpm - bpm) > 0.1) score.warnings.add('Hay cambios de tempo. Se usará el tempo inicial.')
  }
  function keyName(tonic, minor) {
    const preferFlat = [1, 3, 5, 8, 10].includes(pc(tonic + (minor ? 3 : 0)))
    return (preferFlat ? flat : sharp)[pc(tonic)] + (minor ? 'm' : '')
  }
  function signature(score, fifths, minor, transpose = 0, bar = null) {
    if (!Number.isInteger(fifths) || Math.abs(fifths) > 7) return
    const key = keyName(fifths * 7 + (minor ? 9 : 0) + transpose, minor)
    if (!score.key) score.key = key
    if(bar)bar.key=key
    else if (key !== score.key) score.warnings.add('Hay cambios de tonalidad. Se muestra la tonalidad inicial.')
  }
  // Weight the pitch classes by sounding duration. Tonic, third and fifth
  // carry more information than other scale degrees in a short lead line.
  function estimatedKey(notes) {
    const counts = Array(12).fill(0)
    for (const n of notes) counts[pc(n.midi)] += n.dur
    const profiles = [[6, 1, 3, 1, 5, 3, 1, 5, 1, 3, 1, 2], [6, 1, 3, 5, 1, 3, 1, 5, 3, 1, 2, 2]]
    let best = -Infinity, key = 'C'
    for (const minor of [0, 1]) {
      for (let i = 0; i < 12; i++) {
        const rank = counts.reduce((sum, d, p) => sum + d * profiles[minor][pc(p - i)], 0)
        if (rank > best) { best = rank; key = keyName(i, minor) }
      }
    }
    return key
  }
  // Sweep both ends of the written notes. Simultaneous attacks occupy
  // one column. Only the fingers held through a change receive a tie.
  function notationOf(figures){
    const points=new Map(),rests=[]
    function point(at){
      const key=round(at)
      if(!points.has(key))points.set(key,{at:key,on:[],off:[]})
      return points.get(key)
    }
    for(const f of figures){
      if(f.midi==null){rests.push(f);continue}
      point(f.at).on.push(f)
      point(f.at+f.dur).off.push(f)
    }
    const boundaries=[...points.values()].sort((a,b)=>a.at-b.at)
    const rows=[],slurs=new Map(),held=new Map(),pairs=[]
    for(const [i,edge] of boundaries.entries()){
      const at=edge.at,end=boundaries[i+1]?.at
      if(end==null)break
      const released=new Map()
      for(const f of edge.off){
        released.set(f.midi,f.owner)
        const active=held.get(f.midi)
        active?.delete(f)
        if(!active?.size)held.delete(f.midi)
      }
      const sustain=new Set(held.keys())
      for(const f of edge.on){
        if(f.owner && f.owner===released.get(f.midi))sustain.add(f.midi)
        if(!held.has(f.midi))held.set(f.midi,new Set())
        held.get(f.midi).add(f)
      }
      if(!held.size)continue
      check(held.size<=12,'Hay más de 12 alturas simultáneas. Separa las voces en pistas distintas.')
      const keys=[...held.keys()].sort((a,b)=>a-b)
      const row={at,dur:round(end-at),midi:keys.at(-1)}
      const onsets=edge.on.filter(f=>f.signs)
      for(const f of onsets){
        const data={...f.signs}
        if(Math.abs(f.dur-row.dur)>EPS){delete data.figure;delete data.tupletRatio;delete data.dots}
        if(data.marks&&row.marks)data.marks=[...new Set([...row.marks,...data.marks])]
        Object.assign(row,data)
      }
      if(keys.length>1)row.keys=keys
      const prev=rows.at(-1)
      if(prev && sustain.size && Math.abs(prev.at+prev.dur-at)<EPS){
        const tied=(prev.keys||[prev.midi]).filter(m=>sustain.has(m))
        if(tied.length && (prev.keys||row.keys))prev.tieKeys=tied
        if(prev.midi===row.midi && tied.includes(prev.midi))prev.tie=true
      }
      for(const f of edge.on)for(const link of f.links||[]){
        const id=f.channel+'.'+link.number
        if(link.type==='start')slurs.set(id,row)
        if(link.type==='stop'){
          const first=slurs.get(id)
          if(first && first!==row){
            first.slurStart=true;row.slurEnd=true
            pairs.push({first,row,number:Math.min(16,Math.max(1,parseInt(link.number)||1))})
          }
          slurs.delete(id)
        }
      }
      rows.push(row)
    }
    if(pairs.some((p,i)=>i&&pairs[i-1].row.at>p.first.at)){
      for(const p of pairs){
        ;(p.first.slurStarts??=[]).push(p.number)
        ;(p.row.slurEnds??=[]).push(p.number)
      }
    }
    // Explicit rests carry their written dot and length. A rest in another
    // voice cannot cover or split a sounding chord on the same staff.
    const limit=rows.length
    let cursor=0,j=0
    for(const f of rests.sort((a,b)=>a.at-b.at||b.dur-a.dur)){
      while(j<limit && rows[j].at+rows[j].dur<=f.at+EPS)j++
      if(f.at<cursor-EPS || j<limit && rows[j].at<f.at+f.dur-EPS)continue
      rows.push({at:round(f.at),dur:round(f.dur),midi:null,...f.signs})
      cursor=f.at+f.dur
    }
    check(rows.length<=MAX_NOTES,'Elige una parte con menos de 10 000 figuras por pentagrama.')
    return rows.sort((a,b)=>a.at-b.at)
  }
  function guide(rows){
    const melody=[]
    let prev
    for(const row of rows){
      const {at,midi,dur}=row
      if(midi!=null){
        if(prev?.tie && prev.midi===midi)melody.at(-1).dur=round(melody.at(-1).dur+dur)
        else melody.push({at,midi,dur})
      }
      prev=row
    }
    return melody
  }
  function finish(score) {
    const { notes, warnings } = score
    check(notes.length, 'Esta parte no tiene notas con altura. Elige una parte melódica.')
    check(notes.length <= MAX_NOTES && score.beats <= MAX_BEATS, 'Elige un fragmento de hasta 10 000 notas y 4096 negras.')
    if (!score.meter) setMeter(score, 4, 4)
    if (!score.bpm) { score.bpm = 100; warnings.add('Sin tempo indicado. Se propone 100 BPM.') }
    score.bpm = Math.round(score.bpm)
    score.beats = round(score.beats)
    check(score.beats >= 1 / 480 && (!score.pickup || score.pickup >= 1 / 480) && score.bpm > 0,
      'Revisa la duración y el tempo de la partitura.')
    check(Math.ceil(score.beats / score.barBeats) <= 8192, 'Reduce el número de compases.')
    // Keep the single-note guide used by the harmony engine separate from
    // what is engraved and played. Never collapse the other hand into it.
    notes.sort((a,b)=>a.at-b.at||b.midi-a.midi||b.dur-a.dur)
    const overlap=notes.some((n,i)=>i>0 && n.at<notes[i-1].at+notes[i-1].dur-EPS)
    if(score.figures || score.lowerFigures || overlap){
      score.written=notationOf(score.figures||notes)
      if(score.lowerFigures?.length)score.lower=notationOf(score.lowerFigures)
      score.notes=guide(score.written)
      if(score.lower || score.written.some(n=>n.keys?.length>1))
        warnings.add('Parte polifónica. La línea superior guía la armonía. La partitura conserva las notas simultáneas.')
      delete score.figures
      delete score.lowerFigures
    }else score.notes=notes.map(n=>({at:round(n.at),dur:round(n.dur),midi:n.midi}))
    const melody=score.notes
    if (!score.key) {
      score.key = estimatedKey(melody)
      warnings.add('Tonalidad estimada a partir de la melodía. Confírmala antes de tocar.')
    }
    const chords = []
    for (const c of score.chords.sort((a, b) => a.at - b.at)) {
      if (c.at >= score.beats - EPS) continue
      const last = chords.at(-1)
      if (last && Math.abs(last.at - c.at) < EPS) {
        if (last.name !== c.name) warnings.add('Se encontró más de un cifrado por pulso. Se conserva el último.')
        last.name = c.name
      } else chords.push({ at: round(c.at), name: c.name })
    }
    chords.forEach((c, i) => { c.dur = round((chords[i + 1]?.at ?? score.beats) - c.at) })
    score.chords = chords
    if(score.lower || score.written?.some(n=>n.keys?.length>1))
      score.reading=chords.length?'text':'empty'
    score.warnings = Array.from(warnings)
    const bars=score.physical
    delete score.physical
    return bars?signs.unfold(score,bars,true):score
  }

  // MXL packages use a ZIP central directory and META-INF/container.xml.
  // Read only the container and its declared score, with bounded inflation.
  const utf8 = bytes => new TextDecoder().decode(bytes)
  function checksum(bytes) {
    let crc = -1
    for (const b of bytes) {
      crc ^= b
      for (let n = 0; n < 8; n++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
    }
    return (crc ^ -1) >>> 0
  }
  async function unzip(bytes) {
    const invalid = 'El MXL está incompleto o dañado. Expórtalo como MusicXML sin comprimir.'
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
    const u16 = i => data.getUint16(i, true), u32 = i => data.getUint32(i, true)
    let end = bytes.length - 22
    const min = Math.max(0, end - 65535)
    while (end >= min && !(u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === bytes.length)) end--
    check(end >= min && !u16(end + 4) && !u16(end + 6) && u16(end + 10) <= 512, invalid)
    const files = new Map()
    let pos = u32(end + 16)
    for (let n = 0; n < u16(end + 10); n++) {
      check(pos + 46 <= end && u32(pos) === 0x02014b50, invalid)
      const name = utf8(bytes.subarray(pos + 46, pos + 46 + u16(pos + 28)))
      check(!files.has(name), invalid)
      files.set(name, pos)
      pos += 46 + u16(pos + 28) + u16(pos + 30) + u16(pos + 32)
      check(pos <= end, invalid)
    }
    async function extract(name, limit) {
      const p = files.get(name)
      check(p != null && !(u16(p + 8) & 1), invalid)
      const start = u32(p + 42), size = u32(p + 24), compressed = u32(p + 20)
      check(start + 30 <= end && u32(start) === 0x04034b50 && size <= limit && size > 0, invalid)
      const from = start + 30 + u16(start + 26) + u16(start + 28)
      check(from + compressed <= end, invalid)
      let raw = bytes.subarray(from, from + compressed)
      const method = u16(p + 10)
      if (method === 8) {
        let inflate
        try { inflate = new DecompressionStream('deflate-raw') } catch {
          throw Error('Este navegador no abre MXL. Exporta el archivo como .musicxml.')
        }
        const reader = new Blob([raw]).stream().pipeThrough(inflate).getReader()
        raw = new Uint8Array(size)
        let used = 0
        try {
          while (true) {
            const { value, done } = await reader.read()
            if (done) break
            if (used + value.length > size) { await reader.cancel(); throw Error(invalid) }
            raw.set(value, used)
            used += value.length
          }
        } catch { throw Error(invalid) }
        check(used === size, invalid)
      } else check(method === 0 && raw.length === size, invalid)
      check(checksum(raw) === u32(p + 16), invalid)
      return raw
    }
    const descriptor = xml(await extract('META-INF/container.xml', 65536))
    const entries = Array.from(descriptor.getElementsByTagNameNS('*', 'rootfile'))
    const first = entries.find(e => e.getAttribute('media-type') === 'application/vnd.recordare.musicxml+xml') || entries[0]
    return extract(first?.getAttribute('full-path'), MAX_BYTES)
  }
  function xml(bytes) {
    const utf16 = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8'
    let source = new TextDecoder(utf16).decode(bytes)
    check(!/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(source), 'El XML contiene entidades no admitidas.')
    // Strip standard MusicXML external DTD declarations. Never load a DTD.
    source = source.replace(/<!DOCTYPE[^>]*>/gi, '')
    check((source.match(/</g) || []).length < 500000, 'Partitura demasiado extensa. Selecciona menos compases.')
    const doc = new DOMParser().parseFromString(source, 'application/xml')
    check(!doc.getElementsByTagNameNS('*', 'parsererror').length, 'No se pudo leer el XML. Expórtalo de nuevo como MusicXML.')
    return doc.documentElement
  }

  const all = (el, tag) => Array.from(el?.children || []).filter(child => child.localName === tag)
  const one = (el, tag) => all(el, tag)[0]
  const text = (el, tag) => one(el, tag)?.textContent.trim() || ''
  const descendant = (el, tag) => el.getElementsByTagNameNS('*', tag)[0]
  const lengths = { maxima: 32, long: 16, breve: 8, whole: 4, half: 2, quarter: 1, eighth: .5,
    '16th': .25, '32nd': .125, '64th': .0625, '128th': 1 / 32, '256th': 1 / 64, '512th': 1 / 128, '1024th': 1 / 256 }
  function noteDuration(el, divisions, bar) {
    if (one(el, 'duration')) return Number(text(el, 'duration')) / divisions
    if (one(el, 'rest')?.getAttribute('measure') === 'yes') return bar
    const ratio = one(el, 'time-modification')
    const value = lengths[text(el, 'type')] * (2 - 2 ** -all(el, 'dot').length)
    return ratio ? value * Number(text(ratio, 'normal-notes')) / Number(text(ratio, 'actual-notes')) : value
  }
  function pitch(el, prefix, shift, score) {
    const step = text(el, prefix + 'step'), alter = Number(text(el, prefix + 'alter'))
    check(/^[A-G]$/.test(step) && Number.isFinite(alter) && Math.abs(alter) <= 3, 'Altura inválida en la partitura.')
    if (!Number.isInteger(alter)) score.warnings.add('Se redondearon los microtonos al semitono más próximo.')
    const p = natural[step] + Math.round(alter) + shift
    if (prefix) {
      if (!shift && Math.abs(alter) <= 1) return step + (alter < 0 ? 'b' : alter > 0 ? '#' : '')
      return (alter > 0 ? sharp : flat)[pc(p)]
    }
    const oct = text(el, 'octave')
    const midi = p + (Number(oct) + 1) * 12
    check(oct && Number.isInteger(midi) && midi >= 0 && midi <= 127, 'Altura fuera del rango MIDI.')
    return midi
  }
  const kinds = {
    major: '', minor: 'm', augmented: 'aug', diminished: 'dim', dominant: '7',
    'major-seventh': 'maj7', 'minor-seventh': 'm7', 'diminished-seventh': 'dim7',
    'augmented-seventh': 'aug7', 'half-diminished': 'm7b5', 'major-minor': 'mMaj7',
    'major-sixth': '6', 'minor-sixth': 'm6', 'dominant-ninth': '9', 'major-ninth': 'maj9', 'minor-ninth': 'm9',
    'dominant-11th': '11', 'major-11th': 'maj11', 'minor-11th': 'm11',
    'dominant-13th': '13', 'major-13th': 'maj13', 'minor-13th': 'm13',
    'suspended-second': 'sus2', 'suspended-fourth': 'sus4', power: '5'
  }
  function harmony(el, shift, score) {
    const kind = text(el, 'kind'), label = clean(one(el, 'kind')?.getAttribute('text'))
    if (kind === 'none' || (kind === 'other' && /^N\.?\s*C\.?$/i.test(label))) return 'N.C.'
    if (!one(el, 'root')) {
      score.warnings.add('Hay acordes sin fundamental escrita. Revisa el cifrado.')
      return ''
    }
    const rootName = pitch(one(el, 'root'), 'root-', shift, score)
    const bass = one(el, 'bass')
    let suffix = Object.hasOwn(kinds, kind) ? kinds[kind] : label
    if (!Object.hasOwn(kinds, kind) && !suffix) {
      score.warnings.add('Hay acordes sin tipo reconocible. Revisa el cifrado.')
      return ''
    }
    for (const degree of all(el, 'degree')) {
      const type = text(degree, 'degree-type'), value = Number(text(degree, 'degree-value'))
      const alter = Number(text(degree, 'degree-alter'))
      if(type==='subtract'&&!alter&&[1,2,3,4,5,6,7,9,11,13].includes(value)){suffix+='no'+value;continue}
      if (type === 'subtract' || !Number.isInteger(value) || value < 1 || value > 13 || ![-1, 0, 1].includes(alter)) {
        score.warnings.add('Hay grados omitidos o especiales. Revisa el cifrado.')
        continue
      }
      if (alter) suffix += (suffix?'':'add')+(alter === -1 ? 'b' : '#') + value
      else if (value === 7 && /^sus/.test(suffix)) suffix = '7' + suffix
      else if (value === 9 && suffix === '6') suffix = '6/9'
      else if (value === 9 && /^(m|maj)?7$/.test(suffix)) suffix = suffix.slice(0, -1) + value
      else suffix += 'add' + value
    }
    return rootName + suffix + (bass ? '/' + pitch(bass, 'bass-', shift, score) : '')
  }

  function readTempo(el, score) {
    const sound = el.localName === 'sound' ? el : descendant(el, 'sound')
    const bpm = Number(sound?.getAttribute('tempo'))
    if (bpm > 0) return tempo(score, bpm)
    const mark = descendant(el, 'metronome')
    if (mark) {
      const unit = lengths[text(mark, 'beat-unit')] || 1
      tempo(score, unit * (2 - 2 ** -all(mark, 'beat-unit-dot').length) * parseFloat(text(mark, 'per-minute')))
    }
  }
  function measureMeter(time, score) {
    if (!time) return
    check(all(time, 'beats').length === 1, 'Elige un pasaje sin cambios ni combinación de compases.')
    setMeter(score, text(time, 'beats').split('+').reduce((n, s) => n + Number(s), 0), Number(text(time, 'beat-type')))
  }
  // At each bar the furthest cursor establishes its occupied duration.
  // Backup and forward move the cursor without changing other voices.
  function readPart(part, score, chordsOnly = false) {
    let divisions = 1, shift = 0, start = 0
    const ties = new Map(), grace=new Map(), dynamics=[]
    if(!chordsOnly)score.figures=[]
    const measures = all(part, 'measure')
    const starts = []
    for (const [i, measure] of measures.entries()) {
      let pos = 0, furthest = 0, attack = 0
      starts.push(round(start))
      for (const el of measure.children) {
        const tag = el.localName
        if (tag === 'attributes') {
          if (one(el, 'divisions')) {
            divisions = Number(text(el, 'divisions'))
            check(Number.isFinite(divisions) && divisions > 0 && divisions <= 1000000, 'División rítmica no válida.')
          }
          const trans = one(el, 'transpose')
          if (trans) {
            shift = Number(text(trans, 'chromatic')) + 12 * Number(text(trans, 'octave-change'))
            check(Number.isInteger(shift) && Math.abs(shift) <= 60, 'Transposición fuera del rango.')
            if (shift) score.warnings.add('La parte transpositora se muestra en tono de concierto.')
          }
          measureMeter(one(el, 'time'), score)
          const key = one(el, 'key')
          if (key && text(key, 'fifths')) {
            const mode = text(key, 'mode')
            if (mode && !['major', 'minor'].includes(mode)) score.warnings.add('Armadura modal. Verifica la tonalidad.')
            signature(score, Number(text(key, 'fifths')), mode === 'minor', shift,score.physical?.[i])
          }
        } else if (tag === 'harmony') {
          const name = harmony(el, shift, score)
          const at = start + pos + Number(text(el, 'offset')) / divisions
          check(Number.isFinite(at), 'Posición de acorde inválida.')
          if (name) score.chords.push({ at: Math.max(0, at), name })
        } else if (tag === 'sound' || tag === 'direction') {
          readTempo(el, score)
          const d=signs.dynamic(descendant(el,'dynamics'))
          if(d&&!chordsOnly)dynamics.push({dynamic:d,at:start+pos+Number(text(el,'offset'))/divisions,staff:Number(text(el,'staff'))||0})
        } else if (tag === 'backup' || tag === 'forward') {
          const distance = Number(text(el, 'duration')) / divisions
          check(Number.isFinite(distance) && distance > 0, 'Desplazamiento rítmico inválido.')
          pos += tag === 'backup' ? -distance : distance
          check(pos >= -EPS, 'Una voz empieza antes de su compás. Revisa el MusicXML.')
          pos = Math.max(0, pos)
        } else if (tag === 'note') {
          const channel=[text(el,'voice')||'1',text(el,'staff')||'1'].join('.')
          if (one(el, 'grace')) {
            const note=one(el,'pitch')
            if(note&&!chordsOnly){
              const list=grace.get(channel)||[]
              if(list.length<16)list.push(pitch(note,'',shift,score))
              grace.set(channel,list)
            }
            continue
          }
          const dur = noteDuration(el, divisions, score.barBeats || 4)
          check(Number.isFinite(dur) && dur > EPS && dur <= MAX_BEATS, 'Revisa la duración de una figura del compás ' + (i + 1) + '.')
          if (!one(el, 'chord')) { attack = pos; pos += dur }
          furthest = Math.max(furthest, attack + dur)
          const note = one(el, 'pitch')
          const staff=Number(text(el,'staff'))||1
          if (note && !chordsOnly) {
            const midi = pitch(note, '', shift, score)
            const key = channel+'.'+midi
            const links = [...all(el, 'tie'), ...all(one(el, 'notations'), 'tied')].map(t => t.getAttribute('type'))
            const at = start + attack
            let n = ties.get(key)
            if (n && (links.includes('stop') || links.includes('continue')) && Math.abs(n.at + n.dur - at) < EPS) {
              n.dur += dur
            } else {
              n = { at, dur, midi }
              score.notes.push(n)
            }
            const arcs=all(el,'notations').flatMap(part=>all(part,'slur')).map(mark=>({
              type:mark.getAttribute('type'),number:mark.getAttribute('number')||'1'
            }))
            const data=signs.read(el)
            if(grace.has(channel)){data.grace=grace.get(channel);grace.delete(channel)}
            score.figures.push({at,dur,midi,owner:n,channel,links:arcs,staff,signs:data})
            if (links.includes('start') || links.includes('continue')) ties.set(key, n)
            else ties.delete(key)
          }else if(!chordsOnly && one(el,'rest')){
            score.figures.push({at:start+attack,dur,midi:null,staff,signs:signs.read(el)})
          }
        }
        furthest = Math.max(furthest, pos)
      }
      const normal = score.barBeats || 4
      const shortened = furthest > EPS && furthest < normal - EPS
      if (shortened && !i && (measures.length > 1 || measure.getAttribute('implicit') === 'yes')) score.pickup = round(furthest)
      if (shortened && i && i < measures.length - 1 && measure.getAttribute('implicit') !== 'yes') {
        score.warnings.add('Hay compases incompletos. Se han completado con silencio.')
      }
      const partial = score.pickup && !i || measure.getAttribute('implicit') === 'yes' || (i && i === measures.length - 1)
      start += partial && furthest ? furthest : Math.max(furthest, normal)
      check(start <= MAX_BEATS + EPS, 'Elige un fragmento de hasta 4096 negras.')
    }
    score.beats = round(start)
    if(grace.size)score.warnings.add('Quedan adornos sin nota principal al final de la parte.')
    if(dynamics.length){
      dynamics.sort((a,b)=>a.at-b.at)
      for(const staff of new Set(score.figures.map(f=>f.staff))){
        const list=dynamics.filter(d=>!d.staff||d.staff===staff)
        let i=0
        for(const f of score.figures.filter(f=>f.staff===staff&&f.midi!=null).sort((a,b)=>a.at-b.at)){
          while(i<list.length&&list[i].at<=f.at+EPS)f.signs.dynamic=list[i++].dynamic
        }
      }
    }
    return starts
  }
  function fromXML(bytes, score) {
    const doc = xml(bytes)
    check(doc?.localName === 'score-partwise', 'Se requiere MusicXML por partes (score-partwise).')
    const list = all(one(doc, 'part-list'), 'score-part')
    const names = new Map(list.map(p => [p.getAttribute('id'), clean(text(p, 'part-name'))]))
    const parts = all(doc, 'part')
    const available = parts.filter(p => descendant(p, 'pitch'))
    check(available.length, 'El archivo no contiene una parte con notas de altura definida.')
    const selected = available[score.partIndex]
    check(selected, 'Elige una parte de la lista.')
    score.parts = available.map((p, i) => names.get(p.getAttribute('id')) || ('Parte ' + (i + 1)))
    score.title = clean(text(one(doc, 'work'), 'work-title') || text(doc, 'movement-title')) || score.title
    if (!descendant(selected, 'time')) measureMeter(descendant(parts[0], 'time'), score)
    const bars=form.read(all(selected,'measure'))
    if(parts[0]!==selected&&all(parts[0],'measure').length===bars.length){
      form.read(all(parts[0],'measure')).forEach(({repeatBars,...shared},i)=>{bars[i]={...shared,...bars[i]}})
    }
    score.physical=bars
    const starts = readPart(selected, score)
    score.physical=bars.map((b,i)=>({...b,at:starts[i],dur:round((starts[i+1]??score.beats)-starts[i])}))
    const staves=[...new Set(score.figures.filter(n=>n.midi!=null).map(n=>n.staff))].sort((a,b)=>a-b)
    if(staves.length>1){
      score.lowerFigures=score.figures.filter(n=>n.staff!==staves[0])
      score.figures=score.figures.filter(n=>n.staff===staves[0])
      if(staves.length>2)score.warnings.add('Los pentagramas inferiores se han combinado en una sola línea de acompañamiento.')
    }else if(score.partIndex===0 && score.parts[0]==='Mano derecha' && score.parts[1]==='Mano izquierda'){
      // EIZY exports each hand separately so it can carry its own instrument.
      const lower={notes:[],chords:[],warnings:new Set(),barBeats:score.barBeats}
      const positions=readPart(available[1],lower)
      if(positions.length===starts.length && starts.every((x,i)=>Math.abs(x-positions[i])<EPS) &&
        Math.abs(lower.beats-score.beats)<EPS && (!lower.meter || lower.meter===score.meter)){
        score.lowerFigures=lower.figures
        check(score.notes.length+lower.notes.length<=MAX_NOTES,'Elige un fragmento de hasta 10 000 notas.')
      }else score.warnings.add('Los compases de las dos manos no coinciden. Usa el selector de parte para alternarlas.')
    }
    if (!score.bpm) {
      const direction = Array.from(parts[0].getElementsByTagNameNS('*', 'sound')).find(x => x.hasAttribute('tempo'))
      if (direction) readTempo(direction, score)
    }
    // Lead sheets sometimes put all chord symbols on a different staff.
    if (!score.chords.length) {
      const other = parts.find(p => p !== selected && descendant(p, 'harmony'))
      if (other) {
        const source = { chords: [], warnings: new Set(), barBeats: score.barBeats }
        try {
          const positions = readPart(other, source, true)
          if (positions.length === starts.length && starts.every((x, i) => Math.abs(positions[i] - x) < EPS) &&
              Math.abs(source.beats - score.beats) < EPS && source.chords.length) {
            score.chords = source.chords
            score.warnings.add('Cifrado tomado de otra parte con los mismos compases.')
          }
        } catch { /* An unusable accompaniment does not invalidate the selected melody. */ }
      }
    }
  }

  // Standard MIDI files, synchronous format 0 or 1 and PPQ time division.
  // A melody can live on its own channel inside a single track.
  function fromMidi(bytes, score) {
    const invalid = 'MIDI incompleto o dañado. Exporta un archivo MIDI tipo 0 o 1.'
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
    const id = i => utf8(bytes.subarray(i, i + 4))
    check(bytes.length >= 14 && id(0) === 'MThd' && data.getUint32(4) >= 6, invalid)
    const format = data.getUint16(8), count = data.getUint16(10), ppq = data.getUint16(12)
    check(format <= 1 && count && count <= 256 && (format || count === 1), invalid)
    check(ppq > 0 && !(ppq & 0x8000), 'Se requiere MIDI medido en pulsos por negra (PPQ).')
    const tracks = []
    let cursor = 8 + data.getUint32(4), total = 0
    for (let i = 0; i < count; i++) {
      check(cursor + 8 <= bytes.length && id(cursor) === 'MTrk', invalid)
      const end = cursor + 8 + data.getUint32(cursor + 4)
      cursor += 8
      check(end <= bytes.length, invalid)
      const channels = new Map()
      let tick = 0, running = 0, name = ''
      function byte() { check(cursor < end, invalid); return bytes[cursor++] }
      function vlq() {
        let n = 0
        for (let j = 0; j < 4; j++) {
          const b = byte()
          n = n * 128 + (b & 127)
          if (b < 128) return n
        }
        throw Error(invalid)
      }
      while (cursor < end) {
        check(++total < 250000, 'El MIDI contiene demasiados eventos. Selecciona un fragmento.')
        tick += vlq()
        const at = tick / ppq
        check(at <= MAX_BEATS, 'Elige un fragmento de hasta 4096 negras.')
        if (bytes[cursor] >= 128) running = byte()
        else check(running >= 128 && running < 240, invalid)
        if (running === 255 || running === 240 || running === 247) {
          const type = running === 255 ? byte() : -1
          const length = vlq()
          check(cursor + length <= end, invalid)
          if (type === 3) name = clean(utf8(bytes.subarray(cursor, cursor + Math.min(length, 250))))
          // EIZY writes the harmonic timeline as standard MIDI markers.
          // Keep only explicit, valid symbols, skipping ordinary markers.
          if(type===6 && length && length<=48 && score.chords.length<4096){
            const name=clean(utf8(bytes.subarray(cursor,cursor+length)))
            const engine=root.EizyHarmonyEngine || (typeof require==='function' && require('./harmony-engine.js'))
            if(engine?.parseChord(name))score.chords.push({at,name})
          }
          if (type === 81 && length === 3) {
            const micros = bytes[cursor] * 65536 + data.getUint16(cursor + 1)
            tempo(score, 60000000 / micros)
          }
          if (type === 88 && length >= 2) setMeter(score, bytes[cursor], 2 ** bytes[cursor + 1])
          if (type === 89 && length === 2) signature(score, data.getInt8(cursor), Boolean(bytes[cursor + 1]))
          cursor += length
          if (type === 47) break
          continue
        }
        check(running < 240, invalid)
        const kind = running >> 4, channel = running & 15
        const midi = byte(), value = kind === 12 || kind === 13 ? 0 : byte()
        check(midi < 128 && value < 128, invalid)
        if (channel === 9 || (kind !== 9 && kind !== 8)) continue
        if (!channels.has(channel)) channels.set(channel, { on: new Map(), notes: [] })
        const { on, notes } = channels.get(channel)
        if (on.has(midi)) {
          const start = on.get(midi)
          if (at > start) notes.push({ at: start, dur: at - start, midi })
          on.delete(midi)
        }
        if (kind === 9 && value) on.set(midi, at)
      }
      cursor = end
      for (const [ch, track] of channels) {
        if (track.on.size) score.warnings.add('Quedaron notas MIDI sin cierre. Revisa el final de la pista.')
        for (const [midi, at] of track.on) if (tick / ppq > at) track.notes.push({ at, dur: tick / ppq - at, midi })
        if (!track.notes.length) continue
        const label = name || 'Pista ' + (i + 1)
        tracks.push({ label,name: label + ' · canal ' + (ch + 1), notes: track.notes, beats: tick / ppq })
      }
    }
    check(tracks.length, 'El MIDI no tiene notas melódicas. Se excluye el canal 10 de percusión.')
    const chosen = tracks[score.partIndex]
    check(chosen, 'Elige una pista de la lista.')
    score.parts = tracks.map(t => t.name)
    score.notes = chosen.notes
    score.beats = chosen.beats
    if(format===1 && !score.partIndex && chosen.label==='Mano derecha' && tracks[1]?.label==='Mano izquierda'){
      check(chosen.notes.length+tracks[1].notes.length<=MAX_NOTES,'Elige un fragmento de hasta 10 000 notas.')
      score.lowerFigures=tracks[1].notes
      score.beats=Math.max(score.beats,tracks[1].beats)
    }
  }

  async function read(file, partIndex = 0) {
    check(file && typeof file.arrayBuffer === 'function' && file.size > 0, 'Elige un archivo de partitura con contenido.')
    check(file.size <= MAX_BYTES, 'La partitura supera los 8 MB. Exporta un fragmento más corto.')
    check(Number.isInteger(partIndex) && partIndex >= 0, 'Selecciona una parte válida.')
    const bytes = new Uint8Array(await file.arrayBuffer())
    const title = clean((file.name || '').replace(/\.[^.]+$/, '')) || 'Partitura'
    const score = { title, notes: [], chords: [], beats: 0, pickup: 0, partIndex, warnings: new Set() }
    if (utf8(bytes.subarray(0, 4)) === 'MThd') fromMidi(bytes, score)
    else if (utf8(bytes.subarray(0, 2)) === 'PK') fromXML(await unzip(bytes), score)
    else {
      check(/\.(musicxml|xml|mxl)$/i.test(file.name) || /^\s*</.test(utf8(bytes.subarray(0, 80))),
        'Abre un archivo MusicXML, MXL o MIDI.')
      fromXML(bytes, score)
    }
    return finish(score)
  }
  const api = { read, estimatedKey }
  root.EizyHarmonyImport = api
  if (typeof module === 'object') module.exports = api
})(globalThis)
