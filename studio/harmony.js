/* EIZY Harmony is a second workspace in the same Studio session. */
(function (root) {
  'use strict'
  const $ = id => document.getElementById('h-' + id)
  const engine = root.EizyHarmonyEngine, notation = root.EizyHarmonyScore, audio = root.EizyHarmonyAudio
  const styles = [
    ['bajo', 'Bajo móvil', 'Mantén las notas comunes del piano y escucha cómo cambia la línea de bajo.'],
    ['pedal', 'Acordes sobre pedales', 'El bajo sostiene una nota mientras cambian las voces superiores.'],
    ['suspensiones', 'Suspensiones y voces interiores', 'Sigue la tensión de las voces interiores hasta su resolución.'],
    ['cromatico', 'Cadenas cromáticas', 'Escucha cómo las aproximaciones por semitono preparan el siguiente acorde.'],
    ['cuartas', 'Planos por cuartas', 'Compara el color abierto de las cuartas con la armonía de partida.'],
    ['disminuidos', 'Bloques y pasos disminuidos', 'Escucha los acordes disminuidos de paso entre dos puntos de llegada.'],
    ['sintesis', 'Síntesis de recursos', 'Combina recursos según la melodía, el registro y el acorde de llegada.']
  ]
  const tracks = [
    ['lead','Melodía','#ff8295'], ['piano','Voicings','#b99cff'],
    ['bass','Bajo','#62d4c2'], ['drums','Percusión','#efb36e']
  ]
  const pad = n => String(n).padStart(2,'0')
  const press = (id, value) => $(id).setAttribute('aria-pressed', value)
  const el = (tag, content) => {
    const item = document.createElement(tag)
    item.textContent = content
    return item
  }
  function study() {
    // Basic scale and cadence exercise. No song is bundled with Harmony.
    return {
      title:'Estudio en do mayor', meter:'4/4', barBeats:4, key:'C', beats:16,
      bpm:104, pickup:0, parts:[], warnings:[],
      notes:[72,74,76,77,79,77,76,74,71,72,74,77,76,74,72].flatMap((midi,i) =>
        i===1 || i===9 ? [{midi,at:i,dur:.5},{midi:midi+2,at:i+.5,dur:.5}] : [{midi,at:i,dur:i===14?2:1}]),
      chords:['Cmaj7','Dm7','G7','Cmaj7'].map((name,i) => ({ at:i*4, dur:4, name }))
    }
  }
  function mount({ audioContext, icon, fill, clock, download, warn, addHarmony }) {
    let score, original, file, offset = 0, selected = 0, base, take, compare = false
    let beat = 0, loop = false, playing = false, start = 0, currentBpm = 0, voices = [], raf
    let renderJob, cached, sending = false, loading = 0
    let bars = [], shown = '', active = -1, scale = 44, octave = 0, cells = [], channels = []
    const message = text => { $('message').textContent = text }
    const view = $('view')
    const tempo = n => Math.max(30, Math.min(200, Math.round(Number(n)) || 100))
    function options() {
      return {
        bpm:tempo($('bpm').value), tuning:parseInt($('tune').value,10), octave,
        instrument:$('instrument').value, swing:+$('swing').value,
        groove:$('groove').value, clave:$('clave').value
      }
    }
    function configureDrums() {
      const silent = $('groove').value==='none'
      const c = channels[3]
      c.m.disabled = c.s.disabled = c.slider.disabled = silent
      if (silent) c.solo = false
      $('clave').disabled = silent
      $('clave').options[0].disabled = $('groove').value==='clave'
      if ($('groove').value==='clave' && !$('clave').value) $('clave').value = 'son23'
      gains()
    }
    function activeGain(c) {
      return (c.muted || (!c.solo && channels.some(t => t.solo))) ? 0 : c.volume
    }
    function gains() {
      channels.forEach(c => {
        c.m.setAttribute('aria-pressed', c.muted)
        c.s.setAttribute('aria-pressed', c.solo)
        c.slider.value = c.volume
        fill(c.slider)
        c.level.value = c.volume ? (20*Math.log10(c.volume)).toFixed(1)+' dB' : '−∞ dB'
      })
      if (voices.length) voices.forEach(v => v.gain.gain.setTargetAtTime(activeGain(v.c), audioContext().currentTime, .012))
    }
    function reset() {
      channels.forEach(c => Object.assign(c,{ muted:false, solo:false, volume:1 }))
      gains()
    }
    for (const [id, name, color] of tracks) {
      const box = el('div','')
      box.className = 'h-strip'
      box.style.setProperty('--fill', color)
      box.innerHTML = '<div class="row"><i></i><b>'+name+'</b><div class="grow"></div>' +
        '<button aria-label="Silenciar '+name+'">M</button><button aria-label="Solo '+name+'">S</button></div>' +
        (id==='lead' ? '<select id="h-instrument" aria-label="Instrumento de melodía"><option value="piano">Piano</option><option value="sax">Saxo alto</option></select>' : '') +
        '<div class="row"><input aria-label="Nivel de '+name+'" type="range" min="0" max="1" step="0.01"><output></output></div><div class="h-vu"><div></div></div>'
      $('channels').append(box)
      const [m,s] = box.querySelectorAll('button'), slider = box.querySelector('input')
      const c = { id, name, color, m, s, slider, level:box.querySelector('output'), meter:box.querySelector('.h-vu div') }
      m.onclick = () => { c.muted = !c.muted; gains() }
      s.onclick = () => { c.solo = !c.solo; gains() }
      slider.oninput = () => { c.volume = +slider.value; gains() }
      channels.push(c)
    }
    $('reset').onclick = reset
    reset()
    styles.forEach(([,name],i) => {
      const button = el('button','')
      button.id = 'h-style-'+i
      button.append(el('span',pad(i+1)), el('b',name))
      button.onclick = () => choose(i)
      $('styles').append(button)
      $('mobile-style').add(new Option(pad(i+1)+' · '+name, i))
    })
    $('mobile-style').onchange = () => choose(+$('mobile-style').value)
    function choose(i, useBase = false) {
      try {
        const arrangement = useBase ? base : engine.arrange(score,styles[i][0])
        selected = i
        compare = useBase
        take = arrangement
        styles.forEach((_,j) => press('style-'+j, j===selected && !compare))
        $('mobile-style').value = selected
        $('method').textContent = compare ? 'A · Cifrado base' : 'B · Método '+pad(i+1)
        $('about').textContent = compare ? 'Escucha la armonía de partida. Pulsa B para volver al arreglo.' : styles[i][2]
        press('a',compare)
        press('b',!compare)
        const warnings = [...new Set([...score.warnings, ...base.warnings, ...take.warnings])]
        $('warnings').hidden = !warnings.length
        $('summary').textContent = warnings.length+' '+(warnings.length===1?'aviso':'avisos')
        $('list').replaceChildren(...warnings.map(w => el('li',w)))
        rebuild()
        refresh()
      } catch (err) { warn(err.message) }
    }
    new ResizeObserver(() => {
      if (take && view.clientWidth && !document.getElementById('harmony').hidden) rebuild()
    }).observe(view)
    $('a').onclick = () => choose(selected,true)
    $('b').onclick = () => choose(selected)
    function rebuild() {
      bars = notation.measures(score,take,octave*12)
      const unit = Math.max(41, Math.min(120, Math.max(...bars.map(b => Math.max(...b.parts.map(p => p.length))*23*notation.ticks/(b.end-b.start)))))
      scale = Math.max(unit, Math.min(64, Math.floor((view.clientWidth-1)/score.beats)))
      $('scroll').style.width = Math.max(1,scale*score.beats)+'px'
      $('clefs').innerHTML = notation.clefs(score.meter,bars[0].register)
      cells = take.chords.map(c => {
        const b = el('button',c.name)
        b.style.left = scale*c.at+'px'
        b.style.width = Math.max(1,scale*c.dur-3)+'px'
        b.title = c.name
        b.onclick = () => seek(c.at)
        return b
      })
      $('cells').replaceChildren(...cells)
      shown = ''
      active = -1
      update(true)
    }
    // Only keep the visible notation systems and a margin on each side.
    function paint() {
      const first = Math.max(0, Math.floor((view.scrollLeft/scale-(score.pickup||0))/score.barBeats)-2)
      const last = Math.min(bars.length,first+Math.ceil(view.clientWidth/scale/score.barBeats)+7)
      const range = first+':'+last
      if (range === shown) return
      shown = range
      $('staff').style.left = bars[first].start/notation.ticks*scale+'px'
      $('staff').innerHTML = bars.slice(first,last).map((bar,i) =>
        notation.barSvg(bar, i+first+(score.pickup?0:1),score.key,scale)).join('')
    }
    view.onscroll = paint
    $('staff').onclick = e => seek((e.clientX - $('scroll').getBoundingClientRect().left)/scale)
    function indexAt(chords) {
      let left = 0, right = chords.length
      while (left < right) {
        const middle = (left+right)>>1
        if (chords[middle].at <= beat+1e-6) left = middle+1
        else right = middle
      }
      return Math.max(0,left-1)
    }
    function update(follow) {
      const pickup = score.pickup||0, pos = beat-pickup
      const bar = pos < 0 ? 0 : Math.floor(pos/score.barBeats)+1
      const sub = (pos < 0 ? beat : pos%score.barBeats)*Number(score.meter.split('/')[1])/4
      $('position').textContent = String(bar).padStart(3,'0')+'.'+pad(Math.floor(sub)+1)
      $('time').textContent = clock(beat*60/tempo($('bpm').value))
      const x = beat*scale
      $('pointer').style.transform = 'translateX('+x+'px)'
      if (follow && (x < view.scrollLeft || x > view.scrollLeft+view.clientWidth-8)) {
        view.scrollLeft = Math.max(0,x-.18*view.clientWidth)
      }
      paint()
      const j = indexAt(take.chords)
      if (beat + 1e-6 < take.chords[0].at) {
        cells[active]?.classList.remove('playing')
        active = -1
        $('current').textContent = 'Anacrusa'
        $('symbol').textContent = '—'
        $('voices').textContent = 'Sin acompañamiento'
        $('keys').innerHTML = notation.keyboard([],score.key)
        $('edit').disabled = true
        return
      }
      $('edit').disabled = false
      if (j===active) return
      cells[active]?.classList.remove('playing')
      cells[j]?.classList.add('playing')
      active = j
      const c = take.chords[j]
      if (!c) return
      $('current').textContent = 'A · '+(base.chords[indexAt(base.chords)]?.name||'—')
      $('symbol').textContent = c.name
      const keys = [c.bass,...c.voicing].filter(n => n!=null).map(m => m+octave*12)
      $('voices').textContent = keys.map(m => notation.pitch(m,score.key).label).join('  ·  ') || 'Sin acompañamiento'
      $('keys').innerHTML = notation.keyboard(keys,score.key)
    }
    function ready() {
      message(bars.length+' compases · '+score.notes.length+' notas · '+
        (score.chords.length ? 'Cifrado de partida' : 'Cifrado estimado · Revisa la base'))
    }
    function load(next, source, at = 0) {
      const initial = engine.arrange(next,'base')
      if (!initial.chords.length) throw Error('No hay suficientes acordes para el arreglo.')
      pause()
      score = next
      original = next.chords
      base = initial
      file = source
      offset = at
      octave = 0
      press('oct',false)
      beat = view.scrollLeft = 0
      $('bpm').value = tempo(score.bpm)
      if (+$('bpm').value !== score.bpm) score.warnings.push('Tempo ajustado al rango de 30 a 200 BPM.')
      $('title').textContent = score.title
      $('title').title = score.title
      $('meter').textContent = score.meter
      $('key').textContent = score.key
      $('part').hidden = score.parts.length<2
      $('part').replaceChildren(...score.parts.map((p,i) => new Option(p,i)))
      $('part').value = score.partIndex||0
      choose(selected)
      ready()
    }
    async function read(source, index=0) {
      if (!source || sending) return
      pause()
      const id = ++loading
      message('Leyendo partitura…')
      try {
        const next = await root.EizyHarmonyImport.read(source,index)
        if (id===loading) load(next,source)
      } catch (err) {
        if (id!==loading) return
        $('part').value = score.partIndex||0
        ready()
        warn(err.message)
      }
    }
    $('part').onchange = () => read(file,+$('part').value)
    $('load').onclick = () => $('file').click()
    $('file').onchange = e => { read(e.target.files[0]); e.target.value = '' }
    const panel = document.getElementById('harmony')
    for (const type of ['dragover','drop','dragleave']) panel.addEventListener(type,e => {
      e.preventDefault()
      panel.classList.toggle('drag',type==='dragover')
      if (type==='drop') read(e.dataTransfer.files[0])
    })
    let editIndex
    $('edit').onclick = () => {
      pause()
      editIndex = indexAt(base.chords)
      $('name').value = base.chords[editIndex].name
      $('name').setCustomValidity('')
      $('dialog').showModal()
      $('name').select()
    }
    $('close').onclick = () => $('dialog').close()
    $('name').oninput = () => $('name').setCustomValidity('')
    function changeChords(chords) {
      const next = { ...score, chords }
      base = engine.arrange(next,'base')
      score = next
      choose(selected,compare)
      $('dialog').close()
      ready()
    }
    $('restore').onclick = () => changeChords(original)
    $('form').onsubmit = e => {
      e.preventDefault()
      const name = $('name').value.trim()
      if (!engine.parseChord(name) && name!=='N.C.') {
        $('name').setCustomValidity('Revisa el cifrado, por ejemplo Emaj7 o N.C.')
        return $('name').reportValidity()
      }
      changeChords(base.chords.map((c,i) => ({at:c.at,dur:c.dur,name:i===editIndex?name:c.name})))
    }
    $('out').onclick = () => {
      try {
        download(notation.xml(score,take,options()),score.title+' - '+(compare?'Base':styles[selected][1])+'.musicxml','application/vnd.recordare.musicxml+xml')
        message('MusicXML · Melodía, cifrado, voicings y bajo en tono de concierto.')
      } catch (err) { warn(err.message) }
    }

    // Keep the playhead in beats, even when changing tempo between takes.
    function now() {
      return (audioContext().currentTime-start)*currentBpm/60
    }
    function pause() {
      if (renderJob) { renderJob.abort(); renderJob = null }
      cancelAnimationFrame(raf)
      if (voices.length) {
        beat = Math.max(0, now())%score.beats
        const time = audioContext().currentTime
        for (const {source,gain} of voices) {
          gain.gain.setTargetAtTime(0,time,.004)
          source.stop(time+.025)
        }
      }
      playing = false
      voices = []
      $('play').innerHTML = icon('play')
      $('play').setAttribute('aria-label','Reproducir')
      for (const c of channels) c.meter.style.transform = 'scaleX(0)'
      if (take) ready()
    }
    function frame() {
      if (!playing || !voices.length) return
      const elapsed = Math.max(0, now())
      if (!loop && elapsed>=score.beats) { pause(); beat=0; update(true); return }
      beat = elapsed%score.beats
      update(true)
      const index = Math.floor(beat*60/currentBpm*44100)
      for (const {c,source} of voices) {
        const data = source.buffer.getChannelData(0)
        let peak = 0
        for (let i=index; i<Math.min(data.length,index+1280); i+=3) peak = Math.max(peak,Math.abs(data[i]))
        c.meter.style.transform = 'scaleX('+Math.sqrt(peak*activeGain(c)*3.8)+')'
      }
      raf = requestAnimationFrame(frame)
    }
    async function rendered(opts,signal) {
      if (cached) return cached
      message('Preparando las pistas…')
      const result = await audio.render(score,take,{...opts,signal})
      if (!signal.aborted) cached = result
      return result
    }
    async function play() {
      if (playing || sending) return
      const job = renderJob = new AbortController()
      const opts = options()
      try {
        playing = true
        $('play').innerHTML = icon('pause')
        $('play').setAttribute('aria-label','Pausar')
        const ctx = audioContext()
        await ctx.resume()
        if (job.signal.aborted) return
        const stems = await rendered(opts,job.signal)
        if (job.signal.aborted) return
        currentBpm = opts.bpm
        for (const c of channels) {
          const data = stems[c.id]
          const source = ctx.createBufferSource(), gain = ctx.createGain()
          source.buffer = ctx.createBuffer(1,data.length,44100)
          source.buffer.copyToChannel(data,0)
          source.loop = loop
          gain.gain.value = activeGain(c)
          source.connect(gain).connect(ctx.destination)
          voices.push({source,gain,c})
        }
        const when = ctx.currentTime+.025
        start = when-beat*60/currentBpm
        for (const v of voices) {
          v.gain.gain.setValueAtTime(0,when)
          v.gain.gain.linearRampToValueAtTime(activeGain(v.c),when+.004)
          v.source.start(when,beat*60/currentBpm)
        }
        ready()
        frame()
      } catch (err) {
        if (!job.signal.aborted) { pause(); warn(err.message) }
      }
    }
    function refresh() {
      const resume = playing
      pause()
      cached = null
      update(true)
      if (resume) play()
    }
    function seek(at) {
      const resume = playing
      pause()
      beat = Math.max(0,Math.min(score.beats-.0001,at))
      update(true)
      if (resume) play()
    }
    $('play').onclick = () => playing ? pause() : play()
    $('home').onclick = () => seek(0)
    $('loop').onclick = () => {
      loop = !loop
      press('loop',loop)
      if (voices.length) { pause(); play() }
    }
    $('oct').onclick = () => {
      if (!octave && score.notes.some(n => n.midi>115)) return warn('La melodía superaría el registro MIDI.')
      octave = 1-octave
      press('oct',!!octave)
      rebuild()
      refresh()
    }
    for (const id of ['bpm','swing','tune','instrument','groove','clave']) $(id).onchange = () => {
      $('bpm').value = tempo($('bpm').value)
      if (id==='groove') configureDrums()
      refresh()
    }
    $('send').onclick = async () => {
      if (sending) return
      pause()
      ++loading
      sending = true
      const job = renderJob = new AbortController(), opts = options()
      $('send').disabled = true
      try {
        const data = await rendered(opts,job.signal)
        if (job.signal.aborted) return
        const list = channels.filter(c => c.id!=='drums' || opts.groove!=='none').map(c => ({
          name: c.id==='lead' ? (opts.instrument==='sax'?'Saxo alto':'Melodía · Piano') :
            c.id==='drums' ? 'Percusión · '+$('groove').selectedOptions[0].textContent : c.name,
          color:c.color, samples:data[c.id], volume:c.volume,
          muted:c.muted || (!c.solo && channels.some(t => t.solo))
        }))
        addHarmony(score.title,opts,list,offset)
      } catch (err) {
        if (!job.signal.aborted) warn(err.message)
      } finally { sending = false; $('send').disabled = false; ready() }
    }
    document.addEventListener('keydown',e => {
      if (panel.hidden || document.querySelector('dialog[open]') || e.repeat ||
        e.target.closest('input,select,textarea,button')) return
      if (e.code==='Space') { e.preventDefault(); $('play').click() }
      if (e.key==='Home') { e.preventDefault(); seek(0) }
    })
    function transcription(title, notes, bpm, tuning, at) {
      if (notes.length>10000) throw Error('Selecciona una toma más corta.')
      const voice = []
      for (const n of notes.sort((a,b) => a.at-b.at || b.midi-a.midi)) {
        const prev = voice.at(-1)
        if (prev && prev.at+prev.dur>n.at) {
          if (prev.midi>=n.midi || n.at-prev.at<.001) continue
          prev.dur = n.at-prev.at
        }
        voice.push(n)
      }
      const beats = Math.ceil((voice.at(-1).at+voice.at(-1).dur)/4)*4
      ++loading
      $('tune').value = tuning+' Hz'
      load({title,notes:voice,bpm,beats,meter:'4/4',barBeats:4,pickup:0,parts:[],chords:[],key:root.EizyHarmonyImport.estimatedKey(voice),
        warnings:['Transcripción de la línea superior. Revisa la base propuesta en 4/4 y la tonalidad de referencia.']},null,at)
    }
    return {
      pause() { ++loading; pause(); cached=null },
      show() {
        if (!score) load(study(),null)
        else rebuild()
      },
      transcription
    }
  }
  root.EizyHarmony = { mount }
})(globalThis)
