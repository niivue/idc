# plan-idc: NiiVue as a lean IDC viewer

Status: **paused 2026-11-17** (Chris): IDC support moves to nv-ohif (`~/src/mono/scratch/plan-idc-ohif.md`); this repo is frozen as a reference and acceptance oracle. Implementation was authorized 2026-11-16 (loop). Canonical copy: this file. Read **Status** (end) first; update it last.

## Decisions (Chris, 2026-11-16)

| ID | Decision |
|---|---|
| Q1 | Fable = Claude Code `advisor` tool (sees the full session transcript; no separate resume). Advises; implementation agent owns changes; Chris owns scope/publication. |
| Q2 | First release = CT + SEG + slides (I0–I3). I4 (portal/MCP/notebook) later. |
| Q3/Q6 | Study-only link shows CT, then auto-adds one deterministically chosen matching SEG. One study, one active SEG; selectors for alternatives. |
| Q4 | Default: shared work allowed on `idc/<topic>` branches in separate worktrees, no push without sign-off; coordinate with the OHIF track. |
| Q5 | Default: desktop Chrome/Safari first; sample CT + SEG is the benchmark; no 10 s gate. |
| dcm2niix | Develop against a local WASM tarball built from dcm2niix `development` 67379e8 (`vendor/`, hash-pinned). Chris publishes an npm rc before release; switch to it then. |
| Publish | Local commits only. Ask before any push/Pages deploy. |
| Materials | Label→material mapping lives in NiiVue, keyed by SNOMED (Chris). |
| Slides | SM via IDC's DICOMweb proxy (CORS reflects origin, incl. niivue.github.io); CT/SEG stay S3. Reason: S3 SM objects have empty BOT and no EOT, so Range indexing reads the whole file (CPTAC-LUAD level 0: 15,768 frames, 136 MB). |
| URL (agent choice, revisit if wrong) | `SeriesInstanceUIDs` (alias `seriesInstanceUID`) names what is shown: a SEG brings its referenced base; a volume shows alone (no overlay). A study-only link autoloads and is rewritten to the chosen SEG UID so a copied link is explicit. |

Carry forward the draft's architectural decisions: separate `niivue/idc` repository; static browser app with no application backend; S3 + IDC index first; dcm2niix for conversion, with no interim JavaScript SEG decoder; read-only viewing. Editing/export, RTSTRUCT, SR measurements and DICOMweb implementation remain outside this viewer's initial scope. Thumbnail generation is deferred until basic navigation works.

## Agent and Fable working contract

- Read the current plan and each affected repository's instructions. Use `/ponytail full`. Implement one testable slice at a time; maintain a short status and evidence record so another agent can resume.
- At kickoff, record the Fable invocation, access limits and how to resume its session. If Fable is unavailable, say so; do not label an internal self-review as Fable advice. Whether work may continue without it needs Q1's answer.
- Consult Fable at three checkpoints: after sample feasibility/representation analysis, after the first real CT + SEG end-to-end run, and before the agreed release gate. Consult earlier for disputed DICOM geometry, overlap preservation or a shared API change.
- Each review packet contains the exact commits/package versions, the question to decide, relevant diff, commands/results, quantitative evidence, and known failures. Record advice and its disposition in `review-log.md`. An adviser cannot silently waive a failed acceptance criterion or add a feature.
- The implementation agent performs fixes and reruns the relevant check. A blocked SEG slice does not stop resolver, CT, UI or fixture work. Record the specific missing capability and its owner; never mark a blocked requirement complete.
- Preserve other agents' work. `/Users/chris/src/mono-ohif` and `/Users/chris/src/dcm2niix-ohif` belong to the OHIF track. Use a separate branch/worktree for any approved shared contribution and coordinate its interface before editing.
- Local implementation and verification are separate from publishing. Prepare a reviewable result before asking Chris to create public links, push/publish/deploy, merge, or contact IDC. Do not send messages to the IDC lead as part of research.

## Verified inputs and references

Checked 2026-11-16 unless explicitly described as a draft observation.

