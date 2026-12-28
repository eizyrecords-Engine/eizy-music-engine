// The page is transient. Only the transcription and its provenance are saved.
;(function(root){
  'use strict'
  const signs=root.EizySigns||(typeof require==='function'&&require('./harmony-signs.js'))
  const symbols=root.EizySymbols||require('./harmony-symbols.js')
  const engine=root.EizyHarmonyEngine||require('./harmony-engine.js')
  const tick=n=>Math.round(n*480)/480
  function detect(next){
    if(next.scan?.vector)return {marks:next.chords,source:next.chords.length?'text':'empty'}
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
  const keys=n=>n?.midi==null?[]:n.keys?.length?n.keys:[n.midi]
  const ties=n=>n?.tieKeys?.length?n.tieKeys:n?.tie?keys(n):[]
  // A separate running note for each pitch lets one finger sustain while
  // the other voices change. A slur never suppresses the next attack.
  function attacks(rows){
    const notes=[]
    let held=new Map()
    for(const row of rows||[]){
      const next=new Map(),out=ties(row)
      for(const midi of keys(row)){
        let note=held.get(midi)
        if(note && Math.abs(note.at+note.dur-row.at)<1e-5)note.dur=tick(row.at+row.dur-note.at)
        else {note={at:row.at,dur:row.dur,midi};notes.push(note)}
        if(out.includes(midi))next.set(midi,note)
      }
      held=next
    }
    return notes
  }
  // A disjoint grid is useful to the chord engine. Sustains are broken
  // only for its harmonic constraints, never re-attacked by the player.
  function harmonyInput(score){
    if(!score.written?.some(n=>n.keys?.length>1))return score
    const notes=score.written.flatMap(n=>keys(n).map(midi=>({midi,at:n.at,dur:n.dur})))
    return {...score,notes}
  }
  function line(rows,absolute=false){
    const written=[]
    let cursor=0
    for(const [index,row] of rows.entries()){
      const dur=tick(row.dur),at=absolute&&row.at!=null?tick(row.at):cursor
      const pitches=[...new Set(keys(row))].sort((a,b)=>a-b)
      if(!(dur>0&&Number.isFinite(dur)&&at>=cursor&&at+dur<=4096)||pitches.length>12||
        pitches.some(m=>!(Number.isInteger(m)&&m>=0&&m<=127)))throw Error('Revisa la figura '+(index+1)+'.')
      const item={at,midi:pitches.at(-1)??null,dur,...signs.copy(row)}
      if(pitches.length>1)item.keys=pitches
      if(pitches.length){
        const linked=ties(row).filter(p=>pitches.includes(p))
        if(linked.length){
          if(linked.some(p=>!keys(rows[index+1]).includes(p)) ||
            absolute&&rows[index+1]?.at!=null&&Math.abs(rows[index+1].at-at-dur)>1e-5)
            throw Error('Figura '+(index+1)+' · La prolongación necesita dos notas seguidas de la misma altura.')
          if(pitches.length>1)item.tieKeys=linked
          if(linked.includes(item.midi))item.tie=true
        }
        if(row.slurStart)item.slurStart=true
        if(row.slurEnd)item.slurEnd=true
      }
      written.push(item)
      cursor=tick(at+dur)
    }
    return written
  }
  // The editor uses consecutive figures. Convert missing MIDI rests and
  // gaps between paired pages to explicit durations on the same time grid.
  function toEditor(rows=[],delay=0){
    const list=[]
    let cursor=0
    for(const row of rows){
      const start=row.at==null?cursor:tick(row.at)
      const gap=tick(start-cursor+delay)
      if(gap>0)list.push({midi:null,dur:gap,inferred:true})
      delay=0
      const dur=tick(start+row.dur)-start
      if(dur>0)list.push({...row,dur:tick(dur)})
      cursor=tick(start+dur)
    }
    return list
  }
  function assemble(rows,marks,meter,lowerRows=[],previous=null){
    const [n,d]=meter.split('/').map(Number)
    const barBeats=4*n/d
    if(!Number.isFinite(barBeats)||barBeats<=0)throw Error('Revisa el compás.')
    const parse=(items,low)=>{
      try{return line(items,low)}catch(error){
        throw Error((low?'Mano izquierda · ':'Mano derecha · ')+error.message)
      }
    }
    const written=parse(rows,false),lower=parse(lowerRows,true)
    const end=r=>r.length?r.at(-1).at+r.at(-1).dur:0
    const at=Math.max(end(written),end(lower)),notes=[]
    for(const [i,row] of written.entries()){
      if(row.midi==null)continue
      const prev=written[i-1]
      if(prev?.midi===row.midi&&ties(prev).includes(row.midi))notes.at(-1).dur=tick(notes.at(-1).dur+row.dur)
      else notes.push({midi:row.midi,at:row.at,dur:row.dur})
    }
    if(!notes.length||at>4096)throw Error('Revisa la cantidad de notas y su duración.')
    const pickup=previous?.pickup||0
    const beats=previous?.meter===meter&&Math.abs(tick(previous.beats)-at)<1e-6?at:
      tick(pickup+Math.ceil((at-pickup-1e-6)/barBeats)*barBeats)
    if(beats>4096)throw Error('Reduce la duración de la partitura.')
    const chords=marks.map(c=>({name:c.name.trim(),at:tick(c.at)})).sort((a,b)=>a.at-b.at)
    for(const [i,c] of chords.entries()){
      if(!engine.parseChord(c.name))throw Error('Revisa el cifrado del acorde '+(i+1)+'.')
      c.dur=tick((chords[i+1]?.at??beats)-c.at)
      if(!(c.at>=0 && c.at<beats && c.dur>0))throw Error('Revisa el compás y el pulso de '+c.name+'. Evita dos acordes en la misma posición.')
    }
    return {meter,barBeats,beats,written,notes,chords,...(lower.some(n=>n.midi!=null)?{lower}:{})}
  }
  // Assemble pages on an absolute clock, without creating one DOM editor
  // per note. A missing staff on a page never advances the other hand.
  function pages(results,skipped=[],total=results.length+skipped.length){
    if(!results.length)throw Error('No encontré notas legibles en el documento.')
    const first=results[0].suggestion
    const meter=first.meter||'4/4', pickup=first.pickup||0
    const upper=[],lower=[],marks=[],physical=[],sources=new Set(),warnings=new Set()
    let start=0
    const append=(line,rows,offset)=>{
      if(!rows?.length)return
      const end=line.length?tick(line.at(-1).at+line.at(-1).dur):0
      let cursor=0
      for(const n of rows){
        const at=tick(n.at??cursor)
        if(offset+at>end&&n===rows[0]&&line===upper)line.push({at:end,midi:null,dur:tick(offset+at-end)})
        else if(line===upper&&at>cursor+1e-5)line.push({at:tick(offset+cursor),midi:null,dur:tick(at-cursor)})
        const stop=tick(at+n.dur)
        if(stop>at)line.push({...n,at:tick(offset+at),dur:tick(stop-at)})
        cursor=stop
      }
    }
    for(const {suggestion:s} of results){
      const data=detect(s)
      if(data.marks.length)sources.add(data.source)
      for(const mark of data.marks)marks.push({name:mark.name,at:tick(start+mark.at)})
      if(s.meter!==meter)warnings.add('Hay páginas con distinto compás. Se muestra el de la primera página.')
      for(const w of s.warnings||[])warnings.add(w)
      append(upper,s.scan.events,start)
      append(lower,s.scan.lower,start)
      const end=rows=>rows.length?tick(rows.at(-1).at+rows.at(-1).dur):0
      const finish=Math.max(tick(start+s.beats),end(upper),end(lower))
      if(s.scan.form?.length){
        for(const b of s.scan.form)physical.push({...b,at:tick(start+b.at),dur:tick(b.at+b.dur)-tick(b.at)})
      }else{
        for(let t=start;t<finish-1e-6;){
          const dur=Math.min(finish-t,t===start&&s.pickup?s.pickup:s.barBeats||4)
          if(!(dur>0)||physical.length>=8192)throw Error('Comprueba la duración de los compases.')
          physical.push({at:t,dur})
          t=tick(t+dur)
        }
      }
      start=finish
      if(start>4096||upper.length+lower.length>10000)throw Error('La partitura es demasiado larga. Elige un fragmento más corto.')
    }
    if(skipped.length)warnings.add('Páginas sin lectura: '+skipped.join(', ')+'.')
    // A percent mark on the chord staff repeats its harmony independently
    // of the melody, even across a page break. Copy changes at their beats.
    if(physical.some(b=>b.repeatHarmony)){
      const byBar=[]
      let j=0
      marks.sort((a,b)=>a.at-b.at)
      for(const [i,b] of physical.entries()){
        const local=[]
        while(j<marks.length&&marks[j].at<b.at+b.dur-1e-6)local.push(marks[j++])
        if(b.repeatHarmony&&!local.length){
          const prior=i-b.repeatHarmony
          if(prior>=0&&!skipped.length){
            for(const c of byBar[prior]){
              const offset=tick(c.at-physical[prior].at)
              if(offset>=0&&offset<b.dur)local.push({at:tick(b.at+offset),name:c.name})
            }
          }else warnings.add('Hay una repetición del cifrado sin un compás anterior verificable.')
        }
        byBar.push(local)
      }
      marks.length=0
      for(const block of byBar){
        if(marks.length+block.length>4096)throw Error('Demasiados cambios de acorde. Abre un fragmento.')
        marks.push(...block)
      }
    }
    // A direction such as D.S. al Coda can share an unpaired repeat end.
    // It gives an explicit destination, so do not also start an implicit loop.
    let opened=0
    for(const b of physical){
      if(b.forward)opened++
      if(b.backward){
        if(opened)opened--
        else if(b.jump){
          delete b.backward
          warnings.add('Hay un salto junto a una repetición sin apertura. Se sigue el salto una sola vez.')
        }
      }
    }
    const result=assemble(upper,marks,meter,lower,{meter,beats:start,pickup})
    const method=results.every(r=>r.suggestion.scan.vector)?'digital':'optical'
    return signs.unfold({...result,pickup,title:first.title,parts:[],partIndex:0,key:first.key,bpm:first.bpm,
      reading:sources.size>1?'mixed':sources.values().next().value||'empty',
      report:{method,total,skipped:skipped.slice()},warnings:[...warnings]},physical)
  }
  function base(score){
    // Keep an unread chart silent in A. Estimation is reserved for B.
    if(score.reading&&!score.chords.length)
      return engine.arrange({...score,chords:[{at:0,dur:score.beats,name:'N.C.'}]},'base')
    return engine.arrange(score,'base')
  }
  // Printed attacks define the comping grid within polyphonic bars. Leave
  // single-line phrases to the chosen style. Avoid retriggering tied tones.
  function accompany(score,take,keepLower){
    if(!score.written?.length)return take
    keepLower=!!(keepLower&&score.lower?.length)
    const bar=score.barBeats||4,anacrusis=score.pickup||0
    const index=t=>Math.floor((t-anacrusis+1e-6)/bar)
    const accents=new Map(),locked=new Set()
    const upper=score.written,lower=score.lower||[]
    const add=(row,rows,i)=>{
      const prev=rows[i-1]
      const live=prev&&Math.abs(prev.at+prev.dur-row.at)<1e-5?ties(prev):[]
      if(keys(row).length<2)return
      locked.add(index(row.at))
      if(keys(row).every(p=>live.includes(p)))return
      const k=Math.round(row.at*480)
      if(!accents.has(k))accents.set(k,row)
    }
    upper.forEach((r,i)=>add(r,upper,i))
    if(keepLower)lower.forEach((r,i)=>add(r,lower,i))
    if(!locked.size||take.tumbao)return {...take,keepLower}
    const hits=[...accents.values()].sort((a,b)=>a.at-b.at)
    // Keep a release or asynchronous fill from bleeding into a written hit.
    function clean(events){
      const out=[]
      for(const e of events){
        const b=index(e.at)
        if(locked.has(b))continue
        const edge=anacrusis+(b+1)*bar
        if(locked.has(b+1)&&e.at+e.dur>edge)out.push({...e,dur:edge-e.at})
        else out.push(e)
      }
      return out
    }
    const piano=clean(take.piano),bassLine=clean(take.bassLine)
    let j=0,k=0,l=0
    for(const [i,row] of hits.entries()){
      const at=row.at
      while(j+1<take.chords.length&&take.chords[j+1].at<=at+1e-6)j++
      const c=take.chords[j]
      if(!c||c.at>at+1e-6||c.at+c.dur<=at+1e-6)continue
      const dur=tick(Math.min(row.dur,(hits[i+1]?.at??score.beats)-at,anacrusis+(index(at)+1)*bar-at))
      if(dur<=0)continue
      while(k<upper.length&&upper[k].at+upper[k].dur<=at+1e-6)k++
      while(l<lower.length&&lower[l].at+lower[l].dur<=at+1e-6)l++
      const sounding=[]
      for(const [rows,from] of [[upper,k],...(keepLower?[[lower,l]]:[])])
        for(let r=from;r<rows.length&&rows[r].at<at+dur-1e-6;r++)sounding.push(...keys(rows[r]))
      const voicing=c.voicing.filter(p=>!sounding.some(q=>[0,1,13].includes(Math.abs(q-p))))
      const hit={at,dur,name:c.name,chordIndex:j,velocity:1,gate:.96,articulation:'accent',writtenHit:true}
      if(voicing.length)piano.push({...hit,voicing})
      if(!keepLower&&c.bass!=null)bassLine.push({...hit,bass:c.bass})
    }
    const byTime=(a,b)=>a.at-b.at
    return {...take,keepLower,piano:piano.sort(byTime),bassLine:bassLine.sort(byTime)}
  }
  // Extra parts are opt-in. They never overwrite either printed staff.
  function original(score,support,backing={},swing=50){
    const addPiano=!!backing.piano, addBass=!!backing.bass
    if(support.tumbao)return {...support,source:true,addPiano,addBass,
      piano:addPiano?support.piano:[],bassLine:addBass?support.bassLine:[]}
    const piano=addPiano?support.chords.filter(c=>c.voicing?.length):[]
    const bassLine=addBass?support.chords.filter(c=>c.bass!=null):[]
    return {...support,source:true,addPiano,addBass,feel:'held',swing:score.meter.endsWith('/4')?swing:50,piano,bassLine}
  }
  root.EizyReading={original,pages,toEditor,assemble,detect,base,keys,ties,attacks,accompany,harmonyInput}
  if(typeof module==='object')module.exports=root.EizyReading
})(globalThis)
