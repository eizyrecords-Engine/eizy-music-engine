const test = require('node:test')
const assert = require('node:assert/strict')
const {encode} = require('../studio/harmony-midi.js')
const {read} = require('../studio/harmony-import.js')
const {hands,render,drumNotes} = require('../studio/harmony-audio.js')
const {attacks} = require('../studio/harmony-reading.js')
const note = (at,dur,midi) => ({at,dur,midi})
const chord = (at,dur,keys,tieKeys=[]) => ({...note(at,dur,keys.at(-1)),keys,tieKeys})
const score = {
  title:'Intervalos a dos manos', key:'Dm', meter:'4/4', barBeats:4, bpm:120, beats:4,
  written:[note(0,.5,null),chord(.5,.5,[60,65],[60]),chord(1,1,[60,69]),
    {...note(2,.5,69),slurStart:true},{...note(2.5,.5,69),slurEnd:true},note(3,1,null)],
  lower:[note(0,1,null),chord(1,.5,[41,48],[48]),chord(1.5,.5,[43,48],[48]),note(2,1,48),note(3,1,null)],
  chords:[{at:0,dur:2,name:'Dm7'},{at:2,dur:2,name:'G7'}]
}
const take = {
  chords:[{at:0,dur:4,name:'Cmaj7',voicing:[52,59],bass:36}],
  piano:[{at:.5,dur:.5,voicing:[52,59],gate:.75,writtenHit:true}],
  bassLine:[{at:0,dur:1,bass:36},{at:1,dur:1,bass:40,gate:.5}],swing:60
}
const source = {...take,source:true}
const file = data => ({name:'piano.mid',size:data.byteLength,arrayBuffer:async()=>data.buffer})

// Decode absolute ticks independently of the importer, which intentionally
// excludes percussion and does not expose instrument programs or note-offs.
function tracks(data){
  const b=Buffer.from(data),name=(i,n)=>b.toString('utf8',i,i+n)
  assert.equal(name(0,4),'MThd')
  assert.equal(b.readUInt32BE(4),6)
  assert.equal(b.readUInt16BE(8),1)
  assert.equal(b.readUInt16BE(12),480)
  const tracks=[]
  let i=14
  function variable(){
    let v=0
    for(let k=0;k<4;k++){
      const x=b[i++]
      v=v*128+(x&127)
      if(x<128)return v
    }
    assert.fail('Delta inválido')
  }
  while(i<b.length){
    assert.equal(name(i,4),'MTrk')
    const end=i+8+b.readUInt32BE(i+4)
    const t={on:[],off:[],markers:[]}
    i+=8
    let tick=0
    while(i<end){
      tick+=variable()
      const status=b[i++]
      if(status===255){
        const type=b[i++],size=variable()
        if(type===3)t.name=name(i,size)
        if(type===6)t.markers.push([tick,name(i,size)])
        if(type===81)t.tempo=b.readUIntBE(i,3)
        if(type===88)t.meter=[b[i],2**b[i+1]]
        if(type===89)t.signature=[b.readInt8(i),b[i+1]]
        if(type===47)t.end=tick
        i+=size
      }else{
        const type=status>>4,channel=status&15,key=b[i++]
        assert.ok(key<128)
        assert.ok([8,9,12].includes(type))
        if(type===12)t.program=[channel,key]
        else{
          const velocity=b[i++]
          assert.ok(velocity<128)
          t[type===9&&velocity?'on':'off'].push([tick,channel,key])
        }
      }
    }
    assert.equal(i,end)
    assert.equal(t.end,tick)
    tracks.push(t)
  }
  assert.equal(tracks.length,b.readUInt16BE(10))
  return tracks
}

test('A guarda las dos manos, el compás, los silencios y solo las prolongaciones indicadas',async()=>{
  const copy=structuredClone(score)
  const output=await encode(score,source,{instrument:'sax',lowerInstrument:'bass'})
  const all=tracks(output), [map,right,left]=all
  assert.deepEqual(all.map(t=>t.name),[score.title,'Mano derecha','Mano izquierda'])
  assert.ok(all.every(t=>t.end===1920))
  assert.deepEqual(map.meter,[4,4])
  assert.deepEqual(map.signature,[-1,1])
  assert.equal(map.tempo,500000)
  assert.deepEqual(map.markers,[[0,'Dm7'],[960,'G7']])
  assert.deepEqual(right.program,[0,65])
  assert.deepEqual(left.program,[1,32])
  assert.deepEqual(right.on,[[240,0,60],[240,0,65],[480,0,69],[960,0,69],[1200,0,69]])
  assert.deepEqual(left.on,[[480,1,41],[480,1,48],[720,1,43]])
  assert.deepEqual(left.off,[[720,1,41],[960,1,43],[1440,1,48]])
  assert.deepEqual(right.off.filter(x=>x[2]===60),[[960,0,60]])
  const saved=await read(file(output))
  assert.deepEqual(saved.chords,score.chords)
  assert.deepEqual(attacks(saved.written),attacks(score.written))
  assert.deepEqual(attacks(saved.lower),attacks(score.lower))
  assert.equal(saved.beats,4)
  assert.deepEqual(score,copy)
})

