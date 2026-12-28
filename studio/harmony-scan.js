/* Local optical reader for printed melodies and two-staff piano. Image pixels are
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
    if (!staff.length) fail('No veo cinco líneas paralelas. Recorta uno o dos pentagramas completos y usa una foto recta y nítida.')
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
        if (y-a<2*g || y-a>8.8*g) continue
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
  function template(dot,line,g,cx,cy,whole,stacked=false,ledger=false) {
    const radius=whole ? .81 : .595, step=max(1,Math.floor(g/12))
    let full=0, filled=0, inner=0, cut=0, outer=0, extra=0
    for (let y=round(cy-.74*g); y<=cy+.74*g; y+=step) {
      if (line[y]||ledger && abs(y-cy)<=.11*g) continue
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
    // Inside a chord two neighbouring heads can cover the entire
    // vertical margin. Trust the central oval only where genuine ink
    // fills the head, and continue penalizing overlaps at the sides.
    const value=open?hollow:solid
    return {score:value-loss*(stacked && value>=.85 ? .36 : .95), open}
  }

  // Classify a detached flag on its own contour. Beam density alone
  // merges the second hook of printed sixteenths with the first. These
  // reference profiles are measured from the bundled Bravura font, in
  // stem coordinates, in upward/downward pairs at each duration.
  const hooks=[
    "600000008000000093000000960000009920000099700000289400000189200000187000000393000000670000001910000007300000065000000550",
    "600000009100000095000000992000009981000099960000048940000017910000018700000029300000067000000292000000840000006600000056",
    "600000008000000095000000996000009997100072488100910177009700184099710370569711800017728000007960000029300000064000000370",
    "600000009200000097000000996000009998200070379300920059109820066099920191358930820004928100004980000007500000037000000091",
    "998200008689200080059200940058009940072099950540725956309101891097102910997106302378154000057730000079000000280000000720",
    "999600007359600090018600950029209960045099970260724875509101792097101830997105503588136000177550000189300000292000000660",
  ].map(s=>Float32Array.from(s,c=>Number(c)/9))
  function hookCount(dark,line,g,x,tip,sign){
    const scores=[0,0,0]
    for(const dy of [0,-.08,.08]){
      const match=[0,0,0],total=[0,0,0]
      for(let j=0;j<15;j++)for(let i=1;i<8;i++){
        const y0=round(tip+sign*(dy+j/6)*g),y1=round(tip+sign*(dy+(j+1)/6)*g)
        const x0=round(x+.15*g*i),x1=round(x+.15*g*(i+1))
        let seen=0,ink=0
        for(let y=y0;y!==y1;y+=sign)if(!line[y]){
          for(let col=x0;col<x1;col++){seen++;if(dark(col,y))ink++}
        }
        if(!seen)continue
        const v=ink/seen
        for(let k=0;k<3;k++){
          const target=hooks[2*k+(sign===1?0:1)][j*8+i]
          match[k]+=2*v*target
          total[k]+=target*target+v*v
        }
      }
      for(let k=0;k<3;k++)scores[k]=max(scores[k],match[k]/(total[k]||1))
    }
    const score=max(...scores)
    return score>.72?scores.indexOf(score)+1:0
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
        if (covered<(stem?1.19:1.33)*g) return
      }
      // Ledger rules obscure the eye of a hollow head just like staff lines.
      const ledger=(pos<=-2||pos>=10)&&pos%2===0
      let res=template(dot,line,g,x,cy,!stem,false,ledger)
      if (stem && res.score<.73) {
        // Optical text-sized fonts and engraving fonts have different head
        // weights. Rasterization can also offset their centres a little.
        for (const shift of [-.08,0,.08]) {
          const alt=template(dot,line,g*1.14,x,cy+shift*g,false,false,ledger)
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
    // Opposing stems in a single column can have different durations.
    // A whole note in a second voice can also continue under several attacks.
    const separate=[]
    for(const n of candidates){
      if(chosen.includes(n))continue
      const other=chosen.find(c=>abs(c.x-n.x)<.42*g && abs(c.y-n.y)>.74*g &&
        (c.stem&&n.stem ? (c.up!==n.up && abs(c.stem.x-n.stem.x)>.7*g || c.up===n.up && abs(c.stem.x-n.stem.x)<.25*g) : c.stem!==n.stem || !n.stem))
      if(!other||separate.some(c=>abs(c.x-n.x)<.43*g&&abs(c.y-n.y)<.66*g))continue
      n.owner=other
      separate.push(n)
    }
    chosen.sort((a,b)=>a.x-b.x)
    // Count thick horizontal stripes close to a stem tip. This separates
    // beams from thin staff lines and handles slopes between beamed notes.
    for (const n of chosen.concat(separate)) {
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
      // An enlarged low-resolution scan can merge the staff with every
      // sample of a hollow head. In that case use the darker ink threshold.
      if(inner<2&&g>=10){
        inner=open=0
        for(let u=-round(.27*g);u<=round(.27*g);u++){
          const x=round(n.x)+u,y=round(n.y-.55*u)
          for(let v=-round(.09*g);v<=round(.09*g);v++){
            inner++
            if(!dark(x,y+v))open++
          }
        }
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
      if(beams)beams=hookCount(dark,line,g,x,tip,sign)||beams
      n.dur/=2**min(3,beams)
    }
    // Scan *along* each stem for additional noteheads, excluding the
    // flag/beam zone near its tip. Seconds are displaced across the stem.
    // Keep all members, not just the outer head used to identify the stem.
    for(const n of chosen.concat(separate)){
      const members=n.heads=[{x:n.x,y:n.y,midi:n.midi,dur:n.dur}]
      if(!n.stem)continue
      const stem=n.stem, side=n.up?-1:1, possible=[]
      for(let pos=-6;pos<=14;pos++){
        const cy=top+pos*g*.5
        if(cy<stem.a-.49*g||cy>stem.b+.49*g||abs(n.y-cy)<.37*g)continue
        if((n.up?cy-stem.a:stem.b-cy)<1.95*g)continue
        for(const dir of [side,-side]){
          if(dir===side&&abs(n.y-cy)<.76*g)continue
          if(dir!==side&&chosen.some(c=>c!==n&&abs(c.x-(stem.x+dir*.55*g))<.52*g))continue
          let best=n.dur===2&&dir!==side?.555:.645, x
          for(const dx of [.48,.57,.66]){
            const cx=stem.x+dir*dx*g
            for(const scale of [1,1.10]){
              const t=template(dot,line,g*scale,cx,cy,false,dir===side)
              if(t.score>best&&(!t.open||n.dur>=2)){best=t.score;x=cx}
            }
          }
          if(x!==undefined)possible.push({x,y:cy,midi:pitch(pos),dur:n.dur,dir,best})
        }
      }
      possible.sort((a,b)=>b.best-a.best)
      for(const dir of [side,-side])for(const c of possible){
        if(c.dir!==dir||members.some(m=>abs(m.y-c.y)<.36*g||
          abs(m.x-c.x)<.45*g&&abs(m.y-c.y)<.74*g))continue
        if(dir!==side&&!members.some(m=>abs(m.y-c.y)<.7*g))continue
        members.push({x:c.x,y:c.y,midi:c.midi,dur:c.dur})
      }
    }
    for(const n of separate){
      for(const m of n.heads)if(!n.owner.heads.some(q=>q.midi===m.midi))n.owner.heads.push(m)
    }
    for(const n of chosen){
      n.heads.sort((a,b)=>a.midi-b.midi)
      const topHead=n.heads.at(-1)
      n.x=topHead.x;n.y=topHead.y;n.midi=topHead.midi
      n.dur=Math.min(...n.heads.map(m=>m.dur))
    }
    return chosen
  }


  // Twelve rows of eight ink-density samples, measured on the Bravura
  // edition bundled with Studio (Steinberg, SIL OFL, Bravura-LICENSE.txt).
  // The profiles classify isolated components, not entire score images.
  const profiles={
    'thirtySecond':[1.46,-1.71,3.72,'002883360016758400000180026504600499692000003800252065008996910002157000000830000049000000750000'],
    'sixtyFourth':[1.7,-1.72,4.73,'000496360001336300241070005877400000081006844600024382002313700068683000003800000074000002800000'],
    'repeatOne':[2.13,-1.12,2.12,'000001871000059376001970980069204302970000069200002960000079102302950078079100783950001188100000'],
    'repeatTwo':[3.05,-1.12,2.12,'000074481002917582057191930835704039084000662910019266000481930307538029191750285719200184470000'],
    'accent':[1.36,-0.98,0.98,'720000008950000017971000003894000001797100000598000006980002896100499400179710008940000062000000'],
    'staccatissimo':[0.4,-1.18,1.19,'478888638999999879999996599999942999999209999990079999700599994002999920008997000039930000065000'],
    'strong-accent':[0.95,-1.02,1.03,'000430000007700000199100004994000079970001899910044799400714997017019991340079946200499760001887'],
    'fermata':[2.42,-1.33,1.35,'001771000079970004999930079999600961169027000082430000435100001550044005400660044006600430043003'],
    'trill-mark':[2.09,-1.57,1.61,'000510000028000000460000136523135396685840960949779328152663460006436500083383000932910006616000'],
    'turn':[1.85,-0.87,0.87,'075002814993049567960597606914665039311440086004400680044114930566419606795079865940399318200570'],
    'inverted-turn':[1.85,-0.87,0.87,'182005705940399379507976664196064113930540068004400960045039311460691466689605973992049507500281'],
    'inverted-mordent':[2.9,-0.98,0.98,'032031040440530606507506087096151992983339959951489889806498596062963950409419200072081000400400'],
    'mordent':[2.92,-1.28,1.57,'000210000002100002124103054274060872961529949952579979706298495020851820004214000002100000021000'],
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

  function symbols(pixels,w,h,line,staff,notes,dark,priorMeter,priorFifths,forceBass,clef){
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
    function match(kind,r,y,size=1,skipBar=null,mirror=false){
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
              for(let px=lo;px<hi;px++){
                if(skipBar!=null&&abs(px-skipBar)<.16*g)continue
                area++;if(dot(px,py))hits++
              }
            }
            if(!area)continue
            const observed=hits/area,target=mask[(mirror?11-v:v)*8+u]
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

    // Two compact, detached dots one space apart, next to a complete
    // barline. A single augmentation dot, a bass clef or two stray marks
    // well inside a measure cannot change the playback order.
    const starts=new Set(),stops=new Set(),occupied=[],similes=[]
    function pair(r){
      const width=r.b-r.a+1
      if(width<.19*g||width>.62*g||r.mass<.075*g*g||r.mass>.5*g*g||
        abs((r.top-top)/g-1.3)>.24||abs((r.end-top)/g-2.7)>.24)return false
      for(const k of [1.5,2.5]){
        const cy=top+k*g
        let mass=0,lo=h,hi=0
        for(let y=round(cy-.44*g);y<=cy+.44*g;y++)for(let x=r.a;x<=r.b;x++){
          if(!dot(x,y))continue
          mass++;lo=min(lo,y);hi=max(hi,y)
        }
        const height=hi-lo+1
        if(mass<.46*width*height||height<.19*g||height>.62*g||abs((lo+hi)/2-cy)>.17*g||
          max(height,width)>1.72*min(height,width))return false
      }
      return true
    }
    for(const r of runs){
      const x=(r.a+r.b)/2
      if(pair(r)){
        const edge=bars.reduce((a,b)=>abs(x-a)<abs(x-b)?a:b)
        if(abs(x-edge)>2.25*g||abs(x-edge)<.32*g)continue
        if(notes.some(n=>abs(n.x-x)<.72*g))continue
        let n=0
        for(let y=round(top);y<=top+4*g;y++)n+=pixels[y*w+edge]
        if(n<3.77*g)continue
        // Adjacent dotted chord tones can occupy the same spaces. In
        // this ambiguous case require a second full barline stroke.
        if(x<edge&&notes.some(q=>q.x<x&&q.x>x-1.9*g&&q.heads.length>1)&&
          !runs.some(q=>q!==r&&abs(q.a-edge)<1.26*g&&q.b<edge-.2*g&&q.end-q.top>3.6*g))continue
        ;(x>edge?starts:stops).add(edge)
        occupied.push(x)
      }
      const width=(r.b-r.a+1)/g
      if(width<1.55||width>3.65||abs(r.top-top-.88*g)>.34*g||abs(r.end-top-3*g)>.34*g)continue
      if(width<2.68&&match('repeatOne',r,top+2*g)>.78)similes.push({x,n:1})
    }
    // A thin line and a thick final stroke can be a little over a
    // space apart. Keep the dots from both sides on one physical boundary.
    for(let i=bars.length-1;i>0;i--){
      const a=bars[i-1],b=bars[i]
      if(b-a>=1.55*g||notes.some(n=>n.x>a&&n.x<b))continue
      const edge=b===right?b:a
      if(starts.has(a)||starts.has(b))starts.add(edge)
      if(stops.has(a)||stops.has(b))stops.add(edge)
      bars.splice(i-1,2,edge)
    }
    // A two-bar simile straddles the intervening bar. Ignore only that
    // narrow vertical stroke while scoring the two slashes and dots.
    for(const x of bars.slice(1,-1)){
      if(notes.some(n=>abs(n.x-x)<2.05*g))continue
      const r={a:round(x-1.53*g),b:round(x+1.53*g)}
      if(match('repeatTwo',r,top+2*g,1,x)>.79)similes.push({x,n:2})
    }
    // Check the clef before interpreting pitch. In a grand staff the lower
    // part contains an F clef with two detached dots at the fourth line.
    const bass=forceBass||clef==='bass'||clef!=='treble'&&runs.some(r=>r.a<left+4*g && (r.b-r.a)>g*1.5 &&
      match('bass',{a:r.a,b:r.a+round(2.8*g)-1},top+g)>.775)
    if(bass){
      // In F clef the top line is A3 (diatonic degree 26), not F5.
      for(const n of notes)for(const head of n.heads){
        const degree=26-round((head.y-top)*2/g)
        head.midi=(Math.floor(degree/7)+1)*12+[0,2,4,5,7,9,11][degree%7]
      }
    }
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
          for(let k=-.12;k<=(count?.45:.12)+.01;k+=.12){
            const a=round(x+k*g), b=a+round(width*g)-1
            if(b>signatureEnd)continue
            const score=match(kind,{a,b},top+(level+(bass?1:0))*g)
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
    if(bass&&!fifths)fifths=priorFifths||0
    const rests=[],marks=[]
    for(const r of runs){
      const x=(r.a+r.b)/2, width=(r.b-r.a+1)/g, height=(r.end-r.top+1)/g
      // A long tie can touch the rest on upscaled images. An eighth
      // rest at the end of that run has a distinct diagonal and hook.
      if(width>2.3&&abs((r.top-top)/g-1.27)<.26&&abs((r.end-top)/g-3)<.25){
        const a=r.b-round(g)+1,middle=(a+r.b)/2
        if(!notes.some(n=>abs(n.x-middle)<.8*g)&&match('eighth',{a,b:r.b},top+2*g)>.77)
          rests.push({x:middle,y:top+2*g,midi:null,dur:.5})
      }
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
      if(width>1.95 || height<1.15)continue
      const nearby=notes.find(n=>n.x>x+.72*g && n.x<x+2.45*g)
      const accidental=(y)=>{
        const scores=['flat','natural','sharp'].map(k=>match(k,r,y))
        return {confidence:max(...scores),alter:scores.indexOf(max(...scores))-1}
      }
      const alt=nearby?.heads.map(n=>({...accidental(n.y),n})).sort((a,b)=>b.confidence-a.confidence)[0]
      const options=[['quarter',1,.53,3.5],['eighth',.5,1.27,3],['sixteenth',.25,1.23,4],
        ['thirtySecond',.125,.29,4],['sixtyFourth',.0625,.28,4.2]]
      let winner=.765,duration
      for(const [kind,dur,above,below] of options){
        if(abs((r.top-top)/g-above)>.35||abs((r.end-top)/g-below)>.34)continue
        const score=match(kind,r,top+2*g)
        if(score>winner){winner=score;duration=dur}
      }
      if(height>=1.64 && r.mass>=.36*g*g && alt && alt.confidence>.74 && (!duration||alt.confidence>winner+.065)){
        marks.push({x,n:alt.n,alter:alt.alter})
        occupied.push(x)
      }else if(duration)rests.push({x,y:top+2*g,midi:null,dur:duration})
    }

    // Read isolated ink above or below the head, along its column.
    // A staccato dot is centred on the note, unlike an augmentation dot.
    // Marks touching stems, neighbouring text or staff lines are left
    // undecided instead of inferring an articulation from the rhythm.
    function expressions(n){
      if(g<8)return
      const low=max(...n.heads.map(q=>q.y)),high=min(...n.heads.map(q=>q.y))
      const add=name=>{if(!n.marks?.includes(name))(n.marks??=[]).push(name)}
      for(const side of [-1,1]){
        const edge=side<0?high:low
        const limit=side<0?top:top+4*g
        const a=round(n.x-1.7*g),b=round(n.x+1.7*g)
        let run
        const check=()=>{
          if(!run)return
          const {l,r,y0,y1,mass}=run
          run=null
          const height=(y1-y0+1)/g,width=(r-l+1)/g
          const x=(l+r)/2,y=(y0+y1)/2,delta=side*(y-edge)/g
          if(abs(x-n.x)>.33*g||delta<.72||l<=a||r>=b||mass<3)return
          if(delta<=1.8&&abs(x-n.x)<.24*g&&mass>.51*width*height*g*g){
            if(width>=.2&&width<=.54&&height>=.2&&height<=.54&&
              max(width,height)<1.6*min(width,height)){add('staccato');return}
            if(width>.81&&width<1.58&&height>.075&&height<.32&&mass>.8*width*height*g*g){
              add('tenuto');return
            }
          }
          if(g<10||height<.58||height>2.04||side*(y-limit)<.24*g&&delta>2.4)return
          let winner,best=.82
          for(const kind of ['accent','strong-accent','staccatissimo','fermata','trill-mark',
            'turn','inverted-turn','mordent','inverted-mordent']){
            if(side>0&&!['accent','strong-accent','staccatissimo','fermata'].includes(kind))continue
            const [sw,dy,sh]=profiles[kind]
            if(abs(width/sw-1)>.23||abs(height/sh-1)>.23)continue
            const score=match(kind,{a:l,b:r},y0-dy*g,1,null,side>0&&kind!=='accent')
            if(score>best){winner=kind;best=score}
          }
          if(winner)add(winner)
        }
        for(let k=round(.54*g);k<=7.6*g;k++){
          const y=round(edge+side*k)
          if(y<0||y>=h||side*(y-limit)>3.5*g)break
          let l=b+1,r=a-1,mass=0
          if(!line[y])for(let x=a;x<=b;x++)if(dark(x,y)){l=min(l,x);r=x;mass++}
          if(!mass){check();continue}
          run??={l,r,y0:y,y1:y,mass:0}
          run.l=min(run.l,l);run.r=max(run.r,r)
          run.y0=min(run.y0,y);run.y1=max(run.y1,y);run.mass+=mass
        }
      }
    }
    for(const n of notes)expressions(n)

    // A written accidental carries only to later instances of that pitch
    // in its own measure. A natural explicitly cancels the previous sign.
    // Some accidentals are wholly outside the four staff spaces. Search
    // their actual head ordinate even when no run reaches the middle band.
    for(const n of notes)for(const head of n.heads){
      if(marks.some(m=>m.n===head)||head.y>top+g&&head.y<top+3*g)continue
      let best=.798, candidate
      for(const [alter,kind] of ['flat','natural','sharp'].entries()){
        const width=round(profiles[kind][0]*g)
        for(let start=round(head.x-2.35*g);start<=head.x-.47*g-width;start++){
          if(start<max(keyEnd,signEnd)||bars.some(x=>x>=start-.18*g&&x<start+width+.18*g)||notes.some(o=>o!==n&&o.x>start-.35*g&&o.x<start+width+.3*g&&abs(o.y-head.y)<1.8*g))continue
          const value=match(kind,{a:start,b:start+width-1},head.y)
          if(value>best){
            best=value
            candidate={x:start+width/2,n:head,alter:alter-1}
          }
        }
      }
      if(candidate){marks.push(candidate);occupied.push(candidate.x)}
    }
    const signature=(fifths>0?[5,0,7,2,9,4,11]:[11,4,9,2,7,0,5]).slice(0,abs(fifths))
    const altered=new Map()
    let measure=0
    for(const n of notes){
      if(n.x>bars[measure+1]){
        altered.clear()
        while(bars[measure+1]<n.x)measure++
      }
      for(const m of n.heads){
        const mark=marks.find(a=>a.n===m&&a.x>bars[measure]&&a.x>signEnd)
        if(mark){m.accidental=true;altered.set(m.midi,mark.alter)}
        m.midi+=altered.get(m.midi)??(signature.includes(m.midi%12)?Math.sign(fifths):0)
      }
      n.keys=[...new Set(n.heads.map(h=>h.midi))].sort((a,b)=>a-b)
      n.midi=n.keys.at(-1)
      n.unit=n.dur
    }
    const events=notes.concat(rests).sort((a,b)=>a.x-b.x)
    // Augmentation dots are compact, detached and placed on a space
    // immediately after the head (above the note when it lies on a line).
    for(const [i,n] of events.entries()){
      const stop=min(events[i+1]?.x??right,bars.find(b=>b>n.x)??right)
      const dots=displacedDot(n,stop,true)
      if(dots>=2){
        n.dots=dots
        n.dur*=2-2**(-dots)
        continue
      }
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
    // An entrance in bar two does not erase the first, silent bar.
    // Ignore the short vertical marks in the clef and time signature.
    const first=min(events[0]?.x??right,...similes.map(m=>m.x))
    const opening=bars.find(x=>starts.has(x)&&x<first&&!stops.has(x))
    const inner=bars.slice(1,-1).filter(x=>x!==opening&&x>signEnd && (x>first ||
      (meter||priorMeter) && x>max(signEnd+6*g,left+8*g)))
    const boundaries=[left,...inner,right]
    const [num,den]=(meter||priorMeter).split('/').map(Number)
    const beats=num*4/den
    // A dot can be separated from a chord by the width of a displaced head.
    // In a crowded column, test each detached dark run independently.
    function displacedDot(n,nextX,multiple=false){
      const lo=round(n.x+.86*g),hi=min(w-1,round(n.x+(multiple?4.2:2.68)*g),round(nextX-.63*g))
      const v=round((n.y-top)*2/g)
      for(const off of multiple?[0]:[0,-1,1]){
        const cy=top+g*((v%2?v:v-1)/2+off)
        const y0=round(cy-.34*g),y1=round(cy+.34*g)
        let a=0,b=0,t=h,d=0,mass=0,count=0,last=0,spacing=0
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
              !occupied.some(u=>abs(u-a)<.6*g)){
              if(!multiple)return true
              // Consecutive augmentation dots must share a baseline and
              // spacing. Stop before the next note, accidental or bar.
              const center=(a+b)/2,step=(center-last)/g
              if(!count?center-n.x>1.95*g:step<.39||step>1.08||count>1&&abs(step-spacing)>.2)break
              last=center;spacing=step
              if(++count===4)break
            }else if(multiple)break
            mass=0;t=h;d=0
          }
        }
        if(multiple)return count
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
          for(const n of triplet){n.dur*=2/3;n.tuplet=3;n.tupletRatio=[3,2]}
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
      const signs={}
      if(starts.has(left)||j===1&&opening!=null)signs.forward=true
      if(stops.has(right))signs.backward=2
      if(!group.length){
        const repeat=similes.find(m=>m.n===1?m.x>left&&m.x<right:m.x===left||m.x===right)
        if(repeat){
          signs.repeatBars=repeat.n
          dur=beats||4
          group.push({x:(left+right)/2,y:top+2*g,midi:null,dur})
        }
      }
      measures.push({left,right,dur,group,signs})
    }
    return {bars:boundaries,measures,meter,fifths,bass}
  }

  // Paired systems have a common measure clock. A bass clef, vertical
  // connector, and aligned bar lines are stronger evidence than mere proximity.
  function joined(pixels,w,upper,lower){
    const g=(upper.gap+lower.gap)/2, a=round(upper.top+4*upper.gap),b=round(lower.top)
    if(b-a>10*g||b-a<1.7*g||abs(upper.left-lower.left)>1.8*g||abs(upper.right-lower.right)>1.8*g)return false
    for(const bar of upper.bars){
      let longest=0
      for(let x=round(bar-.36*g);x<=round(bar+.36*g);x++){
        let count=0
        for(let y=a;y<=b;y++)count+=pixels[y*w+x]||0
        longest=max(longest,count)
      }
      if(longest>.91*(b-a))return true
    }
    return false
  }

  // A longer voice keeps sounding under shorter notes in another voice.
  // Split its duration on the written clock, keeping explicit per-key ties.
  function sustain(system){
    const holding=new Map()
    let previous
    for(const n of system.events){
      const simultaneous=n.heads||[]
      for(const [midi,{end,head}] of holding){
        if(end<=n.at+1e-6||simultaneous.some(m=>m.midi===midi)){
          holding.delete(midi)
          continue
        }
        ;(previous.tieKeys??=[]).push(midi)
        ;(n.keys??=[]).push(midi)
        ;(n.heads??=[]).push({...head,x:n.x,held:true})
        n.keys.sort((a,b)=>a-b)
        n.midi=n.keys.at(-1)
        if(previous.midi===midi && n.midi===midi)previous.tie=true
      }
      if(n.heads){
        n.heads.sort((a,b)=>a.midi-b.midi)
        n.y=n.heads.at(-1).y
        for(const head of n.heads){
          if(!head.held&&head.dur>n.unit&&head.dur>n.dur){
            holding.set(head.midi,{head,end:n.at+head.dur})
          }
        }
      }
      previous=n
    }
    system.notes=system.events.filter(n=>n.midi!=null)
  }
  function analyze({width:w,height:h,data},title='Melodía escaneada',mode='auto',hints={}) {
    if (!Number.isInteger(w) || !Number.isInteger(h) || w<80 || h<30 || max(w,h)>3000 || w*h>maxPixels || data?.length!==4*w*h)
      fail('Usa una imagen nítida con un pentagrama completo y algo de margen.')
    const {pixels,rotation}=deskew(binarize(data,w,h),w,h)
    const {staff,line}=findStaves(pixels,w,h)
    // Keep a second, stricter threshold for counting beams and small dots
    // where compression can bridge two otherwise independent components.
    let luminance=0
    for(let i=0;i<data.length;i+=404)luminance+=data[i+1]
    const negative=luminance/Math.ceil(data.length/404)<118
    const slope=Math.tan(rotation*Math.PI/180)
    const dark=(x,y)=>{
      const v=y+round(x*slope)-round(w*slope/2)
      if(v<0 || v>=h || x<0 || x>=w || !pixels[y*w+x])return false
      const k=(v*w+x)*4
      const shade=data[k]+2*data[k+1]+data[k+2]
      return negative?shade>562:shade<458
    }
    const systems=[],notes=[],events=[],lower=[],lowerSystems=[],groups=[],form=[]
    let at=0,meter='',bassSkipped=0,barBeats=4,lastUpper=null
    if(/^(?:[1-9]|1[0-9])\/(?:2|4|8|16)$/.test(hints?.initialMeter)){
      meter=hints.initialMeter
      const [num,den]=meter.split('/').map(Number)
      barBeats=num*4/den
    }
    for (const [i,s] of staff.entries()) {
      const prev=staff[i-1], next=staff[i+1]
      const above=prev ? (s.top+prev.top+4*prev.gap)/2 : 0
      const below=next ? (s.top+4*s.gap+next.top)/2 : h
      const heads=staffNotes(pixels,w,h,line,s,dark)
        .filter(n=>n.y>=above&&n.y<below).map(({x,y,midi,dur,heads})=>({x,y,midi,dur,heads}))
      const connected=lastUpper && joined(pixels,w,lastUpper,s)
      const gapFrom=prev?(s.top-prev.top)/s.gap:Infinity, gapTo=next?(next.top-s.top)/s.gap:Infinity
      const forceBass=mode==='pair'&&lastUpper&&(connected||gapFrom<14&&gapFrom<=gapTo+1.8)
      const clef=typeof hints?.clefs==='function'?hints.clefs(s,i):hints?.clefs?.[i]
      const found=symbols(pixels,w,h,line,s,heads,dark,meter,lastUpper?.fifths,!!forceBass,clef)
      const aligned=lastUpper&&gapFrom<=15&&abs(s.left-lastUpper.left)<3*s.gap&&abs(s.right-lastUpper.right)<3*s.gap
      const paired=!!(lastUpper&&(forceBass||connected||aligned&&found.bass))
      if(paired&&mode==='upper'){bassSkipped++;lastUpper=null;continue}
      if(!meter&&found.meter){
        meter=found.meter
        const [u,d]=meter.split('/').map(Number)
        barBeats=u*4/d
      }
      const system={...s,notes:heads,events:[],measures:[],bars:found.bars,fifths:found.fifths,bass:found.bass}
      // Decide which staves play together before setting either clock.
      // A late right-hand entrance can otherwise look like an anacrusis
      // and truncate the left hand's first measure.
      if(paired){
        system.pairedWith=systems.length-1
        lowerSystems.push(system)
        const pair=groups.at(-1)
        pair.lower=system
        pair.lowerSpans=found.measures
        pair.bassEvents=found.measures.flatMap(m=>m.group)
        lastUpper=null
      }else{
        systems.push(system)
        groups.push({upper:system,spans:found.measures})
        lastUpper=found.bass?null:system
      }
    }
    // Align a missing beat to a matching printed attack in the other hand.
    // Without a reliable anchor, leave the inferred rest at the end.
    function fill(row,other,staff,left,right,length,duration){
      const missing=length-duration
      if(missing<1e-6)return
      let insert=row.length
      if(other.length && abs(other.reduce((sum,n)=>sum+n.dur,0)-length)<1e-6){
        let a=0,b=0,j=0
        for(const [i,n] of row.entries()){
          while(j<other.length && other[j].x<n.x-.85*staff.gap)b+=other[j++].dur
          if(j===other.length)break
          if(abs(other[j].x-n.x)<.85*staff.gap && abs(b-a-missing)<1e-6){insert=i;break}
          a+=n.dur
        }
      }
      const x=((row[insert-1]?.x??left)+(row[insert]?.x??right))/2
      row.splice(insert,0,{x,y:staff.top+2*staff.gap,midi:null,dur:missing,inferred:true})
    }
    let count=0
    function place(system,row,left,right){
      let cursor=at
      for(const n of row){
        n.at=cursor
        system.events.push(n)
        cursor+=n.dur
        if(abs(cursor*8-round(cursor*8))<1e-6)cursor=round(cursor*8)/8
        if(cursor>4096||++count>10000)fail('Recorta la imagen y escanea un fragmento más corto.')
      }
      system.measures.push({left,right,at,dur:cursor-at})
      return cursor
    }
    let pickupCandidate=0, balancedEnding=false
    for(const pair of groups){
      const {upper,spans,bassEvents=[],lower:bass}=pair
      let start=0
      for(const [j,span] of spans.entries()){
        const {left,right,group,dur}=span
        let end=start
        while(end<bassEvents.length && (j===spans.length-1 || bassEvents[end].x<=right))end++
        const below=bassEvents.slice(start,end)
        start=end
        const lowDur=below.reduce((sum,n)=>sum+n.dur,0)
        const heard=max(dur,lowDur)
        if(meter&&pair===groups[0]&&j===0&&heard<barBeats-1e-6)pickupCandidate=heard
        // A short final bar is often the exact complement of a pickup.
        // Only close the cycle when both outer durations add to one bar.
        balancedEnding=pickupCandidate>0&&at>0&&pair===groups.at(-1)&&j===spans.length-1&&
          abs(heard+pickupCandidate-barBeats)<1e-6
        const measured=meter&&at>0&&right-left>3*upper.gap&&!balancedEnding
        // Keep questionable extra attacks visible in the editor. Never
        // discard one hand to force the meter inferred from the other.
        const length=max(dur,measured?barBeats:0,lowDur)
        fill(group,below,upper,left,right,length,dur)
        if(bass){
          fill(below,group,bass,left,right,length,lowDur)
          place(bass,below,left,right)
        }
        const when=at
        at=place(upper,group,left,right)
        const lowerSpan=pair.lowerSpans?.[j]
        const signs={...span.signs}
        if(lowerSpan&&abs(lowerSpan.right-right)<upper.gap&&abs(lowerSpan.left-left)<upper.gap){
          if(lowerSpan.signs.forward)signs.forward=true
          if(lowerSpan.signs.backward)signs.backward=2
          if(signs.repeatBars!==lowerSpan.signs.repeatBars)delete signs.repeatBars
        }
        form.push({at:when,dur:at-when,...signs})
      }
      sustain(upper)
      events.push(...upper.events)
      notes.push(...upper.notes)
      if(bass){
        sustain(bass)
        lower.push(...bass.events)
      }
    }
    if (!notes.length) fail('Encontré el pentagrama, pero no notas claras. Usa un recorte con más resolución o importa MusicXML.')
    const input={pixels,width:w,height:h,systems}
    for(const staves of [systems,lowerSystems]){
      if(!staves.length)continue
      const pairs=root.EizyTies?.detect({...input,systems:staves})||[]
      for(const [a,b,keys] of pairs){
        const common=keys??(a.midi===b.midi?[a.midi]:[])
        if(common.length&&abs(a.at+a.dur-b.at)<1e-6){
          // A tie can carry a written accidental across a barline. This
          // changes only the continuation, not the key of its new measure.
          for(const midi of common){
            if(b.keys.includes(midi))continue
            const source=a.heads.find(h=>h.midi===midi)
            const target=b.heads.find(h=>!h.accidental&&source&&abs(source.y-h.y)<.01&&abs(h.midi-midi)===1)
            if(!target)continue
            target.midi=midi
            b.keys=b.heads.map(h=>h.midi).sort((a,b)=>a-b)
            b.midi=b.keys.at(-1)
          }
          a.tieKeys=[...new Set([...(a.tieKeys||[]),...common])].filter(m=>a.keys.includes(m)&&b.keys.includes(m))
          if(a.midi===b.midi&&a.tieKeys.includes(a.midi))a.tie=true
        }else {a.slurStart=true;b.slurEnd=true}
      }
    }
    const ink=root.EizyChordOCR?.read({...input,rgba:data,rotation})||[]
    const warnings=[
      'Lectura óptica aproximada. Comprueba las figuras, las alteraciones, los silencios y las ligaduras.',
      (meter?'Se detectó '+meter:'Se propone 4/4')+' a 100 BPM. Verifica los cambios de compás y la tonalidad.'
    ]
    if (events.some(n=>n.inferred)||lower.some(n=>n.inferred)) warnings.push('Se añadieron silencios donde faltaban tiempos entre barras. Comprueba su posición.')
    if (events.some(n=>n.tuplet)||lower.some(n=>n.tuplet)) warnings.push('Hay tresillos detectados. Comprueba su agrupación.')
    if (meter && systems.some(s=>s.measures.some(m=>m.dur>barBeats+1e-6))) warnings.push('Hay compases con más tiempos de los previstos. Revisa la separación de voces.')
    if (staff.some(s=>s.gap<8)) warnings.push('Imagen de baja resolución. Prueba una foto más cercana si faltan notas.')
    if (bassSkipped) warnings.push('Solo voz superior. Se omitieron '+bassSkipped+' pentagramas inferiores.')
    if (lowerSystems.length) warnings.push('Se sincronizaron '+lowerSystems.length+' sistemas de dos pentagramas. Revisa las voces independientes y los acordes.')
    if (lowerSystems.some(s=>!s.bass)) warnings.push('El pentagrama inferior se leyó en clave de sol. Si está en fa, elige el modo de dos manos y vuelve a leer.')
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
    // A short first measure followed by a complete bar is a pickup.
    // The next bar starts on its printed boundary, not at beat four.
    const pickup=pickupCandidate&&(balancedEnding||systems.some(s=>s.measures.some(m=>
      abs(m.dur-barBeats)<1e-6&&!s.events.some(n=>n.inferred&&n.at>=m.at&&n.at<m.at+m.dur))))?pickupCandidate:0
    const beats=balancedEnding?at:pickup+Math.ceil((at-pickup-1e-6)/barBeats)*barBeats
    return {title,meter:meter||'4/4',barBeats,key,bpm:100,beats,
      notes,parts:[],partIndex:0,pickup,chords:[],warnings,scan:{form,staves:systems.length,rotation,fifths,systems,events,ink,bassSkipped,lower,lowerSystems,paired:lowerSystems.length}}
  }
  async function read(file,mode='auto') {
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
      return analyze(pixels,title||'Melodía escaneada',mode)
    } finally {
      image.removeAttribute('src')
      URL.revokeObjectURL(url)
    }
  }
  const api={supports, read, analyze}
  root.EizyScan=api
  if (typeof module==='object') module.exports=api
})(globalThis)
