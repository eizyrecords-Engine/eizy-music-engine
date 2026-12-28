// The bank is fetched on demand. The project stores just take IDs, levels
// and switches. All positions are quarter notes on the Harmony clock.
;(function(root){
  'use strict'
  const bank=root.EizySalsaBank||require('./salsa-bank.js')
  const time=root.EizySalsaTime||require('./salsa-time.js')
  const rate=44100, names=Object.keys(bank)
  const patterns={
    son23:[1,2,4,5.5,7],son32:[0,1.5,3,5,6],
    rumba23:[1,2,4,5.5,7.5],rumba32:[0,1.5,3.5,5,6]
  }
  const presets={
    mix:['mix'], combo:['mix','kit'], kit:['kit'], comboStems:['bongo','conga','kit'],
    stems:['bongo','conga','guiro','maraca','clave'], clave:['clave']
  }
  // Each preset sets actual takes and balances, leaving the direction and
  // pulse to the song. The very present Brooklyn snare sits below the conga.
  const blends={
    jazz:{bongo:[12,72],conga:[69,82],clave:[21,60],guiro:[110,48]},
    funk:{kit:[25,26],conga:[67,82],bongo:[9,38],clave:[168,52]},
    duo:{bongo:[12,76],conga:[68,91]}
  }
  function blend(state,name){
    if(!Object.hasOwn(blends,name))return
    const selected=blends[name],pattern=direction(state)
    choose(state,Object.keys(selected))
    for(const [key,[id,level]] of Object.entries(selected))Object.assign(state[key],{id,level})
    if(selected.kit)delete state.kitRate
    if(selected.clave)state.pattern=state.clave.id===21&&pattern.startsWith('son')?'original':pattern
    orient(state,pattern.slice(-2))
  }
  function matches(state,name){
    const entries=Object.entries(blends[name])
    return enabled(state).length===entries.length&&entries.every(([key,[id,level]])=>
      state[key].on&&state[key].id===id&&state[key].level===level&&!(key==='kit'&&state.kitRate))
  }
  const gain={mix:.405,kit:.30,kick:.48,bongo:.54,bell:.54,conga:.45,guiro:.58,maraca:.59,clave:.41,cabasa:1.24,guira:.59}
  const modular=names.filter(k=>!['mix','kit','kick'].includes(k))
  function clean(data){
    const state={pattern:patterns[data?.pattern]&&Object.hasOwn(patterns,data.pattern)?data.pattern:'original'}
    if(['23','32'].includes(data?.order))state.order=data.order
    if(['full','half'].includes(data?.kitRate))state.kitRate=data.kitRate
    for(const k of names){
      const r=data?.[k], def={conga:69,bongo:11,kit:78}[k]||bank[k][0].id
      state[k]={
        id:bank[k].some(x=>x.id===r?.id)?r.id:def,
        on:typeof r?.on==='boolean'?r.on:k==='mix',
        level:Number.isInteger(r?.level)?Math.min(150,Math.max(0,r.level)):k==='kit'?78:100
      }
    }
    if(state.mix.on)for(const k of modular)state[k].on=false
    if(state.pattern==='original'&&state.clave.id===168)state.clave.id=21
    return state
  }
  function choose(state,keys){
    if(keys.includes('mix')&&!state.mix.on)orient(state,direction(state).slice(-2))
    for(const k of names)state[k].on=keys.includes(k)
  }
  function toggle(state,k,on){
    if(on&&k==='mix'&&!state.mix.on)orient(state,direction(state).slice(-2))
    state[k].on=on
    if(on&&k==='mix')for(const other of modular)state[other].on=false
    if(on&&modular.includes(k))state.mix.on=false
  }
  const enabled=s=>names.filter(k=>s[k].on&&s[k].level)
  // The band's phase persists even with the clave fader down or a mix
  // without a recorded clave. A combined take always uses son.
  const direction=s=>s.mix.on||s.pattern==='original'?'son'+(s.order==='32'?'32':'23'):s.pattern
  const hasClave=s=>s.mix.on&&[157,158,159].includes(s.mix.id)
  const clave=s=>(s.mix.on?hasClave(s):s.clave.on)?direction(s):''
  function orient(s,order){
    s.order=order==='32'?'32':'23'
    if(s.pattern!=='original')s.pattern=(s.pattern.startsWith('rumba')?'rumba':'son')+s.order
  }
  const files=new Map()
  let decoder
  async function load(meta){
    if(!files.has(meta.id)){
      const request=(async()=>{
        const response=await fetch('salsa-'+meta.id+'.mp3')
        if(!response.ok)throw Error('Audio no disponible')
        decoder ||= new OfflineAudioContext(1,1,rate)
        const buffer=await decoder.decodeAudioData(await response.arrayBuffer())
        const x=buffer.getChannelData(0)
        // Most browsers consume the Xing gapless metadata. Some decoders
        // return all MPEG frames including the 576+529 encoder/decoder delay.
        const extra=x.length-meta.frames
        if(extra< -16||extra>3456)throw Error('Duración incorrecta')
        const offset=extra>=1105?1105:0
        const samples=new Float32Array(meta.frames)
        samples.set(x.subarray(offset,offset+meta.frames))
        return samples
      })().catch(()=>{files.delete(meta.id);throw Error('No se pudo cargar '+meta.name+'. Revisa la conexión y vuelve a probar.')})
      files.set(meta.id,request)
    }
    return files.get(meta.id)
  }

  // The first stroke of the original 2–3 starts on beat two. Keep its
  // natural attack and decay, with a short fade before the next stroke.
  function cut(x,meta){
    if(!meta.beats)return x
    const first=Math.round(x.length/8)-40
    const hit=x.slice(first,first+14994)
    for(let i=0;i<512;i++)hit[hit.length-1-i]*=i/512
    return hit
  }
  function events(key,state){
    if(key==='kick')return [0,2.5,4,6.5]
    return patterns[direction(state)]||patterns.son23
  }
  function strikes(out,beat,at,positions,sound,level){
    for(let start=at;start*beat<out.length;start+=8){
      for(const [index,pos] of positions.entries()){
        const from=Math.round((start+pos)*beat)
        const volume=level*[1,.9,.97,.85,.95][index]
        const n=Math.min(sound.length,out.length-from)
        for(let i=0;i<n;i++)out[from+i]+=sound[i]*volume
      }
    }
  }
  // A pulse is measured in written quarter notes. Only pattern offsets
  // and cycle lengths change. The pickup remains on the score's clock.
  const unitOf=pulse=>pulse==='eighth'?.5:1
  // At double-time salsa the kit counts written quarters. For a fast
  // quarter grid limit acceleration to less than 50% above the take.
  // This decision must not change when a layer is soloed or muted.
  function factorFor(key,meta,state,bpm,pulse){
    if(key==='kit'&&state.kitRate==='full')return 1
    if(key==='kit'&&state.kitRate==='half')return 2
    if(key!=='kit'&&!meta.slow&&key!=='cabasa'&&key!=='guira')return 1
    return pulse==='eighth'||bpm>=meta.bpm*1.5-1e-6?2:1
  }
  function kitClock(state,bpm,pulse){
    const unit=unitOf(pulse),rates={},factors={}
    let grid=16
    for(const key of names){
      const meta=bank[key].find(x=>x.id===state[key].id)
      const factor=factorFor(key,meta,state,bpm,pulse)
      factors[key]=factor
      rates[key]=bpm/unit/factor
      // The playable bank is restricted to 4, 8 or 16-beat cycles.
      if(state[key].on)grid=Math.max(grid,factor*meta.beats)
    }
    return {factor:factors.kit,bpm:rates.kit,preview:grid*unit,factors,rates}
  }
  function midi(score,input,pulse='quarter'){
    const state=clean(input),notes=[],unit=unitOf(pulse)
    for(const k of enabled(state)){
      if(k!=='clave'&&k!=='kick')continue
      for(let start=score.pickup||0;start<score.beats;start+=8*unit){
        for(const p of events(k,state))if(start+p*unit<score.beats)notes.push({
          at:start+p*unit,dur:.075,midi:k==='kick'?36:75,velocity:state[k].level/120
        })
      }
    }
    return notes.sort((a,b)=>a.at-b.at)
  }
  // Cache the last few tempo conversions for instant fader edits.
  const cycles=new Map()
  function fit(meta,x,beat,flip){
    const length=Math.round(beat*meta.beats)
    if(x.length===length&&!flip)return x
    const key=meta.id+'-'+length+'-'+flip
    const found=cycles.get(key)
    if(found?.original===x)return found.data
    let source=x
    if(flip){
      const mid=x.length/2
      source=new Float32Array(x.length)
      source.set(x.subarray(mid));source.set(x.subarray(0,mid),mid)
    }
    const data=time.stretch(source,length)
    if(cycles.size>=12)cycles.delete(cycles.keys().next().value)
    cycles.set(key,{original:x,data})
    return data
  }
  async function fill(out,score,beat,input,pause=async()=>{},fetchAudio=load,parts=null,pulse='quarter'){
    if(!Number.isFinite(beat)||beat<1)throw RangeError("Revisa el tempo de la base.")
    const state=clean(input), unit=unitOf(pulse)
    const interval=beat*unit, at=(score.pickup||0)/unit
    const kit=kitClock(state,rate*60/beat,pulse)
    const layers=await Promise.all(enabled(state).map(async k=>{
      const r=state[k], meta=bank[k].find(x=>x.id===r.id)
      return {k,meta,x:await fetchAudio(meta),volume:gain[k]*r.level/100}
    }))
    await pause()
    for(const {k,meta,x,volume} of layers){
      const dest=parts?(parts[k]=new Float32Array(out.length)):out
      if(k==='kick'||k==='clave'&&state.pattern!=='original'){
        strikes(dest,interval,at,events(k,state),cut(x,meta),volume)
      }else{
        // Rotate both bars of the original Salsa takes together for a 3–2.
        const flip=direction(state).endsWith('32')&&meta.bpm===145&&meta.beats===8
        const factor=kit.factors[k]
        const step=interval*factor
        time.tile(dest,fit(meta,x,step,flip),step,meta.beats,at/factor,volume)
      }
      if(parts)for(let i=0;i<out.length;i++)out[i]+=dest[i]
      await pause()
    }
    return out
  }
  root.EizySalsa={bank,names,patterns,presets,blends,blend,matches,hasClave,clean,choose,toggle,enabled,clave,direction,orient,kitClock,fill,midi}
  if(typeof module==='object')module.exports=root.EizySalsa
})(globalThis)
