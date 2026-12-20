# IDC viewer re-audit

No new actionable findings. Both narrow-screen findings at `01dd96d` are resolved in `1945462`.

## Scope

Reviewed `01dd96d..1945462` after the prior audit of `3a48f2d..01dd96d`. The local preview serves `1945462`. PR #1 still points to `d46a598`, two commits behind the preview.

## Checks

- Reproduced both prior findings with the original HTML and unchanged app bundle. At 390 px, the old canvas measured 396 px in Chromium and 398 px in WebKit. Both clipped the readout and attribution.
- With the fix, page and canvas widths matched 320, 360, 390, 768 and 1200 px in both browsers. At 390 px horizontal wheel input exposed both DOI links without moving the page. Scrolling back showed the full “40 Liver” readout. Focusing the second DOI alone can leave part of its text offscreen.
- Fresh TypeScript/Vite build matched local dist. Served HTML and JavaScript matched the build. Unit 5/5, offline Chromium 14/14 and WebKit 14/14 passed.
- Portal patch applied cleanly to a temporary copy of IDC-WebApp `42286873`. All 62 harness checks passed. The portal checkout remains unpatched.

## Limits

No new live IDC, GPU or native Safari runs for this layout-only fix. Hosted Pages, live Django integration and Limited cart access remain unverified.
