// A local, deliberately small subset of SFZ. All paths refer only to
// entries inside the selected ZIP. There is no file system or network lookup.
;(function(root){
  'use strict'
  const MiB=1024**2,limit=100*MiB
  const fail=message=>{throw Error(message)}
  const simple='Usa un SFZ básico de una sola articulación, con sus WAV dentro del ZIP.'
  const numeric=(value,low,high)=>{
    const n=Number(value)
    if(!Number.isFinite(n)||n<low||n>high)fail('Valor fuera de rango en el banco. '+simple)
    return n
  }
  function key(value){
    const note=/^([a-g])([b#]?)(-?\d)$/i.exec(value)
    if(note)value=(+note[3]+1)*12+'c d ef g a b'.indexOf(note[1].toLowerCase())+({'':0,b:-1,'#':1})[note[2].toLowerCase()]
    return Math.round(numeric(value,0,127))
  }
  function path(value){
    const clean=value.replaceAll('\\','/').normalize('NFC').toLowerCase()
    if(/^\/|:|\0/.test(clean))fail(simple)
    const stack=[]
    for(const part of clean.split('/')){
      if(!part||part==='.')continue
      if(part==='..'){if(!stack.pop())fail(simple)}
      else stack.push(part)
    }
    return stack.join('/')
  }

  function regions(text){
    const rules=[],ignored=new Set()
    const scopes={control:{},global:{},master:{},group:{}}
    let scope,region
    function finish(){
      if(!region)return
      const r={...scopes.global,...scopes.master,...scopes.group,...region}
      if(!r.sample||!/\.wav$/i.test(r.sample))fail('Cada región debe indicar un archivo WAV.')
      if(!['attack','normal'].includes(r.trigger||'attack'))fail('Se necesitan muestras de ataque sin disparos especiales. '+simple)
      const lo=key(r.lokey??0),hi=key(r.hikey??127),pitch=key(r.pitch_keycenter??60)
      const v0=numeric(r.lovel??0,0,127),v1=numeric(r.hivel??127,0,127)
      const seq=numeric(r.seq_length??1,1,128),pos=numeric(r.seq_position??1,1,seq)
      if(lo>hi||v0>v1||!Number.isInteger(seq)||!Number.isInteger(pos)||rules.length>=2048)fail(simple)
      const sample=(scopes.control.default_path||'')+r.sample
      const shift=numeric(r.transpose??0,-48,48)+numeric(r.tune??0,-1200,1200)/100
      const volume=10**(numeric(r.volume??0,-144,24)/20)
      const attack=numeric(r.ampeg_attack??0,0,10),release=numeric(r.ampeg_release??.095,0,100)
      const loop=['loop_continuous','loop_sustain'].includes(r.loop_mode)
      if(loop&&!(r.loop_start!=null&&r.loop_end!=null))ignored.add('bucle sin puntos')
      rules.push({lo,hi,pitch,v0,v1,seq,pos,sample,shift,volume,attack,release,loop,
        start:r.loop_start,end:r.loop_end,offset:r.offset??0})
    }
    const fields=new Set('sample default_path lokey hikey pitch_keycenter lovel hivel seq_length seq_position volume tune transpose trigger ampeg_attack ampeg_release offset loop_mode loop_start loop_end'.split(' '))
    text=text.replace(/\/\/[^\n\r]*/g,'').replace(/\/\*[\s\S]*?\*\//g,' ')
    if(/#(?:include|define)|\$\w/.test(text))fail('Este banco usa macros o archivos externos. '+simple)
    const tokens=[...text.matchAll(/<([^>]+)>|(?:^|\s|(?<=>))([a-zA-Z_]\w*)\s*=/g)]
    if(tokens.length>40000)fail(simple)
    for(const [i,m] of tokens.entries()){
      if(m[1]){
        finish()
        region=null
        const type=m[1].trim().toLowerCase()
        if(type==='global'||type==='master')scopes.group={}
        if(type==='global')scopes.master={}
        if(type==='region')scope=region={}
        else if(Object.hasOwn(scopes,type))scope=scopes[type]={}
        else fail(simple)
        continue
      }
      const name=m[2].toLowerCase(),value=text.slice(m.index+m[0].length,tokens[i+1]?.index).trim().replace(/^"(.*)"$/,'$1')
      if(!scope||!value)fail(simple)
      if(name==='key')scope.lokey=scope.hikey=scope.pitch_keycenter=value
      else if(fields.has(name))scope[name]=value
      else if(/^(sw_|lo(rand|cc|chan|bpm|aft)|hi(rand|cc|chan|bpm|aft)|on_|pitch_keytrack|end$)/i.test(name))fail(simple)
      else ignored.add(name)
    }
    finish()
    if(!rules.length)fail(simple)
    return {rules,ignored}
  }

  // Read PCM with bounded allocations. Preserve the native rate so an
  // explicit loop and its offsets stay on the frames specified in the SFZ.
  function pcm(buffer,remaining){
    const view=new DataView(buffer),id=p=>view.getUint32(p),u16=p=>view.getUint16(p,true),u32=p=>view.getUint32(p,true)
    const format='Usa muestras WAV PCM de 16 o 24 bits, mono o estéreo.'
    if(buffer.byteLength<44||id(0)!==0x52494646||id(8)!==0x57415645)fail(format)
    let fmt,first,size
    for(let p=12;p+8<=buffer.byteLength;){
      const n=u32(p+4)
      if(p+8+n>buffer.byteLength)fail('Hay un WAV incompleto en el banco.')
      if(id(p)===0x666d7420&&n>=16)fmt=p+8
      if(id(p)===0x64617461){first=p+8;size=n;break}
      p+=8+n+(n%2)
    }
    if(!fmt||!size)fail(format)
    const type=u16(fmt),ch=u16(fmt+2),rate=u32(fmt+4),bytes=u16(fmt+14)/8
    if(!(type===1&&[2,3,4].includes(bytes)||type===3&&bytes===4)||![1,2].includes(ch)||rate<8000||rate>192000)fail(format)
    const frames=Math.floor(size/(ch*bytes))
    if(frames<4||frames>rate*60||frames*4>remaining)fail('El banco es muy grande. Usa WAV de hasta 60 s y 100 MB en memoria por instrumento.')
    const audio=new Float32Array(frames)
    const read=p=>type===3?view.getFloat32(p,true):bytes===2?view.getInt16(p,true)/32768:
      bytes===3?(view.getInt8(p+2)*65536+u16(p))/8388608:view.getInt32(p,true)/2147483648
    for(let i=0,p=first;i<frames;i++,p+=ch*bytes){
      const v=ch===2?(read(p)+read(p+bytes))*.5:read(p)
      if(!Number.isFinite(v))fail(format)
      audio[i]=Math.min(1,Math.max(-1,v))
    }
    return {audio,rate}
  }

  async function load(files){
    const wav=new Map(),sfz=[]
    for(const f of files){
      const p=path(f.webkitRelativePath||f.name)
      if(p.endsWith('.sfz'))sfz.push([p,f])
      if(p.endsWith('.wav'))wav.set(p,f)
    }
    if(sfz.length!==1)fail('Incluye un solo archivo .sfz por ZIP junto con su carpeta de muestras WAV.')
    const [[name,file]]=sfz,base=name.slice(0,name.lastIndexOf('/')+1)
    if(file.size>MiB)fail(simple)
    const {rules,ignored}=regions(await file.text()),samples=new Map()
    let bytes=0
    for(const r of rules){
      const p=path(base+r.sample),entry=wav.get(p)
      if(!entry)fail('Falta un audio en el ZIP. Revisa la ruta de '+r.sample.slice(0,80)+'.')
      if(!samples.has(p)){
        const data=pcm(await entry.arrayBuffer(),limit-bytes)
        bytes+=data.audio.byteLength
        samples.set(p,data)
        if(samples.size%8===0)await new Promise(resolve=>setTimeout(resolve,0))
      }
      Object.assign(r,samples.get(p))
      r.offset=Math.floor(numeric(r.offset,0,r.audio.length-2))
      r.loop=r.loop&&r.start!=null&&r.end!=null
      if(r.loop){
        r.start=Math.floor(numeric(r.start,r.offset,r.audio.length-2))
        r.end=Math.floor(numeric(r.end,r.start+1,r.audio.length-1))+1
      }
    }
    return {name:file.name.replace(/\.sfz$/i,''),rules,bytes,count:samples.size,ignored:[...ignored]}
  }

  // A fresh sequence for each render gives the same articulations on
  // replay, during a live rhythm change, and when sending stems to the mixer.
  function player(bank){
    const counts=new Map()
    return function select(midi,velocity){
      const v=Math.min(127,Math.max(1,Math.round(velocity*100)))
      const choices=bank.rules.filter(r=>midi>=r.lo&&midi<=r.hi&&v>=r.v0&&v<=r.v1)
      if(!choices.length)return null
      const id=midi+':'+choices[0].v0
      const index=counts.get(id)||0
      counts.set(id,index+1)
      return choices.find(r=>index%r.seq+1===r.pos)||choices[0]
    }
  }
  function strike(r,out,midi,tuning,start,count,gate,level){
    const step=r.rate/44100*tuning/440*2**((midi-r.pitch+r.shift)/12)
    const hold=count*gate,attack=Math.max(16,44100*r.attack),release=Math.max(90,44100*Math.min(2,r.release))
    const length=Math.min(out.length-start,Math.ceil(hold+release)),x=r.audio
    const gain=level*r.volume
    for(let i=0,p=r.offset;i<length;i++,p+=step){
      if(r.loop&&p>=r.end)p=r.start+(p-r.start)%(r.end-r.start)
      if(!r.loop&&p>=x.length-1)break
      const n=Math.floor(p),next=r.loop&&n+1>=r.end?r.start:n+1
      const fadeIn=Math.min(1,(i+1)/attack),fadeOut=Math.min(1,(length-i)/release)
      const cut=r.loop?1:Math.min(1,(x.length-1-p)/(step*140))
      out[start+i]+=gain*fadeIn*fadeOut*fadeOut*cut*(x[n]+(x[next]-x[n])*(p-n))
    }
  }
  root.EizyBank={load,player,strike}
  if(typeof module!=='undefined')module.exports=root.EizyBank
})(globalThis)
