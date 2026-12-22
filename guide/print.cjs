// Electron side of guide/build.mjs: opens the built guide page in a hidden window, waits for paginate.js to lay out
// the pages, then prints them to PDF. Started as: electron guide/print.cjs <page.html> <out.pdf> <report.json>
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const [htmlFile, pdfFile, reportFile] = process.argv.slice(-3)

app.commandLine.appendSwitch('force-color-profile', 'srgb')
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { offscreen: false, sandbox: true, contextIsolation: true } })
  const fail = (msg) => {
    fs.writeFileSync(reportFile, JSON.stringify({ error: msg }, null, 2))
    app.exit(1)
  }
  win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) console.error('[page]', e.message) })
  try {
    await win.loadFile(path.resolve(htmlFile))
    let report = null
    for (let i = 0; i < 240 && !report; i++) {
      await new Promise((r) => setTimeout(r, 250))
      report = await win.webContents.executeJavaScript('window.__paged || null')
    }
    if (!report) return fail('The guide page never finished laying out (window.__paged).')
    if (report.error) return fail(report.error)
    const pdf = await win.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      pageSize: 'A4',
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      displayHeaderFooter: false,
      generateDocumentOutline: true,
      generateTaggedPDF: true
    })
    fs.writeFileSync(pdfFile, pdf)
    fs.writeFileSync(reportFile, JSON.stringify(report, null, 2))
    app.exit(0)
  } catch (err) {
    fail(String(err?.stack || err))
  }
})
