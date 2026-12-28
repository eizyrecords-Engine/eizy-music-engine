/* Local optical reader for a single printed treble melody. Image pixels are
   discarded after analysis. Results are suggestions for the note editor. */
(function (root) {
  'use strict'
  const maxPixels = 5_000_000, maxBytes = 16 * 1024 * 1024
  const fail = message => { throw Error(message) }
  const supports = file => /^(image\/(png|jpeg|webp))$/i.test(file?.type) ||
    /\.(png|jpe?g|webp)$/i.test(file?.name)
  const round = Math.round, min = Math.min, max = Math.max, abs = Math.abs

  // Compare pixels with their local background, to tolerate shadows and
  // different page colours. A dark page is inverted before thresholding.
  function binarize(data, w, h) {
    const gray = new Uint8Array(w*h), stride = w+1
    let sum = 0
    for (let i=0; i<gray.length; i++) {
      const j = i*4
      const luma = (data[j]*77+data[j+1]*150+data[j+2]*29) >> 8
      gray[i] = 255-round((255-luma)*data[j+3]/255)
      sum += gray[i]
    }
    const integral = new Uint32Array(stride*(h+1))
    const invert = sum < gray.length*118
    for (let y=0; y<h; y++) {
      let row = 0
      for (let x=0; x<w; x++) {
        const i = y*w+x, j = y*stride+x+1
        if (invert) gray[i] = 255-gray[i]
        row += gray[i]
        integral[j+stride] = integral[j]+row
      }
    }
    const radius = max(15,round(max(w,h)/70))
    for (let y=0; y<h; y++) {
      const a = max(0,y-radius)*stride, b = min(h,y+radius+1)*stride
      for (let x=0; x<w; x++) {
        const l = max(0,x-radius), r = min(w,x+radius+1)
        const mean = (integral[b+r]-integral[b+l]-integral[a+r]+integral[a+l])/((r-l)*((b-a)/stride))
        const i = y*w+x
        gray[i] = gray[i] < mean-14 && gray[i] < 223 ? 1 : 0
      }
    }
    return gray
  }

  // A slanted staff concentrates ink along five parallel lines. Estimate
  // the horizontal shear using sparse columns and refine to a fraction of
  // one pixel of rise across the page.
  function deskew(ink,w,h) {
    const dx = max(1,Math.ceil(w/280)), points = []
    for (let x=0; x<w; x+=dx) {
      const ys = []
      for (let p=x; p<ink.length; p+=w) if (ink[p]) ys.push((p-x)/w)
      points.push(ys)
    }
    const range = Math.ceil(.09*w), projection = new Uint16Array(h+2*range+16)
    let best = -1, rise = 0
    function test(d) {
      projection.fill(0)
      for (let x=0; x<points.length; x++) {
        const offset = range+8-round(x*dx*d/w)
        for (const y of points[x]) projection[y+offset]++
      }
      let strength = 0
      for (let y=1; y<projection.length; y++) {
        const count = projection[y]+projection[y-1]
        if (count>points.length*.35) strength += count*count*count
      }
      if (strength>best || (strength===best && abs(d)<abs(rise))) { best=strength; rise=d }
    }
    for (let d=0; d<=range; d+=3) { test(d); if (d) test(-d) }
    const rough = rise
    for (let j=-6; j<=6; j++) test(rough+j*.5)
    if (!rise) return { pixels:ink, rotation:0 }
    const pixels = new Uint8Array(ink.length)
    for (let x=0; x<w; x++) {
      const shift = round(x*rise/w)-round(rise/2)
      for (let y=max(0,-shift); y<h-max(0,shift); y++) pixels[y*w+x] = ink[(y+shift)*w+x]
    }
    return { pixels, rotation:round(100*Math.atan(rise/w)*180/Math.PI)/100 }
  }

  function findStaves(pixels,w,h) {
    const rows = [], line = new Uint8Array(h)
    let row
    for (let y=0; y<h; y++) {
      let count=0
      for (let i=y*w; i<(y+1)*w; i++) count+=pixels[i]
      if (count<w*.27) { row=null; continue }
      if (!row) { row={ sum:0, mass:0, width:0 }; rows.push(row) }
      row.sum+=count*y; row.mass+=count; row.width++
      line[y]=1
    }
    const staff = []
    for (let i=0; i+4<rows.length; i++) {
      const lines=rows.slice(i,i+5), centers=lines.map(r=>r.sum/r.mass)
      const top=centers[0], gap=(centers[4]-top)/4
      if (gap<4 || gap>min(110,w/9)) continue
      if (lines.some((r,j)=>r.width>gap*.45 || abs(top+j*gap-centers[j])>max(.8,.12*gap))) continue
      const xs=[]
      for (let x=0; x<w; x++) {
        let hits=0
        for (const y of centers) {
          const k=round(y)*w+x
          hits += pixels[k] || pixels[k-w] || pixels[k+w] || 0
        }
        if (hits>=4) xs.push(x)
      }
      if (xs.length<w*.29) continue
      staff.push({top,gap,left:xs[0],right:xs.at(-1)})
      i+=4
    }
    if (!staff.length) fail('No veo cinco líneas paralelas. Recorta la melodía en clave de sol y prueba con una foto recta y nítida.')
    if (staff.some(s=>s.gap<5.8)) fail('Falta resolución. Acércate al pentagrama hasta distinguir bien las notas.')
    if (staff.length>32) fail('Escanea menos pentagramas por imagen.')
    return {staff, line}
  }

  // Collect long vertical strokes, grouping adjacent pixels of a stem.
  // A barline spans the whole staff and has no head at either end.
  function stems(dot,staff) {
    const {top,gap:g,left,right}=staff, runs=[]
    for (let x=left; x<=right; x++) {
      const stop=round(top+10*g)
      let y=round(top-6*g)
      while (y<stop) {
        if (!dot(x,y)) { y++; continue }
        const a=y
        while (y<stop && dot(x,y)) y++
        if (y-a<2*g || y-a>6.3*g) continue
        const prev=runs.at(-1)
        if (prev && x===prev.end+1 && abs(a-prev.a)<g*.85 && abs(y-1-prev.b)<g*.85) {
          prev.end=x; prev.a=min(prev.a,a); prev.b=max(prev.b,y-1)
        } else runs.push({start:x,end:x,a,b:y-1})
      }
    }
    return runs.filter(s=>s.end-s.start<g*.42).map(s=>({...s,x:(s.start+s.end)/2}))
  }

  // Score the ink of an oval against its outline, ignoring the five staff
  // lines. Also test hollow noteheads, whose cut-out leans up to the right.
  function template(dot,line,g,cx,cy,whole) {
    const radius=whole ? .81 : .595, step=max(1,Math.floor(g/12))
    let full=0, filled=0, inner=0, cut=0, outer=0, extra=0
    for (let y=round(cy-.74*g); y<=cy+.74*g; y+=step) {
      if (line[y]) continue
      const v=(y-cy)/g
      for (let x=round(cx-g*(radius+.19)); x<=cx+g*(radius+.19); x+=step) {
        const u=(x-cx)/g, ink=dot(x,y)
        const r=(u/radius)**2+((v+(whole?0:.25)*u)/.48)**2
        const eye=whole ? (u/.35)**2+((v-.30*u)/.36)**2 : (u/.395)**2+((v+.55*u)/.18)**2
        if (r<1.03) {
          full++; filled+=ink
          if (eye<1) { inner++; cut+=1-ink }
        } else if (r>1.34 && (abs(v)>.17 || abs(u)>.74)) {
          outer++; extra+=ink
        }
      }
    }
    if (full<4 || !outer) return {score:0}
    const solid=filled/full, hollow=(filled-inner+2*cut)/full
    const loss=extra/outer
    if (whole && (!inner || cut<inner*.28 || loss>.20)) return {score:0}
    const open=whole || (inner>0 && cut/inner>.55 && solid<.81)
    return {score:(open?hollow:solid)-loss*.95, open}
  }

  function staffNotes(pixels,w,h,line,staff) {
    const {top,gap:g,left,right}=staff
    const dot=(x,y)=> x>=0 && y>=0 && x<w && y<h ? pixels[y*w+x] : 0
    const strokes=stems(dot,staff), candidates=[]
    // The top line of the treble staff is F5, diatonic degree 38.
    function head(x,y,stem,up) {
      const pos=round((y-top)*2/g)
      if (pos < -6 || pos > 14 || x<left || x>right) return
      const cy=top+pos*g*.5
      // Outlying oval letters in lyrics or chord symbols can resemble
      // notes, but only real notes have the required ledger line.
      if (pos<=-2 || pos>=10) {
        const ledger=round(top+(pos<0?-1:5)*g)
        let covered=0
        for (let j=-round(.82*g); j<=round(.82*g); j++) {
          const u=round(x)+j
          covered+=dot(u,ledger)||dot(u,ledger-1)||dot(u,ledger+1)
        }
        if (covered<1.38*g) return
      }
      let res=template(dot,line,g,x,cy,!stem)
      if (stem && res.score<.73) {
        // Optical text-sized fonts and engraving fonts have different head
        // weights. Rasterization can also offset their centres a little.
        for (const shift of [-.08,0,.08]) {
          const alt=template(dot,line,g*1.14,x,cy+shift*g,false)
          if (alt.score>res.score) res=alt
        }
      }
      if (res.score < (stem ? .62 : .71)) return
      const degree=38-pos
      const midi=(Math.floor(degree/7)+1)*12+[0,2,4,5,7,9,11][degree%7]
      candidates.push({x,y:cy,midi,stem,up,score:res.score,dur:stem?(res.open?2:1):4})
    }
    for (const s of strokes) {
      for (const up of [true,false]) {
        const y=up ? s.b-.24*g : s.a+.24*g
        for (const offset of [.48,.57]) {
          const x=s.x+g*offset*(up?-1:1)
          head(x,y,s,up)
          head(x,y+.38*g,s,up)
          head(x,y-.38*g,s,up)
        }
      }
    }
    // Whole notes lack stems. Use a coarse screen before matching the
    // hollow ellipse so wide high-resolution pages stay inexpensive.
    for (let pos=-4; pos<=12; pos++) {
      const y=top+pos*g*.5
      for (let x=left; x<right; x+=max(1,round(g/8))) {
        if (dot(round(x-.61*g),round(y+.19*g)) && dot(round(x+.61*g),round(y-.19*g)) &&
            !(dot(x,round(y+.23*g)) && dot(x,round(y-.23*g)))) head(x,y,null,false)
      }
    }
    candidates.sort((a,b)=>b.score-a.score)
    const chosen=[]
    for (const n of candidates) {
      if (chosen.some(c=>abs(c.x-n.x)<1.03*g || (n.stem && n.stem===c.stem))) continue
      chosen.push(n)
    }
    chosen.sort((a,b)=>a.x-b.x)
    // Count thick horizontal stripes close to a stem tip. This separates
    // beams from thin staff lines and handles slopes between beamed notes.
    for (const n of chosen) {
      if (n.dur!==1) continue
      const {x,a,b}=n.stem, sign=n.up?1:-1, tip=n.up?a:b
      let beams=0
      for (const side of [-1,1]) {
        let runs=0, height=0
        for (let k=0; k<=round(1.55*g); k++) {
          const y=tip+sign*k
          let width=0
          for (let j=round(.2*g); j<=.72*g; j++) width+=dot(round(x+side*j),y)
          if (width>=g*.34) {
            height++
            if (height===max(2,Math.ceil(g*.35))) runs++
          } else height=0
        }
        beams=max(beams,runs)
      }
      // A single flag curls off to the right even when the stem points
      // down. Follow that short diagonal, excluding the staff lines.
      if (!beams) {
        let hits=0,total=0,near=0,far=0
        for (let k=round(.43*g); k<round(1.86*g); k++) {
          const y=tip+sign*k
          if (line[y]) continue
          total++
          let ink=0
          for (let u=round(.2*g); u<=round(.86*g); u++) if (dot(round(x)+u,y)) {
            ink++
            if (k<g && u<.54*g) near++
            if (k>g && u>.42*g) far++
          }
          if (ink>=.12*g) hits++
        }
        if (total>2 && hits>=.52*total && near && far) beams=1
      }
      n.dur/=2**min(2,beams)
    }
    return chosen
  }

  function analyze({width:w,height:h,data},title='Melodía escaneada') {
    if (!Number.isInteger(w) || !Number.isInteger(h) || w<80 || h<30 || max(w,h)>3000 || w*h>maxPixels || data?.length!==4*w*h)
      fail('Usa una imagen nítida con un pentagrama completo y algo de margen.')
    const {pixels,rotation}=deskew(binarize(data,w,h),w,h)
    const {staff,line}=findStaves(pixels,w,h)
    const notes=[]
    let at=0
    for (const [i,s] of staff.entries()) {
      // Do not count ledger notes twice on closely spaced systems.
      const prev=staff[i-1], next=staff[i+1]
      const upper=prev ? (s.top+prev.top+4*prev.gap)/2 : 0
      const lower=next ? (s.top+4*s.gap+next.top)/2 : h
      for (const {midi,dur,y} of staffNotes(pixels,w,h,line,s)) {
        if (y<upper || y>=lower) continue
        notes.push({midi,dur,at})
        at+=dur
        if (at>4096 || notes.length>10000) fail('Recorta la imagen y escanea un fragmento más corto.')
      }
    }
    if (!notes.length) fail('Encontré el pentagrama, pero no notas claras. Usa un recorte con más resolución o importa MusicXML.')
    const warnings=[
      'Lectura aproximada en clave de sol. Revisa las alturas y el ritmo antes de tocar.',
      'Se propone 4/4 a 100 BPM. Se omiten silencios, puntillos, ligaduras, armadura y alteraciones. El cifrado se estima a partir de la melodía.'
    ]
    if (staff.some(s=>s.gap<8)) warnings.push('Imagen de baja resolución. Prueba una foto más cercana si faltan notas.')
    if (staff.length>1) warnings.push('Se leyeron los pentagramas de arriba abajo. Para piano, recorta solo la melodía.')
    return {title,meter:'4/4',barBeats:4,key:root.EizyHarmonyImport.estimatedKey(notes),bpm:100,beats:Math.ceil(at/4)*4,
      notes,parts:[],partIndex:0,pickup:0,chords:[],warnings,scan:{staves:staff.length,rotation}}
  }

  async function read(file) {
    if (!supports(file) || !file.size) fail('Elige una imagen PNG, JPG o WebP de la partitura.')
    if (file.size>maxBytes) fail('La foto supera 16 MB. Recorta la parte de la melodía.')
    const b=new Uint8Array(await file.slice(0,12).arrayBuffer())
    const has=(i,...bytes)=>bytes.every((n,j)=>n===b[i+j])
    if (!has(0,137,80,78,71,13,10,26,10) && !has(0,255,216,255) && !(has(0,82,73,70,70) && has(8,87,69,66,80)))
      fail('El contenido de la imagen no es PNG, JPG ni WebP.')
    const image=new Image(), url=URL.createObjectURL(file)
    try {
      image.src=url
      try { await image.decode() } catch { fail('No se pudo abrir la foto. Vuelve a guardarla como PNG o JPG.') }
      const w=image.naturalWidth,h=image.naturalHeight
      if (!w || !h || w*h>65_000_000) fail('Recorta la foto a un máximo de 65 megapíxeles.')
      const ratio=min(1,3000/max(w,h),Math.sqrt(maxPixels/(w*h)))
      const canvas=document.createElement('canvas')
      canvas.width=Math.floor(w*ratio); canvas.height=Math.floor(h*ratio)
      if (!canvas.width || !canvas.height) fail('Recorta la imagen al área de la partitura.')
      const ctx=canvas.getContext('2d',{willReadFrequently:true})
      if (!ctx) fail('No hay memoria para leer la fotografía. Prueba con un recorte.')
      ctx.drawImage(image,0,0,canvas.width,canvas.height)
      const pixels=ctx.getImageData(0,0,canvas.width,canvas.height)
      canvas.width=canvas.height=0
      const title=(file.name||'').replace(/\.[^.]*$/,'').replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,120)
      return analyze(pixels,title||'Melodía escaneada')
    } finally {
      image.removeAttribute('src')
      URL.revokeObjectURL(url)
    }
  }
  const api={supports, read, analyze}
  root.EizyScan=api
  if (typeof module==='object') module.exports=api
})(globalThis)
