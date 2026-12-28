const test=require('node:test')
const assert=require('node:assert/strict')
const {stretch,tile}=require('../studio/salsa-time.js')
const rate=44100,tau=2*Math.PI

test('Silence, unity and short clips have exact lengths without modifying the input',()=>{
  assert.equal(globalThis.EizySalsaTime.stretch,stretch)
  assert.deepEqual(stretch(new Float32Array(),32),new Float32Array(32))
  assert.deepEqual(stretch(new Float32Array(1371),5027),new Float32Array(5027))
  for(const n of [1,7,43,83,216,999,1294,7801]){
    const x=Float32Array.from({length:n},(_,i)=>.2*Math.cos(tau*i/28))
    const original=x.slice()
    assert.deepEqual(stretch(x,n),x)
    for(const m of [0,1,2,6,111,n*3]){
      const y=stretch(x,m)
      assert.equal(y.length,m)
      assert.ok(y.every(Number.isFinite))
    }
    assert.deepEqual(x,original)
  }
})

test('Irregular percussion transients with overlapping decays keep their position and never double',()=>{
  const n=145986,x=new Float32Array(n)
  const strokes=[0,9103,18302,27527,46357,68542,73000,90198,104322,127503,136876]
  for(const at of strokes){
    for(let j=0;j<7000;j++){
      x[at+j]+=Math.exp(-j/2200)*(.29*Math.sin(tau*127*j/rate)+.05*Math.sin(tau*252.58*j/rate))
    }
    x[at]=.95
  }
  for(const ratio of [.2,.5,.73,.999,1,1.22,1.65,2,4]){
    const m=Math.round(n*ratio),y=stretch(x,m),found=[]
    assert.equal(y.length,m)
    for(let j=0;j<m;j++)if(y[j]>.7)found.push(j)
    assert.deepEqual(found,strokes.map(i=>Math.round(i*m/n)))
    assert.ok(y.every(Number.isFinite))
    for(const [j,i] of found.entries())assert.deepEqual(y.slice(i,i+64),x.slice(strokes[j],strokes[j]+64))
  }
})

test('A delayed start is not pulled back to the start of the loop',()=>{
  const x=new Float32Array(10000)
  x[420]=.7
  x[4000]=.8
  x[8600]=.9
  for(const ratio of [.5,2]){
    const y=stretch(x,ratio*x.length)
    const found=[]
    for(let i=0;i<y.length;i++)if(y[i]>.2)found.push(i)
    assert.deepEqual(found,[420,4000,8600].map(i=>i*ratio))
  }
})

test('Sustained tails retain pitch and energy while playing faster or slower',()=>{
  for(const f of [100,220,440,850]){
    const x=Float32Array.from({length:rate},(_,i)=>.5*Math.sin(tau*f*i/rate))
    for(const ratio of [.5,.75,1.3,2]){
      const y=stretch(x,x.length*ratio)
      let cycles=0,energy=0,block=0
      for(let j=0;j<y.length;j++){
        if(y[j]>=0&&y[j-1]<0)cycles++
        energy+=y[j]*y[j]
        block+=y[j]*y[j]
        if(j%882===881){
          assert.ok(block/882>.035,'No empty overlap blocks')
          block=0
        }
      }
      assert.ok(Math.abs(cycles-ratio*f)<=2,'Pitch remains within two periods')
      assert.ok(energy/y.length>.11&&energy/y.length<.14)
    }
  }
})

test('Fractional BPM clock adds to an existing track after a pickup with no drift or gaps',()=>{
  const beat=rate*60/137.25,beats=8,pickup=.5
  const cycle=new Float32Array(Math.round(beat*beats)).fill(.125)
  cycle[0]=1
  const out=new Float32Array(Math.round((pickup+beats*52+.35)*beat)).fill(.25)
  assert.equal(tile(out,cycle,beat,beats,pickup,.5),out)
  let k=0,next=Math.round(pickup*beat)
  for(let j=0;j<out.length;j++){
    if(j===next){
      assert.equal(out[j],.75)
      next=Math.round((pickup+(++k)*beats)*beat)
    }else if(out[j]!==(k===0 ? .25 : .3125))assert.fail('Gap or duplicate at '+j)
  }
  assert.equal(k,53)
  const before=out.slice()
  tile(out,cycle,beat,beats,pickup,0)
  assert.deepEqual(out,before)
})

test('The last cycle is truncated cleanly, invalid clocks cannot loop indefinitely',()=>{
  const x=Float32Array.of(.5,.25,.125,.5), y=new Float32Array(11)
  tile(y,x,2,2)
  assert.deepEqual([...y],[.5,.25,.125,.5,.5,.25,.125,.5,.5,.25,.125])
  assert.throws(()=>tile(y,x,0,2),RangeError)
  assert.throws(()=>tile(y,x,2,-1),RangeError)
  assert.throws(()=>stretch(x,Infinity),RangeError)
})
