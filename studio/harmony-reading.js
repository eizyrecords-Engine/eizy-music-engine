// The page is transient. Only the transcription and its provenance are saved.
;(function(root){
  'use strict'
  const symbols=root.EizySymbols||require('./harmony-symbols.js')
  const engine=root.EizyHarmonyEngine||require('./harmony-engine.js')
  const tick=n=>Math.round(n*480)/480
  function detect(next){
    const native=symbols.fromText(next.scan?.text,next)
    const optical=symbols.fromText(next.scan?.ink,next)
    // Prefer embedded text. Fill only measures with no native chord, as
    // a chord with separate superscripts can otherwise appear twice.
    const bar=next.barBeats||4
    const known=new Set(native.map(c=>Math.floor((c.at+1e-6)/bar)))
    const extra=optical.filter(c=>!known.has(Math.floor((c.at+1e-6)/bar)))
    const marks=native.concat(extra).sort((a,b)=>a.at-b.at)
    return {marks,source:native.length?(extra.length?'mixed':'text'):extra.length?'optical':'empty'}
  }
  function assemble(rows,marks,meter){
    const [n,d]=meter.split('/').map(Number)
    const barBeats=4*n/d
    if(!Number.isFinite(barBeats)||barBeats<=0)throw Error('Revisa el compás.')
    let at=0
    const notes=[],written=[]
    for(const [index,row] of rows.entries()){
      const midi=row.midi,dur=tick(row.dur)
      if(!(dur>0&&Number.isFinite(dur))||midi!==null&&!(Number.isInteger(midi)&&midi>=0&&midi<=127))
        throw Error('Revisa la figura '+(index+1)+'.')
      const item={at,midi,dur}
      if(midi!==null){
        if(row.tie){
          if(rows[index+1]?.midi!==midi)throw Error('Figura '+(index+1)+' · La prolongación necesita dos notas de la misma altura.')
          item.tie=true
        }
        if(row.slurStart)item.slurStart=true
        if(row.slurEnd)item.slurEnd=true
        if(written.at(-1)?.tie)notes.at(-1).dur=tick(notes.at(-1).dur+dur)
        else notes.push({midi,at,dur})
      }
      written.push(item)
      at=tick(at+dur)
    }
    if(!notes.length||at>4096)throw Error('Revisa la cantidad de notas y su duración.')
    const beats=Math.ceil((at-1e-6)/barBeats)*barBeats
    const chords=marks.map(c=>({name:c.name.trim(),at:tick(c.at)})).sort((a,b)=>a.at-b.at)
    for(const [i,c] of chords.entries()){
      if(!engine.parseChord(c.name))throw Error('Revisa el cifrado del acorde '+(i+1)+'.')
      c.dur=tick((chords[i+1]?.at??beats)-c.at)
      if(!(c.at>=0 && c.at<beats && c.dur>0))throw Error('Revisa el compás y el pulso de '+c.name+'. Evita dos acordes en la misma posición.')
    }
    return {meter,barBeats,beats,written,notes,chords}
  }
  function base(score){
    // Keep an unread chart silent in A. Estimation is reserved for B.
    if(score.reading&&!score.chords.length)
      return engine.arrange({...score,chords:[{at:0,dur:score.beats,name:'N.C.'}]},'base')
    return engine.arrange(score,'base')
  }
  root.EizyReading={assemble,detect,base}
  if(typeof module==='object')module.exports=root.EizyReading
})(globalThis)
