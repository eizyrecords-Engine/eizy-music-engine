/* The chord chart, piano attacks and bass line have independent clocks.
   All positions are written quarter units. Apply swing only at performance. */
;(function(root){
  'use strict'
  const {parseChord}=root.EizyHarmonyEngine || require('./harmony-engine.js')
  const pc=n=>(n%12+12)%12, eps=1e-6
  const clash=(a,b)=>[1,13].includes(Math.abs(a-b))
  const overlaps=(event,start,end)=>event.at<end-eps && event.at+event.dur>start+eps
  const same=(a,b)=>Math.abs(a-b)<eps
  const end=e=>e.at+e.dur
  function lowerBound(items,at){
    let a=0,b=items.length
    while(a<b){const i=(a+b)>>1;if(end(items[i])<=at+eps)a=i+1;else b=i}
    return a
  }
  function within(items,start,stop){
    const arr=[]
    for(let j=lowerBound(items,start);j<items.length && items[j].at<stop-eps;j++)
      if(overlaps(items[j],start,stop))arr.push(items[j])
    return arr
  }
  function degree(symbol,midi){
    const c=parseChord(symbol)
    if(!c?.degrees || midi==null)return ''
    const pair=c.degrees.find(([,interval])=>pc(c.root+interval)===pc(midi))
    if(!pair)return ''
    const [n,v]=pair
    const diff=v-({1:0,2:2,3:4,4:5,5:7,6:9,7:11,9:14,11:17,13:21})[n]
    return (diff<0?'♭'.repeat(-diff):diff>0?'♯'.repeat(diff):'')+n
  }
  function explain(chords,index){
    const [c,n,target]=chords.slice(index,index+3).map(v=>parseChord(v.name))
    if(!c?.degrees||!n?.degrees)return ''
    const has=(shape,step,interval)=>shape.degrees.some(([d,v])=>step===d && interval===v)
    const dominant=shape=>has(shape,3,4)&&has(shape,7,10)
    const fifth=(a,b)=>pc(a.root-b.root)===7
    const down=pc(c.root-n.root)
    if(!down && has(c,4,5) && has(n,3,4))
      return 'Suspensión 4–3. Canta la cuarta y resuélvela medio tono abajo, sobre el mismo bajo.'
    if(dominant(c) && fifth(c,n)){
      const minor=has(n,3,3)
      const altered=c.alterations.some(a=>a.alter!==0)
      return 'Dominante'+(altered?' alterada':'')+' hacia '+n.tonic+(minor?' menor':'')+
        '. Como ejercicio vocal, sube la tercera medio tono hasta la fundamental de llegada. Luego compara esa línea con la del piano.'
    }
    if(has(c,3,3) && has(c,7,10) && fifth(c,n) && dominant(n)){
      if(target?.degrees && fifth(n,target) && (has(target,3,3)||has(target,3,4)) && !dominant(target))
        return (has(c,5,6)?'iiø–V–':'ii–V–')+(has(target,3,3)?'i':'I')+' hacia '+target.tonic+
          '. Canta la séptima del primer acorde y bájala medio tono a la tercera del dominante.'
      return 'Enlace ii–V. Busca la séptima del primero y la tercera del segundo.'
    }
    if(dominant(c) && down===1)
      return 'Dominante por semitono. Compara el tritono de la tercera y la séptima con el del dominante situado a tres tonos.'
    if(chords[index].bass!=null && chords[index].bass===chords[index+1].bass)
      return 'Bajo común. Sostén la nota grave y escucha cómo cambian los intervalos que se forman sobre ella.'
    return ''
  }
  function safe(hand,line,basses){
    if(!hand.length || hand[0]<43 || hand.at(-1)>79)return false
    const top=hand.at(-1), low=Math.min(...line.map(n=>n.midi))
    if(low>=61 && top>low-3)return false
    return hand.every((p,i)=>!line.some(n=>clash(p,n.midi)||Math.abs(p-n.midi)<3) &&
      !basses.some(b=>b!=null && (p-b<7 || clash(p,b))) &&
      hand.slice(0,i).every(q=>p-q>=(p<55?3:2)&&!clash(p,q)&&pc(p)!==pc(q)))
  }
  function dropHand(hand,c,line,bass,prev){
    // Start with four close positions, drop the second voice from the top,
    // then choose the inversion that preserves the line under the solo.
    if(hand.length!==4)return null
    const close=hand.slice(), choices=[]
    for(let n=0;n<4;n++){
      for(const shift of [-12,0,12]){
        const h=[close[2]-12,close[0],close[1],close[3]].map(n=>n+shift)
        if(h.at(-1)-h[0]>21||h[0]>=h[1]||!safe(h,line,[bass]))continue
        let cost=Math.abs(h[0]-50)*.4+Math.abs(h[3]-hand[3])*.52
        if(prev?.length)cost+=h.reduce((s,p)=>s+Math.min(...prev.map(q=>Math.abs(p-q))),0)
        if(c.colors.includes(pc(h[0]))&&h[0]<53)cost+=4
        choices.push({h,cost})
      }
      close.push(close.shift()+12)
    }
    return choices.sort((a,b)=>a.cost-b.cost)[0]?.h
  }
  function colorsFor(c){
    const colors=new Set(c.colors)
    // E.g. a 13(#11) wants both the stated 13 and the altered 11.
    const top=c.degrees.find(([degree])=>degree>=9 && degree===+c.extent)
    if(top)colors.add(pc(c.root+top[1]))
    return colors
  }
  function response(hand,c,line,bass,next,variant) {
    // A short answer can omit the fifth, replace a doubled root or let an
    // inner tension move by a tone. Preserve guide tones and the bass part.
    if(hand.length<3||!c?.degrees)return hand
    const keep=new Set([...c.guides,...colorsFor(c)])
    const choices=[]
    for(const [i,p] of hand.entries()){
      if(keep.has(pc(p)))continue
      const other=hand.filter((_,j)=>j!==i)
      for(const d of [-2,2,-1,1,-3,3]){
        const q=p+d
        if(!c.pcs.includes(pc(q)) || pc(q)===c.bass)continue
        if(pc(q-c.root)===5 && c.pcs.includes(pc(c.root+4)))continue
        const h=other.concat(q).sort((a,b)=>a-b)
        if(h.at(-1)-h[0]>Math.max(11,hand.at(-1)-hand[0]) || !safe(h,line,[bass]))continue
        const cost=Math.abs(d)*.65+(next?.length?Math.min(...next.map(v=>Math.abs(v-q))):0)
        choices.push({h,cost})
      }
      if(other.length>=3)choices.push({h:other,cost:variant%2?1.9:.65})
    }
    return choices.sort((a,b)=>a.cost-b.cost)[0]?.h||hand
  }
  function handFor(setting,c,hand,bass,prev,line,style){
    if(!hand.length || !c?.degrees || setting==='atril')return hand.slice()
    if(setting==='drop'){
      return dropHand(hand,c,line,bass,prev)||hand.slice()
    }
    if(style==='cuartas' || style==='pedal' || c.slash || !c.guides.length)return hand.slice()
    const essential=new Set(c.guides)
    const color=colorsFor(c)
    const pool=c.pcs.filter(p=>p!==c.root && !(pc(p-c.root)===5 && c.pcs.includes(pc(c.root+4))))
    const complete=[...essential,...color].every(p=>hand.some(n=>pc(n)===p))
    if(pool.length<2 || complete && !hand.some(n=>pc(n)===c.root))return hand.slice()
    const results=[]
    for(const p of pool){
      for(let n=47+pc(p-47);n<=66;n+=12){
        let h=pool.map(x=>n+pc(x-n)).sort((a,b)=>a-b)
        const keep=q=>essential.has(pc(q))?3:color.has(pc(q))?2.6:pc(q-c.root)===2?2:1
        h=h.sort((a,b)=>keep(b)-keep(a)).slice(0,4).sort((a,b)=>a-b)
        if(!safe(h,line,[bass]))continue
        const distance=from=>h.reduce((s,v)=>s+Math.min(...from.map(q=>Math.abs(q-v))),0)
        results.push({h,cost:distance(hand)*.55+(prev?.length?distance(prev):0)+Math.abs(h[0]-54)*.4})
      }
    }
    return results.sort((a,b)=>a.cost-b.cost)[0]?.h || hand.slice()
  }

  // Rhythmic cells in eighths. The boundary of a change may move earlier,
  // never the melody or the chart. A one-beat dominant still gets an attack.
  const rhythms={
    jazz:[[0,3,5],[1,4,7],[0,2,5,7],[1,3,6],[0,3,6],[1,4,6],[0,3,5],[1,2,5]],
    space:[[1,5],[2,7],[0,5],[3,6]],
    bossa:[[0,3,6],[2,5],[0,3,6],[2,4,7]],
    salsa:[[1,3,4,7],[0,3,5,7]],
    timba:[[0,1.5,3,5.5,7],[1,3,4.5,6,7]],
  }
  function play(score,source,options={}){
    const {groove='jazz',style='sintesis',comp='auto',hand='rootless',bassMode='auto'}=options
    const bar=score.barBeats||4,pickup=score.pickup||0, notes=score.notes||[]
    const feel=comp==='auto'?(['salsa','timba','bossa'].includes(groove)?groove:'jazz'):comp
    const sync=feel!=='held', jazz=['jazz','space'].includes(feel)
    const walking=bassMode==='walk'||(bassMode==='auto'&&jazz)
    const swing=(jazz && (score.meter||'4/4').endsWith('/4'))?Math.max(57,Math.min(67,Math.round(68-((options.bpm||score.bpm||100)-95)/11))):50
    const chords=source.chords.map(c=>({...c,voicing:c.voicing.slice()}))
    const piano=[],bassLine=[],starts=[],shapes=chords.map(c=>parseChord(c.name))
    let fallback=0,anticipated=0
    const beatOf=t=>Math.floor((t-pickup+eps)/bar)
    for(const [i,c] of chords.entries()){
      const prior=chords[i-1], line=within(notes,c.at,end(c))
      c.voicing=handFor(hand,shapes[i],c.voicing,c.bass,prior?.voicing,line,style)
      if(hand==='drop' && c.voicing.length && c.voicing.at(-1)-c.voicing[0]<12)fallback++
      const b=Math.max(0,beatOf(c.at)), j=Math.round((c.at-pickup)*2)
      let start=c.at
      const grid=same((c.at-pickup)*2,j)
      if(sync && grid && c.at>=pickup-eps && c.voicing.length){
        const isBar=same(c.at,b*bar+pickup)
        const pre=prior&&same(end(prior),c.at)&&prior.voicing.length&&
          prior.dur>=1.5 && c.at-starts[i-1]>=1.5 && c.dur>=1 &&
          (jazz?(isBar&&b%3!==0 || !isBar && (i+b)%3===1):isBar || feel==='timba')
        if(pre&&safe(c.voicing,within(notes,c.at-.5,c.at),[prior.bass])){
          start-=.5
          anticipated++
        }else if(c.dur>=1.5 && c.at>=pickup && (
          feel==='space' || jazz && (i+b)%3===0 && line.some(n=>same(n.at,c.at)) ||
          feel==='salsa' && !(j%4) && !(b%2) || feel==='timba' && (b%2))) start+=.5
      }
      starts.push(start)
    }
    for(const [i,c] of chords.entries()){
      if(!c.voicing.length)continue
      const start=starts[i], stop=Math.min(end(c),starts[i+1]??Infinity)
      if(!sync){piano.push({...c,chordIndex:i,velocity:.94});continue}
      const attacks=[start]
      for(let b=Math.max(0,beatOf(start));b*bar+pickup<stop-eps;b++){
        const origin=b*bar+pickup
        const cells=rhythms[feel]||rhythms.jazz
        const offset=(feel==='salsa'||feel==='timba')&&options.clave?.endsWith('32')?1:0
        for(const eighth of cells[(b+offset)%cells.length]){
          const t=origin+eighth/2
          if(t<=start+eps || t>=Math.min(stop,origin+bar)-eps || t<c.at+.5-eps ||
            t-attacks.at(-1)<.5-eps || stop-t<.5-eps)continue
          const line=within(notes,t,t+.5)
          // Answer rests or long tones. Avoid doubling busy melodic figures.
          if(jazz && (c.dur<=1+eps || t-attacks.at(-1)<1-eps ||
            (start<c.at && t-start<1.5-eps) || (i===chords.length-1 && c.dur<=4 && attacks.length>=2)))continue
          if(jazz && (line.length>1 || (line.some(n=>same(n.at,t)) && (b+i+eighth)%3!==1)))continue
          if(feel==='space' && (t-attacks.at(-1)<1.5-eps || c.dur<3.5 || stop-t<1))continue
          if((options.bpm||score.bpm)>168 && t-attacks.at(-1)<.75)continue
          attacks.push(t)
        }
      }
      for(const [k,at] of attacks.entries()){
        const available=(attacks[k+1]??stop)-at, early=at<c.at-eps
        const phraseEnd=i===chords.length-1 && k===attacks.length-1
        let desired=early?1.5:(k+i)%3===0 && jazz?1:.5
        if(feel==='space')desired=early?1.5:c.dur<=2?.5:1
        if(feel==='timba' && !same(at*2,Math.round(at*2)))desired=.25
        if(phraseEnd && available>=1)desired=available
        const dur=Math.min(available,desired)
        if(dur<=eps)continue
        const moved=k>0 && style!=='cuartas' && hand!=='atril'
        const voicing=moved?response(c.voicing,shapes[i],within(notes,at,at+dur),c.bass,chords[i+1]?.voicing,i+k):c.voicing
        const articulation=early?'accent':dur>=1?'tenuto':(i+k)%3===1?'accent':'staccato'
        const velocity=early?1.05:phraseEnd?.92:articulation==='accent'?1.02:articulation==='tenuto'?.93:k?.74:.82
        piano.push({at,dur,voicing:voicing.slice(),name:c.name,chordIndex:i,early,articulation,velocity,
          gate:articulation==='staccato'?.56:articulation==='accent'?.84:.96})
      }
    }
    for(const [i,c] of chords.entries()){
      if(c.bass==null)continue
      const next=chords[i+1], h=shapes[i]
      const walk=walking && style!=='pedal' && c.at>=pickup-eps && h?.degrees &&
        same(c.at*2,Math.round(c.at*2)) && c.dur>=1.5
      if(!walk){bassLine.push({at:c.at,dur:c.dur,bass:c.bass,name:c.name});continue}
      let previous=c.bass
      for(let j=0;j<c.dur-eps;j++){
        const close=!next && j>=c.dur-2-eps
        const at=c.at+j,dur=close?end(c)-at:Math.min(1,end(c)-at)
        const last=j+1>=c.dur-eps
        const target=last && next?.bass!=null && same(next.at,end(c))?next.bass:null
        const upper=within(piano,at,at+dur).flatMap(e=>e.voicing),lead=within(notes,at,at+dur)
        let bass=c.bass
        if(j && !close){
          const center=target??(next?.bass??c.bass)
          const candidates=[]
          for(let p=28;p<=47;p++){
            const delta=Math.abs(p-previous), step=Math.abs(p-center)
            if(delta>7||upper.some(q=>q-p<7||clash(p,q))||lead.some(n=>clash(p,n.midi)))continue
            const member=h.pcs.includes(pc(p)), chromatic=target!==null && step===1
            if(!member && !chromatic)continue
            const loss=(delta===0?6:Math.abs(delta-2)*.8)+Math.max(0,delta-4)+
              step*(target===null?.25:.63)-(chromatic?3:0)+(target!==null&&step===0?5:0)+
              (member&&[0,3,4,7].includes(pc(p-h.root))?-.8:0)+Math.abs(p-37)*.095
            candidates.push({p,loss})
          }
          bass=candidates.sort((a,b)=>a.loss-b.loss)[0]?.p??c.bass
        }
        const name=h.pcs.includes(pc(bass))?c.name:undefined
        bassLine.push({at,dur,bass,name,gate:close?.97:.82,velocity:j?.88:1})
        if(close)break
        previous=bass
      }
    }
    return {...source,chords,piano,bassLine,swing,feel,fallback,anticipated}
  }
  root.EizyComping={play,degree,explain}
  if(typeof module==='object')module.exports=root.EizyComping
})(globalThis)
