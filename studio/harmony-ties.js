/* Optical ties and slurs on a single printed staff. The optical reader
   provides deskewed binary ink and the centres of the detected noteheads.
   Return the original row references. With chord-aware rows the third
   element lists outgoing tied pitches, or [] for a phrase connection. */
;(function(root){
  'use strict'
  const {min,max,abs,round,ceil,floor}=Math

  // Trace the centres of thin ink strokes in each vertical slice. Mask
  // actual staff rows, rather than assuming an ideal, integral line width.
  // A stem, beam, barline or the body of a note is too thick to be an arc.
  function slices(pixels,w,h,staff){
    const {top,gap:g}=staff
    const left=max(0,round(staff.left??0)),right=min(w-1,round(staff.right??w-1))
    const mask=new Uint8Array(h)
    for(let line=0;line<5;line++){
      const y0=top+g*line
      for(let y=max(0,round(y0-.17*g));y<=min(h-1,round(y0+.17*g));y++){
        let n=0
        for(let x=left;x<=right;x++)if(pixels[y*w+x])n++
        if(n>.7*(right-left+1))mask[y]=1
      }
    }
    const cache=new Map(),low=max(0,floor(top-10*g)),high=min(h,ceil(top+14*g))
    return x=>{
      if(cache.has(x))return cache.get(x)
      const strokes=[]
      for(let y=low;y<high;){
        if(mask[y]||!pixels[y*w+x]){y++;continue}
        const start=y++
        while(y<high&&!mask[y]&&pixels[y*w+x])y++
        if(y-start<=max(2,ceil(.32*g)))strokes.push((start+y-1)*.5)
      }
      cache.set(x,strokes)
      return strokes
    }
  }

  // Fit the bow against a line joining the noteheads. Its height is
  // measured in staff spaces, so the same thresholds work after zooming.
  // Seed from observed ink on both flanks and near the crown. Then require
  // support along the whole path, including both ends. Short interruptions
  // by staff lines or a barline are natural when the tie crosses a measure.
  function arc(notes,i,j,g,column,side,trace){
    const a=notes[i],b=notes[j],dx=b.x-a.x,dy=b.y-a.y
    // Allow a shorter inset on closely spaced pairs to retain both flanks.
    const inset=min(.87*g,dx*.33,(dx-1.09*g)/2),span=dx-2*inset
    const tie=j===i+1&&a.midi===b.midi
    if(dx<(tie?1.36:2)*g||span<5||abs(dy)>dx*1.12)return 0
    const count=min(35,max(9,round(span)))
    const bendLimit=min(3.7,.42+.25*span/g)
    const edgeLimit=1.5
    const tol=max(.103,1.05/g),columns=[]
    for(let k=0;k<count;k++){
      const x=round(a.x+inset+span*k/(count-1))
      const t=(x-a.x-inset)/span
      const base=a.y+dy*(x-a.x)/dx
      const offsets=[]
      for(const y of column(x)){
        const d=side*(y-base)/g
        if(d>.045&&d<=edgeLimit+bendLimit)offsets.push(d)
      }
      columns.push({t,offsets})
    }
    // Keep a bounded, evenly spaced sample in each of three regions.
    // Dense lyrics or chord symbols must not make the search explode.
    function seeds(from,to){
      const available=columns.filter(c=>c.t>=from&&c.t<=to&&c.offsets.length)
      const points=[],n=min(available.length,4)
      for(let k=0;k<n;k++){
        const c=available[round(k*(available.length-1)/max(1,n-1))]
        if(c.offsets.length<=5)for(const d of c.offsets)points.push({t:c.t,d})
      }
      return points
    }
    const l=seeds(-.06,.29),r=seeds(.71,1.06)
    if(!l.length||!r.length)return 0
    const m=seeds(.32,.68)
    if(!m.length)return 0
    let best=0
    for(const p of l)for(const q of r){
      const slope=(q.d-p.d)/(q.t-p.t)
      if(abs(slope)>(tie?.94:4.3))continue
      for(const z of m){
        const bend=(z.d-p.d-slope*(z.t-p.t))/((z.t-p.t)*(q.t-z.t))
        if(bend<4*max(.16,1.12/g)||bend>4*bendLimit)continue
        // Reject a curve that touches a notehead between its endpoints.
        const y=t=>p.d+slope*(t-p.t)+bend*(t-p.t)*(q.t-t)
        const start=y(0),end=y(1)
        if(!tie&&(bend<4*.47||j>i+1&&bend<4*.69))continue
        if(min(start,end)<-.33||max(start,end)>edgeLimit||tie&&abs(start-end)>.8)continue
        let clear=true
        for(let v=i+1;v<j;v++){
          const n=notes[v],t=(n.x-a.x-inset)/span
          if(y(t)-side*(n.y-a.y-dy*(n.x-a.x)/dx)/g<.48){clear=false;break}
        }
        if(!clear)continue
        let hits=0,close=0,missing=0,longest=0,early=0,late=0
        for(const c of columns){
          const expected=y(c.t)
          let distance=Infinity
          for(const value of c.offsets)distance=min(distance,abs(value-expected))
          if(distance<=tol){
            hits++
            if(distance<tol*.61)close++
            if(c.t<.32)early++
            if(c.t>.68)late++
            missing=0
          }else longest=max(longest,++missing)
        }
        if(hits<count*(tie ? .53 : .69)||close<count*.39||early<count*.095||late<count*.095||longest>.39*count)continue
        const score=(hits+.4*close)/count
        if(trace){
          // In a close chord an arc on a neighbour can also fit. Prefer
          // candidates leaving the rim of the head. Record the physical
          // centre to avoid assigning one printed bow to two pitches.
          const fit=score-.24*(abs(start-.42)+abs(end-.42))
          if(fit>best){
            best=fit
            trace.centre=(a.y+b.y)/2+side*y(.5)*g
          }
        }else{
          best=max(best,score)
          if(best>1.30)return best
        }
      }
    }
    return best
  }

  function heads(n){
    return n.heads?.length?n.heads:[n]
  }

  // Only repeated pitches on consecutive attacks qualify. Each connection
  // is tested at its own notehead, including displaced seconds on the same
  // stem. A sustained inner voice need not remain the top note.
  function chordTies(notes,i,g,column,crossesBar){
    const a=notes[i],b=notes[i+1]
    const candidates=[],selected=[]
    if(Number.isFinite(a.at+a.dur-b.at)&&abs(a.at+a.dur-b.at)>1e-6)return []
    for(const current of heads(a)){
      // A held tone inside a changing chord can start several attacks
      // earlier. Trace from its printed head, not from a virtual split.
      let head=current
      for(let k=i-1;head?.held&&k>=max(0,i-32);k--)
        head=heads(notes[k]).find(n=>n.midi===head.midi)
      if(!head||head.held||b.x-head.x>58*g)continue
      let next=heads(b).find(n=>n.midi===head.midi)
      if(!next&&crossesBar){
        // After the measure line the accidental resets only for new
        // attacks. The tied continuation inherits the source pitch.
        const same=heads(b).find(n=>!n.accidental&&abs(n.y-head.y)<.01&&abs(n.midi-head.midi)===1)
        if(same)next={...same,midi:head.midi}
      }
      if(!next||next.held||abs(next.y-head.y)>.4*g)continue
      const offset=(h,n)=>heads(n).some(m=>abs(m.y-h.y)<.74*g&&abs(m.x-h.x)>.65*g)
      const displaced=(offset(head,a)||offset(next,b))&&next.x-head.x>3.3*g
      for(const side of [-1,1]){
        const trace={}
        let score=arc([head,next],0,1,g,column,side,trace)
        if(score<.56&&g<13){
          const raster=[head,next].map(h=>({x:round(h.x),y:round(h.y),midi:h.midi}))
          score=arc(raster,0,1,g,column,side,trace)
        }
        if(score>.56)candidates.push({midi:head.midi,centre:trace.centre,score})
        // An engraved second puts heads on both sides of the stem.
        // The arc can thus begin or finish at the edge of the entire
        // chord, leaving room for another tie on the same side.
        if(displaced){
          for(const [dx,dy] of [[.8,-.8],[.8,0],[0,-.8]]){
            const fit={}
            const value=arc([{...head,x:head.x+dx*g},{...next,x:next.x+dy*g}],0,1,g,column,side,fit)
            if(value>.76)candidates.push({midi:head.midi,centre:fit.centre,score:value-.06})
          }
        }
      }
    }
    for(const c of candidates.sort((a,b)=>b.score-a.score)){
      if(selected.some(n=>n.midi===c.midi||abs(n.centre-c.centre)<.33*g))continue
      selected.push(c)
    }
    return selected.map(c=>c.midi).sort((x,y)=>x-y)
  }

  function detect({pixels,width,height,systems}){
    const found=[]
    if(!pixels||pixels.length!==width*height||!Array.isArray(systems))return found
    for(const staff of systems){
      const g=staff.gap
      if(!Number.isFinite(g)||g<5||!Array.isArray(staff.notes))continue
      const notes=staff.notes.filter(n=>n.midi!=null&&Number.isFinite(n.x)&&Number.isFinite(n.y))
      if(notes.length<2)continue
      const column=slices(pixels,width,height,staff), matches=[],chords=[]
      for(let i=0;i<notes.length-1;i++)for(let j=i+1;j<min(notes.length,i+13);j++){
        const a=notes[i],b=notes[j]
        if(b.x-a.x>58*g)break
        const carry=j===i+1&&a.keys&&b.keys&&staff.bars?.some(x=>x>a.x&&x<b.x)
        if(j===i+1&&(heads(a).length>1||heads(b).length>1||carry)){
          const keys=chordTies(notes,i,g,column,carry)
          if(keys.length)chords.push({i,j,keys})
          if(keys.length||a.midi===b.midi)continue
        }
        // A tie traced over virtual splits of the same long note must
        // not also become a slur across the intervening chord changes.
        if(j>i+1&&a.midi===b.midi&&notes.slice(i+1,j).every(n=>
          n.heads?.some(h=>h.held&&h.midi===a.midi)))continue
        for(const side of [-1,1]){
          const score=arc(notes,i,j,g,column,side)
          if(score)matches.push({i,j,score,side})
        }
      }
      // A small portion of one long phrase can also appear curved. Avoid
      // reporting the same stroke as a succession of shorter connections.
      matches.sort((a,b)=>b.score-a.score+.04*((b.j-b.i)-(a.j-a.i)))
      const selected=[]
      for(const c of matches){
        if(selected.some(k=>(k.side===c.side&&k.i<c.j&&k.j>c.i)||(k.i===c.i&&k.j===c.j)))continue
        selected.push(c)
      }
      for(const {i,j,keys} of selected.concat(chords).sort((a,b)=>a.i-b.i)){
        const a=notes[i],b=notes[j]
        if(keys)found.push([a,b,keys])
        else if(a.keys||b.keys){
          const continuous=!Number.isFinite(a.at+a.dur-b.at)||abs(a.at+a.dur-b.at)<1e-6
          const tie=j===i+1&&a.midi===b.midi&&continuous
          found.push([a,b,tie?[a.midi]:[]])
        }else found.push([a,b])
      }
    }
    return found
  }
  root.EizyTies={detect}
  if(typeof module==='object')module.exports=root.EizyTies
})(globalThis)
