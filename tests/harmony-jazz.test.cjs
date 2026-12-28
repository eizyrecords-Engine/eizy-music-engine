const test = require('node:test')
const assert = require('node:assert/strict')
const { parseChord, xmlChord, arrange } = require('../studio/harmony-engine.js')
const { fromText } = require('../studio/harmony-symbols.js')

function canonical(c) {
  return c.root == null ? 'N.C.' : c.tonic + c.suffix + (c.slash ? '/' + c.slash : '')
}

test('Printed and typed jazz symbols share qualities, tensions, inversions and spelling', () => {
  const examples = [
    ['B♭min(Maj7)/D♭', 'BbmMaj7/Db', [0,3,7,11], 1],
    ['A−Δ⁹/E', 'AmMaj9/E', [0,3,7,11,14], 4],
    ['F♯mM11/G♯', 'F#mMaj11/G#', [0,3,7,11,14,17], 8],
    ['Ami⁶⁄⁹/C', 'Am6/9/C', [0,3,7,9,14], 0],
    ['E♭ma9/B♭', 'Ebmaj9/Bb', [0,4,7,11,14], 10],
    ['G♯Ø⁹', 'G#m9b5', [0,3,6,10,14], 8],
    ['C+△⁷', 'Cmaj7#5', [0,4,8,11], 0],
    ['D7sus(♭9)', 'D7sus4b9', [0,5,7,10,13], 2],
    ['Fsus7', 'F7sus4', [0,5,7,10], 5],
    ['Bb7b9sus4', 'Bb7sus4b9', [0,5,7,10,13], 10],
    ['C7(9,13)', 'C7add9add13', [0,4,7,10,14,21], 0],
    ['G7/♭9/D', 'G7b9/D', [0,4,7,10,13], 2],
    ['E7(+9,-13)/B♭', 'E7#9b13/Bb', [0,4,7,10,15,20], 10],
    ['F7(♭9,♯9)', 'F7b9#9', [0,4,7,10,13,15], 5],
    ['C(♭5)', 'Caddb5', [0,4,6], 0],
    ['GALT', 'G7alt', [0,4,8,10,13], 7],
    ['C7(omit5)', 'C7omit5', [0,4,10], 0],
    ['Dmi7-5', 'Dm7b5', [0,3,6,10], 2],
    ['Fdom7', 'F7', [0,4,7,10], 5]
  ]
  for (const [name, normalized, intervals, bass] of examples) {
    const c = parseChord(name)
    assert.ok(c, name)
    assert.equal(canonical(c), normalized, name)
    assert.deepEqual(c.intervals, intervals, name)
    assert.deepEqual(parseChord(normalized).intervals, intervals, normalized)
    assert.equal(c.bass, bass, name)
  }
  assert.equal(parseChord('N. C.').root, null)
})

test('Slash bass and both altered ninths survive analysis, arranging and MusicXML export', () => {
  const name = 'B♭7(♭9,♯9)/F'
  const parsed = parseChord(name)
  assert.deepEqual(parsed.colors, [11,1])
  assert.deepEqual(parsed.degrees.filter(([degree]) => degree === 9), [[9,13],[9,15]])
  const result = arrange({ beats:4, chords:[{ at:0, dur:4, name }] }, 'base')
  assert.deepEqual(result.warnings, [])
  assert.equal(result.chords[0].bass % 12, 5)
  const xml = xmlChord(name)
  assert.match(xml, /<bass-step>F<\/bass-step>/)
  assert.match(xml, /<degree-value>9<\/degree-value><degree-alter>-1<\/degree-alter>/)
  assert.match(xml, /<degree-value>9<\/degree-value><degree-alter>1<\/degree-alter>/)
})

test('PDF spaces and fragmented bass labels stay attached to the right chord', () => {
  const run = (text,x) => ({ text, x, y:66, w:8 * text.length, h:14 })
  const notes = [80,280,480,680].map((x,at) => ({ x, at, dur:1 }))
  const scan = { beats:4, scan:{ systems:[{ notes, top:100, left:10, right:900, gap:10 }] } }
  const source = [run('E♭ Δ9 / G',80), run('A7 (♭9, ♯11)',280), run('C',480),
    run('DOM7',489), run('/F♯',525), run('DØ⁹',680), run('D.S. al Coda',140)]
  assert.deepEqual(fromText(source,scan).map(c => c.name), ['Ebmaj9/G','A7b9#11','C7/F#','Dm9b5'])
})

test('Conflicting or malformed names are never silently promoted to chords', () => {
  for (const name of ['C7#9#9','G7b9#9b9','D7(no5,#5)','D7b9(','A7//C','G7/F/G','D99',
    'Coda','D.C.','Fmaj7(9,foo)','E7/','F7++','Cm7sus4','G7b99','E7//b9']) {
    assert.equal(parseChord(name), null, name)
  }
})
