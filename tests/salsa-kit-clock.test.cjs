const test=require('node:test')
const assert=require('node:assert/strict')
const salsa=require('../studio/salsa.js')
const audio=require('../studio/harmony-audio.js')

const rate=44100, pickup=.75
// One impulse at each loop boundary. Keep the actual lengths of the
// source takes so every tempo conversion uses the real stretch ratio.
const samples=new Map()
function impulse(meta){
  if(!samples.has(meta.id)){
    const x=new Float32Array(meta.frames)
    x[0]=1
    samples.set(meta.id,x)
  }
  return samples.get(meta.id)
}
function setup(id,kitRate){
  const state=salsa.clean({kit:{id},kitRate})
  salsa.choose(state,['kit','conga','bongo'])
  return state
}
function hits(x){
  const indices=[]
  for(let i=0;i<x.length;i++)if(x[i]!==0)indices.push(i)
  return indices
}
function expected(beat,beats,period){
  const indices=[]
  for(let at=pickup;at<beats;at+=period)indices.push(Math.round(at*beat))
  return indices
}
async function check(meta,bpm,pulse,kitRate,kitUnit){
  const state=setup(meta.id,kitRate),beat=rate*60/bpm
  const beats=pickup+Math.max(8,meta.beats*kitUnit)+.25
  const mix=new Float32Array(Math.round(beats*beat)),parts={}
  const before=structuredClone(state)
  await salsa.fill(mix,{pickup,beats},beat,state,undefined,impulse,parts,pulse)
  const tag=[meta.name,bpm,pulse,kitRate||'default'].join(' ')
  assert.deepEqual(hits(parts.kit),expected(beat,beats,meta.beats*kitUnit),tag)
  for(const key of ['conga','bongo']){
    assert.deepEqual(hits(parts[key]),expected(beat,beats,pulse==='eighth'?4:8),tag+' '+key)
  }
  assert.deepEqual(state,before)
}

test('All 22 kits and Brooklyn 03 keep the quarter-note clock at 90 and 100 BPM while the salsa layers can double',async()=>{
  assert.equal(salsa.bank.kit.length,23)
  for(const meta of salsa.bank.kit)for(const bpm of [90,100]){
    await check(meta,bpm,'quarter',undefined,1)
    await check(meta,bpm,'eighth','auto',1)
  }
})

test('Automatic half time on quarter notes starts at 150 percent of each native kit tempo',async()=>{
  for(const bpm of [84,97,115,120]){
    const meta=salsa.bank.kit.find(m=>m.bpm===bpm)
    await check(meta,bpm*1.5-.5,'quarter','auto',1)
    await check(meta,bpm*1.5,'quarter','auto',2)
    await check(meta,bpm*1.5,'eighth',undefined,1)
  }
})

test('Forced kit rates are relative to the selected pulse and survive sanitizing the mix',async()=>{
  const kit=salsa.bank.kit.find(m=>m.bpm===84)
  for(const pulse of ['quarter','eighth'])for(const choice of ['half','full']){
    const unit=pulse==='quarter'?1:.5
    assert.equal(salsa.clean(setup(kit.id,choice)).kitRate,choice)
    await check(kit,choice==='half'?90:145,pulse,choice,unit*(choice==='half'?2:1))
  }
})

test('The combined bus and the exported kit, conga and bongo share the exact pickup and loop samples',async()=>{
  const bpm=137,beat=rate*60/bpm,score={pickup,beats:pickup+33}
  const kit=salsa.bank.kit.find(m=>m.beats===16)
  for(const pulse of ['quarter','eighth']){
    const state=setup(kit.id),mix=new Float32Array(Math.round(score.beats*beat))
    await salsa.fill(mix,score,beat,state,undefined,impulse,null,pulse)
    await audio.levelKit(mix,async()=>{})
    const parts=await audio.salsaLayers(score,{bpm,pulse,salsa:state},mix.length,impulse)
    assert.deepEqual(hits(parts.kit),expected(beat,score.beats,16))
    for(let i=0;i<mix.length;i++){
      if(Math.abs(mix[i]-parts.kit[i]-parts.bongo[i]-parts.conga[i])>1e-6)
        assert.fail('Split tracks differ from the mix at sample '+i)
    }
  }
})