- [IDC agent entry point](https://learn.canceridc.dev/ai-assistants/agents): use its hosted MCP/skill for discovery where available. The browser viewer uses HTTP, not an LLM or Python runtime.
- [REST API](https://learn.canceridc.dev/rest-api/api) and [OpenAPI](https://api.imaging.datacommons.cancer.gov/v3/openapi.json): v3 is beta. `POST /v3/sql` accepts `{sql, params, max_rows}` with positional `?` bindings and returns `{columns, rows, row_count, truncated, max_rows}`. The sample query returned CORS `*`. Never treat a truncated result as the complete study.
- [SQL guidance](https://learn.canceridc.dev/rest-api/querying-with-sql): inspect `/v3/tables/{table}` before relying on fields. `index`, `seg_index`, `volume_geometry_index`, and `sm_instance_index` schemas were checked. `segmented_SeriesInstanceUID` is a discovery hint resolved from the first referenced instance; it is not proof of complete SEG geometry or all references.
- [Retrieval/licensing/citation guidance](https://learn.canceridc.dev/rest-api/getting-data): bytes come directly from public storage. Keep the licence and source DOI for both the acquired images and derived SEG; they can differ. The manifest alone is not an attribution record. Display licence/citation information without inventing a click-through consent requirement.
- S3 object pattern: `https://<aws_bucket>.s3.us-east-1.amazonaws.com/<crdc_series_uuid>/<instance_uuid>.dcm`. ListObjectsV2 gives actual object keys; follow continuation tokens, do not construct instance names. A list and 64 KiB Range read of the sample SEG succeeded anonymously with CORS `*`; the object returned `206` and exposed Content-Range/Content-Length/Accept-Ranges. This does not establish CORS for every bucket; test the restricted-licence bucket separately.
- [SlicerRAD-IDC](https://github.com/pieper/SlicerRAD-IDC) is a useful interaction/reference viewer. The draft reports SQL + S3 retrieval and layered handling of overlapping segments; those implementation details need inspection at a pinned revision before reuse. Do not inherit an arbitrary four-layer overlap limit.
- OHIF reference plan: `/Users/chris/src/ohif-niivue/plan-niivue4ohif.md`. Its status prose can lag its sign-off queue; inspect current commits and PRs.

### Anchor study

`StudyInstanceUID = 1.2.840.113654.2.55.187766322555605983451267194286230980878`

Live SQL returned 9 series: two regular CTs (129 instances, about 68 MB each), a 2-instance localizer, two BINARY TotalSegmentator v1.5.6 SEGs (74 segments, about 89 MB each), and four SRs. Both CT/SEG pairs are CC BY 4.0. The CT source DOI is `10.7937/tcia.hmq8-j677`; the SEG source DOI is `10.5281/zenodo.8347011`.

| Pair | CT SeriesInstanceUID | SEG SeriesInstanceUID |
|---|---|---|
| LUNG | `1.2.840.113654.2.55.122344168497038128022524906545138736420` | `1.2.276.0.7230010.3.1.3.313263360.20363.1706320514.804396` |
| STANDARD | `1.2.840.113654.2.55.97114726565566537928831413367474015470` | `1.2.276.0.7230010.3.1.3.313263360.40027.1706310312.485948` |

Reference views: [OHIFv3](https://viewer.imaging.datacommons.cancer.gov/v3/viewer/?StudyInstanceUIDs=1.2.840.113654.2.55.187766322555605983451267194286230980878) and [SlicerRAD](https://pieper.github.io/SlicerRAD-IDC/?StudyInstanceUIDs=1.2.840.113654.2.55.187766322555605983451267194286230980878).

These metadata checks do not establish zero overlap, matching grids, transfer syntax of every instance, or successful conversion. Establish those in I0 before promising the sample overlay.

## Architecture and shared dependencies

Use a small TypeScript/Vite app. Bun manages dependencies; pin tested package versions exactly. Resolve current npm tags and inspect the installed package capabilities at kickoff; the draft's version numbers are historical, not installation instructions. Add dependencies only when their phase needs them. No OHIF/React shell in the standalone app.

Keep IDC-specific resolution/fetching in `src/idc.ts`; keep app state and UI wiring in the app. Use existing NiiVue/uikit controls where they fit. Do not prescribe a line count or create a new framework for this client.

| Need | Reuse and actual boundary |
|---|---|
| Part-10 series → NIfTI | `@niivue/dcm2niix`; downloaded instances must retain common series grouping (`_webkitRelativePath`, as the dcm2niix demo documents). Reuse output-selection and windowing rules from nv-ohif, not its WADO reconstruction or OHIF services. |
| Shared pure helpers | nv-ohif currently exports its OHIF entry, not a public standalone conversion utility. Inspect before importing. If a helper genuinely needs to be shared, coordinate a small public API or relocation; do not deep-import private files or bundle nv-ohif just to obtain it. |
| SEG conversion | OHIF X4: dcm2niix development `67379e8` adds BINARY SEG → 3D label NIfTI + Segments sidecar. The OHIF record reports overlap rejection and no FRACTIONAL/LABELMAP support at that revision. Verify the actual published WASM; a native commit does not prove browser availability. |
| SEG placement | [mono #819](https://github.com/niivue/mono/pull/819) is merged. `loadDrawing` supports lossless axis swaps/flips/integer shifts; it is not arbitrary resampling. Equal dimensions do not prove alignment. Verify the pinned npm release includes it. |
| OHIF SEG presentation | [mono #820](https://github.com/niivue/mono/pull/820) is open, stacked on #814/#812. It loads a SEG as a drawing with a translucent fill/opaque rim. Useful reference, not a hard dependency on all OHIF milestones or a portable viewer component. |
| Names, colours and visibility | Core atlas legends collect label volumes/mesh layers, not the drawing buffer. A drawing plus `isLegendToggleEnabled` does not automatically meet the requested segment controls. I0 must choose and demonstrate the presentation path. |
| Overlap | OHIF X4/X6 plan per-segment 4D representation/display. Preserve all memberships; loading a 4D file alone does not prove simultaneous display. Do not flatten overlap or silently drop fractional information. |
| Slides | nv-ext-tile supports local `File[]` indexing and hosted byte-range manifests, plus DICOMweb metadata/frame sources. It does not currently expose arbitrary S3 URL lists as local files. I3 needs a remote indexing/manifest strategy. |

Standalone S3 viewing does not wait for OHIF M11. Enabling nv-ohif inside IDC's OHIF fork remains a separate integration, with its own version/configuration/CORS checks; it is not automatic when this page works. Do not implement a second DICOMweb stack here.

## Implementation slices

### I0 — sample feasibility and adviser checkpoint

1. Record exact mono/dcm2niix/package revisions and inspect the sample CT/SEG metadata, references, transfer syntax, frame geometry, label count and actual overlap. Fetch only the selected pair, not the whole study. Reuse an existing local copy if present.
2. Convert the pair with the browser WASM intended for shipping. If unreleased work is needed, use recorded local packages for development; publication must use a reproducible, agreed dependency source.
3. Demonstrate segment names/colours, individual visibility, isolate/show-all, fill opacity and outline on the chosen representation. Prefer a label-volume overlay if it already supplies the read-only controls and correct alignment. Choose a drawing only if its segment controls are proven or the required shared work has an owner. Do not independently grow two implementations.
4. Compare decoded masks in patient coordinates against an independent offline decoder. Record overlap counts and label mapping. Matching voxel counts alone cannot catch shifted/flipped overlays.
5. Measure memory before choosing an overlap representation. A 74-frame uint8 array at 512 x 512 x 129 is about 2.33 GiB before conversion copies, CT and GPU storage. Use the sample's actual dimensions in evidence; do not allocate this representation on faith.

Exit: Fable reviews the evidence and representation decision. Either the sample is viable with the chosen packages, or the exact upstream blocker and owner are recorded. Build I1 while shared work proceeds; do not mark I2 complete by showing CT without its required SEG.

### I1 — resolver, volume and basic navigation

- Accept `?StudyInstanceUIDs=<uid>` with optional `SeriesInstanceUIDs` and `seriesInstanceUID` aliases. Validate at the URL boundary and bind values in SQL. Define alias precedence and multiplicity from Q6. A selected UID must resolve to the requested study; an invalid/missing requested series is reported, never silently replaced.
- A requested SEG resolves its referenced base. For a study-only link, apply Q3. Rank eligible series deterministically: prefer a supported SEG/base pair when autoloading overlays, otherwise a regular supported volume; use UID as the final tie-break. `volume_geometry_index` is useful routing evidence, not the sole proof that dcm2niix can convert a series.
- Query explicit required columns, retain image/derived provenance, and handle `truncated`. Follow every S3 list continuation token; filter actual DICOM object keys and reconcile completeness before conversion. Do not order slices by S3 listing order.
- Fetch selected-series files with bounded concurrency (start at 8), progress, abort and actionable errors. Reject incomplete series instead of quietly converting a partial download. Cancel/dispose workers and temporary resources as well as network requests; only the latest selection may install results.
- Apply established dcm2niix output selection and DICOM window rules. Show the selected output and alternatives when conversion splits a series. Start in multiplanar + 3D, with window/level and orientation controls.
- Provide a basic series selector immediately, including unsupported objects with reasons. Do not turn localizers/irregular series into a fictitious regular volume. A real stack viewer is additional work, not an automatic fallback.
- Preserve the last successful view on a failed selection, keep the URL/controls consistent with what is shown, and allow retry. Back/forward and copied links restore the selected series; SEG selection must also be encoded once I2 lands. Use query-based URLs compatible with GitHub Pages rather than assuming server route rewrites.

Exit: the sample's two CTs can be selected, loaded and revisited; cancellation cannot install an old result; a fresh copied link reopens the same selection. Record cold/warm network, conversion and first-render timings separately. Agree the reference device/cache definition before treating the draft's “under 10 seconds warm” as a release gate.

### I2 — complete read-only SEG workflow

- Load the requested/default SEG per Q3/Q6. Discover candidates via `seg_index`, then validate DICOM references and FrameOfReference/geometry against the converted base. Missing references may require resolving another series; never attach to the currently visible CT merely because dimensions match.
- Start with whole-instance GETs for the sample SEG. Introduce chunked Range retrieval only after measurement shows a worthwhile improvement. Keep the CT usable during overlay loading.
- Preserve SegmentNumber, mapped label value, names/laterality, display colour, codes and source references. Use converter sidecar RGB when supplied; do not apply CIELab conversion twice.
- Provide a legible segment list/legend, show/hide, isolate and show-all, opacity and outline controls. Inspect existing interaction conventions before promising a particular double-click gesture. Disable editing tools.
- Unsupported SEG types/geometry/overlap produce an explicit overlay failure while the base remains viewable. Such a refusal is acceptable for an out-of-scope object, not for the anchor SEG required by the release.

Exit: all 74 anchor segments retain identity and match independently decoded masks at corresponding patient-space voxels; geometry and metadata checks pass, and visibility/opacity/outline work. Validate both CT/SEG pairings so a series swap cannot leave the old overlay. Fable reviews the real end-to-end result and remaining limitations.

### I3 — slides, subject to Q2

Start with a named CC BY IDC SM series and record its UID, instances, codecs, byte sizes and licence.

The public local-file indexer needs real `File[]`; downloading a whole slide to fabricate those is not streaming. `sm_instance_index` locates instances and gives some dimensions/metadata, but not a complete frame-offset manifest. Prove one of these paths before committing to generic S3 slide support:

- Reuse an existing hosted manifest when one is available for the selected series. This proves that series only.
- Add a general remote Range-backed indexing capability in nv-ext-tile, coordinated with its owner, retaining frame offsets/fragments, pyramid levels, optical paths, focal planes and codec/ICC metadata.
- If neither is feasible within scope, ask Chris about a DICOMweb exception or defer generic SM support; do not invent an invisible backend or precompute a single fixture and claim arbitrary IDC slide support.

Exit: the selected live slide pans/zooms through Range-fetched tiles without whole-slide download; cancellation and disposal work; bytes read during indexing and interaction are recorded. Any supported link alias must work on the actual static hosting path. A generic SM claim also requires an independent slide, not just the reference manifest.

### I4 — adoption and agent entry points, subject to Q2

- Prepare a concrete working link, supported-object matrix and integration note for the IDC lead. Portal/idc-index adoption requires upstream agreement; track it separately from a release of our viewer. Do not make an external team's merge a hidden implementation gate.
- The lowest-cost agent integration is a documented URL recipe: IDC discovery returns a study/series UID, and an agent constructs this viewer's link. This does not require core to understand IDC.
- Clarify whether an MCP tool must only return/open a link or load data into an attached NiiVue session. If a dedicated tool is required, keep IDC resolution in the adapter and reuse serializable NiiVue loading/state APIs; do not add an `open_idc_study` method to core.
- A notebook uses idc-index for discovery/retrieval and ipyniivue for the same supported conversion/rendering contract. It is a separate deliverable, not automatically obtained from the browser implementation.
- Keep the existing OHIF integration track responsible for instructions and testing inside IDC's OHIF viewer. Record external requests only after Chris authorizes sending them.

Later, if requested: thumbnails generated from already loaded data, multiple simultaneous overlays/studies, SR measurements, broader modality coverage, RTSTRUCT, editing/export. Do not assume “middle slice by Range” is a generic thumbnail strategy for compressed/multiframe DICOM.

## Verification and completion

Use small synthetic/recorded fixtures and existing coverage. Before adding a test, identify the plausible regression existing tests miss. Do not test trivial SQL wrappers or duplicate the shared converter's entire test suite.

- Resolver test: a representative response with two CT/SEG pairs, explicit selection, deterministic fallback and a missing reference; verify the selected pair, not SQL string formatting.
- Retrieval test: a paginated S3 listing plus a failed/cancelled fetch; prove the full intended series is collected and stale/incomplete results never install. Keep distinct failure cases only.
- Geometry regression: small asymmetric masks with known affine/reference identity, including a placement that counts alone would not detect. Extend shared tests for shared converter/rendering bugs rather than creating app mocks of them.
- Offline browser workflow: a tiny real CT/SEG fixture opened by URL, correct named overlay, visibility/isolate/outline, series switch and stale-load rejection. Assert meaningful geometry/pixel/state outcomes; a legend row count alone does not validate rendering.
- Live smoke: the anchor pairs and one selected restricted-licence-bucket case; slides when required by Q2. Check actual browser CORS and Pages base-path/worker loading, not just successful command-line downloads. Do not use live IDC traffic in CI.
- Record peak memory and cold/warm timings on Q5's target machines. No arbitrary performance failure threshold until its conditions are agreed. Do not add streaming/preview infrastructure solely because a larger study might exist.

Done means the agreed Q2 release scope passes its acceptance checks on Q5's targets, fresh install/build and relevant tests pass, supported/unsupported cases are documented, source versions and evidence are reproducible, Fable's review is recorded and material findings are resolved. Publication and portal adoption have their own recorded status. A blocked shared dependency or unanswered release decision is not completion.

For mono changes, run its required checks and any relevant hardware benchmarks; for this plan-only edit, inspect the text and links rather than rerunning unrelated application builds. API beta changes should produce an understandable failure; do not add a Parquet/BigQuery fallback client before one is needed and approved.

## Status

Evidence and adviser dispositions: `review-log.md`.

| Slice | State |
|---|---|
| I0 | exited (checkpoint 1) |
| I1 | exited (release review): resolver, S3 fetch (8-way, abort, completeness, failed GET), MPR+3D, DICOM window, selector with reasons, URL/back/forward, stale-load guard, other buckets; timings in review-log. Limits: regular-volume gate; split series shows largest output (named). |
| I2 | exited: autoload, native legend, opacity/outline, SEG reference/FoR check, unsupported SEG → base + reason, cinematic (CT; `cr_ct_mod` tinted by labels, WebGL2 or WebGPU). Both anchor pairs verified per segment. |
| I3 | exited: three slides (JPEG, JPEG 2000, multiplexed JPEG 2000) stream via the DICOMweb proxy; optical-path picker. Limit: uncompressed SM refused. |

**Release candidate, awaiting Chris's sign-off** (not published). Audit 2026-11-17 (audit_response.md): Safari JPEG slides (nv-ext-tile transfer syntax), totalsegmentator IDs, optical-path race and five load-state bugs fixed. Queue: (1) dcm2niix `idc/seg-refs` 8315639 → push + npm rc (must contain 67379e8, 6e8c84f, 4843716, 8315639; dcm2niix audit fixed multi-series and (0008,1200) references); (2) mono `idc/seg-materials` (c9f52e55, 794113f6, de81ece0) → full mono CI, PR, niivue + nv-ext-tile releases; then switch `vendor/` to npm; (3) core WebGL2 cinematic bug (narrow repro first); (4) nv-ext-tile uncompressed SM; (5) push niivue/idc (Pages workflow included).

Checks: `bun test src`; `node e2e/offline.mjs [url]` (no network); `e2e/live.mjs`, `e2e/slide.mjs` (live IDC); `e2e/cinematic.mjs`, `e2e/timing.mjs` (GPU). `GPU=1` / `BROWSER=webkit` select the browser for offline/live/slide (e2e/lib.mjs); real Safari via safaridriver.

Representation: SEG → dcm2niix 3D uint8 label NIfTI (intent LABEL) loaded as a NiiVue overlay volume with a label colormap built from the `Segments` sidecar. Uses NiiVue's native legend (`isLegendToggleEnabled`: box click toggles, double-click solos/restores), `atlasOutline` and opacity; no app-side list. No drawing path, no 4D (anchor has 0 overlap; overlapping SEG → explicit refusal from dcm2niix).

Shared branches (local, unpushed; need Chris's sign-off + releases before publishing): dcm2niix `idc/seg-refs` 8315639 (`~/src/dcm2niix-idc`); mono `idc/seg-materials` off origin/main 68c0dda1 (`~/src/mono-idc`): c9f52e55 bundled `totalsegmentator` LUT with `codes` + cinematic keys, 794113f6 TotalSegmentator v2 IDs, de81ece0 nv-ext-tile stored JPEG syntax; package tests, lint, typecheck pass (not mono's full CI). App vendors `vendor/{niivue,nv-ext-tile}-de81ece0.tgz`.

Core bug for NiiVue (fixed by rc.303, 2026-12-18): WebGL2 cinematic draws labels black when the base volume was loaded before `volumeRenderMode = CINEMATIC` (state identical, no GL errors; reloading volumes doesn't help). WebGPU is fine, so the app requests WebGPU when an adapter exists. Repro: load CT + label volume in COMPOSITE, switch to CINEMATIC with `labelMode: 'only'`.

Versions (until 2026-12-18): dcm2niix 8315639; niivue/nv-ext-tile de81ece0, package versions 1.0.0-rc.215 / rc.124; now see README Dependencies. dcm2niix WASM builds with pixi emscripten 3.1.58 (Homebrew 7.0 fails to link CharLS).

**2026-12-18 npm switch** (branch `npm-rc303`, local): `vendor/` removed; niivue 1.0.0-rc.303, nv-ext-tile 1.0.0-rc.216 (`next`), dcm2niix 1.4.20261122-rc.1 (`rc`). The mono `idc/seg-materials` table (c9f52e55, 794113f6) never reached main, so per-segment SNOMED materials are gone (reverses the Materials decision; Chris to confirm); cinematic uses core's `volumeCinematic.colormap = cr_ct_mod` tinted by labels (as nv-ohif) with `isDeferredLighting`: ~6.6x faster frames. The WebGL2 black-labels bug no longer reproduces on rc.303; cinematic gate was CT-only (now CT and MR, below). Queue items (1)–(3) above are resolved by the releases. Evidence: review-log 2026-12-18.

**2026-12-18 portal track** (uncommitted on `npm-rc303`; plan `~/src/mono/scratch/plan-idc-viewer.md`, evidence `~/src/mono/scratch/idc-viewer/v0–v5.md`): `#view` selector (Axial, Sagittal, Coronal, A+C+S+R, Render, Cinematic) linkable as `&view=`; cinematic for CT (`cr_ct_mod`) and MR (fitted preset), disabled otherwise; uncompressed SM now streams (nv-ext-tile rc.216), so the I3 limit is lifted. Pages workflow runs the offline e2e on the built dist before upload. Materials choice (V1): keep `cr_ct_mod` + flat SEG colours; under `cr_ct_mod` only per-label alpha from the mono table acts.

**2026-12-18 audit round 1** (Codex + agents; `~/src/mono-idc-viewer/audit_response.md`): fixed the optical-path picker after a failed switch (own controller, aborted by `show()`), the black FRACTIONAL-example MR (window outside the converted range → robust range), `view=` whitelisting of inherited names (`Object.hasOwn`), view/picker changes mid-load (disabled until `syncUi`), and the Pages split into build and deploy jobs. Open for Chris: cart Limited access (no `access` field, same as OHIF/SlicerRAD; ask IDC), E9 metric (CT first image slower than SlicerRAD's partial stream; v4 timings withdrawn pending a main-viewport metric), whether to split the portal PR (SlicerRAD shape, then SM menu), parking the unused mono table, and a new home for the dcm2niix SEG checks removed from CLAUDE.md (their worktree is gone).

**2026-12-18 audit round 2**: Codex verified the round-1 fixes; no new findings. Fixed the queue never recovering after a throw, the window check now using the data range (keeps narrow high CT windows), and the view menu disabled until the first load. E1: every live collection is Public today, so cart Limited stays with IDC. E9 rerun on the main viewport with explicit series (scratch v4.md): NiiVue fastest for MR and SM, slower than OHIF for CT (2.8 s vs 1.8 s warm; whole-volume conversion); SlicerRAD CT timing is its placeholder. Metric and E9 gate: Chris.

**2026-12-18 audit round 3**: Codex: no viewer defects. Fixed the scratch wrapper only (`--compare` uses the portal's OHIF series href, per-sample identity, crops reviewed; args checked before Vite; owned Vite killed on exit). Rerun: CT OHIF 2242 / NiiVue 2713 ms warm (E9 fails, 1.21×); MR OHIF 2161 / NiiVue 437; SM Slim 2156 / NiiVue 855; SlicerRAD invalid on CT (placeholder) and MR (partial stream). E1 cart Limited: Explore's Public-only list proves nothing about the cart query; still needs IDC (cart rows carry no `access`).

**2026-12-19 viewer controls** (Chris): SM minimap (uikit `attachSlideMinimap`, top right), left-drag menu (pan / contrast box / zoom box), right drag zoom box; OHIF-style readouts (W/C lower left; crosshair mm + value + SEG label, or slide pixel sample, lower right); Cinematic faster (deferred) / better (`view=cinematic-better`); cinematic looks (CT: labels only/+unlabeled, soft tissue, skin + bone, bone, angio from examples/cinematic; MR: labels, greyscale); colormap menu and OHIF CT window presets. CT slower than OHIF accepted (whole scene). Comparison vs examples/cinematic (`~/src/mono/scratch/idc-viewer/controls-2026-12-19/compare.png`, same AO as the example: 0.6/12 mm plain, 0.9/20 mm labelled): angio/bone looks read worse on the NLST CT, probably because the data differ (low-dose noise crossing the HU ramps, truncated FOV leaving cut faces, no contrast agent for angio; untested hypothesis); the TotalSegmentator scene's anatomical material table (ts_wholebody) beats the SEG's recommended colours, which is the case for the parked mono `idc/viewer` table.
**2026-12-19 view split** (Chris): View menu = layout (Axial, Coronal, Sagittal, A+C+S+R, Render); Mode menu = Classic / Cinematic (faster) / Cinematic (better), enabled for A+C+S+R and Render. URL `view=` + `mode=` (no legacy `view=cinematic`: HEAD never wrote `view=`).
**2026-12-19 audit round 4**: controls audited (Codex + review agent); all bugs fixed, see review-log. Rerun before sign-off: real Safari and the WebGL2/WebGPU matrix (both predate the controls).
**2026-12-19 clip, default mode, brain example** (Chris): Clip menu (none/left/right/anterior/posterior/inferior/superior, nv-ohif presets; follows the `c` key) for A+C+S+R and Render. Cinematic (faster) is the default mode (`mode=` only written when not); CT/MR only, other modalities draw Classic and keep the choice. No FreeSurfer or other whole-brain parcellation SEG exists in IDC (2026-12-19 query: max 6 segments on any MR SEG; brain SEGs are BAMF-Brain-MR tumour sub-regions on UPENN-GBM and REMIND manual masks), so the brain example is UPENN-GBM T1 post + BAMF SEG (CC BY 4.0). Its SEG converts to its 61 labelled slices of 208: 2D overlay fine, but cinematic label looks need the image grid, so label looks are offered only when the SEG dims match (upgrade: pad the SEG onto the image grid). NLST cinematic translucency vs examples/cinematic: same TF, label mode and lighting; the example's per-label materials (lungs alpha 25) clear the lungs once clipped, `volumeOpacityCorrection` 0.3–0.7 barely helps, and the anterior skin stays opaque with an intact FOV. Cause not yet isolated (candidates: low-dose noise, 2.5 mm slices, label-modulation over the example's 113 vs 74 classes).
**2026-12-19 audit round 5**: all fixed (see review-log). Open for Chris: pad sparse SEGs onto the image grid (UPENN-GBM) and give TotalSegmentator labels per-structure materials (NLST translucency); real Safari and the v5 matrix still to be rerun before sign-off.
**2026-12-19 CT window** (Chris): every CT opens in Soft tissue (W 400 C 40); "DICOM window" in the menu restores the scanner's.
**2026-12-19 audit round 6**: clip menu = exactly one plane (setClipPlanes); its value is worked out from all planes plus depth. Pending before deploy: real Safari and the v5 matrix (Codex round 8 ran 9 Safari cases on the previous build, clean).
**2026-12-19 status bar** (Chris): provenance moved from the toolbar to a one-line bottom bar (right). Its left side holds the pointer readout (hover via `slicePointerMove` + `getVoxelValue`; SEG label when on the image grid; the crosshair's on leave; slide pixel sample), which replaced the lower-right overlay that covered the legend. Provenance stays visible because CC BY requires attribution.
**2026-12-19 audit round 7**: stale status-bar cache and the blank clip menu on first 'c' fixed (Codex 9–11). Still pending before deploy: real Safari, the v5 matrix, removing the obsolete app-pack worktree, and Chris's sign-off.
**2026-12-19 final audit (round 8)**: clean. npm-rc303 has been committed and a PR opened to main; merging it deploys Pages. The mono `idc/viewer` PR (bundled totalsegmentator LUT) is not needed by this app. Still open: the IDC-WebApp portal PR (IDC contact, needs Chris), hosted Pages check after merge, Limited cart access, and removing the obsolete `~/src/mono/scratch/idc-viewer/app-pack` worktree.
**2026-12-19 5B (NLST translucency)**: the cause is the base transfer function under the labels. cr_ct_mod clears fat; NLST (29% fat-range voxels vs 41% in the example's CT_WholeBody) stays opaque. Ruled out: labels, smoothing, voxel size, settings. Fix: a 'Labels + skin/bone' look (cr_skin_bone); defaults unchanged.
**2026-12-20 rc.308** (mono #1012 + #1013 merged and released): niivue 1.0.0-rc.308, nv-ext-tile 1.0.0-rc.221; the parked `materials-pack` code folded in (SNOMED materials on CT in the Render view; label looks for off-grid SEGs such as UPENN-GBM). `materials-pack` and its `vendor/` pack are obsolete.
**2026-12-20 audit round 15**: narrow-screen layout fixed (header `min-width: 0`; footer keeps readout and CC BY links whole and scrolls). Offline 14 checks. Next: Chris signs off the push of rc.308 + this fix to PR #1; after merge, hosted Pages check, then the IDC-WebApp portal PR (needs Chris).
**2026-12-20 window menu** (Chris): MR's DICOM window kept the air noise grey; non-CT now opens in NiiVue's robust range (`robustMin..robustMax`; zeros leave the rank count but stay in the histogram, Codex round 16) with 'DICOM window' one item away (disabled when it does not fit the data, e.g. Philips-scaled MR). The menu shows for every volume; OHIF presets stay CT-only. The classic render of the ACRIN breast MR still shows faint air fog (robustMin 1.3 sits inside the Rician noise): a render-only background threshold (e.g. Otsu) would clear it; not done.
