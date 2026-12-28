/* EIZY Harmony. PDF.js paints a single page into a local canvas. Neither the
   PDF nor the reference clips become part of the saved arrangement. */
;(function(root){
  'use strict'
  const supports=f=>f?.type==='application/pdf'||/\.pdf$/i.test(f?.name||'')
  const clamp=n=>Math.max(0,Math.min(1,n))
  const full=[0,0,1,1]
  const $=id=>document.getElementById('h-pdf-'+id)
  function mount({found,notice,batch}){
    let generation=0, task,doc,page,render,number=1,turn=0,rect=full,anchor,working=false,title
    const box=$('box'), paper=$('paper'), canvas=$('preview'), field=$('page')
    function clear(){
      ++generation
      render?.cancel()
      task?.destroy().catch(()=>{})
      doc=task=page=render=anchor=null
      canvas.width=canvas.height=0
      box.hidden=true
      document.getElementById('h-choose-scan').hidden=false
      $('replace').hidden=$('back').hidden=true
      field.value=number=1
      turn=0
      select(full)
    }
    function busy(value){
      working=value
      for(const id of ['read','rotate','full','all','back'])$(id).disabled=value||!page
      $('prev').disabled=value||number<=1
      $('next').disabled=value||number>=doc?.numPages
      field.disabled=$('replace').disabled=value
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
    async function open(file){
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
      box.hidden=false
      await show(1)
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
      return ctx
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
    async function scan(ticket){
      const clip=document.createElement('canvas')
      try{
        const ctx=await draw(clip,rect,false)
        if(ticket!==generation)return
        const pixels=ctx.getImageData(0,0,clip.width,clip.height)
        const suggestion=root.EizyScan.analyze(pixels,title)
        const view=page.getViewport({scale:1,rotation:(page.rotate+turn)%360})
        const scale=Math.min(3000/Math.max(view.width*(rect[2]-rect[0]),view.height*(rect[3]-rect[1])),
          Math.sqrt(4300000/(view.width*view.height*(rect[2]-rect[0])*(rect[3]-rect[1]))),12000/Math.max(view.width,view.height))
        // Convert PDF baseline coordinates to the exact, deskewed clip
        // used by the optical reader. Scanned PDFs can lack a text layer.
        const text=await page.getTextContent().catch(()=>null)
        if(ticket!==generation)return
        suggestion.scan.text=(text?.items||[]).flatMap(t=>{
          if(!t.str?.trim()||!t.transform)return []
          const [px,py]=view.convertToViewportPoint(t.transform[4],t.transform[5])
          const x=(px-rect[0]*view.width)*scale
          const y=(py-rect[1]*view.height-t.height*.88)*scale-
            (x-clip.width/2)*Math.tan((suggestion.scan.rotation||0)*Math.PI/180)
          return x>=-1 && y>=-1 && x<=clip.width && y<=clip.height?[{text:t.str,x,y,w:t.width*scale,h:t.height*scale}]:[]
        })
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
      notice('Leyendo melodía y cifrado de la página '+number+'…')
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
    // Sequential processing bounds memory on phones. Commit only after a
    // complete pass. Cancellation leaves the previously opened work intact.
    $('all').onclick=async()=>{
      if(working||!doc||doc.numPages>24)return
      const ticket=generation,results=[],skipped=[],total=doc.numPages,initial=number
      busy(true)
      select(full)
      let count=0
      try{
        for(let i=1;i<=total;i++){
          notice('Leyendo página '+i+' de '+total+'…')
          page?.cleanup()
          const next=await doc.getPage(i)
          if(ticket!==generation)return
          page=next;number=i;turn=0;field.value=i
          let result
          try{result=await scan(ticket)}catch{skipped.push(i)}
          if(ticket!==generation)return
          if(!result)continue
          count+=result.suggestion.scan.events.length
          if(count>1536)throw Error('Se superaron 1536 figuras. Escanea las páginas en grupos más pequeños.')
          results.push(result)
        }
        await show(initial)
        if(!doc||ticket+1!==generation)return
        if(!results.length){notice('No se reconoció la melodía en ninguna página. Prueba una selección más cercana.');return}
        batch(results,skipped)
      }catch(error){
        if(ticket!==generation)return
        await show(initial)
        if(doc&&ticket+1===generation)notice(error.message.startsWith('Se superaron')?error.message:'Se interrumpió la lectura del PDF. Prueba por páginas.')
      }
    }
    function more(){
      $('all').hidden=true
      $('replace').hidden=true
      $('back').hidden=false
      show(number+1)
    }
    return {open,clear,more}
  }
  root.EizyPDF={mount,supports}
  if(typeof module==='object')module.exports=root.EizyPDF
})(globalThis)
