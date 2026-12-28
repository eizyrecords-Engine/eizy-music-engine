const test = require('node:test')
const assert = require('node:assert/strict')
const { crc32, deflateRawSync } = require('node:zlib')
const { open } = require('../studio/harmony-bank-zip.js')

const MiB = 1024 * 1024
const file = bytes => new File([bytes], 'banco.zip')

// Build small fixtures, including malformed metadata that normal zip writers reject.
function zip(entries) {
  const records = [], index = []
  let offset = 0
  for (const e of entries) {
    const path = Buffer.from(e.path), data = Buffer.from(e.data ?? '')
    const method = e.method ?? 8, flags = e.flags ?? (e.descriptor ? 0x808 : 0x800)
    const packed = e.packed ?? (method === 8 ? deflateRawSync(data) : data)
    const header = Buffer.alloc(30), central = Buffer.alloc(46), sizes = Buffer.alloc(12)
    sizes.writeUInt32LE(e.crc ?? crc32(data))
    sizes.writeUInt32LE(packed.length, 4)
    sizes.writeUInt32LE(e.size ?? data.length, 8)
    header.writeUInt32LE(0x04034b50)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(flags, 6)
    header.writeUInt16LE(method, 8)
    if (!e.descriptor) sizes.copy(header, 14)
    header.writeUInt16LE(path.length, 26)
    central.writeUInt32LE(0x02014b50)
    header.copy(central, 6, 4, 30)
    sizes.copy(central, 16)
    central.writeUInt32LE(offset, 42)
    const trailer = e.descriptor === 'signed' ? Buffer.concat([Buffer.from('PK\x07\x08'), sizes])
      : e.descriptor ? sizes : Buffer.alloc(0)
    records.push(header, path, packed, trailer)
    index.push(central, path)
    offset += header.length + path.length + packed.length + trailer.length
  }
  const end = Buffer.alloc(22), directory = Buffer.concat(index), comment = Buffer.from('Eizy')
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(comment.length, 20)
  return Buffer.concat([...records, directory, end, comment])
}
const bank = (...entries) => open(file(zip(entries)))

test('SFZ bank exposes only mapping and sample files, including nested UTF-8 names', async () => {
  assert.equal(globalThis.EizyBankZip.open, open)
  const sfz = '<region> sample=Notas/Mi suave.WAV', wav = Buffer.from([82, 73, 70, 70, 0, 255])
  const files = await bank(
    { path: 'Pianó/', method: 0 },
    { path: 'Pianó/Banco.SfZ', data: sfz, descriptor: 'signed' },
    { path: 'Pianó\\Notas\\Mi suave.WAV', data: wav, method: 0 },
    { path: 'Pianó/Notas/Otra.wav', data: wav, descriptor: 'unsigned' },
    { path: 'Pianó/license.txt' }, { path: 'Pianó/Notas/._Mi suave.WAV' },
    { path: '__MACOSX/Pianó/Banco.SfZ' })
  assert.deepEqual(files.map(f => [f.name, f.webkitRelativePath, f.size]), [
    ['Banco.SfZ', 'Pianó/Banco.SfZ', Buffer.byteLength(sfz)],
    ['Mi suave.WAV', 'Pianó/Notas/Mi suave.WAV', wav.length],
    ['Otra.wav', 'Pianó/Notas/Otra.wav', wav.length]
  ])
  assert.equal(await files[0].text(), sfz)
  for (const sample of files.slice(1)) {
    const first = await sample.arrayBuffer()
    assert.deepEqual(Buffer.from(first), wav)
    structuredClone(first, { transfer: [first] })
    assert.deepEqual(Buffer.from(await sample.arrayBuffer()), wav)
  }
})

test('entries are inflated on demand and checked for CRC, actual size and encoding', async () => {
  const [good, badCRC, corrupt, large, short, text] = await bank(
    { path: 'a.sfz', data: 'música' },
    { path: 'b.wav', data: 'bad', method: 0, crc: 1 },
    { path: 'c.wav', packed: Buffer.of(255) },
    { path: 'd.wav', data: Buffer.alloc(2 * MiB), size: 8 },
    { path: 'e.wav', data: 'short', size: 42 },
    { path: 'f.sfz', data: Buffer.of(255) })
  assert.equal(await good.text(), 'música')
  for (const entry of [badCRC, corrupt, large, short]) await assert.rejects(entry.arrayBuffer(), /dañado/)
  await assert.rejects(text.text(), /UTF-8/)
})

test('rejects unsafe paths, names ambiguous across platforms, and malformed UTF-8', async () => {
  for (const path of ['/a.wav', '../a.wav', 'a/./b.wav', 'a\\..\\b.sfz', 'a//b.wav',
    'C:\\a.sfz', 'a\x00.wav', '\\\\share\\file.wav', '../bad.txt']) {
    await assert.rejects(bank({ path }), /ruta/)
  }
  await assert.rejects(bank({ path: 'A/É.wav' }, { path: 'a\\e\u0301.WAV' }), /duplicadas/)
  await assert.rejects(bank({ path: Buffer.of(255) }), /UTF-8/)
})

test('checks archive and aggregate output budgets before extraction', async () => {
  await assert.rejects(open({ size: 100 * MiB + 1 }), /100 MiB/)
  const tooMany = zip([])
  tooMany.writeUInt16LE(1501, 10)
  await assert.rejects(open(file(tooMany)), /1500/)
  const a = { path: 'a.wav', size: 180 * MiB }, b = { path: 'b.sfz', size: MiB }
  assert.equal((await bank(a, b)).length, 2)
  await assert.rejects(bank(a, { path: 'c.WAV', size: 1 }), /180 MiB/)
  await assert.rejects(bank(b, { path: 'd.sfz', size: 1 }), /1 MiB/)
})

