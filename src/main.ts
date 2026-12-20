import { convert, type Series as Converted } from '@niivue/dcm2niix'
import NiiVue, {
  buildCinematicDefaultPreset,
  CINEMATIC_CT_PRESETS,
  createSlideView,
  DRAG_MODE,
  formatSlideSample,
  getVoxelValue,
  lookupColorMap,
  type NVSlidePoint,
  NVSlide,
  SHOW_RENDER,
  SLICE_TYPE,
  type SlideView,
  VOLUME_RENDER_MODE,
} from '@niivue/niivue'
import { attachSlideMinimap } from '@niivue/niivue/uikit'
import { DicomWebWsiSource, indexDicomWsiMetadata, registerDcm2niixDecoders } from '@niivue/nv-ext-tile/dicom'
import { dicomWindow, fetchSeries, isUid, type Selection, type Series, select, seriesUrl, studySeries, unsupported } from './idc'
import { type Segment, segColormaps } from './seg'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const statusEl = $('status')
const seriesEl = $<HTMLSelectElement>('series')
const segPanel = $('segments')
const opacityEl = $<HTMLInputElement>('opacity')
const outlineEl = $<HTMLInputElement>('outline')
const viewEl = $<HTMLSelectElement>('view')
const modeEl = $<HTMLSelectElement>('mode')
const clipEl = $<HTMLSelectElement>('clip')
const slidePathEl = $<HTMLSelectElement>('slidePath')
const volTools = $('volTools')
const lookEl = $<HTMLSelectElement>('look')
const cmapEl = $<HTMLSelectElement>('cmap')
const wlPresetEl = $<HTMLSelectElement>('wlPreset')
const slideDragEl = $<HTMLSelectElement>('slideDrag')
const wlOut = $('wl')
const locOut = $('loc')

