// Offline workflow (no IDC/S3 traffic; CI-able): IDC SQL and S3 are served from e2e/fixture.
// node e2e/offline.mjs [baseUrl]   (fixture: tools/make_fixture.py)
import { readdirSync, readFileSync } from 'node:fs'
import { harness, labelsAt, launch } from './lib.mjs'

const base = process.argv[2] ?? 'http://localhost:5173/'
const dir = new URL('./fixture/', import.meta.url)
const fx = JSON.parse(readFileSync(new URL('points.json', dir)))
const row = (uid, modality, n, uuid, seg) => ({
  SeriesInstanceUID: uid, Modality: modality, SeriesDescription: modality, instanceCount: n, aws_bucket: 'fixture',
  crdc_series_uuid: uuid, license_short_name: 'CC BY 4.0', source_DOI: '10.0/fixture',
  SegmentationType: seg ? 'BINARY' : null, segmented_SeriesInstanceUID: seg ? fx.ct : null,
  regularly_spaced_3d_volume: seg ? null : true,
})
const sql = { rows: [row(fx.ct, 'CT', 4, 'ct', false), row(fx.seg, 'SEG', 1, 'seg', true)], truncated: false }

const browser = await launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
const { errors, check, backendCheck, noErrors, done } = harness(page)
await page.route('https://api.imaging.datacommons.cancer.gov/**', (r) => r.fulfill({ json: sql }))
/** Fixture S3: list + GET; `failSeg` answers the SEG GET with 503. */
const s3 = (failSeg) => (r) => {
  const url = new URL(r.request().url())
  const prefix = url.searchParams.get('prefix')
  const cors = { 'access-control-allow-origin': '*' }
  if (prefix) {
    const keys = readdirSync(new URL(prefix, dir)).map((f) => `<Contents><Key>${prefix}${f}</Key></Contents>`)
    return r.fulfill({ body: `<ListBucketResult>${keys.join('')}</ListBucketResult>`, headers: cors })
  }
  if (failSeg && url.pathname.startsWith('/seg/')) return r.fulfill({ status: 503, headers: cors })
  return r.fulfill({ body: readFileSync(new URL(url.pathname.slice(1), dir)), headers: cors })
}
await page.route('https://fixture.s3.us-east-1.amazonaws.com/**', s3(false))
await page.goto(`${base}?StudyInstanceUIDs=${fx.study}`)
await page.waitForFunction(() => document.body.dataset.shown, null, { timeout: 60000 })
await backendCheck(page)
const st = await page.evaluate(() => [document.body.dataset.shown, nv.volumes.length, document.getElementById('status').textContent].join('|'))
check(st.startsWith(`${fx.seg}|2`), `study link autoloads the SEG over its CT (${st})`)
const labels = await labelsAt(page, fx.points)
check(fx.points.every((p, i) => labels[i] === p.label), `labels at off-centre points: ${labels.map((l) => l || '(none)').join(', ')}`)
const soft = await page.evaluate(() => [document.getElementById('wlPreset').value, nv.volumes[0].calMin, nv.volumes[0].calMax].join())
check(soft === 'Soft tissue,-160,240', `CT opens in the soft-tissue window (${soft})`)
// Codex round 14: a long one-line status widened the grid column, so the canvas and legend overflowed.
const widths = await page.evaluate(() => {
  const w = () => document.querySelector('main').getBoundingClientRect().width
  const before = w()
  const s = document.getElementById('status')
  const text = s.textContent
  s.textContent = 'Segmentation: '.repeat(80)
  const after = w()
  s.textContent = text
  return [before, after, innerWidth].join()
})
const [mainBefore, mainAfter, viewport] = widths.split(',').map(Number)
check(mainAfter === mainBefore && mainAfter <= viewport, `a long status keeps the canvas width (${widths})`)
// Codex round 15: at phone width the header must not widen the canvas, nor the bar cut the readout or the CC BY links.
const size = page.viewportSize()
await page.setViewportSize({ width: 390, height: size.height })
const narrow = await page.evaluate(() => {
  const cut = (id) => { const e = document.getElementById(id); return e.scrollWidth > e.clientWidth }
  return [document.querySelector('main').getBoundingClientRect().width <= innerWidth, cut('loc'), cut('credit')].join()
})
check(narrow === 'true,false,false', `at 390 px the canvas fits and readout and credit are whole (${narrow})`)
await page.setViewportSize(size)
await page.selectOption('#wlPreset', 'Lung')
const lung = await page.evaluate(() => [nv.volumes[0].calMin, nv.volumes[0].calMax, document.getElementById('wl').textContent].join())
check(lung === '-1350,150,W 1500  C -600', `CT window preset sets the window and its readout (${lung})`)
await page.selectOption('#wlPreset', '')
// View: a menu change rewrites the URL (same series), a reload restores it, Back after a series switch keeps it.
await page.selectOption('#view', 'axial')
check(new URL(page.url()).searchParams.get('view') === 'axial' && (await page.evaluate(() => nv.sliceType)) === 0, 'view change updates URL and slice type')
await page.reload()
await page.waitForFunction((u) => document.body.dataset.shown === u, fx.seg, { timeout: 60000 })
const re = await page.evaluate(() => [document.getElementById('view').value, nv.sliceType, nv.volumes.length].join())
check(re === 'axial,0,2', `reload restores the view and SEG (${re})`)
// Switch to the CT alone, then click a labelled point while the old pair is still shown (Codex round 9):
// neither the readout nor its pointer-leave cache may keep the removed SEG's label.
await page.evaluate(({ ct, mm }) => {
  const s = document.getElementById('series')
  s.value = ct
  s.dispatchEvent(new Event('change'))
  nv.setCrosshairPos(mm)
}, { ct: fx.ct, mm: fx.points[0].mm })
await page.waitForFunction((u) => document.body.dataset.shown === u, fx.ct)
const box = await page.locator('#gl').boundingBox()
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
await page.mouse.move(box.x + box.width / 2, box.y - 20) // the toolbar: slicePointerLeave restores the cache
check((await page.evaluate(() => [nv.volumes.length, document.getElementById('loc').textContent].join())) === '1,', 'explicit CT shows alone; the removed SEG label leaves the readout and its leave cache')
await page.goBack()
await page.waitForFunction((u) => document.body.dataset.shown === u, fx.seg, { timeout: 60000 })
const back = await page.evaluate(() => [document.getElementById('view').value, nv.sliceType, nv.volumes.length, new URL(location).searchParams.get('view')].join())
check(back === 'axial,0,2,axial', `Back restores the SEG pair in the same view (${back})`)
await page.goto(`${base}?StudyInstanceUIDs=${fx.study}&view=toString`)
await page.waitForFunction(() => document.body.dataset.shown, null, { timeout: 60000 })
check((await page.evaluate(() => [document.getElementById('view').value, nv.sliceType, new URL(location).searchParams.has('view')].join())) === 'multiplanar,3,false', 'unknown or inherited view name falls back to A+C+S+R')
noErrors()

