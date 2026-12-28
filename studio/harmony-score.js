/* The display and MusicXML share one grid in concert pitch. Times in the
   player remain unquantized. A beat is a quarter, even in compound meters. */
(function (root) {
  'use strict'
  const ticks = 480
  const tick = n => Math.round(n * ticks)
  const letters = 'CDEFGAB', solfege = ['Do','Re','Mi','Fa','Sol','La','Si']
  const escape = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
  const colors = ['#ff9ab6', '#d5b2fb', '#83dbc9']
  const naturals=[0,2,4,5,7,9,11]
  const fifthsByKey=new Map()
  for(const scale of ['Cb Gb Db Ab Eb Bb F C G D A E B F# C#','Abm Ebm Bbm Fm Cm Gm Dm Am Em Bm F#m C#m G#m D#m A#m'])
    scale.split(' ').forEach((key,i)=>fifthsByKey.set(key,i-7))
  function fifthsOf(key) {
    // Enharmonic key names can arrive from MIDI, scans or manual input.
    const common={Dbm:'C#m',Gbm:'F#m','D#':'Eb','G#':'Ab','A#':'Bb'}
    return fifthsByKey.get(common[key]||key)??0
  }
  function alteration(step,fifths) {
    return (fifths<0?'BEADGCF':'FCGDAEB').slice(0,Math.abs(fifths)).includes(step)?Math.sign(fifths):0
  }
  function spelled(m,i,alter) {
    const octave=(m-naturals[i]-alter)/12-1
    return {step:letters[i],alter,octave,y:octave*7+i,label:solfege[i]+['♭','','♯'][alter+1]+octave}
  }
  function pitch(m,key) {
    const fifths=fifthsOf(key),pc=m%12
    // Diatonic spelling wins, including E-sharp in F-sharp major.
    for(let i=0;i<7;i++){
      const alter=alteration(letters[i],fifths)
      if((naturals[i]+alter+12)%12===pc)return spelled(m,i,alter)
    }
    const step=(fifths>0?'CCDDEFFGGAAB':'CDDEEFGGAABB')[pc]
    const i=letters.indexOf(step)
    return spelled(m,i,pc-naturals[i])
  }
  // Prefer the actual chord degree. The third of A7 is C-sharp even
  // when the key normally uses flats. The flat ninth is B-flat.
  function chordPitch(m,key,name,bass=false) {
    const c=name && root.EizyHarmonyEngine?.parseChord(name)
    if (!c?.tonic) return pitch(m,key)
    const degree=c.degrees.find(([,interval])=>(c.root+interval)%12===m%12)
    const step=bass&&c.slash&&m%12===c.bass ? c.slash[0] : degree ? letters[(letters.indexOf(c.tonic[0])+degree[0]-1)%7] : null
    if (!step) return pitch(m,key)
    const i=letters.indexOf(step), natural=naturals[i]
    const alter=(m+18-natural)%12-6
    if (Math.abs(alter)>1) return pitch(m,key)
    return spelled(m,i,alter)
  }
  const shapes = ['whole','half','quarter','eighth','16th','32nd','64th','128th','256th','512th','1024th']
  const longShapes = ['breve','long','maxima']
  const figures = shapes.flatMap((_,index) => {
    const base=ticks*4/2**index
    return Array.from({length:6},(_,dots)=>({index,d:base*(2-2**-dots),dots,dot:!!dots}))
      .filter(f=>Number.isInteger(f.d)).reverse()
  })
  // MusicXML names and the corresponding glyphs in the bundled Bravura.
  // These tables are also the only names accepted as element names in XML.
  const strokes={accent:0xe4a0,staccato:0xe4a2,tenuto:0xe4a4,staccatissimo:0xe4a6,
    spiccato:0xe4aa,'strong-accent':0xe4ac,'detached-legato':0xe4b2,
    stress:0xe4b6,unstress:0xe4b8,'soft-accent':0xed40}
  const inflections={scoop:0xe5d0,plop:0xe5e0,doit:0xe5d4,falloff:0xe5d7}
  const pauses={'breath-mark':0xe4ce,caesura:0xe4d1}
  const articulations={...strokes,...inflections,...pauses}
  const ornaments={'trill-mark':0xe566,turn:0xe567,'inverted-turn':0xe568,'delayed-turn':0xe567,
    'delayed-inverted-turn':0xe568,'vertical-turn':0xe56a,'inverted-vertical-turn':0xe56b,
    mordent:0xe56d,'inverted-mordent':0xe56c,shake:0xe582,schleifer:0xe587}
  const technical={'up-bow':0xe612,'down-bow':0xe610,'snap-pizzicato':0xe631,
    harmonic:0xe614,'open-string':0xe614,stopped:0xe633,bend:0xe5e3}
  const signs={...articulations,...ornaments,...technical,fermata:0xe4c0,
    pizzicato:true,arpeggiate:true,'non-arpeggiate':true}
  const dynamics={p:0xe520,f:0xe522,n:0xe526,pppppp:0xe527,ppppp:0xe528,pppp:0xe529,
    ppp:0xe52a,pp:0xe52b,mp:0xe52c,mf:0xe52d,pf:0xe52e,ff:0xe52f,fff:0xe530,
    ffff:0xe531,fffff:0xe532,ffffff:0xe533,fp:0xe534,fz:0xe535,sf:0xe536,
    sfp:0xe537,sfpp:0xe538,sfz:0xe539,sfzp:0xe53a,sffz:0xe53b,rf:0xe53c,rfz:0xe53d}
  const allowed=(table,name)=>typeof name==='string' && Object.hasOwn(table,name)
  const array=a=>Array.isArray(a)?a:[]
  const slurIds=(ids,legacy)=>array(ids).length?
    new Set(ids.filter(i=>Number.isInteger(i)&&i>=1&&i<=16)):legacy?[1]:[]
  const validRatio=r=>array(r).length===2 && [r[0],r[1]].every(v=>Number.isInteger(v)&&v>0&&v<=128)
  const graceKeys=g=>array(g).slice(0,16).filter(m=>Number.isInteger(m)&&m>=0&&m<=127)
  const clamp = (x,a,b) => Math.min(b,Math.max(x,a))

  // Chord changes, piano attacks and bass steps are independent timelines.
  // Project the played events onto the same grid used for MusicXML.
  function lines(score,arrangement,shift) {
    const transpose = m => clamp(m+shift,0,127)
    // One event can contain multiple noteheads. A tie joins only the
    // pitches shared with the next attack and never crosses to another hand.
    function staff(rows,written=true){
      const events=rows.map(n=>{
        const pitches=n.keys?.length?n.keys:n.midi==null?[]:[n.midi]
        const keys=Array.from(new Set(pitches.map(transpose))).sort((a,b)=>a-b)
        return {at:n.at,dur:n.dur,written,keys,figure:n.figure,dots:n.dots,tupletRatio:n.tupletRatio,
          marks:n.marks,articulation:n.articulation,dynamic:n.dynamic,tremolo:n.tremolo,bendAlter:n.bendAlter,
          grace:graceKeys(n.grace).map(transpose),
          slurStarts:[],slurEnds:[]}
      })
      const arcs=new Map(),slides=new Map()
      for(const [i,n] of events.entries()){
        if(!n.keys.length)continue
        const source=rows[i],next=events[i+1]
        if(next && tick(n.at+n.dur)===tick(next.at)){
          const requested=source.tieKeys?.length?source.tieKeys.map(transpose):source.tie?n.keys:[]
          const held=n.keys.filter(m=>requested.includes(m) && next.keys.includes(m))
          if(held.length){n.tieOut=held;next.tieIn=held}
        }
        // Pair endpoints before splitting at barlines. Nested phrases, ties
        // and slides use independent channels on each original staff.
        for(const id of slurIds(source.slurEnds,source.slurEnd)){
          if(!arcs.has(id))continue
          arcs.get(id).slurStarts.push(id)
          n.slurEnds.push(id)
          arcs.delete(id)
        }
        for(const id of slurIds(source.slurStarts,source.slurStart))arcs.set(id,n)
        if(slides.has(source.glissEnd)){
          slides.get(source.glissEnd).glissStart=source.glissEnd
          n.glissEnd=source.glissEnd
          slides.delete(source.glissEnd)
        }
        if(['glissando','slide'].includes(source.glissStart))slides.set(source.glissStart,n)
      }
      return events
    }
    const melody=score.written?.length?staff(score.written):staff(score.notes,false)
    if(arrangement.source){
      const parts=score.lower?.length?[melody,staff(score.lower)]:[melody]
      if(arrangement.addPiano)parts.push(arrangement.piano.map(c=>({...c,keys:c.voicing.map(transpose)})))
      if(arrangement.addBass)parts.push(arrangement.bassLine.map(c=>({...c,keys:[transpose(c.bass)]})))
      return parts
    }
    return [
      melody,
      (arrangement.piano||arrangement.chords).map(c=>({...c,
        name:c.name||arrangement.chords[c.chordIndex]?.name,
        keys:c.voicing.map(transpose)})),
      arrangement.keepLower && score.lower?.length?staff(score.lower):
      (arrangement.bassLine||arrangement.chords).map(c=>({...c,
        keys:c.bass==null?[]:[transpose(c.bass)]}))
    ]
  }

  function figure(bar,at,left,rest) {
    const pos=(at-bar.origin)%bar.group
    const triplet=[640,320,160,80,40,20,10].indexOf(left)
    if(triplet>=0)return {index:triplet+1,triplet:true,tupletRatio:[3,2],d:left}
    // A recorded MIDI performance can have offsets outside the written grid.
    // Keep its exact duration in XML, avoiding dozens of microscopic ties.
    if(left%15 && !figures.some(f=>f.d===left)) {
      const d=Math.min(left,1920)
      return {d,index:figures.find(f=>f.d<=d)?.index??6,odd:true}
    }
    let max=left
    if(pos) {
      // Show which beat the offbeat chord anticipates, including an attack
      // on the last eighth or sixteenth tied into the next bar.
      max=Math.min(max,bar.group-pos)
      if(pos%240 && bar.group>=480 && max>240) max=Math.min(max,240-pos%240)
    } else if ((at-bar.origin)%960 && bar.group===480 && bar.common && left>480) {
      // Keep the halfway point of 4/4 visible, especially on rests.
      max=480
    }
    if(rest && !bar.compound && max>480 && max<960) max=480
    const exact=figures.find(f=>f.dots<=1 && f.d<=max && (!f.dot || !rest || bar.compound))
    return exact || {d:max,index:6,odd:true}
  }

  function writtenFigure(d,source) {
    // Rounded endpoints of e.g. a septuplet can differ by a tick. Preserve
    // the original symbol and ratio, but never round the measure total.
    const ratio=validRatio(source?.tupletRatio)?source.tupletRatio:null
    const [actual,normal]=ratio||[1,1]
    const index=shapes.indexOf(source?.figure)
    const dots=source?.dots
    const long=longShapes.indexOf(source?.figure)+1
    // For very short values the 480-division grid alternates rounded
    // durations. Keep an explicitly written flag count across rounding.
    if((index>=0||long) && (dots==null||Number.isInteger(dots)&&dots>=0&&dots<=5)){
      const nominal=ticks*4*2**(long||-index)*(2-2**-(dots||0))*normal/actual
      if(Math.abs(nominal-d)<1)return {index:long?0:index,long,d,dots:dots||0,dot:!!dots,
        tupletRatio:ratio,triplet:actual===3&&normal===2}
    }
    const exact=figures.find(f=>(index<0||index===f.index) &&
      (!Number.isInteger(dots)||dots===f.dots) &&
      Math.abs(f.d*normal/actual-d)<(ratio?1.001:.001))
    if(exact)return {...exact,d,tupletRatio:ratio,triplet:actual===3&&normal===2}
    if(!ratio){
      const simple=figures.find(f=>f.d===d)
      if(simple)return simple
      const triplet=[640,320,160,80,40,20,10].indexOf(d)
      if(triplet>=0)return {index:triplet+1,triplet:true,tupletRatio:[3,2],d}
    }
    return {d,index:figures.find(f=>f.d<=d*actual/normal)?.index??7,odd:true,tupletRatio:ratio}
  }
  function split(bar,track,start,end,source) {
    const keys=source?.keys||[], rest=!keys.length
    let at=Math.max(start,bar.start)
    const stop=Math.min(end,bar.end)
    const fullRest=rest && at===bar.start && stop===bar.end && bar.full &&
      (!source?.written || stop-at===4*ticks && !validRatio(source.tupletRatio))
    while(at<stop) {
      const first=at===start
      const fig=fullRest?{d:stop-at,index:0,fullRest:true}:source?.written?
        writtenFigure(stop-at,first&&stop===end?source:null):figure(bar,at,stop-at,rest)
      const last=at+fig.d===end
      const articulation=first && !rest && allowed(articulations,source?.articulation) ? source.articulation : ''
      const marks=first?[...new Set([articulation,...array(source?.marks)].filter(m=>allowed(signs,m)))]:[]
      const slurStarts=first?[...slurIds(source?.slurStarts)]:[]
      const slurEnds=last?[...slurIds(source?.slurEnds)]:[]
      // Automatic splits continue the whole sonority. Written ties may
      // instead prolong one inner tone while the other fingers move.
      const inKeys=at>start?keys:source?.tieIn||[]
      const outKeys=at+fig.d<end?keys:source?.tieOut||[]
      bar.parts[track].push({...fig,at,keys,name:source?.name,articulation,inKeys,outKeys,
        from:!rest && inKeys.length===keys.length,to:outKeys.length>0,marks,
        tremolo:first && !rest && [1,2,3,4,5].includes(source?.tremolo)?source.tremolo:0,
        dynamic:first && allowed(dynamics,source?.dynamic)?source.dynamic:'',
        bendAlter:Number.isFinite(source?.bendAlter)?source.bendAlter:null,
        grace:first && !rest?graceKeys(source.grace):[],
        slurStarts,slurEnds,slurStart:!!slurStarts.length,slurEnd:!!slurEnds.length,
        glissStart:first && ['glissando','slide'].includes(source?.glissStart) && source.glissStart,
        glissEnd:last && ['glissando','slide'].includes(source?.glissEnd) && source.glissEnd})
      at+=fig.d
    }
  }

  // Include rests in the brackets and avoid combining successive groups.
  function tuplets(track){
    for(let j=0;j<track.length;j++){
      const ratio=track[j].tupletRatio
      if(!ratio)continue
      // A quarter and an eighth may fill a triplet together. Count units
      // of the shortest written value rather than counting attacks alone.
      let end=j,units=0,shortest=0
      for(;;){
        const n=track[end]
        shortest=Math.max(shortest,n.index)
        units+=(2-2**-(n.dots||0))/2**n.index
        if(units*2**shortest>=ratio[0] || !track[end+1]?.tupletRatio?.every((v,k)=>v===ratio[k]))break
        end++
      }
      track[j].tupletStart=true
      track[end].tupletEnd=true
      j=end
    }
  }

  function beamGroups(track,bar) {
    // Group by the written beat (the dotted quarter in 6/8). Rests never
    // acquire stems. Secondary beams start or finish with short hooks.
    for(let a=0;a<track.length;) {
      const group=Math.floor((track[a].at-bar.origin)/bar.group)
      let b=a
      while(b<track.length && track[b].keys.length && track[b].index>=3 &&
        (a===b || !track[b].tupletStart && !track[b-1].tupletEnd) &&
        !track[b].odd && Math.floor((track[b].at-bar.origin)/bar.group)===group) b++
      if(b>a+1) for(let j=a;j<b;j++) {
        const n=track[j]
        n.beams=[]
        for(let level=3;level<=n.index;level++) {
          const prev=j>a && track[j-1].index>=level
          const next=j<b-1 && track[j+1].index>=level
          const back=j===b-1 || j>a && (n.at-bar.origin)%(1920/2**(level-1))!==0
          n.beams.push(prev ? next ? 'continue':'end' : next ? 'begin':back?'backward hook':'forward hook')
        }
      }
      a=Math.max(a+1,b)
    }
  }

  function registerFor(track,i) {
    let lo=128,hi=-1,sum=0,count=0
    for(const event of track)for(const m of event.keys) {
      lo=Math.min(lo,m);hi=Math.max(hi,m);sum+=m;count++
    }
    if(!count)return {bass:i===2,shift:0,top:i===2?26:38}
    // Prefer a standard clef unless the octave sign saves ledger lines.
    // Concert middle C is three spaces from the centre of either staff.
    let best, min=Infinity
    for(const bass of [true,false])for(let octave=-3;octave<=3;octave++) {
      const center=(bass?50:71)+octave*12
      const loss=Math.max(center-lo,hi-center)+Math.abs(center-sum/count)*.45+
        Math.abs(octave)*2+(bass===(i===2)?0:i===1?1:7)
      if(loss<min){min=loss;best={bass,shift:octave,top:(bass?26:38)+octave*7}}
    }
    return best
  }

  function measures(score,arrangement,shift=0) {
    const bars=[],tracks=lines(score,arrangement,shift)
    let padding=0
    const register=tracks.map((track,i)=>{
      // Keep the G and F clefs of the scanned grand staff even when both
      // hands happen to play in the middle register.
      const paired=!!(arrangement.source&&score.lower?.length)
      const original=arrangement.source?(i===0||paired&&i===1):i===2&&arrangement.keepLower&&score.lower?.length
      const role=arrangement.source&&i>0&&!original?(arrangement.addBass&&i===tracks.length-1?2:1):i
      const clef=original?{bass:i>0,shift:0,top:i>0?26:38}:registerFor(track,role)
      // Keep the entire scrolling staff and the fixed clef aligned when a
      // score needs additional room for stacked ornaments and dynamics.
      let above=0,below=0
      for(const n of track){
        const count=new Set(array(n.marks).filter(m=>allowed(signs,m))).size
        above=Math.max(above,count*13)
        below=Math.max(below,(allowed(dynamics,n.dynamic)?20:0)+count*7)
      }
      padding+=above
      const y=top[i]+padding
      padding+=below
      return {...clef,role,paired,y,below,fifths:fifthsOf(score.key)}
    })
    const chart=arrangement.source && Array.isArray(score.chords)?score.chords:arrangement.chords||[]
    const [num,den]=(score.meter||'4/4').split('/').map(Number)
    const normal=tick(score.barBeats||4*num/den),last=tick(score.beats)
    const compound=den>=8 && num>=6 && num%3===0
    const group=compound?5760/den:Math.min(480,1920/den)
    let chord=0
    for(let start=0;start<last;) {
      const pickup=!start && tick(score.pickup||0)
      const end=Math.min(last,start+(pickup||normal))
      if(end<=start || bars.length>=8192)throw Error('Reduce el número de compases.')
      const key=score.barKeys?.[bars.length]||score.key
      const staff=key===score.key?register:register.map(r=>({...r,fifths:fifthsOf(key)}))
      const bar={start,end,key,parts:tracks.map(()=>[]),chords:[],register:staff,group,compound,common:num===4 && den===4,
        height:staffHeight(register),phrases:[],
        origin:pickup?end-normal:start,full:end-start===normal,last:end===last,minScale:46}
      while(chord<chart.length && tick(chart[chord].at)<end)
        bar.chords.push(chart[chord++])
      bars.push(bar)
      start=end
    }
    tracks.forEach((track,index)=>{
      let j=0
      const arcs=new Map(),slides=new Map()
      for(const bar of bars) {
        let cursor=bar.start
        while(j<track.length && cursor<bar.end) {
          const n=track[j],start=tick(n.at),end=tick(n.at+n.dur)
          if(start>=bar.end)break
          if(end<=cursor || !n.keys.length && !n.written || end<=start){j++;continue}
          if(cursor<start)split(bar,index,cursor,start)
          split(bar,index,start,end,n)
          cursor=Math.max(cursor,end)
          if(end<=bar.end)j++
        }
        if(cursor<bar.end)split(bar,index,cursor,bar.end)
        tuplets(bar.parts[index])
        beamGroups(bar.parts[index],bar)
        prepare(bar,index,bar.key)
        // Carry phrase marks independently through the SVG of each bar.
        const incoming=new Map(arcs),gliss=new Map(slides)
        for(const n of bar.parts[index]){
          for(const id of n.slurEnds)arcs.delete(id)
          for(const id of n.slurStarts)arcs.set(id,{side:n.up?1:-1,level:arcs.size})
          if(n.glissEnd)slides.delete(n.glissEnd)
          if(n.glissStart)slides.set(n.glissStart,{y:n.high})
        }
        bar.phrases.push({incoming,gliss})
      }
    })
    if((arrangement.source||arrangement.keepLower) && tracks.length>1)for(const bar of bars)alignHands(bar)
    return bars
  }
  // A has one or two source staves. B has melody, voicings and bass.
  const space=9.5,top=[53,156,259,362],ink='#dfd7df'
  const staffHeight=register=>(register.at(-1).y??top[register.length-1])+85+(register.at(-1).below||0)
  const height=top[2]+85
  const round=x=>Math.round(x*100)/100
  const line=(x,y,u,v,color,weight=1)=>'<path d="M'+round(x)+' '+round(y)+'L'+round(u)+' '+round(v)+'" stroke="'+color+'" stroke-width="'+weight+'"/>'
  const svg=(width,body,height)=>'<svg aria-hidden="true" viewBox="0 0 '+width+' '+height+'" style="width:'+width+'px;height:'+height+'px;flex:none">'+body+'</svg>'
  const glyph=(id,x,y,color,size=space*4,anchor='start')=>'<text class="h-glyph" style="font-size:'+size+'px" text-anchor="'+anchor+'" x="'+round(x)+'" y="'+round(y)+'" fill="'+color+'">&#'+id+';</text>'

  function staffs(width,positions) {
    let body=''
    for(const y of positions)for(let i=0;i<5;i++)
      body+=line(0,y+i*space,width,y+i*space,i===2?'#716975':'#675f69',.92)
    return body
  }
  function clefs(meter,register) {
    const [upper,lower]=meter.split('/')
    const count=Math.abs(register[0].fifths||0)
    const extra=count ? count*10+4 : 0
    const multi=upper.length>1 || lower.length>1
    const brace=(register[0].paired??register.length===2)?10:0
    const width=62+extra+(multi?6:0)+brace
    const positions=register.map((r,i)=>r.y??top[i])
    let s=staffs(width-brace,positions)
    if(brace){
      const a=positions[0],b=positions[1]+4*space,mid=(a+b)/2
      const half=(y,d)=>'M7 '+y+'C -3 '+(y+d*18)+' 17 '+(mid-d*17)+' 1 '+mid+
        'C 24 '+(mid-d*15)+' -1 '+(y+d*20)+' 7 '+y+'Z'
      s='<path d="'+half(a,1)+half(b,-1)+'" fill="'+ink+'"/><g transform="translate('+brace+' 0)">'+
        s+line(0,a,0,b,ink,1.2)
    }
    for(const [i,y] of positions.entries()) {
      const {bass,shift}=register[i]
      // Bravura's one-octave-down and two-octaves-down signs are E052
      // and E051 for G clef (E064 and E063 for F clef).
      const octave=shift===-1?2:shift===-2?1:shift===1?3:shift===2?4:0
      s+=glyph((bass?0xe062:0xe050)+octave,4,y+(bass?1:3)*space,ink)
      if(Math.abs(shift)>2)s+='<text x="16" y="'+(y+(shift>0?-21:64))+'" fill="'+ink+'" text-anchor="middle" font-size="11">22</text>'
      const flat=register[i].fifths<0
      const steps=flat?[4,1,5,2,6,3,7]:[0,3,-1,2,5,1,4]
      for(let k=0;k<count;k++)
        s+=glyph(flat?0xe260:0xe262,34+k*10,y+space*(steps[k]/2+(bass?1:0)),ink,34)
      for(const [row,num] of [upper,lower].entries()) {
        const baseline=y+space*(1+row*2)
        for(const [k,digit] of [...num].entries())
          s+=glyph(0xe080+(+digit),47+extra+(multi?3:0)+(k-(num.length-1)/2)*12,baseline,ink,num.length>1?29:36,'middle')
      }
    }
    return svg(width,s+(brace?'</g>':''),staffHeight(register))
  }

  function prepare(bar,i,key) {
    const track=bar.parts[i],register=bar.register[i],memory=new Map()
    const center=register.y+space*2
    for(const n of track) {
      n.pitches=n.keys.map(m=>chordPitch(m,key,n.name,register.role===2))
      n.ys=n.pitches.map(p=>register.y+(register.top-p.y)*space/2)
      n.low=n.keys.length?Math.max(...n.ys):center
      n.high=n.keys.length?Math.min(...n.ys):center
    }
    for(let j=0;j<track.length;) {
      let k=j+1,hi=track[j].high,lo=track[j].low
      while(k<track.length && ['begin','continue'].includes(track[k-1].beams?.[0])) {
        hi=Math.min(hi,track[k].high);lo=Math.max(lo,track[k].low);k++
      }
      const up=(hi+lo)/2>center
      for(;j<k;j++)track[j].up=up
    }
    let need=10,previous
    for(const n of track) {
      // Seconds straddle a common stem. Place accidentals in the nearest
      // column with enough vertical room, to the left of all displaced heads.
      n.graces=n.grace.map(m=>{
        const p=pitch(m,key),y=register.y+(register.top-p.y)*space/2
        const print=(memory.get(p.y)??alteration(p.step,register.fifths))!==p.alter
        memory.set(p.y,p.alter)
        return {p,y,print}
      })
      const lanes=[]
      n.dx=n.ys.map(()=>0)
      const step=n.up?1:-1
      for(let k=n.up?0:n.ys.length-1;k>=0 && k<n.ys.length;k+=step)
        if(Math.abs(n.ys[k]-n.ys[k-step])<=space/2 && !n.dx[k-step])n.dx[k]=step*10.4
      n.acc=[]
      const leftHead=Math.min(0,...n.dx),rightHead=Math.max(0,...n.dx)
      for(let k=n.pitches.length-1;k>=0;k--) {
        const p=n.pitches[k],y=n.ys[k]
        const held=n.inKeys.includes(n.keys[k])
        const print=!held && (memory.get(p.y)??alteration(p.step,register.fifths))!==p.alter
        // A tie across a barline does not alter later rearticulations.
        if(!held)memory.set(p.y,p.alter)
        if(!print)continue
        let lane=lanes.findIndex(last=>y-last>=space*3)
        if(lane<0)lane=lanes.length
        lanes[lane]=y
        n.acc.push({dx:leftHead-18-lane*10.5,y,alter:p.alter})
      }
      n.pre=(n.long?14:8)-leftHead+lanes.length*10.5
      if(n.marks.some(m=>['arpeggiate','non-arpeggiate','scoop','plop'].includes(m)))n.pre+=12
      const wide=Math.max(n.dynamic.length*5+2,n.marks.includes('pizzicato')?12:0,
        n.marks.some(m=>allowed(ornaments,m))?13:0)
      n.left=Math.max(wide,n.pre+n.graces.length*19)
      const flag=n.keys.length && n.index>2 && !n.beams && n.up
      n.right=Math.max(wide,(n.long?14:8)+rightHead+(n.dots||0)*5.5,flag?18:0)
      if(n.glissStart || n.marks.some(m=>allowed(pauses,m)||m==='doit'||m==='falloff'))n.right+=17
      need+=n.left+n.right+(previous?.to?10:3)
      previous=n
    }
    bar.minScale=Math.max(bar.minScale,Math.min(960,Math.ceil(need*ticks/(bar.end-bar.start))))
  }

  function alignHands(bar){
    // Reserve one column per attack. A displaced second or accidental in
    // either hand must move the other hand's simultaneous onset with it.
    const columns=new Map()
    for(const staff of bar.parts)for(const n of staff){
      if(n.fullRest)continue
      const col=columns.get(n.at)||{at:n.at,left:0,right:0,to:false}
      col.left=Math.max(col.left,n.left)
      col.right=Math.max(col.right,n.right)
      col.to=col.to||n.to
      columns.set(n.at,col)
    }
    bar.columns=[...columns.values()].sort((a,b)=>a.at-b.at)
    const width=bar.columns.reduce((w,c)=>w+c.left+c.right+(c.to?10:3),14)
    bar.minScale=Math.max(bar.minScale,Math.min(960,Math.ceil(width*ticks/(bar.end-bar.start))))
  }
  function place(track,bar,width,scale) {
    // Keep the time grid wherever possible. Reserve headroom before a dense
    // chord at the left edge and resolve local collisions in two sweeps.
    let edge=4
    const list=track.map(source=>{
      const ideal=source.fullRest?width/2:(source.at-bar.start)*scale/ticks+19
      const x=Math.max(edge+source.left,ideal)
      edge=x+source.right+(source.to?10:3)
      return {...source,x}
    })
    edge=width-(bar.last?9:4)
    for(let i=list.length-1;i>=0;i--) {
      const n=list[i]
      n.x=Math.max(n.left+2,Math.min(n.x,edge-n.right))
      edge=n.x-n.left-(list[i-1]?.to?10:3)
    }
    return list
  }
  function layout(track,bar,width,scale,columns) {
    const list=columns?track.map(n=>({...n,x:n.fullRest?width/2:columns.get(n.at)})):place(track,bar,width,scale)
    for(const n of list) {
      const direction=n.up?-1:1
      n.stemX=n.x-direction*5.06
      const extra=Math.max(0,n.index-4)*5.5+Math.max(0,n.tremolo-2)*5
      n.tip=(n.up?n.high:n.low)+direction*((n.beams?29:n.index>=3?34:32)+extra)
    }
    return list
  }

  function beams(list,col) {
    let s=''
    for(let j=0;j<list.length;j++) {
      const first=list[j]
      if(first.beams?.[0]!=='begin')continue
      let end=j+1
      while(list[end].beams[0]==='continue')end++
      const last=list[end],dir=first.up?1:-1
      const span=last.stemX-first.stemX
      const slope=clamp((last.tip-first.tip)*.24,-7,7)/Math.max(span,1)
      let start=first.tip
      for(let k=j+1;k<=end;k++) {
        const required=list[k].tip-slope*(list[k].stemX-first.stemX)
        start=first.up?Math.min(start,required):Math.max(start,required)
      }
      const y=x=>start+slope*(x-first.stemX)
      for(let k=j;k<=end;k++) {
        const n=list[k]
        n.tip=y(n.stemX)
        n.beams.forEach((value,level)=>{
          if(value==='end')return
          const a=n.stemX,b=value==='forward hook'?a+8:value==='backward hook'?a-8:list[k+1].stemX
          s+=line(a,y(a)+level*dir*6.9,b,y(b)+level*dir*6.9,col,4.1)
        })
      }
      j=end
    }
    return s
  }
  const dot=(x,y,col)=>'<circle cx="'+round(x)+'" cy="'+round(y)+'" r="1.85" fill="'+col+'"/>'
  const tie=(x1,x2,y,dir,col)=>{
    const bend=dir*clamp((x2-x1)*.19,2,6)
    return x2-x1<2?'':'<path d="M'+round(x1)+' '+round(y)+'q'+round((x2-x1)/2)+' '+round(bend)+' '+round(x2-x1)+' 0" fill="none" stroke="'+col+'" stroke-width="1.55" stroke-linecap="round"/>'
  }
  const dots=(n,x,y,col)=>Array.from({length:n.dots||0},(_,j)=>dot(x+j*5.5,y,col)).join('')
  function notes(n,next,t,width,col) {
    const x=n.x
    const mid=t+2*space
    if(!n.keys.length) {
      const center=n.index||n.long?mid:t+space
      return glyph(0xe4e3+n.index-(n.long||0),x,center,'#bcb4c3',38,'middle')+dots(n,x+10,mid-space/2,ink)
    }
    let s=''
    const min=Math.min(0,...n.dx),max=Math.max(0,...n.dx)
    for(let y=t-space;y>=n.high;y-=space)s+=line(x-9+min,y,x+9+max,y,col,1.35)
    for(let y=t+5*space;y<=n.low;y+=space)s+=line(x-9+min,y,x+9+max,y,col,1.35)
    for(const a of n.acc)s+=glyph(0xe261+a.alter,x+a.dx,a.y,col,34)
    const used=new Set()
    n.ys.forEach((y,k)=>{
      const head=x+n.dx[k]
      const shape=n.long?[0,0xe0a0,0xe937,0xe933][n.long]:0xe0a2+Math.min(2,n.index)
      s+=glyph(shape,head,y,col,38,'middle')
      if(n.dot) {
        let yDot=(y-t)%space?y:y-space/2
        while(used.has(yDot))yDot+=space
        used.add(yDot)
        s+=dots(n,x+max+(n.long?16:10),yDot,col)
      }
      const side=n.ys.length===1?(n.up?1:-1):k<n.ys.length/2?1:-1
      const curveY=y+side*4.6
      if(n.outKeys.includes(n.keys[k])){
        const target=next?.keys.indexOf(n.keys[k])
        if(!next || target>=0)s+=tie(head+6,next?next.x+next.dx[target]-6:width-1,curveY,side,col)
      }
      if(n.incoming && n.inKeys.includes(n.keys[k]))s+=tie(1,head-6,curveY,side,col)
    })
    if(n.index) {
      const sx=n.stemX
      s+=line(sx,n.up?n.low:n.high,sx,n.tip,col,1.3)
      if(n.index>2 && !n.beams)s+=glyph(0xe240+(n.index-3)*2+(n.up?0:1),sx-.62,n.tip,col)
    }
    if(n.tremolo){
      const y=n.index?(n.tip+(n.up?n.high:n.low))/2:n.high-17
      s+=glyph(0xe21f+n.tremolo,n.index?n.stemX:x,y,col,27)
    }
    return s
  }
  function embellishments(n,next,t,col){
    let s=''
    const x=n.x
    for(const [i,g] of n.graces.entries()){
      const a=x-n.pre-(n.graces.length-i-1)*19-8
      for(let y=t-space;y>=g.y;y-=space)s+=line(a-6,y,a+6,y,col)
      for(let y=t+5*space;y<=g.y;y+=space)s+=line(a-6,y,a+6,y,col)
      if(g.print)s+=glyph(0xe261+g.p.alter,a-10,g.y,col,22)
      s+=glyph(0xe0a4,a,g.y,col,23,'middle')+line(a+3,g.y,a+3,g.y-21,col)
      s+=glyph(0xe240,a+2.6,g.y-21,col,23)
    }
    const left=x-n.pre+5
    const right=x+8+Math.max(0,...n.dx)+(n.dots||0)*5.5
    let above=Math.min(t-6,n.high-7,n.keys.length&&n.up&&n.index?n.tip-5:Infinity)
    let below=Math.max(t+4*space+6,n.low+7,n.keys.length&&!n.up&&n.index?n.tip+5:-Infinity)
    for(const m of n.marks){
      if(allowed(strokes,m)){
        const y=n.up?below:above
        s+=glyph(strokes[m]+(n.up?1:0),x,y,col,32,'middle')
        const padding=m==='staccato'||m==='tenuto'?6:12
        if(n.up)below+=padding
        else above-=padding
      }else if(allowed(pauses,m))s+=glyph(pauses[m],right+7,t+3,col,28,'middle')
      else if(allowed(inflections,m)){
        const before=m==='scoop'||m==='plop'
        s+=glyph(inflections[m],before?left:right,n.high,col,28)
      }else if(m==='arpeggiate'||m==='non-arpeggiate'){
        const a=n.high-5,b=n.low+5
        if(m==='non-arpeggiate')s+=line(left,a,left,b,col,1.4)+line(left,a,left+5,a,col)+line(left,b,left+5,b,col)
        else{
          const count=Math.max(1,Math.round((b-a)/8))
          s+='<g transform="translate('+round(left)+' '+round(b)+') rotate(-90)">'
          for(let i=0;i<count;i++)s+=glyph(0xeaa9,i*8,0,col,32)
          s+='</g>'
        }
      }else{
        const a=m.startsWith('delayed-')?(x+(next?.x??x+18))/2:x
        if(m==='pizzicato')s+='<text x="'+round(a)+'" y="'+round(above)+'" fill="'+col+'" font-size="11" font-style="italic" text-anchor="middle">pizz.</text>'
        else s+=glyph(signs[m],a,above,col,m==='schleifer'?22:30,'middle')
        above-=['up-bow','vertical-turn','inverted-vertical-turn','schleifer'].includes(m)?18:14
      }
    }
    if(n.dynamic){
      s+=glyph(dynamics[n.dynamic],x,below+11,col,26,'middle')
      below+=17
    }
    n.above=above
    n.below=below
    return s
  }
  function groupNumbers(list,col){
    let s='',start=0
    for(const [i,n] of list.entries()){
      if(n.tupletStart)start=i
      if(!n.tupletEnd)continue
      const run=list.slice(start,i+1),first=run[0]
      const beamed=first.beams?.[0]==='begin' && n.beams?.[0]==='end' &&
        run.slice(1,-1).every(note=>note.beams?.[0]==='continue')
      const dir=beamed&&!first.up?1:-1
      const a=first.x-5,b=n.x+5,mid=(a+b)/2
      const y=dir===1?Math.max(...run.map(note=>note.below))+7:Math.min(...run.map(note=>note.above))-7
      const digits=String(n.tupletRatio[0]),gap=digits.length*4+3
      if(!beamed && mid-a>gap+2){
        s+=line(a,y,a,y-dir*5,col)+line(a,y,mid-gap,y,col)
        s+=line(b,y,b,y-dir*5,col)+line(b,y,mid+gap,y,col)
      }
      for(const [j,digit] of [...digits].entries())
        s+=glyph(0xe880+Number(digit),mid+8*(j-(digits.length-1)/2),y+5,col,27,'middle')
    }
    return s
  }
  function connections(list,phrase,width,col){
    let path=''
    const arcs=new Map(phrase.incoming),slides=new Map(phrase.gliss)
    function segment({start,side,level},last){
      const run=list.slice(start??0,last==null?list.length:last+1)
      const a=start==null?0:run[0].x,b=last==null?width:run.at(-1).x
      if(b-a<3)return
      const avoid=run.map(n=>{
        const head=side>0?n.low:n.high
        const extent=n.keys.length && n.index && n.up===(side<0)?n.tip:head
        const offset=extent+side*(!n.keys.length?16:(n.to||n.from)?12:8)
        const y=n.marks.length||n.dynamic?(side>0?Math.max(n.below,offset):Math.min(n.above,offset)):offset
        return y+side*level*5
      })
      const cap=(side>0?Math.max(...avoid):Math.min(...avoid))+side*clamp((b-a)/12,5,15)
      const mid=(a+b)/2
      const y1=start==null?cap:avoid[0], y2=last==null?cap:avoid.at(-1)
      path+='<path class="h-slur" d="M'+round(a)+' '+round(y1)+' C'+round((mid+a)/2)+' '+round(cap)+
        ' '+round((mid+b)/2)+' '+round(cap)+' '+round(b)+' '+round(y2)+
        '" fill="none" stroke="'+col+'" stroke-width="1.6" stroke-linecap="round"/>'
    }
    function slide(kind,start,end){
      const a=start.x??0,b=end?end.x-8:width,y=start.y,v=end?.high??y
      if(b-a<2)return
      if(kind==='slide'){path+=line(a,y,b,v,col,1.35);return}
      const count=Math.max(2,Math.round((b-a)/3))
      path+='<path class="h-gliss" fill="none" stroke="'+col+'" stroke-width="1.3" d="M'+round(a)+' '+round(y)
      for(let j=1;j<=count;j++)path+='L'+round(a+(b-a)*j/count)+' '+round(y+(v-y)*j/count+(j%2?1.7:-1.7))
      path+='"/>'
    }
    for(const [i,n] of list.entries()){
      for(const id of n.slurEnds){
        if(arcs.has(id))segment(arcs.get(id),i)
        arcs.delete(id)
      }
      for(const id of n.slurStarts)arcs.set(id,{start:i,side:n.up?1:-1,level:arcs.size})
      if(slides.has(n.glissEnd)){
        slide(n.glissEnd,slides.get(n.glissEnd),n)
        slides.delete(n.glissEnd)
      }
      if(n.glissStart)slides.set(n.glissStart,{x:n.x+8,y:n.high})
    }
    for(const arc of arcs.values())segment(arc)
    for(const [kind,start] of slides)slide(kind,start)
    return path
  }
  function barSvg(bar,number,key,scale) {
    const width=(bar.end-bar.start)*scale/ticks
    const positions=bar.register.map(r=>r.y)
    let s=staffs(width,positions)+'<text fill="#b7adb9" x="8" y="17" font-size="11" font-weight="600">'+Number(number)+'</text>'
    for(let x=scale;x<width-1;x+=scale) s+=line(x,29,x,bar.height-11,'#ffffff0c')
    const paired=bar.register[0].paired
    for(const [i,y] of positions.entries()) {
      if(paired&&i===1)continue
      const bottom=(paired&&i===0?positions[1]:y)+4*space
      s+=line(.6,y,.6,bottom,'#aa9cae',1.25)
      if(bar.last) {
        s+=line(width-7,y,width-7,bottom,'#aa9cae',1.15)
        s+=line(width-2,y,width-2,bottom,'#aa9cae',3.55)
      }
    }
    const columns=bar.columns && new Map(place(bar.columns,bar,width,scale).map(n=>[n.at,n.x]))
    bar.parts.forEach((track,i)=>{
      const list=layout(track,bar,width,scale,columns)
      const color=colors[bar.register[i].role]
      const strokes=beams(list,color)
      for(let j=0;j<list.length;j++) {
        list[j].incoming=j===0
        s+=notes(list[j],list[j+1],positions[i],width,color)
        s+=embellishments(list[j],list[j+1],positions[i],color)
      }
      s+=strokes
      s+=groupNumbers(list,color)+connections(list,bar.phrases[i],width,color)
    })
    return svg(width,s,bar.height)
  }

  function keyboard(keys, key, originalLeft, bassCount=1) {
    const center = keys.length ? (Math.max(...keys)+Math.min(...keys))/2 : 60
    let start = Math.max(0,Math.floor((center-18)/12)*12)
    if(keys.length && Math.min(...keys)<start) start=Math.floor(Math.min(...keys)/12)*12
    let white = '', black = '', x = 0
    const span=keys.length?Math.max(48,12*Math.ceil((Math.max(...keys)+1-start)/12)):48
    for (let i=start; i<start+span; i++) {
      const active = keys.indexOf(i)
      const on = active >= 0
      const dark = [1,3,6,8,10].includes(i%12)
      const col = on ? colors[originalLeft==null?(active<bassCount?2:1):(active<originalLeft?1:0)] : dark?'#191920':'#cecdd6'
      const rect = '<rect x="'+(dark?x-3:x)+'" width="'+(dark?6:9)+'" height="'+(dark?31:51)+'" rx="1.6" fill="'+col+'"><title>'+pitch(i,key).label+'</title></rect>'
      if (dark) black += rect
      else { white += rect; x+=10 }
    }
    return '<svg viewBox="0 0 '+(x-1)+' 51">'+white+black+'</svg>'
  }
  function swing(value) {
    const first=Math.min(99,Math.round(Number(value)))
    if(!(first>50))return ''
    let divisor=100, remainder=first
    while(remainder)[divisor,remainder]=[remainder,divisor%remainder]
    return '<swing><first>'+first/divisor+'</first><second>'+(100-first)/divisor+'</second><swing-type>eighth</swing-type></swing>'
  }

  const xmlPitch=p=>'<pitch><step>'+p.step+'</step><alter>'+p.alter+'</alter><octave>'+p.octave+'</octave></pitch>'
  function xmlSigns(n,k,ties){
    const entries=ties.map(t=>'<tied type="'+t+'"/>')
    // Rolled chords mark each pitch. A non-arpeggiation bracket only has
    // endpoints. All other shared marks belong once on the first notehead.
    if(n.marks.includes('arpeggiate'))entries.push('<arpeggiate/>')
    if(n.marks.includes('non-arpeggiate')){
      if(!k)entries.push('<non-arpeggiate type="bottom"/>')
      if(k===n.pitches.length-1)entries.push('<non-arpeggiate type="top"/>')
    }
    if(!k){
      for(const id of n.slurEnds)entries.push('<slur type="stop" number="'+id+'"/>')
      for(const id of n.slurStarts)entries.push('<slur type="start" number="'+id+'"/>')
      if(n.glissEnd)entries.push('<'+n.glissEnd+' type="stop" number="1"/>')
      if(n.glissStart)entries.push('<'+n.glissStart+' type="start" number="1"/>')
      if(n.tupletStart)entries.push('<tuplet type="start"/>')
      if(n.tupletEnd)entries.push('<tuplet type="stop"/>')
      if(n.marks.includes('fermata'))entries.push('<fermata/>')
      for(const [name,table] of [['articulations',articulations],['ornaments',ornaments],['technical',technical]]){
        const items=n.marks.filter(m=>allowed(table,m)).map(m=>m==='bend'?
          n.bendAlter==null?'<other-technical>bend</other-technical>':'<bend><bend-alter>'+n.bendAlter+'</bend-alter></bend>':
          '<'+m+'/>')
        if(name==='ornaments' && n.tremolo)items.push('<tremolo type="single">'+n.tremolo+'</tremolo>')
        if(items.length)entries.push('<'+name+'>'+items.join('')+'</'+name+'>')
      }
    }
    return entries.length?'<notations>'+entries.join('')+'</notations>':''
  }

  function xml(score,arrangement,options={}) {
    const bars=measures(score,arrangement,(options.octave||0)*12)
    const [upper,lower]=score.meter.split('/').map(Number)
    const twoHands=arrangement.source && !!score.lower?.length
    const lowerIndex=twoHands?1:!arrangement.source && arrangement.keepLower && score.lower?.length?2:-1
    const names=arrangement.source?(twoHands?['Mano derecha','Mano izquierda']:['Melodía']):
      ['Melodía','Piano · Voicings',lowerIndex===2?'Mano izquierda':'Bajo']
    if(arrangement.addPiano)names.push('Piano · Voicings')
    if(arrangement.addBass)names.push('Bajo')
    // MusicXML program numbers are one-based. All pitches are already in
    // concert pitch, so no additional transposition is declared.
    const timbre=choice=>choice==='sax'?['Saxo alto',66]:choice==='bass'?['Contrabajo',33]:['Piano',1]
    const parts=names.map((name,i)=>{
      const [instrument,program]=timbre(!i?options.instrument:i===lowerIndex?options.lowerInstrument:name==='Bajo'?'bass':'piano')
      const part='P'+(i+1),id=part+'-I1'
      return '<score-part id="'+part+'"><part-name>'+name+'</part-name>'+
        '<score-instrument id="'+id+'"><instrument-name>'+instrument+'</instrument-name></score-instrument>'+
        '<midi-instrument id="'+id+'"><midi-channel>'+(i+1)+'</midi-channel><midi-program>'+program+
        '</midi-program></midi-instrument></score-part>'
    })
    if(twoHands){
      parts.unshift('<part-group number="1" type="start"><group-symbol>brace</group-symbol><group-barline>yes</group-barline></part-group>')
      parts.splice(3,0,'<part-group number="1" type="stop"/>')
    }
    const out=['<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-title>',
      escape(score.title),'</work-title></work><part-list>',...parts,'</part-list>']
    const minor=score.key.endsWith('m')
    const fifths=fifthsOf(score.key)
    const bpm=Number(options.bpm||score.bpm)||100
    for(let i=0;i<names.length;i++) {
      out.push('<part id="P'+(i+1)+'">')
      bars.forEach((bar,j)=>{
        const pickup=!j && score.pickup
        out.push('<measure number="'+(j+(score.pickup?0:1))+'"'+(pickup?' implicit="yes"':'')+'>')
        if(!j) {
          const {bass,shift}=bar.register[i]
          out.push('<attributes><divisions>480</divisions><key><fifths>'+Math.max(-7,fifths)+'</fifths><mode>'+
            (minor?'minor':'major')+'</mode></key><time><beats>'+upper+'</beats><beat-type>'+lower+'</beat-type></time><clef>',
            bass?'<sign>F</sign><line>4</line>':'<sign>G</sign><line>2</line>',
            shift?'<clef-octave-change>'+shift+'</clef-octave-change>':'','</clef></attributes>')
          if(!i)out.push('<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>'+
            bpm+'</per-minute></metronome></direction-type><sound tempo="'+bpm+'"/></direction>')
          const feeling=swing(i && i!==lowerIndex?arrangement.swing:options.swing)
          if(feeling)out.push('<direction placement="above"><direction-type><words>Swing</words></direction-type><sound>'+feeling+'</sound></direction>')
        }
        if(j&&bar.key!==bars[j-1].key)out.push('<attributes><key><fifths>'+fifthsOf(bar.key)+'</fifths><mode>'+
          (bar.key.endsWith('m')?'minor':'major')+'</mode></key></attributes>')
        if(!i)for(const c of bar.chords) {
          const offset=tick(c.at)-bar.start
          out.push(root.EizyHarmonyEngine.xmlChord(c.name).replace('</harmony>','<offset>'+offset+'</offset></harmony>'))
        }
        for(const n of bar.parts[i]) {
          if(n.dynamic)out.push('<direction placement="below"><direction-type><dynamics><'+n.dynamic+'/></dynamics></direction-type></direction>')
          for(const g of n.graces)out.push('<note><grace/>',xmlPitch(g.p),'<type>eighth</type></note>')
          const chord=n.pitches.length?n.pitches:[null]
          chord.forEach((p,k)=>{
            const ties=p?[n.inKeys.includes(n.keys[k])?'stop':'',n.outKeys.includes(n.keys[k])?'start':''].filter(Boolean):[]
            out.push(n.marks.includes('pizzicato')?'<note pizzicato="yes">':'<note>',k?'<chord/>':'')
            if(!p)out.push(n.fullRest?'<rest measure="yes"/>':'<rest/>')
            else out.push(xmlPitch(p))
            out.push('<duration>'+n.d+'</duration>')
            for(const type of ties)out.push('<tie type="'+type+'"/>')
            if(!n.odd && !n.fullRest)out.push('<type>'+(n.long?longShapes[n.long-1]:shapes[n.index])+'</type>')
            if(n.dots)out.push('<dot/>'.repeat(n.dots))
            if(n.tupletRatio)out.push('<time-modification><actual-notes>'+n.tupletRatio[0]+
              '</actual-notes><normal-notes>'+n.tupletRatio[1]+'</normal-notes></time-modification>')
            if(n.beams && !k)n.beams.forEach((b,level)=>out.push('<beam number="'+(level+1)+'">'+b+'</beam>'))
            out.push(xmlSigns(n,k,ties))
            out.push('</note>')
          })
        }
        if(bar.last)out.push('<barline location="right"><bar-style>light-heavy</bar-style></barline>')
        out.push('</measure>')
      })
      out.push('</part>')
    }
    return out.join('')+'</score-partwise>'
  }
  root.EizyHarmonyScore = Object.freeze({ measures, barSvg, clefs, keyboard, pitch, chordPitch, xml, ticks, height })
})(globalThis)