// WebGPU when available: cinematic frames ~1.6x faster than WebGL2 (review-log 2026-12-18).
const hasWebGPU = !!(await (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu?.requestAdapter())
const nv = new NiiVue({ backend: hasWebGPU ? 'webgpu' : 'webgl2', backgroundColor: [0, 0, 0, 1] })
await nv.attachToCanvas($<HTMLCanvasElement>('gl'))
nv.sliceType = SLICE_TYPE.MULTIPLANAR
nv.showRender = SHOW_RENDER.ALWAYS
// Native legend: click a colour box to hide/show, double-click to show only it (again: all); name moves the crosshair.
nv.isLegendToggleEnabled = true
Object.assign(globalThis, { nv }) // console/e2e handle
registerDcm2niixDecoders() // JPEG 2000 / JPEG-LS slide tiles and ICC colour; workers load on first use
// Cinematic-only CT transfer functions (2D keeps its colormap + window); labels tint and gate cr_ct_mod.
for (const [name, cmap] of Object.entries(CINEMATIC_CT_PRESETS)) nv.addColormap(name, cmap)
// NiiVue examples/cinematic cr_angio (contrast-filled vessels); not among core's presets.
nv.addColormap('cr_angio', {
  min: -200, max: 1300, I: [0, 51, 61, 85, 110, 255],
  R: [0, 150, 190, 220, 240, 255], G: [0, 30, 40, 60, 220, 250], B: [0, 20, 35, 50, 190, 240],
  A: [0, 0, 40, 160, 150, 255], E: [0, 0, 0, 0, 150, 255], S: [0, 0, 60, 120, 150, 200],
  gradient: { lo: 60, hi: 160 }, gMax: 1000, shininess: 50,
})
// As nv-ohif: base colormaps, and OHIF's default CT window presets (width, center).
cmapEl.replaceChildren(...['gray', 'hot', 'bone', 'cool', 'warm', 'viridis', 'plasma', 'inferno', 'turbo', 'jet'].map((c) => new Option(c, c)))
const CT_WINDOWS: Record<string, [width: number, center: number]> = {
  'Soft tissue': [400, 40],
  Lung: [1500, -600],
  Liver: [150, 90],
  Bone: [2500, 480],
  Brain: [80, 40],
}
const customWindow = new Option('Custom window', 'custom')
customWindow.disabled = true // shown when a drag sets the window, never picked
const dicomOption = new Option('DICOM window', '')
const ctOptions = Object.keys(CT_WINDOWS).map((k) => new Option(k, k))
// NiiVue's robust range (robustMin..robustMax): MR's DICOM window often keeps the air noise visible.
wlPresetEl.replaceChildren(dicomOption, new Option('Robust range', 'robust'), ...ctOptions, customWindow)
let dicomCal: [number, number] = [0, 0] // the shown image's DICOM window (robust range when it has none that fits)
let robustCal: [number, number] = [0, 0]

let study = ''
let all: Series[] = []
let shown: Selection | undefined
let baseFrameOfRef: unknown
let segSummary = ''
let segMaterials = false // the shown SEG has a `-3d` colormap: per-segment cinematic materials by SNOMED code
let splitNote = ''
let active: AbortController | undefined
let pathAc: AbortController | undefined // pending optical-path open
let slideView: SlideView | undefined
const glCanvas = $<HTMLCanvasElement>('gl')
let slideCanvas = $<HTMLCanvasElement>('slide')

function showCanvas(slide: boolean) {
  slideCanvas.hidden = !slide
  if (!slide) slidePathEl.hidden = true
  volTools.hidden = slide // volume views do not apply to a slide
  slideDragEl.hidden = !slide
  glCanvas.hidden = slide
  wlOut.textContent = locOut.textContent = crosshairText = '' // a click during the download refilled the cache
  if (!slide) slideView?.setSlide(null)
}

/** Open the first optical path / focal plane of an SM series over WADO-RS. */
async function loadSlide(s: Series, signal: AbortSignal) {
  status('Slide: reading metadata')
  const url = seriesUrl(study, s)
  const res = await fetch(`${url}/metadata`, { signal })
  if (!res.ok) throw new Error(`Slide metadata: HTTP ${res.status}`)
  const { slides } = indexDicomWsiMetadata(await res.json())
  if (!slides.length) throw new Error('Slide: no tiled VOLUME images in this series')
  // One slide per optical path and focal plane (nv-ext-tile): offer them all, show the first.
  const open = async (i: number, sig: AbortSignal) => {
    const source = await DicomWebWsiSource.open(slides[i], { seriesUrl: url }, sig)
    try {
      if (!slideView) {
        const readout = (p: NVSlidePoint | null) => {
          const sl = slideView?.slide
          locOut.textContent = p && sl ? formatSlideSample(p.x, p.y, sl.sampleAt(p.x, p.y)) : '' // null: pointer left
        }
        slideView = await createSlideView(slideCanvas, {
          controller: { primaryDragMode: SLIDE_DRAG[slideDragEl.value], secondaryDragMode: DRAG_MODE.roiSelection, onHover: readout, onCrosshair: readout },
        })
        slideCanvas = slideView.canvas // a replacement when a failed WebGPU start spoiled the original
        // A gesture moves the slide under a still pointer: drop the sample until the next hover or click.
        for (const ev of ['pointerdown', 'wheel']) slideCanvas.addEventListener(ev, () => (locOut.textContent = ''), { passive: true })
        attachSlideMinimap(slideView, { corner: 'top-right' }) // top: the readouts own the bottom corners
        slideView.addRenderListener(() => {
          if (slideCanvas.hidden) return // a last frame after leaving the slide must not blank the volume's readout
          const ch = slideView?.slide?.channels.find((c) => c.visible)
          const t = !ch ? '' : Number.isFinite(ch.calMin + ch.calMax) ? winText(ch.calMin, ch.calMax) : 'W/C: full range' // non-finite: stored range
          if (wlOut.textContent !== t) wlOut.textContent = t
        })
      }
      if (sig.aborted) return source.dispose()
      showCanvas(true)
      slideView.setSlide(NVSlide.fromSource(source))
    } catch (e) {
      source.dispose()
      throw e
    }
  }
  await open(0, signal)
  if (signal.aborted) return
  slidePathEl.replaceChildren(
    ...slides.map((x, i) => new Option(`${x.opticalPath}${x.zOffsetUm === undefined ? '' : ` z ${x.zOffsetUm} µm`}`, String(i))),
  )
  slidePathEl.hidden = slides.length < 2
  slidePathEl.onchange = () => {
    // A newer path choice or a series switch (show) supersedes this open; not tied to `signal`,
    // which a failed switch aborts while this slide stays shown.
    pathAc?.abort()
    const { signal: sig } = (pathAc = new AbortController())
    open(Number(slidePathEl.value), sig).catch((e) => sig.aborted || status((e as Error).message, true))
  }
  segPanel.hidden = true
  shown = { base: s }
  status(slides.length > 1 ? `Slide: ${slides.length} optical paths/focal planes` : 'Slide')
}

// Left drag on a slide; right drag is the zoom box, middle drag pans.
const SLIDE_DRAG: Record<string, DRAG_MODE> = { pan: DRAG_MODE.crosshairPan, contrast: DRAG_MODE.contrast, zoom: DRAG_MODE.roiSelection }
slideDragEl.onchange = () => {
  if (slideView?.controller) slideView.controller.primaryDragMode = SLIDE_DRAG[slideDragEl.value]
}

// Readouts: window over the image (lower left, as OHIF); pointer/crosshair position and value in the footer.
const num = (x: number) => String(Number(x.toPrecision(4)))
const winText = (lo: number, hi: number) => `W ${num(hi - lo)}  C ${num((hi + lo) / 2)}`
/** The window a preset value names ('' = the DICOM window). */
const presetCal = (k: string): [number, number] | undefined => {
  const p = CT_WINDOWS[k]
  return p ? [p[1] - p[0] / 2, p[1] + p[0] / 2] : k === '' ? dicomCal : k === 'robust' ? robustCal : undefined
}
const showWindow = () => {
  const v = nv.volumes[0]
  wlOut.textContent = v && !glCanvas.hidden ? winText(v.calMin, v.calMax) : ''
  // A drag away from the chosen preset deselects it, so choosing it again fires a change.
  const want = presetCal(wlPresetEl.value)
  if (v && want && (v.calMin !== want[0] || v.calMax !== want[1])) wlPresetEl.value = 'custom'
}
nv.addEventListener('volumeUpdated', showWindow)
nv.addEventListener('volumeLoaded', showWindow)
const volText = (mm: ArrayLike<number>, value: number | undefined, label?: string) =>
  `${Array.from(mm).slice(0, 3).map((v) => v.toFixed(1)).join(', ')} mm  ${value === undefined ? '' : num(value)}${label ? `  ${label}` : ''}`
let crosshairText = '' // shown again when the pointer leaves the slices
nv.addEventListener('locationChange', (e) => {
  const { mm, values } = e.detail
  const [img, seg] = values
  locOut.textContent = crosshairText = volText(mm, img?.value, seg?.label)
})
// Hover: the voxel under the pointer (RAS, the image's grid); the SEG's label when it shares that grid.
nv.addEventListener('slicePointerMove', (e) => {
  const [img, seg] = nv.volumes
  if (!img) return
  const [x, y, z] = e.detail.voxel
  const label = labelsOnGrid() ? seg.colormapLabel?.labels?.[getVoxelValue(seg, x, y, z)] : undefined
  locOut.textContent = volText(e.detail.mm, getVoxelValue(img, x, y, z), label)
})
nv.addEventListener('slicePointerLeave', () => (locOut.textContent = crosshairText))

function status(msg: string, error = false) {
  statusEl.textContent = msg.replace(/\n+/g, ' · ') // one truncated line in the status bar
  statusEl.title = msg // the tooltip keeps the line breaks
  statusEl.classList.toggle('error', error)
}

/** The requested series from the URL; OHIF's SeriesInstanceUIDs wins over the singular alias. */
function readUrl(): { study: string; series?: string; view: View; mode: Mode } {
  const q = new URLSearchParams(location.search)
  const st = q.get('StudyInstanceUIDs') ?? ''
  const se = q.get('SeriesInstanceUIDs') || q.get('seriesInstanceUID') || undefined
  if (!st) throw new Error('Add ?StudyInstanceUIDs=<uid> to the URL')
  for (const v of [st, se]) {
    if (v?.includes(',')) throw new Error('One study and one series per link are supported')
    if (v !== undefined && !isUid(v)) throw new Error(`Not a DICOM UID: ${v}`)
  }
  return { study: st, series: se, view: viewOf(q.get('view')), mode: modeOf(q.get('mode')) }
}

function urlFor(series?: string): string {
  const q = new URLSearchParams({ StudyInstanceUIDs: study })
  if (series) q.set('SeriesInstanceUIDs', series)
  if (shown?.base.modality !== 'SM') {
    if (viewEl.value !== 'multiplanar') q.set('view', viewEl.value)
    if (wantedMode !== 'cinematic') q.set('mode', wantedMode)
  }
  return `?${q}`
}

// Stage timings (ms) of each install, for e2e/timing.mjs and the console.
type Timing = { label: string; download: number; convert: number; render: number }
const timings: Timing[] = []
Object.assign(globalThis, { timings })
/** Record an install's timing once the next frame paints; not awaited, as rAF pauses in background tabs. */
const rendered = (t: Timing, t0: number) =>
  requestAnimationFrame(() => timings.push({ ...t, render: Math.round(performance.now() - t0) }))

async function toNifti(s: Series, signal: AbortSignal, label: string): Promise<{ out: Converted; first: File; timing: Timing }> {
  const t0 = performance.now()
  const files = await fetchSeries(s, signal, (d, t) => status(`${label}: downloading ${d}/${t}`))
  const t1 = performance.now()
  status(`${label}: converting`)
  const { series, log } = await convert(files, { args: ['-z', 'n', '-ba', 'o'], signal })
  const timing = { label, download: Math.round(t1 - t0), convert: Math.round(performance.now() - t1), render: 0 }
  // ponytail: largest NIfTI wins when a series splits (named in the status); add a picker when a real study needs one.
  const outs = series.filter((x) => x.image.name.endsWith('.nii')).sort((a, b) => b.image.size - a.image.size)
  const out = outs[0]
  if (!out) throw new Error(`${label}: dcm2niix produced no image\n${log.slice(-5).join('\n')}`)
  if (outs.length > 1) splitNote += `\n${label}: series split into ${outs.length} outputs; showing ${out.stem}`
  return { out, first: files[0], timing }
}

let queue: Promise<void> = Promise.resolve()

/** Supersede any running load, then load once it has unwound, so `shown` is never read mid-install. */
function show(requested?: string): Promise<void> {
  active?.abort()
  pathAc?.abort()
  const ac = new AbortController()
  active = ac
  delete document.body.dataset.shown
  locOut.textContent = crosshairText = '' // may name a label of the overlay this request removes; returns on the next crosshair move
  // Until this load settles (syncUi): a view or path change mid-install would pair the old series with the new image.
  viewEl.disabled = modeEl.disabled = clipEl.disabled = slidePathEl.disabled = lookEl.disabled = cmapEl.disabled = wlPresetEl.disabled = true
  queue = queue.then(() => load(requested, ac)).catch((e) => status((e as Error).message, true)) // never leave the queue rejected
  return queue
}

async function load(requested: string | undefined, ac: AbortController) {
  const { signal } = ac
  if (signal.aborted) return
  splitNote = ''
  const prev = shown
  try {
    const sel = select(all, requested)
    if (sel.base.modality === 'SM') {
      if (shown?.base.uid !== sel.base.uid) await loadSlide(sel.base, signal)
      if (signal.aborted) return
      if (sel.refused) status(sel.refused, true)
      syncUi()
      return
    }
    if (shown?.base.uid !== sel.base.uid) {
      const { out, first, timing } = await toNifti(sel.base, signal, 'Image')
      const win = dicomWindow(await first.slice(0, 65536).arrayBuffer())
      const tr = performance.now()
      const vol = await nv.prepareVolume({ url: out.image, name: out.image.name, colormap: cmapEl.value, ...win })
      if (signal.aborted) return
      // A window in other units than the converted image (e.g. Philips MR scaled by 0.001) shows black;
      // a valid one, however narrow (metal), lies within the data range.
      const fits = win && Math.min(win.calMax, vol.globalMax) - Math.max(win.calMin, vol.globalMin) >= 0.01 * (win.calMax - win.calMin)
      robustCal = [vol.robustMin, vol.robustMax]
      dicomCal = fits ? [win.calMin, win.calMax] : robustCal
      dicomOption.disabled = !fits
      // CT opens in OHIF's soft-tissue window, other modalities in the robust range (Chris); the menu restores the DICOM window.
      const ct = sel.base.modality === 'CT'
      for (const o of ctOptions) o.disabled = o.hidden = !ct // hidden alone: typing L still picks Lung
      wlPresetEl.value = ct ? 'Soft tissue' : 'robust'
      ;[vol.calMin, vol.calMax] = presetCal(wlPresetEl.value)!
      showCanvas(false) // leaving a slide only once the new image is ready
      await nv.loadVolumes([vol])
      rendered(timing, tr)
      shown = { base: sel.base }
      baseFrameOfRef = out.json?.FrameOfReferenceUID
      segPanel.hidden = true
    } else if (shown.seg && shown.seg.uid !== sel.seg?.uid) {
      await nv.removeVolume(1)
      locOut.textContent = crosshairText = '' // may name a label of the removed SEG
      shown = { base: sel.base }
      segPanel.hidden = true
    }
    if (sel.seg && shown?.seg?.uid !== sel.seg.uid) {
      status('Image ready; loading segmentation…')
      const { out, timing } = await toNifti(sel.seg, signal, 'Segmentation')
      const segs = (out.json?.Segments as Segment[] | undefined) ?? []
      if (!segs.length) throw new Error('Segmentation has no Segments table')
      // The index's segmented_SeriesInstanceUID is a hint; the SEG object itself must agree.
      const refs = out.json?.ReferencedSeriesInstanceUID // every referenced series (a SEG may derive from several)
      if (!(Array.isArray(refs) && refs.includes(sel.base.uid)) || out.json?.FrameOfReferenceUID !== baseFrameOfRef)
        throw new Error('Segmentation does not reference the image shown (series or frame of reference differs)')
      const maps = segColormaps(segs, lookupColorMap('totalsegmentator'))
      const cmap = nv.addColormap(`seg-${sel.seg.uid}`, maps.flat)
      // Materials (HU gradient ramps) only on CT, for SEGs the table knows: unmatched rows take a CT soft-tissue default.
      segMaterials = sel.base.modality === 'CT' && maps.matched > 0
      if (segMaterials) nv.addColormap(`seg-${sel.seg.uid}-3d`, maps.cinematic)
      const tr = performance.now()
      const vol = await nv.prepareVolume({
        url: out.image,
        name: out.image.name,
        colormap: cmap,
        opacity: Number(opacityEl.value),
        atlasOutline: outlineEl.checked ? 1 : 0,
      })
      if (signal.aborted) return
      await nv.addVolume(vol)
      rendered(timing, tr)
      shown = sel
      segSummary = `${segs.length} segments${segMaterials ? ` (${maps.matched} with 3D materials)` : ''}`
      segPanel.hidden = false
    }
    if (signal.aborted) return
    if (sel.refused) status(sel.refused + splitNote, true)
    else status((shown?.seg ? segSummary : 'Ready') + splitNote)
  } catch (e) {
    if (signal.aborted) return
    ac.abort() // stop this load's remaining downloads/workers
    const note = shown === prev ? (shown ? '\nShowing the previous selection.' : '') : '\nShowing the image without its segmentation.'
    status(`${(e as Error).message}${note}`, true)
  }
  // Keep the view, the URL and the selector on what is actually shown, also after a partial failure.
  if (shown?.base.modality !== 'SM') applyView()
  syncUi()
}

function syncUi() {
  const uid = shown ? (shown.seg ?? shown.base).uid : ''
  seriesEl.value = uid
  document.body.dataset.shown = uid // settled marker for e2e
  viewEl.disabled = slidePathEl.disabled = lookEl.disabled = cmapEl.disabled = wlPresetEl.disabled = false
  if (shown && location.search !== urlFor(uid)) history.replaceState(null, '', urlFor(uid))
  const credit = shown ? ([shown.base, shown.seg].filter(Boolean) as Series[]) : []
  $('credit').replaceChildren(
    ...credit.flatMap((s) => {
      const a = document.createElement('a')
      a.href = `https://doi.org/${s.doi}`
      a.target = '_blank'
      a.rel = 'noopener'
      a.textContent = `doi:${s.doi}`
      return [`${s.modality}: ${s.license}, `, a, '  ']
    }),
  )
}

// View menu values (URL `view=`); unknown or missing means A+C+S+R.
const VIEWS = {
  axial: SLICE_TYPE.AXIAL,
  sagittal: SLICE_TYPE.SAGITTAL,
  coronal: SLICE_TYPE.CORONAL,
  multiplanar: SLICE_TYPE.MULTIPLANAR,
  render: SLICE_TYPE.RENDER,
} as const
type View = keyof typeof VIEWS
const viewOf = (v: string | null): View => (v && Object.hasOwn(VIEWS, v) ? (v as View) : 'multiplanar')
// Render mode menu (URL `mode=`), for the views that include the 3D render; cinematic = faster (deferred lighting).
const MODES = ['classic', 'cinematic', 'cinematic-better'] as const
type Mode = (typeof MODES)[number]
const modeOf = (m: string | null): Mode => (MODES.includes(m as Mode) ? (m as Mode) : 'cinematic')
// The user's mode: shown on CT and MR; others draw Classic without forgetting it.
let wantedMode: Mode = 'cinematic'

/** MR cinematic transfer function, fitted to the scan's own intensities (as nv-ohif). */
function mrColormap(): string {
  const name = `mr-cine-${shown?.base.uid}`
  if (!nv.hasColormap(name)) nv.addColormap(name, { ...buildCinematicDefaultPreset(nv.volumes[0]), labelBlend: 0.7 })
  return name
}

/**
 * The hover readout reads the SEG at the image's voxel, so it needs the same grid. (Cinematic does not:
 * NiiVue resamples a SEG holding only its labelled frames, e.g. UPENN-GBM's 61 of 208 slices.)
 */
function labelsOnGrid(): boolean {
  // As NiiVue's findLabelVolume (view/NVCinematic.ts; not exported): same RAS dims and voxel placement.
  const [img, seg] = nv.volumes
  if (!seg?.dimsRAS || !seg.frac2mm || !img.dimsRAS || !img.frac2mm) return false
  const f = seg.frac2mm
  return [1, 2, 3].every((d) => seg.dimsRAS![d] === img.dimsRAS![d]) && Array.from(img.frac2mm).every((x, k) => Math.abs(x - f[k]) < 1e-3)
}

type Look = [label: string, colormap: () => string, labelMode: 'only' | 'unlabeled' | 'none']
/**
 * Cinematic looks for the shown image (as nv-ohif and examples/cinematic), the first the default:
 * CT in Hounsfield units, MR fitted. The 2D slices keep their colormap + window. None = not offered.
 */
function looks(): Look[] {
  const ct = shown?.base.modality === 'CT'
  if (!ct && shown?.base.modality !== 'MR') return []
  const tinted = ct ? () => 'cr_ct_mod' : mrColormap
  const labelLooks: Look[] = [['Labels only', tinted, 'only'], ['Labels + unlabeled', tinted, 'unlabeled']]
  // Low-fat chest CTs (NLST) stay opaque under cr_ct_mod; skin + bone opens the unlabeled tissue so the labels show.
  if (ct) labelLooks.push(['Labels + skin/bone', () => 'cr_skin_bone', 'unlabeled'])
  const plainLooks: Look[] = ct
    ? [['CT (cr_ct_mod)', () => 'cr_ct_mod', 'none'], ['Skin + bone', () => 'cr_skin_bone', 'none'], ['Bone', () => 'cr_bone', 'none'], ['Angio', () => 'cr_angio', 'none']]
    : [['Greyscale', mrColormap, 'none']]
  return nv.volumes.length > 1 ? [...labelLooks, ...plainLooks] : plainLooks
}

/** Apply the view, mode and look menus; an unavailable Cinematic falls back to Classic. */
function applyView() {
  const ls = looks()
  // Keep the look while the offered looks stay the same (view, mode); a SEG added or removed restores the default.
  if ([...lookEl.options].map((o) => o.value).join() !== ls.map(([label]) => label).join())
    lookEl.replaceChildren(...ls.map(([label]) => new Option(label, label)))
  for (const o of modeEl.querySelectorAll<HTMLOptionElement>('[value^=cinematic]')) o.disabled = !ls.length
  modeEl.value = ls.length ? wantedMode : 'classic'
  const view = viewEl.value as View
  modeEl.disabled = clipEl.disabled = view !== 'render' && view !== 'multiplanar'
  const cinematic = !modeEl.disabled && modeEl.value !== 'classic'
  lookEl.hidden = !cinematic
  nv.volumeRenderMode = cinematic ? VOLUME_RENDER_MODE.CINEMATIC : VOLUME_RENDER_MODE.COMPOSITE
  nv.sliceType = VIEWS[view]
  const look = ls.find(([label]) => label === lookEl.value)
  // Faster = deferred lighting (~6x faster frames); labelled looks take the stronger AO of examples/cinematic's TotalSegmentator table.
  const labelled = look?.[2] !== 'none'
  // Cinematic reads its materials from the SEG's own colormap; the table's interior alpha (lungs 25) would blank
  // the lungs in 2D slices and legend swatches, so materials only in the full-canvas Render view.
  const materials = segMaterials && cinematic && labelled && view === 'render'
  const segMap = shown?.seg && nv.volumes.length > 1 ? `seg-${shown.seg.uid}${materials ? '-3d' : ''}` : ''
  if (segMap && nv.volumes[1].colormap !== segMap) nv.setVolume(1, { colormap: segMap })
  if (look && cinematic) nv.volumeCinematic = { colormap: look[1](), labelMode: look[2], isDeferredLighting: modeEl.value !== 'cinematic-better', ao: labelled ? 0.9 : 0.6, aoRadiusMM: labelled ? 20 : 12 }
}
lookEl.onchange = applyView
cmapEl.onchange = () => nv.volumes.length && nv.setVolume(0, { colormap: cmapEl.value })
wlPresetEl.onchange = () => {
  const cal = presetCal(wlPresetEl.value)
  if (cal && nv.volumes.length) nv.setVolume(0, { calMin: cal[0], calMax: cal[1] })
}
// As nv-ohif: [depth, azimuth, elevation]; depth 2 lies outside the volume, NiiVue's "off".
const CLIPS: Record<string, [number, number, number]> = {
  none: [2, 0, 0],
  left: [0, 270, 0],
  right: [0, 90, 0],
  anterior: [0, 180, 0],
  posterior: [0, 0, 0],
  inferior: [0, 0, -90],
  superior: [0, 0, 90],
}
// NiiVue's "c" key cycle (control/interactions.ts).
const C_KEY_ORDER = ['none', 'posterior', 'right', 'left', 'anterior', 'inferior', 'superior']
// One plane, as the menu says: setClipPlanes turns off any plane the "a" key added and re-targets plane 0.
clipEl.onchange = () => {
  nv.activeClipPlaneIndex = 0
  nv.currentClipPlaneIndex = C_KEY_ORDER.indexOf(clipEl.value) // so "c" continues from the menu's plane
  nv.setClipPlanes([CLIPS[clipEl.value]])
}
// The "c" key cycles planes: keep the menu on the plane shown.
// Keys ("a" picks the plane, "c" cycles it, wheel moves it) and render drags: show the preset all
// planes together match, else blank, so any preset can be picked again.
nv.addEventListener('clipPlaneChange', () => {
  // |depth| > 1 is off, as NiiVue's shader tests it (unused planes start at -2, menu picks write +2).
  const [depth, azimuth, elevation] = nv.getClipPlaneDepthAziElev(0)
  const others = [1, 2, 3, 4, 5].some((i) => Math.abs(nv.getClipPlaneDepthAziElev(i)[0]) <= 1)
  const same = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180) < 1e-3
  const k = others ? undefined
    : Math.abs(depth) > 1 ? 'none'
    : Math.abs(depth) < 1e-3 ? Object.keys(CLIPS).find((n) => n !== 'none' && same(CLIPS[n][1], azimuth) && same(CLIPS[n][2], elevation))
    : undefined
  if (k) clipEl.value = k
  else clipEl.selectedIndex = -1
})
modeEl.addEventListener('change', () => (wantedMode = modeEl.value as Mode)) // before the shared handler below
viewEl.onchange = modeEl.onchange = () => {
  applyView()
  syncUi()
}
opacityEl.oninput = () => nv.volumes.length > 1 && nv.setVolume(1, { opacity: Number(opacityEl.value) })
outlineEl.onchange = () => nv.volumes.length > 1 && nv.setVolume(1, { atlasOutline: outlineEl.checked ? 1 : 0 })

