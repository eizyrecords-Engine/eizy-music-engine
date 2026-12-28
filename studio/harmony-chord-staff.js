/* A chord-only bass staff has its own symbols, but follows the timing of
   the melody above it. All coordinates are in the same PDF viewport. */
;(function(root){
  'use strict'
  const {parseChord}=root.EizyHarmonyEngine||require('./harmony-engine.js')
  const valid=box=>box && [box.x,box.y,box.w,box.h].every(Number.isFinite) && box.h>0 && box.w>=0
  const textOf=s=>s.normalize('NFKC').replace(/[\ue260\uf062♭]/g,'b').replace(/[\ue262\uf023♯]/g,'#')
    .replace(/[\ue261\uf06e♮]/g,'').replace(/[\ue870\uf4d8]/g,'°').replace(/[\ue871\uf4d7]/g,'ø')
    .replace(/[\ue872\uf4d9]/g,'+').replace(/[\ue873\uf4da]/g,'Δ').replace(/[\ue874\uf4db]/g,'-')
    .replace(/[\ue875\ue877\ue879]/g,'(').replace(/[\ue876\ue878\ue87a]/g,')')
    .replace(/[⁄∕\ue87b\ue87c]/g,'/').replace(/[\u200b-\u200f\ufeff]/g,'')

  // Legacy scores often use separate monochrome image masks for the
  // accidental and the simile. Ignore the clef, ledger lines and repeat dots.
  function imageMark(box,top,g){
    const w=box.w/g,h=box.h/g,mid=(box.y+box.h/2-top)/g
    if(Math.abs(mid-2)<.45 && h>1.72 && h<2.34 && w>2.18 && w<3.9)
      return w/h>1.46?'%%':'%'
    if(mid<1.55||mid>2.93||w<1.06||w>1.64||h<3.55||h>4.9||w/h<.269||w/h>.37)return ''
    return h>4.27?'#':'b'
  }

  function chords(tokens,g){
    const out=[]
    tokens.sort((a,b)=>a.x-b.x)
    for(let i=0;i<tokens.length;i++){
      const root=tokens[i]
      if(!/^\(?[A-GN]/.test(root.s) || root.h<1.1*g)continue
      let joined='',right=root.x,chosen=null
      for(let k=i;k<Math.min(i+18,tokens.length);k++){
        const part=tokens[k]
        if(part.x-right>Math.max(.9*g,.42*root.h))break
        if(k>i && /^[A-GN]/.test(part.s) && !/^(?:add|aug|dim|dom)/i.test(part.s) &&
            !joined.endsWith('/') && !/^N\.?$/.test(joined))break
        if(part.image){
          const tension=/[\d(,]$/.test(joined) && /^\d/.test(tokens[k+1]?.s||'')
          if((!/[A-G]$/.test(joined) && !tension) || part.x-right<-.5*g || part.x-right>.74*g)break
        }
        joined+=part.s
        right=Math.max(right,part.x+part.w)
        const c=parseChord(joined)
        if(!c)continue
        const name=c.root==null?'N.C.':c.tonic+c.suffix+(c.slash?'/'+c.slash:'')
        if(name.length<=48)chosen={name,stop:k}
      }
      if(!chosen)continue
      if(!out.length || root.x-out.at(-1).x>.55*g)out.push({x:root.x,name:chosen.name})
      i=chosen.stop
    }
    return out
  }

  function read(staff,boxes,images,measures){
    const {top,gap:g,left,right}=staff||{}
    if(![top,g,left,right].every(Number.isFinite)||g<=0||right<=left||!Array.isArray(measures))return []
    const bars=measures.filter(b=>b && [b.left,b.right,b.at,b.dur].every(Number.isFinite) &&
      b.dur>0 && b.right>b.left).map(b=>({...b,tokens:[]}))
    if(!bars.length)return []
    function put(s,x,w,h,image=false){
      if(x<left-g||x>right+g)return
      if(/^(?:%%|\ue501|\u{1d10f})$/u.test(s)){
        const idx=bars.findIndex((b,j)=>j>0 && Math.abs(b.left-x-w/2)<1.5*g)
        if(idx>0)bars[idx-1].repeatBars=bars[idx].repeatBars=2
        return
      }
      if(/^(?:%|\ue500|\u{1d10e})$/u.test(s)){
        const bar=bars.find(b=>b.left<=x+w/2 && x+w/2<b.right)
        if(bar)bar.repeatBars=1
        return
      }
      const bar=bars.find(b=>x>=b.left-.3*g && x<b.right-.3*g)
      if(bar && bar.tokens.length<512)bar.tokens.push({s,x,w,h,image})
    }
    for(const b of boxes||[]){
      if(!valid(b)||typeof b.text!=='string'||b.text.length>512)continue
      const mid=(b.y+b.h/2-top)/g
      if(mid<-.12||mid>4.05||b.h<.55*g||b.h>5.3*g)continue
      const run=textOf(b.text)
      for(const m of run.matchAll(/[^\s|‖]+/g)){
        const token=m[0]
        if(token.length>64)continue
        put(token,b.x+b.w*m.index/run.length,b.w*token.length/run.length,b.h)
      }
    }
    for(const b of images||[]){
      if(!valid(b))continue
      const mark=imageMark(b,top,g)
      if(mark)put(mark,b.x,b.w,b.h,true)
    }
    const result=[]
    for(const b of bars){
      const names=chords(b.tokens,g)
      if(!names.length && b.repeatBars)result.push({at:b.at,repeatBars:b.repeatBars})
      // Use the first chord as the horizontal origin. The clef, key and
      // signatures can occupy much of the first measure of a system.
      for(const [i,n] of names.entries()){
        const first=names[0].x
        const fraction=(n.x-first)/(b.right-first)
        const count=names.length
        const pulse=b.dur>=3?1:.5
        const beat=Math.abs(fraction-i/count)<.14?b.dur*i/count:Math.round(fraction*b.dur/pulse)*pulse
        const at=b.at+beat
        if(beat>=0 && beat<b.dur && (!result.length || at>result.at(-1).at))result.push({at,name:n.name})
      }
    }
    return result
  }
  root.EizyChordStaff={read}
  if(typeof module==='object')module.exports=root.EizyChordStaff
})(globalThis)
