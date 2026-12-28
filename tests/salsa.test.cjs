const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const salsa = require('../studio/salsa.js')

const pack = process.env.EIZY_SALSA_DIR
const pulse = 44100 * 60 / 145
const patterns = {
  son23: [1, 2, 4, 5.5, 7], son32: [0, 1.5, 3, 5, 6],
  rumba23: [1, 2, 4, 5.5, 7.5], rumba32: [0, 1.5, 3.5, 5, 6]
}
function select(keys, pattern = 'original') {
  const state = salsa.clean({pattern})
  salsa.choose(state, keys)
  return state
}
// Use synthetic impulses as decoded samples. No browser, network or codec.
async function draw(state, score, fetchAudio, beat = pulse) {
  const out = new Float32Array(Math.round(score.beats * beat))
  const seen = []
  const rendered = await salsa.fill(out, score, beat, state, undefined, async meta => {
    seen.push(meta.id)
    return fetchAudio(meta)
  })
  assert.equal(rendered, out)
  return {out, seen}
}
function hits(out) {
  const positions = []
  for (let i=0; i<out.length; i++) if (out[i] !== 0) positions.push(i)
  return positions
}
function impulse(meta) {
  const samples = new Float32Array(meta.frames)
  samples[0] = 1
  return samples
}

test('The catalog describes 73 unique takes with accurate clocks, without requiring audio', () => {
  const all = Object.values(salsa.bank).flat()
  assert.equal(all.length, 73)
  assert.equal(new Set(all.map(x=>x.id)).size, 73)
  for (const {frames, beats, bpm, id} of all) {
    assert.ok(Number.isInteger(frames) && frames > 0)
    if (beats) assert.ok(Math.abs(44100 * 60 * beats / frames - bpm) < .11)
    else assert.ok([168, 185, 186].includes(id))
  }
})

test('The optional local pack has the correct gapless sample lengths', {skip: !pack}, () => {
  const all = Object.values(salsa.bank).flat()
  for (const meta of all) {
    const raw = fs.readFileSync(path.join(pack, 'salsa-'+meta.id+'.mp3'))
    // MPEG-1 Layer III, no CRC, 44.1 kHz mono. A 17-byte side-information
    // section follows the four-byte header, before the Xing gapless tag.
    const xing = Math.max(raw.indexOf('Xing'), raw.indexOf('Info'))
    assert.ok(xing >= 21, meta.name)
    const start = xing - 21
    assert.equal(raw.readUInt16BE(start), 0xfffb, meta.name)
    assert.equal(raw[start+2] & 12, 0, meta.name)
    assert.equal(raw[start+3] >> 6, 3, meta.name)
    assert.equal(raw.readUInt32BE(xing+4), 15, meta.name)
    assert.equal(raw.readUInt32BE(xing+12), raw.length-start, meta.name)
    const delayPadding = raw.readUIntBE(xing+120+21, 3)
    const frames = 1152*raw.readUInt32BE(xing+8) - (delayPadding>>12) - (delayPadding&4095)
    assert.equal(frames, meta.frames, meta.name)
    if (meta.beats) assert.ok(Math.abs(44100*60*meta.beats/frames-meta.bpm) < .11, meta.name)
    else assert.ok([168,185,186].includes(meta.id))
  }
})

test('All six salsa mixes play alone at their native tempo. Only the first three carry clave', async () => {
  const original=salsa.bank.mix.filter(m=>m.bpm===145)
  assert.deepEqual(original.map(m=>m.id), [157,158,159,160,161,162])
  for (const {id, beats, bpm, frames} of original) {
    assert.deepEqual([beats,bpm,frames], [8,145,145986])
    const state = salsa.clean({mix:{id}, clave:{on:true}, pattern:'rumba32'})
    assert.equal(salsa.clave(state), id<=159 ? 'son23' : '')
    const {seen,out} = await draw(state, {beats:16}, impulse)
    assert.deepEqual(seen, [id])
    assert.deepEqual(hits(out), [0,frames])
  }
})

