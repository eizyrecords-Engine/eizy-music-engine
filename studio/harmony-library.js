/* Account library on the hosted edition. Offline files stay on this device.
   Only a deliberately published snapshot is returned by the community API. */
;(function(root){
  'use strict'
  const $=name=>document.getElementById('h-'+name)
  const node=(tag,label)=>{const n=document.createElement(tag);n.textContent=label;return n}
  const notify=text=>{document.getElementById('saveState').textContent=text}
  const message=text=>{$('shelf-status').textContent=text}
  const localDB=()=>new Promise((ok,no)=>{
    const request=indexedDB.open('eizy-studio-library',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('scores',{keyPath:'id'})
    request.onsuccess=()=>ok(request.result)
    request.onerror=()=>no(Error('El navegador no permite guardar. Exporta MusicXML.'))
  })
  async function local(action,...args){
    const db=await localDB()
    try{return await new Promise((ok,no)=>{
      const tx=db.transaction('scores',action.startsWith('get')?'readonly':'readwrite')
      const req=tx.objectStore('scores')[action](...args)
      tx.oncomplete=()=>ok(req.result)
      tx.onabort=()=>no(Error('No se pudo guardar en este dispositivo. Exporta MusicXML.'))
    })}finally{db.close()}
  }
  async function api(path,method='GET',input){
    const r=await fetch('api/'+path,{method,headers:{'Content-Type':'application/json','X-Eizy':'studio'},cache:'no-store',body:JSON.stringify(input)})
    if(!r.headers.get('content-type')?.includes('application/json')) throw Error('Biblioteca en línea no disponible.')
    const result=await r.json()
    if(!r.ok)throw Error(result.error||'No se pudo conectar con la biblioteca.')
    return result
  }
  function mount({pause,openPanel,capture,restore,warning}){
    let account=false, host=false,current=null, tab='own',page=0,toShare,sequence=0,queue=Promise.resolve()
    const session=(location.protocol==='https:'?api('session'):Promise.resolve(null)).then(r=>{
      host=r?.library===1;account=host&&r.signedIn
      if(account)notify('Mi biblioteca')
    }).catch(()=>{})
    const shelf=$('shelf'),list=$('shelf-items')
    const enabled=()=>tab==='own'&&account
    function button(parent,label,callback,style='outline'){
      const b=node('button',label)
      b.className=style
      b.onclick=async()=>{
        b.disabled=true
        try{await callback(b)}catch(err){message(err.message)}
        finally{b.disabled=false}
      }
      parent.append(b)
      return b
    }
    function save(manual=false){
      if(!current&&!manual)return queue
      const data=capture()
      if(!data)return queue
      const id=current||=crypto.randomUUID()
      notify('Guardando…')
      const job=queue.then(async()=>{
        await session
        if(account) await api('scores/'+id,'PUT',data)
        else await local('put',{id,data,title:data.score.title,changed:Date.now()})
        if(id===current)notify(account?'Guardado en tu cuenta':'Guardado aquí')
        return true
      })
      queue=job.catch(error=>{
        notify('Sin guardar')
        if(shelf.open)message(error.message)
        else warning(error.message)
        return false
      })
      return queue
    }
    function set(id){current=id||null}
    function start(){set(crypto.randomUUID());save()}
    async function show(mode,offset=0){
      const seq=++sequence
      tab=mode;page=offset
      pause()
      if(!shelf.open)shelf.showModal()
      const world=mode==='world', device=mode==='device'
      $('shelf-title').textContent=world?'Mundo':'Biblioteca'
      $('save').hidden=world||device
      $('own').setAttribute('aria-pressed',!world)
      $('world').setAttribute('aria-pressed',world)
      $('store-info').textContent=''
      list.replaceChildren()
      $('prev').hidden=$('next').hidden=$('login').hidden=true
      message('Buscando partituras…')
      await session
      await queue
      if(seq!==sequence)return
      $('login').hidden=!host||account
      $('login').href='/signin-with-chatgpt?return_to='+encodeURIComponent('/studio/#harmony')
      $('store-info').textContent=world?'Versiones que sus autores han decidido compartir. Abre una para practicar sin cambiar el original.':
        enabled()?'Tus arreglos se guardan en privado. Solo se comparte la versión que publiques.':
        'Guardado local en este navegador. Cualquier persona con acceso a este perfil puede abrirlo. Inicia sesión para guardar nuevos arreglos en tu cuenta.'
      if(!host&&world){
        message('La comunidad funciona en la edición en línea de EIZY Studio.')
        return
      }
      try{
        let result
        if(enabled()||world)result=await api((world?'world':'scores')+'?skip='+page)
        else{
          const all=(await local('getAll')).sort((a,b)=>b.changed-a.changed)
          result={items:all.slice(page,page+40),more:all.length>page+40}
        }
        if(seq!==sequence)return
        if(!world&&account) button(list,device?'Volver a mi cuenta':'Guardados en este dispositivo',()=>show(device?'own':'device'),'ghost')
        message(result.items.length?'':world?'Aún no hay partituras públicas.':'Aún no hay partituras guardadas.')
        $('prev').hidden=!offset;$('next').hidden=!result.more
        for(const entry of result.items){
          const block=node('article',''),top=node('div',''),tools=node('div','')
          top.className='score-caption';tools.className='score-tools'
          const date=new Date(entry.changed).toLocaleDateString('es-EC',{day:'numeric',month:'short',year:'numeric'})
          const info=world?entry.author:entry.share?'Versión pública':enabled()?'Privada':'En este dispositivo'
          top.append(node('h3',entry.title),node('p',info+' · '+date))
          button(tools,'Abrir',async()=>{
            const source=world?await api('world/'+entry.share):enabled()?await api('scores/'+entry.id):await local('get',entry.id)
            if(!source)throw Error('No se encontró el arreglo.')
            if(!openPanel())throw Error('Termina la grabación para abrir una partitura.')
            restore(source.data)
            set(world||device?null:entry.id)
            notify(world?'Versión de Mundo':device?'Copia local':account?'Mi biblioteca':'En este dispositivo')
            shelf.close()
          },'primary')
          if(enabled())button(tools,entry.share?'Actualizar versión':'Publicar',()=>{
            toShare=entry
            $('public-title').textContent=entry.title
            $('rights').checked=false
            $('pub-status').textContent=''
            $('publish').showModal()
          })
          if(entry.share)button(tools,'Copiar enlace',async()=>{
            const link=new URL('./',location.href)
            link.hash='mundo/'+entry.share
            try{await navigator.clipboard.writeText(link.href);message('Enlace copiado.')}catch{message(link.href)}
          })
          if(enabled()&&entry.share)button(tools,'Retirar',async()=>{
            if(!confirm('¿Retirar esta versión de Mundo? Dejará de funcionar el enlace público.'))return
            await api('publish/'+entry.id,'DELETE');await show(tab,page)
          })
          if(!world)button(tools,'Eliminar',async()=>{
            if(!confirm('¿Eliminar «'+entry.title+'» y retirar su publicación si existe?'))return
            if(enabled())await api('scores/'+entry.id,'DELETE')
            else await local('delete',entry.id)
            if(current===entry.id){set();notify('Sesión local')}
            await show(tab)
          },'ghost')
          block.append(top,tools);list.append(block)
        }
      }catch(err){message(err.message)}
    }
    $('public-form').onsubmit=async e=>{
      e.preventDefault()
      const b=e.submitter
      b.disabled=true
      try{
        await api('publish/'+toShare.id,'PUT',{author:$('author').value,rights:$('rights').checked})
        $('publish').close();await show('own');message('Versión publicada en EIZY Mundo. Ya puedes copiar su enlace.')
      }catch(err){$('pub-status').textContent=err.message}
      finally{b.disabled=false}
    }
    $('save').onclick=async()=>{
      if(!openPanel())return message('Termina la operación actual.')
      if(await save(true)){await show('own');message('Arreglo guardado.')}
    }
    $('own').onclick=document.getElementById('libraryTab').onclick=()=>show('own')
    $('world').onclick=document.getElementById('worldTab').onclick=()=>show('world')
    $('prev').onclick=()=>show(tab,Math.max(0,page-40));$('next').onclick=()=>show(tab,page+40)
    async function follow(){
      if(location.hash==='#mundo')return show('world')
      const id=location.hash.match(/^#mundo\/([0-9a-f-]{36})$/)?.[1]
      if(!id)return
      try{
        const r=await api('world/'+id)
        if(!openPanel())return
        restore(r.data);set();notify('Versión de Mundo')
        if(shelf.open)shelf.close()
      }catch(error){warning(error.message)}
    }
    addEventListener('hashchange',follow)
    if(location.hash.startsWith('#mundo'))queueMicrotask(follow)
    return {save,start,set}
  }
  root.EizyLibrary={mount}
})(globalThis)
