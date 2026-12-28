/* The display and MusicXML share one grid in concert pitch. Times in the
   player remain unquantized. A beat is a quarter, even in compound meters. */
(function (root) {
  'use strict'
  const ticks = 480
  const tick = n => Math.round(n * ticks)
  const letters = 'CDEFGAB', solfege = ['Do','Re','Mi','Fa','Sol','La','Si']
  const escape = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
  const colors = ['#ff9ab6', '#d5b2fb', '#83dbc9']
  function pitch(m, key) {
    const sharp = /#|^(G|D|A|E|B)$|^(E|B)m$/.test(key)
    const step = (sharp ? 'CCDDEFFGGAAB' : 'CDDEEFGGAABB')[m % 12]
    const i = letters.indexOf(step), octave = Math.floor(m / 12) - 1
    const alter = m % 12 - [0,2,4,5,7,9,11][i]
    return { step, alter, octave, y: octave * 7 + i,
      label: solfege[i] + ['♭','','♯'][alter + 1] + octave }
  }
  // Prefer the actual chord degree. The third of A7 is C-sharp even
  // when the key normally uses flats. The flat ninth is B-flat.
  function chordPitch(m,key,name,bass=false) {
    const c=name && root.EizyHarmonyEngine?.parseChord(name)
    if (!c?.tonic) return pitch(m,key)
    const degree=c.degrees.find(([,interval])=>(c.root+interval)%12===m%12)
    const step=bass&&c.slash ? c.slash[0] : degree ? letters[(letters.indexOf(c.tonic[0])+degree[0]-1)%7] : null
    if (!step) return pitch(m,key)
    const i=letters.indexOf(step), natural=[0,2,4,5,7,9,11][i]
    const alter=(m+18-natural)%12-6
    if (Math.abs(alter)>1) return pitch(m,key)
    const octave=(m-natural-alter)/12-1
    return {step,alter,octave,y:octave*7+i,label:solfege[i]+['♭','','♯'][alter+1]+octave}
  }
  function lines(score, arrangement, shift) {
    const transpose = n => Math.min(127, n + shift)
    return [
      score.notes.map(n => ({ ...n, keys: [transpose(n.midi)] })),
      arrangement.chords.map(c => ({ ...c, keys: c.voicing.map(transpose) })),
      arrangement.chords.map(c => ({ ...c, keys: c.bass == null ? [] : [transpose(c.bass)] }))
    ]
  }
  const shapes = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd', '64th']
  function split(bar, start, end, keys, track, name) {
    let t = Math.max(bar.start, start)
    const stop = Math.min(bar.end, end)
    while (t < stop) {
      const len = stop - t
      let index = 0, size = 1920
      while (size > len && index < 6) { size /= 2; index++ }
      const triplet = [640,320,160,80,40].includes(len)
      if (triplet) index = Math.round(Math.log2(1280 / len))
      const dot = !triplet && len === size * 1.5
      // Keep irregular MIDI durations exact in the XML, including the residual
      // ticks. Do not expand a performance into dozens of microscopic ties.
      const odd = len % 30 !== 0 && !triplet
      const d = triplet || dot ? len : odd ? Math.min(1920, len) : Math.min(size, len)
      bar.parts[track].push({ at:t, d, keys, name, index, triplet, dot, odd, from:t > start, to:t + d < end })
      t += d
    }
  }
  function measures(score, arrangement, shift) {
    const bars = []
    let start = 0
    const last = tick(score.beats)
    while (start < last) {
      const end = Math.min(last, start + tick(!start && score.pickup || score.barBeats))
      if (end <= start || bars.length > 8192) throw Error('Reduce el número de compases.')
      bars.push({ start, end, parts:[[],[],[]], chords:[] })
      start = end
    }
    lines(score, arrangement, shift).forEach((track, index) => {
      let j = 0
      for (const bar of bars) {
        let cursor = bar.start
        while (j < track.length && cursor < bar.end) {
          const n = track[j], t = tick(n.at), end = tick(n.at + n.dur)
          if (t >= bar.end) break
          if (cursor < t) split(bar, cursor, t, [], index)
          if (index === 1 && t >= bar.start) bar.chords.push(n)
          if (end > cursor) split(bar, t, end, n.keys, index, n.name)
          cursor = Math.max(cursor, end)
          if (end <= bar.end) j++
        }
        if (cursor < bar.end) split(bar, cursor, bar.end, [], index)
      }
    })
    // Pick a clef per lane. An octave sign keeps very high or low lines
    // inside the staff area without changing the concert notes or playback.
    const register = [0,1,2].map(i => {
      const keys = bars.flatMap(b => b.parts[i].flatMap(n => n.keys))
      const bass = i===2 || (keys.length && keys.reduce((a,b)=>a+b,0)/keys.length<58)
      const center = bass ? 50 : 71
      const lo = Math.min(...keys), hi = Math.max(...keys)
      const shift = keys.length && (hi>center+16 || lo<center-18) ?
        Math.max(-3,Math.min(3,Math.round(((lo+hi)/2-center)/12))) : 0
      return { bass, shift, top:(bass?26:38)+shift*7 }
    })
    bars.forEach(b => { b.register=register })
    return bars
  }

  const line = (x,y,u,v,col,weight=1) => '<path d="M'+x+' '+y+'L'+u+' '+v+'" stroke="'+col+'" stroke-width="'+weight+'"/>'
  const svg = (w,h,inside) => '<svg aria-hidden="true" viewBox="0 0 '+w+' '+h+'" style="width:'+w+'px;height:'+h+'px">'+inside+'</svg>'
  const y0 = [55, 148, 237], height = 314
  function staffs(width) {
    return y0.map(y => [0,1,2,3,4].map(i => line(0,y+i*8,width,y+i*8,'#494951')).join('')).join('')
  }
  function clefs(meter, register) {
    const [upper, lower] = meter.split('/').map(Number)
    let s = staffs(56)
    for (const y of y0) {
      s += '<g transform="translate(6 '+y+')" fill="#cecdd8">'
      const {bass,shift} = register[y0.indexOf(y)]
      s += '<text x="0" y="'+(bass?8:24)+'" class="h-glyph">'+(bass?'&#xE062;':'&#xE050;')+'</text>'
      if (shift) s += '<text x="12" y="'+(shift>0?-14:56)+'" text-anchor="middle" font-size="10">'+(7*Math.abs(shift)+1)+'</text>'
      s += '<g font-family="serif" font-size="19" font-weight="bold" text-anchor="middle"><text x="39" y="15">'+upper+'</text><text x="39" y="31">'+lower+'</text></g></g>'
    }
    return svg(56,height,s)
  }
  function rest(x, y, i) {
    return '<text class="h-glyph" x="'+(x-4)+'" y="'+(y-(i ? 0 : 8))+'" fill="#92919f">&#'+(0xE4E3+i)+';</text>'
  }
  function notes(n, x, w, part, key, prev, register) {
    const top = y0[part], col = colors[part]
    if (!n.keys.length) return rest(x, top+16, n.index)
    const pitches = n.keys.map(m => chordPitch(m,key,n.name,part===2))
    const ys = pitches.map(p => top + (register.top - p.y)*4)
    const high = Math.min(...ys), low = Math.max(...ys)
    const up = (high+low)/2 > top+16
    let s = ''
    for (let y = top-8; y >= high; y-=8) s += line(x-8,y,x+8,y,col)
    for (let y = top+40; y <= low; y+=8) s += line(x-8,y,x+8,y,col)
    let lane = 0, lastY = Infinity, adjacent = false
    ys.forEach((y,i) => {
      const p = pitches[i]
      adjacent = Math.abs(y-ys[i-1]) <= 4 && !adjacent
      const dx = adjacent ? (up ? 8 : -8) : 0
      if ((prev.get(p.y) || 0) !== p.alter) {
        lane = Math.abs(lastY-y) < 18 ? lane+1 : 0
        s += '<text class="h-glyph" fill="'+col+'" x="'+(x-15-8*lane+Math.min(0,dx))+'" y="'+y+'">&#'+(0xE261+p.alter)+';</text>'
        lastY = y
      }
      prev.set(p.y,p.alter)
      s += '<ellipse transform="translate('+(x+dx)+' '+y+') rotate(-20)" rx="'+(n.index?4.3:5.1)+'" ry="3.2" stroke="'+col+'" stroke-width="1.6" fill="'+(n.index<2?'#131318':col)+'"/>'
      if (n.dot) s += '<circle cx="'+(x+dx+10)+'" cy="'+(y-2)+'" r="1.5" fill="'+col+'"/>'
      if (n.to) s += '<path d="M'+(x+4)+' '+(y+4)+'q'+(w*.42)+' 7 '+(w-9)+' 0" stroke="'+col+'" fill="none"/>'
    })
    if (n.index) {
      const sx = x+(up?4:-4), sy = up? high-24 : low+24
      s += line(sx,up?low:high,sx,sy,col,1.4)
      for (let i=2; i<n.index; i++) s += '<path fill="'+col+'" transform="translate('+sx+' '+(sy+(up?1:-1)*(i-2)*5)+') scale(1 '+(up?1:-1)+')" d="M0 0C1 6 12 8 7 18Q9 10 0 7Z"/>'
      if (n.triplet) s += '<text x="'+(x-3)+'" y="'+(sy+(up?-4:11))+'" fill="'+col+'" font-size="11">3</text>'
    }
    return s
  }
  function barSvg(bar, number, key, scale) {
    const width = (bar.end-bar.start)/ticks*scale
    let s = staffs(width) + '<text fill="#9797a8" x="7" y="15" font-size="11">'+number+'</text>'
    for (let i=0; i<width-1; i+=scale) s+=line(i,20,i,height,i?'#ffffff09':'#ffffff19')
    for (const y of y0) s+=line(0,y,0,y+32,'#8a8a97')
    bar.parts.forEach((track,i) => {
      const last = new Map()
      for (const n of track) {
        const w = scale*n.d/ticks
        s += notes(n,(n.at-bar.start)*scale/ticks+Math.min(20,w*.5),w,i,key,last,bar.register[i])
      }
    })
    return svg(width,height,s)
  }
  function keyboard(keys, key) {
    const center = keys.length ? (Math.max(...keys)+Math.min(...keys))/2 : 60
    let start = Math.max(0,Math.floor((center-18)/12)*12)
    if(keys.length && Math.min(...keys)<start) start=Math.floor(Math.min(...keys)/12)*12
    let white = '', black = '', x = 0
    const span=keys.length && Math.max(...keys)>=start+48 ? 60 : 48
    for (let i=start; i<start+span; i++) {
      const active = keys.indexOf(i)
      const on = active >= 0
      const dark = [1,3,6,8,10].includes(i%12)
      const col = on ? colors[active===0?2:1] : dark?'#191920':'#cecdd6'
      const rect = '<rect x="'+(dark?x-3:x)+'" width="'+(dark?6:9)+'" height="'+(dark?31:51)+'" rx="1.6" fill="'+col+'"><title>'+pitch(i,key).label+'</title></rect>'
      if (dark) black += rect
      else { white += rect; x+=10 }
    }
    return '<svg viewBox="0 0 '+(x-1)+' 51">'+white+black+'</svg>'
  }
  function xml(score, arrangement, options) {
    const bars = measures(score, arrangement, options.octave*12)
    const [upper,lower] = score.meter.split('/').map(Number)
    const names = ['Melodía', 'Piano · Voicings', 'Bajo']
    const parts = names.map((name,i) => '<score-part id="P'+(i+1)+'"><part-name>'+name+'</part-name></score-part>')
    const out = ['<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-title>',
      escape(score.title),'</work-title></work><part-list>', ...parts, '</part-list>']
    const minor = score.key.endsWith('m')
    const fifths = (minor ? 'Abm Ebm Bbm Fm Cm Gm Dm Am Em Bm F#m C#m G#m D#m A#m' :
      'Cb Gb Db Ab Eb Bb F C G D A E B F# C#').split(' ').indexOf(score.key) - 7
    for (let i = 0; i < 3; i++) {
      out.push('<part id="P'+(i+1)+'">')
      bars.forEach((bar,j) => {
        const pickup = !j && score.pickup
        out.push('<measure number="'+(j+(score.pickup?0:1))+'"'+(pickup?' implicit="yes"':'')+'>')
        if (!j) {
          out.push('<attributes><divisions>480</divisions><key><fifths>'+Math.max(-7,fifths)+'</fifths><mode>'+
            (minor?'minor':'major')+'</mode></key><time><beats>'+upper+'</beats><beat-type>'+lower+'</beat-type></time><clef>',
            i===2?'<sign>F</sign><line>4</line>':'<sign>G</sign><line>2</line>', '</clef></attributes>')
          if (!i) out.push('<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>'+
            options.bpm+'</per-minute></metronome></direction-type><sound tempo="'+options.bpm+'"/></direction>')
        }
        if (!i) for (const c of bar.chords) {
          const offset = tick(c.at)-bar.start
          out.push(root.EizyHarmonyEngine.xmlChord(c.name).replace('</harmony>', '<offset>'+offset+'</offset></harmony>'))
        }
        for (const n of bar.parts[i]) {
          const ties = n.keys.length ? [n.from?'stop':'', n.to?'start':''].filter(Boolean) : []
          ;(n.keys.length?n.keys:[null]).forEach((m,k) => {
            out.push('<note>', k?'<chord/>':'')
            if (m===null) out.push('<rest/>')
            else {
              const p = chordPitch(m,score.key,n.name,i===2)
              out.push('<pitch><step>'+p.step+'</step><alter>'+p.alter+'</alter><octave>'+p.octave+'</octave></pitch>')
            }
            out.push('<duration>'+n.d+'</duration>')
            for (const type of ties) out.push('<tie type="'+type+'"/>')
            if (!n.odd) out.push('<type>'+shapes[n.index]+'</type>')
            if (n.dot) out.push('<dot/>')
            if (n.triplet) out.push('<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>')
            if (ties.length) out.push('<notations>', ...ties.map(t => '<tied type="'+t+'"/>'), '</notations>')
            out.push('</note>')
          })
        }
        out.push('</measure>')
      })
      out.push('</part>')
    }
    return out.join('')+'</score-partwise>'
  }
  root.EizyHarmonyScore = Object.freeze({ measures, barSvg, clefs, keyboard, pitch, chordPitch, xml, ticks, height })
})(globalThis)
