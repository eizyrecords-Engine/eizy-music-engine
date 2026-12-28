'use strict'
;(() => {
  const $ = id => document.getElementById(id)
  const dsp = window.EizyDSP, formats = window.EizyFormats
  const paths = {
    book: 'M3 4h4q5 0 5 4v13q0-3-5-3H3z M21 4h-4q-5 0-5 4v13q0-3 5-3h4z',
    world: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M2 12h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20',
    heart:'M12 21 3 12C-3 4 7 0 12 7 17 0 27 4 21 12Z',
    scan:'M3 8V4h5m8 0h5v4m0 8v4h-5m-8 0H3v-4m0-4h18M8 8h8M8 16h8',
    open: 'M3 19V5h7l2 3h8v3 M3 19l3-8h16l-3 8z',
    save: 'M4 3h12l5 5v13H3V3z M8 3v6h8V3 M8 21v-8h8v8',
    help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 4 3q-1 .5-1 2m0 3h.01',
    edit: 'm4 16 13-13 4 4-13 13-5 1z M14 6l4 4',
    plus: 'M12 4v16M4 12h16', download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
    upload: 'M12 15V3m-5 5 5-5 5 5M4 15v5h16v-5',
    home: 'M5 5v14 M18 5 8 12l10 7z', play: 'M6 4v16l13-8z', pause: 'M6 5h3v14H6zM15 5h3v14h-3z',
    record: 'M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0', stop: 'M6 6h12v12H6z',
    loop: 'M3 11V8q0-3 3-3h14l-3-3m3 3-3 3M21 13v3q0 3-3 3H4l3 3m-3-3 3-3',
    volume: 'M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6M19 5q7 7 0 14',
    layers: 'm2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
    wave: 'M2 11v3m4-8v12m4-15v18m4-13v9m4-12v14m4-9v4',
    sliders: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 4h4v6H7zM13 14h4v6h-4z',
    reset: 'M3 11a9 9 0 1 1 2 7M3 5v6h6', check: 'm4 12 5 5L20 6',
    piano: 'M2 4h20v16H2zM8 4v16M16 4v16M7 4h2v9H7zM15 4h2v9h-2z',
    split: 'M4 7h3c7 0 3 10 10 10h4m-3-3 3 3-3 3M4 17h3c7 0 3-10 10-10h4m-3-3 3 3-3 3',
    analyze: 'M3 8V4h4M17 4h4v4M3 16v4h4M17 20h4v-4M6 12h3l2-5 2 10 2-5h3',
    copy: 'M8 8h12v13H8zM4 16V3h11', x: 'M5 5l14 14M19 5 5 19'
  }
  const icon = name => '<svg viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="' +
    (['play','pause','record','stop'].includes(name) ? 'currentColor' : 'none') + '"><path d="' + paths[name] + '"/></svg>'
  for (const el of document.querySelectorAll('[data-icon]')) el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon))
  const colors = ['#ff4769', '#50c8c3', '#ab95ff', '#ffc177', '#7aaaff', '#df89cb']
  const defaults = () => ({ speed: 1, semitones: 0, tuning: 440, source: 440 })
  let tracks = [], selected = null, ctx, master, meter, nodes = []
  let cursor = 0, started = 0, playing = false, loop = false, recording = false, recorder
  let dirty = false, busy = false, ai = {}, noticeTimer
  const $all = s => document.querySelectorAll(s)
  const limits = { count: 12, track: 600, total: 1200, bytes: 64 * 1024 * 1024 }
  const duration = () => Math.max(0, ...tracks.map(t => t.offset + t.buffer.duration))
  const position = () => playing ? Math.max(0, ctx.currentTime - started) : cursor
  const bpm = () => Math.max(30, Math.min(400, Math.round(+$('bpm').value || 120)))
  const audible = t => !t.muted && (t.solo || !tracks.some(o => o.solo))
  const filename = s => s.replace(/[^\p{L}\p{N} _.-]+/gu, '').trim().slice(0, 64) || 'EIZY'
  function clock(s, decimal = true) {
    const tenth = Math.max(0, Math.floor(s * 10))
    return String(Math.floor(tenth / 600)).padStart(2,'0') + ':' + String(Math.floor(tenth / 10) % 60).padStart(2,'0') +
      (decimal ? '.' + tenth % 10 : '')
  }
  function status(message) { $('status').textContent = message }
  function warn(message) {
    clearTimeout(noticeTimer)
    $('notice').hidden = false
    $('notice').textContent = message
    status(message)
    noticeTimer = setTimeout(() => { $('notice').hidden = true }, 5500)
  }
  function job(label) { $('job').textContent = label }
  async function work(label, fn) {
    if (busy || recording) return
    busy = true
    $('notice').hidden = true
    $('busy').hidden = false
    $('busy').tabIndex = -1
    $('busy').focus()
    document.querySelector('main').inert = true
    document.querySelector('header').inert = true
    job(label)
    try { await fn() } catch (e) { warn(e.name === 'AbortError' ? 'Operación cancelada.' : e.message) }
    finally {
      busy = false
      $('busy').hidden = true
      $('cancel').hidden = true
      document.querySelector('main').inert = false
      document.querySelector('header').inert = false
    }
  }
  function download(value, name, type) {
    const a = document.createElement('a')
    a.download = filename(name.replace(/\.[^.]+$/, '')) + name.slice(name.lastIndexOf('.'))
    a.href = URL.createObjectURL(value instanceof Blob ? value : new Blob([value], { type }))
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60000)
    status('Descarga preparada · ' + a.download)
  }
  function fill(input) {
    input.style.setProperty('--v', (input.value - input.min) / (input.max - input.min) * 100 + '%')
  }
  document.addEventListener('input', e => { if (e.target.type === 'range') fill(e.target) })
  function fit(canvas) {
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const w = canvas.clientWidth, h = canvas.clientHeight
    canvas.width = w * dpr; canvas.height = h * dpr
    const pen = canvas.getContext('2d')
    pen.scale(dpr, dpr)
    return { pen, w, h }
  }
  // Decorative lines only on the empty canvas. Loaded waveforms use PCM samples.
  function ribbon() {
    if (tracks.length) return
    const { pen, w, h } = fit($('ribbon'))
    for (const side of [1, -1]) {
      pen.save()
      if (side < 0) { pen.translate(w, h); pen.rotate(Math.PI) }
      const length = w * (w < 580 ? .27 : .43)
      const glow = pen.createRadialGradient(0, h / 2, 0, 0, h / 2, length)
      glow.addColorStop(0,'#d80f3426'); glow.addColorStop(1,'#d80f3400')
      pen.fillStyle = glow; pen.fillRect(0, 0, length, h)
      for (let i = 0; i < 48; i++) {
        const f = i / 47, grad = pen.createLinearGradient(0,0,length,0)
        grad.addColorStop(0,'rgba(255,37,73,' + (.25 + .56 * f) + ')')
        grad.addColorStop(.6,'rgba(252,26,56,' + (.05 + .25 * f) + ')')
        grad.addColorStop(1,'rgba(229,16,49,0)')
        pen.strokeStyle = grad
        pen.lineWidth = .7
        pen.beginPath()
        for (let j = 0; j <= length; j += 2) {
          const x = j / length, wave = Math.sin(x * 12 + f * 3.1 + side * .4) * (.36 + .42 * f) + .2 * Math.cos(20 * x - 5 * f)
          pen.lineTo(j, h / 2 + wave * Math.pow(1 - x, 1.6) * Math.min(h * .39, length * .57))
        }
        pen.stroke()
      }
      pen.restore()
    }
  }
  function draw(t) {
    const canvas = t.row.querySelector('canvas')
    canvas.style.left = t.offset / duration() * 100 + '%'
    canvas.style.width = t.buffer.duration / duration() * 100 + '%'
    const { pen, w, h } = fit(canvas), data = t.buffer.getChannelData(0)
    const step = data.length / w
    pen.fillStyle = t.color
    for (let x = 0; x < w; x += 2) {
      let max = 0, min = 0
      const end = Math.min(data.length, Math.floor((x + 2) * step))
      for (let i = Math.floor(x * step); i < end; i++) {
        max = Math.max(data[i], max); min = Math.min(data[i], min)
      }
      pen.fillRect(x, h * (.5 - max * .49), 1.5, Math.max(1, (max - min) * h * .49))
    }
  }
  function layout() {
    ribbon()
    const ticks = Math.max(2, Math.min(8, Math.floor($('scale').clientWidth / 60)))
    $('scale').replaceChildren()
    for (let i = 0; i < ticks; i++) {
      const el = document.createElement('span')
      el.style.left = i * 100 / ticks + '%'
      el.textContent = clock(i * (duration() || 32) / ticks, duration() > 0 && duration() < ticks * 2)
      $('scale').append(el)
    }
    for (const t of tracks) { t.row.querySelector('.lane').style.backgroundSize = (100 / ticks) + '% 100%'; draw(t) }
    tick()
  }
  function audioContext() {
    if (!ctx) {
      ctx = new AudioContext({ sampleRate: 44100 })
      master = ctx.createGain()
      master.gain.value = +$('master').value
      meter = ctx.createAnalyser()
      meter.fftSize = 1024
      master.connect(meter).connect(ctx.destination)
    }
    return ctx
  }
  const levels = new Float32Array(1024)
  function tick() {
    const elapsed = position(), end = duration()
    $('time').textContent = clock(elapsed)
    $('length').textContent = '/ ' + clock(end)
    $('needle').hidden = !end
    if (end) $('needle').style.left = ($('scale').offsetLeft + Math.min(1, elapsed / end) * $('scale').clientWidth) + 'px'
    let peak = 0
    if (meter && playing) {
      meter.getFloatTimeDomainData(levels)
      for (const v of levels) peak = Math.max(peak, Math.abs(v))
    }
    $('meter').firstElementChild.style.clipPath = 'inset(0 ' + (100 - Math.min(1, Math.sqrt(peak)) * 100) + '% 0 0)'
    const local = elapsed - (selected?.offset || 0)
    const active = selected && local >= 0 && local < selected.buffer.duration ?
      selected.result?.chords.findLast(c => c.start <= local) : null
    $('chord').textContent = active?.label || '—'
    const old = $('chords').querySelector('.active')
    if (old !== active?.button) {
      old?.classList.remove('active')
      active?.button?.classList.add('active')
      if (active && playing) $('chords').scrollLeft = active.button.offsetLeft - $('chords').firstElementChild.offsetLeft - 50
    }
  }
  function frame() {
    if (playing) {
      if (!recording && position() >= duration()) {
        stop(0)
        if (loop) start()
      }
      tick()
    }
    requestAnimationFrame(frame)
  }
  function route(context, output, t, from, when) {
    const local = from - t.offset
    if (local >= t.buffer.duration) return null
    const source = context.createBufferSource(), gain = context.createGain(), pan = context.createStereoPanner()
    source.buffer = t.buffer
    gain.gain.value = audible(t) ? t.volume : 0
    pan.pan.value = t.pan
    source.connect(gain).connect(pan).connect(output)
    source.start(when + Math.max(0, -local), Math.max(0, local))
    return { source, gain, pan, t }
  }
  function refreshGains() {
    for (const n of nodes) {
      n.gain.gain.setTargetAtTime(audible(n.t) ? n.t.volume : 0, ctx.currentTime, .01)
      n.pan.pan.setTargetAtTime(n.t.pan, ctx.currentTime, .01)
    }
    for (const t of tracks) t.row.classList.toggle('quiet', !audible(t))
  }
  function start() {
    const context = audioContext()
    context.resume().catch(() => warn('Pulsa reproducir para activar el sonido.'))
    if (cursor >= duration() && !recording) cursor = 0
    const when = context.currentTime + .015
    started = when - cursor
    nodes = tracks.map(t => route(context, master, t, cursor, when)).filter(Boolean)
    playing = true
    $('play').innerHTML = icon('pause')
    $('play').setAttribute('aria-label','Pausar')
    $('play').title = 'Pausar · Espacio'
  }
  function stop(at = position()) {
    nodes.forEach(n => { n.source.stop(); n.source.disconnect() })
    nodes = []; playing = false
    cursor = Math.min(duration(), Math.max(0, at))
    $('play').innerHTML = icon('play')
    $('play').setAttribute('aria-label','Reproducir')
    $('play').title = 'Reproducir · Espacio'
    tick()
  }
  function seek(time) {
    if (recording || busy) return
    const resume = playing
    stop(time)
    if (resume) start()
  }
  function seekLane(e) {
    const rect = $('scale').getBoundingClientRect()
    seek((e.clientX - rect.left) / rect.width * duration())
  }
  $('scale').onclick = seekLane
  $('play').onclick = () => playing ? stop() : start()
  $('home').onclick = () => seek(0)
  $('loop').onclick = () => { loop = !loop; $('loop').setAttribute('aria-pressed',loop) }
  $('master').oninput = () => {
    $('level').textContent = Math.round(+$('master').value * 100) + '%'
    if (master) master.gain.value = +$('master').value
    dirty = true
  }
  function setBpm(value) {
    $('bpm').value = Math.min(400, Math.max(30, Math.round(value)))
    $('double').disabled = bpm() > 200
    $('half').disabled = bpm() < 60
    dirty = true
    status('Pulso · ' + bpm() + ' BPM. La velocidad de reproducción se mantiene.')
  }
  $('bpm').onchange = () => setBpm(bpm())
  $('double').onclick = () => setBpm(bpm() * 2)
  $('half').onclick = () => setBpm(bpm() / 2)
  function sizeTitle() { $('title').style.width = Math.max(5, $('title').value.length * 0.98 + 1) + 'ch' }
  $('title').oninput = () => { sizeTitle(); dirty = true }
  function params() {
    return { speed: +$('speed').value, semitones: +$('pitch').value, source: +$('source').value,
      tuning: +document.querySelector('[name=tuning]:checked').value }
  }
  function showParams() {
    const p = params()
    $('speedText').textContent = p.speed.toFixed(2) + '×'
    $('pitchText').textContent = (p.semitones > 0 ? '+' : '') + p.semitones + ' st'
    fill($('speed')); fill($('pitch'))
  }
  $('speed').oninput = $('pitch').oninput = showParams
  function select(t) {
    selected = t
    tracks.forEach(other => other.row.classList.toggle('current', other === t))
    $('params').disabled = !t || recording
    $('selection').textContent = t ? t.name : 'Ninguna pista seleccionada'
    $('selection').classList.toggle('active', !!t)
    $('selection').style.setProperty('--color', t?.color || colors[0])
    const p = t?.params || defaults()
    $('speed').value = p.speed
    $('pitch').value = p.semitones
    $('source').value = p.source
    document.querySelector('[name=tuning][value="' + p.tuning + '"]').checked = true
    $('offset').value = t?.offset ?? 0
    showParams(); lab()
  }
  function row(t) {
    const el = document.createElement('div')
    t.row = el
    el.className = 'track'
    el.style.setProperty('--color', t.color)
    el.innerHTML = '<div class="controls"><div class="track-actions"><button class="name"><span></span></button>' +
      '<button class="mute" aria-label="Silenciar" title="Silenciar">M</button><button class="solo" title="Solo" aria-label="Solo">S</button>' +
      '<button class="remove" title="Quitar pista" aria-label="Quitar pista">' + icon('x') + '</button></div>' +
      '<label class="mix"><span>Vol</span><input type="range" min="0" max="1.5" step=".01"><output></output></label>' +
      '<label class="mix"><span>Pan</span><input type="range" min="-1" max="1" step=".01"><output></output></label></div>' +
      '<div class="lane"><canvas></canvas></div>'
    const find = s => el.querySelector(s)
    find('.name span').textContent = t.name
    find('.name').title = t.name
    find('.name').onclick = () => select(t)
    find('.lane').onclick = e => { if (!recording) { select(t); seekLane(e) } }
    for (const [key, sel] of [['muted','.mute'],['solo','.solo']]) {
      const btn = find(sel)
      btn.setAttribute('aria-pressed', t[key])
      btn.onclick = () => {
        t[key] = !t[key]; dirty = true
        btn.setAttribute('aria-pressed', t[key]); refreshGains()
      }
    }
    el.querySelectorAll('input').forEach((input, i) => {
      const key = i ? 'pan' : 'volume'
      input.value = t[key]
      const update = () => {
        const n = Math.round(+input.value * 100)
        input.nextElementSibling.textContent = i ? (n ? Math.abs(n) + (n < 0 ? ' L' : ' R') : 'C') : n + '%'
        fill(input)
      }
      update()
      input.oninput = () => { t[key] = +input.value; dirty = true; update(); refreshGains() }
    })
    find('.remove').onclick = () => {
      if (recording || !confirm('¿Quitar «' + t.name + '» de la sesión?')) return
      stop(); tracks = tracks.filter(other => t !== other)
      dirty = !!tracks.length
      render(selected === t ? tracks[0] : selected)
    }
    return el
  }
  function enabled() {
    for (const el of $all('[data-needs=track]')) el.disabled = !tracks.length || recording
    for (const el of $all('#harmonyTab,#open,#import,#choose,#demo,#more,#addBase,#backDemo,.remove')) el.disabled = recording
    $('params').disabled = !tracks.length || recording
    $('record').classList.toggle('on', recording)
    $('record').title = recording ? 'Terminar grabación' : 'Grabar micrófono'
    $('record').setAttribute('aria-label', $('record').title)
    $('record').innerHTML = icon(recording ? 'stop' : 'record')
    lab()
  }
  function render(t) {
    cursor = Math.min(cursor, duration())
    $('empty').hidden = tracks.length > 0
    $('trackFoot').hidden = !tracks.length
    $('count').textContent = tracks.length
    $('tracks').replaceChildren(...tracks.map(row))
    select(t || null); enabled(); refreshGains(); layout()
  }
  function makeTrack(name, buffer, offset = 0, index = tracks.length) {
    return {
      name: name.slice(0, 72), buffer, original: buffer, params: defaults(),
      muted: false, solo: false, volume: 1, pan: 0, color: colors[index % colors.length],
      offset: Math.round(offset * 100) / 100, result: null, notes: []
    }
  }
  function check(list) {
    if (list.length > limits.count) throw Error('Máximo 12 pistas por sesión.')
    if (list.some(t => t.original.duration > limits.track || t.offset > 600) ||
        list.reduce((n, t) => n + Math.max(t.original.duration, t.buffer.duration), 0) > limits.total) {
      throw Error('Límite de 10 minutos por toma y 20 minutos de audio en total.')
    }
  }
  async function decode(file) {
    if (file.size > limits.bytes * 2 || !file.size) throw Error('Audio vacío o demasiado grande.')
    try {
      const b = await audioContext().decodeAudioData(await file.arrayBuffer())
      if (b.numberOfChannels <= 2) return b
    } catch { throw Error('No se pudo leer el audio. Prueba con un WAV PCM o un MP3 válido.') }
    throw Error('Usa archivos mono o estéreo.')
  }
  function compute(action, buffer, ...params) {
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i).slice())
    const args = [channels, buffer.sampleRate, ...params]
    if (location.protocol === 'file:' || !window.Worker) {
      return new Promise((resolve, reject) => setTimeout(() => {
        try { resolve(dsp[action](...args)) } catch (e) { reject(e) }
      }, 20))
    }
    return new Promise((resolve, reject) => {
      const worker = new Worker('dsp.js')
      const clean = () => { worker.terminate(); $('cancel').hidden = true }
      $('cancel').hidden = false
      $('cancel').onclick = () => { clean(); reject(new DOMException('Cancelado','AbortError')) }
      worker.onmessage = ({ data }) => { clean(); data.error ? reject(Error(data.error)) : resolve(data.value) }
      worker.onerror = () => { clean(); reject(Error('No se pudo iniciar el procesamiento local.')) }
      worker.postMessage({ action, args }, channels.map(c => c.buffer))
    })
  }
  async function transform(t, p, list = tracks) {
    let result = t.original
    if (p.speed !== 1 || p.semitones || p.tuning !== p.source) {
      const newDuration = t.original.duration / p.speed
      check([...list.filter(o => o !== t), { ...t, buffer: { duration: newDuration } }])
      const channels = await compute('transform', t.original, p.speed, p.semitones, p.tuning, p.source)
      result = ctx.createBuffer(channels.length, channels[0].length, t.original.sampleRate)
      channels.forEach((x, i) => result.copyToChannel(x, i))
    }
    check([...list.filter(o => o !== t), { ...t, buffer: result }])
    t.buffer = result; t.params = p; t.result = null; t.notes = []
  }
  function apply(p) {
    work('Procesando desde el audio original…', async () => {
      stop()
      await transform(selected, p)
      dirty = true; render(selected)
      status('Cambios aplicados. Analiza de nuevo para actualizar los resultados.')
    })
  }
  $('apply').onclick = () => apply(params())
  $('reset').onclick = () => apply(defaults())
  $('offset').onchange = () => {
    stop()
    selected.offset = Math.max(0, Math.min(600, +$('offset').value || 0))
    $('offset').value = selected.offset
    dirty = true; layout()
  }
  async function analyze(t, sync) {
    job('Estimando tempo, tonalidad y acordes…')
    t.result = await compute('analyze', t.buffer, t.params.tuning)
    if (sync && t.result.bpm) setBpm(t.result.bpm)
    lab(); tick()
    status('Análisis aproximado · ' + t.name + '. Comprueba el pulso antes de exportar.')
  }
  function addFiles(files, options = {}) {
    if (!files.length) return
    work('Leyendo audio…', async () => {
      stop()
      if (tracks.length + files.length > limits.count) throw Error('Máximo 12 pistas por sesión.')
      const fresh = []
      for (const f of files) {
        if (!/\.(wav|mp3)$/i.test(f.name) || f.size > limits.bytes) throw Error('Elige archivos MP3 o WAV de hasta 64 MB.')
        const t = makeTrack(f.name.replace(/\.[^.]*$/, ''), await decode(f), options.offset || 0, tracks.length + fresh.length)
        fresh.push(t)
        check([...tracks, ...fresh])
      }
      const initial = !tracks.length
      tracks.push(...fresh); dirty = true; render(fresh[0])
      status('Audio importado · ' + fresh.length)
      if (initial) await analyze(fresh[0], true)
    })
  }
  async function demo() {
    if (location.protocol === 'file:') {
      warn('Selecciona demo.mp3 en la carpeta studio para abrir la base local.')
      $('files').click()
      return
    }
    work('Abriendo la base de latin jazz…', async () => {
      stop(0)
      const response = await fetch('demo.mp3')
      if (!response.ok) throw Error('No se encontró studio/demo.mp3.')
      const t = makeTrack('Latin jazz · Sound', await decode(await response.blob()))
      check([...tracks, t])
      const initial = !tracks.length
      if (!initial && bpm() !== 120 && bpm() >= 60 && bpm() <= 240 &&
        confirm('¿Ajustar esta base de 120 BPM a los ' + bpm() + ' BPM de la sesión?')) {
        await transform(t, { ...defaults(), speed: bpm() / 120 })
      }
      if (initial) { $('title').value = 'Latin jazz'; sizeTitle() }
      tracks.push(t); dirty = true; render(t); await analyze(t, initial)
    })
  }
  $('demo').onclick = $('backDemo').onclick = demo
  for (const id of ['choose','import','more','addBase']) $(id).onclick = () => $('files').click()
  $('files').onchange = e => { addFiles([...e.target.files]); e.target.value = '' }
  for (const type of ['dragover','drop','dragleave']) $('drop').addEventListener(type, e => {
    e.preventDefault()
    $('drop').classList.toggle('drag', type === 'dragover')
    if (type === 'drop') {
      const f=e.dataTransfer.files[0]
      if(f && harmonyView.accepts(f) && !busy && !recording){workspace(true);harmonyView.import(f)}
      else addFiles([...e.dataTransfer.files])
    }
  })
  $('save').onclick = () => work('Guardando la sesión…', async () => {
    const value = formats.session($('title').value, bpm(), +$('master').value, tracks)
    download(value, $('title').value + '.eizy')
    dirty = false
  })
  $('open').onclick = () => $('project').click()
  $('project').onchange = e => {
    const file = e.target.files[0]; e.target.value = ''
    if (!file || (dirty && !confirm('¿Reemplazar la sesión actual? Se perderán los cambios sin guardar.'))) return
    work('Restaurando la sesión…', async () => {
      stop()
      const s = await formats.openSession(file), list = []
      for (const entry of s.tracks) {
        const t = makeTrack(entry.name, await decode(entry.audio), entry.offset, list.length)
        for (const key of ['volume','pan','muted','solo']) t[key] = entry[key]
        await transform(t, entry.params, list)
        list.push(t)
      }
      tracks = list; cursor = 0
      $('title').value = s.title.slice(0,56); sizeTitle()
      setBpm(s.bpm); $('master').value = s.master; fill($('master')); $('master').oninput()
      render(tracks[0]); dirty = false
      status('Sesión recuperada. Puedes volver a analizar cualquier pista.')
    })
  }
  $('soloWav').onclick = () => download(formats.wav(selected.buffer), selected.name + '.wav')
  $('export').onclick = () => work('Renderizando la mezcla estéreo…', async () => {
    if (!tracks.some(t => audible(t) && t.volume) || !+$('master').value) throw Error('La mezcla está en silencio. Revisa M, S y el volumen.')
    const length = Math.max(...tracks.filter(audible).map(t => t.offset + t.buffer.duration))
    if (length > 1200) throw Error('Exporta como máximo 20 minutos por mezcla.')
    const mix = new OfflineAudioContext(2, Math.ceil(length * ctx.sampleRate), ctx.sampleRate)
    const gain = mix.createGain()
    gain.gain.value = +$('master').value
    gain.connect(mix.destination)
    tracks.filter(audible).forEach(t => route(mix, gain, t, 0, 0))
    const result = await mix.startRendering()
    let peak = 0
    for (let c = 0; c < 2; c++) {
      const x = result.getChannelData(c)
      for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]))
    }
    if (peak > 1) {
      for (let c = 0; c < 2; c++) {
        const x = result.getChannelData(c)
        for (let i = 0; i < x.length; i++) x[i] *= 0.99 / peak
      }
    }
    download(formats.wav(result), $('title').value + '.wav')
    if (peak > 1) status('Mezcla WAV exportada. Se redujo el pico para evitar recorte.')
  })

  $('record').onclick = async () => {
    if (recording) { if (recorder?.state === 'recording') recorder.stop(); return }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      warn('Para grabar, abre el estudio en localhost o HTTPS y permite el micrófono.'); return
    }
    const available = Math.min(599, 1199 - tracks.reduce((s,t) => s + Math.max(t.buffer.duration, t.original.duration),0))
    if (tracks.length >= limits.count || available < 1 || position() > 600) { warn('Se alcanzó el límite de grabación.'); return }
    let stream, timeout
    const release = () => {
      clearTimeout(timeout); stream?.getTracks().forEach(t => t.stop()); stop()
      recording = false; enabled()
    }
    $('record').disabled = true
    try {
      stop()
      recording = true
      enabled()
      status('Esperando permiso de micrófono…')
      await audioContext().resume()
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
      const chunks = [], at = cursor
      recorder = new MediaRecorder(stream)
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
      recorder.onstop = () => {
        release()
        work('Añadiendo toma…', async () => {
          const t = makeTrack('Toma ' + (tracks.length + 1), await decode(new Blob(chunks, { type: recorder.mimeType })), at)
          check([...tracks,t]); tracks.push(t); cursor = at
          dirty = true; render(t); status('Toma añadida. Revisa la sincronización con Inicio de pista.')
        })
      }
      recorder.onerror = () => { release(); warn('Se interrumpió la grabación.') }
      recorder.start()
      recording = true; enabled(); start()
      timeout = setTimeout(() => { if (recorder.state === 'recording') recorder.stop() }, 1000 * available)
      status('Grabando · Pulsa el cuadrado rojo para terminar.')
    } catch { release(); warn('No se pudo grabar. Comprueba el permiso y el micrófono.') }
    finally { $('record').disabled = false }
  }

  function chip(text, time, offset) {
    const btn = document.createElement('button'), small = document.createElement('small')
    btn.textContent = text; small.textContent = clock(time)
    btn.append(small)
    btn.onclick = () => seek(time + offset)
    return btn
  }
  function lab() {
    const r = selected?.result, notes = selected?.notes || []
    $('tempo').textContent = r?.bpm ? r.bpm + ' BPM' : '—'
    $('key').textContent = r?.key || '—'
    $('useTempo').hidden = !r?.bpm
    $('useTempo').disabled = recording
    $('chords').replaceChildren()
    if (r) for (const chord of r.chords) {
      chord.button = chip(chord.label, chord.start, selected.offset)
      $('chords').append(chord.button)
    }
    $('analysisHint').textContent = r ? 'Estimación por ventanas. Pulsa un acorde para ir al fragmento. El guion indica señal insuficiente.' :
      'Selecciona una pista para estimar su tempo, tonalidad y acordes.'
    $('toHarmony').disabled = $('midi').disabled = $('xml').disabled = !notes.length || recording
    $('detected').replaceChildren(...notes.slice(0, 160).map(n => chip(dsp.pitchName(n.midi), n.start, selected.offset)))
    const count = notes.length ? notes.length + ' notas · Vista de las primeras ' + Math.min(notes.length,160) + '. ' : ''
    const basic = $('mode').value === 'basic'
    $('noteHint').textContent = count + (basic ? ai.basic ? 'Basic Pitch local. Revisa acordes y octavas.' :
      'Basic Pitch requiere el servidor local con IA. Consulta la guía.' :
      'Usa una voz o instrumento aislado. Revisa las notas antes de editar la partitura en MuseScore.')
    $('transcribe').disabled = !selected || recording || (basic && !ai.basic)
    const model = $('model').value, sam = !['demucs','six'].includes(model)
    $('target').hidden = model !== 'custom'
    const ready = sam ? ai.sam : ai.demucs
    $('separate').disabled = !selected || !ready || recording
    $('aiHint').textContent = (ready ? 'Procesamiento local. La mezcla original quedará silenciada. ' :
      'Requiere ' + (sam ? 'SAM Audio con acceso al modelo' : 'Demucs') + ' y el servidor local con IA. ') +
      (sam ? 'Aislamiento experimental de un sonido y el resto.' : model === 'six' ? 'El piano puede contener otros instrumentos.' : 'Hasta 3 minutos por toma.')
  }
  for (const button of $all('[data-tab]')) button.onclick = () => {
    for (const b of $all('[data-tab]')) {
      b.setAttribute('aria-pressed', b === button)
      $(b.dataset.tab).hidden = b !== button
    }
    tick()
  }
  $('mode').onchange = $('model').onchange = lab
  $('useTempo').onclick = () => setBpm(selected.result.bpm)
  $('analyze').onclick = () => work('Analizando…', () => analyze(selected,false))
  async function localAI(model) {
    if (selected.buffer.duration > 180) throw Error('La IA local admite hasta 3 minutos por toma.')
    const url = new URL('api/process', location.href)
    url.searchParams.set('model',model)
    if (model === 'custom') {
      const description = $('target').value.trim()
      if (!description) throw Error('Escribe el sonido en inglés.')
      url.searchParams.set('target',description)
    }
    const response = await fetch(url, { method:'POST', headers: { 'Content-Type':'audio/wav','X-Eizy':'studio' }, body: formats.wav(selected.buffer) })
    if (!response.ok) throw Error((await response.json()).error || 'La IA local no respondió.')
    return response
  }
  $('transcribe').onclick = () => work('Transcribiendo la pista…', async () => {
    const notes = $('mode').value === 'basic' ? await (await localAI('basic')).json() :
      await compute('transcribe', selected.buffer, selected.params.tuning)
    selected.notes = notes; lab()
    if (!notes.length) warn('Sin notas claras. Prueba con una melodía aislada.')
    else status('Transcripción lista · ' + notes.length + ' notas detectadas.')
  })
  $('midi').onclick = () => work('Exportando MIDI…', () => download(formats.midi(selected.notes,bpm()),selected.name + '.mid','audio/midi'))
  $('xml').onclick = () => work('Preparando partitura…', () => download(formats.musicXML(selected.notes,bpm()),selected.name + '.musicxml','application/vnd.recordare.musicxml+xml'))
  $('separate').onclick = () => work('Separando con IA en tu equipo. Puede tardar varios minutos…', async () => {
    stop()
    const model = $('model').value
    const expected = model === 'demucs' ? 4 : model === 'six' ? 6 : 2
    if (tracks.length + expected > limits.count) throw Error('Libera espacio para ' + expected + ' pistas.')
    const response = await localAI(model)
    const data = await response.formData(), stems = []
    for (const [name, file] of data.entries()) {
      stems.push(makeTrack(name, await decode(file), selected.offset, tracks.length + stems.length))
      check([...tracks,...stems])
    }
    if (stems.length !== expected) throw Error('Faltan pistas. La sesión sigue intacta.')
    selected.muted = true; selected.solo = false
    tracks.push(...stems); dirty = true; render(stems[0])
    status('Separación terminada. Usa S para escuchar cada pista.')
  })
  $('brief').onclick = async () => {
    const key = selected?.result?.key
    const text = 'Con Sound, crea una base instrumental original de latin jazz a ' + bpm() + ' BPM' +
      (key ? ' en ' + key : '') + ', con espacio para practicar como solista. Sin voz. Duración de ' +
      Math.min(180, Math.max(8, Math.round(duration()) || 30)) + ' segundos. Entrega en WAV.'
    $('request').value = text; $('request').hidden = false
    try { await navigator.clipboard.writeText(text); status('Solicitud copiada. Pégala en ChatGPT con Sound.') }
    catch { $('request').select(); status('Copia la solicitud seleccionada y pégala en ChatGPT con Sound.') }
  }
  $('setup').onclick = $('help').onclick = () => $('guide').showModal()
  $('close').onclick = () => $('guide').close()
  document.addEventListener('keydown', e => {
    if (!$('harmony').hidden || busy || recording || document.querySelector('dialog[open]') || e.target.closest('input,select,textarea,button') || e.repeat) return
    if (e.code === 'Space') { e.preventDefault(); $('play').click() }
    if (e.key === 'Home') { e.preventDefault(); seek(0) }
  })
  window.addEventListener('beforeunload', e => {
    if (dirty || recording) { e.preventDefault(); e.returnValue = '' }
  })
  // Both workspaces share the audio context. A take is only committed after
  // validating the entire group, so a failed import leaves the mix intact.
  function workspace(harmony) {
    if (busy || recording) return
    if (harmony) stop()
    else harmonyView.pause()
    $('mixWorkspace').hidden = $('open').hidden = $('save').hidden = harmony
    $('harmony').hidden = !harmony
    $('mixTab').setAttribute('aria-pressed', !harmony)
    $('harmonyTab').setAttribute('aria-pressed', harmony)
    if (harmony) harmonyView.show()
    else layout()
  }
  function addHarmony(title, options, channels, offset) {
    if (busy || recording) throw Error('Termina la operación actual.')
    const added = channels.map(({ name, color, samples, volume, muted }, i) => {
      const buffer = audioContext().createBuffer(1, samples.length, 44100)
      buffer.copyToChannel(samples, 0)
      const t = makeTrack(name, buffer, offset, tracks.length + i)
      t.params.source = t.params.tuning = options.tuning
      Object.assign(t, { color, muted, volume })
      return t
    })
    check(tracks.concat(added))
    const different = tracks.length && bpm() !== options.bpm
    if (!tracks.length) {
      if ($('title').value === 'Sesión sin título') { $('title').value = title.slice(0, 56); sizeTitle() }
      setBpm(options.bpm)
    }
    workspace(false)
    tracks.push(...added)
    dirty = true
    cursor = offset
    render(added[0])
    status('Harmony · ' + added.length + ' pistas a ' + options.bpm + ' BPM.' +
      (different ? ' La cuadrícula de la sesión sigue a ' + bpm() + ' BPM.' : '') +
      (tracks.some(t => t.solo) ? ' Hay otras pistas en solo.' : ''))
  }
  function checkRoom(count,frames,offset){
    const clip={duration:frames/44100}
    try{check(tracks.concat(Array(count).fill({original:clip,buffer:clip,offset})))}
    catch(err){throw Error(err.message+' Prueba a desmarcar «Separar en Multipista».')}
  }
  const harmonyView = window.EizyHarmony.mount({ audioContext, icon, fill, clock, download, warn, addHarmony, checkRoom, openPanel:()=>{if(busy||recording)return false;workspace(true);return true} })
  $('mixTab').onclick = () => workspace(false)
  $('harmonyTab').onclick = () => workspace(true)
  $('toHarmony').onclick = () => {
    if (!selected?.notes.length || busy || recording) return
    const { name, notes, params, offset } = selected
    const converted = notes.map(n => ({ at: n.start * bpm() / 60, dur: (n.end - n.start) * bpm() / 60, midi: n.midi }))
    try {
      harmonyView.transcription(name, converted, bpm(), params.tuning, offset)
      workspace(true)
    } catch (e) { warn(e.message) }
  }
  new ResizeObserver(layout).observe($('drop'))
  sizeTitle(); fill($('master')); render(null); frame()
  if (location.hash === '#harmony'||location.hash.startsWith('#mundo')) workspace(true)
  window.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault()})
  window.addEventListener('drop',e=>{
    e.preventDefault()
    const f=e.dataTransfer.files[0]
    if (!f || e.defaultPrevented && e.target.closest('#harmony,#drop')) return
    if (!busy&&!recording&&harmonyView.accepts(f)) { workspace(true); harmonyView.import(f) }
  })
  if (['127.0.0.1','localhost'].includes(location.hostname)) {
    fetch('api/capabilities').then(r => r.ok ? r.json() : {}).then(data => { ai = data; lab() }).catch(() => {})
  }
})()