test('Presets and manual switches keep the mixed and individual percussion mutually exclusive', () => {
  const state = salsa.clean()
  assert.deepEqual(salsa.enabled(state), ['mix'])
  const presets = {
    combo:['mix','kit'], stems:['bongo','conga','guiro','maraca','clave'],
    kit:['kit'], clave:['clave'], mix:['mix']
  }
  for (const [name, keys] of Object.entries(presets)) {
    salsa.choose(state,salsa.presets[name])
    assert.deepEqual(salsa.enabled(state).sort(), keys.sort())
  }
  salsa.toggle(state,'kit',true)
  salsa.toggle(state,'kick',true)
  for (const key of ['bongo','conga','bell','guiro','maraca','clave','cabasa','guira']) {
    salsa.toggle(state,key,true)
    assert.deepEqual(salsa.enabled(state).sort(), ['kit','kick',key].sort())
    salsa.toggle(state,'mix',true)
    assert.deepEqual(salsa.enabled(state).sort(), ['kick','kit','mix'])
  }
  assert.deepEqual(salsa.clean(state), state)
})

test('A restored project validates take IDs, levels, pattern and silent channels before loading audio', async () => {
  const state = salsa.clean({pattern:'constructor', mix:{on:false},
    clave:{on:true,id:168}, kit:{on:true,id:185,level:210}, kick:{on:true,level:-3}})
  assert.equal(state.pattern,'original')
  assert.equal(state.clave.id,21)
  assert.equal(state.kit.id,78)
  assert.equal(state.kit.level,150)
  assert.equal(state.kick.level,0)
  salsa.toggle(state,'kit',false)
  const {seen,out} = await draw(state, {beats:8}, impulse)
  assert.deepEqual(seen,[21])
  assert.deepEqual(hits(out),[0])
})

test('The original clave keeps its second hit. A custom pattern cuts only the first hit and fades its tail', async () => {
  for (const id of [21,22]) {
    const state = select(['clave'])
    state.clave.id = id
    const audio = new Float32Array(145986)
    const first = Math.round(audio.length/8)-40
    audio[first-1] = audio[first] = audio[first+14993] = audio[first+14994] = audio[first+18248] = 1
    audio[first+14993-256] = 1
    const original = await draw(state,{beats:8},()=>audio)
    assert.deepEqual(hits(original.out),hits(audio))
    state.pattern='son32'
    const {seen,out} = await draw(state,{beats:8},()=>audio)
    assert.deepEqual(seen,[id])
    assert.deepEqual(hits(out),patterns.son32.flatMap(p=>{
      const attack = Math.round(p*pulse)
      return [attack,attack+14993-256]
    }))
    assert.ok(Math.abs(out[14993-256]/out[0]-.5)<1e-5)
    assert.equal(audio[first+14993],1)
  }
})

test('Son and rumba in both directions repeat after a pickup, stop at the boundary and match MIDI', async () => {
  const score = {pickup:.75,beats:12.75}
  const beat = 44100*60/117
  for (const [pattern,positions] of Object.entries(patterns)) {
    const state = select(['clave'],pattern)
    state.clave.id = 168
    const expected = [0,8].flatMap(start=>positions.map(p=>score.pickup+start+p)).filter(p=>p<score.beats)
    const {out,seen} = await draw(state,score,impulse,beat)
    assert.deepEqual(seen,[168])
    assert.equal(salsa.clave(state), pattern)
    assert.deepEqual(hits(out),expected.map(p=>Math.round(p*beat)))
    assert.deepEqual(salsa.midi(score,state).map(n=>[n.at,n.midi]), expected.map(at=>[at,75]))
  }
})

test('Both kick takes use the same offbeats. A level change scales the same audio without shifting it', async () => {
  const state = select(['kick'])
  const score = {beats:11.5,pickup:1}
  const positions = [1,3.5,5,7.5,9]
  for (const id of [185,186]) {
    state.kick.id = id
    state.kick.level = 100
    const full = await draw(state,score,impulse)
    assert.deepEqual(full.seen,[id])
    assert.deepEqual(hits(full.out),positions.map(p=>Math.round(p*pulse)))
    state.kick.level = 50
    const half = await draw(state,score,impulse)
    for (const i of hits(full.out)) assert.equal(half.out[i],full.out[i]/2)
    assert.deepEqual(salsa.midi(score,state).map(n=>[n.at,n.midi]), positions.map(at=>[at,36]))
  }
})

