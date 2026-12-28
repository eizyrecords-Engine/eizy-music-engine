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
  function dropHand(hand,c,line,basses,prev){
    // Start with four close positions, drop the second voice from the top,
    // then choose the inversion that preserves the line under the solo.
    if(hand.length!==4)return null
    const close=hand.slice(), choices=[]
    for(let n=0;n<4;n++){
      for(const shift of [-12,0,12]){
        const h=[close[2]-12,close[0],close[1],close[3]].map(n=>n+shift)
        if(h.at(-1)-h[0]>21||h[0]>=h[1]||!safe(h,line,basses))continue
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
      return dropHand(hand,c,line,[bass],prev)||hand.slice()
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
    timba:[[0,1.5,3,5.5,7],[1,3,4.5,6,7]],
  }
  // Bass tumbao on the "and" of two and beat four. Sustain the last
  // stroke across the downbeat, without inventing changes in the chart.
  function tumbaoBass(score,chords,shapes,piano){
    const pickup=score.pickup||0, out=[]
    for(const [i,c] of chords.entries()){
      if(c.bass==null||end(c)<=pickup+eps)continue
      const from=Math.max(c.at,pickup), stop=end(c)
      const shape=shapes[i]
      const fifth=shape?.degrees?.find(([d])=>d===5)?.[1]
      const support=Number.isFinite(fifth)&&!shape.slash?
        [c.bass+fifth-12,c.bass+fifth].filter(v=>v>=28&&v<=47):[]
      const previous=out.at(-1)
      const attack=(at,answer=false)=>{
        const to=Math.min(stop,at+(answer?1.5:2.5))
        const bass=answer?support.find(v=>!within(piano,at,to).some(n=>n.voicing.some(p=>p-v<7||clash(p,v)))&&
          !within(score.notes||[],at,to).some(n=>clash(n.midi,v)))??c.bass:c.bass
        const last=out.at(-1)
        if(last&&end(last)>at+eps)last.dur=at-last.at
        out.push({at,dur:stop-at,bass,name:c.name,chordIndex:i,velocity:answer?.9:1,gate:answer?.88:.97})
      }
      // Use an entry only when beginning, changing harmony or returning
      // from silence. A sustained chord shares one grid across barlines.
      const positions=[]
      for(let b=Math.floor((from-pickup)/4);pickup+4*b<stop-eps;b++){
        for(const pos of [1.5,3]){
          const t=pickup+4*b+pos
          if(t>=from-eps&&t<stop-eps)positions.push([t,pos===1.5])
        }
      }
      if(!previous||!same(end(previous),from)||previous.bass!==c.bass||previous.name!==c.name){
        if(!positions.length||positions[0][0]-from>=.5-eps)attack(from)
      }else previous.dur=stop-previous.at
      for(const [at,answer] of positions)attack(at,answer)
    }
    return out
  }

  // A two-bar piano conversation. Each row addresses an eighth slot,
  // a register of the selected hand, an accent and the space it occupies.
  // The last son stroke moves to the & of four in rumba.
  const twoSide=[[1,'low',.73,.5],[2,'high',1.03,.5],[4,'guides',1.02,.5],
    [5,'low',.71,.5],[7,'high',.91,.5]]
  const threeSide=[[0,'full',1.04,1],[2,'low',.71,.5],[3,'guides',1.09,1],
    [5,'high',.8,.5],[6,'full',1.02,1]]
  const threeRumba=[...threeSide.slice(0,-1),[7,'full',1.04,.5]]
  const threeAt=(bar,clave)=>(bar+(clave?.endsWith('32')?1:0))%2===1
  function montunoHand(hand,shape,role){
    if(hand.length===1||role==='full')return hand.slice()
    if(role==='low')return hand.slice(0,hand.length<=3?1:2)
    if(role==='high')return hand.slice(hand.length<=2?-1:-2)
    const guides=hand.filter(n=>shape?.guides?.includes(pc(n)))
    return guides.length>=2?guides:hand.slice(0,2)
  }
  // Answer the lower voice in the next inversion when the melody leaves
  // space. Retain the third/seventh in the guide-tone response.
  function claveAnswer(c,notes,at,dur,part){
    const low=c.voicing[0]+12
    const answer=[c.voicing.at(-1),low].sort((a,b)=>a-b)
    return safe(answer,within(notes,at,at+dur),[c.bass])?answer:part
  }
  function salsaPiano(score,chords,shapes,{clave,hand}){
    const pickup=score.pickup||0, out=[]
    const barAt=t=>Math.floor((t-pickup+eps)/4)
    const three=b=>threeAt(b,clave)
    const cells=clave?.startsWith('rumba')?threeRumba:threeSide
    const starts=chords.map((c,i)=>{
      const prev=chords[i-1],b=barAt(c.at)
      // Only lean into the two side on &4 when the new hand can sound
      // over the previous bass and written melody without a collision.
      if(b>0&&!three(b)&&same(c.at,pickup+b*4)&&prev?.voicing.length&&
        prev.name!==c.name&&same(end(prev),c.at)&&prev.dur>=1.5&&c.dur>=1&&
        safe(c.voicing,within(score.notes||[],c.at-.5,c.at),[prev.bass]))return c.at-.5
      return Math.max(c.at,pickup)
    })
    for(const [i,c] of chords.entries()){
      const from=starts[i],stop=Math.min(end(c),starts[i+1]??Infinity,score.beats)
      if(!c.voicing.length||stop<=from+eps)continue
      const hits=[]
      for(let b=barAt(from);pickup+b*4<stop-eps;b++){
        for(const [slot,role,velocity,length] of (three(b)?cells:twoSide)){
          const at=pickup+b*4+slot/2
          if(at>=from-eps&&at<stop-eps)hits.push({at,role,velocity,length})
        }
      }
      // Pick up short or off-grid changes without restarting the clave.
      const early=from<c.at-eps
      if(!hits.length||hits[0].at-from>.5+eps||early&&!same(hits[0].at,from))
        hits.unshift({at:from,role:'full',velocity:early?1.04:.93,length:1})
      for(const [j,hit] of hits.entries()){
        const {at,role,velocity,length}=hit
        const dur=Math.min(length,(hits[j+1]?.at??stop)-at)
        if(dur<=eps)continue
        const articulation=velocity>=1?'accent':dur>=1?'tenuto':'staccato'
        const broken=hand==='clave'||!hand
        let voicing=montunoHand(c.voicing,shapes[i],hits.length===1||!broken?'full':role)
        if(hand==='clave'&&role==='high'&&hits.length>1&&velocity<1)
          voicing=claveAnswer(c,score.notes||[],at,dur,voicing)
        out.push({at,dur,voicing,velocity,articulation,name:c.name,chordIndex:i,
          early:at<c.at-eps,claveSide:three(barAt(at))?3:2,
          gate:articulation==='staccato'?.56:articulation==='accent'?.83:.94})
      }
    }
    return out
  }

  // Use the clave to locate the spaces between phrases, not as a list
  // of notes to double. A sustained harmony gets one long answer per side.
  // Only a gap in the melody admits the short inner-voice pickup.
  function jazzClave(score,chords,shapes,{clave,hand,pulse,bpm}){
    const pickup=score.pickup||0,notes=score.notes||[],out=[]
    const barAt=t=>Math.floor((t-pickup+eps)/4)
    const three=b=>threeAt(b,clave)
    const rumba=clave?.startsWith('rumba')
    const fast=(bpm||score.bpm||100)*(pulse==='eighth'?2:1)>210
    const starts=chords.map((c,i)=>{
      const prev=chords[i-1],b=barAt(c.at)
      // Resolve a change into side two before the bar, then hold it
      // across the downbeat. No extra strike on the new root.
      if(b>0&&!three(b)&&same(c.at,pickup+b*4)&&c.dur>=2&&
        prev?.voicing.length&&prev.dur>=2&&prev.name!==c.name&&same(end(prev),c.at)&&
        safe(c.voicing,within(notes,c.at-.5,c.at),[prev.bass]))return c.at-.5
      return Math.max(c.at,pickup)
    })
    for(const [i,c] of chords.entries()){
      const from=starts[i],stop=Math.min(starts[i+1]??Infinity,end(c),score.beats)
      if(!c.voicing.length||stop<=from+eps)continue
      const shape=shapes[i],hits=[]
      for(let b=barAt(from);pickup+b*4<stop-eps;b++){
        const t=pickup+4*b,side=three(b),cycle=Math.floor(b/2)
        const sparse=within(notes,t,t+4).length<=4
        const pos=side?1.5:(sparse&&cycle%2?1:.5)
        const at=t+pos
        if(at>=from-eps&&at<=stop-.75+eps)
          hits.push({at,span:side?(rumba?2:1.5):2.5})
        // A muted 'a of three' every other pair, or a late answer in
        // rumba. Suppress fills under moving lines and before a change.
        const ghost=t+(side?3.5:2.75)
        if(!fast&&(side?rumba&&cycle%2===1:cycle%2===0)&&ghost>=from+1.5-eps&&
           ghost+.75<=stop+eps&&sparse&&
           !within(notes,ghost-.25,ghost+.25).some(n=>n.at>=ghost-.25-eps))
          hits.push({at:ghost,span:.5,ghost:true})
      }
      const early=from<c.at-eps
      const first=hits[0]
      const repeated=i&&same(end(chords[i-1]),from)&&chords[i-1].name===c.name&&chords[i-1].voicing.length
      // Give short harmonies their own space. Avoid striking twice when
      // the actual chord onset nearly coincides with the syncopation.
      if(!first||early||first.ghost||!repeated&&(first.at-from>1+eps||stop-first.at<.75-eps)){
        while(hits.length&&hits[0].at-from<(early?2:1.5)-eps)hits.shift()
        hits.unshift({at:from,span:early?3:2})
      }
      for(const [j,h] of hits.entries()){
        const {at,ghost,span}=h
        const side=three(barAt(at))
        const dur=Math.min(span,(hits[j+1]?.at??stop)-at)
        if(dur<=eps)continue
        const moving=hand==='clave'||!hand
        let voicing=c.voicing.slice()
        if(moving){
          // On the three side, resolve an inner voice to an available
          // tension by step. Never add pitches outside the chord symbol.
          if(side&&!ghost&&at>=c.at-eps&&shape?.degrees)
            voicing=response(voicing,shape,within(notes,at,at+dur),c.bass,chords[i+1]?.voicing,i)
          const guides=voicing.filter(n=>shape?.guides?.includes(pc(n)))
          // Keep the named tensions and both guide tones. Thin a plain
          // fifth on the two side, leaving space for the bass and singer.
          if(ghost)voicing=guides.length>=2?guides:voicing.slice(-2)
          else if(voicing.length>=4&&shape?.degrees&&(!side||same(at,from)&&!early)){
            const thin=voicing.filter(n=>pc(n-shape.root)!==7||guides.includes(n))
            if(thin.length>=3)voicing=thin
          }
        }
        const volume=ghost?.425:at<c.at-eps?.745:side?.72:.68
        out.push({at,dur,voicing,name:c.name,chordIndex:i,early:at<c.at-eps,claveSide:side?3:2,
          velocity:volume,gate:ghost?.52:.93,articulation:ghost?'staccato':'tenuto',softChord:true})
      }
    }
    return out
  }

  // Use the En clave attacks as the score. Recompute only the piano keys,
  // so even a difficult anticipation keeps its exact onset, gate and touch.
  function openClaveHands(score,source,chords,shapes,piano){
    const notes=score.notes||[],leads=[]
    for(const hit of piano)if(hit.early)leads[hit.chordIndex]=hit.at
    let fallback=0
    for(const [i,c] of chords.entries()){
      const original=source.chords[i].voicing,shape=shapes[i]
      if(!original.length||!shape?.degrees)continue
      const start=leads[i]??c.at
      const line=within(notes,start,end(c)),previous=chords[i-1]
      const basses=start<c.at-eps?[c.bass,previous?.bass]:[c.bass]
      const drop=h=>dropHand(h,shape,line,basses,previous?.voicing)
      let opened=drop(original)
      // The original-reader path often supplies a three-note shell.
      // Complete it from the printed symbol only, preferring guide tones
      // and explicit extensions. A true triad is never given a seventh.
      if(!opened&&original.length===3&&shape.pcs.length>=4){
        const colors=colorsFor(shape)
        const rank=p=>shape.guides.includes(p)?0:colors.has(p)?1:p===shape.root?3:2
        const missing=shape.pcs.filter(p=>!original.some(m=>pc(m)===p))
          .sort((a,b)=>rank(a)-rank(b))
        for(const pitch of missing){
          const close=original.map(m=>original[0]+pc(m-original[0]))
          close.push(original[0]+pc(pitch-original[0]))
          opened=drop(close.sort((a,b)=>a-b))
          if(opened)break
        }
      }
      if(opened)c.voicing=opened
      else{
        // The normal clave hand is already safe over the previous bass
        // when a change was anticipated. Keep it if the source would clash.
        if(start>=c.at-eps||safe(original,line,basses))c.voicing=original.slice()
        fallback++
      }
    }
    for(const hit of piano)hit.voicing=chords[hit.chordIndex].voicing.slice()
    return fallback
  }

  // The salsa bass owns its attacks. The piano and printed chord boundaries
  // stay where they are, including when the bass arrives on beat four.
  function salsaBass(score,chords,shapes,piano,options){
    const pickup=score.pickup||0, out=[]
    const three=bar=>threeAt(bar,options.clave)
    const tempo=(options.bpm||score.bpm||100)*(options.pulse==='eighth'?2:1)
    // A contour can change register only if the entire note fits below
    // the played piano, not just the voicing at the chord boundary.
    function fits(p,at,to){
      return !within(piano,at,to).some(n=>n.voicing.some(q=>q-p<7||clash(q,p)))&&
        !within(score.notes||[],at,to).some(n=>clash(n.midi,p)||Math.abs(n.midi-p)<3)
    }
    function attack(i,at,to,bass,velocity,gate,passing=false){
      const c=chords[i],last=out.at(-1)
      if(to<=at+eps||last&&at<=last.at+eps)return
      if(last&&end(last)>at)last.dur=at-last.at
      const name=passing&&!shapes[i].pcs.includes(pc(bass))?undefined:c.name
      out.push({at,dur:to-at,bass,name,chordIndex:i,velocity,gate,
        ...(at<c.at-eps?{early:true}:{}),...(passing?{passing:true}:{})})
    }
    for(const [i,c] of chords.entries()){
      const shape=shapes[i],from=Math.max(c.at,pickup),stop=end(c)
      if(c.bass==null||shape?.root==null||stop<=from+eps)continue
      const fixed=!!shape.slash||pc(c.bass)!==shape.bass
      const next=chords[i+1]
      const change=next?.bass!=null&&shapes[i+1]?.root!=null&&same(next.at,stop)&&
        (next.bass!==c.bass||next.name!==c.name)
      const last=out.at(-1)
      // Carry an anticipated bass through the following downbeat. Do not
      // retrigger the same pitch if the engraver restated a held chord.
      if(last&&(last.chordIndex===i||same(end(last),from)&&last.bass===c.bass&&last.name===c.name))
        last.dur=stop-last.at
      else attack(i,from,stop,c.bass,1,.95)

      const finalBar=Math.floor((stop-pickup-eps)/4),phase=stop-pickup-4*finalBar
      let arrival=stop
      if(change&&next.dur>=.75&&stop-from>=1.5){
        const leads=same(phase,4)?[1,.5]:same(phase,2)?[.5]:[]
        for(const lead of leads){
          const at=stop-lead
          if(at-from<.5-eps||!fits(next.bass,at,stop))continue
          arrival=at
          break
        }
      }
      // The two side leans on the fifth. The three side answers with
      // a third, suspension or sixth. Keep written inversions literal.
      function answer(bar,at,to){
        if(fixed)return c.bass
        const colors=bar%4===3?[6,3,4,5]:three(bar)?[3,4,5]:[5,3,4]
        for(const degree of colors){
          const pair=shape.degrees?.find(([d])=>d===degree)
          if(!pair)continue
          const high=c.bass+pair[1],choices=three(bar)?[high,high-12]:[high-12,high]
          for(const p of choices)if(p>=28&&p<=47&&fits(p,at,to))return p
        }
        return c.bass
      }
      for(let b=Math.floor((from-pickup)/4);pickup+4*b<arrival-eps;b++){
        const origin=pickup+4*b,off=origin+1.5,four=origin+3
        // An octave pickup at the end of a held phrase. Use the fifth
        // if the octave would cross the piano or leave the bass range.
        if(b%4===3&&b>=4&&!fixed&&tempo<175&&origin+.5>from+eps&&off<arrival-eps){
          const fifth=shape.degrees?.find(([d])=>d===5)?.[1]
          const p=[c.bass+12,c.bass-12,c.bass+fifth-12,c.bass+fifth]
            .find(v=>v>=28&&v<=47&&fits(v,origin+.5,off))
          if(p!=null)attack(i,origin+.5,stop,p,.76,.62)
        }
        if(off>from+eps&&off<arrival-eps&&arrival-off>=.5-eps&&off-out.at(-1).at>=.5-eps){
          const p=answer(b,off,Math.min(four,arrival))
          attack(i,off,stop,p,three(b)?.84:.96,three(b)?.72:.86)
        }
        if(four>from+eps&&four<arrival-eps&&arrival-four>=.5-eps&&four-out.at(-1).at>=.5-eps)
          attack(i,four,stop,c.bass,three(b)?1.07:.98,b%4===3?.85:.97)
      }

      // A single quiet step into the next bass on the responding side.
      // Prefer a nearby chord tone. A chromatic approach lasts only an
      // eighth and never replaces an explicitly written slash bass.
      const prior=out.at(-1),stepAt=arrival-.5
      if(change&&!fixed&&tempo<=210&&(three(finalBar)||finalBar%4===3)&&
        stepAt-prior.at>=.5-eps&&same(2*(stepAt-pickup),Math.round(2*(stepAt-pickup)))){
        const dir=prior.bass<=next.bass?-1:1
        const choices=[dir,2*dir,-dir,-2*dir].map(d=>next.bass+d)
          .filter(p=>p!==prior.bass&&p>=28&&p<=47&&Math.abs(p-prior.bass)<=7&&
            (shape.pcs.includes(pc(p))||Math.abs(p-next.bass)===1)&&fits(p,stepAt,arrival))
          .sort((a,b)=>Number(shape.pcs.includes(pc(b)))-Number(shape.pcs.includes(pc(a))))
        if(choices.length)attack(i,stepAt,stop,choices[0],.72,.69,true)
      }
      if(arrival<stop-eps)attack(i+1,arrival,end(next),next.bass,three(finalBar)?1.09:1.02,.98)
    }
    return out
  }

  // Work in band pulses, then map just the generated parts back onto
  // the written clock. The anacrusis and harmony retain their exact times.
  function play(score,source,options={}){
    // Changing groove also changes the automatic bass. A saved walking
    // setting from jazz must not silently disable the salsa rhythm.
    const salsa=options.groove==='salsa'
    if(salsa&&options.bassMode==='walk'&&!options.bassOverride)options={...options,bassMode:'auto'}
    const latin=salsa||options.groove==='timba'&&
      ['quarter','eighth'].includes(options.pulse)&&(!options.comp||options.comp==='auto')
    if(!latin)return playGrid(score,source,options,false)
    const rate=options.pulse==='eighth'?2:1
    const stretch=n=>({...n,at:n.at*rate,dur:n.dur*rate})
    const band={...score,barBeats:4,pickup:(score.pickup||0)*rate,beats:score.beats*rate,
      notes:(score.notes||[]).map(stretch)}
    const take=playGrid(band,{...source,chords:source.chords.map(stretch)},options,true)
    for(const line of [take.chords,take.piano,take.bassLine])for(const n of line){
      n.at/=rate
      n.dur/=rate
    }
    return {...take,tumbao:true}
  }
  function playGrid(score,source,options,latin){
    const {groove='jazz',style='sintesis',comp='auto',hand='rootless',bassMode='auto'}=options
    const bar=score.barBeats||4,pickup=score.pickup||0, notes=score.notes||[]
    const claveDrop=groove==='salsa'&&hand==='claveDrop'
    const feel=groove==='salsa'&&(hand==='clave'||claveDrop||comp==='montuno')?'salsa':comp==='auto'?(['salsa','timba','bossa'].includes(groove)?groove:'jazz'):comp
    const sync=feel!=='held', jazz=['jazz','space'].includes(feel)
    const walking=bassMode==='walk'||(bassMode==='auto'&&jazz)
    const swing=(!latin && jazz && (score.meter||'4/4').endsWith('/4'))?Math.max(57,Math.min(67,Math.round(68-((options.bpm||score.bpm||100)-95)/11))):50
    const chords=source.chords.map(c=>({...c,voicing:c.voicing.slice()}))
    const piano=[],bassLine=[],starts=[],shapes=chords.map(c=>parseChord(c.name))
    let fallback=0,anticipated=0
    const beatOf=t=>Math.floor((t-pickup+eps)/bar)
    for(const [i,c] of chords.entries()){
      const prior=chords[i-1], line=within(notes,c.at,end(c))
      c.voicing=handFor(claveDrop?'clave':hand,shapes[i],c.voicing,c.bass,prior?.voicing,line,style)
      if(hand==='drop' && c.voicing.length && c.voicing.at(-1)-c.voicing[0]<12)fallback++
      if(feel==='salsa')continue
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
          feel==='timba' && (b%2))) start+=.5
      }
      starts.push(start)
    }
    if(feel==='salsa'){
      const perform=comp==='montuno'?salsaPiano:jazzClave
      const rhythm=claveDrop?{...options,hand:'clave'}:options
      for(const hit of perform(score,chords,shapes,rhythm)){
        piano.push(hit)
        if(hit.early)anticipated++
      }
      if(claveDrop)fallback=openClaveHands(score,source,chords,shapes,piano)
    }else for(const [i,c] of chords.entries()){
      if(!c.voicing.length)continue
      const start=starts[i], stop=Math.min(end(c),starts[i+1]??Infinity)
      if(!sync){piano.push({...c,chordIndex:i,velocity:.94});continue}
      const attacks=[start]
      for(let b=Math.max(0,beatOf(start));b*bar+pickup<stop-eps;b++){
        const origin=b*bar+pickup
        const cells=rhythms[feel]||rhythms.jazz
        const offset=feel==='timba'&&options.clave?.endsWith('32')?1:0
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
          if(!latin && (options.bpm||score.bpm)>168 && t-attacks.at(-1)<.75)continue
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
    if(latin&&bassMode==='auto'&&style!=='pedal'){
      const line=groove==='salsa'?salsaBass(score,chords,shapes,piano,options):tumbaoBass(score,chords,shapes,piano)
      return {...source,chords,piano,bassLine:line,swing,feel,fallback,anticipated}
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
