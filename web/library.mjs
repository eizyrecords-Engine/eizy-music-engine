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
  const events=(items,isNote,written=false)=>{
    let last=-1
    return items.map(row=>{
      const {at,dur,midi,name}=row
      if(!range(at,0,s.beats)||!range(dur,.000001,s.beats+.0001)||at+dur>s.beats+.0001||at<last-.00001)invalid()
      last=at+dur
      if(isNote){
        if(written&&midi===null)return {at,dur,midi}
        if(!Number.isInteger(midi)||!range(midi,0,127))invalid()
        const event={at,dur,midi}
        if(written)for(const flag of ['tie','slurStart','slurEnd'])if(row[flag]===true)event[flag]=true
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
  if(s.written!=null){
    if(!Array.isArray(s.written)||s.written.length>10000)invalid()
    score.written=events(s.written,true,true)
  }
  if(['text','optical','empty','reviewed','mixed'].includes(s.reading))score.reading=s.reading
  const values=input.settings||{}
  const settings={}
  for (const k of ['groove','instrument','tune','swing','clave','comp','hand','bassMode'])settings[k]=clean(values[k],16)
  settings.octave=values.octave===1&&score.notes.every(n=>n.midi<=115)?1:0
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
