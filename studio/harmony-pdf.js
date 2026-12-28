/* EIZY Harmony. PDF.js paints a single page into a local canvas. Neither the
   PDF nor the reference clips become part of the saved arrangement. */
;(function(root){
  'use strict'
  const supports=f=>f?.type==='application/pdf'||/\.pdf$/i.test(f?.name||'')
  const clamp=n=>Math.max(0,Math.min(1,n))
  const full=[0,0,1,1]
  const $=id=>document.getElementById('h-pdf-'+id)
  // PDF.js 6 returns a Map of descriptors. Read only a score attachment,
  // never launch a PDF action or follow a link to a related document.
  async function embedded(doc,title,active=()=>true){
    if(!doc.getAttachments||!root.EizyHarmonyImport?.read)return
    const collection=await doc.getAttachments().catch(()=>null)
    if(!collection||!active())return
    const entries=collection instanceof Map?[...collection]:Object.entries(collection)
    const candidates=entries.map(([id,item])=>({
      id,item,name:String(item?.filename||id).split(/[\\/]/).at(-1)
    })).filter(o=>/\.(?:musicxml|mxl|xml)$/i.test(o.name))
    const matching=candidates.filter(o=>o.name.replace(/\.[^.]+$/,'').toLowerCase()===title.toLowerCase())
    const strong=candidates.filter(o=>/\.(?:musicxml|mxl)$/i.test(o.name))
    // Several arrangements may accompany the same method book. Do not
    // arbitrarily substitute the first one for the pages of the PDF.
    const list=matching.length?matching:strong.length?strong:candidates
    if(list.length!==1)return
    const [{id,item,name}]=list
    try{
      const bytes=item?.content??await doc.getAttachmentContent(id)
      if(!active()||!bytes?.byteLength||bytes.byteLength>8*1024*1024)return
      if(new TextDecoder().decode(new Uint8Array(bytes.buffer||bytes,bytes.byteOffset||0,Math.min(4,bytes.byteLength)))==='MThd')return
      const file=new File([bytes],name)
      const score=await root.EizyHarmonyImport.read(file)
      if(!active()||!score.notes?.length)return
      score.reading=score.chords.length?'text':'empty'
      score.warnings.unshift('Se leyó el MusicXML incluido en el PDF.')
      return {score,file,total:doc.numPages}
    }catch{/* A missing, malformed or unsupported attachment falls back to optical reading. */}
  }
  // Keep the baseline for engraved glyphs. Chord recognition uses the
  // top-left corner instead. Both are in the raster's coordinate system.
  function project(items,view,area,scale,width,height){
    const text=[]
    for(const item of items||[]){
      if(!item?.str?.trim()||!item.transform)continue
      const [px,py]=view.convertToViewportPoint(item.transform[4],item.transform[5])
      const x=(px-area[0]*view.width)*scale
      const baseline=(py-area[1]*view.height)*scale
      const h=item.height*scale,w=item.width*scale,y=baseline-h*.88
      if(![x,baseline,h,w,y].every(Number.isFinite)||h<=0||x< -1||x>width||baseline< -1||y>height)continue
      text.push({text:item.str,x,y,w,h,baseline})
      if(text.length>=15000)break
    }
    return text
  }
  function indications(text,previousMeter){
    const marks=text.filter(t=>/^[\ue080-\ue08b]+$/.test(t.text)).slice(0,50)
    const digits=t=>Number([...t.text].map(c=>c.charCodeAt(0)-0xe080).join(''))
    let initialMeter=previousMeter||''
    for(const t of marks){
      if(t.text==='\ue08a'||t.text==='\ue08b'){
        initialMeter=t.text==='\ue08a'?'4/4':'2/2'
        break
      }
      if(!/^[\ue080-\ue089]{1,2}$/.test(t.text)||!(digits(t)>0&&digits(t)<=32))continue
      const d=marks.find(a=>/^[\ue080-\ue089]{1,2}$/.test(a.text)&&
        Math.abs(t.x+t.w/2-a.x-a.w/2)<t.h*.18&&Math.abs(a.h-t.h)<t.h*.15&&
        a.baseline-t.baseline>t.h*.3&&a.baseline-t.baseline<t.h*.8&&[2,4,8,16].includes(digits(a)))
      if(d){initialMeter=digits(t)+'/'+digits(d);break}
    }
    const clefs=text.filter(t=>/^[\ue050\ue062𝄞𝄢]$/u.test(t.text))
    return {initialMeter,clefs(staff){
      for(const t of clefs){
        const bass=/[\ue062𝄢]/u.test(t.text)
        if(t.x>=staff.left-staff.gap&&t.x<=staff.left+5*staff.gap&&
          Math.abs(t.baseline-staff.top-(bass?1:3)*staff.gap)<staff.gap*.6)
          return bass?'bass':'treble'
      }
      return null
    }}
  }
  function printedTempo(text,staff){
    // Match explicit metronome marks only. Never interpret page numbers
    // or an isolated '= 80' (the beat unit could be a half note).
    const near=text.filter(t=>t.text.length<90&&(!staff||t.baseline<=staff.top+staff.gap))
      .sort((a,b)=>a.x-b.x).slice(0,512)
    for(const [i,t] of near.entries()){
      let str=t.text
      if(!/[♩\ueca5\ue1d5𝅘𝅥]|bpm|negras?|\d{2,3}/iu.test(str))continue
      let edge=t.x+t.w
      for(const n of near.slice(i+1,i+8)){
        if(n.x-edge>Math.max(t.h,n.h)*1.25)break
        if(Math.abs(n.baseline-t.baseline)>.5*Math.max(t.h,n.h))continue
        str+=' '+n.text
        edge=n.x+n.w
      }
      const m=str.match(/(?:[♩\ueca5\ue1d5𝅘𝅥]|\bnegra)\s*=\s*(\d{2,3})(?![\d.,]|\s*[-–])|\bbpm\s*[:=]?\s*(\d{2,3})\b|\b(\d{2,3})\s*bpm\b/iu)
      const bpm=Number(m?.[1]||m?.[2]||m?.[3])
      if(bpm>=30&&bpm<=200)return bpm
    }
  }
  async function pages(doc,{active,notice,read}){
    const total=doc.numPages,results=[],skipped=[]
    if(total>24)throw Error('Este PDF supera las 24 páginas por lectura. Elige una página o un fragmento.')
    let count=0
    for(let i=1;i<=total;i++){
      if(!active())return
      notice('Leyendo página '+i+' de '+total+'…')
      let result
      try{result=await read(i,results[0]?.suggestion?.scan?.meterHint)}
      catch(error){
        if(!active())return
        if(total===1&&/^(No veo|Falta|Escanea|Recorta|Usa |Encontré|No hay |El límite)/.test(error.message))throw error
      }
      if(!active())return
      if(!result){skipped.push(i);continue}
      count+=result.suggestion.scan.events.length+(result.suggestion.scan.lower?.length||0)
      if(count>1536)throw Error('La lectura supera las 1536 figuras. Elige un fragmento más corto.')
      results.push(result)
    }
    if(!results.length)throw Error('No se distinguieron las notas en este PDF. Prueba a recortar el pentagrama.')
    return {results,skipped,total}
  }
  function mount({found,notice,batch}){
    let generation=0, task,doc,page,render,number=1,turn=0,rect=full,anchor,working=false,title
    const mode=document.getElementById('h-scan-mode')
    const box=$('box'), paper=$('paper'), canvas=$('preview'), field=$('page')
    function clear(){
      ++generation
      working=mode.disabled=false
      render?.cancel()
      task?.destroy().catch(()=>{})
      doc=task=page=render=anchor=null
      canvas.width=canvas.height=0
      box.hidden=true
      document.getElementById('h-choose-scan').hidden=false
      $('replace').hidden=true
      field.value=number=1
      turn=0
      select(full)
    }
    function busy(value){
      working=value
      for(const id of ['read','rotate','full','all'])$(id).disabled=value||!page
      $('prev').disabled=value||number<=1
      $('next').disabled=value||number>=doc?.numPages
      mode.disabled=field.disabled=$('replace').disabled=value
      paper.classList.toggle('loading',value)
      box.setAttribute('aria-busy',String(value))
    }
    function select(area){
      rect=area
      const [l,t,r,b]=area, layer=$('region')
      layer.hidden=area===full
      Object.assign(layer.style,{left:l*100+'%',top:t*100+'%',width:(r-l)*100+'%',height:(b-t)*100+'%'})
      $('action').textContent=area===full?'Escanear página':'Escanear selección'
    }
    function point(e){
      const b=paper.getBoundingClientRect()
      return [clamp((e.clientX-b.left)/b.width),clamp((e.clientY-b.top)/b.height)]
    }
    paper.onpointerdown=e=>{
      if(working||!page||!e.isPrimary||e.button!==0)return
      paper.setPointerCapture(e.pointerId)
      anchor=point(e)
    }
    paper.onpointermove=e=>{
      if(!anchor||!paper.hasPointerCapture(e.pointerId))return
      const [x,y]=point(e),[a,b]=anchor
      select([Math.min(a,x),Math.min(b,y),Math.max(a,x),Math.max(b,y)])
    }
    paper.onpointerup=e=>{
      if(!anchor||!paper.hasPointerCapture(e.pointerId))return
      paper.onpointermove(e)
      anchor=null
      if((rect[2]-rect[0])*paper.clientWidth<12||(rect[3]-rect[1])*paper.clientHeight<7)select(full)
      notice('')
    }
    paper.onpointercancel=()=>{anchor=null;select(full)}
    $('full').onclick=()=>{select(full);notice('')}
    $('contrast').onclick=()=>{
      const dark=paper.classList.toggle('night')
      $('contrast').setAttribute('aria-pressed',String(dark))
    }
    function report(error){
      if(error?.name==='PasswordException')return 'El PDF tiene contraseña. Abre una copia sin protección.'
      return 'No se pudo leer este PDF. Comprueba que el archivo esté completo y se abra en tu dispositivo.'
    }
    async function open(file,{auto=false}={}){
      clear()
      const ticket=generation
      if(!file.size)throw Error('El PDF está vacío.')
      if(file.size>32*1024*1024)throw Error('El PDF supera 32 MB. Exporta solo las páginas del ejercicio.')
      if(!new TextDecoder().decode(await file.slice(0,1024).arrayBuffer()).includes('%PDF-'))
        throw Error('No parece un PDF válido. Revisa el archivo.')
      const [lib,data]=await Promise.all([import('./pdf.min.mjs'),file.arrayBuffer()])
        .catch(()=>{throw Error('No se pudo cargar el lector PDF. Actualiza el navegador y vuelve a intentarlo.')})
      if(ticket!==generation)return
      lib.GlobalWorkerOptions.workerSrc=new URL('pdf.worker.min.mjs',document.baseURI).href
      try{
        task=lib.getDocument({data:new Uint8Array(data),isEvalSupported:false,useWasm:false,
          maxImageSize:32_000_000,canvasMaxAreaInBytes:24_000_000,useSystemFonts:true,
          enableXfa:false,stopAtErrors:false})
        const loaded=await task.promise
        if(ticket!==generation)return
        if(!loaded.numPages)throw Error()
        doc=loaded
      }catch(error){
        if(ticket!==generation)return
        clear()
        throw Error(report(error))
      }
      title=(file.name||'').replace(/\.pdf$/i,'').replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,106)||'Partitura'
      $('title').textContent=title
      $('pages').textContent=field.max=String(doc.numPages)
      $('replace').hidden=false
      $('all').hidden=doc.numPages<2||doc.numPages>24
      document.getElementById('h-choose-scan').hidden=true
      if(!auto){box.hidden=false;await show(1);return}
      busy(true)
      const active=()=>ticket===generation
      try{
        notice('Buscando notación musical en el PDF…')
        const original=await embedded(doc,title,active)
        if(!active())return
        if(original)return original
        const result=await scanAll(ticket,true)
        if(!active())return
        return result
      }catch(error){
        if(!active())return
        box.hidden=false
        await show(1)
        if(!doc||ticket+1!==generation)return
        error.canCrop=true
        throw error
      }finally{
        if(active())busy(false)
      }
    }
    // The preview is small. Render the chosen area again at staff-reading
    // resolution so a single line stays legible even on a large page.
    async function draw(target,area,preview){
      const rotation=(page.rotate+turn)%360
      const base=page.getViewport({scale:1,rotation})
      const [l,t,r,b]=area,w=base.width*(r-l),h=base.height*(b-t)
      if(!Number.isFinite(w+h)||w<=0||h<=0)throw Error()
      const scale=Math.min((preview?1480:3000)/Math.max(w,h),
        Math.sqrt((preview?1_350_000:4_300_000)/(w*h)),12000/Math.max(base.width,base.height))
      const viewport=page.getViewport({scale,rotation})
      target.width=Math.floor(w*scale)
      target.height=Math.floor(h*scale)
      const ctx=target.getContext('2d',{alpha:false,willReadFrequently:!preview})
      if(!target.width||!target.height||!ctx)throw Error()
      const job=render=page.render({canvasContext:ctx,viewport,annotationMode:0,background:'#fff',
        transform:[1,0,0,1,-l*viewport.width,-t*viewport.height]})
      try{await job.promise}finally{if(render===job)render=null}
      return {ctx,scale,view:base}
    }
    async function show(n,rotate=false){
      if(!doc)return
      n=Math.max(1,Math.min(doc.numPages,Math.trunc(Number(n))||number))
      if(n!==number)turn=0
      if(rotate)turn=(turn+90)%360
      number=n
      field.value=String(n)
      const ticket=++generation
      anchor=null
      render?.cancel()
      busy(true)
      select(full)
      notice('Preparando página '+number+'…')
      canvas.width=canvas.height=0
      try{
        page?.cleanup()
        const next=await doc.getPage(n)
        if(ticket!==generation)return
        page=next
        await draw(canvas,full,true)
        if(ticket===generation)notice('')
      }catch(err){
        if(ticket===generation){page=null;notice('No se pudo mostrar esta página. Prueba otra página o una foto.')}
      }finally{if(ticket===generation)busy(false)}
    }
    field.onchange=()=>show(field.value)
    field.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();field.blur()}}
    $('next').onclick=()=>show(number+1)
    $('prev').onclick=()=>show(number-1)
    $('rotate').onclick=()=>show(number,true)
    async function scan(ticket,auto=false,previousMeter){
      const clip=document.createElement('canvas')
      try{
        const {ctx,scale,view}=await draw(clip,rect,false)
        if(ticket!==generation)return
        const pixels=ctx.getImageData(0,0,clip.width,clip.height)
        const choice=auto?'auto':mode.value
        let suggestion=null
        if(root.EizyVector?.read){
          try{
            suggestion=await root.EizyVector.read({page,pixels,title,view,rect,mode:choice,scale,previousMeter})
          }catch{/* No usable encoding. The raster is still available. */}
          if(ticket!==generation)return
        }
        if(!suggestion){
          const text=await page.getTextContent().catch(()=>null)
          if(ticket!==generation)return
          const boxes=project(text?.items,view,rect,scale,clip.width,clip.height)
          const hints=indications(boxes,previousMeter)
          suggestion=root.EizyScan.analyze(pixels,title,choice,hints)
          const {scan}=suggestion
          // Do not propagate an uncertain default to later pages.
          scan.meterHint=hints.initialMeter||(
            suggestion.warnings.some(w=>w.startsWith('Se detectó '))?suggestion.meter:'')
          const slope=Math.tan((scan.rotation||0)*Math.PI/180)
          scan.text=boxes.map(({text,x,y,w,h})=>({text,x,y:y-(x-clip.width/2)*slope,w,h}))
          root.EizyVector?.annotate?.(suggestion,scan.text)
          const bpm=printedTempo(boxes,scan.systems[0])
          if(bpm){
            suggestion.bpm=bpm
            suggestion.warnings=suggestion.warnings.map(w=>w.replace('a 100 BPM','a '+bpm+' BPM'))
          }
        }
        // A compact reference is enough in the correction dialog.
        const ref=document.createElement('canvas'), ratio=Math.min(1,1520/Math.max(clip.width,clip.height))
        ref.width=Math.round(clip.width*ratio)
        ref.height=Math.round(clip.height*ratio)
        ref.getContext('2d').drawImage(clip,0,0,ref.width,ref.height)
        const image=await new Promise(resolve=>ref.toBlob(resolve,'image/jpeg',.91))
        ref.width=ref.height=0
        if(ticket!==generation)return
        if(!image)throw Error('No hay memoria para la vista previa. Recorta un fragmento más pequeño.')
        return {suggestion,image,number}
      }finally{
        clip.width=clip.height=0
      }
    }
    $('read').onclick=async()=>{
      if(working||!page)return
      const ticket=generation
      busy(true)
      notice('Leyendo notas y cifrado de la página '+number+'…')
      try{
        const result=await scan(ticket)
        if(ticket!==generation)return
        notice('')
        found(result.suggestion,result.image,number)
      }catch(error){
        if(ticket===generation)notice(/^(No veo|Falta|Escanea|Recorta|Usa |Encontré|No hay |El límite)/.test(error.message)?
          error.message:'No se pudo leer la melodía. Marca un pentagrama completo en clave de sol y vuelve a intentar.')
      }finally{
        if(ticket===generation)busy(false)
      }
    }
    // Process sequentially to avoid keeping all rasterized pages in memory.
    // Nothing is committed until every page has been accounted for.
    async function scanAll(ticket,auto){
      select(full)
      return pages(doc,{active:()=>ticket===generation,notice,async read(i,previousMeter){
        page?.cleanup()
        const next=await doc.getPage(i)
        if(ticket!==generation)return
        page=next;number=i;turn=0;field.value=i
        return scan(ticket,auto,previousMeter)
      }})
    }
    $('all').onclick=async()=>{
      if(working||!doc||doc.numPages>24)return
      const ticket=generation,initial=number
      busy(true)
      let outcome,message
      try{outcome=await scanAll(ticket,false)}catch(error){message=error.message}
      if(ticket!==generation)return
      await show(initial)
      if(!doc||ticket+1!==generation)return
      if(outcome)batch(outcome.results,outcome.skipped)
      else notice(message||'Se interrumpió la lectura del PDF. Prueba por páginas.')
    }
    return {open,clear}
  }
  root.EizyPDF={mount,supports}
  if(typeof module==='object')module.exports={...root.EizyPDF,embedded,project,indications,printedTempo,pages}
})(globalThis)