// Datasets verified during development (README, PLAN.md); picking one opens that study.
const EXAMPLES: [label: string, study: string, series?: string][] = [
  ['CT + TotalSegmentator SEG (NLST)', '1.2.840.113654.2.55.187766322555605983451267194286230980878'],
  ['CT + SEG, second pairing (NLST)', '1.2.840.113654.2.55.187766322555605983451267194286230980878', '1.2.276.0.7230010.3.1.3.313263360.40027.1706310312.485948'],
  ['H&E slide, JPEG (CPTAC-LUAD)', '2.25.11321499043287739942958746184768363349'],
  ['H&E slide, JPEG 2000 (CATCH)', '2.25.19454760007169100657755148757857609085'],
  ['Multiplexed fluorescence, 3 channels (HTAN-OHSU)', '2.25.56219147941526607962658668060030231728', '1.3.6.1.4.1.5962.99.1.2000002781.2080371485.1655562444509.4.0'],
  ['Uncompressed mIHC slide, 12 channels (HTAN-OHSU)', '2.25.56219147941526607962658668060030231728', '1.3.6.1.4.1.5962.99.1.1999891937.339225835.1655562333665.4.0'],
  ['Brain MR + glioma SEG (UPENN-GBM)', '1.3.6.1.4.1.14519.5.2.1.265122534843790207378158767777883761830', '1.2.276.0.7230010.3.1.3.17436516.703040.1722971389.369475'],
  ['MR, CC BY-NC bucket', '1.3.6.1.4.1.14519.5.2.1.186051521067863971269584893740842397538', '1.3.6.1.4.1.14519.5.2.1.175414966301645518238419021688341658582'],
  ['MR + FRACTIONAL SEG (overlay not supported)', '1.3.6.1.4.1.14519.5.2.1.7695.2311.106039727348255984980483774237', '1.3.6.1.4.1.14519.5.2.1.7695.2311.230378240269972963231696070064'],
]
const exampleGroup = () => {
  const g = document.createElement('optgroup')
  g.label = 'Examples'
  g.append(...EXAMPLES.map(([label], i) => new Option(label, `ex:${i}`)), new Option('Custom UID…', 'custom'))
  return g
}

