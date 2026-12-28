/* Keep the played bar number separate from its written contents. A percent
   repeat borrows the latter, never the navigation marks of the previous bar. */
(function (root) {
  'use strict'
  const MAX_PLAYS = 64, MAX_BARS = 8192
  const children = e => Array.from(e.children || [])
  const attr = (e, key) => (e.getAttribute(key) || '').trim()
  const label = text => String(text || '').normalize('NFD').toLowerCase()
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

  function passes(text) {
    const result = new Set()
    for (const match of String(text).matchAll(/(\d+)(?:\s*[-–—]\s*(\d+))?/g)) {
      const from = Number(match[1]), to = Math.min(MAX_PLAYS, Number(match[2] || from))
      for (let n = Math.max(1, from); n <= to; ++n) result.add(n)
    }
    return Array.from(result)
  }

  function words(bar, text) {
    const s = label(text.replace(/𝄋/g,' segno ').replace(/𝄌/g,' coda '))
    if (/^(d ?c|da capo|desde el principio)\b/.test(s)) bar.jump = 'dc'
    else if (/^(d ?s|dal segno|del segno|desde el signo)\b/.test(s)) bar.jump = 'ds'
    else if (/^(to|go to|alla|a la|al|ir a la|salta a la) coda\b/.test(s)) bar.toCoda = true
    else if (/^(fine|fin)$/.test(s)) bar.fine = true
    else if (/^(segno|signo)( \d+)?$/.test(s)) bar.segno = true
    else if (/^coda( \d+)?$/.test(s)) bar.coda = true
    if (bar.jump && /\bcoda\b/.test(s)) bar.until = 'coda'
    if (bar.jump && /\b(fine|fin)\b/.test(s)) bar.until = 'fine'
  }

  function sound(bar, e) {
    for (const [name, key] of [['segno','segno'], ['coda','coda'], ['tocoda','toCoda'], ['dalsegno','jump']]) {
      const id = attr(e, name)
      if (!id || id === 'no') continue
      bar[key] = key === 'jump' ? 'ds' : true
      if (id !== 'yes') bar[key + 'Id'] = id
    }
    if (attr(e, 'dacapo') === 'yes') bar.jump = 'dc'
    if (attr(e, 'fine') && attr(e, 'fine') !== 'no') bar.fine = true
  }

  function read(measures) {
    const bars = Array.from(measures, () => ({}))
    let repeatBars = 0, endings = []
    Array.from(measures).forEach((measure, i) => {
      const bar = bars[i]
      let nextEndings = null
      for (const e of children(measure)) {
        if (e.localName === 'sound') sound(bar, e)
        if (e.localName === 'direction') {
          // A printed instruction can combine text and a separate coda
          // glyph. In “To 𝄌” the glyph is not a destination.
          const tokens = []
          for (const dir of children(e)) {
            if (dir.localName !== 'direction-type') continue
            for (const sign of children(dir)) {
              if (sign.localName === 'words') tokens.push(sign.textContent)
              if (sign.localName === 'segno' || sign.localName === 'coda') tokens.push(sign.localName)
            }
          }
          if (tokens.length) words(bar, tokens.join(' '))
          for (const dir of children(e)) if (dir.localName === 'sound') sound(bar, dir)
        }
        if (e.localName === 'attributes') {
          for (const style of children(e)) {
            if (style.localName !== 'measure-style') continue
            for (const sign of children(style)) {
              if (sign.localName === 'measure-repeat') {
                repeatBars = attr(sign, 'type') === 'stop' ? 0 : Number(sign.textContent.trim() || 1)
              }
            }
          }
        }
        if (e.localName !== 'barline') continue
        const loc = attr(e, 'location')
        for (const sign of children(e)) {
          if (sign.localName === 'ending') {
            const start = attr(sign, 'type') === 'start'
            const list = start ? passes(attr(sign, 'number') || sign.textContent) : []
            if (start ? loc === 'right' : loc !== 'left') nextEndings = list
            else endings = list
          }
          if (sign.localName === 'repeat') {
            if (attr(sign, 'direction') === 'forward') {
              const first = bars[loc === 'right' ? i + 1 : i]
              if (first) first.forward = true
            } else if (attr(sign, 'direction') === 'backward') {
              const last = bars[loc === 'left' ? i - 1 : i]
              if (last) {
                last.backward = Number(attr(sign, 'times') || 2)
                if (attr(sign, 'after-jump') === 'yes') last.afterJump = true
              }
            }
          }
          if (sign.localName === 'segno' || sign.localName === 'coda') {
            const target = bars[loc === 'right' ? i + 1 : i]
            if (target) target[sign.localName] = true
          }
        }
      }
      if (repeatBars) bar.repeatBars = repeatBars
      if (endings.length) bar.endings = endings
      if (nextEndings) endings = nextEndings
    })
    return bars
  }

  // Treat consecutive alternate endings as the tail of a single loop.
  // For example |: A [1 B :| [2 C | closes *after* C, skipping C on pass 1
  // and B on pass 2. Inner loops reset each time the outer loop restarts.
  function sections(bars, warn) {
    const starts = [], close = [], volta = []
    let implicit = 0
    for (let i = 0; i < bars.length; ++i) {
      const b = bars[i]
      if (b.forward) starts.push(i)
      if (!b.backward) continue
      const start = starts.pop() ?? implicit
      let total = b.backward === true ? 2 : Number(b.backward), last = i
      if (!(total > 0 && Number.isInteger(total))) total = 2
      if (b.endings?.length) {
        let first = i
        while (first > start && bars[first - 1].endings?.length) first--
        while (bars[last + 1]?.endings?.length && !bars[last + 1].forward) last++
        for (let j = first; j <= last; j++) {
          for (const n of bars[j].endings) if (Number.isInteger(n)) total = Math.max(total, n)
          if (bars[j].backward && bars[j].backward !== true) total = Math.max(total, bars[j].backward)
        }
        // A first ending marked "1, 2" and a repeat sign implies pass 3.
        for (const n of b.endings) if (Number.isInteger(n)) total = Math.max(total, n + 1)
        for (let j = first; j <= last; j++) volta[j] = last
      }
      if (total > MAX_PLAYS) warn('Se limitó el número de repeticiones de una sección.')
      close[last] = { start, total: Math.min(total, MAX_PLAYS), pass: 1, afterJump: b.afterJump }
      implicit = last + 1
      i = last
    }
    return { close, volta }
  }

  function expand(descriptors) {
    const bars = Array.from(descriptors, b => b || {})
    const order = [], source = [], contents = [], warnings = new Set()
    const warn = s => warnings.add(s)
    const { close, volta } = sections(bars, warn)
    const hasJump = bars.some(b => b.jump === 'dc' || b.jump === 'ds')
    for (let i = 0; i < bars.length; i++) {
      const count = bars[i].repeatBars
      contents[i] = i
      if (!count) continue
      if (Number.isInteger(count) && count > 0 && i >= count) contents[i] = contents[i - count]
      else warn('Hay un signo de repetición sin suficientes compases anteriores.')
    }
    function destination(i, sign, id, step) {
      let fallback = -1
      for (let j = i + step; j >= 0 && j < bars.length; j += step) {
        if (!bars[j][sign]) continue
        const target = bars[j][sign + 'Id']
        if (!id || target === id) return j
        if (!target && fallback < 0) fallback = j
      }
      return fallback
    }
    let jumped = false, inCoda = false, until = '', steps = 0
    const pass = loop => jumped && !loop.afterJump ? loop.total : loop.pass
    for (let i = 0; i < bars.length;) {
      if (++steps > MAX_BARS * 8 || order.length >= MAX_BARS) {
        warn('La partitura excede el límite de compases al desplegar las repeticiones.')
        break
      }
      const b = bars[i], loop = close[i], bracket = close[volta[i]]
      const play = !bracket || b.endings.includes(pass(bracket))
      if (play) {
        order.push(i)
        source.push(contents[i])
        if (b.fine && (!hasJump || jumped && (until !== 'coda' || inCoda))) break
        if (b.toCoda && jumped && !inCoda && until !== 'fine') {
          const target = destination(i, 'coda', b.toCodaId, 1)
          if (target >= 0) {
            inCoda = true
            i = target
            continue
          }
          warn('No se encontró el destino de la Coda.')
        }
      }
      if (loop) {
        if (pass(loop) < loop.total) {
          loop.pass++
          i = loop.start
          continue
        }
        loop.pass = 1
      }
      if (play && !jumped && (b.jump === 'dc' || b.jump === 'ds')) {
        const target = b.jump === 'dc' ? 0 : destination(i, 'segno', b.jumpId, -1)
        if (target >= 0) {
          jumped = true
          until = b.until
          i = target
          continue
        }
        warn('No se encontró el signo de destino de D.S.')
      }
      i++
    }
    return { order, source, warnings: Array.from(warnings) }
  }

  const api = { read, expand }
  root.EizyForm = api
  if (typeof module === 'object') module.exports = api
})(globalThis)
