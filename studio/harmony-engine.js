/* EIZY Harmony. Times are quarter notes, pitches are concert MIDI numbers.
   Only the accompaniment changes. The supplied score remains the reference. */
;(function (root) {
  'use strict'
  const pc = n => (n % 12 + 12) % 12
  const natural = { C:0, D:2, E:4, F:5, G:7, A:9, B:11 }
  const flat = 'C Db D Eb E F Gb G Ab A Bb B'.split(' ')
  const sharp = 'C C# D D# E F F# G G# A A# B'.split(' ')
  const pitch = s => pc(natural[s[0].toUpperCase()] + (s[1] === '#' ? 1 : s[1] === 'b' ? -1 : 0))
  const eps = 1e-6
  const styles = ['base','bajo','pedal','suspensiones','cromatico','cuartas','disminuidos','sintesis']
  const kinds = {
    '':'major', m:'minor', dim:'diminished', aug:'augmented', '5':'power',
    '6':'major-sixth', m6:'minor-sixth', '7':'dominant', m7:'minor-seventh',
    maj7:'major-seventh', mMaj7:'major-minor', dim7:'diminished-seventh',
    m7b5:'half-diminished', aug7:'augmented-seventh', sus2:'suspended-second', sus4:'suspended-fourth',
    '9':'dominant-ninth', maj9:'major-ninth', m9:'minor-ninth', '11':'dominant-11th',
    maj11:'major-11th', m11:'minor-11th', '13':'dominant-13th', maj13:'major-13th', m13:'minor-13th'
  }
  const degrees = { 1:0, 2:2, 3:4, 4:5, 5:7, 6:9, 7:10, 9:14, 11:17, 13:21 }

  function parseChord(name) {
    if (typeof name !== 'string' || name.length > 64) return null
    name = name.trim()
    if (/^N\.?C\.?$/i.test(name)) return { name:'N.C.', root:null, bass:null, intervals:[], pcs:[], quality:'none' }
    const raw = name.replaceAll('♭','b').replaceAll('♯','#').replaceAll('−','-')
      .replace(/[∆Δ△](?!\d)/g,'maj7').replace(/[∆Δ△]/g,'maj')
      .replaceAll('°','dim').replace(/ø7?/g,'m7b5').replace(/[\s,]/g,'')
    const m = /^([A-Ga-g][#b]?)(.*?)(?:\/([A-Ga-g][#b]?))?$/.exec(raw)
    if (!m || !/^[^()]*(?:\([^()]+\)[^()]*)*$/.test(m[2])) return null
    const spelling = s => s[0].toUpperCase() + s.slice(1)
    const tonic = spelling(m[1]), slash = m[3] ? spelling(m[3]) : ''
    const suffix = m[2].replace(/[()]/g,'').replace(/^(-|minor|min)/i,'m').replace(/^M(?![a-zA-Z])/,'maj')
      .replace(/^\+/,'aug').replace(/^o(?=7|$)/,'dim').replace(/^m(?:maj|M)(?=7|9)/i,'mMaj')
      .replace(/^maj(or)?/i,'maj').replace(/^maj$/,'').replace(/^69/,'6/9').replace(/sus$/,'sus4')
    const parts = /^(mMaj|maj|m|dim|aug)?(6\/9|13|11|9|7|6|5)?(sus[24])?(.*)$/.exec(suffix)
    const [, type, extent, sus, mods] = parts
    if (sus && type || type === 'mMaj' && !['7','9'].includes(extent) ||
        type && extent === '5' || type === 'dim' && extent && extent !== '7') return null
    const quality = sus || type || (extent === '5' ? 'power' : 'major')
    const tones = new Map([[1,0]])
    if (sus) tones.set(+sus[3], degrees[+sus[3]])
    else if (extent !== '5') tones.set(3,['m','mMaj','dim'].includes(type) ? 3 : 4)
    tones.set(5, type === 'dim' ? 6 : type === 'aug' ? 8 : 7)
    if (extent === '6' || extent === '6/9') tones.set(6,9)
    if (extent === '6/9') tones.set(9,14)
    if (+extent >= 7) tones.set(7, type === 'dim' ? 9 : ['maj','mMaj'].includes(type) ? 11 : 10)
    for (const d of [9,11,13]) if (+extent >= d && !(sus && d === 11)) tones.set(d,degrees[d])
    const alterations = []
    if (mods === 'alt') {
      if (type || +extent !== 7 || sus) return null
      tones.set(5,8); tones.set(9,13)
    } else {
      let rest = mods
      while (rest) {
        const match = /^(add|no|omit)?([b#]?)(13|11|9|[1-7])/.exec(rest)
        if (!match || !match[1] && !match[2] || alterations.length>=7) return null
        const d = +match[3], alter = match[2] === 'b' ? -1 : match[2] === '#' ? 1 : 0
        if (alterations.some(a=>a.d===d)) return null
        if (['no','omit'].includes(match[1])) tones.delete(d)
        else tones.set(d,degrees[d] + alter)
        alterations.push({ d, alter, mode:match[1] || 'alter' })
        rest = rest.slice(match[0].length)
      }
    }
    const root = pitch(tonic)
    const intervals = [...tones.values()].sort((a,b) => a-b)
    const pcs = [...new Set(intervals.map(x => pc(root+x)))]
    if (pcs.length < 2) return null
    const guides = [3,7,6,4,2].filter(d => tones.has(d)).map(d => pc(root+tones.get(d)))
    if (tones.has(5) && tones.get(5) !== 7) guides.push(pc(root + tones.get(5)))
    // Give the explicitly requested tensions priority over implied lower
    // extensions (e.g. make the 13 audible even when the 9 is available).
    const specific = new Set(alterations.map(a=>a.d))
    const colors = [13,11,9].filter(d => tones.has(d) && (specific.has(d) ||
      !specific.size && (d===+extent || d===9 && (extent==='6/9' || mods==='alt')))).map(d => pc(root+tones.get(d)))
    return { name, root, bass:slash ? pitch(slash) : root, intervals, pcs, quality, guides, colors,
      tonic, slash, suffix, extent, alterations, basic:suffix.slice(0,suffix.length-mods.length) }
  }

  // Standard kinds and degrees round-trip as structured MusicXML. For
  // composite jazz symbols retain the exact suffix as the 'other' label.
  function xmlChord(name) {
    const chord = parseChord(name)
    const escape = text => String(text).replace(/[\u0000-\u001f]/g,'').replaceAll('&','&amp;')
      .replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
    function note(tag,s) {
      const alt = s.length === 2 ? '<'+tag+'-alter>'+(s[1] === 'b' ? -1 : 1)+'</'+tag+'-alter>' : ''
      return '<'+tag+'><'+tag+'-step>'+s[0]+'</'+tag+'-step>'+alt+'</'+tag+'>'
    }
    if (!chord) return '<harmony><function>'+escape(name)+'</function><kind>other</kind></harmony>'
    if (chord.root === null) return '<harmony>'+note('root','C')+'<kind text="N.C.">none</kind></harmony>'
    const { suffix, basic, alterations, tonic, slash } = chord
    const exact = kinds[suffix]
    const compound = !exact && (kinds[basic] == null || alterations.length === 0 ||
      alterations.some(a => a.mode !== 'add' && a.mode !== 'alter'))
    const kind = exact || (compound ? 'other' : kinds[basic])
    const label = compound ? ' text="'+escape(suffix)+'"' : ''
    let out = '<harmony>'+note('root',tonic)+'<kind'+label+'>'+kind+'</kind>'
    if (slash) out += note('bass',slash)
    if (!exact && !compound) for (const {d,alter,mode} of alterations) {
      const implied = d <= 5 || (+chord.extent >= d)
      out += '<degree><degree-value>'+d+'</degree-value><degree-alter>'+alter+'</degree-alter>'+
        '<degree-type>'+(implied ? mode : 'add')+'</degree-type></degree>'
    }
    return out+'</harmony>'
  }

  function keyContext(key) {
    const m = /^([A-Ga-g][b#]?)(m|min|minor)?$/.exec(String(key || 'C').replaceAll(' ',''))
    const tonic = m ? pitch(m[1]) : 0, minor = !!m?.[2]
    const useSharp = m?.[1].includes('#') || !m?.[1].includes('b') && [2,4,7,9,11].includes(pc(tonic+(minor ? 3 : 0)))
    const names = useSharp ? sharp : flat
    const major = pc(tonic+(minor ? 3 : 0))
    const family = [0,2,4,5,7,9,11].map((offset,i) =>
      parseChord(names[pc(major+offset)] + ['maj7','m7','m7','maj7','7','m7','m7b5'][i]))
    if (minor) family.push(parseChord(names[pc(tonic+7)]+'7'))
    return { tonic, family, name:n => names[pc(n)] }
  }

  function active(notes, start, end) {
    return notes.filter(n => n.at < end-eps && n.at+n.dur > start+eps)
  }
  function best(items, cost) {
    let low = Infinity, winner
    for (const item of items) {
      const value = cost(item)
      if (value < low) { low = value; winner = item }
    }
    return winner
  }
  function melodyCost(chord, notes, start, end) {
    let cost = 0
    for (const n of notes) {
      const weight = Math.min(n.at+n.dur,end) - Math.max(n.at,start)
      const d = pc(n.midi-chord.root)
      // The ninth and thirteenth are mild extensions. A sustained flat
      // ninth or fourth against the third usually needs another voicing.
      const amount = chord.pcs.includes(pc(n.midi)) ? 0 :
        d === 2 || d === 9 ? .45 : d === 5 && chord.quality === 'm' ? .6 :
        d === 1 || d === 5 || d === 8 ? 3.5 : 2.5
      cost += amount * weight * (Math.abs(start-n.at)<eps ? 1.5 : 1)
    }
    return cost / Math.max(.25,end-start)
  }
  function timeline(score, notes, key, warnings) {
    const bar = score.barBeats || 4
    const source = (score.chords || []).map(c => ({...c})).sort((a,b)=>a.at-b.at)
    const inferred = !source.length
    if (inferred) {
      warnings.add('Cifrado estimado por compás. Revísalo y corrige la base antes de exportar.')
      for (let at=0; at < score.beats-eps; at += !at && score.pickup || bar) {
        source.push({at})
        if (source.length>8192) throw Error('Elige una partitura más corta.')
      }
    }
    const result = []
    let j = 0
    for (let i=0; i<source.length; i++) {
      const c=source[i], at=c.at, stop=source[i+1]?.at ?? score.beats
      if (!Number.isFinite(at) || at<0 || at>=score.beats || !Number.isFinite(stop) || stop<=at ||
          c.dur != null && (!Number.isFinite(c.dur) || c.dur<=0)) throw Error('Revisa las posiciones y duraciones del cifrado.')
      const end = c.dur == null ? stop : Math.min(stop,at+c.dur)
      while (j < notes.length && notes[j].at+notes[j].dur<=at+eps) j++
      const melody=[]
      for (let k=j; k<notes.length && notes[k].at<end-eps; k++) if (notes[k].at+notes[k].dur>at+eps) melody.push(notes[k])
      const previous=result.at(-1)?.chord
      let chord
      if (inferred) {
        chord = melody.length ? best(key.family, a => melodyCost(a,melody,at,end) +
          (a.root===key.tonic ? -.21 : 0) + (previous?.root===a.root ? .11 : 0) +
          (pc(previous?.root-a.root)===7 ? -.12 : 0)) : parseChord('N.C.')
      } else {
        chord = parseChord(c.name)
        if (!chord) {
          warnings.add('Hay cifrados sin reconocer. Corrige esos tramos en la base para oír el acompañamiento.')
          chord = { ...parseChord('N.C.'), name:String(c.name || '?').slice(0,64) }
        }
      }
      result.push({ at, dur:end-at, chord, melody })
    }
    return result
  }

  function gestures(slot, next, style, key, previousBass) {
    const {at, dur, chord:c, melody} = slot
    const one = chord => [{at, dur, chord, melody}]
    if (style === 'base' || c.root === null) return one(c)
    const split = (a,b,t) => [
      {at, dur:t, chord:a, melody:active(melody,at,at+t)},
      {at:at+t, dur:dur-t, chord:b, melody:active(melody,at+t,at+dur)}
    ]
    const paint = suffix => parseChord(c.tonic+suffix+(c.slash ? '/'+c.slash : ''))
    const over = (a,b) => parseChord(a.tonic+a.suffix+(b===a.root ? '' : '/'+key.name(b))) || a
    const color = (chords,t=0,end=dur) => {
      const notes = active(melody,at+t,at+end)
      return best(chords,a => melodyCost(a,notes,at+t,at+end))
    }
    const third = c.pcs.includes(pc(c.root+4))
    const dominant = third && c.pcs.includes(pc(c.root+10))
    const minor = c.quality === 'm'
    const plain = !c.alterations.length && ['major','maj','m'].includes(c.quality) && c.suffix !== '7alt'
    let rich = plain ? color([paint(minor ? 'm9' : dominant ? '9' : 'maj9'),c]) : c
    if (style==='sintesis' && plain && c.root===key.tonic && !dominant) {
      rich = color([paint(minor ? 'm11' : '6/9'),rich])
    }
    const target = next && Math.abs(at+dur-next.at)<eps && next.chord.root!==null ? next.chord : null
    const room = dur >= 1 || !target && previousBass==null && dur>=.5
    const step = dur>=3 ? 1 : dur/2
    if (style === 'bajo') {
      const start = previousBass ?? c.bass
      const dist = (a,b) => Math.min(pc(a-b),pc(b-a))
      const inversions = c.pcs.filter(p => p!==c.bass && !c.colors.includes(p))
      if (!inversions.length) return one(rich)
      const b = best(inversions,p => dist(p,start)+ (p===start ? 5 : 0) +
        (target ? dist(p,target.bass)*.6 : 0) + (c.guides.includes(p) ? -.5 : 0))
      const moving = over(rich,b)
      return room ? split(rich,moving,dur/2) : one(moving)
    }
    if (style === 'pedal') {
      const upper = plain ? color([paint(minor ? 'm11' : dominant ? '13' : '6/9'),rich]) : rich
      const resting = over(upper,key.tonic)
      if (room && c.root===key.tonic) {
        const options = key.family.filter(a=>[2,5,7,10].includes(pc(a.root-key.tonic)))
        return split(over(color(options,0,dur/2),key.tonic),resting,dur/2)
      }
      return one(resting)
    }
    if (style === 'suspensiones') {
      const sus = color([paint(dominant ? '9sus4' : 'sus4add9'),paint('sus2')],0,dur/2)
      return room ? split(sus,rich,dur/2) : one(sus)
    }
    if (style === 'cuartas') {
      // Each of these sets admits a stack of two perfect fourths, even
      // when the original chord was a diminished triad or a power chord.
      const dim = c.quality==='dim' || minor && c.pcs.includes(pc(c.root+6))
      const b9 = c.pcs.includes(pc(c.root+1))
      const stack = dim ? 'm11b5' : minor || c.quality==='mMaj' ? 'm11' :
        dominant ? (b9 ? '7sus4b9' : '13sus4') : third ? '6/9' : 'sus4add9'
      return one(paint(c.suffix===stack ? '9sus4' : stack))
    }

    // Lead into the next bass or borrow time from an isolated chord.
    if (!target && previousBass!=null) return one(rich)
    const arrival = target || c
    const approach = (interval,suffix) => parseChord(key.name(arrival.bass+interval)+suffix)
    const down = approach(1,'9'), up = approach(-1,'m9')
    // Spell the leading tone as an ascending step (C# into D, not Db).
    const naturalTarget = (arrival.slash || arrival.tonic).length===1
    const leading = parseChord((naturalTarget ? sharp[pc(arrival.bass-1)] : key.name(arrival.bass-1))+'dim7')
    const from = target ? dur-step : 0, to = target ? dur : step
    let link
    if (style === 'disminuidos') link = leading
    else if (style === 'cromatico') link = color([down,up],from,to)
    else {
      const v = approach(7,'13')
      // For a single held chord the suspended or altered dominant is
      // distinguishable from both of the chromatic passing treatments.
      const options = [v,approach(7,'9sus4'),approach(7,'7b9'),approach(7,'7#9')]
      if (target) options.push(leading,down)
      link = color(options,from,to)
      if (link===v && c.root===v.root && dominant && target && room) {
        return split(paint('9sus4'),link,from)
      }
    }
    if (!room) return one(link)
    return target ? split(rich,link,from) : split(link,rich,step)
  }

  const clash = (x,y) => Math.abs(x-y)===1 || Math.abs(x-y)===13
  // Optimize bass registers over each entire phrase. Looking ahead avoids
  // jumping a seventh down just as the leading tone should rise by a step.
  function bassLine(slots,style) {
    const costs = []
    for (const {chord,melody} of slots) {
      const cells = [], prev = costs.at(-1)
      if (chord.root!==null) {
        for (let pitch=26; pitch<=50; pitch++) if (pc(pitch)===chord.bass) {
          let loss = Math.abs(pitch-38)*.33 + Math.max(0,pitch-45)*2 +
            (melody.some(n=>clash(n.midi,pitch)) ? 100 : 0)
          for (const guide of chord.guides) {
            if (guide===chord.bass) continue
            const first=Math.max(46,pitch+7)
            let available=false
            for (let p=first+pc(guide-first);p<=76;p+=12) {
              if (!clash(p,pitch) && !melody.some(n=>clash(n.midi,p))) available=true
            }
            if (!available) loss += 12
          }
          const move = p => {
            const diff = Math.abs(p.pitch-pitch)
            return p.cost + (style==='pedal' && diff ? Infinity : diff + Math.max(0,diff-6)*4)
          }
          const before = prev?.length ? best(prev,move) : null
          if (!prev?.length || before) cells.push({pitch, cost:loss+(before ? move(before) : 0), before})
        }
      }
      costs.push(cells)
    }
    const result = []
    let last
    for (let i=costs.length-1;i>=0;i--) {
      last = last?.before || best(costs[i],p=>p.cost)
      result[i] = last?.pitch ?? null
    }
    return result
  }

  function play(slot, bass, style, previous, warnings) {
    const {at,dur,melody,chord:c} = slot
    const name = c.name
    if (c.root===null) return {at,dur,name,bass:null,voicing:[]}
    const line = [...new Set(melody.map(n=>n.midi))]
    const nearest = (p,voices) => Math.min(...voices.map(q=>Math.abs(p-q)))
    const safe = []
    for (let p=Math.max(46,bass+7); p<=76; p++) {
      if (c.pcs.includes(pc(p)) && !clash(p,bass) && !line.some(q=>clash(p,q))) safe.push(p)
    }
    const last = previous?.voicing || []
    const quartal = style==='cuartas'
    const low = Math.min(...line)
    const wasSus = style==='suspensiones' && previous && parseChord(previous.name)
    const resolve = wasSus?.root===c.root && wasSus.quality==='sus4' &&
      last.find(p=>pc(p-c.root)===5)
    let voicing=[], cost=Infinity
    function visit(voices,start,penalty) {
      if (voices.length) {
        const classes=voices.map(pc)
        const target = c.colors.length>1 ? 4 : 3
        let loss = penalty + Math.abs(voices.length-target)*4 + (voices.length<2 ? 6 : 0)
        for (const p of c.guides) if (!classes.includes(p) && p!==pc(bass)) loss += quartal ? 2.5 : 7
        for (const p of c.colors) if (!classes.includes(p)) {
          loss += quartal ? 1 : line.some(n=>pc(n)===p) ? 2 : 5
        }
        if (c.bass!==c.root && !classes.includes(c.root)) loss += 3
        if (resolve && !voices.includes(resolve-(c.quality==='m' ? 2 : 1))) loss += 4
        if (last.length) for (const p of last) loss += nearest(p,voices)*.29
        if (loss<cost) { cost=loss; voicing=voices.slice() }
      }
      if (voices.length>=4) return
      for (let i=start;i<safe.length;i++) {
        const p=safe[i], gap=p-voices.at(-1)
        if (p-voices[0]>=12) break
        if (gap<2 || gap<3 && p<55) continue
        let add = Math.abs(p-58)*.13 + (p>low ? 2 : 0) + (line.includes(p) ? 4 : 0)
        if (last.length) add += nearest(p,last)*.36
        if (voices.length) add += quartal ? Math.min(4,Math.abs(gap-5)*3) : gap===2 ? .8 : gap>7 ? 1 : 0
        voices.push(p)
        visit(voices,i+1,penalty+add)
        voices.pop()
      }
    }
    visit([],0,0)
    if (voicing.length<2 || line.some(p=>clash(p,bass))) {
      warnings.add('Hay poco espacio entre la melodía y el acompañamiento. Revisa los acordes en el registro grave.')
    }
    return {at,dur,name,bass,voicing}
  }

  function arrange(score,style='base') {
    if (!styles.includes(style)) throw Error('Elige un tratamiento armónico válido.')
    if (!score || !Number.isFinite(score.beats) || score.beats<=0 ||
        score.barBeats!=null && (!Number.isFinite(score.barBeats) || score.barBeats<=0) ||
        score.pickup!=null && (!Number.isFinite(score.pickup) || score.pickup<0 || score.pickup>score.beats)) {
      throw Error('Revisa la duración de la partitura.')
    }
    const notes = [...(score.notes || [])].sort((a,b)=>a.at-b.at)
    if (notes.some(n=>!Number.isFinite(n.at) || n.at<0 || !Number.isFinite(n.dur) || n.dur<=0 ||
        !Number.isInteger(n.midi) || n.midi<0 || n.midi>127)) throw Error('Revisa la melodía de la partitura.')
    const warnings = new Set(), chords = []
    const key = keyContext(score.key)
    const slots = timeline(score,notes,key,warnings), parts=[]
    for (let i=0;i<slots.length;i++) {
      const prev=parts.at(-1)
      const bass=prev && Math.abs(prev.at+prev.dur-slots[i].at)<eps ? prev.chord.bass : null
      parts.push(...gestures(slots[i],slots[i+1],style,key,bass))
    }
    const basses=bassLine(parts,style)
    for (let i=0;i<parts.length;i++) {
      chords.push(play(parts[i],basses[i],style,chords.at(-1),warnings))
    }
    return { chords, warnings:[...warnings] }
  }

  const api = { arrange, parseChord, xmlChord }
  root.EizyHarmonyEngine = api
  if (typeof module==='object' && module.exports) module.exports=api
})(globalThis)
