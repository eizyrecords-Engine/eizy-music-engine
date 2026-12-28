// Standard MIDI File type 1. One tempo map and independent editable tracks.
// A uses the written attacks, B uses the exact voicings of the current take.
;(function(root){
  'use strict'
  const audio=root.EizyHarmonyAudio||require('./harmony-audio.js')
  const ppq=480,ticks=n=>Math.round(n*ppq)
  const bytes=text=>Array.from(new TextEncoder().encode(text))
  const u16=n=>[n>>8&255,n&255],u32=n=>[...u16(n>>>16),...u16(n)]
  const chunk=(name,data)=>bytes(name).concat(u32(data.length),data)
  function vlq(n){
    const out=[n&127]
    while(n>>>=7)out.unshift(128|(n&127))
    return out
  }
  function text(type,value){
    const raw=bytes(value)
    return [255,type,...vlq(raw.length),...raw]
  }
  function track(name,events,end){
    const out=[0,...text(3,name)]
    let time=0
    for(const e of events.sort((a,b)=>a.at-b.at||a.order-b.order)){
      out.push(...vlq(e.at-time),...e.data)
      time=e.at
    }
    out.push(...vlq(Math.max(0,end-time)),255,47,0)
    return chunk('MTrk',out)
  }
  function notesTrack(name,notes,channel,instrument,end,octave){
    const percussion=channel===9
    const events=percussion?[]:[{at:0,data:[192|channel,({piano:0,sax:65,bass:32})[instrument]??0],order:0}]
    const active=new Map()
    for(const n of [...notes].sort((a,b)=>a.at-b.at)){
      if(!Number.isFinite(n.at)||!Number.isInteger(n.midi))continue
      const at=Math.max(0,ticks(n.at)),key=n.midi+(percussion?0:12*octave)
      if(at>=end||!Number.isInteger(key)||key<0||key>127||!Number.isFinite(n.dur)||!(n.dur>0))continue
      const off=Math.min(end,Math.max(at+1,ticks(n.at+n.dur*(n.gate??1))))
      const prior=active.get(key)
      if(prior?.start===at){prior.at=Math.max(prior.at,off);continue}
      if(prior&&prior.at>at)prior.at=at
      const velocity=Math.max(1,Math.min(127,Math.round((n.velocity??1)*(percussion?106:89))))
      const release={start:at,at:off,data:[128|channel,key,0],order:1}
      events.push({at,data:[144|channel,key,velocity],order:2},release)
      active.set(key,release)
    }
    return track(name,events,end)
  }
  async function encode(score,take,options={}){
    const end=ticks(score.beats),bpm=options.bpm??score.bpm??100
    if(!Number.isFinite(end)||end<1||end>4096*ppq||!(bpm>=24&&bpm<=400))throw Error('Comprueba el tempo y la duración.')
    const [n,d]=(score.meter||'4/4').split('/').map(Number)
    if(!Number.isInteger(n)||n<1||n>32||![1,2,4,8,16,32].includes(d)||
      !(score.barBeats==null||Number.isFinite(score.barBeats)&&score.barBeats>=.125&&score.barBeats<=128)||
      !(score.pickup==null||Number.isFinite(score.pickup)&&score.pickup>=0&&score.pickup<=score.beats))
      throw Error('Comprueba el compás de la partitura.')
    const tempo=Math.round(60000000/bpm),minor=score.key?.endsWith('m')
    const fifths=(minor?'Abm Ebm Bbm Fm Cm Gm Dm Am Em Bm F#m C#m G#m D#m A#m':'Cb Gb Db Ab Eb Bb F C G D A E B F# C#').split(' ').indexOf(score.key)
    const map=[{at:0,order:0,data:[255,81,3,tempo>>16,...u16(tempo)]},
      {at:0,order:1,data:[255,88,4,n,Math.log2(d),24,8]}]
    if(fifths>=0)map.push({at:0,order:2,data:[255,89,2,(fifths-7)&255,+minor]})
    score.barKeys?.forEach((key,i)=>{
      if(!i||key===score.barKeys[i-1])return
      const m=key.endsWith('m')
      const f=(m?'Abm Ebm Bbm Fm Cm Gm Dm Am Em Bm F#m C#m G#m D#m A#m':'Cb Gb Db Ab Eb Bb F C G D A E B F# C#').split(' ').indexOf(key)
      const at=ticks((score.pickup||0)+(i-(score.pickup?1:0))*score.barBeats)
      if(f>=0&&at<end)map.push({at,order:2,data:[255,89,2,(f-7)&255,+m]})
    })
    for(const c of (take.source?score.chords:take.chords)||[])
      map.push({at:ticks(c.at),order:3,data:text(6,c.name)})
    const tracks=[track(score.title||'EIZY Studio',map,end)]
    const {lead,lower}=audio.hands(score,take,options)
    const add=(name,rows,ch,timbre)=>tracks.push(notesTrack(name,rows,ch,timbre,end,options.octave||0))
    add(lower.length?'Mano derecha':'Melodia',lead,0,options.instrument)
    if(lower.length)add('Mano izquierda',lower,1,options.lowerInstrument)
    if(!take.source||take.addPiano||take.addBass){
      const {piano,bassLine}=audio.accompaniment(score,take)
      if(!take.source||take.addPiano)add('Voicings',piano.flatMap(n=>(n.voicing||[]).map(midi=>({...n,midi}))),2,'piano')
      if(take.addBass||!take.source&&!take.keepLower)add('Bajo',bassLine.map(n=>({...n,midi:n.bass,gate:n.gate??.90})),3,'bass')
    }
    if(options.groove&&options.groove!=='none'){
      const percussion=await audio.drumNotes(score,options,take.swing)
      if(percussion.length)add('Percusion',percussion,9)
    }
    return new Uint8Array(chunk('MThd',[0,1,...u16(tracks.length),...u16(ppq)]).concat(...tracks))
  }
  root.EizyHarmonyMidi={encode}
  if(typeof module==='object')module.exports=root.EizyHarmonyMidi
})(globalThis)