test('rejects truncated archives, inconsistent local records, encryption and unsupported compression', async () => {
  const sample = { path: 'a.wav', data: 'sample' }
  const bytes = zip([sample])
  await assert.rejects(open(file(bytes.subarray(0, -1))), /dañado/)
  bytes[30] ^= 1
  await assert.rejects(open(file(bytes)), /dañado/)
  await assert.rejects(bank({ ...sample, method: 0, size: 42 }), /dañado/)
  await assert.rejects(bank({ ...sample, flags: 1 }), /contraseña/)
  await assert.rejects(bank({ ...sample, method: 12 }), /Deflate/)
})

const local=require('../studio/harmony-bank.js')
function wave(bits=16,channels=1){
  const frames=4410,rate=44100,stride=bits/8*channels
  const f=Buffer.alloc(44+frames*stride)
  f.write('RIFF')
  f.writeUInt32LE(f.length-8,4)
  f.write('WAVEfmt ',8)
  f.writeUInt32LE(16,16)
  f.writeUInt16LE(1,20)
  f.writeUInt16LE(channels,22)
  f.writeUInt32LE(rate,24)
  f.writeUInt32LE(rate*stride,28)
  f.writeUInt16LE(stride,32)
  f.writeUInt16LE(bits,34)
  f.write('data',36)
  f.writeUInt32LE(f.length-44,40)
  for(let i=0;i<frames*channels;i++)f.writeIntLE(Math.floor(2**(bits-2)*Math.sin(Math.floor(i/channels)*2*Math.PI*440/rate)),44+i*bits/8,bits/8)
  return f
}
const readBank=async sfz=>local.load(await bank(
  {path:'Saxo/Mapa.sfz', data:sfz},
  {path:'Saxo/WAV/Toma 1.WAV', data:wave(24,2)},
  {path:'Saxo/WAV/Toma 2.wav', data:wave()}))

test('Nested SFZ preserves sample rates, velocity layers, relative paths, alternating takes, and fixed tuning',async()=>{
  const instrument=await readBank(
    '<control> default_path=WAV\\\n<global> key=A4\n'+
    '<group> hivel=75\n<region> sample=Toma 1.wav\n'+
    '<group> lovel=76 seq_length=2 loop_mode=loop_continuous loop_start=0 loop_end=4409\n'+
    '<region> seq_position=1 sample=Toma 2.wav\n<region> seq_position=2 sample=Toma 1.wav')
  assert.equal(instrument.count,2)
  assert.equal(instrument.bytes,4410*4*2)
  const choose=local.player(instrument)
  assert.equal(choose(68,1),null)
  assert.equal(choose(69,.65).seq,1)
  const r=choose(69,.99)
  assert.equal(r.pos,1)
  assert.equal(choose(69,.99).pos,2)
  assert.equal(choose(69,.99).pos,1)
  assert.ok(Math.abs(r.audio[25]-.5)<.001)
  for(const tuning of [432,440,444]){
    const track=new Float32Array(44100)
    local.strike(r,track,69,tuning,0,44100,1,.4)
    assert.ok(track.every(Number.isFinite))
    const crossings=track.reduce((n,x,i)=>n+(x>0&&track[i-1]<=0),0)
    assert.ok(Math.abs(crossings-tuning)<=1)
  }
})
test('Local samples alter each selected instrument only and uncovered keys use the factory sound',async()=>{
  const {render}=require('../studio/harmony-audio.js')
  const loaded=await readBank('<region> lokey=20 hikey=84 pitch_keycenter=C4 sample=WAV/Toma 2.wav')
  const score={barBeats:4,beats:1,bpm:100,notes:[{midi:64,at:0,dur:1}]}
  const take={chords:[{at:0,dur:1,bass:40,voicing:[48,52,55,59]}]}
  const play=localBanks=>render(score,take,{localBanks,instrument:'sax'})
  const normal=await play({})
  for(const [slot,channel] of [['sax','lead'],['piano','piano'],['bass','bass']]){
    const output=await play({[slot]:loaded})
    for(const key of Object.keys(output)){
      assert.ok(output[key].every(Number.isFinite))
      const matches=Buffer.from(output[key].buffer).equals(Buffer.from(normal[key].buffer))
      assert.equal(matches,key!==channel)
    }
    assert.ok(output[channel].some(n=>Math.abs(n)>.01))
  }
  assert.deepEqual(await play({sax:await readBank('<region> key=65 sample=WAV/Toma 2.wav')}),normal)
})
test('No partial install on missing resources, unsupported mapping, corrupt input or ambiguous SFZ',async()=>{
  for(const map of ['<region> key=80 sample=../missing.wav','<region> sample=../../remote.wav',
      '#include "remote.sfz"\n<region> sample=s.wav','<region> lovel=95 hivel=3 sample=a.wav',
      '<region> sample=other.flac','<region> sw_last=C4 sample=WAV/Toma 1.WAV'])
    await assert.rejects(readBank(map))
  await assert.rejects(local.load(await bank({path:'a.sfz',data:'<region> sample=x.wav'},{path:'x.wav',data:'abc'})),/WAV/)
  await assert.rejects(local.load(await bank({path:'a.sfz'},{path:'b.sfz'})),/solo archivo/)
})