// Partial failure: the image installs, its SEG download fails. UI and URL must name the image, and the
// message must not claim the previous selection is shown.
const p2 = await browser.newPage()
await p2.route('https://api.imaging.datacommons.cancer.gov/**', (r) => r.fulfill({ json: sql }))
await p2.route('https://fixture.s3.us-east-1.amazonaws.com/**', s3(true))
await p2.goto(`${base}?StudyInstanceUIDs=${fx.study}&view=coronal`)
await p2.waitForFunction(() => document.body.dataset.shown !== undefined && document.getElementById('status').classList.contains('error'), null, { timeout: 60000 })
const partial = await p2.evaluate(() => [document.body.dataset.shown, nv.volumes.length, new URL(location).searchParams.get('SeriesInstanceUIDs'), nv.sliceType, new URL(location).searchParams.get('view'), document.getElementById('status').textContent].join('|'))
check(partial.startsWith(`${fx.ct}|1|${fx.ct}|1|coronal|`) && partial.endsWith('Showing the image without its segmentation.'), `SEG failure keeps the image and view, says so (${partial.split('|')[5]})`)

// A study IDC does not have: the menu still offers examples and Custom UID.
const p3 = await browser.newPage()
await p3.route('https://api.imaging.datacommons.cancer.gov/**', (r) => r.fulfill({ json: { rows: [], truncated: false } }))
await p3.goto(`${base}?StudyInstanceUIDs=1.2.3`)
await p3.waitForFunction(() => document.getElementById('status').classList.contains('error'), null, { timeout: 60000 })
const menu = await p3.evaluate(() => [...document.querySelectorAll('#series option')].map((o) => o.value))
check(menu.includes('custom') && menu.includes('ex:0'), `missing study keeps the menu (${menu.length} options)`)
await browser.close()
done()
