// Cinematic 3D on a real GPU (headed Chrome, Metal): node e2e/cinematic.mjs [baseUrl]. SwiftShader cannot
// path-trace the anchor volume in time, so this is a local check, not CI.
import { ANCHOR_STUDY as STUDY, harness, LUNG_CT, launch } from './lib.mjs'

const base = process.argv[2] ?? 'http://localhost:5173/'
const shot = process.env.SHOT ?? 'cinematic'
const MR = ['1.3.6.1.4.1.14519.5.2.1.186051521067863971269584893740842397538', '1.3.6.1.4.1.14519.5.2.1.175414966301645518238419021688341658582'] // CC BY-NC bucket
const browser = await launch(true)
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
const { check, noErrors, done } = harness(page, (m) => m.type() === 'error' || /cinematic:/.test(m.text()))
// Fraction of the canvas area that is not background, from a screenshot (a WebGL/WebGPU canvas
// cannot be read back without preserveDrawingBuffer). A black render is the failure being guarded.
const lit = async () => {
  const box = await page.locator('#gl').boundingBox()
  const png = (await page.screenshot({ clip: box })).toString('base64')
  return page.evaluate(async (src) => {
    const img = new Image(); img.src = `data:image/png;base64,${src}`; await img.decode()
    const g = document.createElement('canvas'); g.width = 200; g.height = 150
    const ctx = g.getContext('2d'); ctx.drawImage(img, 0, 0, 200, 150)
    const d = ctx.getImageData(0, 0, 150, 150).data // left part: skip the legend
    let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 150) n++
    return n / (d.length / 4)
  }, png)
}
await page.goto(`${base}?StudyInstanceUIDs=${STUDY}`)
await page.waitForFunction(() => /segments/.test(document.getElementById('status').textContent), null, { timeout: 300000 })
const win0 = await page.evaluate(() => [nv.volumes[0].calMin, nv.volumes[0].calMax].join())
await page.selectOption('#view', 'render')
await page.selectOption('#mode', 'cinematic')
await page.waitForTimeout(6000)
const q = new URL(page.url()).searchParams
check(q.get('view') === 'render' && !q.has('mode'), 'view in the URL; the default mode (Cinematic faster) is not')
const seg = await page.evaluate(() => [nv.volumeRenderMode, nv.volumeCinematic.colormap, nv.volumeCinematic.labelMode, nv.volumes[0].colormap.toLowerCase(), nv.volumes[1].colormap.endsWith('-3d')].join())
check(seg === '3,cr_ct_mod,only,gray,true', `cinematic labels tint cr_ct_mod with the SEG's material copy; 2D keeps grey (${seg})`)
const segLit = await lit()
check(segLit > 0.05, `labels render (${(segLit * 100).toFixed(1)}% lit)`)
await page.screenshot({ path: `${shot}-seg.png` })
await page.selectOption('#mode', 'cinematic-better')
const better = await page.evaluate(() => [nv.volumeRenderMode, nv.volumeCinematic.isDeferredLighting].join())
check(better === '3,false', `better mode traces lighting per ray (${better})`)
await page.selectOption('#mode', 'cinematic')
check((await page.evaluate(() => [nv.volumes[0].calMin, nv.volumes[0].calMax].join())) === win0, `2D window kept through cinematic (${win0})`)
await page.selectOption('#series', LUNG_CT)
await page.waitForFunction((u) => document.body.dataset.shown === u, LUNG_CT, { timeout: 300000 })
await page.waitForTimeout(6000)
const ct = await page.evaluate(() => [nv.volumeRenderMode, nv.volumes.length, nv.volumeCinematic.colormap, nv.volumeCinematic.labelMode].join())
check(ct === '3,1,cr_ct_mod,none', `CT alone stays cinematic (${ct})`)
check((await lit()) > 0.05, 'CT renders')
await page.screenshot({ path: `${shot}-ct.png` })
await page.goBack()
await page.waitForFunction(() => nv.volumes.length === 2 && document.body.dataset.shown, null, { timeout: 300000 })
const backLook = await page.evaluate(() => [document.getElementById('look').value, nv.volumeCinematic.labelMode].join())
check(backLook === 'Labels only,only', `Back to the SEG restores the label look (${backLook})`)
await page.selectOption('#mode', 'classic')
await page.selectOption('#view', 'multiplanar')
const off = await page.evaluate(() => [nv.volumeRenderMode, nv.sliceType, nv.volumes[0].colormap.toLowerCase(), nv.volumes[0].calMin, nv.volumes[0].calMax, nv.volumes[1].colormap.endsWith('-3d')].join())
check(off.startsWith('0,3,gray,') && off.endsWith(',false') && new URL(page.url()).search.endsWith('mode=classic') && !/view/.test(new URL(page.url()).search), `leaving cinematic restores grey A+C+S+R and the flat SEG colours (${off})`)
// MR: fitted greyscale preset, own colormap; a copied cinematic link restores view and mode.
await page.goto(`${base}?StudyInstanceUIDs=${MR[0]}&SeriesInstanceUIDs=${MR[1]}&view=render&mode=cinematic`)
await page.waitForFunction((u) => document.body.dataset.shown === u, MR[1], { timeout: 300000 })
await page.waitForTimeout(6000)
const mr = await page.evaluate(() => [nv.volumeRenderMode, nv.sliceType, nv.volumeCinematic.colormap, document.getElementById('view').value, document.getElementById('mode').value].join())
check(mr === `3,4,mr-cine-${MR[1]},render,cinematic`, `MR cinematic from a copied link (${mr})`)
check((await lit()) > 0.05, 'MR renders')
await page.screenshot({ path: `${shot}-mr.png` })
noErrors()
await browser.close()
done()
