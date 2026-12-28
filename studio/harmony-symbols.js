/* Map the printed symbols above each staff to the scanned melody.
   Input coordinates are bounding boxes in the cropped page's pixel space.
   This pass never invents a chord from a note, key or neighbouring symbol. */
;(function(root){
  'use strict'
  const {parseChord}=root.EizyHarmonyEngine || require('./harmony-engine.js')
  const {max,min,abs,round}=Math
  // SMuFL accidentals and chord signs, including reduced superscript variants.
  // https://www.w3.org/2021/03/smufl14/tables/chord-symbols.html
  function standard(s){
    return s.normalize('NFKC').replace(/[\u200b-\u200f\ufe0f\ufeff]/g,'')
      .replace(/[♯\ue262]/g,'#').replace(/[♭\ue260]/g,'b')
      .replace(/[♮\ue261]/g,'').replace(/[𝆩°\ue870\uf4d8]/gu,'°')
      .replace(/[Øø∅\ue871\uf4d7]/g,'ø').replace(/[\ue872\uf4d9]/g,'+')
      .replace(/[∆△Δ▲▵\ue873\uf4da]/g,'Δ')
      .replace(/[‐‑‒–—−\ue874\uf4db]/g,'-')
      .replace(/[\ue875\ue877\ue879]/g,'(').replace(/[\ue876\ue878\ue87a]/g,')')
      .replace(/[⁄∕\ue87b\ue87c]/g,'/')
  }
  function symbol(s){
    if(s.length>64)return null
    const value=s.replace(/^\(([^()]+)\)$/,'$1').replace(/^([A-G][b#]?)mi(?=\d|$)/,'$1m')
      .replace(/^([A-G][b#]?)ma(?=\d)/,'$1maj').replace(/([79]|\()-(5|9|13)/g,'$1b$2')
      .replace(/([79]|\()\+(5|9|11)/g,'$1#$2').replace(/([A-G][b#]?)7\+$/,'$1maj7')
      .replace(/maj/ig,'maj').replace(/dim/ig,'dim').replace(/sus/ig,'sus').replace(/alt/ig,'alt')
      .replace(/aug/ig,'aug').replace(/add/ig,'add')
    // Standalone lower-case letters are too ambiguous with lyrics.
    if(!/^(?:[A-G]|N\.?C\.?$)/.test(value))return null
    const c=parseChord(value)
    if(!c)return null
    if(c.root===null)return 'N.C.'
    const name=c.tonic+c.suffix+(c.slash?'/'+c.slash:'')
    return name.length<=48 && parseChord(name)?name:null
  }
  function fragments(items){
    const out=[]
    for(const item of items){
      const {text,x,y,w,h}=item||{}
      if(typeof text!=='string'||!text||text.length>1024||![x,y,w,h].every(Number.isFinite)||w<0||h<=0)continue
      // One text run can span several chord changes. Retain its whitespace
      // for estimating each word's origin. Reject complete prose runs.
      const run=standard(text)
      const words=Array.from(run.matchAll(/[^\s|‖]+/g))
      if(!words.length||words.some(([word])=>word.length>64||/[^A-Za-z\d.,#°øΔ+()/-]/.test(word)))continue
      if(words.some(([word])=>/[A-Za-z]{3,}/.test(word) &&
        !symbol(word)&&!(/^(?:maj|major|mi|min|minor|dim|aug|sus|alt|omit|add)/i.test(word))))continue
      for(const m of words){
        const t=m[0], a=x+w*m.index/run.length, b=a+w*t.length/run.length
        out.push({t,x:a,y,w:b-a,h,right:b,mid:y+h/2,optical:item.optical===true})
        if(out.length>=12000)return out
      }
    }
    return out
  }
  function lineSymbols(all,staff,previous){
    const {top,gap:g,left,right}=staff
    // Exclude material inside the stave, page headings, and words attached
    // to a previous staff. Smaller elevated extensions are allowed.
    const pieces=all.filter(o=>o.x>=left-1.6*g && o.x<right+g && o.mid<top+.1*g &&
      o.mid>=top-8*g && o.h<=3.6*g && o.h>=.25*g &&
      (!previous || o.mid>previous.top+5*previous.gap))
      .sort((a,b)=>a.x-b.x||a.y-b.y)
    const candidates=[]
    for(let i=0;i<pieces.length;i++){
      const a=pieces[i]
      if(!/^(?:\(?[A-GN])/.test(a.t)||a.y+a.h<top-6*g || a.h<.5*g)continue
      let joined=a.t, edge=a.right, match=symbol(joined), stop=i
      for(let j=i+1;j<min(i+20,pieces.length);j++){
        const p=pieces[j]
        if(p.x-edge>max(.7*g,a.h*.55))break
        if(abs(p.mid-a.mid)>max(1.25*g,a.h*.82))break
        if(p.t===pieces[j-1].t && abs(p.x-pieces[j-1].x)<.1*g)continue
        // A capital letter starts a new chord unless it is a slash bass
        // or belongs to the N.C. mark. Qualities can have capitals too.
        if(/^[A-GN]/.test(p.t) && !/^(?:DIM|AUG|ADD)/.test(p.t) &&
           !joined.endsWith('/') && !/^N\.?$/.test(joined))break
        joined+=p.t
        if(joined.length>64)break
        edge=max(edge,p.right)
        const name=symbol(joined)
        if(name){match=name;stop=j}
      }
      if(!match)continue
      if(/^[A-G]$/.test(match) && ((!a.optical && a.h>2.45*g) || a.mid<top-(a.optical?5.4:4.5)*g || a.x<left-.6*g))continue
      candidates.push({x:a.x,mid:a.mid,h:a.h,name:match})
      i=stop
    }
    // Prefer one coherent chord row over an alternate line or a rehearsal
    // mark. A symbol can genuinely stand alone over a single long note.
    const rows=[]
    for(const c of candidates){
      // Chord labels can be lifted locally to clear a beam or a high note.
      // Track the average baseline and require vertical overlap for large
      // fonts rather than anchoring the entire row to its first symbol.
      let row=rows.find(r=>abs(r.y-c.mid)<max(g*1.15,.62*min(r.h,c.h)))
      if(!row){row={y:c.mid,h:c.h,items:[],weight:0};rows.push(row)}
      if(abs((row.items.at(-1)?.x??-Infinity)-c.x)<g*.45)continue
      row.items.push(c)
      row.y+=(c.mid-row.y)/row.items.length
      row.h+=(c.h-row.h)/row.items.length
      row.weight+=c.name.length>1?1.15:1
    }
    const best=rows.sort((a,b)=>b.weight-a.weight||b.y-a.y)[0]
    if(!best)return []
    if(best.items.length===1 && /^[A-G]$/.test(best.items[0].name) &&
        best.items[0].x<staff.notes[0].x-3*g)return []
    return best.items
  }
  function locate(staff,nextAt,marks){
    const {gap:g,left,right}=staff
    // Include detected rests as timeline anchors, especially a change on
    // beat one when the vocalist enters later in the same measure.
    const notes=staff.events?.length?staff.events:staff.notes
    // Collapse double barlines. Timeline anchors come from the actual
    // attacks, so an anacrusis or a shorter system need not be four beats.
    const edges=[left]
    for(const x of (staff.bars||[]).filter(Number.isFinite).sort((a,b)=>a-b)){
      if(x>edges.at(-1)+g && x<right-g)edges.push(x)
    }
    edges.push(right)
    const events=[]
    for(let i=1;i<edges.length;i++){
      const l=edges[i-1],r=edges[i]
      const line=notes.filter(n=>n.x>=l && n.x<r)
      if(!line.length)continue
      const first=line[0],last=line.at(-1)
      const end=notes.find(n=>n.x>=r)?.at??nextAt
      const aligned=marks.filter(m=>(i===1||m.x>=l-.8*g) && (i===edges.length-1||m.x<r-.8*g))
      for(const m of aligned){
        const near=line.reduce((a,b)=>abs(b.x-m.x)<abs(a.x-m.x)?b:a)
        let at=near.at
        const measure=staff.measures?.find(m=>m.left<=near.x&&near.x<m.right)
        // Chord origins can be inset a staff space or two from the
        // first head over grace-sized notes. Keep genuine pickups intact.
        const opening=measure && abs(m.x-first.x)<2.5*g &&
          (m.x<=first.x+g || near.at-measure.at<.25)
        if(opening)at=measure.at
        else if(m.x>first.x && abs(m.x-near.x)>1.6*g){
          // A change can also happen in the middle of a held note.
          // Interpolate only in that space, quantized to an eighth note.
          const prev=line.findLast(n=>n.x<=m.x)||first
          const next=line.find(n=>n.x>m.x)
          const stop=next?.at??min(end,last.at+last.dur)
          const span=stop-prev.at
          if(span>=1.5){
            const dx=(next?.x??r)-prev.x
            const interpolated=prev.at+round(2*span*(m.x-prev.x)/dx)/2
            at=min(interpolated,stop-(next?0:.5))
          }
        }
        // Tiny timing errors accumulate in crowded measures. A printed
        // change almost on a pulse belongs on that pulse. Eighths and
        // sixteenths stay untouched, as do unmetered passages.
        if(measure){
          const pulse=measure.at+round(at-measure.at)
          if(abs(at-pulse)<.1 && pulse<measure.at+measure.dur)at=pulse
        }
        events.push({name:m.name,at})
      }
    }
    return events
  }
  function fromText(items,scan){
    const systems=scan?.scan?.systems
    if(!Array.isArray(items)||!Array.isArray(systems)||!Number.isFinite(scan.beats)||scan.beats<=0)return []
    const all=fragments(items), result=[]
    for(const [i,staff] of systems.entries()){
      if(!staff?.notes?.length || !(staff.right>staff.left) || !(staff.gap>0))continue
      const marks=lineSymbols(all,staff,systems[i-1])
      const nextAt=systems[i+1]?.events?.[0]?.at??systems[i+1]?.notes?.[0]?.at??scan.beats
      for(const event of locate(staff,nextAt,marks)){
        if(!Number.isFinite(event.at)||event.at<0||event.at>=scan.beats)continue
        if(result.length && event.at<=result.at(-1).at)continue
        result.push(event)
      }
    }
    return result.map((e,i)=>({...e,dur:(result[i+1]?.at??scan.beats)-e.at}))
  }
  root.EizySymbols={fromText}
  if(typeof module==='object')module.exports=root.EizySymbols
})(globalThis)
