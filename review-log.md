# Review log

## I0 evidence (2026-11-16)

Anchor STANDARD pair: CT `…97114726565566537928831413367474015470` (129 inst, idc-open-data/19ecafc9-…), SEG `…40027.1706310312.485948` (1 inst, e3e15a77-…). S3 listing + anonymous GET OK.

- dcm2niix 67379e8 native: CT 512×512×129 int16; SEG `74 segments, 2683 frames -> 512x512x129 grid, 9806989 labeled voxels, 0 in more than one segment`, 1.04 s. Label NIfTI 33.8 MB (no 4D needed; the plan's 2.33 GiB per-segment estimate does not apply).
- SEG affine is the CT grid with y and z flipped (max |Δaffine| 359 mm): equal dims, different index order — exactly the case counts alone miss.
- `tools/verify_seg.py` (pydicom decode → per-frame ImagePositionPatient → LPS → NIfTI voxel): 74 segments, 9,806,989 voxels, 0 mismatched; per-segment counts equal.
- Sidecar: LabelValue = SegmentNumber 1..74, SegmentLabel, RGB (already converted from CIELab), SCT codes.
- SEG metadata (pydicom): BINARY, explicit VR LE; ReferencedSeriesSequence = STANDARD CT, all 129 referenced SOPs present; FrameOfReferenceUID identical to CT.
- Browser (vendored WASM, hash = built): label counts per value identical to native; 7 interior points (spleen, kidneys, liver, aorta, lung lobe, T4) sample the right label through NiiVue's placement of the y/z-flipped grid.

## Advisor (Fable) checkpoint 1 — 2026-11-16

Advice: I0 not at exit — WASM never run, representation not demonstrated (`selectedLabels` only dims, so isolate must use `hiddenLabels`), SEG metadata unrecorded; Q1/Q4/Q5 were unconfirmed; tell Chris about side effects; start slides feasibility early; set up the loop.
Disposition: all done above. Chris confirmed Fable = advisor tool and Q4/Q5 defaults. Isolate implemented with `hiddenLabels`. Slides feasibility queued next.

## Advisor (Fable) — I0 exit / first end-to-end, 2026-11-16

Advice: I0 passes. Blocking I1: superseded overlay could install (no abort check after awaited nv calls; `shown` read mid-install); timings not split. Blocking I2: verify LUNG pair, one point per segment, reference/FoR validation owner. Non-blocking: regular-volume gate limitation, URL semantics into Decisions, abort siblings on fetch error, credit innerHTML.
Disposition: race reproduced by e2e (FAIL on old code) and fixed by serialising loads; siblings aborted; credit uses DOM nodes; URL semantics recorded; others queued in Status.

## LUNG pair (2026-11-16)

dcm2niix: 74 segments, 2674 frames, 9,750,875 voxels, 0 overlapping. `verify_seg.py`: 0 mismatched. ReferencedSeriesSequence = LUNG CT; FoR equal. Browser: counts equal native; 74/74 per-segment points (`tools/seg_points.py`) correct for both pairs. Counts differ between pairs, so a pair swap fails the check.

## Timings (2026-11-16, M4 Pro, headed Chrome/WebGPU, home network; `node e2e/timing.mjs`)

| run | stage | download ms | convert ms | render ms |
|---|---|---|---|---|
| cold | CT (68 MB, 129 files) | 1933 | 119 | 199 |
| cold | SEG (89 MB, 1 file) | 5575 | 1494 | 83 |
| warm | CT | 129 | 86 | 179 |
| warm | SEG | 138 | 1476 | 85 |

Total to overlay: cold 9.9 s, warm 2.3 s (includes the IDC SQL query). Warm = browser HTTP cache (S3 sends ETag/Last-Modified). SEG conversion (1.5 s) is the warm bottleneck; Range-chunked SEG retrieval not justified yet.

## Advisor (Fable) — release gate / I1–I2 exit, 2026-11-16

Advice and disposition:
1. Correctness suites never ran on WebGPU → `GPU=1` mode (headed Chrome, Metal) asserts `nv.backend === 'webgpu'`; offline/live/slide pass (35 checks).
2. Built app under `/idc/` stale → `dist/` served at `/idc/`, all suites rerun: headless 31 ok, WebGPU 35 ok, WebKit 31 ok.
3. Safari unverified → Playwright WebKit (`BROWSER=webkit`): offline/live/slide pass. Real Safari still a manual check.
4. Fresh clone → `git clone` + `bun install --frozen-lockfile` + build + test pass. Two committed screenshots removed; `*.png` ignored.
5. Unsupported SEG link showed nothing → base shown with "Segmentation not shown: <reason>"; unit test + live FRACTIONAL SEG (`…2311.230378240269972963231696070064`) pass.
6. Cinematic black without WebGPU → checkbox disabled without a WebGPU adapter and for non-CT images.
7. No README → added (URL recipe, object matrix, limits, rebuild commands, vendor sha256, release-order trap).
8. No offline fixture → `tools/make_fixture.py` (synthetic 16×12×4 CT + 2-segment off-centre SEG, 28 KB) + `e2e/offline.mjs` (IDC/S3 routed to the fixture). It caught a real bug: a SEG without RecommendedDisplayCIELab crashed the overlay; now fallback colours.
Housekeeping: failed-GET retrieval case added. Not done (recorded for Chris): WebGL2 bug repro not yet narrowed with example data on Metal; mono full CI not run.

## Audit 2026-11-17

See audit_response.md. Safari 27.2 (real, safaridriver): CPTAC JPEG slide was solid cyan → IDC proxy transcoded `type="image/jpeg"` requests to lossless JPEG (SOF3, 25 KB vs stored 4.3 KB baseline); nv-ext-tile de81ece0 requests the stored syntax; Safari renders both slides and the anchor CT+SEG (WebGPU, 74 segments). After all fixes, built app under `/idc/`: headless + WebGPU offline/live/slide + cinematic = 73 checks pass; WebKit offline/live/slide 31 pass.

## dcm2niix reference audit 2026-11-17

External audit of 6e8c84f: two P2s (multiple referenced series collapsed to the first; implicit-VR (0008,1200) references skipped). Fixed in 4843716; an internal review then found that explicit VR also captured unrelated nested series UIDs (RelatedSeriesSequence) and that an empty UID was read uninitialized, fixed in 8315639 (latched to (0008,1115)). The sidecar `ReferencedSeriesInstanceUID` is now an array; the app checks membership. test_seg.py passes, dcm_qa matches the baseline, and the IDC offline (5) and live (16) suites pass with vendored `dcm2niix-8315639.tgz`.

## npm releases 2026-12-18 (niivue rc.303, nv-ext-tile rc.216, dcm2niix 1.4.20261122-rc.1)

Same session, Apple Silicon Mac, headed Chrome (Metal, WebGPU), anchor study, dev servers, main (3a48f2d, vendored) and branch interleaved (ms; two runs each):

| Build | Run | CT download | SEG download | SEG convert | Total to overlay |
|---|---|---|---|---|---|
| main | cold | 2219 / 2274 | 4953 / 17669 | 1486 / 1518 | 10707 / 22171 |
| branch | cold | 2099 / 1925 | 9633 / 5874 | 1489 / 1505 | 14988 / 11094 |
| main | warm | 128 / 131 | 87 / 89 | 1498 / 1506 | 2233 / 2268 |
| branch | warm | 131 / 128 | 84 / 84 | 1493 / 1508 | 2269 / 2281 |

Load time unchanged: cold is S3-bound (10–22 s, noisy), warm is SEG conversion (1.5 s, same in dcm2niix rc.1).

Cinematic (`nv.cinematicFrameMs`, mean of first 10 refinement frames, labels only):

| Build | Backend | Lighting | ms/frame |
|---|---|---|---|
| main | WebGPU | material table | 31.8 |
| branch | WebGL2 | default / stochastic / deferred | 42.6 / 14.2 / 6.9 |
| branch | WebGPU | default / stochastic / deferred | 27.0 / 6.3 / 4.6 |

Shipped: WebGPU when available, `isDeferredLighting: true` (new in rc.303): ~6.6x faster cinematic frames than main (31.8 → 4.8 ms measured in-app), same look. WebGL2 cinematic now colours labels (black on main), so the WebGPU gate is removed. Visual change vs main: lung lobes render as opaque tinted surfaces (main's table made them dark and translucent); everything else matches (cmp-main/cmp-branch screenshots, same camera). `labelMode: 'unlabeled'` (nv-ohif's default) shows only the skin surface here, so `only` stays.

Checks, built app under `/idc/` (vite preview): GPU offline 7, slides 13, live 17; headless offline 6, slides 11; WebKit offline 6; cinematic 6; all pass. Unit 4 pass; fresh `bun install --frozen-lockfile` + build pass. Real Safari 27.2 (safaridriver, dev server): both slides open and anchor CT+SEG loads (74 segments); screenshots blank because the screen was locked, so Safari is functionally, not visually, checked, and cinematic was not toggled there.

## Portal track V2–V5 2026-12-18
Evidence in `~/src/mono/scratch/idc-viewer/` (v2–v5.md). Built dist at /idc/: offline 10 (headless, WebKit), 11 (GPU); live 17 (GPU), 16 (WebKit); slide 13 (GPU), 11 (WebKit); cinematic 10. Real-GPU matrix (9 cases × WebGPU/WebGL2) and real Safari (9 cases, WebGPU) clean; WebGL2 cinematic labels coloured. Cinematic frame ms (anchor/MR): WebGPU 4.9/3.2, WebGL2 7.6/3.9, Safari 13.7/5.9.

## Audit round 1 2026-12-18
Codex P1×2, P3 fixed; P2 cart Limited and compare metric → Discuss. Regressions: slide.mjs picker after a 503 switch (FAIL on the old code, ok now); live.mjs FRACTIONAL window (0–1.884). After fixes (dist c96ee8b56fd4): unit 4, offline 10/10/11, cinematic 10, slide 14, live 18; wrapper smoke 18/18.

## Audit round 2 2026-12-18
Codex: no new findings. Fixed queue recovery, data-range window check and the startup view-menu state. Compare rerun (explicit series, main viewport): CT OHIF 1761 / NiiVue 2826 ms warm; MR OHIF 1457 / SlicerRAD 667 / NiiVue 437; SM Slim 2198 / NiiVue 880. After fixes: unit 4, offline 10/10/11, cinematic 10, slide 14, live 18.

## Audit round 3 2026-12-18
Codex: viewer clean (fresh build byte-identical to 00bdddc635bd; unit, offline, harness 62/62 reproduced). Wrapper P2/P3 fixed; compare rerun in scratch v4.md "Compare, round 3". E1 stays Discuss. App code unchanged this round.

## Audit round 4 2026-12-19 (viewer controls)
Codex: 4 bugs fixed (look reset on Back, stale SEG label, preset deselect via "Custom window", stale slide sample). Internal review: slide listener guard, cmap/preset disabled during load, legacy `view=cinematic` dropped, MR colormap only built in Cinematic. Details: ~/src/mono-idc-viewer/audit_response.md "Round 4". After: offline 11, cinematic 12, slide 14 (GPU); live 18 and WebKit 11 before the review edits.

## Audit round 5 2026-12-19 (clip, default mode, brain example)
Codex round 7 had 6 items, all fixed. Label looks now mirror NiiVue's `findLabelVolume` grid rule (dimsRAS + frac2mm), checked on Codex's offset fixture. Fixed `#loc` clearing (cleared in `show()`), the slide sample on wheel, and a dragged clip plane blanking the menu. The v5 matrix cases and the CT screenshot were updated. The review agent's clip-listener fix uses the event's plane. Details: ~/src/mono-idc-viewer/audit_response.md "Round 5". Final dist 962a59df852d: offline 11, cinematic 12; slide 14, live 18 and WebKit 11 one edit earlier.

## Audit round 6 2026-12-19 (clip plane re-review)
Codex round 8: "Clip: none" kept a cut after ⌘A (the active plane moved to 1). A menu pick now resets the active plane to 0 and calls `setClipPlanes([preset])`. An independent re-review led to the menu being worked out from all planes plus depth, with `currentClipPlaneIndex` synced for "c". All sequences verified in WebGPU and WebGL2. Final dist df4bb23d5a97: offline 12, cinematic 12.

## Audit round 7 2026-12-19 (Codex rounds 9–11)
P2 stale pointer-leave cache: cleared in `showCanvas` and on SEG removal; the offline removal check now covers a click during the switch followed by leaving the slices (fails without the fix). P3: the clip listener uses |depth| > 1 for off, as NiiVue does (planes start at −2). An independent re-review found no defects. Dist 58459c18a1f2: unit 4, offline 12+12 (WebKit), GPU cinematic 12, live 18, slide 14.

## Audit round 8 2026-12-19 (final)
Codex round 12: no findings; real Safari/WebGPU/WebGL2 matrix reviewed. The showstopper scan found none; a stale readout comment was fixed. Committed for a PR to main (Pages deploys on merge).
