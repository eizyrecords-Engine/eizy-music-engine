const test = require('node:test')
const assert = require('node:assert/strict')
const { read, expand } = require('../studio/harmony-form.js')

// Small DOM fixtures corresponding to single partwise MusicXML measures.
function el(localName, attributes = {}, ...children) {
  return {
    localName, children: children.filter(c => typeof c === 'object'),
    textContent: children.map(c => c.textContent ?? c).join(''),
    getAttribute: name => attributes[name] ?? null
  }
}
const m = (...children) => el('measure', {}, ...children)
const sound = options => el('sound', options)
const bar = (location, ...children) => el('barline', { location }, ...children)
const repeat = (direction, options) => el('repeat', { direction, ...options })
const ending = (type, number) => el('ending', { type, number })
const mark = (text, options) => el('direction', {},
  el('direction-type', {}, el('words', {}, text)), sound(options))
const percent = (number = '') => el('attributes', {}, el('measure-style', {},
  el('measure-repeat', { type: number ? 'start' : 'stop' }, String(number))))
const path = bars => expand(bars).order

test('Unmarked measures and a regular slash chord are left alone', () => {
  assert.deepEqual(expand([]), { order: [], source: [], warnings: [] })
  const marks = read([m(el('harmony', {}, 'C/E')), m(mark('Coda nocturna')), m(sound({ tempo: '120' }))])
  assert.deepEqual(marks, [{}, {}, {}])
  assert.deepEqual(expand(marks), { order: [0,1,2], source: [0,1,2], warnings: [] })
})

test('One- and two-bar percent marks copy contents only, including chains', () => {
  const marks = read([m(), m(), m(percent(2)), m(), m(), m(), m(percent()), m(percent(1)), m()])
  assert.deepEqual(expand(marks), {
    order: [0,1,2,3,4,5,6,7,8],
    source: [0,1,0,1,0,1,6,6,6], warnings: []
  })
  assert.deepEqual(expand([{ backward: 2 }, { repeatBars: 1 }]), {
    order: [0,0,1], source: [0,0,0], warnings: []
  })
})

test('Repeat counts are total passes. Inner repeats restart on each outer pass', () => {
  const marks = read([m(), m(bar('left', repeat('forward'))),
    m(bar('left', repeat('forward'))), m(bar('right', repeat('backward', { times: '3' }))),
    m(bar('right', repeat('backward'))), m()])
  const phrase = [1,2,3,2,3,2,3,4]
  assert.deepEqual(path(marks), [0,...phrase,...phrase,5])
  assert.deepEqual(path([{}, { backward: true }, {}, { backward: true }]), [0,1,0,1,2,3,2,3])
})

test('Numbered endings span bars, support ranges and stop before the next section', () => {
  const marks = read([m(bar('left', repeat('forward'))),
    m(bar('left', ending('start', '1–2'))),
    m(bar('right', ending('stop', '1,2'), repeat('backward'))),
    m(bar('left', ending('start', '3')), bar('right', ending('discontinue', '3'))), m()])
  assert.deepEqual(marks.map(b => b.endings), [undefined,[1,2],[1,2],[3],undefined])
  assert.deepEqual(path(marks), [0,1,2,0,1,2,0,3,4])
  assert.deepEqual(path([{}, { endings:[1], backward:2 }, { endings:[2] }, {}]), [0,1,0,2,3])
  assert.deepEqual(path([{}, { endings:[1], backward:2 }, { endings:[2], backward:2 }, { endings:[3] }]),
    [0,1,0,2,0,3])
})

test('D.C. al Fine respects final ending on return, after-jump can request repeats', () => {
  const marks = read([m(), m(mark('Fine.')), m(mark('D. C. al Fine'))])
  assert.deepEqual(path(marks), [0,1,2,0,1])
  assert.deepEqual(path([{}, { endings:[1], backward:2 }, { endings:[2], fine:true }, { jump:'dc' }]),
    [0,1,0,2,3,0,2])
  const again = read([m(bar('right', repeat('backward', { 'after-jump':'yes' }))),
    m(sound({ fine:'yes' })), m(sound({ dacapo:'yes' }))])
  assert.deepEqual(path(again), [0,0,1,2,0,0,1])
})

test('D.S. al Coda follows explicit labels even with several segno and coda signs', () => {
  const marks = read([m(), m(sound({ segno:'A' })), m(sound({ segno:'B' })),
    m(mark('A la Coda', { tocoda:'2' })), m(mark('D.S. al Coda', { dalsegno:'A' })),
    m(sound({ coda:'1' })), m(sound({ coda:'2' })), m()])
  assert.deepEqual(path(marks), [0,1,2,3,4,1,2,3,6,7])
})

test('Direction symbols and words work without sound, including accented Spanish labels', () => {
  const sign = name => el('direction', {}, el('direction-type', {}, el(name)))
  const marks = read([m(), m(sign('segno')), m(mark('To Coda')), m(mark('Dal Ségno al Coda')),
    m(), m(sign('coda'))])
  assert.deepEqual(path(marks), [0,1,2,3,1,2,5])
  assert.deepEqual(path(read([m(mark('Signo')), m(mark('Fin')), m(mark('Desde el signo al fin'))])), [0,1,2,0,1])
})

test('A coda glyph following text is part of a direction, not a jump target', () => {
  const toGlyph = text => el('direction', {}, el('direction-type', {}, el('words', {}, text)),
    el('direction-type', {}, el('coda')))
  const bars = read([m(mark('𝄋')), m(toGlyph('To')), m(toGlyph('D.S. al')), m(), m(mark('𝄌'))])
  assert.deepEqual(bars[1], { toCoda:true })
  assert.deepEqual(bars[2], { jump:'ds', until:'coda' })
  assert.deepEqual(path(bars), [0,1,2,0,1,4])
})

test('Malformed or excessive instructions stay bounded, warn and never reference missing content', () => {
  const broken = expand([{ repeatBars:2 }, { jump:'ds' }])
  assert.deepEqual(broken.source, [0,1])
  assert.equal(broken.warnings.length, 2)
  const huge = expand([{ forward:true }, { forward:true }, { backward:999999 }, { backward:999999 }])
  assert.ok(huge.order.length <= 8192 && huge.warnings.length)
  assert.deepEqual(huge.source, huge.order)
  assert.ok(expand([{toCoda:true}, {jump:'dc'}]).warnings.length)
})
