/* Independent interval features. No melody, note names, scores or personal
   identifiers are stored in this ranking model. Only ranks legal candidates. */
;(function(root){
  'use strict'
  const trained = /*FIT*/[1.73054,-0.24339,-1.57721,-0.77263,-1.15289,0.4601,-0.70684,0.2424,-0.66414,-1.20385,-0.38669,0.40877,-0.34812,-1.66583,0.55787]/*END*/
  const limit = n => Math.max(-1,Math.min(1,n))
  function features(v,b,m,last=[]){
    const top=v.at(-1), span=top-v[0], n=v.length
    let crowded=0, fourths=0, space=0, motion=0, shared=0
    for(let i=0;i<n;i++){
      const gap=v[i]-v[i-1]
      if(gap<3) crowded++
      if(gap===5) fourths++
      if(gap>5) space++
      if(last.length){
        let nearest=12
        for(let k=0;k<last.length;k++) nearest=Math.min(nearest,Math.abs(last[k]-v[i]))
        motion+=nearest; if(!nearest) shared++
      }
    }
    return [1,limit((n-3)/2),limit((span-10)/8),Math.min(1,Math.abs(span-11)/10),
      Math.min(1,Math.abs((v[0]+top)/2-59)/12),limit((v[0]-b-12)/10), Math.min(1,Math.abs(v[0]-b-13)/12),
      m==null?0:limit((m-top-5)/10),m==null?0:Math.min(1,Math.abs(m-top-6)/10),m!=null&&top>=m?1:0,
      crowded/n,fourths/n,space/n,Math.min(1,motion/n/5),shared/n]
  }
  function ranker(profile={}){
    const coeff=trained.map((w,i)=> w + (Number.isFinite(profile.delta?.[i]) ? 4*limit(profile.delta[i]) : 0))
    return {rank(v,b,m,last){
      if (!v.length) return 0
      const x=features(v,b,m,last)
      let a=0
      for(let i=0;i<coeff.length;i++) a+=coeff[i]*x[i]
      return Math.tanh(a*.48)
    }}
  }
  function train(profile,v,b,m,last,sign){
    if(!v.length || ![1,-1].includes(sign)) return profile
    const x=features(v,b,m,last)
    // Online logistic update with bounded coefficients. The original training
    // weights never change. A user reset removes only the personal residual.
    const predicted = ranker(profile).rank(v,b,m,last)
    const step = sign*(1-sign*predicted)*.19
    const delta=x.map((value,i)=>i===0 ? 0 : limit((profile.delta?.[i]||0)*.993 + step*value))
    return {delta, count:(profile.count||0)+1}
  }
  root.EizyModel={features,ranker,train}
  if(typeof module!=='undefined') module.exports=root.EizyModel
})(globalThis)
