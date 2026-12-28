;(function(root){
  'use strict'
  const salsa=root.EizySalsa
  const labels={mix:'Mix',kit:'Drum kit',kick:'Kick',bongo:'Bongó',conga:'Congas',bell:'Campana',
    guiro:'Güiro',maraca:'Maracas',clave:'Clave',cabasa:'Cabasa',guira:'Güira'}
  const $=id=>document.getElementById('sa-'+id)
  const main=id=>document.getElementById('h-'+id)
  const storage='eizy.harmony.salsa.v1'
  const rate=44100
  function pulseControls(prefix,change){
    const node=id=>document.getElementById(prefix+'-'+id)
    for(const key of ['quarter','eighth'])node(key).onclick=()=>change(key)
    return (pulse,bpm)=>{
      for(const key of ['quarter','eighth'])node(key).setAttribute('aria-pressed',pulse===key)
      node('pulse-rate').textContent=bpm*(pulse==='eighth'?2:1)+' pulsos/min'
    }
  }
  function mount({pause,audioContext,icon,fill,tempo,apply,getPulse}){
    const dialog=main('salsa'), openButton=main('salsa-open'), rows={}
    const blends=Array.from(dialog.querySelectorAll('[data-blend]'))
    const presets=Array.from(dialog.querySelectorAll('[data-sa]'))
    let current=salsa.clean(), draft, request=0, timer, raf, player, playing=false, rendered, bpm, pulse
    const showPulse=pulseControls('sa',next=>{
      if(next===pulse)return
      pulse=next
      refresh()
    })
    salsa.blend(current,'jazz')
    try{const saved=localStorage.getItem(storage);if(saved)current=salsa.clean(JSON.parse(saved))}catch{}
    function sync(){
      const active=main('groove').value==='salsa'
      openButton.hidden=!active
      main('clave').closest('label').hidden=active
      const layers=salsa.enabled(current).map(k=>labels[k])
      openButton.title=layers.join(' + ')||'Sin instrumentos'
      main('salsa-send').hidden=!active||layers.length<2
      if(!active)close()
    }
    function draw(samples){
      const canvas=$('wave'), ctx=canvas.getContext('2d'), w=canvas.width, h=canvas.height
      ctx.clearRect(0,0,w,h)
      for(let i=0;i<16;i++){
        ctx.fillStyle=i%4?'#ffffff14':'#ffffff40'
        ctx.fillRect(i*w/16,0,i%4?1:2,h)
      }
      if(!samples)return
      const n=samples.length
      const grad=ctx.createLinearGradient(0,0,w,0)
      grad.addColorStop(0,'#ffa8bf');grad.addColorStop(.65,'#fc6995');grad.addColorStop(1,'#efaa87')
      ctx.fillStyle=grad
      for(let x=0;x<w;x+=4){
        let peak=0
        const end=Math.min(n,Math.ceil(n*(x+4)/w))
        for(let j=Math.floor(n*x/w);j<end;j++)peak=Math.max(peak,Math.abs(samples[j]))
        const extent=Math.max(1,Math.sqrt(peak)*h*.88)
        ctx.fillRect(x,h/2-extent,2.8,2*extent)
      }
    }
    function clock(){
      if(!player)return
      const phase=Math.max(0,player.ctx.currentTime-player.start)/player.duration%1
      $('cursor').style.left=phase*100+'%'
      raf=requestAnimationFrame(clock)
    }
    function silence(){
      if(player){
        const {ctx,gain,source}=player
        gain.gain.cancelScheduledValues(ctx.currentTime)
        gain.gain.setTargetAtTime(0,ctx.currentTime,.003)
        source.stop(ctx.currentTime+.021)
        player=null
      }
      cancelAnimationFrame(raf)
      $('cursor').hidden=true
    }
    function stop(){
      playing=false
      silence()
      $('listen').innerHTML=icon('play')+'Escuchar'
    }
    function play(samples){
      const ctx=audioContext(), source=ctx.createBufferSource(), gain=ctx.createGain()
      source.buffer=ctx.createBuffer(1,samples.length,rate)
      source.buffer.copyToChannel(samples,0)
      source.loop=true
      source.connect(gain).connect(ctx.destination)
      const start=ctx.currentTime+.005, duration=samples.length/rate
      // Keep the written beat under the cursor. The preview length may
      // double for a long break or halve on a pulse change.
      const elapsed=player?Math.max(0,start-player.start)*player.bpm/bpm:0
      const offset=elapsed%duration
      silence()
      gain.gain.setValueAtTime(0,start)
      gain.gain.linearRampToValueAtTime(1.8,start+.009)
      source.start(start,offset)
      player={source,gain,ctx,bpm,duration,start:start-elapsed}
      $('cursor').hidden=false
      clock()
    }
    function failure(error){
      stop()
      $('status').textContent=error.message||'No se pudo reproducir la base.'
    }
    function refresh(delay=0){
      clearTimeout(timer)
      const id=++request, selectedPulse=pulse
      showPulse(pulse,bpm)
      const data=salsa.clean(draft), keys=salsa.enabled(data)
      const kit=salsa.kitClock(data,bpm,pulse)
      for(const k of salsa.names){
        const option=rows[k].select.selectedOptions[0]
        if(!option)continue
        const meta=salsa.bank[k].find(m=>m.id===data[k].id)
        option.title=meta.name+'.wav'+(meta.bpm?' · '+meta.bpm+' BPM de origen':'')
        rows[k].select.title=option.title+' · '+kit.rates[k]+' BPM en la mezcla'
      }
      const steady=keys.filter(k=>kit.factors[k]===2)
      $('rates').textContent=steady.length?steady.map(k=>labels[k]).join(' + ')+' a '+bpm/(pulse==='eighth'?1:2)+' BPM · Base a '+bpm*(pulse==='eighth'?2:1)+' BPM':''
      $('rates').hidden=!steady.length
      for(const button of blends)button.setAttribute('aria-pressed',salsa.matches(data,button.dataset.blend))
      $('kit-clock').hidden=!data.kit.on
      $('kit-rate').value=data.kitRate||'auto'
      $('kit-bpm').textContent=kit.bpm+' BPM · '+(kit.factor===2?'Medio tiempo':'Con la base')
      rendered=null
      $('listen').disabled=!keys.length
      $('apply').disabled=!keys.length
      if(!keys.length){
        stop();draw(null)
        $('status').textContent='Activa un instrumento para empezar.'
        return
      }
      $('status').textContent='Preparando la base…'
      const check=async()=>{if(id!==request)throw Error('Mezcla actualizada')}
      timer=setTimeout(async()=>{
        try{
          const beat=rate*60/bpm
          const samples=new Float32Array(Math.round(beat*kit.preview))
          await salsa.fill(samples,{pickup:0},beat,data,check,undefined,null,selectedPulse)
          await root.EizyHarmonyAudio.levelKit(samples,check)
          if(id!==request)return
          rendered=samples
          draw(samples)
          $('status').textContent=keys.length===1?labels[keys[0]]+' en solo':keys.length+' pistas activas'
          if(playing)play(samples)
        }catch(err){if(id===request)failure(err)}
      },delay)
    }
    $('listen').onclick=async()=>{
      if(playing)return stop()
      playing=true
      $('listen').innerHTML=icon('stop')+'Detener'
      try{
        await audioContext().resume()
        if(!playing||!dialog.open)return
        if(rendered&&!player)play(rendered)
        else if(!rendered)refresh()
      }catch(err){failure(err)}
    }
    function update(delay=0){
      const keys=salsa.enabled(draft)
      for(const k of salsa.names){
        const item=draft[k],row=rows[k]
        row.toggle.setAttribute('aria-pressed',item.on)
        row.root.classList.toggle('sa-on',item.on)
        row.solo.setAttribute('aria-pressed',keys.length===1&&keys[0]===k)
        row.select.value=item.id
        row.select.title=row.select.selectedOptions[0].title
        row.level.value=item.level
        fill(row.level)
        row.output.value=item.level+'%'
      }
      for(const p of presets){
        const group=salsa.presets[p.dataset.sa]
        p.setAttribute('aria-pressed',keys.length===group.length&&keys.every(k=>group.includes(k)))
      }
      const order=salsa.direction(draft).endsWith('32')?'3–2':'2–3'
      $('pattern').options[0].textContent=(draft.mix.on&&salsa.hasClave(draft)?'En el mix':'Silenciada')+' · '+order
      $('pattern').options[1].textContent='Original · '+order
      $('pattern').value=draft.clave.on?draft.pattern:''
      $('hint').textContent=draft.mix.on?
        (salsa.hasClave(draft)?'Este mix ya incluye la clave. Elige otro patrón para pasar a pistas separadas.':'Elige un patrón para pasar del mix a pistas separadas.'):
        !draft.clave.on?'La base sigue en '+order+' aunque silencies la clave.':
        draft.pattern==='original'?'Toma original de son con sus acentos.':
        draft.clave.id===168?'Patrón con el golpe aislado de clave.':'Patrón con un golpe recortado de la toma de clave.'
      refresh(delay)
    }
    function turnOn(k){
      salsa.toggle(draft,k,true)
      if(!draft[k].level)draft[k].level=100
    }
    function select(keys){
      salsa.choose(draft,keys)
      for(const k of keys)if(!draft[k].level)draft[k].level=100
      update()
    }
    for(const k of salsa.names){
      const el=document.createElement('div'), name=labels[k]
      el.className='sa-layer'
      el.innerHTML='<button class="sa-toggle"><i></i>'+name+'</button>'+
        '<button class="sa-solo" aria-label="Solo '+name+'">Solo</button>'+
        '<select aria-label="Toma de '+name+'"></select>'+
        '<input type="range" aria-label="Nivel de '+name+'" min="0" max="150" step="1"><output></output>'
      const [toggle,solo,selectTake,level,output]=el.children
      for(const item of salsa.bank[k]){
        const label=item.name.replace(/^Salsa /,'').replace('Guido','Güiro').replace('Guidera','Güira')
          .replace('Cumbia Cabassa','Cabasa · Cumbia').replace('Bongo','Bongó')
        const option=new Option(label+(item.bpm&&item.bpm!==145?' · '+item.bpm+' BPM de origen':''),item.id)
        option.title=item.name+'.wav'
        selectTake.add(option)
      }
      toggle.onclick=()=>{
        if(!draft[k].on)turnOn(k)
        else salsa.toggle(draft,k,false)
        update()
      }
      solo.onclick=()=>select([k])
      selectTake.onchange=()=>{
        draft[k].id=+selectTake.value
        if(k==='clave'&&draft[k].id===168&&draft.pattern==='original')draft.pattern='son'+salsa.direction(draft).slice(-2)
        turnOn(k);update()
      }
      level.oninput=()=>{
        if(!draft[k].on&&+level.value)turnOn(k)
        draft[k].level=+level.value
        update(65)
      }
      rows[k]={root:el,toggle,solo,select:selectTake,level,output}
      $('layers').append(el)
      if(k==='kit')$('layers').append($('kit-clock'))
    }
    for(const button of blends)button.onclick=()=>{
      salsa.blend(draft,button.dataset.blend)
      update()
    }
    for(const p of presets)p.onclick=()=>select(salsa.presets[p.dataset.sa])
    $('pattern').onchange=()=>{
      if(draft.mix.on)for(const k of salsa.presets.stems)turnOn(k)
      const order=salsa.direction(draft).slice(-2)
      draft.pattern=$('pattern').value
      salsa.orient(draft,draft.pattern==='original'?order:draft.pattern.slice(-2))
      if(draft.pattern==='original'&&draft.clave.id===168)draft.clave.id=21
      turnOn('clave')
      update()
    }
    $('kit-rate').onchange=()=>{
      draft.kitRate=$('kit-rate').value
      refresh()
    }
    $('tempo').onchange=()=>{
      bpm=tempo($('tempo').value)
      $('tempo').value=bpm
      refresh()
    }
    $('reset').onclick=()=>{draft=salsa.clean();salsa.blend(draft,'jazz');update()}
    function open(){
      if(main('groove').value!=='salsa'||dialog.open)return
      pause()
      draft=salsa.clean(current)
      pulse=getPulse()
      bpm=tempo(main('bpm').value)
      $('tempo').value=bpm
      draw(null)
      dialog.showModal()
      dialog.querySelector('.sa-scroll').scrollTop=0
      update()
    }
    function close(){if(dialog.open)dialog.close()}
    dialog.addEventListener('close',()=>{
      ++request;clearTimeout(timer);stop();rendered=null
    })
    $('apply').onclick=()=>{
      current=salsa.clean(draft)
      try{localStorage.setItem(storage,JSON.stringify(current))}catch{}
      stop();close();sync();apply(bpm,pulse)
    }
    openButton.onclick=open
    function kitStudy(order,blend){
      current=salsa.clean()
      if(Object.hasOwn(salsa.blends,blend))salsa.blend(current,blend)
      else salsa.choose(current,salsa.presets.comboStems)
      salsa.orient(current,order)
    }
    function orient(order,persist=true){
      salsa.orient(current,order)
      if(persist)try{localStorage.setItem(storage,JSON.stringify(current))}catch{}
      sync()
    }
    return {open,close,sync,orient,kitStudy,labels,snapshot:()=>salsa.clean(current),restore(data,pattern){
      current=salsa.clean(data)
      if(!data&&Object.hasOwn(salsa.patterns,pattern)){
        salsa.choose(current,salsa.presets.stems)
        current.pattern=pattern
      }
    }}
  }
  root.EizySalsaMixer={mount,pulseControls}
})(globalThis)
