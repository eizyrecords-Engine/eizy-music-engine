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
    let bright=0
    for (let y=0; y<h; y++) {
      let row = 0
      for (let x=0; x<w; x++) {
        const i = y*w+x, j = y*stride+x+1
        if (invert) gray[i] = 255-gray[i]
        if(gray[i]>237)bright++
        row += gray[i]
        integral[j+stride] = integral[j]+row
      }
    }
    const paper=bright>.67*gray.length
    const radius = max(15,round(max(w,h)/70))
    for (let y=0; y<h; y++) {
      const a = max(0,y-radius)*stride, b = min(h,y+radius+1)*stride
      for (let x=0; x<w; x++) {
        const l = max(0,x-radius), r = min(w,x+radius+1)
        const mean = (integral[b+r]-integral[b+l]-integral[a+r]+integral[a+l])/((r-l)*((b-a)/stride))
        const i = y*w+x
        gray[i] = (paper && gray[i]<201 || gray[i] < mean-14) && gray[i] < 223 ? 1 : 0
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
    const masses=new Uint32Array(h)
    let row
    for (let y=0; y<h; y++) {
      let count=0
      for (let i=y*w; i<(y+1)*w; i++) count+=pixels[i]
      masses[y]=count
    }
    for(let y=0;y<h;y++){
      const count=masses[y]
      let peak=count
      for(let i=max(0,y-5);i<=min(h-1,y+5);i++)peak=max(peak,masses[i])
      if (count<w*.34 || count<.61*peak) { row=null; continue }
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
      // Black scanner gutters also span the five ordinates. Keep only
      // the widest continuous staff, allowing small breaks in a print.
      let first=0, left=0, right=0
      for(let j=1;j<=xs.length;j++){
        if(j<xs.length && xs[j]-xs[j-1]<2*gap)continue
        if(xs[j-1]-xs[first]>right-left){left=xs[first];right=xs[j-1]}
        first=j
      }
      if(right-left<w*.27)continue
      staff.push({top,gap,left,right})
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

  function staffNotes(pixels,w,h,line,staff,dark) {
    const {top,gap:g,left,right}=staff
    const dot=(x,y)=> x>=0 && y>=0 && x<w && y<h ? pixels[y*w+x] : 0
    const strokes=stems(dot,staff), candidates=[]
    // The top line of the treble staff is F5, diatonic degree 38.
    function pitch(pos){
      const degree=38-pos
      return (Math.floor(degree/7)+1)*12+[0,2,4,5,7,9,11][degree%7]
    }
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
      const midi=pitch(pos)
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
      if (chosen.some(c=>abs(c.x-n.x)<1.03*g || (n.stem && c.stem&&abs(n.stem.x-c.stem.x)<g*.22))) continue
      chosen.push(n)
    }
    chosen.sort((a,b)=>a.x-b.x)
    // Count thick horizontal stripes close to a stem tip. This separates
    // beams from thin staff lines and handles slopes between beamed notes.
    for (const n of chosen) {
      if (n.dur!==1) continue
      // The central cut-out of a half note survives at low resolution
      // even when the full ellipse score favours a filled head.
      let open=0,inner=0
      for(let u=-round(.22*g);u<=round(.22*g);u++){
        const y=round(n.y-.48*u)
        if(line[y])continue
        inner++
        if(!dot(round(n.x)+u,y)||!dot(round(n.x)+u,y-1)||!dot(round(n.x)+u,y+1))open++
      }
      if(inner>=2 && open/inner>.72){n.dur=2;continue}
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
      if(beams){
        // A sloping beam can look like a single thick band. Integrate its
        // ink in parallel slices. Use the median to ignore intersecting stems.
        for(const side of [-1,1]){
          const density=[]
          for(let j=round(.25*g);j<=.88*g;j++){
            let amount=0
            for(let k=0;k<=round(2.18*g);k++){
              const y=tip+sign*k
              if(dark(round(x+side*j),y))amount++
            }
            density.push(amount)
          }
          const weight=density.sort((a,b)=>a-b)[Math.floor(density.length/2)]/g
          if(weight>=1.57 && b-a>2.9*g)beams=3
          else if(weight>=.97)beams=max(beams,2)
        }
      }
      n.dur/=2**min(3,beams)
    }
    // On an upward shared stem the first head found at the stem end is
    // the lower chord tone. Select an additional, independently matched
    // head on the same stem when it is clearly higher (melody staff).
    for(const n of chosen){
      if(!n.up || !n.stem || n.stem.b-n.stem.a<4.3*g)continue
      const pos=round((n.stem.a+3.5*g-top)*2/g)
      const bottom=round((n.y-top)*2/g)
      let confidence=.64
      for(let p=max(-6,pos-1);p<=min(pos+1,bottom-2);p++){
        const cy=top+p*.5*g
        for(const dx of [.48,.57]){
          const cx=n.stem.x-dx*g
          const {score}=template(dot,line,g,cx,cy,false)
          if(score<=confidence)continue
          n.y=cy;n.x=cx;n.midi=pitch(p)
          confidence=score
        }
      }
    }
    return chosen
  }


  // Twelve rows of eight ink-density samples, measured on the Bravura
  // edition bundled with Studio (Steinberg, SIL OFL, Bravura-LICENSE.txt).
  // The profiles classify isolated components, not entire score images.
  const profiles={
    bass:[2.8,-1.08,3.64,'044650004100852676206814896059104940592300006827000076000001920000065000003600000450000042000000'],
    quarter:[1.08,-1.52,3.04,'073000000287100000399500005999600599982028999100017970000126940049999961899732332794000000363000'],
    eighth:[1.0,-0.72,1.76,'277400158999028689997993157638900000196000005930000088000003960000059300000880000029500000372000'],
    sixteenth:[1.28,-0.76,2.8,'005750150199969500144292000004701420083089946800377694000004910000085000004910000086000002720000'],
    flat:[0.92,-1.76,2.48,'670000007800000077000000670000006700000066034410698668956810049956000694570278305977300036200000'],
    natural:[0.68,-1.4,2.76,'760000009800000098000001996678989998769898100098980001989967899899998898331000980000009800000087'],
    sharp:[1.04,-1.4,2.8,'011006000530070005300754067689969997682056300600052007541666899699986810563007000530070004300100'],
    two:[1.64,-1.04,2.08,'036686103910299289800997999109986990399704207992000496100055100106976306399999957859999261026730'],
    three:[1.56,-1.04,2.04,'015763003931597079910993799119932760499100469710002489712630299579900997998019966960699215898610'],
    four:[1.72,-1.04,2.04,'003776000059930000696220008927300295593006829930192299306623994267779986000299300003994000299992'],
    six:[1.6,-1.04,2.04,'002666200494299119905992598039707970010099758840999439938990089769800798399008960692299200588720'],
    eight:[1.64,-1.04,2.08,'026776102940028169200074697100834999567007999960049999953812699873000697740004963820068203788610'],
  }
  for(const entry of Object.values(profiles))entry[3]=Array.from(entry[3],v=>+v/9)

  function symbols(pixels,w,h,line,staff,notes,dark,priorMeter){
    const {left,right,top,gap:g}=staff
    const dot=(x,y)=>x>=0&&x<w&&y>=0&&y<h&&!line[y]&&pixels[y*w+x]
    const y0=max(0,round(top-.22*g)), y1=min(h,round(top+4.22*g))
    // Bar lines must span every space and end near the two outer lines.
    const bars=[left]
    for(let x=left+round(.55*g);x<right-.55*g;x++){
      let count=0
      for(let y=round(top);y<=round(top+4*g);y++)count+=pixels[y*w+x]
      if(count<3.86*g)continue
      if(x-bars.at(-1)<.95*g||notes.some(n=>abs(n.x-x)<.85*g))continue
      bars.push(x)
    }
    bars.push(right)
    // Project the staff's ink vertically after suppressing horizontal rules.
    // Stems and clefs have distinctive widths and vertical extents.
    const runs=[]
    for(let x=left;x<=right;x++){
      let start=y1,end=y0-1,mass=0
      for(let y=y0;y<y1;y++)if(dot(x,y)){start=min(start,y);end=y;mass++}
      if(!mass)continue
      const last=runs.at(-1)
      if(last && x-last.b<=1+Math.floor(.055*g)){
        last.b=x;last.top=min(last.top,start);last.end=max(last.end,end);last.mass+=mass
      }else runs.push({a:x,b:x,top:start,end,mass})
    }

    // Compare normalized ink distributions with an F-score. Skip cells
    // crossed by the staff itself, whose contribution is uncertain.
    function match(kind,r,y,size=1){
      const [sw,dy,sh,mask]=profiles[kind], width=r.b-r.a+1
      if(width<sw*g*size*.64||width>sw*g*size*1.4)return 0
      let best=0
      for(const scale of [1,.91,1.095]){
        let total=0,overlap=0,expected=0
        const yTop=y+dy*g*scale*size, height=sh*g*scale*size
        for(let v=0;v<12;v++){
          const a=round(yTop+height*v/12),b=max(a+1,round(yTop+height*(v+1)/12))
          for(let u=0;u<8;u++){
            const lo=r.a+round(width*u/8), hi=max(lo+1,r.a+round(width*(u+1)/8))
            let hits=0,area=0
            for(let py=a;py<b;py++)if(!line[py]){
              for(let px=lo;px<hi;px++){area++;if(dot(px,py))hits++}
            }
            if(!area)continue
            const observed=hits/area,target=mask[v*8+u]
            total+=observed**2
            overlap+=observed*target
            expected+=target**2
          }
        }
        const score=2*overlap/(expected+total||1)
        best=max(best,score)
      }
      return best
    }

    // Check the clef before interpreting pitch. In a grand staff the lower
    // part contains an F clef with two detached dots at the fourth line.
    if(runs.some(r=>r.a<left+4*g && (r.b-r.a)>g*1.5 &&
      match('bass',{a:r.a,b:r.a+round(2.8*g)-1},top+g)>.775))return {bass:true}
    let meter='',signEnd=left,fifths=0
    const signatureEnd=min(notes[0]?.x-.82*g||right,left+15*g)
    const signs=[
      {kind:'sharp',order:[0,1.5,-.5,1,2.5,.5,2],sign:1,width:1},
      {kind:'flat',order:[2,.5,2.5,1,3,1.5,3.5],sign:-1,width:.9}
    ]
    // Adjacent accidentals often have touching bounding boxes. Test their
    // expected spacing, order and vertical position before using a key.
    let keyEnd=left
    for(const r of runs){
      if(r.a<left+.5*g || r.a>=signatureEnd || fifths)continue
      for(const {kind,order,sign,width} of signs){
        let x=r.a, count=0
        for(const level of order){
          let best=0, rightEdge
          for(let k=count?-.12:0;k<=(count?.45:0)+.01;k+=.12){
            const a=round(x+k*g), b=a+round(width*g)-1
            if(b>signatureEnd)continue
            const score=match(kind,{a,b},top+level*g)
            if(score>best){best=score;rightEdge=b}
          }
          if(best<(count?.72:.79))break
          x=rightEdge+1
          count++
        }
        if(count && count>abs(fifths) && x<signatureEnd-.4*g){
          fifths=count*sign
          keyEnd=x
        }
      }
    }
    const rests=[],marks=[],occupied=[]
    for(const r of runs){
      const x=(r.a+r.b)/2, width=(r.b-r.a+1)/g, height=(r.end-r.top+1)/g
      if(width<.42||width>2.3||notes.some(n=>abs(n.x-x)<.74*g))continue
      if(x<left+15*g && height>3.5 && width>1.12 && (!notes.length||x<notes[0].x)){
        const numerators=['two','three','four','six'].map(name=>match(name,r,top+g))
        const num=numerators.indexOf(max(...numerators))
        const den=match(num===3?'eight':'four',r,top+3*g)
        if(numerators[num]>.74 && den>.71){
          meter=['2/4','3/4','4/4','6/8'][num]
          signEnd=r.b
          continue
        }
      }
      if(r.a<keyEnd)continue
      if(width>.78&&width<1.58 && height>.28 && height<.7 &&
        r.mass>=(r.b-r.a+1)*(r.end-r.top+1)*.84){
        // Whole rests hang from line two. Half rests sit on line three.
        const a=(r.top-top)/g,b=(r.end-top)/g
        if(abs(a-1)<.24 || abs(b-2)<.24){
          rests.push({x,y:top+1.5*g,midi:null,dur:abs(a-1)<abs(b-2)?4:2})
          continue
        }
      }
      if(width>1.58 || height<1.15)continue
      const nearby=notes.find(n=>n.x>x+.72*g && n.x<x+2.45*g)
      const accidental=(y)=>{
        const scores=['flat','natural','sharp'].map(k=>match(k,r,y))
        return {confidence:max(...scores),alter:scores.indexOf(max(...scores))-1}
      }
      const alt=nearby?accidental(nearby.y):null
      const options=[['quarter',1,.53,3.5],['eighth',.5,1.27,3],['sixteenth',.25,1.23,4]]
      let winner=.765,duration
      for(const [kind,dur,above,below] of options){
        if(abs((r.top-top)/g-above)>.35||abs((r.end-top)/g-below)>.34)continue
        const score=match(kind,r,top+2*g)
        if(score>winner){winner=score;duration=dur}
      }
      if(alt && alt.confidence>.74 && (!duration||alt.confidence>winner+.065)){
        marks.push({x,n:nearby,alter:alt.alter})
        occupied.push(x)
      }else if(duration)rests.push({x,y:top+2*g,midi:null,dur:duration})
    }

    // A written accidental carries only to later instances of that pitch
    // in its own measure. A natural explicitly cancels the previous sign.
    const signature=(fifths>0?[5,0,7,2,9,4,11]:[11,4,9,2,7,0,5]).slice(0,abs(fifths))
    const altered=new Map()
    let measure=0
    for(const n of notes){
      if(n.x>bars[measure+1]){
        altered.clear()
        while(bars[measure+1]<n.x)measure++
      }
      const mark=marks.find(a=>a.n===n&&a.x>bars[measure]&&a.x>signEnd)
      if(mark)altered.set(n.midi,mark.alter)
      n.midi+=altered.get(n.midi)??(signature.includes(n.midi%12)?Math.sign(fifths):0)
    }
    const events=notes.concat(rests).sort((a,b)=>a.x-b.x)
    // Augmentation dots are compact, detached and placed on a space
    // immediately after the head (above the note when it lies on a line).
    for(const [i,n] of events.entries()){
      const v=round((n.y-top)*2/g)
      const cy=top+g*(v%2?v:v-1)/2
      const lo=round(n.x+.88*g), hi=min(w-1,round(n.x+2.12*g),round((events[i+1]?.x??w)-.72*g))
      let count=0,a=hi,b=lo,c=h,d=0
      for(let y=round(cy-.33*g);y<=round(cy+.33*g);y++)for(let x=lo;x<=hi;x++){
        if(!dot(x,y))continue
        count++;a=min(x,a);b=max(x,b);c=min(y,c);d=max(y,d)
      }
      if(g<13 && count && (b-a+1>.5*g||d-c+1>.5*g)){
        let mass=0,l=hi,r=lo,t=h,bottom=0
        for(let y=c;y<=d;y++)for(let x=a;x<=b;x++){
          if(!dark(x,y)||line[y])continue
          mass++;l=min(x,l);r=max(x,r);t=min(y,t);bottom=max(y,bottom)
        }
        if(mass>.04*g*g){count=mass;a=l;b=r;c=t;d=bottom}
      }
      if(count<.038*g*g||count>.31*g*g||b===hi)continue
      const width=b-a+1,height=d-c+1
      if(width<.2*g||width>.62*g||height<.2*g||height>.62*g||
        abs((d+c)/2-cy)>.15*g ||count<.53*width*height||max(width,height)>min(width,height)*1.65)continue
      if(occupied.some(x=>abs(x-a)<.6*g))continue
      n.dur*=1.5
    }
    const inner=bars.slice(1,-1).filter(x=>x>signEnd && x>events[0]?.x)
    const boundaries=[left,...inner,right]
    const [num,den]=(meter||priorMeter).split('/').map(Number)
    const beats=num*4/den
    // A dot can be separated from a chord by the width of a displaced head.
    // In a crowded column, test each detached dark run independently.
    function displacedDot(n,nextX){
      const lo=round(n.x+.9*g),hi=min(w-1,round(n.x+2.68*g),round(nextX-.63*g))
      const v=round((n.y-top)*2/g)
      for(const off of [0,-1,1]){
        const cy=top+g*((v%2?v:v-1)/2+off)
        const y0=round(cy-.34*g),y1=round(cy+.34*g)
        let a=0,b=0,t=h,d=0,mass=0
        for(let x=lo;x<=hi;x++){
          let hits=0
          for(let y=y0;y<=y1;y++)if(!line[y] && dark(x,y)){hits++;t=min(t,y);d=max(d,y)}
          if(hits){
            if(!mass)a=x
            b=x;mass+=hits
          }else if(mass){
            const width=b-a+1,height=d-t+1
            if(a>lo&&width>=.19*g&&width<.59*g&&height>=.19*g&&height<.59*g&&
              mass>.04*g*g&&mass>=.58*width*height&&abs((t+d)/2-cy)<.16*g&&
              max(width,height)<1.66*min(width,height)&&
              !occupied.some(u=>abs(u-a)<.6*g))return true
            mass=0;t=h;d=0
          }
        }
      }
      return false
    }
    // An isolated small three centred beyond a beam/bracket, three like
    // figures and the duration excess must all agree before changing rhythm.
    function hasThree(group){
      const mid=(group[0].x+group[2].x)/2
      if(abs(mid-group[1].x)>.52*g)return false
      const width=round(.88*g)
      for(let x=round(mid-1.22*g);x<mid+.32*g;x++){
        let a=0
        for(let y=round(top-4*g);y<=top+8*g;y++){
          if(y>top-.32*g&&y<top+4.32*g){a=0;continue}
          let ink=0
          for(let i=0;i<width;i++)if(dark(x+i,y))ink++
          if(ink){
            if(!a)a=y
          }else if(a){
            if(y-a>=.88*g&&y-a<=1.43*g&&match('three',{a:x,b:x+width-1},(a+y-1)/2,.56)>.75)return true
            a=0
          }
        }
      }
      return false
    }
    const measures=[]
    let from=0
    for(let j=1;j<boundaries.length;j++){
      const left=boundaries[j-1],right=boundaries[j]
      let end=from
      while(end<events.length && events[end].x<=right)end++
      const group=events.slice(from,end)
      from=end
      if(group.length===1&&group[0].midi===null&&group[0].dur===4&&beats)group[0].dur=beats
      let dur=group.reduce((sum,n)=>sum+n.dur,0)
      if(dur>beats){
        let cursor=0
        for(let k=0;k+2<group.length;k++){
          if(k)cursor+=group[k-1].dur
          const triplet=group.slice(k,k+3), excess=dur-beats
          if(cursor%min(1,2*excess))continue
          if(!triplet.every(n=>n.dur===excess)||!hasThree(triplet))continue
          for(const n of triplet){n.dur*=2/3;n.tuplet=3}
          dur=beats
          break
        }
      }else if(dur<beats){
        for(const [k,n] of group.entries()){
          if(n.midi===null||n.dur/2!==beats-dur||!displacedDot(n,group[k+1]?.x||right))continue
          n.dur*=1.5
          dur=beats
          break
        }
      }
      measures.push({left,right,dur,group})
    }
    return {bars:boundaries,measures,meter,fifths}
  }

  function analyze({width:w,height:h,data},title='Melodía escaneada') {
    if (!Number.isInteger(w) || !Number.isInteger(h) || w<80 || h<30 || max(w,h)>3000 || w*h>maxPixels || data?.length!==4*w*h)
      fail('Usa una imagen nítida con un pentagrama completo y algo de margen.')
    const {pixels,rotation}=deskew(binarize(data,w,h),w,h)
    const {staff,line}=findStaves(pixels,w,h)
    // Keep a second, stricter threshold for counting beams and small dots
    // where compression can bridge two otherwise independent components.
    const slope=Math.tan(rotation*Math.PI/180)
    const dark=(x,y)=>{
      const v=y+round(x*slope)-round(w*slope/2)
      if(v<0 || v>=h || x<0 || x>=w || !pixels[y*w+x])return false
      const k=(v*w+x)*4
      return (data[k]+2*data[k+1]+data[k+2])<458
    }
    const systems=[],notes=[],events=[]
    let at=0,meter='',bassSkipped=0, barBeats=4
    for (const [i,s] of staff.entries()) {
      const prev=staff[i-1], next=staff[i+1]
      const upper=prev ? (s.top+prev.top+4*prev.gap)/2 : 0
      const lower=next ? (s.top+4*s.gap+next.top)/2 : h
      const heads=staffNotes(pixels,w,h,line,s,dark)
        .filter(n=>n.y>=upper&&n.y<lower).map(({x,y,midi,dur})=>({x,y,midi,dur}))
      const found=symbols(pixels,w,h,line,s,heads,dark,meter)
      if(found.bass){bassSkipped++;continue}
      if(!meter&&found.meter){
        meter=found.meter
        const [u,d]=meter.split('/').map(Number)
        barBeats=u*4/d
      }
      const system={...s,notes:heads,events:[],measures:[],bars:found.bars,fifths:found.fifths}
      for(const {left,right,dur,group} of found.measures){
        const start=at
        // Preserve a possible anacrusis and unmetered fragments. Insert
        // reviewable silence only for a deficit within measured music.
        if(meter && dur<barBeats && at>0 && right-left>3*s.gap){
          const x=((group.at(-1)?.x||left)+right)/2
          group.push({x,y:s.top+2*s.gap,midi:null,dur:barBeats-dur,inferred:true})
        }
        for(const n of group){
          n.at=at
          events.push(n)
          system.events.push(n)
          if(n.midi!=null)notes.push(n)
          at+=n.dur
          if(abs(at*8-round(at*8))<1e-6)at=round(at*8)/8
          if (at>4096 || events.length>10000) fail('Recorta la imagen y escanea un fragmento más corto.')
        }
        system.measures.push({left,right,at:start,dur:at-start})
      }
      systems.push(system)
    }
    if (!notes.length) fail('Encontré el pentagrama, pero no notas claras. Usa un recorte con más resolución o importa MusicXML.')
    const input={pixels,width:w,height:h,systems}
    const pairs=root.EizyTies?.detect(input)||[]
    for(const [a,b] of pairs){
      if(a.midi===b.midi&&abs(a.at+a.dur-b.at)<1e-6&&notes[notes.indexOf(a)+1]===b)a.tie=true
      else {a.slurStart=true;b.slurEnd=true}
    }
    const ink=root.EizyChordOCR?.read({...input,rgba:data,rotation})||[]
    const warnings=[
      'Lectura aproximada en clave de sol. Comprueba las figuras, las alteraciones, los silencios y las ligaduras.',
      (meter?'Se detectó '+meter:'Se propone 4/4')+' a 100 BPM. Verifica los cambios de compás y la tonalidad.'
    ]
    if (events.some(n=>n.inferred)) warnings.push('Se añadieron silencios donde faltaban tiempos entre barras. Comprueba su posición.')
    if (events.some(n=>n.tuplet)) warnings.push('Hay tresillos detectados. Comprueba su agrupación.')
    if (meter && systems.some(s=>s.measures.some(m=>m.dur>barBeats))) warnings.push('Hay compases con más tiempos de los previstos. Revisa la separación de voces.')
    if (staff.some(s=>s.gap<8)) warnings.push('Imagen de baja resolución. Prueba una foto más cercana si faltan notas.')
    if (bassSkipped) warnings.push('Se omitieron '+bassSkipped+' pentagramas en clave de fa.')
    if (systems.length>1) warnings.push('Se leyeron los pentagramas de arriba abajo. Comprueba la voz principal.')
    const fifths=systems.find(s=>s.fifths)?.fifths||0
    let key=root.EizyHarmonyImport.estimatedKey(notes)
    if(fifths){
      const major='Cb Gb Db Ab Eb Bb F C G D A E B F# C#'.split(' ')[7+fifths]
      const minor='Abm Ebm Bbm Fm Cm Gm Dm Am Em Bm F#m C#m G#m D#m A#m'.split(' ')[7+fifths]
      // A long passage in a related key can dominate a global histogram.
      // If it contradicts the signature, use votes from individual staves.
      if(key!==major && key!==minor){
        const local=systems.filter(s=>s.notes.length>=4).map(s=>root.EizyHarmonyImport.estimatedKey(s.notes))
        key=local.filter(k=>k===minor).length>local.filter(k=>k===major).length?minor:major
      }
    }
    return {title,meter:meter||'4/4',barBeats,key,bpm:100,beats:Math.ceil(at/barBeats)*barBeats,
      notes,parts:[],partIndex:0,pickup:0,chords:[],warnings,scan:{staves:systems.length,rotation,fifths,systems,events,ink,bassSkipped}}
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