test('A comparte reloj entre MIDI y audio, conserva la entrada tardía e ignora las pistas generadas',async()=>{
  const opts={swing:60,bpm:120,octave:1}
  const mixed=await render(score,source,opts)
  const [,right,left]=tracks(await encode(score,source,opts))
  assert.equal(mixed.piano,null)
  assert.equal(mixed.bass,null)
  assert.ok(mixed.drums.every(x=>x===0))
  for(const [lane,track,tick] of [[mixed.lead,right,288],[mixed.lower,left,480]]){
    assert.equal(track.on[0][0],tick)
    const time=Math.round(tick/480*44100*.5)
    assert.equal(lane.length,88200)
    assert.ok(lane.slice(0,time).every(x=>x===0))
    assert.ok(lane.slice(time,time+1000).some(x=>Math.abs(x)>.001))
    assert.ok(lane.slice(-10000).every(x=>x===0))
  }
  assert.deepEqual(right.on[0],[288,0,72])
  assert.deepEqual(left.on[0],[480,1,53])
  const altered=await render(score,source,{...opts,lowerInstrument:'bass'})
  assert.deepEqual(mixed.lead,altered.lead)
  assert.notDeepEqual(mixed.lower,altered.lower)
})

test('Un tresillo de la izquierda impide desplazar la corchea coincidente de la derecha',async()=>{
  const input={...score,lower:[note(0,1/3,48),note(1/3,1/3,52),note(2/3,1/3,55)]}
  const opts={swing:67}
  const {lead,lower}=hands(input,source,opts)
  assert.equal(lead[0].at,.5)
  assert.equal(lead.at(-1).at,2.67)
  const [,right,left]=tracks(await encode(input,source,opts))
  assert.deepEqual(right.on.map(n=>n[0]),lead.map(n=>Math.round(n.at*480)))
  assert.deepEqual(left.on.map(n=>n[0]),lower.map(n=>Math.round(n.at*480)))
})

test('B sustituye el bajo por la mano izquierda al conservarla y exporta el swing de cada pista',async()=>{
  const kept={...take,keepLower:true}
  const opts={swing:50,groove:'clave',clave:'son32'}
  const all=tracks(await encode(score,kept,opts))
  assert.deepEqual(all.map(t=>t.name),[score.title,'Mano derecha','Mano izquierda','Voicings','Percusion'])
  assert.deepEqual(all[0].markers,[[0,'Cmaj7']])
  assert.deepEqual(all[1].on[0],[240,0,60])
  assert.deepEqual(all[2].on[2],[720,1,43])
  assert.deepEqual(all[3].on,[[288,2,52],[288,2,59]])
  assert.deepEqual(all[3].off,[[432,2,52],[432,2,59]])
  assert.deepEqual(all[4].on,[[0,9,75],[720,9,75],[1440,9,75]])
  const mix=await render(score,kept,opts)
  assert.equal(mix.bass,null)
  for(const stem of [mix.lead,mix.lower,mix.piano,mix.drums])assert.ok(stem.some(x=>x!==0))
  assert.ok(mix.piano.slice(0,13230).every(x=>x===0))
  const generated=tracks(await encode(score,take,opts))
  assert.deepEqual(generated.map(t=>t.name),[score.title,'Melodia','Voicings','Bajo','Percusion'])
  assert.deepEqual(generated[3].on,[[0,3,36],[480,3,40]])
  assert.deepEqual(generated[3].off,[[432,3,36],[720,3,40]])
  const audio=await render(score,take,opts)
  assert.equal(audio.lower,undefined)
  assert.ok(audio.bass.some(x=>x!==0))
})

test('Los acordes sostenidos y los silencios intencionales se distinguen en la exportación',async()=>{
  const chords=[{at:0,dur:1,bass:null,voicing:[],name:'N.C.'},...take.chords.map(c=>({...c,at:1,dur:3}))]
  const [, ,piano,bass]=tracks(await encode(score,{chords}))
  assert.deepEqual(piano.on,[[480,2,52],[480,2,59]])
  assert.deepEqual(bass.on,[[480,3,36]])
  const muted=tracks(await encode(score,{chords,piano:[],bassLine:[]}))
  for(const t of muted.slice(2))assert.equal(t.on.length,0)
  const mono=tracks(await encode({...score,lower:[],chords:[]},source))
  assert.equal(mono.length,2)
  assert.deepEqual(mono[0].markers,[])
})

test('La percusión conserva sus ataques con el tempo predeterminado, sin melodía y en el canal 10',async()=>{
  const pulse={beats:8,meter:'4/4'}
  const opts={groove:'clave',clave:'rumba23'}
  const notes=await drumNotes(pulse,opts)
  assert.deepEqual(notes.map(n=>n.at),[1,2,4,5.5,7.5])
  const [map,,drums]=tracks(await encode(pulse,source,opts))
  assert.equal(map.tempo,600000)
  assert.deepEqual(drums.on,notes.map(n=>[Math.round(480*n.at),9,75]))
  const {lead,drums:kit}=await render(pulse,source,opts)
  assert.ok(lead.every(x=>x===0))
  assert.ok(kit.some(x=>x!==0))
  await assert.rejects(encode(pulse,source,{bpm:0}),/tempo/)
  await assert.rejects(encode({...pulse,barBeats:-1},source,opts),/compás/)
})
