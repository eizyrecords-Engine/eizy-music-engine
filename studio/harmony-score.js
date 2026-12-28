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
  const shapes = ['whole','half','quarter','eighth','16th','32nd','64th']
  const figures = shapes.flatMap((_,index) => {
    const base=ticks*4/2**index
    return [{index,d:base*1.5,dot:true},{index,d:base,dot:false}]
  })
  const articulations = ['accent','staccato','tenuto']
  const clamp = (x,a,b) => Math.min(b,Math.max(x,a))

  // Chord changes, piano attacks and bass steps are independent timelines.
  // Project the played events onto the same grid used for MusicXML.
  function lines(score,arrangement,shift) {
    const transpose = m => clamp(m+shift,0,127)
    const written=Array.isArray(score.written) && score.written.length>0
    const melody=(written?score.written:score.notes).map(n=>({
      at:n.at,dur:n.dur,written,keys:n.midi==null?[]:[transpose(n.midi)]
    }))
    if(written){
      let start
      for(const [i,n] of melody.entries()){
        if(!n.keys.length)continue
        const source=score.written[i],next=melody[i+1]
        if(source.tie && next?.keys[0]===n.keys[0] && tick(n.at+n.dur)===tick(next.at)){
          n.tieOut=true
          next.tieIn=true
        }
        if(source.slurEnd && start){
          start.slurStart=true
          n.slurEnd=true
          start=null
        }
        if(source.slurStart)start=n
      }
    }
    return [
      melody,
      (arrangement.piano||arrangement.chords).map(c=>({...c,
        name:c.name||arrangement.chords[c.chordIndex]?.name,
        keys:c.voicing.map(transpose)})),
      (arrangement.bassLine||arrangement.chords).map(c=>({...c,
        keys:c.bass==null?[]:[transpose(c.bass)]}))
    ]
  }

  function figure(bar,at,left,rest) {
    const pos=(at-bar.origin)%bar.group
    const triplet=[640,320,160,80,40,20].indexOf(left)
    if(triplet>=0)return {index:triplet+1,triplet:true,d:left}
    // A recorded MIDI performance can have offsets outside the written grid.
    // Keep its exact duration in XML, avoiding dozens of microscopic ties.
    if(left%30 && !figures.some(f=>f.d===left)) {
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
    const exact=figures.find(f=>f.d<=max && (!f.dot || !rest || bar.compound))
    return exact || {d:max,index:6,odd:true}
  }

  function writtenFigure(d) {
    // Do not rewrite syncopations, dotted rests or separate tied attacks.
    // For nonstandard divisions preserve the XML ticks without a false type.
    const exact=figures.find(f=>f.d===d)
    if(exact)return exact
    const triplet=[640,320,160,80,40,20].indexOf(d)
    if(triplet>=0)return {index:triplet+1,triplet:true,d}
    return {d,index:figures.find(f=>f.d<=d)?.index??6,odd:true}
  }
  function split(bar,track,start,end,source) {
    const keys=source?.keys||[], rest=!keys.length
    let at=Math.max(start,bar.start)
    const stop=Math.min(end,bar.end)
    if(rest && at===bar.start && stop===bar.end && bar.full && (!source?.written || stop-at===4*ticks)) {
      bar.parts[track].push({at,d:stop-at,keys,index:0,fullRest:true})
      return
    }
    while(at<stop) {
      const fig=source?.written?writtenFigure(stop-at):figure(bar,at,stop-at,rest)
      const articulation=at===start && !rest && articulations.includes(source.articulation) ? source.articulation : ''
      bar.parts[track].push({...fig,at,keys,name:source?.name,articulation,
        from:!rest && (at>start || !!source.tieIn),
        to:!rest && (at+fig.d<end || !!source.tieOut),
        slurStart:at===start && !!source?.slurStart,
        slurEnd:at+fig.d===end && !!source?.slurEnd})
      at+=fig.d
    }
  }

  function beamGroups(track,bar) {
    // Group by the written beat (the dotted quarter in 6/8). Rests never
    // acquire stems. Secondary beams start or finish with short hooks.
    for(let a=0;a<track.length;) {
      const group=Math.floor((track[a].at-bar.origin)/bar.group)
      let b=a
      while(b<track.length && track[b].keys.length && track[b].index>=3 &&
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
    const register=tracks.map((track,i)=>({...registerFor(track,i),fifths:fifthsOf(score.key)}))
    const [num,den]=(score.meter||'4/4').split('/').map(Number)
    const normal=tick(score.barBeats||4*num/den),last=tick(score.beats)
    const compound=den>=8 && num>=6 && num%3===0
    const group=compound?5760/den:Math.min(480,1920/den)
    let chord=0
    for(let start=0;start<last;) {
      const pickup=!start && tick(score.pickup||0)
      const end=Math.min(last,start+(pickup||normal))
      if(end<=start || bars.length>=8192)throw Error('Reduce el número de compases.')
      const bar={start,end,parts:[[],[],[]],chords:[],register,group,compound,common:num===4 && den===4,
        origin:pickup?end-normal:start,full:end-start===normal,last:end===last,minScale:46}
      while(chord<arrangement.chords.length && tick(arrangement.chords[chord].at)<end)
        bar.chords.push(arrangement.chords[chord++])
      bars.push(bar)
      start=end
    }
    tracks.forEach((track,index)=>{
      let j=0,arc=false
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
        beamGroups(bar.parts[index],bar)
        prepare(bar,index,score.key)
        if(index===0){
          // Each measure has its own SVG. Carry the phrase through every
          // bar in order to draw it even when adjacent SVGs are off screen.
          bar.inSlur=arc
          for(const n of bar.parts[0]){
            if(n.slurEnd)arc=false
            if(n.slurStart)arc=n.up?1:-1
          }
          bar.outSlur=arc
        }
      }
    })
    return bars
  }
  // All three staves use the same Bravura spacing (four spaces per em).
  const height=344,space=9.5,top=[53,156,259],ink='#dfd7df'
  const round=x=>Math.round(x*100)/100
  const line=(x,y,u,v,color,weight=1)=>'<path d="M'+round(x)+' '+round(y)+'L'+round(u)+' '+round(v)+'" stroke="'+color+'" stroke-width="'+weight+'"/>'
  const svg=(width,body)=>'<svg aria-hidden="true" viewBox="0 0 '+width+' '+height+'" style="width:'+width+'px;height:'+height+'px;flex:none">'+body+'</svg>'
  const glyph=(id,x,y,color,size=space*4,anchor='start')=>'<text class="h-glyph" style="font-size:'+size+'px" text-anchor="'+anchor+'" x="'+round(x)+'" y="'+round(y)+'" fill="'+color+'">&#'+id+';</text>'

  function staffs(width) {
    let body=''
    for(const y of top)for(let i=0;i<5;i++)
      body+=line(0,y+i*space,width,y+i*space,i===2?'#716975':'#675f69',.92)
    return body
  }
  function clefs(meter,register) {
    const [upper,lower]=meter.split('/')
    const count=Math.abs(register[0].fifths||0)
    const extra=count ? count*10+4 : 0
    const multi=upper.length>1 || lower.length>1
    const width=62+extra+(multi?6:0)
    let s=staffs(width)
    for(const [i,y] of top.entries()) {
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
    return svg(width,s)
  }

  function prepare(bar,i,key) {
    const track=bar.parts[i],register=bar.register[i],memory=new Map()
    const center=top[i]+space*2
    for(const n of track) {
      n.pitches=n.keys.map(m=>chordPitch(m,key,n.name,i===2))
      n.ys=n.pitches.map(p=>top[i]+(register.top-p.y)*space/2)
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
      const lanes=[]
      n.dx=n.ys.map(()=>0)
      const step=n.up?1:-1
      for(let k=n.up?0:n.ys.length-1;k>=0 && k<n.ys.length;k+=step)
        if(Math.abs(n.ys[k]-n.ys[k-step])<=space/2 && !n.dx[k-step])n.dx[k]=step*10.4
      n.acc=[]
      const leftHead=Math.min(0,...n.dx),rightHead=Math.max(0,...n.dx)
      for(let k=n.pitches.length-1;k>=0;k--) {
        const p=n.pitches[k],y=n.ys[k]
        const print=!n.from && (memory.get(p.y)??alteration(p.step,register.fifths))!==p.alter
        // A tie across a barline does not alter later rearticulations.
        if(!n.from)memory.set(p.y,p.alter)
        if(!print)continue
        let lane=lanes.findIndex(last=>y-last>=space*3)
        if(lane<0)lane=lanes.length
        lanes[lane]=y
        n.acc.push({dx:leftHead-18-lane*10.5,y,alter:p.alter})
      }
      n.left=8-leftHead+lanes.length*10.5
      const flag=n.keys.length && n.index>2 && !n.beams && n.up
      n.right=Math.max(8+rightHead+(n.dot?7:0),flag?18:0)
      need+=n.left+n.right+(previous?.to?10:3)
      previous=n
    }
    bar.minScale=Math.max(bar.minScale,Math.min(200,Math.ceil(need*ticks/(bar.end-bar.start))))
  }

  function layout(track,bar,width,scale) {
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
    for(const n of list) {
      const direction=n.up?-1:1
      n.stemX=n.x-direction*5.06
      const extra=Math.max(0,n.index-4)*5.5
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
      if(first.triplet && last.triplet) {
        const x=first.stemX+span/2
        s+=glyph(0xe883,x,y(x)-dir*10,col,31,'middle')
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
  function notes(n,next,part,width) {
    const t=top[part],col=colors[part],x=n.x
    const mid=t+2*space
    if(!n.keys.length) {
      const center=n.index?mid:t+space
      return glyph(0xe4e3+n.index,x,center,'#bcb4c3',38,'middle')+(n.dot?dot(x+10,mid-space/2,ink):'')
    }
    let s=''
    const min=Math.min(0,...n.dx),max=Math.max(0,...n.dx)
    for(let y=t-space;y>=n.high;y-=space)s+=line(x-9+min,y,x+9+max,y,col,1.35)
    for(let y=t+5*space;y<=n.low;y+=space)s+=line(x-9+min,y,x+9+max,y,col,1.35)
    for(const a of n.acc)s+=glyph(0xe261+a.alter,x+a.dx,a.y,col,34)
    const used=new Set()
    n.ys.forEach((y,k)=>{
      const head=x+n.dx[k]
      s+=glyph(0xe0a2+Math.min(2,n.index),head,y,col,38,'middle')
      if(n.dot) {
        let yDot=(y-t)%space?y:y-space/2
        while(used.has(yDot))yDot+=space
        used.add(yDot)
        s+=dot(x+max+10,yDot,col)
      }
      const side=n.ys.length===1?(n.up?1:-1):k<n.ys.length/2?1:-1
      const curveY=y+side*4.6
      if(n.to)s+=tie(head+6,next?next.x+next.dx[k]-6:width-1,curveY,side,col)
      if(n.from && n.incoming)s+=tie(1,head-6,curveY,side,col)
    })
    if(n.index) {
      const sx=n.stemX
      s+=line(sx,n.up?n.low:n.high,sx,n.tip,col,1.3)
      if(n.index>2 && !n.beams)s+=glyph(0xe240+(n.index-3)*2+(n.up?0:1),sx-.62,n.tip,col)
      if(n.triplet && !n.beams)s+=glyph(0xe883,x,n.tip+(n.up?-10:10),col,30,'middle')
    }
    if(n.articulation) {
      const id={accent:0xe4a0,staccato:0xe4a2,tenuto:0xe4a4}[n.articulation]
      const side=n.up?1:-1
      let y=n.up?n.low+space:n.high-space
      if(y>=t && y<=t+4*space && !((y-t)%space))y+=side*space/2
      if(n.articulation==='accent')y=n.up?Math.max(t+5*space,y):Math.min(t-space,y)
      s+=glyph(id+(n.up?1:0),x,y,col,34,'middle')
    }
    return s
  }
  function slurs(list,bar,width){
    let path='',start=bar.inSlur?0:-1,side=bar.inSlur,incoming=!!bar.inSlur
    function segment(last,outgoing){
      const run=list.slice(start,last+1)
      const a=incoming?0:run[0].x, b=outgoing?width:run.at(-1).x
      if(b-a<3)return
      const avoid=run.map(n=>{
        const head=side>0?n.low:n.high
        const extent=n.keys.length && n.index && n.up===(side<0)?n.tip:head
        return extent+side*(!n.keys.length?16:(n.to||n.from)?12:8)
      })
      const limit=side>0?top[0]+4*space+42:top[0]-38
      const edge=(side>0?Math.max(...avoid):Math.min(...avoid))+side*clamp((b-a)/12,5,15)
      const cap=side>0?Math.min(limit,edge):Math.max(limit,edge)
      const mid=(a+b)/2
      const y1=incoming?cap:avoid[0], y2=outgoing?cap:avoid.at(-1)
      path+='<path class="h-slur" d="M'+round(a)+' '+round(y1)+' C'+round((mid+a)/2)+' '+round(cap)+
        ' '+round((mid+b)/2)+' '+round(cap)+' '+round(b)+' '+round(y2)+
        '" fill="none" stroke="'+colors[0]+'" stroke-width="1.6" stroke-linecap="round"/>'
    }
    for(const [i,n] of list.entries()){
      if(start>=0 && n.slurEnd){segment(i,false);start=-1;incoming=false}
      if(n.slurStart){start=i;side=n.up?1:-1}
    }
    if(start>=0 && bar.outSlur)segment(list.length-1,true)
    return path
  }
  function barSvg(bar,number,key,scale) {
    const width=(bar.end-bar.start)*scale/ticks
    let s=staffs(width)+'<text fill="#b7adb9" x="8" y="17" font-size="11" font-weight="600">'+Number(number)+'</text>'
    for(let x=scale;x<width-1;x+=scale) s+=line(x,29,x,height-11,'#ffffff0c')
    for(const y of top) {
      s+=line(.6,y,.6,y+4*space,'#aa9cae',1.25)
      if(bar.last) {
        s+=line(width-7,y,width-7,y+4*space,'#aa9cae',1.15)
        s+=line(width-2,y,width-2,y+4*space,'#aa9cae',3.55)
      }
    }
    bar.parts.forEach((track,i)=>{
      const list=layout(track,bar,width,scale)
      const strokes=beams(list,colors[i])
      for(let j=0;j<list.length;j++) {
        list[j].incoming=j===0
        s+=notes(list[j],list[j+1],i,width)
      }
      s+=strokes
      if(!i)s+=slurs(list,bar,width)
    })
    return svg(width,s)
  }

  function keyboard(keys, key) {
    const center = keys.length ? (Math.max(...keys)+Math.min(...keys))/2 : 60
    let start = Math.max(0,Math.floor((center-18)/12)*12)
    if(keys.length && Math.min(...keys)<start) start=Math.floor(Math.min(...keys)/12)*12
    let white = '', black = '', x = 0
    const span=keys.length && Math.max(...keys)>=start+48 ? 60 : 48
    for (let i=start; i<start+span; i++) {
      const active = keys.indexOf(i)
      const on = active >= 0
      const dark = [1,3,6,8,10].includes(i%12)
      const col = on ? colors[active===0?2:1] : dark?'#191920':'#cecdd6'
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

  function xml(score,arrangement,options={}) {
    const bars=measures(score,arrangement,(options.octave||0)*12)
    const [upper,lower]=score.meter.split('/').map(Number)
    const names=['Melodía','Piano · Voicings','Bajo']
    const parts=names.map((name,i)=>'<score-part id="P'+(i+1)+'"><part-name>'+name+'</part-name></score-part>')
    const out=['<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-title>',
      escape(score.title),'</work-title></work><part-list>',...parts,'</part-list>']
    const minor=score.key.endsWith('m')
    const fifths=fifthsOf(score.key)
    const bpm=Number(options.bpm||score.bpm)||100
    for(let i=0;i<3;i++) {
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
          const feeling=swing(i?arrangement.swing:options.swing)
          if(feeling)out.push('<direction placement="above"><direction-type><words>Swing</words></direction-type><sound>'+feeling+'</sound></direction>')
        }
        if(!i)for(const c of bar.chords) {
          const offset=tick(c.at)-bar.start
          out.push(root.EizyHarmonyEngine.xmlChord(c.name).replace('</harmony>','<offset>'+offset+'</offset></harmony>'))
        }
        for(const n of bar.parts[i]) {
          const ties=[n.from?'stop':'',n.to?'start':''].filter(Boolean)
          const chord=n.pitches.length?n.pitches:[null]
          chord.forEach((p,k)=>{
            out.push('<note>',k?'<chord/>':'')
            if(!p)out.push(n.fullRest?'<rest measure="yes"/>':'<rest/>')
            else out.push('<pitch><step>'+p.step+'</step><alter>'+p.alter+'</alter><octave>'+p.octave+'</octave></pitch>')
            out.push('<duration>'+n.d+'</duration>')
            for(const type of ties)out.push('<tie type="'+type+'"/>')
            if(!n.odd && !n.fullRest)out.push('<type>'+shapes[n.index]+'</type>')
            if(n.dot)out.push('<dot/>')
            if(n.triplet)out.push('<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>')
            if(n.beams && !k)n.beams.forEach((b,level)=>out.push('<beam number="'+(level+1)+'">'+b+'</beam>'))
            if(ties.length || (!k && (n.articulation||n.slurStart||n.slurEnd))) {
              out.push('<notations>',...ties.map(t=>'<tied type="'+t+'"/>'))
              if(!k && n.slurEnd)out.push('<slur type="stop" number="1"/>')
              if(!k && n.slurStart)out.push('<slur type="start" number="1"/>')
              if(!k && n.articulation)out.push('<articulations><'+n.articulation+'/></articulations>')
              out.push('</notations>')
            }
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
