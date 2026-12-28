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
  const titles = ['La escalera sumergida', 'Tres ventanas sobre do', 'El agua entre los dedos', 'Rastro de espuma', 'Cauce de cuartas', 'Escalera de espuma', 'La orilla inversa']
  const tracks = [
    ['lead','Melodía','#ff9ab6'], ['piano','Voicings','#d5b2fb'],
    ['bass','Bajo','#83dbc9'], ['drums','Percusión','#efb36e']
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
  function mount({ audioContext, icon, fill, clock, download, warn, addHarmony, openPanel }) {
    let score, original, file, offset = 0, selected = 6, base, take, compare = false
    let beat = 0, loop = false, playing = false, start = 0, currentBpm = 0, voices = [], raf
    let renderJob, cached, sending = false, loading = 0, frozen=null
    let bars = [], shown = '', active = -1, scale = 44, octave = 0, cells = [], channels = []
    const comping=root.EizyComping
    let originalTake, shownKey='', stopAt=Infinity, lessonIndex=0
    let performedPiano=[],performedBass=[],profile={}
    const localModel='eizy.atril.voicings.v1'
    try{profile=JSON.parse(localStorage.getItem(localModel))||{}}catch{}
    const message = text => { $('message').textContent = text }
    const view = $('view')
    const tempo = n => Math.max(30, Math.min(200, Math.round(Number(n)) || 100))
    function options() {
      return {
        bpm:tempo($('bpm').value), tuning:parseInt($('tune').value,10), octave,
        instrument:$('instrument').value, swing:+$('swing').value,
        groove:$('groove').value, clave:$('clave').value,
        comp:$('comp').value, hand:$('hand').value, bassMode:$('bassMode').value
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
      if(stopAt<Infinity)return ['piano','bass'].includes(c.id)?c.volume:0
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
      const label=el('b',titles[i])
      label.append(el('em','('+name+')'))
      button.append(el('span',pad(i+1)), label)
      button.onclick = () => {choose(i);library.save()}
      $('styles').append(button)
      $('mobile-style').add(new Option(pad(i+1)+' · '+titles[i]+' ('+name+')',i))
    })
    const prompt=new Option('A · Base    /    Elegir rearmonización','')
    prompt.disabled=prompt.hidden=true
    $('mobile-style').add(prompt)
    $('mobile-style').onchange = () => { choose(+$('mobile-style').value); library.save() }
    function choose(i, useBase = false, edit=null) {
      try {
        const prefs=root.EizyModel.ranker(profile)
        const arrangement = useBase ? base : engine.arrange(score,styles[i][0],{rank:prefs.rank,edit})
        if(!useBase && frozen?.method===i && !edit && frozen.hands.length===arrangement.chords.length){
          arrangement.chords.forEach((c,index)=>{
            const hand=frozen.hands[index]
            const pcs=engine.parseChord(c.name)?.pcs
            if(Array.isArray(hand)&&hand.length>0&&hand.length<=4&&pcs&&hand.every((p,j)=>
              Number.isInteger(p)&&p>=46&&p<=76&&p>=c.bass+7&&pcs.includes(p%12)&&
              (!j||p-hand[j-1]>=2)&&p-hand[0]<12)) c.voicing=hand.slice()
          })
        }
        if(!useBase)frozen={method:i,hands:arrangement.chords.map(c=>c.voicing.slice())}
        $('learn').disabled=$('again').disabled=useBase
        selected = i
        compare = useBase
        originalTake=arrangement
        voiceArrangement()
        styles.forEach((_,j) => press('style-'+j, j===selected && !compare))
        $('mobile-style').value = compare&&score.reading?'':selected
        $('method').textContent = compare ? 'A · Cifrado base' : 'B · Método '+pad(i+1)
        $('about').textContent = compare ? 'Escucha la armonía de partida. Pulsa B para volver al arreglo.' : styles[i][2]
        $('reading').hidden=!score.reading
        $('base-score').hidden=!references.length
        document.querySelector('#harmony .h-ensemble').hidden=!!score.reading&&compare
        if(score.reading){
          const count=score.chords.length
          const label=score.reading==='reviewed'?'Cifrado revisado':'Cifrado leído'
          $('origin').textContent=count?label+' · '+count+(count===1?' acorde':' acordes'):
            compare?'Solo melodía · No se leyó cifrado':'Arreglo sobre cifrado estimado'
          if(compare)$('about').textContent=count?'Melodía leída con acompañamiento generado sobre el cifrado base. Elige un método para comparar.':'No se detectaron acordes escritos. Elige B para escuchar una propuesta.'
        }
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
    $('a').onclick = () => {choose(selected,true);library.save()}
    $('b').onclick = () => {choose(selected);library.save()}
    function voiceArrangement(){
      const opts=options()
      if(compare&&score.reading)Object.assign(opts,{comp:'held',hand:'atril',bassMode:'hold'})
      take=comping.play(score,originalTake,{...opts,style:compare?'base':styles[selected][0]})
      const swung=notes=>audio.phrase({notes,pickup:score.pickup,beats:score.beats,meter:score.meter},take.swing)
      performedPiano=swung(take.piano)
      performedBass=swung(take.bassLine)
      $('comp').options[0].textContent='Auto · '+({jazz:'Jazz',timba:'Timba',salsa:'Salsa',bossa:'Bossa'}[take.feel] || 'Base')
      $('bassMode').options[0].textContent=!compare&&styles[selected][0]==='pedal'?'Pedal':
        ['jazz','space'].includes(take.feel)?'Walking jazz':'Sostenido'
      $('bassMode').disabled=!compare && styles[selected][0]==='pedal'
    }
    function rebuild() {
      bars = notation.measures(score,take,octave*12)
      const unit = Math.max(41, Math.min(120, Math.max(...bars.map(b => Math.max(...b.parts.map(p => p.length))*23*notation.ticks/(b.end-b.start)))))
      const chordWidth = Math.min(320,Math.max(...take.chords.map(c=>(c.name.length*9.2+24)/Math.max(.25,c.dur))))
      scale = Math.max(chordWidth,unit, ...bars.map(b=>b.minScale||0), take.feel==='held'?58:82)
      $('scroll').style.minHeight=notation.height+38+'px'
      $('scroll').style.width = Math.max(1,scale*score.beats)+'px'
      $('clefs').innerHTML = notation.clefs(score.meter,bars[0].register)
      cells = take.chords.map(c => {
        const b = el('button',c.name)
        b.style.left = scale*c.at+'px'
        b.style.width = Math.max(1,scale*c.dur-3)+'px'
        b.title = c.name
        if(scale*c.dur<83)b.style.paddingInline='4px'
        b.onclick = () => seek(c.at)
        return b
      })
      $('cells').replaceChildren(...cells)
      shown = shownKey = ''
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
    function indexAt(chords,time=beat) {
      let left = 0, right = chords.length
      while (left < right) {
        const middle = (left+right)>>1
        if (chords[middle].at <= time+1e-6) left = middle+1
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
      const phase=(beat-pickup)%1, ratio=take.swing/100
      const straight=phase<0?phase:phase<ratio?phase*.5/ratio:.5+(phase-ratio)*.5/(1-ratio)
      const x = (beat+straight-phase)*scale
      $('pointer').style.transform = 'translateX('+x+'px)'
      if (follow && (x < view.scrollLeft || x > view.scrollLeft+view.clientWidth-8)) {
        view.scrollLeft = Math.max(0,x-.18*view.clientWidth)
      }
      paint()
      const hit=performedPiano[indexAt(performedPiano)], step=performedBass[indexAt(performedBass)]
      const audible=playing && hit && hit.at<=beat+1e-6 && beat<hit.at+hit.dur-1e-6
      const j = audible && hit.early?hit.chordIndex:indexAt(take.chords)
      if (beat + 1e-6 < take.chords[0].at) {
        cells[active]?.classList.remove('playing')
        active = -1
        $('current').textContent = 'Anacrusa'
        $('symbol').textContent = '—'
        $('voices').textContent = 'Sin acompañamiento'
        $('keys').innerHTML = notation.keyboard([],score.key)
        $('degrees').textContent=''
        $('guide').disabled=true
        $('edit').disabled = true
        return
      }
      $('edit').disabled = false
      const signature=[j,playing?step?.at:'',audible?hit.at:'',playing].join('/')
      if(signature===shownKey && active===j)return
      shownKey=signature
      cells[active]?.classList.remove('playing')
      cells[j]?.classList.add('playing')
      active = j
      const c = take.chords[j]
      if (!c) return
      $('current').textContent = 'A · '+(base.chords[indexAt(base.chords)]?.name||'—')
      $('symbol').textContent = c.name
      const bass=playing && step && step.at<=beat && beat<step.at+step.dur ? step.bass:c.bass
      const hand=playing ? audible?hit.voicing:[] : c.voicing
      const keys=[bass,...hand].filter(n=>n!=null).map(m=>m+octave*12)
      $('guide').disabled=!c.voicing.length
      $('voices').textContent=keys.map((m,i)=>notation.chordPitch(m,score.key,i?c.name:bass===c.bass?c.name:undefined,i===0).label).join(' · ') || 'Sin acompañamiento'
      $('degrees').textContent=hand.length?(audible&&hit.early?'Anticipación':'Piano')+'  ·  '+hand.map(p=>comping.degree(c.name,p)).join('   '):playing&&c.voicing.length?'Pausa del piano':''
      $('keys').innerHTML=notation.keyboard(keys,score.key)
    }
    function ready() {
      const form=take.swing>50?'Swing '+take.swing+' %':take.feel==='held'?'Sostenido':'Recto'
      message(bars.length+' compases · '+score.notes.length+' notas · '+form+
        (score.chords.length||compare&&score.reading ? '' : ' · Cifrado estimado · Revisa la base')+
        (take.fallback?' · '+take.fallback+' posiciones cerradas por registro':''))
      update(false)
    }
    function load(next, source, at = 0, pages=[]) {
      const initial = root.EizyReading.base(next)
      if (!initial.chords.length) throw Error('No hay suficientes acordes para el arreglo.')
      pause()
      for(const page of references)if(!pages.includes(page))URL.revokeObjectURL(page.url)
      references=pages
      score = next
      frozen=null
      original = next.chords
      base = initial
      file = source
      if(!revising)library.set()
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
      $('part').hidden = !file || score.parts.length<2
      $('part').replaceChildren(...score.parts.map((p,i) => new Option(p,i)))
      $('part').value = score.partIndex||0
      choose(selected,!!next.reading)
      ready()
    }
    async function read(source, index=0) {
      if (!source || sending || $('review').open || addingPage) return
      pause()
      const id = ++loading
      message('Leyendo partitura…')
      try {
        pdf.clear()
        if(root.EizyPDF.supports(source)){
          $('scan-state').textContent='Abriendo el PDF en tu dispositivo…'
          if(!$('photo').open)$('photo').showModal()
          await pdf.open(source)
          if(id===loading)ready()
          return
        }
        if(root.EizyScan.supports(source)){
          $('scan-state').textContent='Leyendo el pentagrama…'
          if(!$('photo').open)$('photo').showModal()
          const scanned=await root.EizyScan.read(source)
          if(id===loading && $('photo').open)review(scanned,source)
          else ready()
          return
        }
        const next = await root.EizyHarmonyImport.read(source,index)
        if(id===loading&&$('photo').open)$('photo').close()
        if (id===loading) { load(next,source); library.start() }
      } catch (err) {
        if (id!==loading) return
        if($('photo').open){$('scan-state').textContent=err.message;ready();return}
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
      if (type==='drop' && !panel.querySelector('dialog[open]:not(#h-photo)')) read(e.dataTransfer.files[0])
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
      if(score.reading)next.reading=chords.length?'reviewed':'empty'
      base = root.EizyReading.base(next)
      score = next
      frozen=null
      choose(selected,compare)
      $('dialog').close()
      library.save()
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
        download(notation.xml(score,take,options()),score.title+' - '+(compare?'Base':titles[selected])+'.musicxml','application/vnd.recordare.musicxml+xml')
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
      stopAt=Infinity
      voices = []
      $('play').innerHTML = icon('play')
      $('play').setAttribute('aria-label','Reproducir')
      for (const c of channels) c.meter.style.transform = 'scaleX(0)'
      if (take) ready()
    }
    function frame() {
      if (!playing || !voices.length) return
      const elapsed = Math.max(0, now())
      if(elapsed>=stopAt){const back=take.chords[lessonIndex]?.at||0;pause();beat=back;update(true);return}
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
    async function play(practice=false) {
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
          source.loop = !practice && loop
          gain.gain.value = activeGain(c)
          source.connect(gain).connect(ctx.destination)
          voices.push({source,gain,c})
        }
        const when = ctx.currentTime+.025
        start = when-beat*60/currentBpm
        for (const v of voices) {
          v.gain.gain.setValueAtTime(0,when)
          const volume=activeGain(v.c)
          v.gain.gain.linearRampToValueAtTime(volume,when+.004)
          v.source.start(when,beat*60/currentBpm)
          if(practice){
            const until=when+Math.max(.035,(stopAt-beat)*60/currentBpm)
            v.gain.gain.setValueAtTime(volume,until-.02)
            v.gain.gain.linearRampToValueAtTime(0,until)
            v.source.stop(until+.002)
          }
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
      library.save()
      rebuild()
      refresh()
    }
    for (const id of ['bpm','swing','tune','instrument','groove','clave','hand','comp','bassMode']) $(id).onchange = () => {
      $('bpm').value = tempo($('bpm').value)
      if (id==='groove') configureDrums()
      voiceArrangement()
      rebuild()
      library.save()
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
    for(const b of panel.querySelectorAll('[data-dismiss]')) b.onclick=()=>b.closest('dialog').close()
    const library=root.EizyLibrary.mount({
      pause,openPanel,warning:warn,
      capture(){
        if(!score)return
        const {title,key,meter,beats,barBeats,notes,chords,pickup,written,reading}=score
        const settings={method:selected,base:compare,octave,hands:frozen?.hands}
        for(const k of ['swing','tune','groove','clave','instrument','hand','comp','bassMode'])settings[k]=$(k).value
        return {score:{title,key,meter,beats,barBeats,notes,chords,pickup,written,reading,bpm:tempo($('bpm').value),parts:[],warnings:[]},settings}
      },
      restore({score:stored,settings}){
        ++loading
        load(stored,null)
        for(const k of ['swing','tune','groove','clave','instrument','hand','comp','bassMode']){
          if(Array.from($(k).options).some(o=>o.value===settings[k]))$(k).value=settings[k]
        }
        configureDrums()
        if(!settings.comp){
          $('comp').value='held'
          $('hand').value='atril'
          $('bassMode').value='hold'
        }
        if(Array.isArray(settings.hands))frozen={method:settings.method,hands:settings.hands}
        octave=settings.octave
        press('oct',!!octave)
        choose(settings.method,settings.base)
      }
    })
    $('expand').onclick=()=>{
      let full=panel.classList.toggle('expanded')
      const label=full?'Volver a la mezcla':'Ampliar partitura'
      press('expand',full)
      $('expand').title=label
      $('expand').setAttribute('aria-label',label)
      rebuild()
    }
    $('guide').onclick=()=>{
      lessonIndex=active
      pause()
      const c=take.chords[lessonIndex], next=take.chords[lessonIndex+1]
      if(!c?.voicing.length)return
      const hits=take.piano.filter(hit=>hit.chordIndex===lessonIndex)
      const name=(n,cell)=>notation.chordPitch(n+12*octave,score.key,cell.name).label
      const label=n=>name(n,c)
      $('where').textContent=(1+Math.floor((c.at-(score.pickup||0))/score.barBeats)>0?
        'COMPÁS '+(1+Math.floor((c.at-(score.pickup||0))/score.barBeats)):'ANACRUSA')+'   ·   '+(compare?'CIFRADO BASE':titles[selected].toUpperCase())
      $('change').textContent=next?.voicing.length?c.name+'  →  '+next.name:c.name
      $('deck').replaceChildren(...c.voicing.map(p=>{
        const a=el('div','')
        a.append(el('strong',label(p)),el('small',comping.degree(c.name,p)))
        return a
      }))
      $('harmony-tip').textContent=comping.explain(take.chords,lessonIndex)
      $('harmony-tip').hidden=!$('harmony-tip').textContent
      const shared=c.voicing.filter(n=>next?.voicing.includes(n))
      const steps=[]
      for(const p of c.voicing)if(!shared.includes(p)&&next?.voicing.length){
        const q=next.voicing.filter(n=>!shared.includes(n)&&!steps.some(s=>s.q===n)).sort((a,b)=>Math.abs(a-p)-Math.abs(b-p))[0]
        if(q!=null&&Math.abs(q-p)<=2&&!steps.some(pair=>pair.q===q))steps.push({p,q})
      }
      const cues=steps.map(({p,q})=>label(p)+(q>p?' sube a ':' baja a ')+name(q,next))
      if(shared.length)cues.unshift('mantén '+shared.map(p=>{
        const a=comping.degree(c.name,p), b=comping.degree(next.name,p)
        return label(p)+(a&&b&&a!==b?' ('+a+' → '+b+')':'')
      }).join(' y '))
      const first=cues.join('. ')
      $('motion').textContent=first?cues.map(t=>t[0].toUpperCase()+t.slice(1)+'.').join(' '):
        next?.voicing.length?'Escucha la voz superior. Va de '+label(c.voicing.at(-1))+' a '+name(next.voicing.at(-1),next)+'.':'Sostén la última posición. Canta primero la voz superior y luego una interior.'
      const fine=hits.some(h=>Math.abs(2*h.at-Math.round(2*h.at))>1e-5)
      const rhythm=hits.map(h=>{
        const x=h.at-(score.pickup||0), b=score.barBeats
        const t=((x%b)+b)%b
        const time=1+Math.floor(t+1e-6)
        return time+(['',' e',' y',' a'][Math.round(t%1*4)]||'')+(h.early?' (anticipa)':'')
      })
      $('rhythm-info').textContent=(score.meter==='4/4'?(fine?'Subdivide cada pulso en «1 e y a». ':'Cuenta «1 y 2 y 3 y 4 y». ')+'Toca en '+rhythm.join(' · ')+'. ':'Sigue las entradas y los silencios de la línea violeta. ')+
        (take.swing>50?'La segunda corchea se retrasa con el swing. ':'')+
        (hits[0]?.early?'La primera entrada se adelanta al cambio de bajo. ':'')
      const noRoot=!c.voicing.some(n=>n%12===engine.parseChord(c.name)?.root)
      $('tip').textContent=($('hand').value==='drop' && c.voicing.at(-1)-c.voicing[0]>=12?'Drop 2. La segunda voz desde arriba baja una octava para abrir el acorde. ':
        noRoot?'El piano omite la fundamental. Escucha qué aporta el bajo. ':'')+
        'Toca la mano del piano. Después silencia Voicings con M y acompaña tú.'
      $('lesson').showModal()
    }
    $('practice').onclick=()=>{
      const c=take.chords[lessonIndex], n=take.chords[lessonIndex+1]
      $('lesson').close()
      beat=Math.min(c.at,take.piano.find(h=>h.chordIndex===lessonIndex)?.at??c.at)
      stopAt=n?.voicing.length?Math.min(n.at+n.dur,n.at+2):c.at+c.dur
      update(true);play(true)
    }
    function modelInfo(){
      $('rating').textContent=(profile.count||0)+' valoraciones en este navegador. Se guardan preferencias de intervalos, sin copiar la partitura.'
    }
    function saveProfile(next){
      profile=next
      try{localStorage.setItem(localModel,JSON.stringify(profile))}catch{warn('El aprendizaje solo durará esta sesión.')}
      modelInfo()
    }
    $('profile').onclick=()=>{modelInfo();$('personal').showModal()}
    $('forget').onclick=()=>{saveProfile({});frozen=null;choose(selected,compare);library.save()}
    function rate(sign){
      const c=take.chords[active]
      if(compare||!c?.voicing.length)return warn('Selecciona un acorde del arreglo B.')
      const line=score.notes.filter(n=>n.at<c.at+c.dur&&n.at+n.dur>c.at).map(n=>n.midi)
      const args=[c.voicing,c.bass,line.length?Math.min(...line):null,take.chords[active-1]?.voicing||[]]
      saveProfile(root.EizyModel.train(profile,...args,sign))
      if(sign<0){
        const prior=c.voicing.join()
        choose(selected,false,{index:active,hands:originalTake.chords.map(n=>n.voicing)})
        library.save()
        message(take.chords[active]?.voicing.join()===prior?'Esta posición conserva mejor la melodía. Preferencia registrada.':'Otra distribución · Preferencia registrada.')
      }else message('Preferencia aprendida · Se aplicará al elegir el próximo arreglo.')
    }
    $('learn').onclick=()=>rate(1)
    $('again').onclick=()=>rate(-1)
    $('scan').onclick=()=>{pause();pdf.clear();$('scan-state').textContent='';$('photo').showModal()}
    $('pick').onclick=()=>$('image').click()
    $('image').onchange=e=>{read(e.target.files[0]);e.target.value=''}
    let candidate,addingPage=false,references=[],revising=false,chartEdited=false
    const clips=[]
    const pdf=root.EizyPDF.mount({
      notice:msg=>{ $('scan-state').textContent=msg },
      found:review,
      batch(results,skipped){
        for(const [index,item] of results.entries()){
          addingPage=index>0
          review(item.suggestion,item.image,item.number)
        }
        if(skipped.length){
          const warning='Páginas sin lectura · '+skipped.join(', ')
          candidate.warnings.push(warning)
          $('skipped').hidden=false
          $('skipped').textContent=warning
        }
      }
    })
    $('pdf-replace').onclick=()=>$('image').click()
    $('pdf-part').onchange=()=>{ $('source').src=clips[+$('pdf-part').value].url }
    function resumeReview(){
      addingPage=false
      $('scan-state').textContent=''
      if(!$('review').open)$('review').showModal()
    }
    $('pdf-more').onclick=()=>{
      addingPage=true
      $('review').close()
      pdf.more()
    }
    $('pdf-back').onclick=resumeReview
    const scanKey=$('scan-key'),durations=[[.125,'Fusa'],[1/6,'Semicorchea de tresillo'],[.1875,'Fusa con punto'],[.25,'Semicorchea'],[1/3,'Corchea de tresillo'],[.375,'Semicorchea con punto'],[2/3,'Negra de tresillo'],[4/3,'Blanca de tresillo'],[.5,'Corchea'],[.75,'Corchea con punto'],[1,'Negra'],[1.5,'Negra con punto'],[2,'Blanca'],[3,'Blanca con punto'],[4,'Redonda']]
    for(const key of 'C Db D Eb E F F# G Ab A Bb B'.split(' ')){
      scanKey.add(new Option(key,key));scanKey.add(new Option(key+'m',key+'m'))
    }
    function noteRow(note,after){
      const row=el('div',''),pitch=el('select',''),duration=el('select','')
      pitch.setAttribute('aria-label','Altura');duration.setAttribute('aria-label','Figura')
      pitch.add(new Option('Silencio','rest'))
      for(let i=Math.min(36,note.midi??36);i<=Math.max(96,note.midi??96);i++) pitch.add(new Option(notation.pitch(i,'C').label,i))
      pitch.value=note.midi??'rest'
      for(const [d,label] of durations)duration.add(new Option(label,d))
      if(!durations.some(([d])=>d===note.dur))duration.add(new Option(+note.dur.toFixed(4)+' pulsos',note.dur))
      duration.value=note.dur
      const tie=el('select','')
      tie.setAttribute('aria-label','Ligadura')
      for(const [id,label] of [['','Sin ligar'],['tie','Prolongar'],['start','Inicio de frase'],['end','Fin de frase'],['both','Fin e inicio']])
        tie.add(new Option(label,id))
      tie.value=note.tie?'tie':note.slurStart?(note.slurEnd?'both':'start'):note.slurEnd?'end':''
      const toggle=()=>{tie.disabled=pitch.value==='rest';if(tie.disabled)tie.value=''}
      pitch.onchange=toggle
      toggle()
      if(note.inferred){row.className='h-estimate';row.title='Silencio estimado para completar el compás'}
      const plus=el('button','+'),del=el('button','×')
      plus.setAttribute('aria-label','Insertar nota después')
      del.setAttribute('aria-label','Quitar nota')
      plus.onclick=()=>noteRow({midi:60,dur:1},row)
      del.onclick=()=>row.remove()
      row.append(pitch,duration,tie,plus,del)
      if(after)after.after(row)
      else $('notes').append(row)
    }
    $('add').onclick=()=>{noteRow({midi:60,dur:1});$('notes').lastChild.scrollIntoView({block:'nearest'})}
    function tab(chart){
      $('reading-chart').hidden=!chart
      $('notes').hidden=$('add').hidden=chart
      press('notes-tab',!chart)
      press('chart-tab',chart)
    }
    $('notes-tab').onclick=()=>tab(false)
    $('chart-tab').onclick=()=>tab(true)
    const barSize=()=>{
      const [n,d]=$('scan-time').value.split('/').map(Number)
      return n*4/d
    }
    function position(row,at){
      const bar=barSize(),index=Math.floor((at+.00001)/bar)
      row.children[1].value=index+1
      row.children[2].value=+(at-index*bar+1).toFixed(6)
      row.dataset.at=at
    }
    function chordRow(chord){
      const row=el('div','')
      for(const label of ['Acorde','Compás','Pulso de negra']){
        const input=el('input','')
        input.setAttribute('aria-label',label)
        if(label==='Acorde'){
          input.value=chord.name
          input.maxLength=48
          input.placeholder='Ej. Dm7'
          input.autocapitalize='off'
          input.spellcheck=false
        }else{
          input.type='number';input.min=1
          input.step=label==='Compás'?'1':'any'
        }
        row.append(input)
      }
      position(row,chord.at)
      row.oninput=()=>{
        chartEdited=true
        row.dataset.at=(+row.children[1].value-1)*barSize()+Number(row.children[2].value)-1
      }
      const del=el('button','×')
      del.setAttribute('aria-label','Quitar acorde')
      del.onclick=()=>{row.remove();chartEdited=true}
      row.append(del)
      $('chart-items').append(row)
    }
    $('scan-time').onchange=()=>{
      for(const row of $('chart-items').children)position(row,+row.dataset.at)
    }
    $('add-change').onclick=()=>{
      chartEdited=true
      const last=$('chart-items').lastElementChild
      chordRow({name:'',at:last?+last.dataset.at+barSize():0})
      $('chart-items').lastElementChild.firstElementChild.focus()
    }
    const figures=()=>[...$('notes').children].map(row=>{
      const [pitch,duration,link]=row.querySelectorAll('select')
      const kind=link.value
      return {midi:pitch.value==='rest'?null:+pitch.value,dur:+duration.value,tie:kind==='tie',
        slurStart:kind==='start'||kind==='both',slurEnd:kind==='end'||kind==='both'}
    })
    $('photo').onclose=()=>{
      if($('photo').open)return
      ++loading
      if(addingPage){
        $('photo').showModal()
        resumeReview()
      }else pdf.clear()
      ready()
    }
    $('review').onclose=()=>{
      if(addingPage||$('review').open)return
      if($('photo').open)$('photo').close()
      for(const clip of clips)if(!references.includes(clip))URL.revokeObjectURL(clip.url)
      clips.length=0
      $('source').removeAttribute('src')
      $('original-page').removeAttribute('src')
      for(const id of ['pdf-part','notes','chart-items'])$(id).replaceChildren()
      candidate=null;revising=false;ready()
    }
    function review(next,source,pageNumber){
      const fromPDF=pageNumber!=null, events=next.scan?.events||next.written||next.notes
      const count=events.length+$('notes').childElementCount
      if(count>1536||clips.length>=24)throw Error('El límite por arreglo es de 1536 figuras y 24 fragmentos. Recorta la melodía o guárdala en partes.')
      const info=revising?{marks:next.chords,source:next.reading}:root.EizyReading.detect(next)
      if(!addingPage){
        candidate={title:next.title,parts:[],partIndex:0,pickup:0,bpm:next.bpm,warnings:[...next.warnings],reading:info.source}
        chartEdited=false
        $('skipped').hidden=true
        if(!fromPDF&&$('photo').open)$('photo').close()
        $('check').textContent=''
        if(!Array.from($('scan-time').options).some(o=>o.value===next.meter))$('scan-time').add(new Option(next.meter,next.meter))
        $('scan-time').value=next.meter||'4/4'
        if(!Array.from(scanKey.options).some(o=>o.value===next.key))scanKey.add(new Option(next.key,next.key))
        scanKey.value=next.key
        $('notes').replaceChildren()
        $('chart-items').replaceChildren()
      }else{
        if(info.source!=='empty'&&candidate.reading!==info.source)candidate.reading=candidate.reading==='empty'?info.source:'mixed'
        candidate.warnings=[...new Set([...candidate.warnings,...next.warnings])]
        if(next.meter!==$('scan-time').value)candidate.warnings.push('Hay compases diferentes. Esta lectura usa un solo compás para todas las páginas.')
      }
      if(revising)clips.push(...references)
      else clips.push({url:URL.createObjectURL(source),pageNumber})
      $('source').src=clips.at(-1).url
      $('pdf-fragments').hidden=!fromPDF&&clips.length===1
      $('pdf-more').hidden=revising
      $('pdf-part').replaceChildren(...clips.map((clip,i)=>new Option((i+1)+' · Pág. '+clip.pageNumber,i)))
      $('pdf-part').value=clips.length-1
      if(fromPDF)candidate.title=next.title+' · pág. '+[...new Set(clips.map(c=>c.pageNumber))].join(', ')
      const first=$('notes').childElementCount,offset=figures().reduce((a,n)=>a+n.dur,0)
      for(const n of events)noteRow(n)
      for(const c of info.marks)chordRow({...c,at:c.at+offset})
      const rows=figures(),nChords=$('chart-items').childElementCount
      $('detected').textContent=rows.filter(n=>n.midi!=null).length+' notas · '+rows.filter(n=>n.midi==null).length+' silencios · '+
        rows.filter(n=>n.tie||n.slurStart).length+' ligaduras · '+nChords+' acordes'+
        (candidate.warnings.some(w=>w.includes('clave de fa'))?' · Solo voz superior':'')+
        (rows.some(n=>n.midi===null)&&candidate.warnings.some(w=>w.includes('añadieron silencios'))?' · Silencios estimados en rosa':'')
      $('chart-report').textContent=nChords?'Acorde · Compás · Pulso de negra. El primer pulso es 1.':
        'Sin cifrado legible. A conserva la melodía sola. B puede estimar la armonía.'
      $('apply').textContent=revising?'Actualizar base':'Abrir base y guardar'
      tab(false)
      resumeReview()
      if($('notes').children[first])$('notes').scrollTop=$('notes').children[first].offsetTop-$('notes').children[0].offsetTop
    }
    $('base-score').onclick=()=>{
      pause()
      $('reference-tabs').replaceChildren()
      for(const [i,clip] of references.entries()){
        const b=el('button',clip.pageNumber?'Pág. '+clip.pageNumber+' · '+(i+1):'Foto original')
        b.onclick=()=>{
          $('original-page').src=clip.url
          for(const btn of $('reference-tabs').children)btn.setAttribute('aria-pressed',b===btn)
        }
        $('reference-tabs').append(b)
      }
      $('reference-tabs').firstChild.click()
      $('reference').showModal()
    }
    $('revise').onclick=()=>{
      $('reference').close()
      revising=true
      review(score)
    }
    $('apply').onclick=()=>{
      try{
        if($('notes').childElementCount>1536)throw Error('El límite es de 1536 figuras por arreglo.')
        const marks=[...$('chart-items').children].map(row=>{
          const [name,measure,beat]=row.querySelectorAll('input')
          if(!Number.isInteger(+measure.value)||+measure.value<1||+beat.value<1||+beat.value>=barSize()+1)
            throw Error('Revisa el compás y el pulso de '+name.value+'.')
          return {name:name.value,at:+row.dataset.at}
        })
        const result=root.EizyReading.assemble(figures(),marks,$('scan-time').value)
        const reading=!marks.length?'empty':chartEdited?'reviewed':candidate.reading
        load({...candidate,...result,reading,key:scanKey.value},null,0,clips.slice())
        $('review').close()
        if(revising)library.save(true)
        else library.start()
      }catch(error){$('check').textContent=error.message}
    }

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
      library.start()
    }
    return {
      pause() { ++loading; pause(); cached=null },
      accepts:f=>root.EizyPDF.supports(f)||root.EizyScan.supports(f)||/\.(midi?|musicxml|mxl|xml)$/i.test(f.name),
      import:read,
      show() {
        if (!score) load(study(),null)
        else rebuild()
      },
      transcription
    }
  }
  root.EizyHarmony = { mount }
})(globalThis)