seriesEl.onchange = () => {
  const open = (st: string, se?: string) =>
    location.assign(`?${new URLSearchParams(se ? { StudyInstanceUIDs: st, SeriesInstanceUIDs: se } : { StudyInstanceUIDs: st })}`)
  if (seriesEl.value.startsWith('ex:')) {
    const [, st, se] = EXAMPLES[Number(seriesEl.value.slice(3))]
    return open(st, se)
  }
  if (seriesEl.value === 'custom') {
    const [st, se] = (prompt('IDC StudyInstanceUID, optionally followed by a space and a SeriesInstanceUID') ?? '').trim().split(/\s+/)
    seriesEl.value = document.body.dataset.shown ?? '' // keep the menu on what is shown until the new page loads
    if (!st) return
    if (![st, se].every((u) => u === undefined || isUid(u))) return status(`Not a DICOM UID: ${st} ${se ?? ''}`, true)
    return open(st, se)
  }
  history.pushState(null, '', urlFor(seriesEl.value))
  show(seriesEl.value)
}
window.onpopstate = () => {
  const req = readUrl()
  viewEl.value = req.view
  wantedMode = req.mode
  show(req.series)
}

// Before any lookup, so a failed one still leaves a way to pick another study.
seriesEl.replaceChildren(new Option('Choose an example…', ''), exampleGroup())
try {
  if (!new URLSearchParams(location.search).has('StudyInstanceUIDs')) {
    throw new Error('Choose an example or "Custom UID…" from the menu')
  }
  const req = readUrl()
  study = req.study
  viewEl.value = req.view
  wantedMode = req.mode
  status('Querying IDC…')
  all = await studySeries(study)
  if (!all.length) throw new Error(`Study ${study} not found in IDC`)
  const thisStudy = document.createElement('optgroup')
  thisStudy.label = 'This study'
  thisStudy.append(
    ...all.map((s) => {
      const why = unsupported(s, all)
      const o = new Option(`${s.modality} ${s.description} (${s.instances})${why ? ` — ${why}` : ''}`, s.uid)
      o.disabled = !!why
      return o
    }),
  )
  seriesEl.replaceChildren(thisStudy, exampleGroup())
  await show(req.series)
} catch (e) {
  status((e as Error).message, true)
}
