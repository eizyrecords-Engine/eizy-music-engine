const {test}=require('node:test')
const assert=require('node:assert/strict')
require('../studio/harmony-import.js')
const {analyze}=require('../studio/harmony-scan.js')

// Self-contained graphic exercises. Flag outlines are column runs from
// Bravura (OFL, distributed with the studio), independent of the scanner's
// coarse profiles. All coordinates below are in staff spaces.
function exercise(notes,{rows=1,bar=0}={}){
  const g=16,width=36*g,height=(12*rows+3)*g
  const data=new Uint8ClampedArray(width*height*4).fill(255)
  const ink=(x,y)=>{
    const i=(Math.round(y*g)*width+Math.round(x*g))*4
    data[i]=data[i+1]=data[i+2]=0
  }
  const flags={
    1:[[0,16],[1,17],[5,18],[8,19],[10,20],[12,21],[14,22],[16,24],[18,25],[19,27],[21,29],[23,31],[25,34],[27,44],[30,44],[35,44]],
    2:[[0,25],[1,25],[5,14,17,26],[6,14,19,26],[8,14,20,26],[8,14,21,27],[9,15,22,27],[10,15,23,28],[11,16,25,29],[12,17,26,30],[13,18,27,32],[14,19,28,33],[16,21,29,35],[17,23,29,38],[18,44],[20,32,36,44],[24,27,39,44]]
  }
  for(let r=0;r<rows;r++){
    const top=5+r*12
    for(let line=0;line<=4;line++)for(let i=g;i<=35*g;i++)for(const dy of [0,1])
      ink(i/g,top+line+dy/g)
    for(const x of [1,bar,35])if(x)for(let j=0;j<=4*g;j++)ink(x,top+j/g)
    for(const {x,ys,flag} of notes){
      const up=Math.max(...ys)+Math.min(...ys)>4
      const sx=x+(up?.5:-.5)
      const head=up?Math.max(...ys):Math.min(...ys)
      const tip=up?Math.min(...ys)-3.5:Math.max(...ys)+3.5
      for(let j=Math.min(head,tip)*g;j<=Math.max(head,tip)*g;j++){
        ink(sx,top+j/g);ink(sx+1/g,top+j/g)
      }
      for(const cy of ys)for(let i=-10;i<=10;i++)for(let j=-10;j<=10;j++){
        const a=i/g,b=j/g
        if((a/.59)**2+((b+.25*a)/.49)**2<1)ink(x+a,top+cy+b)
      }
      if(flag)flags[flag].forEach((runs,i)=>{
        for(let k=0;k<runs.length;k+=2)for(let j=runs[k];j<runs[k+1];j++)ink(sx+i/g,top+tip+j/g)
      })
    }
  }
  return {width,height,data}
}
test('Preserves middle notes of stacked thirds on shared up and down stems',()=>{
  const s=analyze(exercise([{x:6,ys:[4,3,2]},{x:15,ys:[0,1,2]},{x:22,ys:[3.5,2.5,1.5,.5]}]))
  assert.deepEqual(s.scan.events.map(n=>n.keys),[[64,67,71],[71,74,77],[65,69,72,76]])
  assert.deepEqual(s.scan.events.map(n=>n.dur),[1,1,1])
})
test('Distinguishes isolated single and double hooks across staff lines',()=>{
  const s=analyze(exercise([1,2,1,2].map((flag,i)=>({x:5+i*7,ys:[4-i*.5],flag}))))
  assert.deepEqual(s.notes.map(n=>n.dur),[.5,.25,.5,.25])
})
test('Uses PDF clefs and time signature to align both hands and count a pickup only once',()=>{
  const sheet=exercise([6,14,21,27].map(x=>({x,ys:[3]})),{bar:10,rows:2})
  const result=analyze(sheet,'Prueba','auto',{initialMeter:'3/4',clefs:(staff,i)=>i?'bass':'treble'})
  assert.equal(result.meter,'3/4')
  assert.equal(result.scan.paired,1)
  assert.equal(result.pickup,1)
  assert.equal(result.beats,4)
  assert.deepEqual(result.scan.lower.map(n=>n.midi),[47,47,47,47])
  assert.deepEqual(result.scan.events.map(n=>n.midi),[67,67,67,67])
  assert.deepEqual(result.scan.systems[0].measures.map(m=>m.at),[0,1])
})

test('A complementary final measure is never padded with an invented extra beat',()=>{
  const img=exercise([5,14,23,30].map(x=>({x,ys:[3]})),{bar:9})
  const result=analyze(img,'Anacrusa','auto',{initialMeter:'4/4'})
  assert.equal(result.pickup,1)
  assert.equal(result.beats,4)
  assert.deepEqual(result.scan.events.map(n=>n.at),[0,1,2,3])
  assert.deepEqual(result.scan.systems[0].measures.map(m=>m.dur),[1,3])
})
