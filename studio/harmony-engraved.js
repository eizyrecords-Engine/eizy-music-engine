// Hybrid print drivers can store each music glyph as a separate image
// mask, while exporting staff lines, beams, stems and slurs as PDF paths.
// Measure dimensions in staff spaces. Reject ambiguous geometry instead of
// assigning one quarter to every isolated notehead.
;(function(root){
  'use strict'
  const {abs,round,min,max}=Math
  const asc=(a,b)=>a.x-b.x
  const near=(a,b,r)=>abs(a-b)<=r
  function collect(ops,codes,view){
    const stack=[],images=[],lines=[],curves=[]
    let m=[1,0,0,1,0,0],weight=1
    const point=(x,y)=>view.convertToViewportPoint(m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5])
    for(let i=0;i<ops.fnArray.length;i++){
      const fn=ops.fnArray[i],args=ops.argsArray[i]
      if(fn===codes.save)stack.push({m,weight})
      else if(fn===codes.restore&&stack.length)({m,weight}=stack.pop())
      else if(fn===codes.setLineWidth)weight=args[0]
      else if(fn===codes.transform){
        const [a,b,c,d,e,f]=args
        m=[m[0]*a+m[2]*b,m[1]*a+m[3]*b,m[0]*c+m[2]*d,m[1]*c+m[3]*d,
          m[0]*e+m[2]*f+m[4],m[1]*e+m[3]*f+m[5]]
      }else if(fn===codes.paintImageMaskXObject||fn===codes.paintImageXObject){
        const [a,b]=point(0,0),[u,v]=point(1,1)
        images.push({x:min(a,u),y:min(b,v),w:abs(u-a),h:abs(v-b)})
      }else if(fn===codes.constructPath){
        const p=args?.[1]?.[0],box=args?.[2]
        if(!p||p[0]!==0)continue
        if(p.length===6&&p[3]===1&&args[0]===codes.stroke){
          const [a,b]=point(p[1],p[2]),[u,v]=point(p[4],p[5])
          lines.push({x:min(a,u),u:max(a,u),y:a<=u?b:v,v:a<=u?v:b,w:abs(u-a),h:abs(v-b),weight:weight*Math.hypot(m[0],m[1])})
        }else if(box&&p.length>24&&(args[0]===codes.fill||args[0]===codes.eoFill)){
          const [x,y]=point(box[0],box[3]),[u,v]=point(box[2],box[1])
          if(u>x&&v>y)curves.push({x,y,u,v})
        }
      }
      if(images.length>6500||lines.length>32000||curves.length>6000)return null
    }
    return {images,lines,curves}
  }
  function staffs(ink){
    const h=ink.lines.filter(s=>s.h<.1&&s.w>100).sort((a,b)=>a.y-b.y||b.w-a.w)
    const rows=h.filter((r,i)=>!i||abs(r.y-h[i-1].y)>.15)
    const staves=[]
    for(let i=0;i+4<rows.length;i++){
      const first=rows[i],g=(rows[i+4].y-first.y)/4
      if(g<2||g>18||!rows.slice(i,i+5).every((r,j)=>near(r.y,first.y+j*g,.05*g)&&near(r.x,first.x,g)&&near(r.u,first.u,g)))continue
      staves.push({top:first.y,gap:g,left:first.x,right:first.u})
      i+=4
    }
    return staves
  }
  function symbols(images,s){
    const {gap:g,top}=s
    const found=[]
    for(const r of images){
      const cx=r.x+r.w/2,cy=r.y+r.h/2,w=r.w/g,h=r.h/g,dy=(cy-top)/g
      if(dy< -6||dy>7||cx<s.left-.5*g||cx>s.right+g)continue
      // The bass clef and the lower staff's lettering never become rests.
      const size=(a,b,delta=.075)=>near(w,a,delta)&&near(h,b,delta)
      let kind
      if(size(2.65,7.4,.23))kind='treble'
      else if(size(2.76,3.2,.2))kind='bass'
      else if(size(1.32,1.68))kind='four'
      else if(size(1.2,1.04,.042))kind='black'
      else if(size(1.28,1.08,.045))kind='half'
      else if(size(1.72,1.04))kind='whole'
      else if(size(1.24,.5))kind=dy<1.45?'wholeRest':'halfRest'
      else if(size(1.04,3,.031))kind='quarterRest'
      else if(size(1.08,1.84))kind='eighthRest'
      else if(size(1.32,2.8))kind='16thRest'
      else if(size(1.08,3,.038))kind='flag'
      else if(size(.36,.4))kind='dot'
      else if(size(.88,3.04))kind='sharp'
      else if(size(.72,2.8,.045))kind='natural'
      else if(size(.8,2.68,.06))kind='flat'
      else if(size(.52,1.56)&&near(dy,2,.3))kind='repeat'
      else if(size(1.04,4.04)&&near(dy,2,.35))kind='end'
      else if(size(2.56,2.04,.11)&&near(dy,2,.3))kind='simile'
      else if(size(3.4,2.04,.12)&&near(dy,2,.4))kind='double'
      else if(size(2.04,2.72,.13)&&dy<0)kind='segno'
      else if(size(1.8,2.04,.12)&&dy<0)kind='coda'
      else if(size(1.2,.16))kind='tenuto'
      else if(size(1.08,1.68))kind='strong-accent'
      if(kind)found.push({...r,cx,cy,kind})
    }
    return found.sort(asc)
  }
  const rest={wholeRest:4,halfRest:2,quarterRest:1,eighthRest:.5,'16thRest':.25}
  const heads=['black','half','whole']
  const alterations={sharp:1,flat:-1,natural:0}
  function signature(group,left){
    let fifths=0
    for(const s of group){
      if(s.x<left)continue
      if(heads.includes(s.kind)||s.kind in rest)break
      if(s.kind==='natural')fifths=0
      if(s.kind==='sharp')fifths++
      if(s.kind==='flat')fifths--
    }
    return fifths
  }
  function barNotes(symbols,lines,staff,measure,signature,ignore){
    const {top,gap:g}=staff,{left,right}=measure
    const inBar=symbols.filter(n=>n.cx>=left&&n.cx<right&&!ignore.has(n))
    const beams=lines.filter(l=>l.weight>.28*g&&l.w>.8*g&&l.h<l.w*.55)
    const stems=lines.filter(l=>l.w<.08*g&&l.h>1.5*g&&l.h<7*g)
    const row=[],accidental=new Map()
    let lastX=left
    for(const r of inBar){
      if(!(r.kind in rest)&&!heads.includes(r.kind))continue
      const {cx,cy}=r
      let midi=null,dur=rest[r.kind],stem
      if(!dur){
        const p=(top+4*g-cy)*2/g,step=round(p)
        if(abs(p-step)>.19)return null
        const diatonic=step+2,degree=(diatonic+70)%7
        let alt=(signature<0?'BEADGCF':'FCGDAEB').slice(0,abs(signature)).includes('CDEFGAB'[degree])?Math.sign(signature):0
        const mod=inBar.findLast(t=>t.kind in alterations&&t.cx>lastX&&t.cx<cx&&cx-t.cx<2.8*g&&
          near(t.cy+(t.kind==='flat'?.63*g:0),cy,.32*g))
        if(mod)accidental.set(step,alterations[mod.kind])
        midi=60+12*Math.floor(diatonic/7)+[0,2,4,5,7,9,11][degree]+(accidental.get(step)??alt)
        if(midi<0||midi>127)return null
        if(r.kind!=='whole'){
          stem=stems.find(l=>min(abs(l.x-r.x),abs(l.x-r.x-r.w))<.18*g&&min(abs(l.y-cy),abs(l.v-cy))<.35*g)
          if(!stem)return null
        }
        dur=r.kind==='whole'?4:r.kind==='half'?2:1
        if(stem&&dur===1){
          const tip=abs(stem.y-cy)>abs(stem.v-cy)?stem.y:stem.v
          const matches=beams.filter(b=>{
            if(stem.x<b.x-.27*g||stem.x>b.u+.27*g)return false
            const y=b.y+(b.v-b.y)*(stem.x-b.x)/b.w
            return (y-tip)*Math.sign(cy-tip)>=-.32*g&&abs(y-tip)<min(abs(cy-tip)-.7*g,3.3*g)
          })
          const flag=inBar.some(t=>t.kind==='flag'&&abs(t.x-stem.x)<.3*g&&min(abs(t.y-tip),abs(t.y+t.h-tip))<.39*g)
          dur=2**(-max(matches.length,Number(flag)))
        }
      }
      const dot=inBar.some(t=>t.kind==='dot'&&t.cx>cx&&t.cx-cx<1.85*g&&abs(t.cy-cy)<.8*g)
      if(dot)dur*=1.5
      const n={x:cx,y:cy,at:0,dur,midi}
      row.push(n);lastX=cx
    }
    return row
  }
  function links(s,curves){
    const g=s.gap
    for(const a of curves){
      if(a.v-a.y>1.35*g||a.y<s.top-4*g||a.v>s.top+7*g)continue
      const n=s.notes.findLast(n=>n.x<a.x+.5*g&&n.x>a.x-1.55*g&&abs(n.y-(a.y+a.v)/2)<2*g)
      const t=s.notes.find(n=>n.x>a.u-.55*g&&n.x<a.u+1.55*g&&abs(n.y-(a.y+a.v)/2)<2*g)
      if(!n||!t||t===n)continue
      if(n.midi===t.midi&&near(n.at+n.dur,t.at,1e-5))n.tie=true
      else {n.slurStart=true;t.slurEnd=true}
    }
  }
  function decode(ink,boxes,title,previousMeter){
    if(!ink||ink.images.length<10)return null
    const systems=[],form=[],events=[],notes=[],chords=[],warnings=[]
    const st=staffs(ink)
    const chordStaff=root.EizyChordStaff||(typeof require==='function'&&require('./harmony-chord-staff.js'))
    const byText=(t)=>t.text.trim().toLowerCase().replace(/[.\s]/g,'')
    if(!chordStaff||!st.length||st.length%2||st.length>80)return null
    let beats=0,pickup=0,meter=previousMeter,firstKey,volta
    for(let k=0;k<st.length;k+=2){
      const s=st[k],bass=st[k+1],{gap:g,top,left,right}=s
      if(!near(bass.gap,g,.05*g)||!near(bass.left,left,g)||bass.top-top>14*g)return null
      const all=symbols(ink.images,s)
      if(!all.some(t=>t.kind==='treble')||!symbols(ink.images,bass).some(t=>t.kind==='bass'))return null
      const above=boxes.filter(t=>t.y<top&&t.y>top-5*g)
      if(all.filter(t=>t.kind==='four').length>=2)meter='4/4'
      meter=meter||'4/4'
      if(meter!=='4/4')return null
      const lines=ink.lines.filter(l=>min(l.y,l.v)>top-7*g&&max(l.y,l.v)<bass.top+4.5*g)
      const boundaries=lines.filter(l=>l.w<.09*g&&near(min(l.y,l.v),top,.17*g)&&near(max(l.y,l.v),bass.top+4*g,.2*g))
        .map(l=>l.x).concat(all.filter(t=>t.kind==='end').map(t=>t.cx)).sort((a,b)=>a-b)
      const edges=[left]
      for(const x of boundaries){
        if(x-edges.at(-1)>g)edges.push(x)
        else if(edges.length>1)edges[edges.length-1]=x
      }
      if(right-edges.at(-1)>g)edges.push(right)
      const ignore=new Set()
      for(const t of all)if(t.kind==='whole'&&all.some(n=>n.kind==='black'&&near(n.cx,t.cx,.35*g))){
        t.kind='accent'
      }
      // Cancellation naturals followed by a new key signature are separate
      // from accidentals belonging to the first note of a bar.
      const keyAt=new Map()
      for(let j=0;j<edges.length-1;j++){
        const row=all.filter(t=>t.cx>=edges[j]&&t.cx<edges[j+1])
        const before=row.find(t=>heads.includes(t.kind)||t.kind in rest||t.kind==='simile')
        const changes=row.filter(t=>t.kind in alterations&&near(t.cy,top+2*g,2.9*g)&&(!before||t.x<before.x))
        if((!j||changes.length>=2&&changes.some(t=>t.kind==='natural'))&&changes.length){
          if(!j&&before&&before.cx-changes.at(-1).cx<2*g&&changes.length===1&&changes[0].cx>left+7*g)continue
          changes.forEach(t=>ignore.add(t))
          keyAt.set(j,signature(changes,edges[j]))
        }
      }
      let fifths=keyAt.get(0)||0
      firstKey??=fifths
      s.measures=[];s.notes=[];s.events=[];s.bars=edges
      for(let j=0;j<edges.length-1;j++){
        const l=edges[j],r=edges[j+1]
        if(keyAt.has(j))fifths=keyAt.get(j)
        const item={left:l,right:r,at:beats,dur:4}
        const info={at:beats,dur:4,key:'Cb Gb Db Ab Eb Bb F C G D A E B F# C#'.split(' ')[7+fifths]}
        const within=all.filter(t=>t.cx>=l&&t.cx<r)
        if(within.some(t=>t.kind==='simile'))info.repeatBars=1
        if(all.some(t=>t.kind==='double'&&(abs(t.cx-l)<g||abs(t.cx-r)<g)))info.repeatBars=2
        const row=barNotes(all,lines,s,item,fifths,ignore)
        if(!row)return null
        if(!row.length&&!info.repeatBars){
          if(!j||j===edges.length-2)continue
          return null
        }
        if(info.repeatBars&&!row.length)row.push({midi:null,x:(l+r)/2,y:top+2*g,dur:4})
        if(within.some(t=>t.kind==='repeat'&&t.cx-l<2.5*g))info.forward=true
        if(within.some(t=>t.kind==='repeat'&&r-t.cx<2.5*g))info.backward=2
        if(all.some(t=>t.kind==='segno'&&near(t.x,l,2*g)))info.segno=true
        for(const t of above){
          const word=byText(t)
          if(near(t.x,l,2.5*g)&&/^\d+\.$/.test(t.text.trim()))volta=+t.text.trim().slice(0,-1)
          if(word==='coda'&&t.x>=l-g&&t.x<r)info.coda=true
          if(t.x>=l&&t.x<r){
            if(/^(to|al|a)coda$/.test(word))info.toCoda=true
            if(word==='fine')info.fine=true
            if(/^(ds|dalsegno|dc|dacapo)/.test(word)){
              info.jump=/^(ds|dalsegno)/.test(word)?'ds':'dc'
              if(word.includes('coda'))info.until='coda'
              if(word.includes('fine'))info.until='fine'
            }
          }
        }
        if(volta){
          const bracket=lines.some(a=>a.h<.1*g&&a.y<top-2*g&&a.y>top-5*g&&near(a.u,r,1.2*g)&&a.w>4*g)
          if(bracket)info.endings=[volta]
          if(!bracket||info.backward||lines.some(a=>a.w<.1*g&&near(a.x,r,.25*g)&&a.h>g&&min(a.y,a.v)<top-2*g&&max(a.y,a.v)<top))volta=undefined
        }
        const duration=row.reduce((sum,n)=>sum+n.dur,0)
        if(duration!==4){
          if(!events.length&&duration>0&&duration<4&&!previousMeter)pickup=duration
          else if(k!==st.length-2||j!==edges.length-2||duration>4)return null
          item.dur=info.dur=duration
        }
        for(const n of row){
          n.at=beats;beats+=n.dur
          events.push(n);s.events.push(n)
          if(n.midi!=null){notes.push(n);s.notes.push(n)}
        }
        s.measures.push(item)
        form.push(info)
      }
      for(const t of all.filter(t=>['accent','strong-accent','tenuto'].includes(t.kind))){
        const hit=s.notes.find(n=>near(n.x,t.cx,.55*g)&&abs(n.y-t.cy)<6.3*g)
        if(hit)(hit.marks??=[]).push(t.kind)
      }
      links(s,ink.curves)
      const chart=chordStaff.read(bass,boxes.map(b=>({...b,y:b.y-b.h})),ink.images,s.measures)
      for(const c of chart){
        if(c.name)chords.push(c)
        else if(c.repeatBars){
          const target=form.find(b=>near(b.at,c.at,.0001))
          if(target)target.repeatHarmony=c.repeatBars
        }
      }
      systems.push(s)
    }
    if(!notes.length||!chords.length&&!form.some(b=>b.repeatHarmony)||beats>4096)return null
    const major='Cb Gb Db Ab Eb Bb F C G D A E B F# C#'.split(' ')[7+firstKey]
    const minor='Abm Ebm Bbm Fm Cm Gm Dm Am Em Bm F#m C#m G#m D#m A#m'.split(' ')[7+firstKey]
    const key=minor&&chords[0]?.name.startsWith(minor)&&!chords[0].name.includes('maj')?minor:major||'C'
    if(key===minor)for(const b of form)if(b.key===major)b.key=minor
    const tempo=boxes.filter(t=>t.y<st[0].top).map(t=>t.text.match(/^(?:♩\s*)?=\s*(\d{2,3})\b/)).find(Boolean)
    if(!tempo&&!previousMeter)warnings.push('Sin tempo escrito. La reproducción empieza a 100 BPM.')
    return {title,key,beats,meter,barBeats:4,pickup,bpm:tempo?+tempo[1]:100,notes,parts:[],warnings,chords,
      scan:{form,events,lower:[],systems,staves:systems.length,vector:true,meterHint:meter,fifths:firstKey,chordStaff:true}}
  }
  root.EizyEngraved={collect,decode}
  if(typeof module==='object')module.exports=root.EizyEngraved
})(globalThis)
