# NiiVue IDC viewer

> Paused (2026-11-17): IDC support continues in `@niivue/nv-ohif` (OHIF). This repo is kept as a reference and test oracle.

Live: https://niivue.github.io/idc/ (e.g. [CT + TotalSegmentator SEG](https://niivue.github.io/idc/?StudyInstanceUIDs=1.2.840.113654.2.55.187766322555605983451267194286230980878)).

Static, read-only viewer for [Imaging Data Commons](https://portal.imaging.datacommons.cancer.gov/) studies: CT/MR volumes with named DICOM SEG overlays, and slide microscopy. No backend: the browser queries the IDC v3 SQL API, fetches public S3 objects (volumes, SEG) or IDC's DICOMweb proxy (slides), and converts DICOM with [dcm2niix](https://github.com/rordenlab/dcm2niix) (WebAssembly). Rendering: [NiiVue](https://github.com/niivue/niivue).

## Links

```
?StudyInstanceUIDs=<study>                                  image + one auto-selected SEG
?StudyInstanceUIDs=<study>&SeriesInstanceUIDs=<series>      that series (a SEG brings its image)
&view=axial|sagittal|coronal|render                        optional view (default A+C+S+R)
&mode=classic|cinematic-better                              optional 3D render mode for A+C+S+R and Render (default cinematic)
```

`seriesInstanceUID` is accepted as an alias. The View and Mode menus write `view=` and `mode=` into the URL, so a copied link reopens the same view; Cinematic is offered for CT and MR, otherwise the mode falls back to Classic. One study and one series per link. An agent that found a UID through IDC discovery can build this link directly. See IDC's [AI assistants and agents](https://learn.canceridc.dev/ai-assistants/agents) guide for its MCP server (`https://api.imaging.datacommons.cancer.gov/mcp`), agent skill, idc-index and the v3 REST/SQL API.

## What is shown

| Object | Support |
|---|---|
| CT, MR, PT, … with `regularly_spaced_3d_volume` | Axial, Sagittal, Coronal, A+C+S+R or Render, Window menu: DICOM window, robust range (NiiVue's 2–98th percentile; MR, PT, … open in it) and, for CT, OHIF's presets (CT opens in soft tissue W 400 C 40); colormap menu, clip plane menu; Cinematic 3D (the default mode; faster: deferred lighting; better: per-ray lighting) for CT (looks: labels via `cr_ct_mod` or skin + bone, soft tissue, skin + bone, bone, angio) and MR (transfer function fitted to the scan) |
| SEG, BINARY, non-overlapping | Label overlay: native legend (click box: hide/show; double-click: solo), opacity, outline; reference and FrameOfReference must match the image |
| SM (slides): JPEG, JPEG 2000, JPEG-LS or uncompressed tiles | Tiled pan/zoom via DICOMweb; minimap; left drag pan, contrast box or zoom box (menu), right drag zoom box; picker for optical paths / focal planes |
| SEG FRACTIONAL / LABELMAP, SEG on a slide | Via link: image shown, overlay refused with the reason (URL then names the image). In the selector: listed, not selectable |
| Overlapping BINARY SEG | Overlay fails with dcm2niix's error; image stays |
| 2D images (CR, DX, MG, US), localizers, irregular series, SR, RTSTRUCT, … | Listed, not selectable, with the reason (a 2D-only study opens to "No viewable series in this study") |

Window width/centre is shown over the image (lower left, as OHIF). A one-line status bar at the bottom shows the pointer position and value (slide: pixel sample; the crosshair's when the pointer leaves) with the SEG label on the left, then load progress, the segment count and errors, and the licence and source DOI of the image and the SEG on the right (on a narrow screen the bar scrolls; only the status is shortened). Large SM objects in S3 have no frame offset table, which is why slides come from the DICOMweb proxy.

## Slide metadata and the effective manifest

DICOM WSI has no required separate manifest, and the first DICOM instance is not a master index. Each instance describes its own frames; a slide's resolution levels and tiles can span several instances. This organization is independent of pixel compression.

Fetch metadata for **all instances in the series** with `GET <DICOMweb-base>/studies/<studyUID>/series/<seriesUID>/metadata`. For IDC, using the chosen `studyUid` and `seriesUid`:

```ts
import { indexDicomWsiMetadata } from '@niivue/nv-ext-tile/dicom'

const base = 'https://proxy.imaging.datacommons.cancer.gov/current/viewer-only-no-downloads-see-tinyurl-dot-com-slash-3j3d9jyp/dicomWeb'
const seriesUrl = `${base}/studies/${studyUid}/series/${seriesUid}`
const response = await fetch(`${seriesUrl}/metadata`)
if (!response.ok) throw new Error(`Slide metadata: HTTP ${response.status}`)
const { slides } = indexDicomWsiMetadata(await response.json())
```

The response is DICOM JSON metadata, not the pixel payloads. `indexDicomWsiMetadata()` builds an **in-memory effective manifest**: resolution levels, tile positions, optical paths and focal planes, with each tile identified by its SOP Instance UID and frame number. The viewer does not write a `manifest.json`.

In [loadSlide](src/main.ts), `DicomWebWsiSource.open(slides[i], { seriesUrl }, signal)` supplies the selected slide to `NVSlide.fromSource()`. Tiles are retrieved as needed from `${seriesUrl}/instances/<SOPInstanceUID>/frames/<frameNumber>`. These references identify frames, not byte offsets into the original S3 files. The optical-path / focal-plane picker selects among `slides`.

## Develop

```
bun install --frozen-lockfile
bun run dev            # http://localhost:5173/?StudyInstanceUIDs=...
bun test src           # selection + S3 listing
bun run build          # dist/, relative base (GitHub Pages /idc/)
```

Browser checks (Playwright; need a running server, URL as argument, default `http://localhost:5173/`). `GPU=1` runs offline/live/slide in headed Chrome on the real GPU (WebGPU), `BROWSER=webkit` in WebKit; `SHOT=<prefix>` names screenshots (ignored by git). For the Pages build, serve `dist/` under `/idc/` and pass that URL:

| Script | Needs | Checks |
|---|---|---|
| `e2e/offline.mjs` | nothing (fixture) | autoload, labels at off-centre points, series switch |
| `e2e/live.mjs` | IDC | anchor CT/SEG pairs: every segment's label in patient space, WASM vs native counts, races, refusals, other buckets |
| `e2e/slide.mjs` | IDC | three slides stream; optical-path picker |
| `e2e/cinematic.mjs`, `e2e/timing.mjs` | IDC, GPU (headed Chrome) | cinematic render; cold/warm stage timings |

`e2e/lib.mjs` is the shared harness. Real Safari can be driven with `safaridriver` (WebDriver); Playwright WebKit missed the lossless-JPEG bug Safari showed.

`tools/verify_seg.py` decodes a SEG independently (pydicom) and compares it with dcm2niix's label NIfTI in patient space; `tools/seg_points.py` and `tools/make_fixture.py` build the e2e fixtures (Python: numpy, pydicom, nibabel, scipy, highdicom). The anchor DICOM and conversions they read live in the gitignored `data/`.

Pages: `.github/workflows/pages.yml` builds, runs `bun test src` and `e2e/offline.mjs` on the built `dist/`, and deploys on push to `main` (https://niivue.github.io/idc/).

## Dependencies

npm releases, pinned exactly: `@niivue/niivue` 1.0.0-rc.308, `@niivue/nv-ext-tile` 1.0.0-rc.221 (`next` tag), `@niivue/dcm2niix` 1.4.20261122-rc.1 (`rc` tag). dcm2niix `latest` (1.4.20261029) lacks the SEG sidecar's `FrameOfReferenceUID` and `ReferencedSeriesInstanceUID` array, so every SEG would fail the reference check in `src/main.ts`; nv-ext-tile rc.221 also requires dcm2niix ≥ 1.4.20261105-rc.3.
