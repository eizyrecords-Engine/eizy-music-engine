import '../studio/harmony-signs.js'
// Mount only behind a trusted identity boundary. Never take an owner from a client.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const reply=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
const fail=(msg,status)=>reply({error:msg},status)
const clean=(s,n)=>typeof s==='string'?s.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,n):''
const range=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max
export function sanitize(input) {
  const s=input?.score
  const invalid=()=>{throw Error('Partitura no válida.')}
  const title=clean(s?.title,120)
  if(!title||!range(s.beats,.001,4096)||!range(s.pickup??0,0,s.beats)||
     !/^[A-G][b#]?m?$/.test(s.key)||!/^([1-9]|[12]\d|3[0-2])\/(1|2|4|8|16|32)$/.test(s.meter)) invalid()
  const [n,d]=s.meter.split('/').map(Number),barBeats=4*n/d
  if(barBeats>32||s.beats/barBeats>8192||!Array.isArray(s.notes)||!s.notes.length||s.notes.length>10000||
     !Array.isArray(s.chords)||s.chords.length>4096)invalid()
  const pitch=p=>Number.isInteger(p)&&range(p,0,127)
  const pitches=row=>row?.midi==null?[]:row.keys||[row.midi]
  const pitchList=list=>{
    if(!Array.isArray(list)||!range(list.length,1,12)||!list.every(pitch)||new Set(list).size!==list.length)invalid()
    return list.slice()
  }
  const events=(items,isNote,written=false)=>{
    let last=-1
    return items.map(row=>{
      const {at,dur,midi,name}=row
      if(!range(at,0,s.beats)||!range(dur,.000001,s.beats+.0001)||at+dur>s.beats+.0001||at<last-.00001)invalid()
      last=at+dur
      if(isNote){
        if(written&&midi===null){
          if(row.keys!=null||row.tieKeys!=null||row.tie===true)invalid()
          return {at,dur,midi,...globalThis.EizySigns.copy(row)}
        }
        if(!pitch(midi))invalid()
        const event={at,dur,midi}
        if(written){
          Object.assign(event,globalThis.EizySigns.copy(row))
          if(row.keys!=null){
            const keys=pitchList(row.keys)
            if(keys.at(-1)!==midi||keys.some((p,i)=>i&&p<keys[i-1]))invalid()
            event.keys=keys
          }
          if(row.tieKeys!=null)event.tieKeys=pitchList(row.tieKeys)
          for(const flag of ['tie','slurStart','slurEnd'])if(row[flag]===true)event[flag]=true
        }
        return event
      }
      if(!clean(name,48)||/[<>&]/.test(name))invalid()
      return {at,dur,name:clean(name,48)}
    })
  }
  const score={title,key:s.key,meter:s.meter,barBeats,beats:s.beats,pickup:s.pickup||0,bpm:Math.round(range(s.bpm,30,200)?s.bpm:100),
    notes:events(s.notes,true),chords:events(s.chords,false),parts:[],warnings:[]}
  // The performed notes may sustain through several printed figures. Keep
  // only their notation and provenance, never source pixels or PDF text.
  for(const part of ['written','lower']){
    if(s[part]==null)continue
    if(!Array.isArray(s[part])||s[part].length>10000)invalid()
    const rows=events(s[part],true,true)
    // A tie connects only the indicated keys on adjacent figures of this
    // staff. Other voices may attack again while those fingers sustain.
    for(const [i,row] of rows.entries()){
      if(!row.tieKeys&&!row.tie)continue
      const next=rows[i+1],keys=pitches(row),held=row.tieKeys||keys
      if(!next||Math.abs(next.at-row.at-row.dur)>1e-5||
         row.tie&&!held.includes(row.midi)||
         held.some(p=>!keys.includes(p)||!pitches(next).includes(p)))invalid()
    }
    score[part]=rows
  }
  if(['text','optical','empty','reviewed','mixed'].includes(s.reading))score.reading=s.reading
  if(Array.isArray(s.barKeys)&&s.barKeys.length<=8192&&s.barKeys.every(key=>typeof key==='string'&&/^[A-G][b#]?m?$/.test(key)))
    score.barKeys=s.barKeys.slice()
  if(s.form&&score.written){
    const {count,order,source,labels}=s.form
    const valid=list=>Array.isArray(list)&&range(list.length,1,8192)&&list.every(i=>Number.isInteger(i)&&range(i,0,count-1))
    if(Number.isInteger(count)&&range(count,1,8192)&&valid(order)&&valid(source)&&order.length===source.length){
      const known=['forward','backward','endings','repeatBars','jump','fine','segno','coda','toCoda']
      score.form={count,order:order.slice(),source:source.slice(),labels:known.filter(k=>Array.isArray(labels)&&labels.includes(k))}
    }
  }
  if(s.report&&['digital','optical'].includes(s.report.method)){
    const {total,skipped}=s.report
    if(Number.isInteger(total)&&range(total,1,24)&&Array.isArray(skipped)&&skipped.length<total&&
      skipped.every(x=>Number.isInteger(x)&&range(x,1,total)))score.report={method:s.report.method,total,skipped:skipped.slice()}
  }
  const values=input.settings||{}
  const settings={}
  for (const k of ['groove','tune','swing','clave','comp','hand','bassMode'])settings[k]=clean(values[k],16)
  for(const k of ['instrument','lowerInstrument'])settings[k]=['piano','sax','bass'].includes(values[k])?values[k]:'piano'
  if(['quarter','eighth'].includes(values.pulse))settings.pulse=values.pulse
  settings.keepLower=values.keepLower===true
  if(score.reading&&values.backing)settings.backing={piano:values.backing.piano===true,bass:values.backing.bass===true}
  // Legacy arrangements have no custom percussion. Save only the patch
  // numbers and controls, never samples or other client-supplied metadata.
  if(values.salsa!=null){
    const mix=values.salsa
    if(typeof mix!=='object'||Array.isArray(mix)||
       !['original','son23','son32','rumba23','rumba32'].includes(mix.pattern))invalid()
    settings.salsa={pattern:mix.pattern}
    if(['23','32'].includes(mix.order))settings.salsa.order=mix.order
    if(['full','half'].includes(mix.kitRate))settings.salsa.kitRate=mix.kitRate
    for(const name of ['mix','bongo','bell','conga','guiro','maraca','cabasa','guira','clave','kit','kick']){
      const track=mix[name]
      if(!track||typeof track!=='object'||Array.isArray(track)||typeof track.on!=='boolean'||
         !Number.isInteger(track.id)||!(range(track.id,10,186)||name==='bongo'&&[1,9].includes(track.id))||
         !Number.isInteger(track.level)||!range(track.level,0,150))invalid()
      settings.salsa[name]={on:track.on,id:track.id,level:track.level}
    }
  }
  settings.octave=values.octave===1&&[score.notes,score.written,score.lower].every(rows=>
    !rows||rows.every(n=>n.midi==null||n.midi<=115))?1:0
  settings.method=Number.isInteger(values.method)&&range(values.method,0,6)?values.method:0
  if(Array.isArray(values.hands)&&values.hands.length<=16384&&
     values.hands.every(v=>Array.isArray(v)&&v.length<=4&&v.every(p=>Number.isInteger(p)&&range(p,46,76))))settings.hands=values.hands
  settings.base=values.base===true
  return {score,settings}
}
export async function library(request,db,account){
  const {pathname,origin,searchParams}=new URL(request.url), method=request.method
  const [,op,id]=pathname.match(/^\/studio\/api\/(session|scores|world|publish)(?:\/([a-f0-9-]+))?$/)||[]
  const missing=()=>fail('No se encontró la partitura o dejó de ser pública.',404)
  if(!op||id&&!uuid.test(id))return missing()
  if(op==='session')return reply({signedIn:!!account,library:1})
  const first=(sql,...args)=>db.prepare(sql).bind(...args).first()
  const run=(sql,...args)=>db.prepare(sql).bind(...args).run()
  const offset=Math.min(100000,Math.max(0,parseInt(searchParams.get('skip'),10)||0))
  if(op==='world'&&method==='GET'){
    if(id){
      const r=await first('SELECT snapshot AS body,author FROM harmony_scores WHERE share=? AND published IS NOT NULL',id)
      return r?reply({data:JSON.parse(r.body),author:r.author}):missing()
    }
    const r=await db.prepare('SELECT caption AS title,author,share,published AS changed FROM harmony_scores WHERE published IS NOT NULL ORDER BY published DESC,share LIMIT 41 OFFSET ?').bind(offset).all()
    return reply({items:r.results.slice(0,40),more:r.results.length>40})
  }
  if(!account)return fail('Inicia sesión para usar tu biblioteca.',401)
  if(op==='scores'&&method==='GET'){
    if(!id){
      const r=await db.prepare('SELECT id,title,changed,share FROM harmony_scores WHERE owner=? ORDER BY changed DESC,id LIMIT 41 OFFSET ?').bind(account,offset).all()
      return reply({items:r.results.slice(0,40),more:r.results.length>40})
    }
    const r=await first('SELECT body,share FROM harmony_scores WHERE owner=? AND id=?',account,id)
    return r?reply({data:JSON.parse(r.body),share:r.share}):missing()
  }
  if(!id || !['PUT','DELETE'].includes(method)||!['scores','publish'].includes(op))return missing()
  if(request.headers.get('Origin')!==origin||request.headers.get('X-Eizy')!=='studio')return fail('Origen no permitido.',403)
  if(method==='DELETE'){
    const r=await run(op==='scores'?'DELETE FROM harmony_scores WHERE owner=? AND id=?':
      'UPDATE harmony_scores SET share=NULL,published=NULL,author=NULL,snapshot=NULL,caption=NULL WHERE owner=? AND id=?',account,id)
    return r.meta.changes?reply({ok:true}):missing()
  }
  const size=Number(request.headers.get('Content-Length'))
  if(size>800000||!request.headers.get('Content-Type')?.startsWith('application/json'))return fail('Reduce el tamaño del arreglo.',413)
  let input
  try{
    const reader=request.body.getReader(), decoder=new TextDecoder()
    let total=0, raw=''
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      total+=value.byteLength
      if(total>800000){await reader.cancel();return fail('Reduce el tamaño del arreglo.',413)}
      raw+=decoder.decode(value,{stream:true})
    }
    input=JSON.parse(raw+decoder.decode())
    if(!input||typeof input!=='object')return fail('No se pudo leer la partitura.',400)
  }catch{return fail('No se pudo leer la partitura.',400)}
  if(op==='publish'){
    const author=clean(input.author,40)
    if(!author||input.rights!==true)return fail('Confirma el permiso para compartir e indica tu alias.',400)
    const r=await first('UPDATE harmony_scores SET share=COALESCE(share,?),author=?,published=?,snapshot=body,caption=title WHERE owner=? AND id=? RETURNING share',crypto.randomUUID(),author,Date.now(),account,id)
    return r?reply(r):missing()
  }
  let data
  try{data=sanitize(input)}catch{return fail('Comprueba las notas y la duración del arreglo.',400)}
  const payload=JSON.stringify(data)
  if(new TextEncoder().encode(payload).length>800000)return fail('El arreglo es demasiado grande.',413)
  const save=await first(`INSERT INTO harmony_scores (id,owner,title,body,changed)
    SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM harmony_scores WHERE id=? AND owner=?) OR
      (SELECT COUNT(*) FROM harmony_scores WHERE owner=?)<200
    ON CONFLICT(id) DO UPDATE SET title=excluded.title,body=excluded.body,changed=excluded.changed
    WHERE harmony_scores.owner=excluded.owner RETURNING id,share`,id,account,data.score.title,payload,Date.now(),id,account,account)
  return save?reply(save):fail('No se pudo guardar. Revisa el límite de 200 partituras.',409)
}
