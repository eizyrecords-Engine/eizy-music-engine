const { test }=require('node:test')
const assert=require('node:assert/strict')
const {detect}=require('../studio/harmony-ties.js')

// Generate our own staff geometry. The goal is to distinguish a smooth bow
// from straight ink, without needing an existing score or a font renderer.
function sheet(g,rows,bows=[],options={}){
  const width=26*g,height=15*g,top=5*g
  const pixels=new Uint8Array(width*height)
  const notes=rows.map(([x,y],i)=>({x:x*g,y:top+y*g,midi:72-2*y,at:i,dur:1}))
  for(let x=0;x<width;x++)for(let y=0;y<height;y++){
    const u=x/g,v=(y-top)/g
    let ink=v>=-.064&&v<=4.064&&Math.abs(v-Math.round(v))<=.064
    if(options.bar && v>=0 && v<=4 && Math.abs(u-12)<.09)ink=true
    if(options.beam && u>=4.5 && u<=20.5 && Math.abs(v+1)<.25)ink=true
    if(options.rule && u>=4.7 && u<=19.3 && Math.abs(v-2.72)<.095)ink=true
    for(const [cx,cy] of rows){
      if(((u-cx)/.6)**2+((v-cy+.22*(u-cx))/.45)**2<1)ink=true
      const up=cy>=2
      if(Math.abs(u-cx-(up ? .5 : -.5))<.08 && Math.abs(v-cy)<=3 && (up?v<=cy:v>=cy))ink=true
      if(options.dots && (u-cx-1)**2+(v-cy-.54)**2<.033)ink=true
    }
    for(const [a,b,side,offset,bend] of bows){
      const [ax,ay]=rows[a],[bx,by]=rows[b]
      const t=(u-ax-.62)/(bx-ax-1.24)
      if(t<0||t>1)continue
      const curve=ay+(by-ay)*(u-ax)/(bx-ax)+side*(offset+bend*4*t*(1-t))
      if(Math.abs(v-curve)<Math.max(.065,.55/g)+.035*4*t*(1-t))ink=true
    }
    pixels[y*width+x]=+ink
  }
  return {width,height,pixels,systems:[{gap:g,top,left:0,right:width-1,notes}]}
}
test('Tied repetitions survive a barline, spacing and size changes',()=>{
  for(const g of [8,12,22]){
    const image=sheet(g,[[4,3.5],[14,3.5],[20,3.5]],[[0,1,1,.31,.82],[1,2,1,.31,.82]],{bar:true})
    const pairs=detect(image),notes=image.systems[0].notes
    assert.equal(pairs.length,2)
    assert.equal(pairs[0][0],notes[0])
    assert.equal(pairs[0][1],notes[1])
    assert.equal(pairs[1][0],notes[1])
    assert.equal(pairs[1][1],notes[2])
  }
})
test('Phrase connections can slope upward or downward and span intervening heads',()=>{
  const image=sheet(16,[[4,0],[9,1],[16,.5],[20,-.5]],[[0,2,-1,.76,1.27],[2,3,-1,.56,.85]])
  const [a,,c,d]=image.systems[0].notes
  assert.deepEqual(detect(image),[[a,c],[c,d]])
})
test('Beams, rules, stems, dots, barlines and bare noteheads do not form ties',()=>{
  for(const g of [8,14,22]){
    const image=sheet(g,[[4,2],[9,2],[15,2],[20,2]],[],{beam:true,bar:true,dots:true,rule:true})
    assert.deepEqual(detect(image),[])
  }
})
test('A tie cannot span different systems or come from an incomplete bitmap',()=>{
  const image=sheet(12,[[4,3],[18,3]],[[0,1,1,.61,.92]])
  const [staff]=image.systems
  assert.deepEqual(detect({...image,systems:staff.notes.map(n=>({...staff,notes:[n]}))}),[])
  assert.deepEqual(detect({...image,pixels:[]}),[])
})