test('A 3–2 swaps the two bars of each salsa stem once, keeping the pickup and original samples intact', async () => {
  const score = {beats:16.5,pickup:.5}
  const start = Math.round(score.pickup*pulse)
  const samples = new Float32Array(145986)
  samples[0] = 1
  samples[72993] = -.25
  const audio = meta=>meta.id===168 ? new Float32Array(meta.frames) : samples
  for (const key of ['bongo','conga','guiro','maraca','bell']) {
    const state = select([key,'clave'],'son23')
    state.clave.id = 168
    const normal = await draw(state,score,audio)
    state.pattern = 'rumba32'
    const flipped = await draw(state,score,audio)
    assert.deepEqual(hits(flipped.out),[0,1,2,3].map(i=>start+i*72993))
    assert.ok(normal.out[start]>0)
    assert.equal(flipped.out[start],normal.out[start+72993])
    assert.equal(flipped.out[start+72993],normal.out[start])
    assert.equal(flipped.out[start+145986],flipped.out[start])
    assert.equal(samples[0],1)
    assert.equal(samples[72993],-.25)
  }
})

test('MIDI exports only enabled programmed kick and clave, without inventing transcriptions for loops', () => {
  const score = {beats:8}
  const state = select(['mix','kit'])
  assert.deepEqual(salsa.midi(score,state),[])
  salsa.choose(state,['conga','kit','kick','clave'])
  const notes = salsa.midi(score,state)
  assert.deepEqual(notes.map(n=>[n.at,n.midi]),[
    [0,36],[1,75],[2,75],[2.5,36],[4,36],[4,75],[5.5,75],[6.5,36],[7,75]
  ])
  assert.ok(notes.every(n=>n.velocity>0 && n.dur>0))
  state.clave.level=0
  assert.ok(salsa.midi(score,state).every(n=>n.midi===36))
})

test('Separated Salsa layers exactly reproduce the limited percussion bus at changed tempo',async()=>{
  const audio=require('../studio/harmony-audio.js')
  const state=select(['conga','bongo','clave','kick'],'rumba32')
  const tempo=120, beat=44100*60/tempo
  const score={beats:16.5,pickup:.5}
  const mix=new Float32Array(Math.round(score.beats*beat))
  const decoded=new Map()
  async function take(meta){
    if(!decoded.has(meta.id)){
      const x=new Float32Array(meta.frames)
      x[1]=.99;x[2]=.94;x[Math.floor(meta.frames/2)]=.95
      x[Math.round(meta.frames/8)]=.85
      decoded.set(meta.id,x)
    }
    return decoded.get(meta.id)
  }
  await salsa.fill(mix,score,beat,state,async()=>{},take)
  assert.ok(mix.some(v=>v>.3))
  await audio.levelKit(mix,async()=>{})
  const parts=await audio.salsaLayers(score,{salsa:state,bpm:tempo},mix.length,take)
  assert.deepEqual(Object.keys(parts).sort(),['bongo','clave','conga','kick'])
  const sum=new Float32Array(mix.length)
  for(const part of Object.values(parts))for(let i=0;i<sum.length;i++)sum[i]+=part[i]
  assert.ok(sum.every((v,i)=>Math.abs(v-mix[i])<.000001))
  await assert.rejects(salsa.fill(mix,score,0,state,undefined,take),RangeError)
})

test('Integrated percussion keeps both clave directions interactive without a sample pack', async () => {
  const audio = require('../studio/harmony-audio.js')
  const score = {pickup:0, beats:8, barBeats:4, meter:'4/4', bpm:120, notes:[]}
  for (const [clave, expected] of Object.entries(patterns)) {
    const options = {groove:'salsa', clave, pulse:'quarter', salsa:null}
    const notes = await audio.drumNotes(score, options)
    assert.deepEqual(notes.filter(n=>n.midi===75).map(n=>n.at), expected)
    assert.ok(notes.some(n=>n.midi!==75))
    const {drums} = await audio.render(score, {source:true}, options)
    assert.ok(drums.some(x=>Math.abs(x)>.01))
  }
})
