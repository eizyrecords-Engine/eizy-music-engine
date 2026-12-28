/* EIZY Harmony: sample-aligned mono stems. All times in the score are
   quarter notes. Acoustic multisamples and the reed model are rendered locally. */
;(function (root) {
  'use strict'
  const signs=root.EizySigns||(typeof require==='function'&&require('./harmony-signs.js'))
  const reading=root.EizyReading||(typeof require==='function'&&require('./harmony-reading.js'))
  const rate = 44100, tau = Math.PI * 2
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
  const near = x => Math.abs(x - Math.round(x)) < .00001
  const smooth = x => x >= 1 ? 1 : x <= 0 ? 0 : x * x * (3 - 2 * x)

  // Move a shared eighth-note boundary once. Leave a beat with tuplets or
  // finer subdivisions alone, preserve rests, with an independent swing ratio per part.
  function phrase(score, swing = 50) {
    const notes = score.notes || [], pickup = score.pickup || 0
    const amount = (clamp(Number(swing) || 50, 50, 67) - 50) / 100
    if (!amount || (score.meter && !score.meter.endsWith('/4'))) return notes
    const blocked = new Set()
    for (const n of notes) {
      for (const t of [n.at - pickup, n.at + n.dur - pickup]) {
        if (!near(t * 2)) blocked.add(Math.floor(t))
      }
    }
    function shift(t) {
      const u = t - pickup, beat = Math.floor(u)
      return near(u - .5) && beat + pickup >= 0 && beat + pickup + 1 <= score.beats + 1e-6 &&
        !blocked.has(beat) ? amount : 0
    }
    return notes.map(n => {
      const on = shift(n.at), off = shift(n.at + n.dur)
      return on || off ? { ...n, at: n.at + on, dur: n.dur + off - on } : n
    })
  }

  function unitPeak(x) {
    let peak = 1e-9
    for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]))
    for (let i = 0; i < x.length; i++) x[i] /= peak
    return x
  }

  // These are individual strikes, never time-stretched backing tracks.
  // Keys use two dynamic layers, and bass takes carry measured pitch offsets.
  const instruments = root.EizyInstruments || (typeof require==='function' && require('./harmony-instruments.js'))
  const lowKeys = [[28,-3.1],[31,-1.2],[34,5],[36,-19.5],[40,-.6],[44,-20.5],[45,22.6],[49,.2],[52,.1]]
  function keySample(bank, midi, bass, soft, tuning) {
    const [key,cents]=bass ? lowKeys.reduce((a,b)=> Math.abs(b[0]-midi)<Math.abs(a[0]-midi)?b:a) :
      [clamp(Math.round(midi/4)*4,40,88),0]
    const sample=bank[bass ? key : (soft?'mp':'mf')+key]
    const step=tuning/440*2**((midi-key-(cents+(!bass && key===68 && !soft ? .98:0))/100)/12)
    return {sample,step}
  }
  // Four point interpolation keeps quiet piano tails smooth at 432 Hz.
  function interpolate(x, p, f) {
    const a=x[p-1],b=x[p],c=x[p+1],d=x[p+2]
    return b+.5*f*(c-a+f*(2*a-5*b+4*c-d+f*(3*(b-c)+d-a)))
  }
  function keyStroke(out, bank, midi, bass, soft, tuning, start, count, level, gate) {
    const {sample:x,step}=keySample(bank,midi,bass,soft,tuning)
    const release=(bass?.056:soft?.093:.105)*rate
    const hold=count*gate
    const max=Math.min(out.length-start,Math.ceil(hold+release),Math.floor((x.length-3)/step))
    const fade=Math.min(max/2,rate*.009)
    for(let i=1;i<max;i++){
      const index=1+i*step, j=Math.floor(index)
      const value=interpolate(x,j,index-j)
      const decay=smooth(1-(i-hold)/release)
      out[start+i]+=value*level*decay*smooth(i/18)*smooth((max-i)/fade)
    }
  }

  // A reed has both even and odd harmonics. The formants stay fixed as the
  // player changes notes. A second, softer spectrum colors each attack.
  const tableSize = 2048
  function reed(f, bright) {
    const x = new Float32Array(tableSize + 1)
    for (let h = 1; h <= 24 && (h === 1 || h * f < 11000); h++) {
      const hz = f * h
      const band = (center, width) => Math.exp(-(((hz - center) / width) ** 2))
      const level = (1 + 1.35 * band(620, 290) + 1.12 * band(1230, 360) +
        1.48 * band(2380, 790)) * Math.exp(-hz / (bright ? 4900 : 2300)) / h ** (bright ? .69 : 1.03)
      for (let i = 0; i < tableSize; i++) {
        x[i] += level * Math.sin(tau * h * i / tableSize + .42 * h * h)
      }
    }
    x[tableSize] = x[0]
    return unitPeak(x)
  }

  async function playReed(out, at, count, f, level, [dark, light], pause) {
    let pos = 0
    const attack = Math.min(count * .22, .035 * rate)
    const release = Math.min(count * .31, .06 * rate)
    for (let n = 0; n < count; n += 64) {
      if (n && n % 65536 === 0) await pause()
      const t = n / rate
      const vibrato = Math.sin(tau * 5.1 * t + .27 * Math.sin(tau * .73 * t)) * smooth((t - .14) / .29)
      const step = f * tableSize / rate * (1 + .0051 * vibrato - .012 * Math.exp(-t / .019))
      const brightness = .27 + .59 * Math.exp(-t / .21) + .062 * vibrato
      for (let i = n; i < Math.min(n + 64, count); i++) {
        const k = Math.floor(pos), u = pos - k
        const a = dark[k] + u * (dark[k + 1] - dark[k])
        const b = light[k] + u * (light[k + 1] - light[k])
        const env = smooth(i / attack) * smooth((count - i - 1) / release)
        out[at + i] += level * env * (a + brightness * (b - a))
        pos += step
        if (pos >= tableSize) pos -= tableSize
      }
    }
  }

  // Each pad has its own playing level, velocity layers and round robins.
  // Cáscara blends wood rim and the metal body of the mambo bell.
  const pads={
    kick:['kick',.174],hat:['hat',.162],foot:['pedal',.197],
    snare:['snare',.223],brush:['taps',.187],rim:['rim',.295],
    shake:['shaker',.235],clave:['clave',.48],
    pedal:['kick',.23],caja:['snare',.243],aire:['halfhat1',.145],
    tap:['tap',.119],mano0:['bongoMuted',.149],mano1:['mute',.243],mano2:['bongoHi',.153],
    tumba:['tumba',.15],tumbaB:['tumba',.158],hembra:['conga',.156],hembraB:['conga',.14],
    macho:['timbaleHi',.164],grave:['timbaleLo',.159],
    guir0:['guiroLong',.132],guir1:['guiroShort',.126],
    mambo:['mamboMouth',.173],mamboTip:['mamboBody',.239],
    bongo:['chaChaBell',.151],bongoTip:['mamboBody',.191],
    high:['bongoHi',.166],low:['bongoLo',.176],rimAccent:['timbaleRim',.18]
  }
  function player(bank,out) {
    const rr=Object.create(null)
    function playSample(name,at,level,ratio=1){
      const x=bank[name]
      const count=Math.min(out.length-at, Math.floor((x.length-1)/ratio))
      const v=level*(.988 + .018*Math.sin(.000081*at))
      if(name.startsWith('shaker')){
        // A hand changes direction at the eighth. Clear the rattle before the next stroke.
        for(let i=1;i<Math.min(count,5100);i++)out[at+i]+=x[i+2490]*v*smooth(i/395)*smooth((5100-i)/3400)
      }else if(ratio===1){
        for(let i=1;i<count;i++)out[at+i]+=x[i]*v*smooth(i/11)
      }else{
        for(let i=1;i<count;i++){
          const p=i*ratio, j=Math.floor(p)
          out[at+i]+=(x[j]+(p-j)*(x[j+1]-x[j]))*v*smooth(i/11)
        }
      }
    }
    return (name,at,gain,strength)=>{
      const n=rr[name]=(rr[name]||0)+1
      const variation=1+.004*Math.sin(n*9.371+name.length)
      if(name.startsWith('paila')){
        const hard=Number(name.at(-1))<2, layer=1+n%2
        playSample((hard?'shellHard':'shellSoft')+layer,at,gain*(hard?.35:.375),variation)
        playSample('mamboBody',at+19,gain*(hard?.158:.171),variation)
      }else if(name==='ride'){
        const light=strength<.64, loud=strength>=.97
        const id=light?(n%3===2?'flatride1':'ride1'):loud?'ride3':n%5===0?'flatride2':'ride2'
        playSample(id,at,gain*(loud?.227:light?.327:.303),variation)
      }else if(name==='caja'&&strength>.78&&n%3===1){
        playSample('rimshot1',at,gain*.202,variation)
      }else{
        const [sound,level]=pads[name]
        const variant=bank[sound] ? '' : name==='clave'?1:1+n%2
        playSample(sound+variant,at,gain*level,name==='clave'?1:variation)
      }
    }
  }
  const claves = {
    son32: [0, 1.5, 3, 5, 6], son23: [1, 2, 4, 5.5, 7],
    rumba32: [0, 1.5, 3.5, 5, 6], rumba23: [1, 2, 4, 5.5, 7.5]
  }
  function salsa(play, three, pair, side) {
    // Cáscara: ten strokes per clave, shoulder and tip of the stick.
    const shell = three ? [[0, 1], [2, .54], [3, .94], [5, .65], [7, .87]] :
      [[0, .62], [2, .98], [4, .92], [5, .53], [7, .67]]
    for (const [eighth, gain] of shell) {
      const hard = gain > .78
      const variant = (hard ? 0 : 2) + (eighth + pair + side) % 2
      play('paila' + variant, eighth / 2, gain * (1 - .026 * ((eighth + pair) % 3)), hard ? 1 : 4)
    }
    play('tap', 0, .53)
    play('mano0', .5, .21)
    play('mano1', 1, .78, 2)
    if (three) {
      play('tumba', 1.5, .72, 3)
      play('tumbaB', 2, .61)
    } else {
      play('mano2', 1.5, .23)
      play('tap', 2, .44)
    }
    play('mano0', 2.5, .19)
    play('hembra', 3, .77, 4)
    play('hembraB', 3.5, .64, 7)
    for (const t of [0, 2]) {
      play('guir0', t, .51, 1)
      play('guir1', t + 1, .55, 4)
      play('guir1', t + 1.5, .42, 2)
      play('mano2', t, .43, 5)
      play('tap', t + .5, .24, 7)
    }
    play('high', 1, .40)
    play('low', 3.5, .44, 6)
    if(pair%4===3 && side) {
      play('rimAccent', 2.75, .56, 2)
      play('grave', 3.25, .56, 3)
    }
    play(three ? 'grave' : 'macho', 3, .31, 5)
  }

  function timba(play, three, pressure, cut) {
    const hit = (name, t, level, delay = 2) => {
      if (!cut || t < 2) play(name, t, level, delay)
    }
    const hand = (name, t, level) => hit(name, t, level, 5)
    if (pressure) {
      // Presión: the pedal, bell and snare stop together. Hands answer.
      for (const t of three ? [0, 1.5, 3.5] : [1, 2, 3.5]) {
        hit('pedal', t, 1, 0)
        hit('bongo', t, .89, 3)
        hit('caja', t, .76, 6)
      }
      for (const t of [.5, 1.5, 2.5, 3.5]) hit('hat', t, .69)
      for (const t of three ? [.75, 2.25, 2.75] : [.25, 1.75, 3]) hand('mano1', t, .66)
      hand('tumba', three ? 1.5 : 2, .95)
      hand('hembra', three ? 2 : 2.5, .85)
      hit('aire', 3.5, .65)
      return
    }
    // Marcha arriba. The two bells land on different sides of the beat.
    const bells = three ? [[0, 1], [1, .48], [1.5, .93], [2.5, .77], [3, .54], [3.5, .91]] :
      [[0, .69], [.5, .5], [1, .92], [1.5, .52], [2, .89], [3, .54], [3.5, .78]]
    for (const [t, gain] of bells) hit(gain > .66 ? 'mambo' : 'mamboTip', t, gain, 1)
    for (const t of three ? [0, 1.5, 2, 3] : [0, 1, 2, 2.5, 3.5]) {
      hit(t % 2 ? 'bongoTip' : 'bongo', t, t % 2 ? .57 : .74, 4)
    }
    for (const t of three ? [.5, 1.5, 2.75, 3.5] : [0, .75, 2, 3.5]) {
      hit('pedal', t, t % 1 === .75 ? .72 : .96, 0)
    }
    hit('caja', three ? 1 : 1.5, .87, 6)
    hit('caja', three ? 2.75 : 3, .76, 5)
    hit('caja', three ? .75 : 2.25, .21, 8)
    hit('aire', three ? 3.5 : 1.5, .54)
    hit('hat', 0, .55)
    hit('hat', 2, .76)
    hand('tap', 0, .45)
    hand('mano0', .5, .52)
    if (three) {
      hand('tumba', 1.5, .89)
      hand('mano1', 2, .68)
      hand('hembra', 2.5, .68)
      hand('mano2', 3, .43)
      hand('tumbaB', 3.5, .84)
    } else {
      hand('mano2', 1, .93)
      hand('hembraB', 1.75, .54)
      hand('mano0', 2.5, .42)
      hand('tumba', 3, .77)
      hand('hembra', 3.5, .75)
    }
    if (cut) {
      play('rimAccent', 2, .63, 0)
      // Abanico closes into a one-beat break in the rhythm section.
      play('macho', 2, .82, 2)
      play('tumbaB', 2, .72, 5)
      play('macho', 2.25, .47, 2)
      play('grave', 2.5, .88, 2)
      play('mano1', 2.5, .56, 4)
      play('caja', 2.75, .72, 2)
    }
  }

  async function percussion(out, score, beat, groove, clave, pause, bank, feel,record,pulse) {
    if (groove === 'none') return
    const playSample=record||player(bank,out)
    const bar = score.barBeats || 4, pickup = score.pickup || 0
    const latin = groove === 'salsa' || groove === 'timba'
    const code = clave ?? (groove === 'timba' ? 'rumba23' : latin ? 'son23' : '')
    const strokes = claves[groove === 'clave' && !code ? 'son23' : code] || []
    // Each Latin side has four pulses. Keep the legacy tempo-dependent
    // phrasing only when reopening a take with no explicit subdivision.
    const fixed = (latin || groove === 'clave') && (pulse === 'quarter' || pulse === 'eighth')
    const stride = latin && beat * bar >= rate * 2.4 ? 2 : 1
    const span = fixed ? (pulse === 'eighth' ? 2 : 4) : bar / stride
    const volume = { jazz: 1.78, bossa: 1.32, salsa: 1.37, timba: .88, clave: 1.18 }[groove]
    for (let b = 0; pickup + span * b < score.beats; b++) {
      const start = pickup + span * b, odd = b % 2, pair = Math.floor(b / 2)
      const three = (code.endsWith('32') ? 0 : 1) === odd
      const pressure = groove === 'timba' && pair % 4 === 2
      const cut = groove === 'timba' && b % 8 === 7
      const hit = (name, pos, gain, ms = 0) => {
        const at = Math.max(Math.round(start*beat),Math.round((start+pos)*beat+ms*rate/1000))
        if(at>=out.length || pos>=span)return
        playSample(name,at,volume*gain*(pressure && name!=='clave'?1.34:1),gain)
      }
      if (groove === 'jazz') {
        const pulse = /^(6|9|12)\/8$/.test(score.meter) ? 1.5 : 1
        const skip = pulse===1 && feel>50 ? feel/100 : 2/3
        // Feather the kick. The ride breathes through the offbeats. Snare
        // answers move over a four-bar phrase and avoid a constant backbeat.
        for (let j = 0; j * pulse < bar; j++) {
          const back = j % 2
          hit('ride',pulse*j,back ? (b%4===3&&j===3?.99:.92) : (odd?.78:.82),back?2:0)
          hit('kick',pulse*j, back?.14:j===0?.31:.235)
          if (back) {
            hit('foot',pulse*j,.89,-21)
            hit('ride',pulse*(j+skip),odd&&j===1?.59:.525,4)
          }
        }
        const answers=[[[skip,.23],[2+skip,.47]],[[1,.21],[3+skip,.52]],[[skip,.33],[1+skip,.47],[3,.18]],[[.0,.30],[1+skip,.46],[2+skip,.39],[3,.51]]]
        for (const [p,v] of answers[b%4]) hit(v<.4?'brush':'snare',pulse*p,v,9)
      } else if (groove === 'bossa') {
        for (let j = 0; j < bar; j += 2) {
          hit('kick', j, .61)
          hit('kick', j + 1.5, .37)
          hit('hat', j + 1, .58, 2)
        }
        for (let j = 0; j / 2 < bar; j++) hit('shake', j / 2, [.52, .37, .73, .35][j % 4], 3)
        for (const pos of odd ? [1, 2.5] : [0, 1.5, 3]) hit('rim', pos, .63, 5)
      } else if (latin) {
        const play = (name, pos, level, ms = 6) => hit(name, pos * span / 4, level, ms)
        if (groove === 'salsa') salsa(play, three, pair, odd)
        else timba(play, three, pressure, cut)
        if (cut&&!record) {
          const end = Math.min(out.length, Math.round((start + span) * beat))
          const stop = Math.round((start + span * .75) * beat)
          const fade = Math.min(800, Math.round(span * beat / 24))
          for (let k = stop - fade; k < end; k++) out[k] *= smooth((stop - k) / fade)
        }
      }
      // The clave stays on the grid even during a gear change or a break.
      for (const stroke of strokes) {
        if (Math.floor(stroke / 4) === odd) {
          hit('clave', stroke % 4 * span / 4, groove === 'clave' ? .91 : latin ? .86 : .44)
        }
      }
      if (b % 8 === 7) await pause()
    }
  }

  // Reduce rare coincident kick/bell peaks without turning down the entire
  // arrangement. Unshifted lookahead, 4 ms attack, 47 ms recovery. Each
  // block's two boundary gains are bounded by its own unscaled peak.
  async function levelKit(out, pause, channels=[out]) {
    const block = 64, n = Math.ceil(out.length / block)
    const gain = new Float32Array(n + 1).fill(1)
    for (let k = 0; k < n; k++) {
      let peak = .283
      for (let i = k * block, end = Math.min(out.length, i + block); i < end; i++) {
        peak = Math.max(peak, Math.abs(out[i]))
      }
      const v = .283 / peak
      gain[k] = Math.min(gain[k], v)
      gain[k + 1] = v
      if (k % 4096 === 0) await pause()
    }
    const attack = Math.exp(-block / (rate * .004)), release = Math.exp(-block / (rate * .047))
    for (let k = n - 1; k >= 0; k--) gain[k] = Math.min(gain[k], 1 - (1 - gain[k + 1]) * attack)
    for (let k = 0; k < n; k++) {
      gain[k + 1] = Math.min(gain[k + 1], 1 - (1 - gain[k]) * release)
      if (k % 4096 === 0) await pause()
      if (gain[k] === 1 && gain[k + 1] === 1) continue
      const delta = (gain[k + 1] - gain[k]) / block
      for(const data of channels)for (let j = 0, i = k * block; j < block && i + j < out.length; j++) {
        data[i + j] *= gain[k] + delta * j
      }
    }
  }

  // Only allocate individual layers on explicit transfer, after checking
  // session capacity. Use the same linked limiter as the live drum bus.
  async function salsaLayers(score,opts,length,fetchAudio){
    const parts={}, sum=new Float32Array(length)
    let next=Date.now()+16
    async function pause(){
      if(opts.signal?.aborted)throw new DOMException('Render cancelado','AbortError')
      if(Date.now()>=next){
        await new Promise(resolve=>setTimeout(resolve,0))
        next=Date.now()+16
      }
    }
    await root.EizySalsa.fill(sum,score,rate*60/opts.bpm,opts.salsa,pause,fetchAudio,parts,opts.pulse)
    const channels=Object.values(parts)
    await levelKit(sum,pause,channels)
    const fade=Math.min(length,Math.round(rate*.009))
    for(const x of channels)for(let i=0;i<fade;i++)x[length-1-i]*=smooth(i/fade)
    return parts
  }

  // MIDI and audio use the same percussion pattern and microtiming.
  async function drumNotes(score,options={},swing){
    if(options.groove==='salsa'&&options.salsa)return root.EizySalsa.midi(score,options.salsa,options.pulse)
    const keys={kick:36,pedal:36,hat:42,foot:44,ride:51,brush:38,snare:38,caja:40,aire:46,rim:37,
      shake:70,clave:75,tap:62,mano0:60,mano1:62,mano2:61,tumba:64,tumbaB:64,hembra:63,
      hembraB:63,macho:65,grave:66,guir0:74,guir1:73,mambo:56,mamboTip:56,bongo:56,bongoTip:56,
      high:60,low:61,rimAccent:37}
    const notes=[],beat=rate*60/(options.bpm??score.bpm??100)
    await percussion({length:Math.round(score.beats*beat)},score,beat,options.groove||'none',options.clave,
      async()=>{},null,swing,(name,start,level,gain)=>{
        const midi=keys[name]??(name.startsWith('paila')?65:37)
        notes.push({at:start/beat,dur:.075,midi,velocity:gain})
      },options.pulse)
    return notes
  }
  // Flatten ties before swing. One common clock preserves simultaneous
  // attacks in the two written parts, including opposite-hand tuplets.
  function hands(score,take={},options={}){
    const two=!!(take.source||take.keepLower)&&!!score.lower?.length
    const lead=score.written?.length?reading.attacks(score.written):(score.notes||[])
    const low=two?reading.attacks(score.lower):[]
    const rows=phrase({...score,notes:lead.concat(low)},options.swing)
    const voiced=(staff,events,offset)=>{
      if(!staff?.length||!events.length)return events
      const played=signs.perform(staff,events,score.key)
      if(played===events)return rows.slice(offset,offset+events.length)
      // Apply the shared swing boundary to each decorated attack in its
      // original slot. A trill must not cancel swing in the other hand.
      if(!options.swing||Number(options.swing)===50)return played
      const grid=new Map()
      events.forEach((n,i)=>{grid.set(n.at,rows[i+offset].at);grid.set(n.at+n.dur,rows[i+offset].at+rows[i+offset].dur)})
      const points=[...grid.keys()].sort((a,b)=>a-b)
      const move=t=>{
        let lo=0,hi=points.length-1
        if(t<=points[lo])return grid.get(points[lo])
        if(t>=points[hi])return grid.get(points[hi])
        while(hi-lo>1){const m=(lo+hi)>>1;if(points[m]<=t)lo=m;else hi=m}
        const a=points[lo],b=points[hi]
        return grid.get(a)+(t-a)*(grid.get(b)-grid.get(a))/(b-a)
      }
      return played.map(n=>({...n,at:move(n.at),dur:move(n.at+n.dur)-move(n.at)}))
    }
    return {lead:score.written?.length?voiced(score.written,lead,0):rows.slice(0,lead.length),lower:voiced(score.lower,low,lead.length)}
  }
  // A missing lane means sustained chords, an empty lane means silence.
  // Share the played grid with the MIDI writer, including bass gate lengths.
  function accompaniment(score,take){
    const chords=take.chords||[]
    const swing=rows=>phrase({...score,notes:rows},take.swing)
    return {
      piano:take.source&&!take.addPiano?[]:take.piano?swing(take.piano):chords,
      bassLine:(take.source&&!take.addBass)||take.keepLower?[]:take.bassLine?swing(take.bassLine):chords
    }
  }
  async function render(score, arrangement, options = {}) {
    const bpm = Number(options.bpm ?? score.bpm ?? 100), seconds = score.beats * 60 / bpm
    const tuning = Number(options.tuning ?? 432), up = Number(options.octave ?? 0)
    const { instrument = 'piano', lowerInstrument='piano', groove = 'none', clave, signal } = options
    const bar = score.barBeats ?? 4, pickup = score.pickup ?? 0
    if (![bar, pickup, score.beats].every(Number.isFinite) ||
        !(bpm >= 24 && bpm <= 400) || !(seconds * rate >= 2 && seconds <= 300) ||
        !(bar >= .125 && bar <= 128) || !(pickup >= 0 && pickup <= score.beats)) {
      throw Error('Selecciona un fragmento de hasta cinco minutos y revisa el tempo y el compás.')
    }
    if (![432, 440, 444].includes(tuning) || ![0, 1].includes(up) ||
        !['piano', 'sax','bass'].includes(instrument)||!['piano','sax','bass'].includes(lowerInstrument) || !['none', 'jazz', 'bossa', 'timba', 'salsa', 'clave'].includes(groove) ||
        (clave != null && clave !== '' && (typeof clave !== 'string' || !Object.hasOwn(claves, clave)))) {
      throw Error('Revisa los ajustes de sonido de Harmony.')
    }
    const check = () => {
      if (signal?.aborted) throw new DOMException('Render cancelado', 'AbortError')
    }
    check()
    const beat = rate * 60 / bpm, length = Math.round(seconds * rate)
    const stem = () => new Float32Array(length)
    const {lead:notes,lower:low}=hands(score,arrangement,options)
    // During a live pulse switch the lead and written lower hand are
    // immutable. Reuse them without applying gain or the end fade twice.
    const keep=options.writtenStems
    const reuse=keep?.lead?.length===length&&(!low.length||keep?.lower?.length===length)
    const lead=reuse?keep.lead:stem(),piano=arrangement.source&&!arrangement.addPiano?null:stem(),bass=(arrangement.source&&!arrangement.addBass)||arrangement.keepLower?null:stem()
    const lower=low.length?(reuse?keep.lower:stem()):null,drums=stem()
    const bank=await instruments.load()
    check()
    const reeds = new Map()
    const samples=root.EizyBank||(typeof require==='function'&&require('./harmony-bank.js'))
    const players={}
    for(const id of ['sax','piano','bass']){
      const local=options.localBanks?.[id]
      if(local)players[id]=samples.player(local)
    }
    const played = accompaniment(score,arrangement)
    const toSample = t => Math.round(clamp(t, 0, score.beats) * beat)
    function note(out, midi, at, dur, volume, gate=1, soft=false, delay=0, velocity=1) {
      if (!Number.isFinite(midi) || !Number.isFinite(at) || !Number.isFinite(dur) || !(dur > 0)) return
      const start = toSample(at)+delay, count = toSample(at + dur) - start
      if (count < 2) return
      const f = tuning * 2 ** ((midi - 69) / 12 + up)
      if (f < 8 || f >= rate * .45) return
      const timbre=out===lead?instrument:out===lower?lowerInstrument:out===bass?'bass':'piano'
      const region=players[timbre]?.(midi+12*up,velocity)
      if(region){
        samples.strike(region,out,midi+12*up,tuning,start,count,gate,volume)
        return
      }
      if (timbre === 'sax') {
        if (!reeds.has(f)) reeds.set(f, [reed(f, false), reed(f, true)])
        return playReed(out, start, Math.max(2,Math.round(count*gate)), f, volume, reeds.get(f), pause)
      }
      keyStroke(out,bank,midi+12*up,timbre==='bass',soft,tuning,start,count,volume,gate)
    }
    // Yield between batches on the main thread and respect changes of take.
    let next = Date.now() + 16
    async function pause() {
      check()
      if (Date.now() < next) return
      await new Promise(resolve => setTimeout(resolve, 0))
      check()
      next = Date.now() + 16
    }
    if(!reuse)for(const [rows,out,timbre] of [[notes,lead,instrument],[low,lower,lowerInstrument]]){
      let count=1
      for(let i=0;i<rows.length;i++){
        const n=rows[i]
        if(!i||rows[i-1].at!==n.at){
          count=1
          while(rows[i+count]?.at===n.at)count++
        }
        const level=timbre==='sax'?.128:timbre==='bass'?.25:.445
        await note(out,n.midi,n.at,n.dur,level*(n.velocity??1)/Math.sqrt(count),n.gate??1,false,0,n.velocity??1)
        await pause()
      }
    }
    for (const c of played.bassLine) {
      note(bass,c.bass,c.at,c.dur,.235*(c.velocity??1),c.gate??.90,false,0,c.velocity??1)
      await pause()
    }
    for (const c of played.piano) {
      const hand = c.voicing || []
      // The softer piano samples are quieter. Preserve the body of the
      // chord without returning to the brighter attack layer.
      const level=(c.softChord?.51:.40) * (c.velocity??1)/Math.sqrt(Math.max(1,hand.length))
      for (let k=0;k<hand.length;k++) {
        const delay=arrangement.piano&&!c.writtenHit?Math.min(k*(c.softChord?190:39),Math.floor(c.dur*beat*.09)):0
        note(piano,hand[k],c.at,c.dur,level*(c.softChord?(k===0?.82:k===hand.length-1?.97:.91):k===hand.length-1?1.03:.95),c.gate??1,
          (c.velocity??1)<.88,delay,c.velocity??1)
      }
      await pause()
    }
    check()
    if(groove==='salsa'&&options.salsa)await root.EizySalsa.fill(drums,score,beat,options.salsa,pause,undefined,null,options.pulse)
    else await percussion(drums,score,beat,groove,clave,pause,bank,arrangement.swing,null,options.pulse)
    if (groove !== 'none') await levelKit(drums, pause)
    // Per-stem ceilings keep the level stable between rests and guarantee
    // headroom even with all four faders at unity and centered.
    const block = 262144
    for (const [x, ceiling] of [[lead, .248], [piano, .217], [bass, .195], [drums, .285], [lower,.210]]) {
      if(!x||reuse&&(x===lead||x===lower))continue
      check()
      let peak = 0
      for (let start = 0; start < x.length; start += block) {
        const end = Math.min(start + block, x.length)
        for (let i = start; i < end; i++) peak = Math.max(peak, Math.abs(x[i]))
        await pause()
      }
      if (peak > ceiling) {
        const gain = ceiling / peak
        for (let start = 0; start < x.length; start += block) {
          const end = Math.min(start + block, x.length)
          for (let i = start; i < end; i++) x[i] *= gain
          await pause()
        }
      }
      const fade = Math.min(x.length, Math.round(rate * .009))
      for (let i = 0; i < fade; i++) x[x.length - 1 - i] *= smooth(i / fade)
      await pause()
    }
    return {lead,piano,bass,drums,...(lower?{lower}:{})}
  }

  root.EizyHarmonyAudio = { render, phrase, hands, drumNotes, accompaniment, levelKit, salsaLayers }
  if (typeof module !== 'undefined') module.exports = root.EizyHarmonyAudio
})(globalThis)
