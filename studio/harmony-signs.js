// Symbols shared by the XML reader, the optical reader, playback and the shelf.
;(function(root){
  'use strict'
  const names={
    staccato:'Staccato',staccatissimo:'Staccatissimo',tenuto:'Tenuto',accent:'Acento','strong-accent':'Marcato',
    'detached-legato':'Portato',spiccato:'Spiccato','breath-mark':'Respiración',caesura:'Cesura',fermata:'Calderón',
    'trill-mark':'Trino',mordent:'Mordente inferior','inverted-mordent':'Mordente superior',turn:'Grupeto',
    'inverted-turn':'Grupeto invertido','delayed-turn':'Grupeto retardado','delayed-inverted-turn':'Grupeto invertido retardado',
    'vertical-turn':'Grupeto vertical','inverted-vertical-turn':'Grupeto vertical invertido',shake:'Trino corto',
    schleifer:'Arrastre',arpeggiate:'Arpegio','non-arpeggiate':'Sin arpegiar','up-bow':'Arco arriba','down-bow':'Arco abajo',
    pizzicato:'Pizzicato','snap-pizzicato':'Pizzicato Bartók',harmonic:'Armónico','open-string':'Cuerda al aire',
    stopped:'Sonido tapado',scoop:'Scoop',plop:'Plop',doit:'Doit',falloff:'Fall-off',stress:'Énfasis',unstress:'Sin énfasis',
    'soft-accent':'Acento suave',bend:'Bend'
  }
  const levels={pppppp:.26,ppppp:.31,pppp:.37,ppp:.45,pp:.57,p:.7,mp:.83,mf:1,f:1.14,ff:1.26,fff:1.34,
    ffff:1.38,fffff:1.4,ffffff:1.42,sfz:1.36,sf:1.28,sfp:1.24,sfpp:1.24,fp:1.13,fz:1.3,rfz:1.3,rf:1.26,sffz:1.4,sfzp:1.35,pf:.7,n:0}
  const figures='maxima long breve whole half quarter eighth 16th 32nd 64th 128th 256th 512th 1024th'.split(' ')
  const integer=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max
  function copy(row){
    const out={}
    const list=(key,fn,cap=16)=>{
      if(!Array.isArray(row[key]))return
      const values=row[key].slice(0,cap).filter(fn)
      if(values.length)out[key]=values
    }
    list('marks',v=>typeof v==='string'&&Object.hasOwn(names,v),40)
    list('grace',v=>integer(v,0,127))
    for(const k of ['slurStarts','slurEnds'])list(k,v=>integer(v,1,16))
    for(const k of ['glissStart','glissEnd'])if(['glissando','slide'].includes(row[k]))out[k]=row[k]
    if(typeof row.dynamic==='string'&&Object.hasOwn(levels,row.dynamic))out.dynamic=row.dynamic
    if(Number.isFinite(row.bendAlter)&&Math.abs(row.bendAlter)<=24)out.bendAlter=row.bendAlter
    if(integer(row.tremolo,1,5))out.tremolo=row.tremolo
    if(integer(row.dots,1,4))out.dots=row.dots
    if(figures.includes(row.figure))out.figure=row.figure
    if(Array.isArray(row.tupletRatio)&&row.tupletRatio.length===2&&row.tupletRatio.every(v=>integer(v,1,128)))
      out.tupletRatio=row.tupletRatio.slice()
    return out
  }
  const children=node=>Array.from(node?.children||[])
  const one=(node,key)=>children(node).find(c=>c.localName===key)
  const value=(node,key)=>one(node,key)?.textContent.trim()
  const dynamic=node=>children(node).find(el=>Object.hasOwn(levels,el.localName))?.localName
  function read(note){
    const marks=new Set(),data={}
    if(note.getAttribute('pizzicato')==='yes')marks.add('pizzicato')
    for(const group of children(note).filter(c=>c.localName==='notations')){
      for(const block of children(group)){
        const collection=['technical','articulations','ornaments'].includes(block.localName)
        for(const el of collection?children(block):[block]){
          const tag=el.localName
          if(Object.hasOwn(names,tag))marks.add(tag)
          if(tag==='bend')data.bendAlter=Number(value(el,'bend-alter'))
          if(tag==='dynamics')data.dynamic=dynamic(el)
          if(tag==='tremolo')data.tremolo=Number(el.textContent)
          if(tag==='slide'||tag==='glissando'){
            const type=el.getAttribute('type')
            if(type==='start'||type==='stop')data[type==='start'?'glissStart':'glissEnd']=tag
          }
        }
      }
    }
    data.marks=[...marks]
    const ratio=one(note,'time-modification')
    if(ratio)data.tupletRatio=[Number(value(ratio,'actual-notes')),Number(value(ratio,'normal-notes'))]
    const dots=children(note).filter(c=>c.localName==='dot').length
    const figure=value(note,'type')
    // Basic values are already unambiguous on the quarter-note clock.
    if(ratio||dots>1||figures.indexOf(figure)>=9||['breve','long','maxima'].includes(figure)){
      data.dots=dots
      data.figure=figure
    }
    return copy(data)
  }
  function neighbour(key,midi,dir){
    const tonic=({C:0,D:2,E:4,F:5,G:7,A:9,B:11})[key?.[0]]||0
    const origin=tonic+(key?.includes('#')?1:key?.includes('b')?-1:0)
    const scale=key?.endsWith('m')?[0,2,3,5,7,8,10]:[0,2,4,5,7,9,11]
    for(let d=1;d<=3;d++){
      const p=midi+d*dir
      if(integer(p,0,127)&&scale.includes((p-origin+24)%12))return p
    }
    return midi
  }
  // Work from the merged attacks, so a tie across a bar never replays an ornament.
  // Subdivide the written time only. Neither hand moves the next beat.
  function perform(rows,notes,key){
    if(!rows?.some(n=>n.marks||n.grace||n.dynamic||n.tremolo||n.slurStart||n.slurStarts))return notes
    let index=0,level=1,volume=1,slurs=0,active=false
    const result=[]
    for(const n of notes){
      while(index<rows.length&&rows[index].at<=n.at+1e-7){
        const r=rows[index++],d=r.dynamic
        volume=level
        if(d&&Object.hasOwn(levels,d)){
          volume=levels[d]
          if(/^p+$|^f+$|^m[pf]$|^n$/.test(d))level=volume
          else if(d.endsWith('pp'))level=levels.pp
          else if(d.endsWith('p'))level=levels.p
          else if(d==='pf')level=levels.f
        }
        slurs=Math.max(0,slurs-(r.slurEnds?.length||Number(!!r.slurEnd)))+(r.slurStarts?.length||Number(!!r.slurStart))
        active=slurs>0
      }
      const row=rows[index-1]||{},marks=row.marks||[],has=m=>marks.includes(m)
      const top=n.midi===row.midi
      const gate=has('staccatissimo')?.22:has('staccato')||has('spiccato')?.45:has('pizzicato')||has('snap-pizzicato')?.32:
        has('detached-legato')?.76:has('caesura')?.56:has('breath-mark')?.8:has('tenuto')||active?1:undefined
      const amp=has('strong-accent')?1.36:has('accent')||has('stress')?1.21:has('soft-accent')?1.1:has('unstress')?.8:1
      const velocity=Math.min(1.42,volume*amp)
      if(velocity===0)continue
      const grace=top?row.grace||[]:[]
      const delay=has('arpeggiate')&&row.keys?Math.max(0,row.keys.indexOf(n.midi))*Math.min(.047,n.dur*.33/row.keys.length):0
      let start=n.at+delay,span=n.dur-delay
      const emit=(midi,at,dur,v=velocity,g=gate)=>{
        if(result.length>=100000)throw Error('Demasiados ataques de adorno. Abre una sección más corta.')
        result.push({at,midi,dur,...(g!=null?{gate:g}:{}),...(v!==1?{velocity:v}:{})})
      }
      if(grace.length){
        const step=Math.min(.104,span*.32/grace.length)
        for(const pitch of grace){emit(pitch,start,step,velocity*.78,.9);start+=step;span-=step}
      }
      const m=n.midi
      if(row.tremolo||top&&(has('trill-mark')||has('shake'))){
        const count=Math.max(2,Math.min(64,Math.round(span*(row.tremolo?2**row.tremolo:8))))
        const other=row.tremolo?m:neighbour(key,m,1)
        for(let j=0;j<count;j++)emit(j%2?other:m,start+j*span/count,span/count,velocity,.91)
        continue
      }
      if(top&&marks.length){
        const hi=neighbour(key,m,1),lo=neighbour(key,m,-1),turn=marks.find(s=>s==='turn'||s.endsWith('-turn'))
        let seq=[]
        if(has('mordent')||has('inverted-mordent'))seq=[m,has('mordent')?lo:hi]
        else if(turn){
          if(turn.startsWith('delayed')){emit(m,start,span/2);start+=span/2;span/=2}
          seq=turn.includes('inverted')?[lo,m,hi]:[hi,m,lo]
        }else if(has('schleifer'))seq=[neighbour(key,lo,-1),lo]
        const step=Math.min(.125,span*.6/Math.max(1,seq.length))
        for(const p of seq){emit(p,start,step,velocity,.97);start+=step;span-=step}
      }
      emit(m,start,span)
    }
    return result.sort((a,b)=>a.at-b.at)
  }
  // Slice the two hands on the same physical bar boundaries, then visit
  // them in playing order. Gaps, pedal tones and pickups keep their length.
  function unfold(score,bars,literal=false){
    const fields=['forward','backward','endings','repeatBars','jump','fine','segno','coda','toCoda']
    if(!bars?.length)return score
    if(bars.some(b=>b.key&&b.key!==score.key)){
      let key=score.key
      score.barKeys=bars.map(b=>key=b.key||key)
    }
    if(!bars.some(b=>fields.some(k=>b[k])))return score
    const form=root.EizyForm||(typeof require==='function'&&require('./harmony-form.js'))
    const {order,source,warnings}=form.expand(bars)
    const warn=msg=>{if(!score.warnings.includes(msg))score.warnings.push(msg)}
    warnings.forEach(warn)
    const eps=1e-6,round=t=>Math.round(t*1e8)/1e8
    if(!order.length||bars.some((b,i)=>!(b.dur>eps)||Math.abs(b.at-(i?bars[i-1].at+bars[i-1].dur:0))>eps)||
      Math.abs(bars.at(-1).at+bars.at(-1).dur-score.beats)>eps||score.report?.skipped?.length){
      warn('No se pudo verificar la continuidad de los compases. Se conserva el orden escrito.')
      return score
    }
    const labels=fields.filter(k=>bars.some(b=>b[k]))
    score.form={count:bars.length,order,source,labels}
    if(order.length===bars.length&&order.every((v,i)=>v===i&&source[i]===i))return score
    let beats=0
    const visits=order.map((bar,i)=>{
      const result={at:beats,bar,src:source[i],dur:bars[bar].dur}
      beats=round(beats+result.dur)
      return result
    })
    if(beats>4096||order.length>8192)throw Error('Las repeticiones superan el límite. Abre un fragmento más corto.')
    const bins=rows=>{
      let j=0
      return bars.map(({at,dur})=>{
        while(j<rows.length&&rows[j].at+rows[j].dur<=at+eps)j++
        const parts=[]
        for(let i=j;i<rows.length&&rows[i].at<at+dur-eps;i++)parts.push(rows[i])
        return parts
      })
    }
    const playPart=rows=>{
      const cells=bins(rows),out=[]
      // MusicXML may include literal notes underneath the repeat glyph on
      // just one staff. Use those pitches instead of copying the other staff.
      const indices=visits.map(({bar,src})=>literal&&bar!==src&&cells[bar].some(r=>r.midi!=null)?bar:src)
      visits.forEach(({at,dur},k)=>{
        const idx=indices[k],a=bars[idx].at,b=a+Math.min(dur,bars[idx].dur)
        const continuous=indices[k+1]===idx+1&&Math.abs(bars[idx].dur-dur)<eps
        for(const r of cells[idx]){
          const left=Math.max(a,r.at),right=Math.min(b,r.at+r.dur)
          if(right-left<=eps)continue
          const row={...r,at:round(at+left-a),dur:round(right-left)}
          if(left>r.at+eps){
            for(const name of ['marks','grace','slurStart','slurStarts','dynamic','glissStart'])delete row[name]
          }
          if(right>=b-eps&&!continuous){
            delete row.tie;delete row.tieKeys
          }else if(r.at+r.dur>b+eps&&row.midi!=null){
            row.tie=true
            if(row.keys)row.tieKeys=row.keys.slice()
          }
          if(Math.abs(row.dur-r.dur)>eps){delete row.figure;delete row.dots;delete row.tupletRatio}
          out.push(row)
          if(out.length>10000)throw Error('Las repeticiones superan las 10 000 figuras. Abre una sección más corta.')
        }
      })
      return out
    }
    const chords=[],chart=bins(score.chords)
    visits.forEach(({at,bar,src,dur},i)=>{
      const idx=chart[bar].some(c=>c.at>=bars[bar].at-eps)?bar:src
      const a=bars[idx].at
      if(chart[idx].length===0&&chords.length&&visits[i-1]?.src+1!==idx)chords.push({at,name:'N.C.'})
      for(const c of chart[idx]){
        if(c.at<a-eps&&chords.at(-1)?.name===c.name)continue
        if(c.at<a+dur-eps)chords.push({at:round(at+Math.max(0,c.at-a)),name:c.name})
        if(chords.length>4096)throw Error('Demasiados cambios de acorde tras repetir. Abre un fragmento.')
      }
    })
    chords.forEach((c,i)=>{c.dur=round((chords[i+1]?.at??beats)-c.at)})
    const written=playPart(score.written),notes=[]
    for(const [i,r] of written.entries()){
      if(r.midi==null)continue
      const prev=written[i-1]
      if(prev?.tie&&r.midi===prev.midi&&Math.abs(prev.at+prev.dur-r.at)<eps)notes.at(-1).dur=round(notes.at(-1).dur+r.dur)
      else notes.push({midi:r.midi,at:r.at,dur:r.dur})
    }
    if(!notes.length){delete score.form;warn('El recorrido quedaba sin notas. Se conserva el orden escrito.');return score}
    if(score.barKeys)score.barKeys=order.map(i=>score.barKeys[i])
    if(score.lower)score.lower=playPart(score.lower)
    return Object.assign(score,{beats,chords,written,notes})
  }
  root.EizySigns={unfold,names,copy,read,dynamic,perform}
  if(typeof module==='object')module.exports=root.EizySigns
})(globalThis)
