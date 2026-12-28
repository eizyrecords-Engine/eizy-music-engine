// Digital lead sheets. Use the engraver's baseline, not the visual centre
// of an italic notehead. Require complete, mutually consistent measures.
// Unsupported fonts, piano systems, or unaccounted rhythms fall back to OMR.
;(function(root){
  'use strict'
  const engine=root.EizyHarmonyEngine||require('./harmony-engine.js')
  const musical=new Map()
  for(const [name,codes] of Object.entries({
    treble:[0xf026,0xe050,0x1d11e],bass:[0xf03f,0xe062,0x1d122],
    breve:[0xe0a0,0xe0a1,0xe1d0,0xe1d1,0x1d15c],
    doubleSharp:[0xe263,0x1d12a],doubleFlat:[0xe264,0x1d12b],
    cut:[0xe08b,0x1d135],
    whole:[0xf077,0xe0a2],half:[0xf0fa,0xe0a3],black:[0xf0cf,0xe0a4,0x1d158],
    sharp:[0xf023,0xe262],flat:[0xf062,0xe260],natural:[0xf06e,0xe261],
    dot:[0xf0aa,0xe1e7,0x1d16d],common:[0xf063,0xe08a,0x1d134],
    wholeRest:[0xf0b7,0xe4e3],halfRest:[0xf0ee,0xe4e4],quarterRest:[0xf0ce,0xe4e5],
    eighthRest:[0xf0e4,0xe4e6],
    repeatLeft:[0xe040,0x1d106],repeatRight:[0xe041,0x1d107],repeatRightLeft:[0xe042],
    repeatDots:[0xe043,0x1d108],repeatDot:[0xe044],ds:[0xe045,0x1d109],dc:[0xe046,0x1d10a],
    segno:[0xe047,0xe04a,0xe04b,0x1d10b],coda:[0xe048,0xe049,0x1d10c],
    repeat1Bar:[0xe500,0x1d10e],repeat2Bars:[0xe501,0x1d10f],
    'trill-mark':[0xe566,0x1d196],'turn':[0xe567,0x1d197],'inverted-turn':[0xe568,0x1d198],
    'vertical-turn':[0xe56a,0x1d19a],'inverted-vertical-turn':[0xe56b],'inverted-mordent':[0xe56c],mordent:[0xe56d],
    'up-bow':[0xe612,0xe613,0x1d1ab],'down-bow':[0xe610,0xe611,0x1d1aa],harmonic:[0xe614,0x1d1ac],
    'breath-mark':[0xe4ce,0xe4cf,0xe4d0,0x1d112],caesura:[0xe4d1,0xe4d2,0xe4d3,0x1d113],
    fermata:[0x1d110,0x1d111],arpeggiate:[0x1d183,0x1d184],
    'snap-pizzicato':[0x1d1ad],doit:[0x1d185],bend:[0x1d189],
    grace:[0xe560,0xe561,0xe562,0xe563,0x1d194,0x1d195]
  }))for(const code of codes)musical.set(code,name)
  for(let i=0;i<10;i++)for(const origin of [0xe080,0xf030])musical.set(origin+i,String(i))
  // SMuFL 1.4 and the supplementary Unicode musical symbols. A glyph can
  // encode both the head and stem, or only a flag on a separately drawn stem.
  const duration={breve:8,whole:4,half:2,black:1,maximaRest:32,longaRest:16,breveRest:8,
    wholeRest:4,halfRest:2,quarterRest:1}
  const lengths=['eighth','sixteenth','thirtySecond','sixtyFourth','128th','256th','512th','1024th']
  for(const [i,name] of lengths.entries()){
    duration[name]=duration[name+'Rest']=2**(-1-i)
    for(let side=0;side<2;side++){
      musical.set(0xe1d7+i*2+side,name)
      musical.set(0xe240+i*2+side,'flag'+(side?'Down':'Up')+(i+1))
    }
    if(i<5)musical.set(0x1d16e+i,'flag'+(i+1))
  }
  const rests=['maxima','longa','breve','whole','half','quarter',...lengths]
  rests.forEach((name,i)=>{
    musical.set(0xe4e0+i,name+'Rest')
    if(i>=2&&i<=10)musical.set(0x1d138+i,name+'Rest')
  })
  ;['whole','half','half','black','black'].forEach((name,i)=>musical.set(0xe1d2+i,name))
  ;['whole','half','black',...lengths.slice(0,5)].forEach((name,i)=>musical.set(0x1d15d+i,name))
  const articulations=['accent','staccato','tenuto','staccatissimo','staccatissimo','staccatissimo',
    'strong-accent','strong-accent staccato','accent staccato','detached-legato','tenuto accent',
    'stress','unstress','let-ring','strong-accent tenuto']
  articulations.forEach((name,i)=>{
    musical.set(0xe4a0+i*2,name)
    musical.set(0xe4a1+i*2,name)
  })
  ;[0,1,2,3,6,7,8,9].forEach((a,i)=>musical.set(0x1d17b+i,articulations[a]))
  for(let i=0;i<14;i++)musical.set(0xe4c0+i,'fermata')
  ;['p','m','f','r','s','z','n','pppppp','ppppp','pppp','ppp','pp','mp','mf','pf','ff','fff','ffff',
    'fffff','ffffff','fp','fz','sf','sfp','sfpp','sfz','sfzp','sffz','rf','rfz'].forEach((v,i)=>musical.set(0xe520+i,'dynamic:'+v))
  for(let i=0;i<5;i++)musical.set(0xe220+i,'tremolo'+(i+1))
  for(let i=0;i<3;i++)musical.set(0x1d167+i,'tremolo'+(i+1))
  ;['p','m','f'].forEach((v,i)=>musical.set(0x1d18f+i,'dynamic:'+v))
  const expressions=new Set([...articulations,'harmonic','snap-pizzicato','doit','bend','inverted-vertical-turn','fermata','breath-mark','caesura','arpeggiate','up-bow','down-bow',
    'trill-mark','turn','inverted-turn','vertical-turn','mordent','inverted-mordent'])
  const figures=['maxima','long','breve','whole','half','quarter','eighth','16th','32nd','64th','128th','256th','512th','1024th']
  const signs={sharp:1,flat:-1,natural:0,doubleFlat:-2,doubleSharp:2}
  const {abs,min,max,round}=Math
  const ascending=(a,b)=>a.x-b.x
  function paths(ops,codes,view){
    const stack=[],horizontal=[],vertical=[],arcs=[]
    let m=[1,0,0,1,0,0]
    const point=(x,y)=>view.convertToViewportPoint(m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5])
    for(let i=0;i<ops.fnArray.length;i++){
      const fn=ops.fnArray[i],args=ops.argsArray[i]
      if(fn===codes.save)stack.push(m)
      else if(fn===codes.restore)m=stack.pop()||m
      else if(fn===codes.transform){
        const [a,b,c,d,e,f]=args
        m=[m[0]*a+m[2]*b,m[1]*a+m[3]*b,m[0]*c+m[2]*d,m[1]*c+m[3]*d,
          m[0]*e+m[2]*f+m[4],m[1]*e+m[3]*f+m[5]]
      }else if(fn===codes.constructPath){
        const p=args?.[1]?.[0]
        if(!p||p[0]!==0)continue
        const [x,y]=point(p[1],p[2])
        if(p[3]===1&&p.length===6){
          const [u,v]=point(p[4],p[5])
          if(abs(y-v)<.15&&abs(x-u)>view.width*.13)horizontal.push({y,x:min(x,u),end:max(x,u)})
          else if(abs(x-u)<.16&&abs(y-v)>1)vertical.push({x,y:min(y,v),end:max(y,v)})
        }else if(p[3]===2&&p.length>=10){
          const [u,v]=point(p[8],p[9])
          if(u>x+2)arcs.push({x,y,u,v})
        }
      }
      if(horizontal.length>1800||vertical.length>18000||arcs.length>12000)return null
    }
    return {horizontal,vertical,arcs}
  }
  function staves(ink){
    const rows=ink.horizontal.sort((a,b)=>a.y-b.y), staves=[]
    for(let i=0;i+4<rows.length;i++){
      const first=rows[i], g=(rows[i+4].y-first.y)/4
      if(g<1||g>24||!rows.slice(i,i+5).every((r,j)=>abs(r.y-first.y-j*g)<.1*g&&
        abs(r.x-first.x)<g&&abs(r.end-first.end)<g))continue
      const {x:left,y:top,end:right}=first
      const bars=[left]
      for(const v of ink.vertical.filter(v=>v.x>left&&v.x<=right+g&&
        abs(v.y-top)<.18*g&&abs(v.end-top-4*g)<.18*g).sort(ascending)){
        if(v.x-bars.at(-1)>g)bars.push(v.x)
        else if(bars.length>1)bars[bars.length-1]=v.x
      }
      if(right-bars.at(-1)>g)bars.push(right)
      staves.push({left,right,top,gap:g,bars,notes:[],events:[],measures:[]})
      i+=4
    }
    return staves
  }
  function readChord(text){
    // MacRoman glyphs used by legacy jazz chord fonts, before NFKC.
    const name=text.normalize('NFC').replace(/[©♯\ue262]/g,'#').replace(/[¨♭\ue260]/g,'b')
      .replace(/[−–\ue874]/g,'-').replace(/[\ue870]/g,'°').replace(/[\ue871]/g,'ø')
      .replace(/[\ue872]/g,'+').replace(/[\ue873]/g,'Δ').replace(/[\ue87b\ue87c]/g,'/').replace(/\s+/g,'')
    if(!/^(?:[A-G]|N\.C\.)/.test(name)||name.length>48)return null
    const c=engine.parseChord(name)
    if(!c)return null
    return c.root==null?'N.C.':c.tonic+c.suffix+(c.slash?'/'+c.slash:'')
  }
  // A harmonic change can fall in the middle of a sustained note.
  function chordBeat(mark,bar,events,g){
    const idx=events.findLastIndex(n=>n.x<=mark.x+2.2*g)
    const n=events[max(0,idx)],next=events[idx+1]
    if(idx<0||abs(n.x-mark.x)<2.3*g||n.dur<=.5)return n.at
    const width=(next?.x??bar.right)-n.x
    if(width<g)return n.at
    return n.at+max(0,min(n.dur-.5,round(2*n.dur*(mark.x-n.x)/width)/2))
  }
  function pitch(step,signature,accidentals){
    const pos=step+2, letter=(pos%7+7)%7
    const alter=accidentals.get(step)??signature.get(letter)??0
    return 60+Math.floor(pos/7)*12+[0,2,4,5,7,9,11][letter]+alter
  }
  function identify(text){
    const kind=musical.get(text.codePointAt(0))
    if(!kind)return undefined
    if([...text].length===1)return kind
    const parts=[...text].map(c=>musical.get(c.codePointAt(0)))
    if(parts.every(k=>k?.startsWith('dynamic:')))return 'dynamic:'+parts.map(k=>k.slice(8)).join('')
    if(parts.every(k=>/^\d$/.test(k)))return parts.join('')
  }
  const repeatGlyph=t=>/^repeat(?:Left|Right|RightLeft)$/.test(t.kind)
  const simulated=t=>t.kind==='repeat1Bar'||t.kind==='repeat2Bars'||t.text==='%'
  const center=t=>t.x+(t.w||0)/2
  function nearest(items,x,where){
    let best,dist=Infinity
    for(const item of items){
      const d=abs(x-where(item))
      if(d<dist){best=item;dist=d}
    }
    return best
  }
  // A repeat affects the measure on the side carrying the pair of dots.
  // Keep physical offsets. The form player resolves jumps across pages.
  function directions(staff,glyphs,form){
    const {bars,top,gap:g}=staff
    for(const token of glyphs){
      const {x,y,kind,text}=token
      const cx=center(token)
      if(repeatGlyph(token)||kind==='repeatDots'||kind==='repeatDot'){
        if(kind==='repeatDot'&&!(abs(y-top-1.5*g)<.22*g&&
          glyphs.some(t=>t.kind===kind&&abs(t.x-x)<.18*g&&abs(t.y-top-2.5*g)<.22*g)))continue
        const edge=nearest(bars,cx,v=>v)
        let i=bars.indexOf(edge)
        const both=kind==='repeatRightLeft',dots=kind==='repeatDots'||kind==='repeatDot'
        const forward=both||kind==='repeatLeft'||(dots&&cx>edge)
        const backward=both||kind==='repeatRight'||(dots&&cx<edge)
        if(abs(edge-cx)>2.6*g){
          // A printed opening repeat can follow clef, key and time.
          if(!forward||x>=(staff.events[0]?.x??-Infinity))continue
          i=0
        }
        if(forward&&form[i])form[i].forward=true
        if(backward&&form[i-1])form[i-1].backward=2
      }else if(simulated(token)){
        if(abs(y-top-2*g)>1.35*g)continue
        if(kind==='repeat2Bars'){
          const edge=nearest(bars.slice(1,-1),cx,v=>v)
          const i=bars.indexOf(edge)
          if(i>0&&abs(edge-cx)<2*g)form[i].repeatBars=form[i-1].repeatBars=2
        }else{
          const i=bars.findIndex(v=>v>cx)-1
          if(i>=0)form[i].repeatBars=1
        }
      }else{
        if(y>top-.18*g&&y<top+4.18*g)continue
        const index=max(0,min(form.length-1,bars.findLastIndex(v=>v<=x+.5*g)))
        const current=form[index]
        const ending=text.match(/^([1-9](?:\s*,\s*[1-9])*)\.$/)
        if(ending&&y<top&&abs(x-bars[index])<2.2*g){
          current.endings=ending[1].split(',').map(Number)
          continue
        }
        const code=kind||text.trim().toLowerCase().replace(/[.\s]/g,'')
        if(code==='segno'||code==='coda'||code==='signo')current[code==='signo'?'segno':code]=true
        else{
          // Fine and jump instructions are printed above the end of
          // the bar, sometimes with the origin exactly on its right edge.
          const last=x<=bars[index]+.25*g&&index?form[index-1]:current
          if(code==='fine'||code==='fin')last.fine=true
          if(/^(?:to|goto|a|al|ala|alla|irala|saltaala)coda$/.test(code))last.toCoda=true
          const jump=code.match(/^(dc|dacapo|ds|dalsegno|delsigno)(?:al(fine?|coda))?$/)
          if(jump){
            last.jump=/^(?:dc|dacapo)$/.test(jump[1])?'dc':'ds'
            if(jump[2])last.until=jump[2]==='coda'?'coda':'fine'
          }
        }
      }
    }
  }
  function expression(staff,glyphs){
    const {gap:g,top,events}=staff
    for(const t of glyphs){
      const {kind,text}=t
      const dynamic=kind?.startsWith('dynamic:')?kind.slice(8):t.y>top+4.15*g?text:''
      const dyn=/^(?:p{1,6}|f{1,6}|m[pf]|s?f(?:p{1,2}|z)|sf|sfzp|sffz|rfz?|pf|n)$/.test(dynamic)
      const name=expressions.has(kind)?kind:t.y<top&&/^tr\.?$/.test(text)?'trill-mark':null
      const tremolo=/^tremolo[1-5]$/.test(kind)
      if(!dyn&&!name&&!tremolo)continue
      const x=center(t)
      const after=name==='breath-mark'||name==='caesura'
      const spot=e=>e.center??e.x
      const n=after?events.findLast(e=>spot(e)<=x):nearest(events,x,spot)
      if(!n||abs(spot(n)-x)>g*(after?4:dyn||name==='arpeggiate'?2.6:1.25))continue
      if(dyn)n.dynamic=dynamic
      if(tremolo&&n.midi!=null)n.tremolo=Number(kind.at(-1))
      if(name&&(n.midi!=null||['fermata','breath-mark','caesura'].includes(name)))
        n.marks=[...new Set([...(n.marks||[]),...name.split(' ')])]
    }
  }
  // Raster fallback for PDFs with mixed engraving paths and encoded
  // symbols. Preserve the OMR clock and enrich only its existing events.
  function annotate(suggestion,boxes){
    const scan=suggestion.scan
    if(!scan.form?.length||!Array.isArray(boxes))return
    const tokens=boxes.map(t=>({...t,y:t.y+.88*t.h,kind:identify(t.text.trim())}))
    let offset=0
    for(const staff of [...scan.systems,...(scan.lowerSystems||[])]){
      const {left,right,top,gap:g,measures}=staff
      const glyphs=tokens.filter(t=>t.x>=left-g&&t.x<right+g&&t.y>=top-4*g&&t.y<=top+8*g)
      expression(staff,glyphs)
      if(staff.pairedWith!=null)continue
      const form=scan.form.slice(offset,offset+measures.length)
      offset+=measures.length
      if(form.length!==measures.length||!form.length)continue
      directions(staff,glyphs,form)
      for(const [i,m] of form.entries()){
        if(m.repeatBars&&staff.notes.some(n=>n.at>=m.at&&n.at<m.at+m.dur))delete form[i].repeatBars
      }
    }
  }
  function decode(ink,tokens,title,previousMeter=''){
    const systems=staves(ink)
    if(!systems.length||systems.length>80||tokens.length>24000)return null
    tokens=tokens.map(t=>t.kind?t:{...t,kind:identify(t.text)})
    const notes=[],marks=[],events=[],warnings=[],form=[]
    let beats=0,barBeats=0,meter='',pickup=0,fifths=null,measures=0
    const chordFonts=new Map()
    for(const t of tokens)if(!t.kind&&readChord(t.text)&&t.text.length>1)
      chordFonts.set(t.font,1+(chordFonts.get(t.font)||0))
    for(const staff of systems){
      const {top,gap:g,left,right,bars}=staff
      const glyphs=tokens.filter(t=>t.x>=left-g&&t.x<right+g&&t.y>=top-4*g&&t.y<=top+8*g).sort(ascending)
      const clefs=glyphs.filter(t=>t.kind==='treble'||t.kind==='bass')
      if(clefs.length!==1||clefs[0].kind!=='treble')return null
      const heads=glyphs.filter(t=>duration[t.kind])
      const printed=glyphs.filter(t=>duration[t.kind]||simulated(t))
      if(!printed.length)return null
      const start=printed[0].x
      // The whole repeat sign may be one character, with no vertical
      // path. Conversely the bar after a clef can preface the first note.
      for(const t of glyphs.filter(repeatGlyph)){
        const x=center(t)
        if(x<start||x>printed.at(-1).x||bars.some(b=>abs(b-x)<2.4*g))continue
        bars.push(x)
      }
      bars.sort((a,b)=>a-b)
      if(bars.length>2&&bars[1]<start&&glyphs.some(t=>t.x<start&&
        (t.kind==='repeatLeft'||t.kind==='repeatDots'||t.kind==='repeatDot')&&abs(t.x-bars[1])<2.6*g))
        bars.splice(1,1)
      const measureForm=bars.slice(1).map(()=>({}))
      directions({...staff,events:printed},glyphs,measureForm)
      const digits=glyphs.filter(t=>/^\d{1,2}$/.test(t.kind)&&t.x<start).sort((a,b)=>a.y-b.y)
      const numText=digits.filter(d=>d.y<top+2*g).sort(ascending).map(d=>d.kind).join('')
      const denText=digits.filter(d=>d.y>=top+2*g).sort(ascending).map(d=>d.kind).join('')
      const time=glyphs.some(t=>t.kind==='common')?'4/4':glyphs.some(t=>t.kind==='cut')?'2/2':
        numText&&denText?numText+'/'+denText:''
      if((time&&meter&&meter!==time)||(!time&&!meter&&!previousMeter))return null
      meter=time||meter||previousMeter
      const [num,den]=meter.split('/').map(Number)
      if(!(num>=1&&num<=32)||![2,4,8,16].includes(den))return null
      barBeats=num*4/den
      const accidentals=glyphs.filter(t=>t.kind in signs)
      const sig=new Map(), sigTokens=new Set()
      // A signature repeats in a fixed order immediately after the clef.
      for(const a of accidentals){
        if(a.x>=(digits[0]?.x??start)||!['sharp','flat'].includes(a.kind))break
        const order=a.kind==='sharp'?[8,5,9,6,3,7,4]:[4,7,3,6,2,5,1]
        const pos=round((top+4*g-a.y)*2/g)
        if(pos!==order[sig.size]||a.x>clefs[0].x+(5+sig.size*2)*g)break
        sigTokens.add(a);sig.set((pos+2)%7,signs[a.kind])
      }
      const keyCount=sig.size*(sig.values().next().value||1)
      if(fifths!=null&&fifths!==keyCount)return null
      fifths=keyCount
      const dots=glyphs.filter(t=>t.kind==='dot')
      const changes=glyphs.filter(t=>!t.kind&&t.y<top-.25*g&&t.h<=3.8*g&&
        (!chordFonts.size||chordFonts.has(t.font))).map(t=>({...t,name:readChord(t.text)})).filter(t=>t.name)
      const flags=glyphs.filter(t=>/^flag(?:Up|Down)?[1-8]$/.test(t.kind))
      const graces=glyphs.filter(t=>t.kind==='grace')
      const consumed=new Set()
      for(let i=1;i<bars.length;i++){
        const l=bars[i-1],r=bars[i]
        const row=heads.filter(n=>n.x>=l-.2*g&&n.x<r-.2*g)
        const info=measureForm[i-1]
        if(info.repeatBars?row.length:!row.length)return null
        const local=new Map(),group=[]
        const measure={left:l,right:r,at:beats}
        if(info.repeatBars){
          // Reserve written time without generating another attack.
          const rest={x:(l+r)/2,y:top+2*g,midi:null,dur:barBeats,at:beats,keys:[]}
          group.push(rest);events.push(rest);staff.events.push(rest)
          beats+=barBeats
        }
        for(const [j,h] of row.entries()){
          const isRest=h.kind.endsWith('Rest')
          const p=(top+4*g-h.y)*2/g,step=round(p)
          if(!isRest&&(abs(p-step)>.22||abs(step)>23))return null
          const prev=group.at(-1)
          let after=prev?.x??l
          const setAccidental=(head,position)=>{
            const sign=accidentals.findLast(a=>!sigTokens.has(a)&&a.x>after&&a.x<head.x&&
              head.x-a.x<3.2*g&&abs(a.y-head.y)<.35*g)
            if(sign)local.set(position,signs[sign.kind])
          }
          const grace=[]
          if(!isRest)for(const a of graces){
            if(a.x<=after||a.x>=h.x)continue
            const q=(top+4*g-a.y)*2/g
            if(abs(q-round(q))>.22||abs(q)>23)return null
            setAccidental(a,round(q))
            grace.push(pitch(round(q),sig,local))
            after=a.x
          }
          if(!isRest)setAccidental(h,step)
          const midi=isRest?null:pitch(step,sig,local)
          let k=j+1
          while(k<row.length&&row[k].x<=h.x+.5*g)k++
          const next=row[k]?.x??r
          let count=0,last=h.x
          for(const d of dots){
            if(consumed.has(d)||d.x<=h.x+.6*g||d.x>=min(next,r)||abs(d.y-h.y)>=.9*g)continue
            if(count&&(d.x-last>1.32*g||d.x-last<.26*g)||!count&&d.x-h.x>3.8*g)continue
            consumed.add(d);count++;last=d.x
            if(count===4)break
          }
          let value=duration[h.kind]
          if(h.kind==='wholeRest'&&row.length===1&&!count)value=barBeats
          if(h.kind==='black'){
            const f=flags.find(t=>!consumed.has(t)&&abs(t.x-h.x)<1.6*g&&
              abs(h.y-t.y)>=1.65*g&&abs(h.y-t.y)<7.8*g&&
              (!t.kind.includes('Up')||t.y<h.y)&&(!t.kind.includes('Down')||t.y>h.y))
            if(f){
              consumed.add(f)
              value/=2**Number(f.kind.at(-1))
            }else if(prev&&abs(h.x-prev.x)<.5*g&&prev.dur<1)value=prev.dur
          }
          const dur=value*(2-2**(-count))
          if(prev&&abs(h.x-prev.x)<.5*g){
            if(prev.dur!==dur||isRest||prev.midi==null||prev.keys.includes(midi))return null
            prev.keys.push(midi);prev.keys.sort((a,b)=>a-b);prev.midi=prev.keys.at(-1)
            continue
          }
          const event={x:h.x,y:h.y,center:h.x+h.w/2,midi,dur,at:beats,keys:isRest?[]:[midi]}
          if(count>1||value<.125||value>4){
            const figure=figures[5-Math.log2(value)]
            if(figure)event.figure=figure
            if(count)event.dots=count
          }
          if(grace.length)event.grace=grace
          group.push(event);events.push(event);staff.events.push(event)
          if(!isRest){notes.push(event);staff.notes.push(event)}
          beats+=dur
        }
        measure.dur=beats-measure.at
        if(measure.dur!==barBeats){
          if(measures===0&&measure.dur<barBeats)pickup=measure.dur
          else if(staff!==systems.at(-1)||i!==bars.length-1||measure.dur>barBeats)return null
        }
        measures++
        staff.measures.push(measure)
        form.push({at:measure.at,dur:measure.dur,...info})
        for(const ch of changes.filter(c=>c.x>=l-.6*g&&c.x<r-.6*g)){
          const at=chordBeat(ch,measure,group,g)
          if(at>(marks.at(-1)?.at??-1))marks.push({at,name:ch.name})
        }
      }
      if(consumed.size!==dots.length+flags.length)return null
      expression(staff,glyphs)
      for(const arc of ink.arcs){
        if(arc.y<top-4*g||arc.y>top+8*g)continue
        const from=staff.notes.find(n=>abs(n.center-arc.x)<1.45*g&&abs(n.y-arc.y)<2.3*g)
        const to=staff.notes.find(n=>abs(n.center-arc.u)<1.45*g&&abs(n.y-arc.v)<2.3*g)
        if(!from||!to||to.at<=from.at)continue
        const linked=from.keys.filter(m=>to.keys.includes(m))
        if(linked.length&&from.at+from.dur===to.at){
          from.tieKeys=linked
          if(linked.includes(from.midi))from.tie=true
        }else{from.slurStart=true;to.slurEnd=true}
      }
    }
    if(!notes.length||beats>4096||events.length>10000)return null
    const major='Cb Gb Db Ab Eb Bb F C G D A E B F# C#'.split(' ')[7+fifths]
    const minor='Abm Ebm Bbm Fm Cm Gm Dm Am Em Bm F#m C#m G#m D#m A#m'.split(' ')[7+fifths]
    const last=engine.parseChord(marks.at(-1)?.name)
    const minorClose=last?.tonic===minor.slice(0,-1)&&last.suffix.startsWith('m')&&!last.suffix.startsWith('maj')
    const key=minorClose||(!last&&root.EizyHarmonyImport?.estimatedKey(notes)===minor)?minor:major
    const tempo=tokens.map(t=>t.text.match(/^(?:♩\s*=\s*|(?:tempo|bpm)\s*[:=]?\s*)(\d{2,3})$/i)).find(Boolean)
    const bpm=tempo?+tempo[1]:100
    if(!tempo&&!previousMeter)warnings.push('Sin tempo escrito. La reproducción empieza a 100 BPM.')
    return {title,key,beats,meter,barBeats,pickup,bpm,notes,parts:[],warnings,chords:marks,
      scan:{form,events,lower:[],systems,staves:systems.length,vector:true,meterHint:meter,fifths}}
  }
  async function read({page,title,view,rect,mode,previousMeter}){
    if(mode==='pair'||rect.some((v,i)=>v!==[0,0,1,1][i]))return null
    const text=await page.getTextContent({disableNormalization:true})
    const hasClef=text.items.some(t=>/[\uf026\ue050𝄞]/u.test(t.str))
    const tokens=[]
    for(const t of text.items){
      const str=t.str?.trim()
      if(!str||!t.transform)continue
      const [x,y]=view.convertToViewportPoint(t.transform[4],t.transform[5])
      const kind=identify(str)
      if(!kind&&musical.has(str.codePointAt(0)))return null
      tokens.push({kind,text:str,x,y,h:t.height,w:t.width,font:t.fontName})
    }
    const {OPS}=await import('./pdf.min.mjs')
    const ops=await page.getOperatorList()
    if(!hasClef){
      const engraved=root.EizyEngraved||(typeof require==='function'&&require('./harmony-engraved.js'))
      return engraved?engraved.decode(engraved.collect(ops,OPS,view),tokens,title,previousMeter):null
    }
    const ink=paths(ops,OPS,view)
    return ink?decode(ink,tokens,title,previousMeter):null
  }
  root.EizyVector={read,decode,annotate}
  if(typeof module==='object')module.exports=root.EizyVector
})(globalThis)
