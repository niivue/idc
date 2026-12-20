# Audit response (2026-11-17)

External review (pasted by Chris; no audit_temp.md in this repo) plus internal agents: security/bugs, refactor, docs.

## External findings

| # | Finding | Decision | Result |
|---|---|---|---|
| P1 | Stale optical-path load can show the previous slide under a newly selected series | Fix | Confirmed in code: the picker's `open()` had its own AbortController. Each path open now aborts with `AbortSignal.any([seriesLoadSignal, pathController])`; the abort is rechecked after the first `createSlideView`. |
| P1 | Real Safari renders the JPEG slide solid cyan | Fix (upstream) | Reproduced in Safari 27.2 via safaridriver. Root cause in nv-ext-tile: JPEG tiles were requested as `type="image/jpeg"` without a transfer syntax, so IDC's proxy transcoded them to **lossless JPEG** (SOF3; 25 KB vs 4.3 KB stored), which Safari cannot decode. mono de81ece0 requests the level's stored syntax. Safari now renders CPTAC (JPEG) and CATCH (JPEG 2000); tile bytes drop ~6×. Chrome and Playwright WebKit had masked it. |
| P2 | Bundled `totalsegmentator` colormap names wrong for standard voxel IDs | Fix (upstream) | Confirmed: all 117 standard TotalSegmentator v2 `total` IDs were mislabelled (table was alphabetical, copied from the cinematic example's relabelled file). mono 794113f6 re-indexes to the official `class_map["total"]` (+4 classes the example lacked: prostate, kidney cysts, S1); test pins IDs 1 = spleen, 5 = liver. The app matched by SNOMED code, so its overlays were unaffected. |

## Internal findings fixed

- Cinematic state not reset when an image installed but its SEG failed; error said "Showing the previous selection" while a new image was shown → gate/cinematic/URL now sync after any outcome; message distinguishes "image without its segmentation". Offline e2e regression (SEG GET 503).
- Slide → failing volume blanked UI/URL and revealed an old volume → `showCanvas(false)` only once the new image is ready; `shown` stays the slide on failure.
- SEG on a slide was selectable then silently dropped → refused with "slide segmentation not supported" (unit test); slide path now shows `refused`.
- `createSlideView` may replace the canvas → adopt `slideView.canvas`. Tile source disposed if view creation throws.
- Timing `rendered()` awaited rAF (stalls the queue in background tabs) → not awaited; timing returned from `toNifti` (no module state).
- No Pages pipeline → `.github/workflows/pages.yml` (build + deploy on push to main; not pushed).
- Stray 1.7 MB pack tarball committed in mono → amended out.
- Docs: stale versions/hashes/branch heads, e2e default URL (now :5173), browser modes, rebuild recipe, python deps; CLAUDE.md added.

## Refactor taken / declined

Taken: shared e2e harness `e2e/lib.mjs` (check/errors/labelsAt/launch), weak "superseded load" e2e check removed (the held-`addVolume` race covers it), derived SEG colormap names, single `segSummary`, redundant abort checks reduced to one before the final status, `baseOf()`, unused `Series.segments` and `studySeries` signal removed, seg.ts JSDoc placement.
Declined: dropping the post-install abort check entirely (needed: no await follows the last install); trimming the outline/opacity smoke (cheap); `dicomWindow` unit test (fixture covers WindowCenter; add if the scanner changes).

## Open (uncertain, not fixed)

- dcm2niix `ReferencedSeriesInstanceUID` takes the first nested series UID: a SEG referencing several series with the image not first would be refused. No such SEG seen; revisit in dcm2niix before release.

## Verification

`bun test src` (4 tests, 11 expects); mono niivue cmap tests 181 pass, nv-ext-tile 463 pass. Built app under `/idc/`: offline/live/slide headless + WebGPU and cinematic: 73 checks pass; WebKit 31 pass. Real Safari: both slides and anchor CT+SEG (WebGPU) render.

# Response: audit_temp.md (7322952, 2026-11-17)

- **No findings in the reviewed commit: agreed** (documentation only; the WebKit total of 5 + 15 + 11 = 31 checks matches the harness).
- **Linked dcm2niix findings (multiple SEG references; implicit-VR cross-study references): fixed** on dcm2niix `idc/seg-refs` 8315639 (see `../dcm2niix/audit_response.md`). `ReferencedSeriesInstanceUID` is now an array, and `src/main.ts` requires that the shown image's series be a member and that the FrameOfReferenceUID match. Vendored `vendor/dcm2niix-8315639.tgz`. Offline (5) and live (16) suites pass, as do `bun test src` and the build.

# Response: audit_temp.md (67a70d5, 2026-11-17, final round)

- **No findings: agreed.** The auditor's extra fixture (an implicit-VR cross-study SEG with an unrelated UID first, the CT second and a duplicate) passing through the shipped WASM confirms the array-membership consumer end to end.
- **Reference-list capacity (256 bytes, at least three 64-char UIDs; extras warn and are omitted): accepted, documented.** Raising it enlarges every `TDICOMdata` (dcm2niix keeps one per input file), and no IDC SEG with more than one source series is known. Revisit if one appears.
- **Development of this app is paused** in favour of IDC support in nv-ohif (see PLAN.md Status and `~/src/mono/scratch/plan-idc-ohif.md`).

# Audit response — 0f81ec1 (2026-11-20)

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P2 failed study lookup leaves the Series menu empty | **Fixed** | `src/main.ts` installs the placeholder, examples and Custom UID before URL validation and lookup; success replaces them with This study + examples. `e2e/offline.mjs` adds a missing-study check (fails without the fix: 0 options; passes with it: 10). Build, 4 unit tests, 6/6 offline checks pass. |

Re-audit 2026-11-20: no actionable findings (menu recovery confirmed, including a second Custom UID after a failed lookup).

## Round 15 (2026-12-20, Codex on 3a48f2d..01dd96d)

- **P2 Fix**: at 390 px the footer cut the readout ("40 Liver") and the SEG DOI link: CC BY attribution must stay readable. `#loc` and `#credit` no longer shrink; only `#status` truncates (with its tooltip); the bar scrolls horizontally on narrow screens (scrollbar hidden to keep one line).
- **P3 Fix**: the header's series picker set its minimum width (396 px at a 390 px viewport); `header { min-width: 0 }`, as the footer in round 14.
- One offline check at 390 px (canvas fits, readout and credit whole): fails before (`false,true,true`), passes after, in Chromium and WebKit. It extends the round-14 width check rather than adding a scenario.
- Not fixed (pre-existing, on main too): HTAN path switch under forced HTTP 503 shows a blank canvas until retries succeed; recovers on its own.
- Codex limits stand: hosted Pages and Limited cart access unverified (after idc #1 merges / ask IDC). Real Safari was run locally on rc.308 (9/9 cases).

## Round 16 (2026-12-20, Codex on 1945462..083f2c0)

- **P2 Fix**: CT presets were only `hidden` on MR/PET; typing `L` on the focused menu picked Lung (−1350..150 on a 0–3 Philips MR, contrast gone). Options are now `disabled` too. Live Philips check extended with the keypress: `Lung,-1350` before, `robust,0` after.
- **P3 Fix**: docs claimed a zero-excluded 2–98th percentile; NiiVue drops zeros from the rank count but keeps them in the histogram (Philips MR: nonzero p2/p98 0.544/1.885, viewer 0/1.884). Now "NiiVue robust range" (`robustMin..robustMax`); calculation unchanged.
- Housekeeping: 083f2c0 had committed Codex's `audit_temp.md`; removed and excluded locally (squash merge keeps it off main).
