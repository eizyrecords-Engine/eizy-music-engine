/* Local SFZ banks. Index ZIP32 records once and inflate only requested entries.
   No archive paths are ever passed to the filesystem or to a URL loader. */
;(function (root) {
  'use strict'
  const MiB = 1024 * 1024
  const invalid = 'El ZIP está incompleto o dañado. Vuelve a comprimir la carpeta del banco.'
  function check(ok, message = invalid) {
    if (!ok) throw Error(message)
  }

  function utf8(bytes) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
    catch { throw Error('Guarda el SFZ y los nombres de los archivos en UTF-8.') }
  }

  const table = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0)
    return n
  })
  function checksum(bytes) {
    let crc = -1
    for (let i = 0; i < bytes.length; i++) crc = table[(crc ^ bytes[i]) & 255] ^ (crc >>> 8)
    return (crc ^ -1) >>> 0
  }

  async function inflate(packed, size) {
    let stream
    try { stream = new DecompressionStream('deflate-raw') }
    catch { throw Error('Tu navegador no puede descomprimir este ZIP. Actualízalo o crea un ZIP sin compresión.') }
    // Feed small blocks so one compressed chunk cannot queue the whole bank.
    let offset = 0
    const reader = new ReadableStream({
      pull(controller) {
        if (offset >= packed.length) return controller.close()
        const chunk = packed.subarray(offset, offset + 8192)
        offset += chunk.length
        controller.enqueue(chunk)
      }
    }).pipeThrough(stream).getReader()
    const output = new Uint8Array(size)
    let used = 0
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        if (used + value.length > size) {
          await reader.cancel()
          throw Error(invalid)
        }
        output.set(value, used)
        used += value.length
      }
    } catch { throw Error(invalid) }
    check(used === size)
    return output
  }

  function entry(path, packed, method, size, crc) {
    async function arrayBuffer() {
      // Always return an independent buffer. Web Audio can detach it on decode.
      const bytes = method === 8 ? await inflate(packed, size) : packed.slice()
      check(bytes.length === size && checksum(bytes) === crc)
      return bytes.buffer
    }
    return {
      name: path.split('/').pop(), webkitRelativePath: path, size, arrayBuffer,
      async text() { return utf8(await arrayBuffer()) }
    }
  }

  async function open(file) {
    check(Number.isSafeInteger(file?.size) && file.size >= 22)
    check(file.size <= 100 * MiB, 'Elige un ZIP de hasta 100 MiB.')
    let bytes
    try { bytes = new Uint8Array(await file.arrayBuffer()) }
    catch { throw Error('No se pudo leer el ZIP. Vuelve a elegirlo.') }
    check(bytes.length === file.size)
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
    const u16 = i => data.getUint16(i, true), u32 = i => data.getUint32(i, true)
    let end = bytes.length - 22
    const min = Math.max(0, end - 65535)
    while (end >= min && !(u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === bytes.length)) end--
    check(end >= min)
    const count = u16(end + 10), directory = u32(end + 16)
    check(count <= 1500, 'El ZIP admite hasta 1500 archivos y carpetas.')
    check(!u16(end + 4) && !u16(end + 6) && u16(end + 8) === count,
      'Elige un ZIP completo, sin dividir en varias partes.')
    check(directory + u32(end + 12) === end)

    const paths = new Set(), ranges = [], files = []
    let pos = directory, wavBytes = 0, sfzBytes = 0
    for (let i = 0; i < count; i++) {
      check(pos + 46 <= end && u32(pos) === 0x02014b50)
      const flags = u16(pos + 8), method = u16(pos + 10), crc = u32(pos + 16)
      const length = u32(pos + 20), size = u32(pos + 24), nameLength = u16(pos + 28)
      const local = u32(pos + 42), start = pos + 46
      check(!u16(pos + 34) && size !== 0xffffffff && nameLength <= 4096)
      pos = start + nameLength + u16(pos + 30) + u16(pos + 32)
      check(pos <= end)
      const encoded = bytes.subarray(start, start + nameLength)
      const path = utf8(encoded).replace(/\\/g, '/')
      const parts = path.replace(/\/$/, '').split('/')
      check(!/[:\x00-\x1f\x7f]/.test(path) && parts.every(p => p && p !== '.' && p !== '..'),
        'El ZIP contiene una ruta inválida. Comprime solo la carpeta del banco y su contenido.')
      const key = parts.join('/').normalize('NFC').toLowerCase()
      check(!paths.has(key), 'Hay rutas duplicadas en el ZIP. Usa nombres distintos aunque cambien las mayúsculas.')
      paths.add(key)
      check(!(flags & 0x2041), 'Elige un ZIP sin contraseña.')
      check(!(flags & ~0x080e) && (method === 0 || method === 8),
        'Vuelve a crear el ZIP con compresión Deflate o sin compresión.')
      check(method !== 0 || size === length)

      // Check the local header too, including archives with a data descriptor.
      check(local + 30 <= directory && u32(local) === 0x04034b50)
      check(u16(local + 6) === flags && u16(local + 8) === method && u16(local + 26) === nameLength)
      const from = local + 30 + nameLength + u16(local + 28)
      let to = from + length
      check(to <= directory && encoded.every((b, j) => bytes[local + 30 + j] === b))
      const matches = at => u32(at) === crc && u32(at + 4) === length && u32(at + 8) === size
      if (flags & 8) {
        check([crc, length, size].every((value, j) => {
          const field = u32(local + 14 + 4 * j)
          return !field || field === value
        }))
        check(to + 12 <= directory)
        if (u32(to) === 0x08074b50 && !matches(to)) to += 4
        check(to + 12 <= directory && matches(to))
        to += 12
      } else check(matches(local + 14))
      ranges.push([local, to])

      // Finder can add resource forks with the same extensions as real samples.
      if (path.endsWith('/') || parts.includes('__MACOSX') || parts.at(-1).startsWith('._')) continue
      if (key.endsWith('.wav')) wavBytes += size
      else if (key.endsWith('.sfz')) sfzBytes += size
      else continue
      check(wavBytes <= 180 * MiB, 'Las muestras WAV del banco superan 180 MiB sin comprimir.')
      check(sfzBytes <= MiB, 'Los archivos SFZ del banco superan 1 MiB sin comprimir.')
      files.push(entry(path, bytes.subarray(from, from + length), method, size, crc))
    }
    check(pos === end)
    ranges.sort((a, b) => a[0] - b[0])
    for (let i = 1; i < ranges.length; i++) check(ranges[i - 1][1] <= ranges[i][0])
    return files
  }

  root.EizyBankZip = { open }
  if (typeof module === 'object') module.exports = root.EizyBankZip
})(globalThis)
