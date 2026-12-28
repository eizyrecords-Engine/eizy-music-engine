import { library } from './library.mjs'
const assets=/*ASSET_MAP*/{}
export default {
 async fetch(req,env){
  const url=new URL(req.url)
  if(url.pathname==='/')return Response.redirect(url.origin+'/studio/#harmony',302)
  if(url.pathname==='/studio')return Response.redirect(url.origin+'/studio/'+url.search,308)
  if(url.pathname.startsWith('/studio/api/')){
   try {
    const owner=req.headers.get('oai-authenticated-user-id')
    return await library(req,env.DB,owner)
   } catch{return Response.json({error:'No se pudo consultar la biblioteca. Inténtalo de nuevo.'},{status:503,headers:{'Cache-Control':'no-store'}})}
  }
  const name=url.pathname.slice(8)||'index.html'
  if(!url.pathname.startsWith('/studio/')||!Object.hasOwn(assets,name)||!['GET','HEAD'].includes(req.method))return new Response('No disponible',{status:404})
  const [type,encoded,text]=assets[name]
  const bytes=text?encoded:Uint8Array.from(atob(encoded), c=>c.charCodeAt(0))
  return new Response(req.method==='HEAD'?null:bytes,{headers:{
    'Content-Type':type,'X-Content-Type-Options':'nosniff','Cache-Control':'no-cache',
    'Permissions-Policy':'microphone=(self), camera=()','Referrer-Policy':'same-origin',
    'Content-Security-Policy':"default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; worker-src 'self'; base-uri 'none'; object-src 'none'"
  }})
 }
}
