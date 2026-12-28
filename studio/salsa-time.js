// Local, mono, 44.1 kHz. Keep each strike intact and change the length
// of the sound between strikes. No playback-rate or tuning changes.
;(function(root){
  'use strict'

  // Look for a rise in either broad-band energy or in high frequencies.
  // The latter catches a stick over the decay of a low drum. Work on a
  // roughly 1 ms grid and refine the rising edge on the original samples.
  function onsets(x){
    const hop=48, count=Math.ceil(x.length/hop)
    const candidates=[]
    const strength=new Float32Array(count), positions=new Int32Array(count)
    for(let high=0;high<2;high++){
      const env=new Float32Array(count)
      let peak=0
      for(let j=0;j<count;j++){
        const start=j*hop, end=Math.min(x.length,start+hop)
        let energy=0
        for(let i=start;i<end;i++){
          const v=high&&i?x[i]-x[i-1]:x[i]
          energy+=v*v
        }
        const rms=Math.sqrt(energy/hop)
        env[j]=rms
        if(rms>peak)peak=rms
      }
      if(!peak)continue
      let sum=0
      for(let j=0;j<count;j++){
        if(j>0)sum+=env[j-1]
        if(j>15)sum-=env[j-16]
        const before=sum/Math.max(1,Math.min(j,15))
        const now=env[j], next=env[j+1]||0
        const rise=.65*now+.35*next
        if(now<.008*peak||rise<1.96*before+.012*peak)continue
        const weight=(rise-1.5*before)/Math.sqrt(peak*(.025*peak+before))
        if(weight<=strength[j])continue
        const stop=Math.min(x.length,(j+2)*hop)
        const threshold=Math.max(.07*rise,before*2.2)
        let pos=j*hop
        while(pos>0&&pos>(j-3)*hop&&env[Math.floor((pos-1)/hop)]>.11*rise)pos-=hop
        while(pos<stop && Math.abs(high&&pos?x[pos]-x[pos-1]:x[pos])<threshold)pos++
        positions[j]=pos<stop?pos:j*hop
        strength[j]=weight
      }
    }
    for(let j=1;j<count;j++){
      if(strength[j]>strength[j-1] && strength[j]>=(strength[j+1]||0))candidates.push(j)
    }
    candidates.sort((i,j)=>strength[j]-strength[i])
    const blocked=new Uint8Array(count), cuts=[0]
    // Preserve an intentional short rest before the first strike as well.
    let first=0
    while(first<x.length&&Math.abs(x[first])<1e-6)first++
    if(first>0&&first<1100&&first<x.length){
      cuts.push(first)
      blocked.fill(1,0,Math.floor(first/hop)+31)
    }
    for(const j of candidates){
      const pos=positions[j]
      if(blocked[j]||pos<1100||x.length-pos<480)continue
      cuts.push(pos)
      blocked.fill(1,Math.max(0,j-30),j+31)
    }
    cuts.sort((a,b)=>a-b)
    cuts.push(x.length)
    return cuts
  }

  // A small, bounded search matches the phase and level already present
  // in the overlap. Refine the best coarse candidate at sample resolution.
  function match(x,y,at,target,lo,hi,overlap){
    const first=Math.max(lo,target-454), last=Math.min(hi,target+454)
    let best=target, quality=-Infinity
    function search(a,b,step,stride){
      let power=0
      for(let i=0;i<overlap;i+=stride)power+=y[at+i]*y[at+i]
      if(power<1e-15)return
      for(let pos=a;pos<=b;pos+=step){
        let dot=0,norm=power
        for(let i=0;i<overlap;i+=stride){
          const v=x[pos+i]
          dot+=y[at+i]*v
          norm+=v*v
        }
        const value=2*dot/norm-.00012*Math.abs(pos-target)
        if(value>quality){quality=value;best=pos}
      }
    }
    search(first,last,8,8)
    const coarse=best
    quality=-Infinity
    search(Math.max(first,coarse-7),Math.min(last,coarse+7),1,3)
    return best
  }

  // In a noisy tail complementary linear gains lose 3 dB at the seam.
  // A bounded correlation correction compensates without boosting a
  // coherent wave or turning a quiet gap into an audible attack.
  function blend(x,y,start,at,n){
    let sum=1e-16,dot=0
    for(let i=0;i<n;i+=3){
      const a=x[start+i],b=y[at+i]
      sum+=a*a+b*b
      dot+=a*b
    }
    const loss=1-Math.max(0,Math.min(1,2*dot/sum))
    for(let i=0;i<n;i++){
      const t=(i+1)/n, w=t*t*(3-2*t)
      const gain=1+1.6*loss*w*(1-w)
      y[at+i]=((1-w)*y[at+i]+w*x[start+i])*gain
    }
  }

  function interval(x,y,a,b,A,B){
    const n=b-a,m=B-A
    if(m<=0)return
    if(n===m){y.set(x.subarray(a,b),A);return}
    // Keep at least the opening attack, then constrain the search to
    // the rest of this interval so neither adjacent hit can be repeated.
    const onset=Math.min(900,Math.floor(n*.48),Math.floor(m*.6))
    const hop=Math.min(576,Math.floor((n-onset)/3),Math.floor((m-onset)/3))
    if(hop<4){
      for(let j=0;j<m;j++)y[A+j]=x[a+Math.min(n-1,j)]
      return
    }
    let at=A+onset
    y.set(x.subarray(a,a+onset+hop),A)
    while(B-at>2*hop){
      const lo=a+onset, hi=b-2*hop
      const target=Math.max(lo,Math.min(hi,Math.round(lo+(at-A-onset)*(n-onset)/(m-onset))))
      const start=match(x,y,at,target,lo,hi,hop)
      blend(x,y,start,at,hop)
      y.set(x.subarray(start+hop,start+2*hop),at+hop)
      at+=hop
    }
    // Rejoin the source before the next transient. This also preserves
    // the original samples on both sides of the circular loop boundary.
    const start=b-(B-at)
    blend(x,y,start,at,hop)
    y.set(x.subarray(start+hop,b),at+hop)
  }

  function stretch(x,length){
    length=Math.round(length)
    if(!Number.isSafeInteger(length)||length<0)throw RangeError('Duración del loop no válida.')
    if(length===x.length)return x.slice()
    const y=new Float32Array(length)
    if(!length||!x.length)return y
    const cuts=onsets(x), ratio=length/x.length
    for(let i=1;i<cuts.length;i++){
      const a=cuts[i-1],b=cuts[i]
      interval(x,y,a,b,Math.round(a*ratio),Math.round(b*ratio))
    }
    return y
  }

  function tile(out,cycle,beatSamples,beats,pickup=0,gain=1){
    if(!cycle.length||!gain)return out
    if(![beatSamples,beats,pickup,gain].every(Number.isFinite)||
       beatSamples<=0||beats<=0||beatSamples*beats<1||pickup<0)
      throw RangeError('Revisa el tempo del loop.')
    // Derive every start from the downbeat. The rounded spans can differ
    // by one sample, which is absorbed at the end, never at the attack.
    let at=Math.round(pickup*beatSamples)
    for(let k=1;at<out.length;k++){
      const end=Math.min(out.length,Math.round((pickup+k*beats)*beatSamples))
      const n=Math.min(end-at,cycle.length)
      for(let i=0;i<n;i++)out[at+i]+=cycle[i]*gain
      for(let i=at+n;i<end;i++)out[i]+=cycle[cycle.length-1]*gain
      at=end
    }
    return out
  }

  root.EizySalsaTime={stretch,tile}
  if(typeof module==='object')module.exports=root.EizySalsaTime
})(globalThis)
