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
    ['lead','Melodía','#ff9ab6'], ['lower','Mano izquierda','#d5b2fb'], ['piano','Voicings','#d5b2fb'],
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
  function mount({ audioContext, icon, fill, clock, download, warn, addHarmony, checkRoom, openPanel }) {
    let score, original, file, offset = 0, selected = 6, base, take, compare = false
    let beat = 0, loop = false, playing = false, start = 0, currentBpm = 0, voices = [], raf
    let renderJob, cached, sending = false, loading = 0, frozen=null
    let bars = [], shown = '', active = -1, scale = 44, octave = 0, cells = [], channels = []
    const comping=root.EizyComping, reading=root.EizyReading
    const channel=id=>channels.find(c=>c.id===id)
    let upperRows=[],lowerRows=[],attackCount=0,playedKeys=[]
    function keyIndex(rows){
      const until=[]
      for(const n of rows)until.push(Math.max(until.at(-1)||0,n.at+n.dur*(n.gate??1)))
      return ()=> {
        const active=[]
        for(let j=indexAt(rows);j>=0&&until[j]>beat+1e-6;j--){
          const n=rows[j]
          if(n.at<=beat+1e-6&&n.at+n.dur*(n.gate??1)>beat+1e-6)active.push(n.midi+12*octave)
        }
        return active
      }
    }
    const withLeft=()=>!!score?.lower?.length
    const keepLeft=()=>withLeft() && $('keepLower').checked
    const hasSolo=()=>channels.some(c=>!c.box.hidden && c.solo)
    let originalTake, shownKey='', stopAt=Infinity, lessonIndex=0
    let performedPiano=[],performedBass=[],profile={}
    let backing={piano:false,bass:false},estimated
    const extra=()=>backing.piano||backing.bass
    const localModel='eizy.atril.voicings.v1'
    try{profile=JSON.parse(localStorage.getItem(localModel))||{}}catch{}
    const message = text => { $('message').textContent = text }
    const view = $('view')
    const tempo = n => Math.max(30, Math.min(200, Math.round(Number(n)) || 100))
    let pulse='quarter',order='23',otherHand='rootless'
    const displayPulse=root.EizySalsaMixer.pulseControls('h',switchPulse)
    function showPulse(){
      $('pulse').hidden=!['salsa','timba','clave'].includes($('groove').value)
      displayPulse(pulse,tempo($('bpm').value))
      $('montuno').hidden=!salsa||$('groove').value!=='salsa'
      if(!salsa)order=$('clave').value.endsWith('32')?'32':'23'
      if(!$('montuno').hidden){
        const direction=root.EizySalsa.direction(salsa.snapshot())
        order=direction.slice(-2)
        $('clave-name').textContent=direction.startsWith('rumba')?'Clave de rumba':'Clave de son'
        for(const choice of ['23','32'])$('order'+choice).setAttribute('aria-pressed',order===choice)
      }
    }
    // The loopback server advertises a complete local pack. The public build
    // keeps its normal percussion and clave controls without requesting MP3s.
    const salsa=document.querySelector('meta[name="eizy-salsa-loops"][content="local"]')&&root.EizySalsaMixer.mount({pause,audioContext,icon,fill,tempo,getPulse:()=>pulse,apply(bpm,choice){
      pulse=choice
      $('bpm').value=bpm
      $('bpm').onchange()
    }})
    function options() {
      const rhythm=salsa&&$('groove').value==='salsa'?salsa.snapshot():null
      return {
        pulse, bpm:tempo($('bpm').value), tuning:parseInt($('tune').value,10), octave,
        instrument:$('instrument').value, lowerInstrument:$('lowerInstrument').value, keepLower:keepLeft(), swing:+$('swing').value,
        groove:$('groove').value, clave:rhythm?root.EizySalsa.direction(rhythm):$('clave').value, salsa:rhythm,
        comp:$('comp').value, hand:$('hand').value, bassMode:$('bassMode').value
      }
    }
    const inClave=()=>['clave','claveDrop'].includes($('hand').value)
    function configureDrums() {
      const silent = $('groove').value==='none'
      const dense=$('comp').querySelector('[value="montuno"]')
      dense.hidden=dense.disabled=$('groove').value!=='salsa'
      if(dense.disabled&&$('comp').value==='montuno')$('comp').value='auto'
      if($('groove').value!=='salsa'&&inClave())$('hand').value=otherHand
      $('bassMode').querySelector('[value="walk"]').disabled=$('groove').value==='salsa'
      if($('groove').value==='salsa'&&$('bassMode').value==='walk')$('bassMode').value='auto'
      const c = channel('drums')
      c.m.disabled = c.s.disabled = c.slider.disabled = silent
      if (silent) c.solo = false
      salsa?.sync()
      showPulse()
      $('clave').disabled = silent
      $('clave').options[0].disabled = $('groove').value==='clave'
      if ($('groove').value==='clave' && !$('clave').value) $('clave').value = 'son23'
      gains()
    }
    function activeGain(c) {
      if(c.box.hidden)return 0
      if(stopAt<Infinity)return ['piano','bass','lower'].includes(c.id)?c.volume:0
      return (c.muted || (!c.solo && hasSolo())) ? 0 : c.volume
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
        (['lead','lower'].includes(id) ? '<select id="h-'+(id==='lower'?'lowerInstrument':'instrument')+'" aria-label="Instrumento de '+name+'"><option value="piano">Piano</option><option value="sax">Saxo alto</option><option value="bass">Contrabajo</option></select>' : '') +
        '<div class="row"><input aria-label="Nivel de '+name+'" type="range" min="0" max="1" step="0.01"><output></output></div><div class="h-vu"><div></div></div>'
      $('channels').append(box)
      const [m,s] = box.querySelectorAll('button'), slider = box.querySelector('input')
      const c = { id, name, color, box, m, s, slider, level:box.querySelector('output'), meter:box.querySelector('.h-vu div') }
      m.onclick = () => { c.muted = !c.muted; gains() }
      s.onclick = () => { c.solo = !c.solo; gains() }
      slider.oninput = () => { c.volume = +slider.value; gains() }
      channels.push(c)
    }
    function showParts(){
      const two=withLeft() && (take.source||take.keepLower)
      const leadName=two?'Mano derecha':'Melodía'
      for(const c of channels){
        c.box.hidden=c.id==='lower'?!two:c.id==='piano'?!!take.source&&!take.addPiano:
          c.id==='bass'?(take.source?!take.addBass:!!two):false
        if(c.box.hidden)c.solo=false
        if(c.id==='lower'){
          c.color=take.source?'#d5b2fb':'#83dbc9'
          c.box.style.setProperty('--fill',c.color)
        }
        if(c.id==='lead'){
          c.name=leadName
          c.box.querySelector('b').textContent=leadName
          for(const [control,label] of [[c.m,'Silenciar'],[c.s,'Solo'],[c.slider,'Nivel de'],[$('instrument'),'Instrumento de']])
            control.setAttribute('aria-label',label+' '+leadName)
        }
      }
      const [one,middle,low,added]=panel.querySelectorAll('.h-legend span')
      one.textContent=leadName
      middle.textContent=take.source&&two?'Mano izquierda':'Voicings'
      middle.hidden=!!take.source&&!two&&!take.addPiano
      low.hidden=!!take.source&&!take.addBass
      low.textContent=take.keepLower?'Mano izquierda':'Bajo'
      added.hidden=!(take.source&&two&&take.addPiano)
      $('additions').hidden=!take.source
      press('addVoices',!!take.addPiano)
      press('addBass',!!take.addBass)
      $('retain').hidden=!withLeft()||compare
      $('bassMode').parentElement.hidden=!!take.keepLower
      $('guide').hidden=!!take.source
      panel.querySelector('.h-feedback').hidden=!!take.source
      $('a').textContent=score.reading?'A · Original':'A · Base'
      $('a').title=score.reading?'Escuchar las notas escritas':'Escuchar el cifrado base'
      $('channels').classList.toggle('paired',!!two)
      gains()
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
        const arrangement = useBase ? base : engine.arrange(reading.harmonyInput(score),styles[i][0],{rank:prefs.rank,edit})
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
        $('method').textContent = compare ? (score.reading?'A · Original':'A · Cifrado base') : 'B · Método '+pad(i+1)
        $('about').textContent = compare ? 'Escucha la armonía de partida. Pulsa B para volver al arreglo.' : styles[i][2]
        $('reading').hidden=!score.reading
        $('signs').textContent=score.form?'Signos · '+(score.form.order.length-(score.pickup?1:0))+' compases':'Signos'
        $('base-score').hidden=!references.length
        $('incomplete').hidden=!score.report?.skipped?.length
        if(!$('incomplete').hidden)$('incomplete').textContent='Lectura parcial. Páginas sin leer en el PDF: '+score.report.skipped.join(', ')+'.'
        if(score.reading){
          const count=score.chords.length
          const label=score.reading==='reviewed'?'Cifrado revisado':'Cifrado leído'
          const method={digital:'PDF digital',optical:'Lectura óptica'}[score.report?.method]
          const caption=count?count+(count===1?' acorde':' acordes'):compare&&!extra()?'Sin cifrado':'Cifrado estimado'
          $('origin').textContent=(method||(count?label:'Partitura'))+' · '+caption
          $('correct').hidden=!!references.length || !canReview(score)
          if(compare)$('about').textContent=extra()?(count?'Acompañamiento sobre el cifrado de la partitura.':'Acompañamiento estimado a partir de la melodía.'):'Suenan las notas escritas. Puedes añadir voicings y bajo por separado o elegir B para rearmonizar.'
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
    $('a').onclick = () => {backing={piano:false,bass:false};choose(selected,true);library.save()}
    for(const [id,key] of [['addVoices','piano'],['addBass','bass']])$(id).onclick=()=>{
      backing[key]=!backing[key]
      if(backing[key])channel(key).muted=false
      choose(selected,true)
      library.save()
    }
    $('b').onclick = () => {choose(selected);library.save()}
    function voiceArrangement(){
      showPulse()
      const opts=options()
      const readingA=!!(compare&&score.reading)
      panel.querySelector('.h-ensemble').hidden=readingA&&opts.groove!=='salsa'
      if(readingA){
        const support=extra()&&!score.chords.length?(estimated||=engine.arrange(reading.harmonyInput(score),'base')):originalTake
        const band=extra()&&['salsa','timba'].includes(opts.groove)?
          comping.play(reading.harmonyInput(score),support,{...opts,style:'base',...(opts.groove==='salsa'?{}:{hand:'atril',comp:'auto',bassMode:'auto'})}):support
        take=reading.original(score,band,backing,opts.swing)
      }else{
        const arrangement=comping.play(reading.harmonyInput(score),originalTake,{...opts,style:compare?'base':styles[selected][0]})
        take=compare?arrangement:reading.accompany(score,arrangement,opts.keepLower)
      }
      const right=score.written||score.notes
      const written=audio.phrase({...score,notes:right.concat(score.lower||[])},opts.swing)
      upperRows=written.slice(0,right.length)
      lowerRows=written.slice(right.length)
      const parts=audio.hands(score,take,opts)
      playedKeys=[keyIndex(parts.lead),keyIndex(parts.lower)]
      attackCount=parts.lead.length+parts.lower.length
      showParts()
      const played=audio.accompaniment(score,take)
      performedPiano=played.piano
      performedBass=played.bassLine
      $('comp').options[0].textContent=opts.groove==='salsa'?'Jazz en clave '+order.split('').join('–'):'Auto · '+({jazz:'Jazz',timba:'Timba',bossa:'Bossa'}[take.feel] || 'Base')
      $('bassMode').options[0].textContent=!compare&&styles[selected][0]==='pedal'?'Pedal':
        take.tumbao&&opts.groove==='salsa'?'Tumbao de salsa':take.tumbao?'Tumbao':['jazz','space'].includes(take.feel)?'Walking jazz':'Sostenido'
      $('bassMode').disabled=!compare && styles[selected][0]==='pedal'
    }
    function rebuild() {
      bars = notation.measures(score,take,octave*12)
      const unit = Math.max(41, Math.min(120, Math.max(...bars.map(b => Math.max(...b.parts.map(p => p.length))*23*notation.ticks/(b.end-b.start)))))
      const chordWidth = Math.min(320,Math.max(...take.chords.map(c=>(c.name.length*9.2+24)/Math.max(.25,c.dur))))
      scale = Math.max(chordWidth,unit, ...bars.map(b=>b.minScale||0), take.feel==='held'?58:82)
      $('scroll').style.minHeight=bars[0].height+38+'px'
      scale=Math.max(scale,view.clientWidth/score.beats)
      $('scroll').style.width = Math.max(1,scale*score.beats)+'px'
      $('key').textContent=score.key
      $('clefs').innerHTML = notation.clefs(score.meter,bars[0].register)
      cells = take.chords.map(c => {
        const b = el('button',take.source&&!score.chords.length&&!extra()?'Sin cifrado':c.name)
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
      const first = Math.min(bars.length-1,Math.max(0, Math.floor((view.scrollLeft/scale-(score.pickup||0))/score.barBeats)-2))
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
      if(!$('montuno').hidden){
        const side=pos<0?'Anacrusa':'Lado de '+order[Math.floor(pos*(pulse==='eighth'?2:1)/4)%2]
        if($('clave-side').textContent!==side)$('clave-side').textContent=side
      }
      const bar = pos < 0 ? 0 : Math.floor(pos/score.barBeats)+1
      const current=bars[Math.min(bars.length-1,bar-(pickup?0:1))]
      const localKey=current?.key||score.key
      if($('key').textContent!==localKey){
        $('key').textContent=localKey
        $('clefs').innerHTML=notation.clefs(score.meter,current.register)
      }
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
      if(take.source){
        const at=rows=>{
          const r=rows[indexAt(rows)]
          return r && r.at<=beat+1e-6 && r.at+r.dur>beat+1e-6 ? reading.keys(r).map(p=>p+12*octave) : []
        }
        const high=playing?playedKeys[0]():at(upperRows),low=playing?playedKeys[1]():at(lowerRows)
        const j=take.chords[0].at<=beat+1e-6?indexAt(take.chords):-1
        const sounding=line=>{
          const ev=line[indexAt(line)]
          return ev&&ev.at<=beat+1e-6&&beat<ev.at+ev.dur*(ev.gate??1)?ev:null
        }
        const actual=playing&&take.tumbao
        const chord=take.chords[j]
        const piano=actual?sounding(performedPiano):chord
        const bass=actual?sounding(performedBass):chord
        const signature=['A',bar,j,high,low,piano?.at,bass?.at,actual].join('/')
        if(signature===shownKey)return
        shownKey=signature
        cells[active]?.classList.remove('playing')
        cells[j]?.classList.add('playing')
        active=j
        $('edit').disabled=j<0
        $('guide').disabled=true
        $('current').textContent=pos<0?'A · Anacrusa':extra()?'A · Con acompañamiento':withLeft()?'A · Dos manos':'A · Partitura'
        $('symbol').textContent=(score.chords.length||extra())&&j>=0?take.chords[j].name:'—'
        const label=keys=>keys.map(p=>notation.pitch(p,localKey).label).join(' · ')||'Silencio'
        $('voices').textContent=(withLeft()?'Der.  ':'')+label(high)
        $('degrees').textContent=withLeft()?'Izq.  '+label(low):''
        const additions=[]
        if(take.addBass&&bass?.bass!=null)additions.push(bass.bass+12*octave)
        if(take.addPiano&&piano)additions.push(...piano.voicing.map(m=>m+12*octave))
        if(additions.length)$('degrees').textContent+=($('degrees').textContent?'  /  ':'')+'Acomp. '+label(additions)
        $('keys').innerHTML=notation.keyboard(low.concat(additions,high),localKey,low.length+additions.length)
        return
      }
      const hit=performedPiano[indexAt(performedPiano)], step=performedBass[indexAt(performedBass)]
      const audible=playing && hit && hit.at<=beat+1e-6 && beat<hit.at+hit.dur-1e-6
      const j = audible && hit.early?hit.chordIndex:indexAt(take.chords)
      const bassOn=playing&&step&&step.at<=beat&&beat<step.at+step.dur*(step.gate??1)
      if (beat + 1e-6 < take.chords[0].at) {
        cells[active]?.classList.remove('playing')
        active = -1
        $('current').textContent = 'Anacrusa'
        $('symbol').textContent = '—'
        $('voices').textContent = 'Sin acompañamiento'
        $('keys').innerHTML = notation.keyboard([],localKey)
        $('degrees').textContent=''
        $('guide').disabled=true
        $('edit').disabled = true
        return
      }
      $('edit').disabled = false
      const row=take.keepLower?lowerRows[indexAt(lowerRows)]:null
      const left=row && row.at<=beat+1e-6 && row.at+row.dur>beat+1e-6?reading.keys(row):[]
      const signature=[j,bassOn?step.at:'',audible?hit.at:'',playing,...left].join('/')
      if(signature===shownKey && active===j)return
      shownKey=signature
      cells[active]?.classList.remove('playing')
      cells[j]?.classList.add('playing')
      active = j
      const c = take.chords[j]
      if (!c) return
      $('current').textContent = 'A · '+(score.reading&&!score.chords.length?'Sin cifrado':base.chords[indexAt(base.chords)]?.name||'—')
      $('symbol').textContent = c.name
      const bass=bassOn?step.bass:playing&&take.tumbao?null:c.bass
      const hand=playing ? audible?hit.voicing:[] : c.voicing
      const keys=[...(take.keepLower?left:[bass]),...hand].filter(n=>n!=null).map(m=>m+octave*12)
      $('guide').disabled=!c.voicing.length
      $('voices').textContent=keys.map((m,i)=>take.keepLower&&i<left.length?notation.pitch(m,localKey).label:notation.chordPitch(m,localKey,take.keepLower||i||bass===c.bass?c.name:undefined,!take.keepLower&&!i).label).join(' · ') || 'Sin acompañamiento'
      $('degrees').textContent=hand.length?(audible&&hit.early?'Anticipación':'Piano')+'  ·  '+hand.map(p=>comping.degree(c.name,p)).join('   '):playing&&c.voicing.length?'Pausa del piano':''
      $('keys').innerHTML=notation.keyboard(keys,localKey,undefined,take.keepLower?left.length:1)
    }
    function ready() {
      const form=!$('pulse').hidden?'Tumbao a '+(pulse==='eighth'?'corcheas':'negras'):take.swing>50?'Swing '+take.swing+' %':take.source?'Lectura original':take.feel==='held'?'Sostenido':'Recto'
      const barCount=bars.length-(score.pickup?1:0)
      message((score.pickup?'Anacrusa + ':'')+barCount+(barCount===1?' compás':' compases')+' · '+attackCount+' ataques · '+form+
        (score.chords.length||compare&&score.reading ? '' : ' · Cifrado estimado · Revisa la base')+
        (take.fallback?' · '+take.fallback+(take.fallback===1?' posición sin abrir':' posiciones sin abrir'):''))
      update(false)
    }
    function load(next, source, at = 0, pages=[]) {
      const initial = reading.base(next)
      if (!initial.chords.length) throw Error('No hay suficientes acordes para el arreglo.')
      pause()
      for(const page of references)if(!pages.includes(page))URL.revokeObjectURL(page.url)
      references=pages
      score = next
      estimated=null
      if(!revising){
        backing={piano:false,bass:false}
        $('keepLower').checked=true
        if(score.reading){
          $('groove').value='none'
          $('swing').value='50'
          $('instrument').value=$('lowerInstrument').value='piano'
          configureDrums()
        }
        for(const c of channels){ c.muted=false;c.solo=false }
      }
      frozen=null
      original = next.chords
      base = initial
      file = source
      if(!revising)library.set()
      offset = at
      if(!revising||[next.written,next.lower].some(rows=>rows?.some(n=>n.midi>115)))octave=0
      press('oct',!!octave)
      beat = view.scrollLeft = 0
      $('bpm').value = tempo(score.bpm)
      if (+$('bpm').value !== score.bpm) score.warnings.push('Tempo ajustado al rango de 30 a 200 BPM.')
      $('title').textContent = score.title
      $('title').title = score.title
      $('meter').textContent = score.meter
      $('key').textContent = score.key
      $('part').hidden = !file || score.parts.length<2
      $('part').replaceChildren(...score.parts.map((p,i) => new Option(!i&&score.lower&&p.startsWith('Mano derecha')?'Ambas manos':p,i)))
      $('part').value = score.partIndex||0
      choose(selected,!!next.reading)
      ready()
    }
    function scanStatus(active,text,crop=false){
      $('scan-label').textContent=active?'Leyendo partitura':crop?'Seleccionar un fragmento':'No se pudo leer la partitura'
      $('scan-progress').hidden=!active
      $('scan-state').textContent=text
      $('choose-scan').hidden=active||crop
      $('scan-mode').closest('label').hidden=!crop
      if(!$('photo').open)$('photo').showModal()
    }
    function openReading(result){
      if(!result||!$('photo').open)return
      const {results=[],skipped=[],total}=result
      const next=result.score||reading.pages(results,skipped,total)
      const pages=results.map(r=>({url:URL.createObjectURL(r.image),pageNumber:r.number}))
      try{
        load(next,result.file||null,0,pages)
        $('photo').close()
        library.start()
      }catch(error){
        for(const page of pages)if(!references.includes(page))URL.revokeObjectURL(page.url)
        throw error
      }
    }
    async function read(source, index=0, exercise=false) {
      if (!source || sending || $('review').open) return
      pause()
      const id = ++loading
      message('Leyendo partitura…')
      const isPDF=root.EizyPDF.supports(source)
      try {
        pdf.clear()
        if(isPDF||root.EizyScan.supports(source)){
          $('scan-mode').value='auto'
          scanStatus(true,isPDF?'Abriendo el PDF en este dispositivo…':'Leyendo los pentagramas…')
          const result=isPDF?await pdf.open(source,{auto:true}):
            {results:[{suggestion:await root.EizyScan.read(source,'auto'),image:source}],total:1}
          if(id===loading)openReading(result)
          return
        }
        const next = await root.EizyHarmonyImport.read(source,index)
        if(id!==loading)return
        if($('photo').open)$('photo').close()
        if(next.written?.length)next.reading=next.chords.length?'text':'empty'
        load(next,source);if(!exercise)library.start()
      }catch(err){
        if(id!==loading)return
        if($('photo').open){
          scanStatus(false,err.message,!!err.canCrop)
          ready()
          return
        }
        $('part').value = score?.partIndex||0
        if(score)ready()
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
      editIndex = indexAt(take.source&&extra()&&!score.chords.length?take.chords:base.chords)
      $('name').value = (take.source&&extra()&&!score.chords.length?take.chords:base.chords)[editIndex].name
      $('name').setCustomValidity('')
      $('dialog').showModal()
      $('name').select()
    }
    $('close').onclick = () => $('dialog').close()
    $('name').oninput = () => $('name').setCustomValidity('')
    function changeChords(chords) {
      const next = { ...score, chords }
      if(score.reading)next.reading=chords.length?'reviewed':'empty'
      estimated=null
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
      changeChords((take.source&&extra()&&!score.chords.length?take.chords:base.chords).map((c,i) => ({at:c.at,dur:c.dur,name:i===editIndex?name:c.name})))
    }
    $('out').onclick = () => {
      try {
        download(notation.xml(score,take,options()),score.title+' - '+(compare?(take.source?'Original':'Base'):titles[selected])+'.musicxml','application/vnd.recordare.musicxml+xml')
        message('MusicXML · '+(take.source&&extra()?'Partitura y acompañamiento en pistas separadas.':take.source?(withLeft()?'Dos manos en partes separadas.':'Notas de la partitura original.'):take.keepLower?'Arreglo con la mano izquierda original.':'Melodía, voicings y bajo.'))
      } catch (err) { warn(err.message) }
    }

    $('midi').onclick=async()=>{
      const button=$('midi')
      button.disabled=true
      try{
        const name=score.title+' - '+(compare?(take.source?'Original':'Base'):titles[selected])+'.mid'
        const data=await root.EizyHarmonyMidi.encode(score,take,options())
        download(data,name,'audio/midi')
        message(salsa&&$('groove').value==='salsa'?'MIDI · Solo la clave independiente y el kick se exportan como notas de percusión. Usa Multipista para conservar los loops.':'MIDI · Pistas separadas. Ajusta la afinación en tu instrumento virtual.')
      }catch(err){warn(err.message)}
      finally{button.disabled=false}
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
      const result = await audio.render(score,take,{...opts,localBanks,signal})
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
          if (!data||c.box.hidden||c.id==='drums'&&opts.groove==='none')continue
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
    function switchPulse(choice){
      if(choice===pulse||sending)return
      pulse=choice
      return refreshBand()
    }
    if(salsa)for(const choice of ['23','32'])$('order'+choice).onclick=()=>{
      if(choice===order||sending)return
      salsa.orient(choice)
      return refreshBand()
    }
    // Swap only the band at the same audio sample for pulse and clave changes.
    async function refreshBand(){
      voiceArrangement()
      rebuild()
      library.save()
      if(!playing||!voices.length||stopAt<Infinity){refresh();return}
      renderJob?.abort()
      const job=renderJob=new AbortController()
      const opts=options()
      const previous=cached
      cached=null
      message('Preparando el tumbao…')
      try{
        const next=await audio.render(score,take,{...opts,localBanks,signal:job.signal,writtenStems:previous})
        if(job.signal.aborted||!playing)return
        const ctx=audioContext()
        const incoming=voices.map(v=>{
          if(v.c.id==='lead'||v.c.id==='lower'||!next[v.c.id])return v
          const data=next[v.c.id],source=ctx.createBufferSource(),gain=ctx.createGain()
          source.buffer=ctx.createBuffer(1,data.length,44100)
          source.buffer.copyToChannel(data,0)
          source.loop=loop
          source.connect(gain).connect(ctx.destination)
          return {source,gain,c:v.c}
        })
        const when=ctx.currentTime+.025
        const seconds=score.beats*60/currentBpm
        const position=Math.max(0,when-start)
        if(!loop&&position>=seconds){cached=next;return}
        for(const [i,v] of incoming.entries()){
          const old=voices[i]
          if(v===old)continue
          const level=activeGain(v.c)
          old.gain.gain.cancelScheduledValues(when)
          old.gain.gain.setValueAtTime(level,when)
          old.gain.gain.linearRampToValueAtTime(0,when+.012)
          old.source.stop(when+.014)
          v.gain.gain.setValueAtTime(0,when)
          v.gain.gain.linearRampToValueAtTime(level,when+.012)
          v.source.start(when,position%v.source.buffer.duration)
        }
        voices=incoming
        cached=next
        ready()
      }catch(err){
        if(!job.signal.aborted){pause();warn(err.message)}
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
      if (!octave && [score.notes,score.written,score.lower].some(rows=>rows?.some(n=>n.midi>115))) return warn('Una nota superaría el registro MIDI.')
      octave = 1-octave
      press('oct',!!octave)
      library.save()
      rebuild()
      refresh()
    }
    for (const id of ['bpm','swing','tune','instrument','lowerInstrument','keepLower','groove','clave','hand','comp','bassMode']) $(id).onchange = () => {
      $('bpm').value = tempo($('bpm').value)
      if(id==='clave'&&$('groove').value==='salsa')return refreshBand()
      const claveChoice=id==='hand'&&inClave()
      if(id==='hand'&&!claveChoice)otherHand=$('hand').value
      if(id==='comp'&&!['auto','montuno'].includes($('comp').value)&&inClave())$('hand').value=otherHand
      if(claveChoice){
        if($('comp').value!=='montuno')$('comp').value='auto'
        if(compare&&score.reading&&!backing.piano){
          backing.piano=true
          channel('piano').muted=false
        }
      }
      if(claveChoice&&$('groove').value==='salsa'&&voices.some(v=>v.c.id==='piano'))return refreshBand()
      if(id==='groove'||claveChoice&&$('groove').value!=='salsa'){
        if(claveChoice)$('groove').value='salsa'
        if($('groove').value==='salsa'){
          if(!inClave()){
            otherHand=$('hand').value
            $('hand').value='clave'
          }
          if(!salsa&&!$('clave').value)$('clave').value='son23'
          $('bassMode').value='auto'
          $('comp').value='auto'
          if(compare&&score.reading){
            backing.bass=true
            backing.piano=true
            channel('bass').muted=false
          }else if(withLeft())$('keepLower').checked=false
        }
        configureDrums()
      }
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
        const list = channels.filter(c => data[c.id] && !c.box.hidden && (c.id!=='drums'||opts.groove!=='none')).map(c => ({
          name: c.id==='lead'||c.id==='lower' ? c.name+' · '+$(c.id==='lead'?'instrument':'lowerInstrument').selectedOptions[0].textContent :
            c.id==='drums' ? 'Percusión · '+$('groove').selectedOptions[0].textContent : c.name,
          color:c.color, samples:data[c.id], volume:c.volume,
          muted:c.muted || (!c.solo && hasSolo())
        }))
        if(opts.salsa&&$('salsa-split').checked&&root.EizySalsa.enabled(opts.salsa).length>1){
          const n=root.EizySalsa.enabled(opts.salsa).length
          const index=list.findIndex(t=>t.samples===data.drums)
          if(index>=0){
            checkRoom(n+list.length-1,data.drums.length,offset)
            message('Separando la percusión de salsa…')
            const parts=await audio.salsaLayers(score,{...opts,signal:job.signal},data.drums.length)
            if(job.signal.aborted)return
            const bus=list[index]
            list.splice(index,1,...Object.entries(parts).map(([k,samples])=>({
              ...bus,name:salsa.labels[k]+' · Salsa',samples
            })))
          }
        }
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
        const {title,key,meter,beats,barBeats,notes,chords,pickup,written,lower,reading,report,form,barKeys}=score
        const settings={method:selected,base:compare,octave,pulse,keepLower:keepLeft(),hands:frozen?.hands}
        for(const k of ['swing','tune','groove','clave','instrument','lowerInstrument','hand','comp','bassMode'])settings[k]=$(k).value
        if(salsa&&settings.groove==='salsa'){
          settings.salsa=salsa.snapshot()
          settings.clave=root.EizySalsa.direction(settings.salsa)
        }
        if(reading)settings.backing={...backing}
        return {score:{title,key,meter,beats,barBeats,notes,chords,pickup,written,lower,reading,report,form,barKeys,bpm:tempo($('bpm').value),parts:[],warnings:[]},settings}
      },
      restore({score:stored,settings}){
        ++loading
        const double=['salsa','timba'].includes(settings.groove)&&!settings.salsa&&(stored.barBeats||4)*60/stored.bpm>=2.4
        pulse=settings.pulse==='eighth'||(!settings.pulse&&double)?'eighth':'quarter'
        load(stored,null)
        $('keepLower').checked=settings.keepLower!==false
        backing={piano:settings.backing?.piano===true,bass:settings.backing?.bass===true}
        for(const k of ['swing','tune','groove','clave','instrument','lowerInstrument','hand','comp','bassMode']){
          if(Array.from($(k).options).some(o=>o.value===settings[k]))$(k).value=settings[k]
        }
        if($('groove').value==='salsa'){
          if(salsa)salsa.restore(settings.salsa,settings.clave)
          else if(settings.salsa)$('clave').value=root.EizySalsa.direction(root.EizySalsa.clean(settings.salsa))
          if(!settings.hand)$('hand').value='clave'
        }
        configureDrums()
        if(!settings.comp&&$('groove').value!=='salsa'){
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
      $('rhythm-info').textContent=!hits.length?'En este cambio el piano no tiene un ataque escrito. Sigue el pulso hasta su próxima entrada.':
        (score.meter==='4/4'?(fine?'Subdivide cada pulso en «1 e y a». ':'Cuenta «1 y 2 y 3 y 4 y». ')+'Toca en '+rhythm.join(' · ')+'. ':'Sigue las entradas y los silencios de la línea violeta. ')+
        (hits[0]?.softChord?'Jazz en clave '+order.split('').join('–')+'. Deja sonar el acorde y escucha el espacio antes de responder. ':
          hits[0]?.claveSide?'Montuno '+order.split('').join('–')+'. Escucha las voces graves y agudas. ':'')+
        (take.swing>50?'La segunda corchea se retrasa con el swing. ':'')+
        (hits[0]?.early?'La primera entrada se adelanta al cambio de bajo. ':'')
      const noRoot=!c.voicing.some(n=>n%12===engine.parseChord(c.name)?.root)
      $('tip').textContent=(['drop','claveDrop'].includes($('hand').value) && c.voicing.length===4 && c.voicing.at(-1)-c.voicing[0]>=12?'Drop 2. La segunda voz desde arriba baja una octava para abrir el acorde. ':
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
    // Only render() receives these in-memory banks. They stay out of
    // projects, public scores, URLs, profile settings and MIDI exports.
    const localBanks=Object.create(null)
    const bankSlots=[['sax','Saxo alto','Síntesis'],['bass','Bajo','Contrabajo'],['piano','Piano','Yamaha C5']]
    const bankMessage=$('bank-message'),bankFile=$('bank-file')
    let bankPreview,bankTarget,bankBusy=false
    function stopPreview(){
      if(bankPreview){bankPreview.stop();bankPreview=null}
    }
    function previewBank(id){
      stopPreview()
      const ctx=audioContext(),buf=ctx.createBuffer(1,44100*2,44100)
      ctx.resume()
      const bank=localBanks[id],select=root.EizyBank.player(bank)
      const center={sax:69,piano:60,bass:40}[id]
      const region=bank.rules.reduce((a,b)=>Math.abs(a.pitch-center)<=Math.abs(b.pitch-center)?a:b)
      const key=Math.min(region.hi,Math.max(region.lo,region.pitch))
      for(const [i,v] of [.58,.98].entries()){
        const r=select(key,v)||region
        root.EizyBank.strike(r,buf.getChannelData(0),key,parseInt($('tune').value,10),44100*i,35000,.9,.21*v)
      }
      const node=bankPreview=ctx.createBufferSource()
      node.buffer=buf
      node.connect(ctx.destination)
      node.onended=()=>{if(node===bankPreview)bankPreview=null;node.disconnect()}
      node.start()
    }
    function updateBanks(){
      $('bank-list').replaceChildren()
      for(const [id,title,builtin] of bankSlots){
        const bank=localBanks[id],row=el('div',''),label=el('div','')
        label.append(el('strong',title),el('small',bank?bank.name+' · '+bank.count+' WAV':builtin+' · incluido'))
        row.append(label)
        function button(name,action){
          const b=el('button',name)
          b.setAttribute('aria-label',name+' · '+title)
          b.disabled=bankBusy
          b.onclick=action
          row.append(b)
        }
        if(bank){
          button('Probar',()=>previewBank(id))
          button('Quitar',()=>{
            stopPreview()
            delete localBanks[id]
            updateBanks()
            bankMessage.textContent='Sonido incluido restaurado para '+title.toLowerCase()+'.'
            refresh()
          })
        }
        button(bank?'Cambiar':'Cargar ZIP',()=>{
          bankTarget=id
          bankFile.value=''
          bankFile.click()
        })
        $('bank-list').append(row)
        for(const control of ['instrument','lowerInstrument']){
          const opt=$(control).querySelector('[value="'+id+'"]')
          opt.textContent=bank?title+' · local':id==='bass'?'Contrabajo':title
        }
      }
    }
    bankFile.onchange=async()=>{
      const file=bankFile.files[0],id=bankTarget
      if(!file||!id||bankBusy)return
      bankBusy=true
      stopPreview()
      updateBanks()
      bankMessage.textContent='Leyendo las muestras en este dispositivo…'
      try{
        const bank=await root.EizyBank.load(await root.EizyBankZip.open(file))
        if(sending)throw Error('Termina el envío a Multipista y vuelve a cargar el banco.')
        localBanks[id]=bank
        bankMessage.textContent=({sax:'Elige «Saxo alto · local» en Melodía.',bass:'Banco activo en la pista de bajo.',piano:'Banco activo en los voicings y las partes de piano.'})[id]+
          (bank.ignored.length?' Ajustes omitidos en la reproducción básica, entre ellos '+bank.ignored.slice(0,3).join(', ')+'.':'')
        refresh()
      }catch(e){bankMessage.textContent=e.message||'No se pudo abrir el ZIP.'}
      finally{bankBusy=false;bankFile.value='';updateBanks()}
    }
    $('personal').addEventListener('close',stopPreview)
    updateBanks()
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
    $('scan').onclick=()=>$('image').click()
    function showSigns(){
      const staff=[...(score.written||score.notes),...(score.lower||[])]
      const hints=$('sign-list'),form=score.form
      hints.replaceChildren()
      const add=(title,text)=>{
        const block=el('div','')
        block.append(el('dt',title),el('dd',text))
        hints.append(block)
      }
      $('sign-where').textContent=score.title
      if(form){
        const offset=score.pickup?0:1
        const path=form.order.map((bar,i)=>bar+offset+(form.source[i]===bar?'':' (como '+(form.source[i]+offset)+')'))
        const head=score.pickup?1:0
        add('Recorrido · '+(form.count-head)+' compases escritos · '+(path.length-head)+' al tocar',path.slice(0,96).join(' → ')+(path.length>96?' → …':''))
        const guide=[]
        if(score.pickup)guide.push('El compás 0 es la anacrusa.')
        if(form.labels.includes('backward'))guide.push('Las barras con puntos indican el tramo que vuelve a sonar.')
        if(form.labels.includes('repeatBars'))guide.push('El símil (%) indica que se repite el contenido de uno o varios compases anteriores.')
        if(form.labels.includes('endings'))guide.push('Las casillas numeradas indican qué final toca en cada vuelta.')
        if(form.labels.includes('jump'))guide.push('D.C. vuelve al principio y D.S. vuelve al signo.')
        if(form.labels.includes('toCoda'))guide.push('Al volver, «To Coda» lleva a la coda.')
        if(form.labels.includes('fine'))guide.push('Fine marca el final.')
        if(guide.length)add('Repeticiones y saltos',guide.join(' '))
      }
      const shapes=['Máxima','Longa','Cuadrada','Redonda','Blanca','Negra','Corchea','Semicorchea','Fusa','Semifusa','Garrapatea','Semigarrapatea','1/512','1/1024']
      const types='maxima long breve whole half quarter eighth 16th 32nd 64th 128th 256th 512th 1024th'.split(' ')
      const figures=new Set(),marks=new Set(),levels=new Set(),slurs=new Set()
      for(const r of staff){
        const [a,b]=r.tupletRatio||[1,1]
        let idx=types.indexOf(r.figure),dots=r.dots||0
        if(idx<0)for(let d=0;d<=4;d++){
          const j=Math.log2(32*(2-2**-d)*b/(a*r.dur))
          if(Math.abs(j-Math.round(j))<.0001&&shapes[Math.round(j)]){idx=Math.round(j);dots=d;break}
        }
        const label=idx<0?Number(r.dur.toFixed(3))+' pulsos':shapes[idx]+(dots===1?' con puntillo':dots?' con '+dots+' puntillos':'')
        figures.add((r.midi==null?'Silencio · ':'')+label+(a===b?'':' ('+a+' en '+b+')'))
        for(const m of r.marks||[])if(root.EizySigns.names[m])marks.add(root.EizySigns.names[m])
        if(r.tie||r.tieKeys?.length)slurs.add('La prolongación suma duraciones de una misma altura sin otro ataque.')
        if(r.slurStart||r.slurStarts)slurs.add('La ligadura de expresión une una frase y conserva cada ataque.')
        if(r.grace?.length)marks.add('Notas de adorno')
        if(r.tremolo)marks.add('Trémolo')
        if(r.glissStart)marks.add(r.glissStart==='slide'?'Slide':'Glissando')
        if(r.dynamic)levels.add(r.dynamic)
      }
      const join=list=>[...list].slice(0,36).join(' · ')+(list.size>36?' …':'')
      add('Figuras y silencios',join(figures))
      if(score.barKeys)add('Armaduras',score.barKeys.map((key,i)=>i&&score.barKeys[i-1]===key?'':key+' desde el compás '+(i+(score.pickup?0:1))).filter(Boolean).slice(0,20).join(' · '))
      if(slurs.size)add('Ligaduras',[...slurs].join(' '))
      if(marks.size)add('Articulaciones, adornos y otros signos',join(marks))
      if(levels.size)add('Dinámica',join(levels))
      add('Cifrado',score.chords.length?join(new Set(score.chords.map(c=>c.name))):'Sin acordes escritos reconocidos.')
      $('sign-note').textContent=(score.report?'En una foto o PDF pueden faltar signos. Compara la lectura con el original. ':'')+
        'Los adornos se interpretan dentro del pulso. El calderón y algunas indicaciones técnicas se muestran sin cambiar el tempo ni simular su efecto.'
      $('signs-panel').showModal()
    }
    $('signs').onclick=showSigns
    // Route an elementary, self-contained scale exercise through the real
    // MusicXML importer. No capture, external score or saved session needed.
    function signsStudy(){
      const note=(step,d=1,sign='',tie='')=>'<note><pitch><step>'+step+'</step><octave>5</octave></pitch><duration>'+d+'</duration>'+
        (tie?'<tie type="'+tie+'"/>':'')+(sign?'<notations>'+sign+'</notations>':'')+'</note>'
      const chord=(step,kind)=>'<harmony><root><root-step>'+step+'</root-step></root><kind>'+kind+'</kind></harmony>'
      const bar=(i,content)=>'<measure number="'+i+'">'+content+'</measure>'
      const volta=(i,end)=>'<barline location="'+(end?'right':'left')+'"><ending number="'+i+'" type="'+(end?'stop':'start')+'"/>'+
        (end&&i===1?'<repeat direction="backward"/>':'')+'</barline>'
      const simile=type=>'<attributes><measure-style><measure-repeat type="'+type+'">'+(type==='start'?1:'')+'</measure-repeat></measure-style></attributes>'
      const source='<score-partwise version="4.0"><work><work-title>Signos en do mayor</work-title></work>'+
        '<part-list><score-part id="A"><part-name>Escala</part-name></score-part></part-list><part id="A">'+
        bar(1,'<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'+
          '<barline location="left"><repeat direction="forward"/></barline>'+
          '<direction><direction-type><dynamics><mf/></dynamics></direction-type><sound tempo="104"/></direction>'+chord('C','major-seventh')+
          note('C',1,'<articulations><accent/></articulations>')+note('D',1,'<articulations><staccato/></articulations>')+
          note('E',1,'<slur type="start"/>')+note('F',1,'<slur type="stop"/>'))+
        bar(2,simile('start')+'<note><rest measure="yes"/><duration>4</duration></note>')+
        bar(3,simile('stop')+chord('D','minor-seventh')+note('F',1,'','start')+note('F',1,'','stop')+
          '<note><grace slash="yes"/><pitch><step>F</step><octave>5</octave></pitch><type>eighth</type></note>'+
          note('E')+note('D',1,'<articulations><tenuto/></articulations>'))+
        bar(4,volta(1,false)+chord('G','dominant')+note('D',2,'<ornaments><trill-mark/></ornaments>')+note('G',2)+volta(1,true))+
        bar(5,volta(2,false)+chord('C','major-seventh')+note('E',1,'<ornaments><turn/></ornaments>')+note('D')+
          note('C',2,'<fermata/>')+volta(2,true))+'</part></score-partwise>'
      read(new File([source],'Signos.musicxml'),0,true)
    }
    // Reuse the existing four-bar scale exercise for two-handed practice.
    function playStudy(){
      const demo=study()
      demo.title='Do mayor a dos manos'
      demo.reading='text'
      demo.written=demo.notes.map(n=>({...n}))
      demo.lower=[[48,52,55],[50,53,57],[43,47,50],[48,52,55]].map((keys,i)=>({at:i*4,dur:4,midi:keys.at(-1),keys}))
      if($('photo').open)$('photo').close()
      load(demo,null)
    }
    $('demo').onclick=()=>{document.getElementById('guide').close();if(openPanel())playStudy()}
    $('pick').onclick=()=>$('image').click()
    $('image').onchange=e=>{read(e.target.files[0]);e.target.value=''}
    let candidate,references=[],revising=false,chartEdited=false
    const pdf=root.EizyPDF.mount({
      notice:msg=>{ $('scan-state').textContent=msg },
      found(suggestion,image,number){openReading({results:[{suggestion,image,number}],total:1})},
      batch(results,skipped){openReading({results,skipped,total:results.length+skipped.length})}
    })
    $('pdf-replace').onclick=()=>$('image').click()
    $('pdf-part').onchange=()=>{ $('source').src=references[+$('pdf-part').value].url }
    const scanKey=$('scan-key'),durations=[[.125,'Fusa'],[1/6,'Semicorchea de tresillo'],[.1875,'Fusa con punto'],[.25,'Semicorchea'],[1/3,'Corchea de tresillo'],[.375,'Semicorchea con punto'],[2/3,'Negra de tresillo'],[4/3,'Blanca de tresillo'],[.5,'Corchea'],[.75,'Corchea con punto'],[1,'Negra'],[1.5,'Negra con punto'],[2,'Blanca'],[3,'Blanca con punto'],[4,'Redonda']]
    for(const key of 'C Db D Eb E F F# G Ab A Bb B'.split(' ')){
      scanKey.add(new Option(key,key));scanKey.add(new Option(key+'m',key+'m'))
    }
    let editTones,visibleLine='notes'
    const rowData=new WeakMap()
    const tones=$('tones')
    function tone(pitch,linked=false){
      const row=el('div',''),pick=el('select',''),check=el('input',''),label=el('label','Ligar'),del=el('button','×')
      pick.setAttribute('aria-label','Altura')
      for(let i=Math.min(21,pitch);i<=Math.max(108,pitch);i++)pick.add(new Option(notation.pitch(i,scanKey.value).label,i))
      pick.value=pitch
      check.type='checkbox'
      check.checked=linked
      label.prepend(check)
      del.setAttribute('aria-label','Quitar altura')
      del.onclick=()=>{row.remove();$('tone-add').disabled=false}
      row.append(pick,label,del)
      tones.append(row)
      $('tone-add').disabled=tones.childElementCount>=12
    }
    $('tone-add').onclick=()=>{
      const pitches=[...tones.querySelectorAll('select')].map(p=>+p.value)
      const base=visibleLine==='lower-notes'?48:60
      let next=pitches.length?Math.max(...pitches)+3:base
      if(next>108)next=base
      while(pitches.includes(next))next++
      tone(next)
    }
    $('rest').onclick=()=>{editTones([],[]);$('pitches').close()}
    $('tone-set').onclick=()=>{
      const keys=[],tied=[]
      for(const row of tones.children){
        const value=+row.firstChild.value
        if(keys.includes(value)){
          $('tone-error').textContent='Hay dos notas con la misma altura.'
          return
        }
        keys.push(value)
        if(row.querySelector('input').checked)tied.push(value)
      }
      editTones(keys.sort((a,b)=>a-b),tied.sort((a,b)=>a-b))
      $('pitches').close()
    }
    function noteRow(note,after,list=$(visibleLine)){
      const row=el('div',''),pitch=el('button',''),duration=el('select',''),arc=el('select','')
      pitch.className='pitch'
      duration.setAttribute('aria-label','Figura')
      for(const [d,label] of durations)duration.add(new Option(label,d))
      if(!durations.some(([d])=>d===note.dur))duration.add(new Option(+note.dur.toFixed(4)+' pulsos',note.dur))
      duration.value=note.dur
      arc.setAttribute('aria-label','Ligadura de expresión')
      for(const [id,label] of [['','Sin fraseo'],['start','Inicio de frase'],['end','Fin de frase'],['both','Fin e inicio']])
        arc.add(new Option(label,id))
      arc.value=note.slurStart?(note.slurEnd?'both':'start'):note.slurEnd?'end':''
      function setKeys(keys,tied){
        const label=keys.map(p=>notation.pitch(p,scanKey.value).label+(tied.includes(p)?'‿':'')).join(' · ')||'Silencio'
        pitch.textContent=label
        pitch.title=label
        pitch.setAttribute('aria-label','Editar alturas · '+label)
        arc.disabled=!keys.length
        if(arc.disabled)arc.value=''
        rowData.set(row,{keys,tied,duration,arc,setKeys,note})
      }
      setKeys(reading.keys(note),reading.ties(note))
      pitch.onclick=()=>{
        const {keys,tied}=rowData.get(row)
        editTones=setKeys
        tones.replaceChildren()
        for(const key of keys)tone(key,tied.includes(key))
        if(!keys.length)tone(list.id==='h-lower-notes'?48:60)
        $('tone-error').textContent=''
        $('pitches').showModal()
      }
      if(note.inferred){row.className='h-estimate';row.title='Silencio estimado para completar el compás'}
      const plus=el('button','+'),del=el('button','×')
      plus.setAttribute('aria-label','Insertar nota después')
      del.setAttribute('aria-label','Quitar figura')
      plus.onclick=()=>noteRow({midi:visibleLine==='lower-notes'?48:60,dur:1},row)
      del.onclick=()=>row.remove()
      row.append(pitch,duration,arc,plus,del)
      if(after)after.after(row)
      else list.append(row)
    }
    const eachLine=['notes','lower-notes']
    scanKey.onchange=()=>{
      for(const id of eachLine)for(const row of $(id).children){
        const {keys,tied,setKeys}=rowData.get(row)
        setKeys(keys,tied)
      }
    }
    $('add').onclick=()=>{
      noteRow({midi:visibleLine==='lower-notes'?48:60,dur:1})
      $(visibleLine).lastChild.scrollIntoView({block:'nearest'})
    }
    function tab(id){
      const chart=id==='chart'
      if(!chart)visibleLine=id
      $('reading-chart').hidden=!chart
      $('add').hidden=$('note-hint').hidden=chart
      for(const line of eachLine)$(line).hidden=id!==line
      press('notes-tab',id==='notes')
      press('lower-tab',id==='lower-notes')
      press('chart-tab',chart)
    }
    $('notes-tab').onclick=()=>tab('notes')
    $('lower-tab').onclick=()=>tab('lower-notes')
    $('chart-tab').onclick=()=>tab('chart')
    const barSize=()=>{
      const [n,d]=$('scan-time').value.split('/').map(Number)
      return n*4/d
    }
    function position(row,at){
      const bar=barSize(),start=candidate.pickup
      const index=at<start?-1:Math.floor((at-start+.00001)/bar)
      row.children[1].value=index+1
      row.children[2].value=+(at-(index<0?0:start+index*bar)+1).toFixed(6)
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
          input.type='number';input.min=label==='Compás'&&candidate.pickup?0:1
          input.step=label==='Compás'?'1':'any'
        }
        row.append(input)
      }
      position(row,chord.at)
      row.oninput=()=>{
        chartEdited=true
        const number=Number(row.children[1].value)
        row.dataset.at=(number?candidate.pickup+(number-1)*barSize():0)+Number(row.children[2].value)-1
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
      chordRow({name:'',at:last?+last.dataset.at+barSize():candidate.pickup})
      $('chart-items').lastElementChild.firstElementChild.focus()
    }
    const figures=(line='notes')=>[...$(line).children].map(row=>{
      const {keys,tied,duration,arc,note}=rowData.get(row),kind=arc.value
      const extra=root.EizySigns.copy(note)
      if(!['both','start'].includes(kind))delete extra.slurStarts
      if(!['both','end'].includes(kind))delete extra.slurEnds
      if(+duration.value!==note.dur){delete extra.dots;delete extra.figure;delete extra.tupletRatio}
      if(!keys.length){delete extra.grace;delete extra.tremolo;delete extra.glissStart;delete extra.glissEnd}
      return {...extra,keys,midi:keys.at(-1)??null,dur:+duration.value,tieKeys:tied,
        slurStart:kind==='start'||kind==='both',slurEnd:kind==='end'||kind==='both'}
    })
    function canReview(s){
      return !!s.written && reading.toEditor(s.written).length+reading.toEditor(s.lower).length<=1536
    }
    $('photo').onclose=()=>{
      if($('photo').open)return
      ++loading
      pdf.clear()
      ready()
    }
    $('review').onclose=()=>{
      if($('review').open)return
      $('source').removeAttribute('src')
      $('original-page').removeAttribute('src')
      for(const id of ['pdf-part','notes','lower-notes','chart-items'])$(id).replaceChildren()
      candidate=null;revising=false;ready()
    }
    // Construct controls only for an explicit edit, never during import.
    function review(next){
      const top=reading.toEditor(next.written),low=reading.toEditor(next.lower)
      if(top.length+low.length>1536)throw Error('El editor admite hasta 1536 figuras.')
      candidate={title:next.title,form:next.form,barKeys:next.barKeys,report:next.report,parts:[],partIndex:0,pickup:next.pickup||0,
        bpm:tempo($('bpm').value),warnings:[...next.warnings],reading:next.reading}
      chartEdited=false
      $('check').textContent=''
      if(!Array.from($('scan-time').options).some(o=>o.value===next.meter))$('scan-time').add(new Option(next.meter,next.meter))
      $('scan-time').value=next.meter||'4/4'
      if(!Array.from(scanKey.options).some(o=>o.value===next.key))scanKey.add(new Option(next.key,next.key))
      scanKey.value=next.key
      for(const id of ['notes','lower-notes','chart-items'])$(id).replaceChildren()
      $('source').hidden=!references.length
      if(references.length)$('source').src=references[0].url
      $('pdf-fragments').hidden=references.length<2
      $('pdf-part').replaceChildren(...references.map((clip,i)=>new Option('Pág. '+clip.pageNumber,i)))
      for(const n of top)noteRow(n,null,$('notes'))
      for(const n of low)noteRow(n,null,$('lower-notes'))
      for(const c of next.chords)chordRow(c)
      const rows=top.concat(low),nChords=$('chart-items').childElementCount
      $('detected').textContent=(low.some(n=>n.midi!=null)?'Dos manos':'Un pentagrama')+
        ' · '+rows.reduce((sum,n)=>sum+reading.keys(n).length,0)+' notas · '+rows.filter(n=>n.midi==null).length+' silencios · '+
        rows.filter(n=>reading.ties(n).length||n.slurStart).length+' ligaduras · '+nChords+' acordes'+
        (candidate.warnings.some(w=>w.includes('añadieron silencios'))?' · Silencios estimados en rosa':'')
      $('chart-report').textContent=nChords?'Acorde · Compás · Pulso de negra. El primer pulso es 1.'+(candidate.pickup?' La anacrusa es el compás 0.':''):
        'Sin cifrado legible. A conserva las notas escritas. B puede estimar la armonía.'
      $('apply').textContent='Actualizar base'
      $('notes-tab').textContent=low.length?'Derecha':'Melodía'
      $('review-title').textContent='Revisar partitura'
      tab('notes')
      $('notes').scrollTop=0
      $('review').showModal()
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
      $('revise').hidden=!canReview(score)
      $('reference').showModal()
    }
    $('correct').onclick=$('revise').onclick=()=>{
      $('reference').close()
      revising=true
      try{review(score)}catch(err){revising=false;warn(err.message)}
    }
    $('apply').onclick=()=>{
      try{
        if($('notes').childElementCount+$('lower-notes').childElementCount>1536)throw Error('El límite es de 1536 figuras por arreglo.')
        const marks=[...$('chart-items').children].map(row=>{
          const [name,measure,beat]=row.querySelectorAll('input')
          const length=+measure.value===0?candidate.pickup:barSize()
          if(measure.value===''||!Number.isInteger(+measure.value)||+measure.value<0||+beat.value<1||+beat.value>=length+1)
            throw Error('Revisa el compás y el pulso de '+name.value+'.')
          return {name:name.value,at:+row.dataset.at}
        })
        const result=reading.assemble(figures(),marks,$('scan-time').value,figures('lower-notes'),score)
        if(result.meter!==score.meter||Math.abs(score.beats-result.beats)>1e-5||scanKey.value!==score.key){
          delete candidate.form
          delete candidate.barKeys
        }
        const origin=!marks.length?'empty':chartEdited?'reviewed':candidate.reading
        load({...candidate,...result,reading:origin,key:scanKey.value},null,offset,references.slice())
        $('review').close()
        library.save(true)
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
      pause() { ++loading; salsa?.close(); pause(); cached=null },
      accepts:f=>root.EizyPDF.supports(f)||root.EizyScan.supports(f)||/\.(midi?|musicxml|mxl|xml)$/i.test(f.name),
      import:read,
      show() {
        if (!score && new URLSearchParams(location.search).get('practica')==='signos')signsStudy()
        else if (!score && new URLSearchParams(location.search).get('practica')==='dos-manos')playStudy()
        else if(!score&&new URLSearchParams(location.search).get('base')==='salsa'){
          $('groove').value='salsa'
          const entry=new URLSearchParams(location.search)
          $('hand').value=entry.get('voicing')==='drop2'?'claveDrop':'clave'
          const blend=entry.get('mezcla')
          if(!salsa)$('clave').value=entry.get('clave')==='32'?'son32':'son23'
          else if(entry.get('kit')==='auto'||Object.hasOwn(root.EizySalsa.blends,blend))salsa.kitStudy(entry.get('clave'),blend)
          else if(['23','32'].includes(entry.get('clave')))salsa.orient(entry.get('clave'),false)
          pulse=entry.get('pulso')==='corchea'?'eighth':'quarter'
          configureDrums()
          load({...study(),bpm:entry.get('kit')==='auto'?100:entry.has('pulso')?90:145},null)
          if(!entry.has('pulso'))salsa?.open()
        }else if (!score) load(study(),null)
        else rebuild()
      },
      transcription
    }
  }
  root.EizyHarmony = { mount }
})(globalThis)
