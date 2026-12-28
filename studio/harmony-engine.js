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

  // One grammar for typed chords, PDF text and the OCR pass. Resolve the
  // slash bass independently so 6/9, 7/b9 and 6/9/E remain distinct.
  function chordSuffix(raw) {
    if (!/^[^()]*(?:\([^()]+\)[^()]*)*$/.test(raw)) return null
    // Natural tensions in parentheses after a numbered chord are
    // additions. Parenthesized qualities keep their original meaning.
    const suffix = raw.replace(/\(([^()]*)\)/g, (_, list, index) =>
      list.split(',').map(part => /\d/.test(raw[index-1] || '') && /^(9|11|13)$/.test(part)
        ? 'add'+part : part).join(''))
      .replace(/[∆Δ△▲▵](?!\d)/g,'maj7').replace(/[∆Δ△▲▵]/g,'maj')
      .replace(/[Øø∅](9|11|13)/g,'m$1b5').replace(/[Øø∅]7?/g,'m7b5')
      .replace(/°/g,'dim').replace(/^(?:-|minor|min|mi)/i,'m')
      .replace(/(?:maj(?:or)?|dim|aug|sus|alt|add|omit|no)/gi,s=>s.toLowerCase())
      .replace(/^ma(?=\d)/i,'maj').replace(/^M(?![a-zA-Z])/,'maj')
      .replace(/^dom(?:inant)?$/i,'7').replace(/^dom(?:inant)?(?=\d)/i,'')
      .replace(/^\+/,'aug').replace(/^o(?=7|$)/,'dim').replace(/^7\+$/,'maj7')
      .replace(/^alt$/,'7alt')
      .replace(/,/g,'').replace(/([79])\/(?=9|11|13)/g,'$1add')
      .replace(/\/(?=[b#][159])/g,'').replace(/^69/,'6/9')
      .replace(/-(?=5|9|11|13)/g,'b').replace(/\+(?=5|9|11|13)/g,'#')
      .replace(/^m(?:maj(?:or)?|M)(?=7|9|11|13)/,'mMaj')
      .replace(/^major/,'maj').replace(/^maj$/,'')
      .replace(/^aug(?:maj|M)(7|9|11|13)/,'maj$1#5')
      .replace(/^sus(7|9|11|13)/,'$1sus4').replace(/sus(?![24])/g,'sus4')
      .replace(/^(7|9|11|13)((?:[#b](?:5|9|11|13))+)(sus[24])$/,'$1$3$2')
      .replace(/^([b#])/,'add$1')
    return suffix
  }

  function parseChord(name) {
    if (typeof name !== 'string' || name.length > 64) return null
    name = name.trim()
    const raw = name.normalize('NFKC').replace(/♭/g,'b').replace(/♯/g,'#')
      .replace(/[♮\s]/g,'').replace(/[‐‑‒–—−]/g,'-').replace(/[⁄∕]/g,'/')
      .replace(/^\(([^()]+)\)$/,'$1')
    if (/^N\.?C\.?$/i.test(raw)) return { name:'N.C.', root:null, bass:null, intervals:[], pcs:[], quality:'none' }
    const m = /^([A-Ga-g][#b]?)(.*?)(?:\/([A-Ga-g][#b]?))?$/.exec(raw)
    if (!m) return null
    const spelling = s => s[0].toUpperCase() + s.slice(1)
    const tonic = spelling(m[1]), slash = m[3] ? spelling(m[3]) : ''
    const suffix = chordSuffix(m[2])
    if (suffix === null) return null
    const parts = /^(mMaj|maj|m|dim|aug)?(6\/9|13|11|9|7|6|5)?(sus[24])?(.*)$/.exec(suffix)
    const [, type, extent, sus, mods] = parts
    if (sus && type && type !== 'maj' || type === 'mMaj' && !['7','9','11','13'].includes(extent) ||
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
    const alterations = [], split = []
    if (mods === 'alt') {
      if (type || +extent !== 7 || sus) return null
      tones.set(5,8); tones.set(9,13)
    } else {
      let rest = mods
      while (rest) {
        const match = /^(add|no|omit)?([b#]?)(13|11|9|[1-7])/.exec(rest)
        if (!match || !match[1] && !match[2] || alterations.length>=7) return null
        const d = +match[3], alter = match[2] === 'b' ? -1 : match[2] === '#' ? 1 : 0
        const same = alterations.find(a => a.d === d)
        if (same) {
          // A dominant can explicitly carry both b9 and #9. Keep both
          // pitches without silently replacing the first alteration.
          if (!alter || same.alter !== -alter || !tones.has(d) || split.some(([k])=>k===d) ||
              ['no','omit'].includes(match[1])) return null
          split.push([d, degrees[d] + alter])
        } else if (['no','omit'].includes(match[1])) tones.delete(d)
        else tones.set(d,degrees[d] + alter)
        alterations.push({ d, alter, mode:match[1] || 'alter' })
        rest = rest.slice(match[0].length)
      }
    }
    const root = pitch(tonic)
    const entries = [...tones, ...split]
    const intervals = entries.map(([,v])=>v).sort((a,b) => a-b)
    const pcs = [...new Set(intervals.map(x => pc(root+x)))]
    if (pcs.length < 2) return null
    const guides = [3,7,6,4,2].filter(d => tones.has(d)).map(d => pc(root+tones.get(d)))
    if (tones.has(5) && tones.get(5) !== 7) guides.push(pc(root + tones.get(5)))
    // Give the explicitly requested tensions priority over implied lower
    // extensions (e.g. make the 13 audible even when the 9 is available).
    const specific = new Set(alterations.map(a=>a.d))
    const colors = [13,11,9].filter(d => tones.has(d) && (specific.has(d) ||
      !specific.size && (d===+extent || d===9 && (extent==='6/9' || mods==='alt')))).map(d => pc(root+tones.get(d)))
    for (const [d,v] of split) (d >= 9 ? colors : guides).push(pc(root+v))
    return { name, root, bass:slash ? pitch(slash) : root, intervals, pcs, quality, guides, colors,
      tonic, slash, suffix, extent, alterations, degrees:entries, basic:suffix.slice(0,suffix.length-mods.length) }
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
      return best(chords,a => {
        // 13th symbols imply an 11th in the parser. A held natural 4th
        // should favor a real suspension over the unsuspended third.
        const suspended = a.quality==='sus4' || a.quality==='sus2'
        let tension = 0
        for (const n of notes) {
          const d = pc(n.midi-a.root)
          const overlap = Math.min(at+end,n.at+n.dur)-Math.max(at+t,n.at)
          if (!suspended && d===5 && a.pcs.includes(pc(a.root+4))) tension+=overlap*1.4
          if (d===7 && a.pcs.includes(pc(a.root+8))) tension+=overlap*.55
        }
        return melodyCost(a,notes,at+t,at+end) + tension/Math.max(.25,end-t)
      })
    }
    const dominant = c.pcs.includes(pc(c.root+4)) && c.pcs.includes(pc(c.root+10))
    const minor = c.quality === 'm'
    const plain = !c.alterations.length && ['major','maj','m'].includes(c.quality) && c.suffix !== '7alt'
    const target = next && Math.abs(at+dur-next.at)<eps && next.chord.root!==null ? next.chord : null
    const room = dur >= 1 || !target && previousBass==null && dur>=.5
    const step = dur>=3 ? 1 : dur/2
    const midpoint = dur/2
    const palette = (suffixes,t=0,end=dur) => color(suffixes.map(paint),t,end)
    const minorTarget = target?.quality==='m' || target?.quality==='mMaj'
    // Retain explicit alterations in the opening color. For plain chords,
    // the melody decides between natural, Lydian and altered extensions.
    const dominantColors = minorTarget ? ['7b9b13','7#9b13','13b9','13','9sus4'] :
      ['13','13#11','7b9b13','7#9b13','13sus4']
    const enrich = (t=0,end=dur) => {
      if (!plain) return c
      if (dominant) return palette(dominantColors,t,end)
      if (minor) return palette(c.extent==='6' ? ['m6/9','m11'] : ['m11','m9','m6/9'],t,end)
      const home = c.root===key.tonic || c.extent==='6'
      return palette(home ? ['6/9','maj9','maj9#11'] : ['maj9#11','maj9','6/9'],t,end)
    }
    const rich = enrich()
    if (style === 'bajo') {
      if (!target && previousBass!=null && c.root===key.tonic) return one(rich)
      // Extend a bass path to the actual next inversion. A diatonic upper
      // structure can keep the lead stationary while the bass moves.
      const start = previousBass ?? c.bass
      const dist = (a,b) => Math.min(pc(a-b),pc(b-a))
      const end = target?.bass ?? c.bass
      const suffix = minor ? 'm9' : dominant ? '13' : 'maj9'
      const options = c.pcs.filter(p=>p!==c.bass && !c.colors.includes(p))
        .map(p=>over(plain ? paint(suffix) : rich,p))
      if (plain && target) {
        for (const a of key.family) {
          if (a.root===c.root || a.root===target.root || a.suffix==='m7b5') continue
          const upper = parseChord(a.tonic+(a.quality==='m' ? 'm9' : a.quality==='maj' ? 'maj9' : '13'))
          for (const p of a.pcs) if (p!==c.bass && p!==end && dist(p,c.bass)<=3 &&
              dist(p,end)<=3 && a.pcs.some(q=>c.pcs.includes(q))) options.push(over(upper,p))
        }
      }
      if (!options.length) return one(rich)
      const time = room ? at+midpoint : at
      const notes=active(melody,time,at+dur)
      const moving=best(options,a => dist(a.bass,room?c.bass:start)*.8 +
        dist(a.bass,end) + (a.bass===end && target ? 3 : 0) +
        (a.root===c.root ? 0 : .5) + melodyCost(a,notes,time,at+dur)*3)
      return room ? split(enrich(0,midpoint),moving,midpoint) : one(moving)
    }
    if (style === 'pedal') {
      // Contrasting upper structures above one pedal: diatonic, borrowed
      // from parallel minor, or a major triad a tone above the pedal.
      const pedal = a => over(a,key.tonic)
      const colours = [[7,'add9'],[2,''],[3,'maj7'],[5,'m6'],[9,'m7'],[10,'maj7'],[2,'m7']]
        .map(([d,s])=>pedal(parseChord(key.name(key.tonic+d)+s)))
      const upper = color(colours.filter(a=>a.root!==rich.root),0,room ? midpoint : dur)
      return room ? split(upper,pedal(enrich(midpoint)),midpoint) : one(upper)
    }
    if (style === 'suspensiones') {
      const sus = palette(dominant ? ['13sus4','9sus4','7sus4b9'] :
        minor ? ['9sus4','sus4add9','sus2'] : ['sus4add9','sus2'],0,midpoint)
      return room ? split(sus,enrich(midpoint),midpoint) : one(sus)
    }
    if (style === 'cuartas') {
      // An adjacent plane can follow a new accented note in a long span.
      const dim = c.quality==='dim' || minor && c.pcs.includes(pc(c.root+6))
      const base = paint(dim ? 'm11b5' : minor || c.quality==='mMaj' ? 'm11' :
        dominant ? '13sus4' : c.pcs.includes(pc(c.root+4)) ? '6/9' : 'sus4add9')
      if (dur<3 || !melody.some(n=>n.at>=at+midpoint && n.at<at+dur)) return one(base)
      const planes = [-2,2,5,-5].map(d=>parseChord(key.name(c.root+d)+'m11'))
      if (!target && c.root===key.tonic) return split(color(planes,0,midpoint),base,midpoint)
      return split(base,color(planes,midpoint),midpoint)
    }

    const arrival = target || c
    // Spell the leading tone as an ascending step (C# into D, not Db).
    const naturalTarget = (arrival.slash || arrival.tonic).length===1
    const approach = (interval,suffix) => {
      const root = arrival.bass + interval
      const spelling = naturalTarget && interval===1 ? flat[pc(root)] :
        naturalTarget && interval===-1 ? sharp[pc(root)] : key.name(root)
      return parseChord(spelling+suffix)
    }
    const leading = approach(-1,'dim7')
    const from = target ? dur-step : 0, to = target ? dur : step
    if (style === 'disminuidos') {
      // Major/minor sixth blocks alternate with a leading diminished
      // seventh. In a static harmony, move the block under passing tones.
      const block = plain && !dominant ? paint(minor ? 'm6' : '6') : rich
      if (target) {
        if (!room) return one(leading)
        // In a longer block phrase move the diminished attack to the last
        // accented melody onset, retaining at least half a beat to resolve.
        const pickup = melody.filter(n=>n.at>=at+midpoint && n.at<=at+dur-.5).at(-1)
        return split(block,leading,pickup ? pickup.at-at : from)
      }
      if (previousBass==null) return room ? split(leading,block,step) : one(block)
      return one(block)
    }
    if (!target && previousBass!=null) return one(rich)
    const tritone = [approach(1,'13#11'),approach(1,'9'),approach(1,'7#9b13')]
    if (style === 'cromatico') {
      const link = color([...tritone,approach(-1,'m9'),approach(-1,'maj9#11')],from,to)
      if (!room) return one(link)
      return target ? split(enrich(0,from),link,from) : split(link,enrich(step),step)
    }

    // Secondary ii–V, minor iiø–V and a backdoor dominant. Use a
    // tritone sub when it accommodates the melodic resolution better.
    const options = dominantColors.map(s=>approach(7,s))
    if (target) options.push(approach(-2,'13#11'),...tritone)
    const link = color(options,from,to)
    if (!room) return one(link)
    if (!target) return split(link,enrich(step),step)
    if (dur>=4 && !dominant) {
      const ii = pc(link.root-arrival.bass)===10 ? approach(5,'m6/9') :
        pc(link.root-arrival.bass)===1 ? approach(8,'m9') : approach(2,minorTarget?'m11b5':'m11')
      const prep=from-1
      const chain = split(enrich(0,prep),ii,prep)
      chain[1].dur=1
      chain[1].melody=active(melody,at+prep,at+from)
      chain.push({at:at+from,dur:step,chord:link,melody:active(melody,at+from,at+dur)})
      return chain
    }
    return split(dominant ? palette(['13sus4','9sus4','7sus4b9'],0,from) : enrich(0,from),link,from)
  }

  const clash = (x,y) => Math.abs(x-y)===1 || Math.abs(x-y)===13
  // Optimize bass registers over each entire phrase. Looking ahead avoids
  // jumping a seventh down just as the leading tone should rise by a step.
  function bassLine(slots,style) {
    const costs = []
    for (const {chord,melody} of slots) {
      const cells = [], prev = costs.at(-1)
      if (chord.root!==null) {
        for (let pitch=style==='base' ? 26 : 24; pitch<=50; pitch++) if (pc(pitch)===chord.bass) {
          let loss = Math.abs(pitch-38)*.33 + Math.max(0,pitch-45)*2 +
            (style==='base' ? 0 : Math.max(0,29-pitch)*.65) +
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
            return p.cost + (style==='pedal' && diff ? Infinity :
              diff + Math.max(0,diff-6)*4 + (style!=='base' && diff>7 ? 16 : 0))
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

  // Preserve the reference take independently of register preferences.
  function playBase(slot, bass, previous, warnings) {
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
    const low = Math.min(...line)
    let voicing=[], cost=Infinity
    function visit(voices,start,penalty) {
      if (voices.length) {
        const classes=voices.map(pc)
        const target = c.colors.length>1 ? 4 : 3
        let loss = penalty + Math.abs(voices.length-target)*4 + (voices.length<2 ? 6 : 0)
        for (const p of c.guides) if (!classes.includes(p) && p!==pc(bass)) loss += 7
        for (const p of c.colors) if (!classes.includes(p)) {
          loss += line.some(n=>pc(n)===p) ? 2 : 5
        }
        if (c.bass!==c.root && !classes.includes(c.root)) loss += 3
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
        if (voices.length) add += gap===2 ? .8 : gap>7 ? 1 : 0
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

  // Rank playable hands first, then optimize *across* each phrase. In
  // particular a cheap inversion now needn't cause an octave jump later.
  function candidates(slot,bass,style) {
    const c = slot.chord
    const line = [...new Set(slot.melody.map(n=>n.midi))]
    const low = Math.min(...line), quartal = style==='cuartas'
    const pitches = []
    for (let p=Math.max(46,bass+7);p<=76;p++) {
      if (c.extent==='13' && !c.suffix.includes('sus') && c.pcs.includes(pc(c.root+4)) && pc(p-c.root)===5) continue
      if (c.pcs.includes(pc(p)) && !clash(p,bass) && !line.some(n=>clash(p,n))) pitches.push(p)
    }
    const preferred = pitches.filter(p=>p<=low-3)
    // Preserve the sung register wherever two independent piano notes fit.
    // Very low transcriptions can instead use space above the soloist.
    const separated = pitches.filter(p=>!line.some(n=>Math.abs(p-n)<=2))
    const pair = notes=>notes.some((p,i)=>notes.slice(i+1).some(q=>q-p<12 && q-p>=(q<55?3:2)))
    const safe = pair(preferred) ? preferred : pair(separated) ? separated : pitches
    const colors = [...c.colors]
    // e.g. in a 13#11 keep the thirteenth as well as the explicit #11.
    if (+c.extent>=9) {
      const interval = degrees[c.extent]
      if (c.intervals.includes(interval)) colors.push(pc(c.root+interval))
    }
    const wants = [...new Set(colors)]
    const target = quartal ? 3 : Math.min(4,c.pcs.length-(c.bass===c.root && c.pcs.length>4 ? 1 : 0))
    const guideLoss = quartal ? 4.6 : 7.4
    const lead = new Set(line.map(pc)), options=[]
    function enumerate(hand,start,weight) {
      if (hand.length) {
        const played=hand.map(pc)
        let cost=weight + Math.abs(hand.length-target)*3.3 + (hand.length<2 ? 22 : 0)
        for (const q of c.guides) if (!played.includes(q) && q!==pc(bass)) {
          cost+=lead.has(q) ? guideLoss*.42 : guideLoss
        }
        for (const q of wants) if (!played.includes(q) && q!==pc(bass)) {
          cost+=quartal ? 1 : lead.has(q) ? 1.5 : 5.5
        }
        if (c.bass!==c.root && !played.includes(c.root)) cost+=4.5
        if (hand.length>=3 && hand.at(-1)-hand[0]<7) cost+=1.7
        if (style==='disminuidos' && Number.isFinite(low)) {
          // Keep the highest piano tone moving in the shadow of the solo.
          cost+=Math.abs(low-5-hand.at(-1))*.23
        }
        options.push({voicing:hand.slice(),cost})
      }
      if (hand.length===4) return
      for (let i=start;i<safe.length;i++) {
        const pitch=safe[i], gap=pitch-hand.at(-1)
        if (pitch-hand[0]>=12) break
        if (gap<2 || gap<3 && pitch<55) continue
        const q = pc(pitch)
        let loss = Math.abs(pitch-58)*.12 + Math.max(0,51-pitch)*.42
        if (pitch>=low) loss+=4
        if (line.includes(pitch)) loss+=8
        if (pitch-low===-2) loss+=3
        if (hand.length) loss+=quartal ? Math.min(8,Math.abs(gap-5)*4) : gap===2 ? 1.25 : gap>7 ? 1 : 0
        if (q===c.bass && c.pcs.length>3) loss+=1.65
        if (wants.includes(q)) loss+=Math.max(0,56-pitch)*.64
        if (c.pcs.includes(pc(c.root+4)) && q===pc(c.root+5)) loss+=4
        hand.push(pitch)
        enumerate(hand,i+1,weight+loss)
        hand.pop()
      }
    }
    enumerate([],0,0)
    if (!options.length) return [{voicing:[],cost:0}]
    // Keep a small, varied beam to bound time even on long MIDI takes.
    options.sort((a,b)=>a.cost-b.cost)
    if (quartal) {
      const stacks=options.filter(o=>o.voicing.length===3 &&
        o.voicing[1]-o.voicing[0]===5 && o.voicing[2]-o.voicing[1]===5)
      if (stacks.length) return stacks.slice(0,9)
    }
    const first = options.find(o=>o.voicing.length>=2)
    if (!first) return options.slice(0,1)
    return options.filter(o=>o.voicing.length>=2 && o.cost<=first.cost+13).slice(0,9)
  }

  // Order-preserving assignment. When a voice enters or leaves, try each
  // insertion rather than charging every higher voice for a fictitious leap.
  function motion(a,b) {
    if (!a.length || !b.length) return 0
    if (a.length>b.length) return motion(b,a)
    let loss=Infinity
    const extra=b.length-a.length
    for (let skip=0;skip<=(extra ? a.length : 0);skip++) {
      let value=0
      for (let i=0;i<a.length;i++) {
        const d=Math.abs(a[i]-b[i+(i>=skip?extra:0)])
        value+=d*.47 + Math.max(0,d-3)*.53 + Math.max(0,d-6)*1.4 - (d===0 ? .67 : 0)
      }
      loss=Math.min(loss,value)
    }
    return loss + Math.abs(a.at(-1)-b.at(-1))*.24 + extra*.7
  }

  function leadVoices(parts,basses,style,warnings,preferences) {
    const result=[], rank=typeof preferences?.rank==='function' ? preferences.rank : null
    let frontier=[],prior
    function finish() {
      let current=best(frontier,v=>v.cost)
      while (current) {
        result[current.index].voicing=current.voicing
        current=current.before
      }
      frontier=[]
    }
    for (const [i,slot] of parts.entries()) {
      const {at,dur,chord:c,melody}=slot,bass=basses[i]
      result.push({at,dur,bass,name:c.name,voicing:[]})
      if (c.root===null || prior && at>prior.at+prior.dur+eps) finish()
      const last=prior?.chord
      prior=slot
      if (c.root===null) continue
      let options=candidates(slot,bass,style)
      // A direct request for a different hand only affects this attack. Keep
      // the neighboring attacks as anchors, preserving the phrase around it.
      const edit=preferences?.edit
      if(edit && Array.isArray(edit.hands) && edit.hands.length===parts.length) {
        const priorHand=edit.hands[i]?.join(',')
        const alternatives=options.filter(o=>(o.voicing.join(',')!==priorHand)===(edit.index===i))
        if(alternatives.length)options=alternatives
      }
      if (options[0].voicing.length<2 || melody.some(n=>clash(n.midi,bass))) {
        warnings.add('Hay poco espacio entre la melodía y el acompañamiento. Revisa los acordes en el registro grave.')
      }
      const low=melody.length? Math.min(...melody.map(n=>n.midi)) : null
      const resolve = last?.root===c.root && last.quality==='sus4' && c.quality!=='sus4'
      const cadence = last && last.root!==null && pc(last.root-c.root)===7 &&
        last.pcs.includes(pc(last.root+4)) && last.pcs.includes(pc(last.root+10))
      const priorOptions=frontier.length ? frontier : [null]
      frontier=options.map(({voicing,cost})=>{
        let before=null, value=Infinity
        for (const prev of priorOptions) {
          const hand=prev?.voicing||[]
          let loss=(prev?.cost||0) + motion(hand,voicing)*(style==='cuartas' ? .36 : 1)
          if (style==='cuartas' && last && last.root!==c.root &&
              hand.length===voicing.length && hand.every((n,i)=>voicing[i]===n)) loss+=5
          if (resolve) {
            const suspended=hand.find(p=>pc(p-last.root)===5)
            if (suspended && voicing.includes(suspended-(c.quality==='m'?2:1))) loss-=5.2
          }
          if (cadence) for (const pitch of hand) {
            if (pc(pitch-last.root)===4 && voicing.includes(pitch+1)) loss-=1.3
            if (pc(pitch-last.root)===10 && voicing.includes(pitch-(c.quality==='m'?2:1))) loss-=1.9
          }
          if (rank) {
            // The preference model may only choose among safe hands. Give
            // it copies so feedback cannot mutate the score or the search.
            const reward=rank(voicing.slice(),bass,low,hand.slice())
            if (Number.isFinite(reward)) loss-=Math.min(1,Math.max(-1,reward))*3.8
          }
          if (loss<value) {value=loss; before=prev}
        }
        return {voicing,cost:cost+value,index:i,before}
      })
    }
    finish()
    return result
  }

  function arrange(score,style='base',preferences) {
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
    if (style!=='base') {
      const arrangement=leadVoices(parts,basses,style,warnings,preferences)
      return { chords:arrangement, warnings:[...warnings] }
    }
    for (let i=0;i<parts.length;i++) {
      chords.push(playBase(parts[i],basses[i],chords.at(-1),warnings))
    }
    return { chords, warnings:[...warnings] }
  }

  const api = { arrange, parseChord, xmlChord }
  root.EizyHarmonyEngine = api
  if (typeof module==='object' && module.exports) module.exports=api
})(globalThis)
