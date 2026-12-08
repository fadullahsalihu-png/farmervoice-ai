# FarmerVoice AI

FarmerVoice AI is an offline-first tomato-leaf guidance prototype. It runs its TensorFlow.js model in the browser on the device, shows reviewed English advice, and can queue optional community reports for later sync. It is not a substitute for an agriculture expert.

## Run locally

1. Install Node.js/npm and Python 3.
2. From the repository root run `npm run serve`.
3. Open `http://localhost:8080` in a current Chrome browser. The browser console and app status banner show model and storage errors.

The project is static. No build step or runtime CDN is used. Node dependencies are only needed for checks and regenerating the icons; the browser loads vendored files from `vendor/`.

## Add the model and advice mappings

Copy the TensorFlow.js Teachable Machine export into `model/`:

- `model/model.json`
- `model/metadata.json`
- `model/weights.bin` (or update the weight manifest references in `model/model.json` to the actual local weight filename)

Set `config.json` `labelMap` keys to the exact class labels in `metadata.json`, with each value pointing to an existing advice id in `advice.json` (for example `"Healthy": "healthy"`). Do not infer labels or claim accuracy. Run `npm run check` after adding the files.

The app currently resizes to 224 × 224 RGB and scales each channel as `pixel / 127 - 1`. Its diagnosis timer measures prediction and tensor result retrieval, excluding image decode/resize. Calibration and evaluation require the actual model and held-out examples; neither is included in this repository yet.

## Add reviewed audio

Place the corresponding recordings under `audio/ha/` and `audio/en/`:

`ha-c01.mp3` / `en-c01.mp3` (welcome), `c02` (photo tips), `c03` (not sure), `c04` (not a leaf), `c05` (healthy), `c06` (early blight), `c07` (late blight), `c08` (Septoria), `c09` (leaf miner), `c10` (yellow curl), `c11` (report sent), and `c12` (safety).

Missing clips are handled without interrupting the advice flow. Text is still shown and the user is told when audio is unavailable. Hausa fields in `advice.json` and `i18n.json` are placeholders and must be replaced with human-written, reviewed Hausa before presenting them as translations.

If model or audio files are added after a device has installed the service worker, increment `CACHE_VERSION` in `sw.js`, redeploy, and reopen the app online so the new optional files are cached for airplane mode.

## Checks and tests

- `npm run check` validates the repository, JSON, translations, known model mappings, service-worker precache files, authored-source restrictions, and focused helper assertions.
- Open `tests.html` from the local server for the browser unit tests.
- Open `evaluate.html` from the local server for held-out model evaluation. Add `test-manifest.json` (`[{ "file": "photo.jpg", "label": "exact model label" }]`) and the referenced files under `test-images/`. The page computes accuracy and per-class confusion using this test set; do not treat it as a substitute for independent validation.
- `npm run serve` must be running to test modules, IndexedDB, service workers, and PWA install behavior; opening the HTML directly as a file will not work correctly.

## Supabase setup (optional)

1. Create a Supabase project and run `supabase/schema.sql` in its SQL editor.
2. The schema deliberately grants the anonymous role read access to recent reports only; anonymous inserts are disabled. The app queues reports locally and clearly reports that cloud sync is unavailable.
3. Before enabling report submission, implement and deploy a protected server-side endpoint (such as an authenticated Supabase Edge Function) that validates every field and enforces server-side abuse controls. Do not restore direct anonymous table inserts or put a service-role key in this static client. The current app does not call such an endpoint.
4. The app allows HTTPS requests only to `*.supabase.co` under its Content Security Policy. The optional explainer URL must be an HTTPS endpoint on the same origin as the configured Supabase project.
5. Reports include only a whitelisted condition, confidence, optional location rounded to two decimals, creation time, and the demo flag. No image, name, or phone number is uploaded. A report without location is allowed.

The schema constrains conditions, confidence, and coordinates, and RLS limits anonymous reads to reports from the last 14 days. The database revokes anonymous INSERT, UPDATE, and DELETE privileges. Client-side throttling and the honeypot are only supplemental checks; server-side validation and rate limiting remain prerequisites before queued reports can sync.

## GitHub Pages deployment

1. Commit the static files and publish branch `main`, folder `/` in the repository's Pages settings.
2. Keep `.nojekyll` at the repository root. The app, manifest, and service worker use relative paths and are scoped under the repository subpath.
3. Visit the published HTTPS Pages URL once while online to install the service worker and cache the app shell.
4. On the Samsung Galaxy Tab A, open the Pages URL in Chrome, add/install FarmerVoice AI, and allow camera/location only when choosing those actions.

## Airplane-mode test

After visiting the app online and confirming model/audio files are cached, turn on airplane mode. Reopen the installed app, load a photo from the device, confirm diagnosis/advice/audio work, browse saved history, and queue a report without location. Confirm the map shows its offline message and cached reports, then reconnect and confirm the queued report syncs only if Supabase is configured.

## Pre-demo checklist

- [ ] Confirm the model files load on the Tab A and map every exact model label in `config.json`.
- [ ] Compare at least one test photo with Teachable Machine's preview and record whether class and confidence agree; no calibration was possible before model/test data were supplied.
- [ ] Add human-reviewed Hausa text and record the reviewer.
- [ ] Test missing audio, low confidence, non-leaf, camera denial, offline mode, new-farmer reset, and report consent.
- [ ] Verify the model/audio have been cached before airplane mode and verify geolocation is optional.
- [ ] Show the safety line and explain that the model can be wrong.

## Rollback plan

If a deployed update fails, restore the previous working `main` revision through GitHub (or redeploy the last known-good commit). Versioned service-worker caches are removed on activation; have the demo device reload the prior deployment online, then verify the app before going offline again.