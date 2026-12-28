const test = require('node:test')
const assert = require('node:assert/strict')
const audio = require('../studio/harmony-audio.js')

const rate = 44100, pickup = .75
const score = {pickup, beats:pickup+8, meter:'4/4', barBeats:4, bpm:120}
const clave = [0,1.5,3.5,5,6]
const repeat = (row,unit) => Array.from({length:1/unit},(_,i)=>row.map(x=>pickup+(8*i+x)*unit)).flat()
const pulseCases = [['quarter',1],['eighth',.5]]

test('Latin pulse follows the score after the pickup, independently of tempo or written bar length',async()=>{
  for(const bpm of [90,101,164])for(const barBeats of [2,4]){
    const s={...score,bpm,barBeats,meter:barBeats+'/4'}
    for(const groove of ['salsa','timba','clave'])for(const [pulse,unit] of pulseCases){
      const rows=await audio.drumNotes(s,{groove,clave:'rumba32',pulse})
      const key=rows.filter(n=>n.midi===75)
      assert.deepEqual(key.map(n=>Math.round(n.at*480)),repeat(clave,unit).map(t=>t*480))
      assert.ok(rows.every(n=>n.at>=pickup-bpm/(60*rate)&&n.at<s.beats))
    }
  }
})
test('Legacy automatic Latin speed remains available and non-Latin patterns ignore the pulse setting',async()=>{
  for(const groove of ['salsa','timba','clave','jazz','bossa','none'])for(const bpm of [80,140]){
    const opts={groove,bpm,clave:'son23'}
    const previous=await audio.drumNotes(score,opts)
    if(groove==='timba'||groove==='salsa'){
      assert.deepEqual(previous,await audio.drumNotes(score,{...opts,pulse:bpm<=100?'eighth':'quarter'}))
    }else{
      assert.deepEqual(previous,await audio.drumNotes(score,{...opts,pulse:'quarter'}))
      if(groove!=='clave')assert.deepEqual(previous,await audio.drumNotes(score,{...opts,pulse:'eighth'}))
    }
  }
})
test('The player changes only percussion timing, preserving the length, pickup and sixteenth-note melody',async()=>{
  const s={...score,notes:Array.from({length:16},(_,i)=>({at:pickup+i/4,dur:.25,midi:64}))}
  const opts={groove:'clave',clave:'rumba32'}
  const quarter=await audio.render(s,{source:true},{...opts,pulse:'quarter'})
  const eighth=await audio.render(s,{source:true},{...opts,pulse:'eighth'})
  assert.deepEqual(quarter.lead,eighth.lead)
  assert.equal(quarter.drums.length,eighth.drums.length)
  assert.equal(eighth.drums.length,Math.round(rate*score.beats*60/score.bpm))
  for(const [mix,unit] of [[quarter,1],[eighth,.5]]){
    const windows=[]
    for(let t=pickup;t<score.beats;t+=.25){
      if(mix.drums.subarray(Math.round(t*rate/2),Math.round(t*rate/2)+1200).some(v=>Math.abs(v)>.08))windows.push(t)
    }
    assert.deepEqual(windows,repeat(clave,unit))
  }
})
