// Lays the guide out into fixed A4 pages before guide/build.mjs prints it.
// The source (#src) is a list of sections: .cover and .toc are single pages as written; each .chapter flows its
// blocks onto as many pages as it needs. A block that doesn't fit moves to the next page (a heading goes with it,
// so a heading never ends a page); a step list splits between its steps. Then the contents page gets its page
// numbers and links. window.__paged reports the result (pages, chapters, blocks too tall for a page).
;(async () => {
  const report = { pages: 0, chapters: [], tooTall: [], missingMarkers: [] }
  try {
    await document.fonts.ready
    await Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r }))))
    const broken = [...document.images].filter((i) => !i.naturalWidth).map((i) => i.getAttribute('src'))
    if (broken.length) throw new Error(`Pictures that didn't load: ${broken.join(', ')}`)

    // numbered markers on the screenshots (from guide/shots/markers.json, put in by build.mjs)
    const MARKERS = window.MARKERS || {}
    for (const fig of document.querySelectorAll('figure.shot[data-shot]')) {
      const name = fig.dataset.shot
      const frame = fig.querySelector('.frame')
      const only = fig.dataset.marks ? fig.dataset.marks.split(',').map(Number) : null
      const list = (MARKERS[name] || []).filter((m) => !only || only.includes(m.n))
      if (only) for (const n of only) if (!list.find((m) => m.n === n)) report.missingMarkers.push(`${name} #${n}`)
      for (const m of list) {
        if (m.y > 96.5 || m.y < 1) report.missingMarkers.push(`${name} #${m.n} (at the edge, probably off screen)`)
        const s = document.createElement('span')
        s.className = 'marker'
        s.textContent = m.n
        s.style.left = `${m.x}%`
        s.style.top = `${m.y}%`
        frame.appendChild(s)
      }
    }

    const src = document.getElementById('src')
    const book = document.getElementById('book')
    let pageNo = 0
    const makePage = (cls, chapterTitle) => {
      const page = document.createElement('div')
      page.className = `page ${cls || ''}`
      pageNo++
      page.dataset.n = pageNo
      const body = document.createElement('div')
      body.className = 'page-body'
      page.appendChild(body)
      if (chapterTitle !== null) {
        const foot = document.createElement('div')
        foot.className = 'page-foot'
        foot.innerHTML = `<span>IV Studio Guide</span><span class="foot-ch"></span><span class="foot-n">${pageNo}</span>`
        foot.querySelector('.foot-ch').textContent = chapterTitle || ''
        page.appendChild(foot)
      }
      book.appendChild(page)
      return { page, body }
    }
    const over = (body) => body.scrollHeight > body.clientHeight + 1
    const keepsNext = (el) => el && (/^H[2-4]$/.test(el.tagName) || el.classList.contains('keep'))

    const sections = [...src.children]
    for (const sec of sections) {
      if (sec.classList.contains('single')) {
        const { page, body } = makePage(sec.dataset.page || '', sec.classList.contains('cover') ? null : sec.dataset.title || '')
        if (sec.id) page.id = sec.id
        while (sec.firstChild) body.appendChild(sec.firstChild)
        if (over(body)) report.tooTall.push(`${sec.dataset.title || sec.className} page`)
        continue
      }
      const title = sec.dataset.title
      const blocks = [...sec.children]
      const opener = blocks[0]?.classList.contains('opener') ? blocks.shift() : null
      let { page, body } = makePage('chapter-first', title)
      if (sec.id) page.id = sec.id
      report.chapters.push({ id: sec.id, title, page: pageNo })
      if (opener) {
        page.classList.add('has-opener')
        page.insertBefore(opener, body)
      }
      const next = () => ({ page, body } = makePage('', title))
      for (const block of blocks) {
        if (block.classList.contains('page-break') && body.children.length) { next(); continue }
        if (block.classList.contains('page-break')) continue
        body.appendChild(block)
        if (!over(body)) continue
        // a list splits between its items
        if ((block.tagName === 'OL' || block.tagName === 'UL') && block.children.length > 1) {
          const rest = block.cloneNode(false)
          while (over(body) && block.children.length > 1) rest.insertBefore(block.lastElementChild, rest.firstChild)
          if (!over(body)) {
            const start = Number(block.getAttribute('start') || 1)
            if (block.tagName === 'OL') { rest.setAttribute('start', start + block.children.length); rest.style.counterReset = `s ${start - 1 + block.children.length}` }
            rest.classList.add('continued')
            next()
            body.appendChild(rest)
            if (over(body)) report.tooTall.push(`${title}: a list`)
            continue
          }
          while (rest.firstChild) block.appendChild(rest.firstChild)
        }
        // otherwise the block moves to a new page, with the heading(s) just before it
        const carry = [block]
        let prev = block.previousElementSibling
        while (keepsNext(prev) && prev !== body.firstElementChild) {
          carry.unshift(prev)
          prev = prev.previousElementSibling
        }
        if (body.children.length > carry.length) {
          next()
          for (const el of carry) body.appendChild(el)
        }
        if (over(body)) report.tooTall.push(`${title}: ${(block.textContent || block.tagName).trim().slice(0, 60)}`)
      }
    }
    src.remove()

    // the contents page
    for (const a of document.querySelectorAll('[data-toc]')) {
      const ch = report.chapters.find((c) => c.id === a.dataset.toc)
      if (!ch) throw new Error(`The contents names a chapter that isn't there: ${a.dataset.toc}`)
      a.setAttribute('href', `#${ch.id}`)
      a.querySelector('.toc-n').textContent = ch.page
    }
    report.pages = pageNo
    window.__paged = report
  } catch (err) {
    window.__paged = { error: String(err?.message || err) }
  }
})()
