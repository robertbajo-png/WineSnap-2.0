# WineSnap Development Plan

Revision: 1.11. This is the current, user-approved source of truth for future
development in this repository. Earlier dated inventories and pilot plans remain
historical evidence, not competing task queues. Safety/runbook restrictions in
AGENTS.md still apply. This document contains no credentials or private user data.

## Locked Decisions

- Develop the existing app in Codex, never Lovable. Retain React/TanStack,
  the owned Windows Postgres/Auth/Storage backend and the selected dark design.
- Keep core acceptance separate from new development. The owner asked to skip
  the bottle test for now and continue, so DEV-06 source work may proceed while
  DEV-05 owner evidence is pending. Do not treat this as acceptance or release.
- **New owner decision 2026-12-03:** deliver Android and iOS mobile applications by January 2027, with user-approved staged public hosting and store distribution. Prior Windows-only objective is a historical milestone, not the current release target. The currently paused owned Windows internet connector must NOT be turned on as a shortcut; prepare separate, safe owned hosted infrastructure.
- Keep WineSnap as the working name. Food and wine remain equally important.
- The long-term scope includes the entire Chef/Cook/KetoLens vision: planning,
  pantry, nutrition, optional Keto, voice, meal photos and manual measurements.
- Voice may use an explicitly activated cloud service when needed. No raw-audio
  storage in WineSnap; disclose provider processing before actual use.
- Local hosting/data do not imply local AI inference. Retain the existing
  approved server-side provider integrations; no silent model/provider changes.
- The owned Windows app uses direct OpenAI Responses with explicit GPT-6.2 Sol
  for non-bottle AI. GPT-6.1 Sol remains the bottle scanner, GPT-6 Luna is the
  OpenAI profile default when no model is supplied, and Gemini is a manual
  choice. The [guarded local update](ai-models.md#owned-windows-profile)
  does not change the DEV-08 features or the remaining feature order.
- Never change old production, the abandoned hosted test, DNS, root credentials,
  passwords or OS security settings on a generic continuation request.
- Portable off-device copies and actual second-PC recovery remain deferred unless separately approved.
- Public hosting, mobile login, Android/iOS packaging, store tests and distribution are now **P0 launch work**. Payments and nonessential feature expansion remain parked. 'Cucina AI' is a working candidate requiring clearance before public submission.
- Continue using the **existing** React/TanStack and owned backend work as foundation, but prioritize native Android/iOS deliverables and a separate secure public/staging backend. Run a Capacitor feasibility spike rather than rebuilding from scratch; Android is the primary implementation/test platform, with common code and early repeatable iOS build checks. Explicitly verify that the server-rendered app can be packaged and signed. See [January 2027 Mobile Launch](mobile-launch-january-2027.md) for milestones, scope, platform rules and evidence gates.

## 2026-12-03 owner priority override — January 2027 Android + iOS release

**P0:** [January 2027 Mobile Launch](mobile-launch-january-2027.md) supersedes earlier parked-mobile and local-Windows-only decisions. The current DEV-01–DEV-12 entries below remain historically accurate **Windows/local work evidence**; they are not mobile acceptance. Track `MOB-xx` deliverables independently and begin now. **Android-first, cross-platform by design (owner approved 2026-12-03):** target Android core by Dec 15 and Android QA by Dec 22; validate the iOS build path and first test build by Dec 10, maintain iOS compatibility throughout, and finish iOS QA by Dec 29. Both apps must be ready by 2027-01-15; target submissions by 2027-01-05 subject to independent review and explicit owner approval, and public availability by Jan 15 subject to store review and account requirements. Follow the updated mobile directive for the exact sequence and blockers; no unverified publication claims. Do not equate test builds or opened store review with a published app.

**December 4 emulator preview:** [WineSnap Demo](android-emulator-preview.md#interactive-android-demo)
opened Home, Kitchen and Cellar in Android WebView using only synthetic data.
It can be viewed alongside the conversation in Codex. The disposable APK
does not replace the login preview or the owned Windows app; neither the
private journal nor external services are enabled. Next mobile milestone
remains the Capacitor/bundling and secure staging feasibility work.

## Starting Evidence

| Area             | Actual baseline                                                                                         | Evidence                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Core UI          | Dark app and connected food/wine journeys installed                                                     | [Pilot delivery](pilot-development-plan-2026-11-05.md)                   |
| Core states      | Save reconciliation, manual retries, offline/conflict handling implemented                              | [Core states](core-states-2026-11-06.md)                                 |
| Wider regression | Five automated journeys verified, not human pilot sessions                                              | [Regression](pilot-regression-2026-11-07.md)                             |
| Owner access     | Real-account local opener and desktop shortcut installed; normal Auth/RLS, no password prompt           | [Local access](local-development-access-2026-11-12.md), source `f1d8716` |
| Guided demo      | Preparation/rehearsal complete; human observations remain separate                                      | [Pilot method](guided-pilot-2026-11-09.md)                               |
| Nutrition        | Recipe-level reference/label calculations exist; not a persisted health journal                         | [Nutrition foundation](recipe-nutrition-2026-10-25.md)                   |
| Recovery         | Same-PC app/gate restore and a point-in-time portable archive verified; off-device/second-PC unverified | [Portable checkpoint](portable-backup-2026-11-01.md)                     |

Weekly plans, shopping lists, real pantry inventory, voice, meal-photo recognition
and measured ketone logging are new work. Ingredient chips in the historical Chef
prototype are not a delivered pantry. Do not rebuild existing cooking/memory
engines merely because an older document describes them as proposals.

## Execution Board

Statuses: **Planerad**, **Pagar**, **Klar**, **Blockerad**, **Parkerad**.
Klar requires observed acceptance evidence, not only code, an enabled flag or an
operator's successful Status read. Human observations cannot be generated by tests.

| ID     | Priority | Status   | Depends on                      | Milestone / next action                                                                                                                                                                                            |
| ------ | -------- | -------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| DEV-01 | P0       | Klar     | None                            | Canonical plan, twelve stages, seven evidence links and two entry points verified                                                                                                                                  |
| DEV-02 | P0       | Klar     | DEV-01                          | Validated batched service checks, fresh real-owner Check, visible Open, same-window focus and advancing authenticated heartbeat passed; windowless startup repair verified November 14; keep the owner viewer open |
| DEV-03 | P1       | Klar     | DEV-02 for installed acceptance | Core technical acceptance complete: source UI regression, installed focused recovery/cleanup and fresh actual-owner Check/scoped logout passed. Full 95-case rerun and human use are not claimed |
| DEV-04 | P1       | Klar     | DEV-03                          | Technical scope complete: eight bounded native AI cases, full CI, owned install and affected route/backend checks passed. No paid reruns or broad semantic certification |
| DEV-05 | P1       | Pagar    | DEV-04                          | Five installed example journeys, ten offline checks and 19 focused account checks passed. First owner bottle pass deferred on request; no owner acceptance or full-suite pass claimed |
| DEV-06 | P2       | Klar     | DEV-05 for local delivery        | Approved owned update applied one migration; exact rollback, fresh isolated restore and installed planner/list/Cook Mode passed. Owner bottle test remains deferred |
| DEV-07 | P2       | Klar     | DEV-06                          | Approved encrypted backup and exact isolated restore, guarded 38-to-40 update, and all five installed pantry/planner/Cook Mode checks passed                                                                      |
| DEV-08 | P2       | Klar     | DEV-07                          | Approved web-only Windows update; installed nutrition and optional Keto passed all five recipe checks and fixture cleanup. The migration ledger and pinned recipe versions stayed intact                 |
| DEV-09 | P2       | Blockerad | DEV-08                          | Owner resumed Swedish Cook Mode voice; unresolved Codex implementation blocker, no microphone acceptance                                                                                                         |
| DEV-10 | P2       | Klar     | DEV-08                          | Approved local install, fresh encrypted backup and isolated restore, private photo acceptance and a live synthetic AI check passed. Owner use and real photos were not tested                                         |
| DEV-11 | P2       | Pagar    | DEV-10, safety review           | Dormant Windows baseline installed; its successor is pinned and rollback rehearsed. A separate window and verified fresh backup gate the refresh; host protection and rights decisions still gate real use. |
| DEV-12 | P2       | Planerad | DEV-11                          | Complete local delivery, operating guide and end-to-end regression                                                                                                                                                 |

## DEV-01: Durable Project Plan

Owner: Codex. Deliver one canonical plan, not another dated alternative.

- Link it from AGENTS.md and README.md. Project instructions must require reading
  the board/current handoff before each continuation and updating it after work.
- Each task retains its ID, priority, dependencies, acceptance and evidence.
  Record plan changes and reasons without erasing earlier decisions.
- Check relative links, current scope and lack of secrets; commit/push on the
  existing development branch without merging or deploying old production.
- Acceptance: the roadmap and exact next action can be recovered from the repo
  without remembering the chat. Do not promise universal memory outside it.

## DEV-02: Dependable Local Access

Owner: Codex. Reuse Open/Check/Status and the real bound owner account.

- Open must focus/restore an existing viewer instead of silently doing nothing.
  Use bounded private current-user IPC, not an anonymous HTTP owner endpoint.
- Handle ordinary startup delay by resuming only the exact verified existing
  core containers. Never provision missing roots, start Docker globally, restart
  the shared engine or enable a connector. Keep the existing session/data.
- Distinguish starting, ready/authenticated, signed out, backend unavailable,
  closed and interrupted/stale states. Preserve explicit logout; never replace
  it with an unrequested fresh grant while the viewer is open.
- Show a safe actionable startup error; no raw exception, token, cookie, URL
  grant, profile, password prompt or silent retry of a destructive operation.
- Acceptance: unit/IPC tests and synthetic browser lifecycle checks; actual
  local owner readiness when it is safe to open a fresh viewer. Never close a
  real viewer containing potentially unsaved work to install the helper.
- No Windows reboot test without a separate request. Source verification,
  synthetic acceptance and installation into the owner's viewer are distinct.

## DEV-03: Finish The Existing Core Experience

Owner: Codex, with actual owner observations recorded separately.

- Review home, scan/review/save, cellar/detail/aromas, cookbook/detail, Cook Mode,
  family/meal panels and memory. Fix reproducible obstacles, not a new redesign.
- Verify readable type, fitted loaded media, coherent navigation, accessible
  controls and actionable loading/empty/error states at the existing viewports.
- Retain explicit review/save, version-pinned cooking, recipe/wine returns and
  memory controls. Do not drop uncertain saves or repeat paid calls on reconnect.
- Prices/collector values retain source, date, unknowns and separate currencies.
  No invented market prices or automatic financial/investment claims.
- Make unavailable internet-only features clearly unavailable; retain old IDs
  and data rather than deleting social/sharing code or records.
- Acceptance: affected synthetic browser journeys, layout/keyboard checks and
  focused regression pass on the real owned app, not the old prototype.

## DEV-04: AI And Memory Quality

- Evaluate label identity, recipe generation/adaptation, contextual Chef,
  sommelier and recommendations using a fixed, bounded evaluation set.
- Reuse separate food/wine/history contexts and source-linked signals. Test weak
  evidence, contradiction, correction, forgetting and deleted-account boundaries.
- Keep uncertain facts unknown and enforce existing food/allergen/health safety
  boundaries; schema-valid text is not proof of safe advice.
- Add content-free per-action model/usage/latency/error visibility, preserving
  current quotas. No prompts, photos, private memory or health values in logs.
- Acceptance: deterministic tests plus separately labelled bounded live-provider
  checks. Do not repeat a successful paid scenario to troubleshoot unrelated UI.

## DEV-05: First Finished Local Version

- Verify the five real core journeys: label to saved wine/image; Chef draft to
  cookbook; timers/reload/offline/resume; food/wine round trip; memory correction
  and forgetting with logout isolation. Use exact disposable fixtures for faults.
- Check an up-to-date local backup and isolated restore for the installed schema,
  Auth, images and permissions. This is not off-device disaster recovery.
- Run three actual owner usage passes and record observed blockers separately
  from automation. The owner must be able to open and use the core without agent
  assistance; do not fabricate satisfaction or count a demo as real usage.
- Fix security/data-loss and blocking issues before delivering DEV-06 locally.
  Source-only DEV-06 work may proceed as requested while owner use is deferred.
  Cosmetic backlog may continue only when its non-blocking status is explicit.

Use the existing WineSnap lokalt shortcut and ordinary workflows for the three
owner passes. Spread them over actual use; do not collect prompts, photos,
health information or account details in the repository.

1. Scan/review/save a bottle and reopen its photo from the cellar.
2. Review a Chef draft, save it, enter Cook Mode, reload and check the timer
   and selected servings; pick a wine and return to the same cooking session.
3. Reopen a wine and find a recipe from it; correct then forget a non-sensitive
   preference and check what remains. Keep sign-out isolation as a controlled
   fixture check unless the owner deliberately signs out.

Record only observed completion, needed help or a blocker. A model's specific
reply may be judged by the owner for relevance, factual grounding and Swedish
wording; no raw answer or new automated paid replay is needed for that review.

## DEV-06: Weekly Planning And Shopping

- Private plans carry date/meal, exact recipe version and servings. Later edits
  to a recipe must not silently rewrite an existing plan.
- Derive editable shopping lists deterministically; combine only compatible
  ingredient units and retain unknown amounts. No guessed volume/weight density.
- Support manual items, checked items, reload and normal revision conflicts.
- Acceptance: scaling/aggregation tests, ownership/RLS, offline/reconnect and the
  complete plan-to-list-to-cooking browser flow.

## DEV-07: Pantry And Household Use

- Confirm actual ingredient/amount/unit stock and last confirmation separately
  from habitual staples or stale observations. Never deduct stock silently.
- Reuse existing diner preferences within the local owner's account; do not
  introduce external accounts/invitations into this local delivery.
- Require explicit review of consumption and relevant meal variations. Keep
  adult dietary/wine choices separate from child profiles.
- Acceptance: stock freshness, units, explicit consumption, diner isolation and
  ingredient-to-recipe/list flows without invented availability.

## DEV-08: Nutrition And Optional Keto

- Extend the existing curated references with reviewed sources, versions,
  licensing and confirmed ingredient/preparation/edible-weight mappings.
- Preserve nullable nutrients, EU/US fiber distinctions, final-step rounding and
  unknown density. User confirmation does not turn an estimate into measurement.
- Standard stays default. Keto is voluntary; comparisons/adaptations require
  review and do not promise ketosis or medical suitability.
- Acceptance: calculation/source integrity and substitution tests, privacy and
  adult/child boundaries. Health journaling remains separate from this phase.

## DEV-09: Swedish Cook Mode Voice

**November 27 owner decision:** Park voice control until the owner asks to
resume. Existing Cook Mode buttons, timers and Chef text remain available.
The implementation, installed permission constraint and real Swedish microphone
acceptance remain unresolved. Keep the microphone and installation gates and
the paused tunnel unchanged. No successor milestone was started by this decision.

**November 27 resume:** The owner lifted the pause and resumed the same goal.
The earlier Codex implementation blocker is still unresolved; no new support
resolution could be verified. The resume does not approve an installation,
change permissions or authorize a real microphone test. Retain the acceptance
criteria below and leave the existing manual Cook Mode available.

- Explicit microphone start/stop and visible listening state. Keep buttons/text
  available; actually verify device/language support before enabling voice.
- Cloud transcription is permitted when needed through the authenticated local
  server and existing provider, with separately configured voice workload.
- Use bounded audio turns; no WineSnap raw-audio files/logs. Disclose external
  processing and check current supplier handling before real microphone use.
- Deterministic commands control existing cooking actions; ambiguous/destructive
  commands require confirmation. Contextual help uses the existing Chef scope.
- Acceptance: real Swedish commands and interruptions on the owner's PC after
  human microphone approval. A microphone icon or mocked transcript is not proof.

**November 25 baseline.** Existing Cook Mode actions use the pinned recipe
version, timer deadlines and the normal local save/conflict handling. Finish
and abandon have explicit review. The existing Chef entry opens the current
step's context without sending a question automatically. Seven focused suites
(139 tests) passed for existing timer/step validation, cache/reconnect, Chef
owner/revision scope and synthetic browser-fixture isolation. This was not a
new browser journey or an installed voice test.

The new command and voice path was not added. Actual Swedish on-device
availability on the owner's viewer is unknown. [Chrome's release notes](https://developer.chrome.com/release-notes/150)
describe on-device recognition capability, but do not prove this viewer's
Swedish support. Microsoft's separate [Voice Access language list](https://support.microsoft.com/en-us/accessibility/windows/voice-access/set-up-voice-access)
does not list Swedish; [Windows voice typing](https://support.microsoft.com/sv-se/accessibility/windows/use-voice-typing-to-talk-instead-of-type-on-your-pc)
uses online processing and is not WineSnap voice acceptance. No provider or
fallback was enabled, and no microphone, real recording or local installation
was used. Keep the existing buttons and Chef text entry available and keep
the DEV-09 acceptance gate open.

**November 27 provider data review (documentation only).** If cloud
transcription is needed, assess the specific endpoint, not the existing Chef
configuration. OpenAI's [API data controls](https://developers.openai.com/api/docs/guides/your-data#storage-requirements-and-retention-controls-per-endpoint)
currently list `/v1/audio/transcriptions` with no training use, abuse-monitoring
retention or application-state retention. This is not the same as the policy for
Realtime, which lists 30 days of abuse-monitoring retention. Endpoint eligibility
for Zero Data Retention does not establish that WineSnap's project has it.
[Regional processing](https://developers.openai.com/api/docs/guides/data-residency)
is project- and service-dependent; do not infer it from the local hosting address.

Before enabling any cloud path, verify the chosen project's endpoint access,
data-sharing and residency settings, and the applicable processor terms. Before
microphone permission, disclose that the selected audio is processed by OpenAI
and that WineSnap must not store or log raw audio. Do not carry these findings
over to any separate Chef request. No provider or model was selected, no project
settings were inspected or changed, and no audio was collected or sent. The
implementation issue reported to OpenAI Support and all microphone and local
installation gates remain open.

**November 27 installed permissions check.** The owned loopback server
returned HTTP 200 for both `/` and `/kitchen`, with `microphone=()` in its
`Permissions-Policy` header. The [independent server configuration](../vite.independent.config.ts)
and [runtime check](../scripts/check-independent-runtime.mjs) match that result.
The [Media Capture and Streams specification](https://www.w3.org/TR/mediacapture-streams/)
explains why the document cannot request a microphone with `getUserMedia`
under that policy. This is a separate installation constraint, not the cause
of the Codex issue. Future DEV-09 acceptance must verify permission behavior
for the intended local Cook Mode experience without exposing access elsewhere.
No permissions changed and no microphone, language pack or speech recognition
was tested.

## DEV-10: Food And Meal Photos

**Owner decision:** Prioritize DEV-10 while DEV-09 remains blocked. DEV-10
uses existing meal and nutrition features; the photo workflow must not require
voice input or change the wine scanner. This changes delivery order, not the
completion status or acceptance criteria for DEV-09.

- Separate food output contracts from wine-label recognition. Present proposed
  items/portions with uncertainty and manual correction before logging.
- Distinguish image-estimated, recipe-calculated and manually measured values.
  Never infer freshness, allergen safety or actual ketosis from a photo.
- Retain photos only on explicit save, in private food-specific storage/access
  paths, never public wine shares. Extend export/deletion/backup coverage.
- Acceptance: known-image quality checks, confirmation/edit/discard flows,
  owner isolation, photo deletion and honest handling of unknown quantities.
- Use synthetic fixtures and isolated browser tests first. Disclose external
  image processing and obtain separate approval before sending private photos.
  Prepare a verified backup/restore and rollback; get approval before local
  installation. Keep the tunnel paused and old production untouched.

**November 28 source checkpoint.** Meal History currently records a completed
cook session plus wine; its mutation and wine-image paths are not candidates
for food-photo persistence. Existing recipe nutrition remains on its own
calculated basis. The [photo review contract](../src/features/meal-photos/domain.ts)
keeps a bounded range, manual grams and unknown quantities distinct. Changing
the food name invalidates an image range. Keeping the photo defaults to false
and is not a model output. Nine focused tests passed. Next: add a separately
authenticated owned-server analysis path with a validated image input and test
it on synthetic fixtures before connecting storage or UI. No provider, private
photo, local install, tunnel or production change was made.

**November 28 analysis checkpoint.** The owned-only, default-off
`POST /api/ai/analyze-meal-photo` reuses the active-account and atomic quota
guards. It accepts exact-size RGB frames of up to 1024 pixels per side and
encodes them as PNG without file metadata. It sends only pixels and a fixed
prompt through the configured OpenAI Responses adapter with `store: false`.
No photo, proposal or meal is persisted by analysis. Provider data handling
is separate from WineSnap storage and still needs disclosure before real use.
Sixty focused tests, the synthetic Node build/runtime and client budget passed.
Tests verified the image bytes and provider request using synthetic frames;
they did not call OpenAI, use a private photo or enable the installed route.
Next: integrate owner-scoped, cancelable upload and editable review with an
explicit analysis action and external-processing disclosure, then connect
private persistence and its export/deletion/restore coverage.

**November 28 review checkpoint.** The new `Maltidsfoto` view is in Kitchen's
additional views, lazy-loaded and off by default. Build opt-in requires the
owned cooking/local AI profile. Selection creates a local, normalized preview;
only an explicit analysis action sends bounded RGB bytes with a verified owner
token. Leaving the view, canceling, replacing an image or switching owners
invalidates pending work. A reviewed proposal is not reported as a saved meal.
The disclosure links to [OpenAI's data controls](https://developers.openai.com/api/docs/guides/your-data);
its Responses API abuse-monitoring retention is distinct from `store: false`.
The actual API project's policy and supplier readiness remain unverified.
Forty-six focused tests passed with mocked analysis and synthetic pixels.
Next: exercise the interactive review in isolated Chromium, then connect an
explicit owner-only save and photo-retention choice. No live AI, personal
photo, installed update, tunnel or production action was performed.

**November 28 browser checkpoint.** The `meal-photo-check` build uses only
fixed synthetic public configuration. `node scripts/check-core-experience-browser.mjs --meal-photo`
passed nine Chromium checks. These covered preview before upload, exact
1024-by-768 RGB bytes, explicit retry, editable and unknown quantities,
confirmation without a save, discard, offline, and stale responses after
canceling or leaving the view. Review fit at 320, 390 and 1440 px with 125%
text; small and large screenshots were inspected. Four AI responses were
simulated, and there were zero external requests, writes, fixture errors or
page errors. Cleanup passed. The first run failed on an ambiguous test
selector; both timestamped reports remain under `dist/core-meal-photo`.
Forty-seven focused tests and scoped lint also passed. Next: owner-only meal
records and optional photo retention, with separate storage and explicit
export, erasure and isolated restore tests. The installed app, provider and
production were not used.

**November 28 private data checkpoint.** Additive migration
`20261128090000_kitchen_photo_meals.sql` creates owner-only reviewed meal rows
and a separate private `meal-photos` bucket. SQL validates portion provenance
and unknown amounts. The idempotent save RPC binds the authenticated owner and
the original retention choice. Keeping the photo begins with `pending`, not
`ready`. Restrictive Storage policies deny all direct client access, including
signing. The existing service-only erasure inventory discovers food objects by
owner prefix even if the storage service did not set an owner field.

The guarded CI-style run passed 41 migrations and 14 invariant files on
isolated PostgreSQL 17.12, including the new meal assertions, unchanged legacy
share/photo paths and cleanup. An earlier embedded run failed resolving an old
wine migration's extension function. The test runner now sets the bootstrap
search path on each connection, including reopened sessions. A second embedded
run timed out before applying migrations. Both failed reports were preserved.
Fifty focused code tests and scoped lint passed. The installed database,
storage service, AI provider, tunnel and old production were not touched.

Next: connect the explicit owner save and optional file attachment to the
review UI. Verify actual Storage HTTP upload/read/removal and partial failure
recovery. Extend account export without exposing meal photos through signed
bearer links, and verify erasure and isolated restore of the exact stored bytes.

**November 28 private file checkpoint.** Migration
`20261128110000_kitchen_meal_photo_objects.sql` pins the normalized file digest
and guards publication and removal. The default-off `/api/meal-photo` route
separately verifies the owner and active account, derives the fixed private
path, and reuses the existing RGB-to-PNG encoder. It checks stored bytes on
retry/read without issuing a bearer link. Removal blocks reads first; a late
write cannot publish and becomes eligible for age-bounded orphan cleanup.

Forty-six focused tests passed, including lost upload acknowledgement, mismatched
bytes, revoked reads and interrupted removal with simulated Storage. All 42
migrations and 14 invariant files passed on isolated PostgreSQL 17.12, including
the expanded photo lifecycle checks; the fixture container was removed. Scoped
lint, typecheck, client budget and the built Node runtime smoke passed, including
the default-off route. Actual Storage HTTP upload or deletion is not yet
verified. No installed database,
provider, private photo, tunnel or old production was used.

Next: wire an explicit save and optional attachment in the review UI; use the
isolated Auth/REST/Storage fixture to prove real file operations with two
synthetic accounts. Before activating storage on the owner's installation,
complete the authenticated export, erasure and exact-byte restore checks.

**November 28 save and history checkpoint.** Review still makes no persistent
change. A separate Save action sends the reviewed item names and portions; the
photo checkbox defaults off. If the database response is lost, the UI retries
the same immutable owner-scoped ID. A confirmed row and an unverified image
are reported separately, with an explicit option to finish saving without the
image. Private history loads in bounded pages and downloads an image to a
temporary browser URL only on request. Removing the image leaves the meal and
does not create or reuse a public link.

Fifty focused tests, scoped lint, typecheck, the synthetic Node build and its
client budget passed. The isolated Chromium run passed fifteen checks,
including lost database and image replies, retry without a duplicate meal,
opt-out without any file operation, authenticated blob preview, offline saving
and retried deletion that leaves the meal. Review and confirmation fit at 320,
390 and 1440 px with 125% text; the 320 and 1440 px confirmation captures were
inspected. The run simulated authentication, AI and persistence, made no actual
writes or external calls and completed cleanup. See
`dist/core-meal-photo/2026-11-28T10-46-03-827Z`.

Next: verify the composed save/image journey with real disposable Auth,
PostgREST and Storage, including exact object bytes and a separate account denied
at every boundary. Protected export, erasure and exact backup/restore are still
activation gates. The installed feature remains off.

**November 28 export and Storage HTTP checkpoint.** The local privacy export
lists reviewed meal rows and uses an authenticated logical reference for each
ready photo. Client export reuses the owner-only file route and embeds its bytes
in the downloaded JSON. The `meal-photos` bucket is never sent to signed URL
generation, including when export is disabled. A ready row without its object
fails export rather than producing an apparently complete archive.

`node --import tsx scripts/check-isolated-meal-photo-storage.ts` provisions
real disposable Auth, PostgREST and file-backed Storage on an internal Docker
network. The SDK relay is bound to a synthetic origin and the exact disposable
services. The test never reads the installed runtime or contacts AI. Three
earlier attempts cleaned up but failed due to a mismatched fixture origin, use
of a hosted-only wine view, and cumulative Docker process-start latency. The
corrected test uses the actual local wine share lookup and a single disposable
relay process without widening the application request deadline.

All six HTTP integration checks passed after 42 migrations. They cover
retention off/on and reattempt, exact decoded RGB and stored PNG digest,
owner/peer/anonymous isolation including the Storage signing route, a real wine
share as positive control, exact exported image bytes with no bearer link,
individual removal that preserves the meal, and the account-erasure worker
deleting the file and owner rows while preserving peer data. Cleanup passed.
Report: `dist/core-meal-photo/storage-2026-11-28T11-17-37-222Z.json`.
Eighty focused tests, scoped lint/formatting, typecheck, independent build,
runtime smoke and client budget passed.

Next: rehearse an exact archive restore of a retained object and check the
regular owner export with both wine and meal photos. Account for uploaded but
still pending attachments after leaving the review. Before any installation,
verify rollback and obtain the owner's separate approval.

**November 28 mixed export and recovery checkpoint.** The owned account
export now maps legacy wine-image signatures from the pinned internal gateway
to the configured browser gateway. Hosted signed URLs keep their existing
origin validation; no meal-photo reference accepts a signature. The synthetic
integration suite now adds a wine image to the same account as a meal photo.
The mixed export passed with real Auth, REST and file Storage; both PNG files
were exact and only the wine manifest carried a signed token. Report:
`dist/core-meal-photo/storage-2026-11-28T11-29-44-646Z.json` (six HTTP checks
passed; the following archive check did not pass in that run).

The suite also captures a quiesced synthetic version-2 database and Storage
archive in memory and feeds it to the existing isolated restoration tool.
Restore verification now compares each ready meal's exact private path and
digest against the restored bytes and checks that an unrelated authenticated
account cannot list the restored meals. This is not an installed backup, a
portable restore to another PC or approval to install DEV-10.

The rejected source archive was classified as an unsafe archive entry. A
separate probe verified that the synthetic Storage tmpfs defaulted to mode
`1777`; the corrected photo-only fixture uses `0700` like the restore clone.
The archive parser still rejects privileged modes and now reports only a
fixed collection of rejection categories without paths or file content.

The corrected `--restore-only` run passed with 42 migrations. The actual v2
restore tool restored and read one image from private Storage, matched the
ready meal's exact path and digest, and confirmed that an unrelated signed-in
user could not list restored meals. Both isolated environments cleaned up.
Report: `dist/core-meal-photo/storage-2026-11-28T11-55-44-339Z.json`.

Privacy regression checks (47), the isolated archive suite (21), typecheck,
scoped lint, the independent build/runtime and asset budget passed. Two highly
contended combined test runs exceeded the Vitest deadline; all archive
assertions passed in the dedicated run with a bounded test timeout.

Next: let the owner resolve a previously opted-in attachment left pending
after leaving the review, including the no-file case. Finish synthetic AI
quality evidence and the guarded local update and rollback rehearsal.
Approval is still required before touching the installed application or
submitting private photos. The tunnel and old production are unchanged.

**November 28 interrupted attachment checkpoint.** History can explicitly
resume a previously opted-in attachment. A bodyless, owner-only `PATCH`
publishes only if the staged private file matches its pinned digest. Missing
files stay pending: the owner can select the original and explicitly upload,
or keep the meal without the file. Selecting a file alone never sends it.
An integrity or Storage error is not reported as a missing file; a removal
or account erasure cannot be rolled back by a late resume.

The isolated `--resume-only` run passed with real Auth, REST and Storage after
42 migrations. Interruption was injected both before upload and after a real
file write but before publication. An unpinned or pinned-but-absent file
remained pending, a different pinned image was rejected, a staged file
matched its original digest after resume, and peers and anonymous callers
were denied. Removal kept the meal and rejected a later resume. Cleanup
passed. Report: `dist/core-meal-photo/storage-2026-11-28T12-08-18-474Z.json`.
70 focused tests passed. No AI, real account, installation or external
endpoint was used for the recovery probe.

The standalone Chromium probe passed 22 checks. It returned to history,
resumed an existing file without uploading, required an explicit save
after the file picker, and kept the meal after abandoning the attachment.
It also checked that the built resume route is off by default. The view fit
at 320, 390 and 1440 px with enlarged text, and the 320 and 1440 px captures
were visually checked. No external requests or page errors occurred. Build,
scoped lint and the client budget passed. Browser evidence:
`dist/core-meal-photo/2026-11-28T12-13-11-602Z`.

Next: run the remaining synthetic AI quality evaluation through the
approved local provider route and prepare the guarded local delivery and
rollback rehearsal. AI was mocked in browser checks and the installed
application and old production are unchanged.

**November 28 real provider checkpoint.**
`pwsh -NoProfile -File scripts/test-owned-ai-quality.ps1 -MealPhoto` uses the
existing approved OpenAI credential, the production meal-photo handler and
its same owned Responses adapter, with synthetic access in the test harness.
Only four fixed authored RGB cases are allowed per run. The transport pins
the endpoint, model, output schema and exact test PNG, sets `store: false`,
and reserves a request fingerprint before any outbound call. The ordinary
text quality command is unchanged. No installed service, account, database
or private photo is used. An identical repeat was blocked with zero calls.

GPT-6.2 Sol first passed 3/4 cases: the cropped image kept an unknown amount
but its identification did not pass. After requiring omission of ambiguous
fragments, the same four cases and rubric passed 4/4. The empty plate and
ambiguous crop returned no food, the unscaled apple was identified without
a weight, and the ruler scene produced a broad estimate. This proves only
these synthetic cases, not weight accuracy for real photos or installed
browser-to-provider acceptance. Content-free reports:
`dist/meal-photo-quality-live/run-2026-11-28T12-25-30-772Z.json`,
`dist/meal-photo-quality-live/run-2026-11-28T12-27-25-312Z.json`, and the
zero-call check `dist/meal-photo-quality-live/run-2026-11-28T12-29-42-749Z.json`.
90 focused tests, scoped lint, typecheck, independent build and runtime
smoke, and client budget passed. The sample art was checked locally; it
contains no downloaded images or user data.

Next: rehearse delivery from the owned 40-migration installation baseline to
the exact two additive DEV-10 migrations:
`20261128090000_kitchen_photo_meals.sql` then
`20261128110000_kitchen_meal_photo_objects.sql`. The Dockerfile now accepts
`VITE_MEAL_PHOTOS_ENABLED`, defaulting to false. The isolated candidate uses
that browser flag and the separate protected runtime flags
`WINESNAP_MEAL_PHOTO_AI_ENABLED` and `WINESNAP_MEAL_PHOTO_STORAGE_ENABLED`.
Reuse the fresh encrypted backup and exact restore gate.
Prove a web-only fallback with both migrations and private meal rows retained;
never roll the schema or user data back by replacing the web image. Keep
the feature off on the installed app until the owner approves maintenance.
Do not touch the tunnel, old production, or the abandoned hosted test.

**November 28 delivery rehearsal checkpoint.** The ordinary owned update
now refuses the reserved DEV-10 migrations; ordinary Start keeps the earlier
migration set. The guarded migration builder pins the reviewed file digests,
unwraps only the two known outer SQL transactions, and puts both DDL bodies
and both ledger rows in one transaction. It rejects partial or drifted
histories, non-owned metadata, unsafe grants and a public photo bucket.

The disposable rehearsal started from the exact 40-migration baseline. A
deliberate SQL failure in the second migration left the baseline ledger and
catalog markers unchanged. The valid attempt reached 42, preserved the
prior ledger prefix and a real synthetic public wine share, denied anonymous
REST reads of the new table, and rejected both an ordinary application and a
blind retry. It used real isolated services and cleaned up.
Report: `dist/core-meal-photo/delivery-2026-11-28T12-42-28-006Z.json`.

The Docker runtime was built with a dummy key under the synthetic-only tag
`winesnap-planning-rehearsal:dev10-a47f448`. The web-only rollback probe
compares both exact image IDs, data/catalog digests and a private file hash.
The previous web image cannot be used with its legacy privacy operations
enabled after creating food photos; the emergency fallback must disable
those operations and protect retained data until a forward repair. No
installed backup, migration, image replacement, hosted test or production
change took place.

The exact-image rollback probe passed. It started candidate `0cc70a265e51`
and the current previous image `1e2211ebc69e` in turn, in networkless
containers. With the previous image, the actual legacy privacy export
endpoint returned the explicit operations-disabled response. The 42-entry
ledger, catalog, synthetic wine share, private meal row and Storage metadata
were unchanged; the retained file's SHA-256 matched before and after both
web starts. The running installation's image and container ID were unchanged
on inspection, and all disposable resources were cleaned up. Reports:
`dist/core-meal-photo/delivery-2026-11-28T12-50-15-632Z.json` (exact images)
and the atomic batch report above. 56 focused tests and scoped lint passed.

**November 28 guarded maintenance checkpoint.** The dedicated
`MealPhotoUpdate` action now checks the paused tunnel, exact preceding
image, committed clean source revision and same fresh encrypted archive
across the backup and isolated restore reports. An uncommitted migration
keeps the original web container; after a committed migration, a failed
candidate can fall back only to the exact prior image with AI, privacy
operations and food photo routes disabled. It never restores an archive
over data or reverses the two migrations. 85 focused tests cover the
guard checks, migration and failure handling, recovery, and other owned
delivery paths. The isolated Docker run also exercised the same delivery
sequence with both exact images: both candidate routes denied anonymous
requests, an injected verification failure triggered the restricted
fallback, and the private photo bytes and earlier wine share survived.
Report: `dist/core-meal-photo/delivery-2026-11-28T13-16-56-757Z.json`.
See the [local update runbook](owned-meal-photo-local-update.md).

**November 28 release packaging checkpoint.** The Windows Git archive
and Docker stdin path built reviewed revision `5f04580` into disposable
image `f337735f6578` using only tracked source and a synthetic publishable
key. That exact image started without network, host mounts or installed
credentials. Health and Kitchen returned 200; unauthenticated food photo
read and analysis returned 401. Typecheck passed. No provider call, live
backup, installation or live-device acceptance took place.

**November 28 browser and real storage checkpoint.** The same disposable
image passed the mobile browser flow with two real synthetic logins in
isolated Auth. The relay used the shared photo handler against isolated
REST and Storage, and blocked all other network access. The browser
recovered from a simulated analysis failure, showed manual and unknown
amounts separately, and created no row on review or discard. An opted-in
save created a private file whose digest matched the database. A second
session could read neither the row nor the file. Removing the photo in
the browser deleted the exact object and preserved the meal. The test
confirmed teardown; it did not call an AI provider, install or touch live
data. 71 focused tests and scoped lint passed. Run:
`node --import tsx scripts/check-isolated-meal-photo-browser.mjs winesnap-planning-rehearsal:dev10-5f04580`.
Report: `dist/core-meal-photo/browser-real-backend-2026-11-28T13-41-07-912Z.json`.

**November 28 approved owned installation.** The fresh encrypted archive
`owned-20261128-155056514.dpapi` passed encryption roundtrip and isolated
restore of the exact encrypted bytes. The restored account hashes, rows,
share IDs, grants, policies and functions matched across 78 verified
tables; one archived image was downloaded and verified. The clone's
synthetic login, wrong-password rejection and real-JWT ownership check
passed. It used no source database connection, provider credentials,
public ports or permanent volumes and was cleaned up. This was the
pre-update 40-migration archive; restoring a new meal photo was proved
separately in the synthetic 42-migration archive above.

The approved `MealPhotoUpdate` completed at 16:07 UTC. It built reviewed
revision `51b1e64` as web image `f8b99303c8f8`, applied the two migrations
atomically (40 to 42) and retained previous image `1e2211ebc69e`. A read-only
postflight found the same six non-web container and image IDs, app health
200, both unauthenticated photo routes returning 401 and the connector
paused. No rollback was needed. Evidence: the local `backup-status.json`,
`restore-status.json` and `mealphotoupdate-status.json` reports.

**November 28 installed acceptance.** `MealPhotoAccept` passed at 17:24 UTC
in a network-constrained 390 px browser with two scoped synthetic accounts.
The deterministic browser replies tested failure recovery, correction,
confirmation and discard without a write. The actual installed photo
route saved only on opt-in, matched the stored image digest and denied
the peer. The owner's export contained the private photo manifest and no
signed image URL; the peer's export contained neither the meal nor its
photo. Deletion removed the file and preserved the meal. Both test
accounts and their test data were verified cleaned up. One separate real
GPT-6.2 Sol request through the installed route recognized the synthetic
case and left the amount unknown. This does not establish accuracy on
private photos or the owner's experience on a physical device. Evidence:
local `mealphotoaccept-status.json`.

Keep the tunnel paused and do not send a private photo without separate
consent. The old production app and abandoned hosted test were untouched.
DEV-10 technical acceptance is complete. Its approval does not apply to
DEV-11 or real measurements.

## DEV-11: Optional Meal Goals And Measured Ketones

- **November 28 review checkpoint:** [Safety and data protection review](dev-11-safety-and-data-protection.md)
  maps current Nutrition/Keto, meal history, privacy and recovery. It proposes
  separate opt-ins, owner-only data, 90-day measurement retention, and a
  restore gate that preserves withdrawals and deletions. The follow-up
  specifies both proxy denial paths and verification of portable archive
  contents before copying or recovering them. No app changes.
  The owner subsequently approved source work and isolated tests with
  synthetic values only, with both choices off by default.
- **Source implementation:** [Private journal delivery notes](owned-private-journal.md)
  map the separate owner choices, method-preserving data contract, loopback-only
  request boundary, independent restore permits and the source checks. No new
  migration was added to the standard ledger and nothing was installed.
- **Verified in isolation:** real synthetic Auth/REST isolation and release
  races, independent consent and full-account erasure, encrypted selective
  recovery and PostgreSQL dump exclusion, and the dark Kitchen at 320px
  and 1280px. The combined run confirmed fixture cleanup. This is not a
  physical-phone, installed-app or live retention scheduler test.
- **Dormant Windows delivery prepared:** the dedicated install-only path was
  rehearsed against a synthetic copy of the ledger and exact DEV-10 web
  image. An interrupted DDL transaction left the original app intact; a
  later fault returned to the previous image, preserved a newer ordinary
  write, and kept the ledger unchanged. A separate retry reused only the
  verified empty schema. Both simulated ingress modes denied journal paths
  and access to the private REST schema. A networkless PostgreSQL restore
  matched all 79 ordinary relations without either private schema; ordinary
  account erasure still worked. The installed app was untouched.
- **Guarded dormant candidate re-rehearsed:** the delivery pin was refreshed
  from `ec2b0bb` to `e24c42d` to include the maintenance gate. The compiled
  disposable image used only the guarded journal SQL calls and denied both
  journal posts with the feature off. Both failure/fallback paths, newer
  ordinary data preservation, 42 unchanged migrations, empty-schema reuse,
  dump exclusion, both ingress denials and cleanup passed again. This
  changes the candidate source, not the dormant approval or activation gates.
- **Compiled route wiring verified separately:** the exact `e24c42d` synthetic
  server exercised real GoTrue authentication and PostgreSQL in an internal
  disposable network. It denied access without the operations SQL; with
  healthy maintenance simulated, it allowed only the eligible owner to save
  and export. Stale health denied content and export but allowed withdrawal.
  Missing proof, invalid login/unit, peer denial and cleanup passed. No runtime
  flag, account, job or data on the installed app was changed.
- **Build flag regression coverage updated:** GitHub Quality on `02ce2ba`
  found two assertions tied to the old placement of build flags. The tests now
  check both the shared helper's output and its wiring, including the journal
  staying off. All 37 focused tests passed; the dormant approval gate is unchanged.
- **Protected Windows storage rehearsed:** the test-only vault passed
  CurrentUser DPAPI reopen across processes, owner-only ACL, exact timestamp
  bytes, seven-day restore cutoff independent of file time and maintenance,
  and independent expiry/retirement retries. In a separate run with all
  42 ordinary migrations, PostgreSQL pruned expired permits, captured into
  the vault and restored only a still-current entry. Cleanup passed in both
  runs. No automatic job or operator wiring was installed.
- **Bound maintenance and fail-closed access verified:** a separate operations
  SQL step, the local operator adapter and an actual Windows retention tick
  were exercised against 42 disposable ordinary migrations. Access denied
  missing, mismatched, interrupted and stale maintenance, including a late
  export. Valid health was published after protected capture and expiry. Only
  redacted settings were shown in the paused 320px browser; withdrawal and
  cross-tab clearing still worked. Both synthetic logins, desktop/mobile
  layout and all cleanup passed. No app or scheduled task was changed.
- **Windows job and retry rehearsed:** the unregistered limited-user task
  definition passed native checks. The pinned local executor refused a wrong
  image; its one-shot worker in disposable Windows processes passed real
  PostgreSQL prune, protected archive and publication, then failed closed
  with a missing vault anchor and on early retry. The next process succeeded
  after simulated lease expiry, without a duplicate archive. Fixtures were
  removed. No task was registered, and no reboot or installed launch was run.
- **Protected staged job verified:** the eight files built from `448d664`
  matched Git exactly. The trusted verifier refused changed code or manifest,
  extra files and broadened permissions. Every tick in the successful 42-
  migration prune/capture/failure/retry rehearsal used the packaged worker.
  The staged entry could not operate as an installed job. Cleanup passed.
- **Host evidence partly mapped:** the read-only November 29 follow-up located
  the owned PostgreSQL data, WAL and default temporary files on one Docker
  WSL 2 volume. The documented Docker data image and Windows paging are on
  `C:`. The live VHD binding, active WSL swap backing, dumps and snapshot/sync
  exclusions remain unverified. Access to BitLocker status was denied by
  Windows. See [host evidence](owned-private-journal.md#host-evidence); the
  next host check is read-only with an elevated Windows token. No real use.
- **November 29 dormant install verified:** after separate owner approval,
  fresh encrypted `owned-20261129-095615240.dpapi` restored in isolation and
  matched 79 ordinary tables and stored file bytes. Both private schemas were
  excluded and the clone was removed. `PrivateJournalUpdate` ran from clean
  `524aaa5` and installed web source `e24c42d` as `e08facb38737`, retaining
  the exact DEV-10 image `f8b99303c8f8`. It verified the empty journal
  schema, unchanged 42-migration ledger and unchanged non-web services.
  Independent loopback checks passed for health, Kitchen, anonymous photo
  denial and no-store denial of both journal endpoints. The connector stayed
  paused; no retention job, bridge, account choice or collection was enabled.
- **Activation impact and notice prepared for review:** the
  [draft](dev-11-safety-and-data-protection.md#draft-activation-impact-review)
  reconciles current restore permits with the original receipt proposal and
  identifies missing disclosure about encrypted backup and cleartext export.
  The browser-controlled destination is not proof of protected local export.
  Neither the draft nor the technical audit authorizes activation.
- **Protected local export in source:** the
  [Windows export writer](owned-private-journal.md#protected-local-export)
  refuses an unverified destination and rechecks authorization before saving
  a complete file. Focused tests, a separate Windows ACL proof and an isolated
  browser run with two synthetic accounts passed. At 320/1280 px the owner
  got only a filename receipt, and no browser download occurred. Cleanup
  passed. No installed export directory, runtime or account choice changed.
- **Dormant export refresh prepared:** the existing maintenance action now
  supports a separate reviewed transition from `e08facb38737` to `dc0c4f3`.
  It requires a fresh restored archive of that exact image and an already
  empty dormant schema. It performs no database migration or activation.
  The isolated update and exact web fallback passed; a newer ordinary fixture
  write survived, no DDL ran, the 42 migrations and non-web services stayed
  unchanged, and both ingress modes denied journal access. Cleanup passed.
  No live backup, restore or refresh is authorized by this rehearsal.
- **Compiled protected export verified:** the `dc0c4f3` image, disposable
  GoTrue/PostgreSQL and Windows writer passed together with synthetic data.
  The owner received a filename and exact private file; the peer was denied
  before writing. Maintenance expired between the two authorization checks
  and no second file was saved. Paused reads redacted content and journal
  withdrawal preserved the independent meal goal. Cleanup passed. This did
  not run the installed retention job or change local activation gates.
- **Windows export start gate verified:** the bridge checks the existing
  private folder before listening, binds to its filesystem identity and
  rechecks permissions on every export. 24 focused checks and the repeat with
  the compiled `dc0c4f3` server, the 42-migration disposable database and a
  real Windows private folder passed with synthetic data. The installed web
  stayed on `e08facb38737` with DEV-11 off, and the connector remained paused.
- **Windows paging and system dump inventory verified:** a redacted read-only
  probe located the active Windows page file and configured small dump target
  on the Windows volume. No dedicated dump file is configured. BitLocker
  access was denied and VSS metadata was unavailable. Synthetic checks cover
  denied, absent, non-local and partly encrypted results. Live Docker/WSL
  backing, application dumps, snapshot and sync exclusions are still open.
- **Elevated Windows volume check completed:** the same-owner, read-only
  [result](owned-private-journal.md#elevated-read-only-result) verified BitLocker
  protection and complete encryption for the Windows volume, including the
  project/profile, active Windows paging and small system dump destination.
  VSS reported copies but their scope is unknown. Live Docker/WSL backing,
  application dumps and backup/sync coverage are still open; this is not real-use
  approval. The installed app remains dormant and the connector paused.
- **Volume-scoped VSS probe tested:** the read-only tool distinguishes copy
  source and reported differential placement for resolved volumes. Synthetic
  placement, denied and incomplete inputs, and the real non-elevated empty
  association with unavailable inventory all preserved the evidence limits.
  The extended probe resolves each reported differential-storage volume
  independently for BitLocker protection. Synthetic checks refused
  incomplete or mismatched protection; a non-elevated Windows run verified
  the exact volume filter but still could not verify protection. No volume
  or copy identifiers are emitted. An elevated scoped result and backup/sync
  exclusions are still required before real use.
- **Scoped VSS lists now cross-checked:** the two source metadata views must
  agree on the exact copy IDs before deriving differential storage coverage.
  Synthetic tests cover agreement with multiple copies, disagreement, wrong
  volume, duplicate IDs, oversized scope and denial. The non-elevated
  owned-host query still reported unknown coverage. No administrator prompt,
  copies, settings or installed app changed.
- **Running Docker filesystem verified; Windows backing still open:** the
  owned database directory and the active Docker data mount share a
  filesystem inside WSL 2. WSL swap is active; the default Docker image and
  three swap candidates are on the protected Windows volume. The
  non-elevated Windows metadata check denied access to the Docker candidate
  and did not establish attachment for any swap candidate. See the
  [read-only result](owned-private-journal.md#running-docker-filesystem-and-swap-candidates).
  Candidate placement does not establish active backing. Keep DEV-11 off
  and retain the separate review and approval gates.
- **Windows file use narrowed:** a validated read-only file-use query
  reported a recognized host process for the default Docker data image and
  one of three WSL swap candidates. This is stronger than file presence,
  not proof of the exact guest device mapping. Prepare one separately
  approved elevated metadata session for the outstanding backing and VSS
  scope. No Windows settings or installed services were changed.
- **Active guest disk descriptors verified:** the local-only read-only
  [backing probe](owned-private-journal.md#running-docker-filesystem-and-swap-candidates)
  found distinct NAA identifiers for the owned database device and active WSL
  swap before and after the Windows query. It requires an unambiguous
  compatible descriptor from a reported attachment, not a filename match.
  Eighteen focused tests passed. Non-elevated Windows did not expose a
  comparable attachment for the Docker image or the three swap candidates.
  Run the backing and VSS metadata probes in one separately approved session;
  neither check establishes activation or authorizes an OS change.
- **Combined read-only host review prepared:** the command in the
  [host runbook](owned-private-journal.md#running-docker-filesystem-and-swap-candidates)
  runs both probes with the current token, even when backing is unknown.
  Its projected report includes the token scope and does not emit raw
  identifiers or subprocess errors. The combined real run returned both
  reports with a standard token; exact Windows backing and VSS scope stayed
  unknown. 21 focused tests and the PowerShell fixture suite passed. No
  elevation or installation occurred; the next host check still requires
  separate approval.
- **Matched file and volume protection now reported together:** the
  read-only backing probe can return the matched VHD file's BitLocker and
  scoped VSS evidence in that same run. Both providers are checked against
  the same resolved volume identity; unrelated files, ambiguous matches and
  invalid volume evidence cannot supply a positive result. The report
  contains neither the path nor its identity. Twenty-six focused tests and
  the native PowerShell fixtures passed. The combined standard-token run
  still returned unverified backing and unknown VSS scope. An elevated
  result and all other activation gates are still required.
- **December 3 owned Windows read-only review completed:** the same-owner
  administrator run of `d699933` verified BitLocker and corroborated the VSS
  differential placement for the Windows source volume. All reported
  targets in that scope were on the same protected volume. The elevated
  provider still did not identify comparable host attachments for either
  active Docker/WSL device. The [result](owned-private-journal.md#december-3-elevated-combined-result)
  supersedes the pending elevation prompt, not the backing blocker. Do not
  retry the same query unchanged. No settings, installation or activation
  changed; Kitchen still answered and the connector stayed paused.
- **Windows-only boundary candidate exercised in isolation:** the local
  Hyper-V management provider was unavailable. The
  [alternative](owned-private-journal.md#windows-only-storage-candidate)
  retains journal behavior while removing journal contents from Docker/WSL.
  On Windows the existing handler ran with an ephemeral local adapter and
  a separate HTTP Auth fixture. Only bodyless identity requests reached
  Auth; owner write/export and peer/late denial passed. All 23 focused
  tests, lint and typecheck passed. This is a feasibility proposal, not
  native persistence or authorization to change production code or install
  it. Review storage, account erasure, recovery and crash protection first.
- **Native storage feasibility and decision ready:** the isolated SQLite
  fixture verified sealed database/WAL writes, exact recovery of a committed
  synthetic record after process exit, absence of the uncommitted record,
  private test-file permissions and cleanup. The
  [revised safety decision](dev-11-safety-and-data-protection.md#windows-only-design-decision)
  adds a durable local hold and purge before Auth deletion, and holds
  uncertain whole-host recovery. Await explicit approval of the revised
  source/synthetic scope. No production dependency, installed data path,
  account state or activation changed.
- **December 3 Windows-source scope approved and exercised:** the owner
  approved the native design in source and synthetic tests only. The new
  Windows store encrypts before database writes, starts held and requires a
  current control ledger for selective restore. The disposable backend
  applied 42 ordinary migrations and the separate erasure guard. Real
  GoTrue, late protected-export denial, native purge before Auth deletion,
  restart denial and full cleanup passed. The mobile-width and desktop
  browser replay passed with two fixture accounts, including separate
  choices, method display, held rights recovery and withdrawal. An initial
  browser save did not complete; the instrumented rerun passed, without
  weakening a control. This is not an installed maintenance or host test.
  See [native source evidence](owned-private-journal.md#native-windows-source-verification).
- **Native Windows archive verified in isolation:** maintenance uses the
  same open SQLite store and a separate DPAPI-backed archive vault. The
  synthetic Windows run passed encrypted capture, seven-day file cleanup
  without the store, and refusal after a failed tick until a fresh success.
  Reopening a store with missing content recovered only entries still
  permitted by its current ledger. The worker also passed in the full
  42-migration browser fixture with two accounts, protected export,
  cross-tab withdrawal and purge before Auth deletion. No job was installed
  and neither host-wide recovery nor the live paths were verified. See
  [archive evidence](owned-private-journal.md#native-windows-archive-verification).
- **Native account erasure through the normal Profile flow verified:**
  a recent synthetic sign-in could request erasure through the separate
  Windows boundary; a stale session, unmarked account and wrong installation
  were refused. The existing maintenance worker finished an unrelated
  erasure but could not claim the bound owner's job until native purge.
  Lost queue and lost acknowledgement retries recovered after reopening;
  purge remained in force after Auth deletion. The ordinary claim also
  worked with the excluded native schema absent in a rolled-back probe.
  No live routing, worker or SQL changed. See
  [erasure evidence](owned-private-journal.md#native-account-erasure-entry-and-retry).
- **Pinned Windows host and dormant rollback rehearsed:** package `8f7cc8e`
  verified its exact manifest and refused tampered files, broader ACLs and
  a duplicate Windows host. The scheduled job ran inside the one process
  that owns SQLite, wrote an encrypted synthetic archive and supported a
  protected export. Stopping it during erasure and restarting the exact
  dormant web image preserved the fence and ordinary writes. Reopening
  the pinned host then retried the erasure on its own timer. All 42 fixture
  migrations and non-web services stayed unchanged and both fixtures
  cleaned up. No host job registered. See
  [pinned package and rollback](owned-private-journal.md#staged-windows-host-and-dormant-rollback).
- **Guarded dormant delivery and startup verified in isolation:** the
  dedicated refresh pairs the reviewed native package with web source
  `7ec3476`, without opening an endpoint or applying native SQL. A
  synthetic failure restored the exact prior `e08facb38737` image and
  preserved an ordinary write. The retry booted with 42 migrations and
  the rest of the stack unchanged. Startup verified the staged manifest
  without launching it; an unavailable package stayed dormant. Both
  ingress configurations denied all three private routes. The launcher
  refused missing approval before reading owned state. No installed
  update or task. See [dormant delivery](owned-private-journal.md#guarded-dormant-delivery-and-startup).
- **Local binding and notice-version controls verified in isolation:**
  the Windows host refused a mismatched account before opening SQLite.
  The authenticated request check requires the exact journal installation
  for reads and erasure; an unknown binding cannot fall back to ordinary
  deletion. The native store records a notice version per choice and blocks
  older content and archives without preventing withdrawal or a separate
  current choice. The mobile browser confirmed withdrawal during a
  synthetic version change. Package `0f26fb2` passed the scheduled archive,
  export, rollback and erasure retry again. The earlier paired dormant
  release is unchanged. See [binding and notice evidence](owned-private-journal.md#installation-bound-access-and-notice-versions).
- **Android preview verified separately:** the disposable
  [WineSnap Test APK](android-emulator-preview.md) ran in the existing
  Android emulator and displayed the isolated sign-in screen. This did not
  exercise DEV-11 in Android or place real credentials in the emulator.
- **Actual Android WebView boundary verified:** the
  [temporary DEV-11 probe](android-emulator-preview.md#dev-11-android-boundary-check)
  used two synthetic accounts and the compiled dormant web. Kitchen and
  Profile fit, ordinary export stayed owner-only, and the private controls,
  deep link and direct dormant endpoints did not expose a journal. The
  offline APK and disposable 42-migration backend were removed. This is
  not private measurement entry on Android, file download, real hardware,
  mobile release acceptance or authority to update the owned app.
- **Application crash capture remains an activation blocker:** the live web
  and database containers both route system core capture to WSL despite zero
  process soft limits. The documented default Windows destination maps to
  the encrypted volume, but an absent directory and a narrow WER registry
  check do not prove prevention, retention or backup/sync exclusions.
  See the [read-only check](owned-private-journal.md#application-crash-capture).
  No process was crashed and no OS configuration changed.
- **WSL crash mitigation scoped; not applied:** the repeatable owned-only
  check confirmed the WSL collector route and nonzero soft or hard limits in
  samples from both services. It does not confuse another pipe or socket
  handler with file output. Source for the exact WSL version distinguishes
  a retention limit of zero from disabling the collector. The
  [maintenance proposal](owned-private-journal.md#application-crash-capture)
  requires its own approval, rollback and post-restart evidence; it does not
  join the read-only backing/VSS scope or close Windows reporting review.
- **Registered Cloud Files and File History checked:** Windows reported the
  owned directories and existing disk, swap and dump candidates checked were
  outside a registered sync root. File History had no configuration file
  for the current Windows user. See
  [copy-scope evidence](owned-private-journal.md#registered-sync-and-file-history).
  This does not verify active backing, WSL dump placement, the future vault
  and export destinations, VSS or independent backup and sync coverage.
- **Swedish technical notice prepared for review:** source `3a047fd` explains
  local recovery, retained export files and saved choice metadata before the
  two independent controls. The [draft](dev-11-safety-and-data-protection.md#notice-draft-for-review)
  is not a complete notice or approval. A distinct approved version will
  need to match the client, server and installed SQL before any real opt-in.
  The isolated 320px and 1280px browser run verified the text before both
  unchecked choices, description order and keyboard activation. After an
  initial export 503, a repeat on the same compiled app passed protected
  export, withdrawal, peer denial and cleanup. The 503 cause is not known;
  no product timeout or protection was relaxed.
- **Draft notice refused for ordinary accounts:** `bb7fd79` keeps version
  `1` synthetic even if the feature flags are set early. The ordinary
  runtime refused access before credential reads in focused tests. The
  compiled fixture with 42 migrations denied an account with only user-set
  metadata, even with a valid temporary owner binding and healthy maintenance.
  An administrator-marked fixture owner could still save and export. The
  protected file, late denial, paused withdrawal and cleanup passed. This
  does not review the actual notice, run an installed job or authorize use.
  All 49 focused tests passed, including the normal and synthetic UI gates.
- **Current dormant delivery candidate verified:** the refresh now pins
  `bb7fd79`. Its synthetic web image `8c56f3edbefd` passed replacement,
  exact rollback to `e08facb38737` after an injected failure, preservation of
  a newer ordinary fixture write, retry without DDL, and both ingress denials.
  All 42 migrations and non-web services stayed unchanged; the filtered dump
  excluded both private schemas and the fixture was removed. The exact
  compiled candidate passed owner-only Windows file export with a receipt,
  late-maintenance denial with no new file, and withdrawal during the hold.
  Both synthetic fixtures were removed. No installed changes.
- **Persistent operator hold verified in isolation:** the separate operations
  SQL now starts held. The compiled runtime rejected writes, exports and old
  prepared replies across a hold and fresh release. Withdrawal while held
  removed readings and kept the separate goal. The native Windows retention
  job did not release the hold through a successful tick and required a
  fresh tick after explicit release. Both synthetic stacks cleaned up. See
  the [maintenance gate](owned-private-journal.md#maintenance-gate).
  Nothing was installed, enabled or changed in the ordinary ledger.
- **Manual-hold browser follow-up passed:** the first run timed out at
  synthetic login. The fixture now waits for the client-rendered form
  and checks the Auth response and navigation separately. The full repeat
  passed both disposable logins, 42 migrations, protected export, layout
  at 320/1280px, and withdrawal with values hidden at 320px. It confirmed
  that resuming requires a fresh tick and cleaned up all fixtures. This
  checks mobile-width behavior, not a physical phone or installed activation.
- **Profile rights path and export recovery verified in isolation:** at
  320px, Profile made no journal request before its separate link was used.
  The link opened a redacted journal during the hold. Explicit release alone
  did not restore the export button; the subsequent successful synthetic
  maintenance tick restored a file export with a local receipt. The fixture
  verified both expected files and no browser download. After reapplying
  the hold, the server confirmed withdrawal and both tabs showed it. The
  42-migration fixture passed two synthetic sign-ins, peer denial and
  complete cleanup. A previous timeout did not recur; no app timeout or
  protection changed. Twenty focused tests also passed.
  The [draft rights process](dev-11-safety-and-data-protection.md#draft-rights-process-during-local-interruptions)
  still needs contact, responsibility and installed verification. No live
  rights route, retention job or app was changed.
- **Ordinary and journal exports separated and verified at 320px:**
  [the download rehearsal](owned-private-journal.md#separate-account-and-journal-exports)
  checked the ordinary file while the journal was held and available.
  The ordinary handler returned the correct account, wine and recipe,
  with no peer wine, journal data or private endpoint call. The protected
  export still returned only a local filename. Both localizations use the
  scoped label only when the journal entry is available. The 42-migration
  run cleaned up its fixtures. No installed scope or activation changed.
- **Private transport interruption and lost receipt verified in isolation:**
  at 320px, the [browser rehearsal](owned-private-journal.md#private-connection-interruption)
  refused the selected private requests while the ordinary app remained
  available. Export, withdrawal and account erasure were unconfirmed;
  no extra export, automatic withdrawal retry or ordinary erasure bypass
  occurred. When the test dropped a valid queued erasure reply, a new
  confirmation recovered that exact operation. The 42-migration test,
  both fixture accounts and cleanup passed. The private fallback contact
  and installed rights process still require review.
- **Browser page lifecycle verified in isolation:** the earlier build did
  not clear all private values before `pagehide` returned. With `2312d53`,
  a saved reading and an unsaved goal draft were both absent before the
  simulated page-hide and hidden-tab events returned at 320px. Returning
  fetched a fresh server receipt, and returning during the hold did not
  redisplay readings. The 42-migration run and fixture cleanup passed, as
  did Quality and Database Safety for that revision. This does not verify
  native browser caching, OS snapshots or a physical phone.
- **Hold-aware Windows job package verified:** all eight staged files from
  `0b24597` matched Git, with tampered, extra and overly permissive files
  refused. The packaged worker itself preserved the default hold, required a
  fresh tick after explicit release and recovered without a duplicate archive.
  All 42 migrations ran in the disposable backend and fixtures were removed.
  Quality and Database Safety passed for the source revision. No live task
  or journal infrastructure was installed.
- **Native Windows host preflight verified read-only:** the repeatable
  [probe](owned-private-journal.md#native-windows-candidate-host-preflight)
  found only the existing ancestor for the proposed store, key, archive and
  export destinations. That ancestor is outside a registered sync root on
  the Windows volume. File History reported no configuration for this user.
  The existing 64-bit local dump key had no recognized global values or
  scoped image entries; this is not proof of disabled collection. Current
  directory fixtures and negative result checks passed. Exact destination
  ACLs, effective capture and independent copy scope remain unverified.
  No directory was provisioned and no installed setting or data changed.
- **Process diagnostics tested on the native candidate:** package `d0eab1f`
  rejected incorrect runtime bytes and diagnostics settings before opening
  the private store. It passed synthetic archive, export, erasure retry and
  exact dormant rollback. The restricted PowerShell process had no .NET
  diagnostic pipe, while its control had one. The tested Chrome viewer
  still started a crash handler with its test switch. This measurement is
  not proof of effective OS or viewer protection. See
  [process evidence](owned-private-journal.md#process-level-diagnostics-rehearsal).
  The prior dormant install and its pairing remain unchanged.
- **The Windows WER no-heap boundary was verified in staging:** the scoped
  [process checks](owned-private-journal.md#windows-wer-heap-flag-rehearsal)
  independently read Node's setting before forwarding an input frame and
  refused an unprotected child with a valid-looking readiness line.
  The PowerShell host, key and archive work and the viewer host use the
  per-process control. The WebView2 browser did not share that restriction.
  The six-payload package passed tamper rejection, archive/export, erasure
  retry and exact dormant rollback. Windows LocalDumps, other diagnostic
  capture and independent copies remain separate gates.
- **Exact journal destinations now refuse unverified Cloud Files scope:**
  the [copy boundary](owned-private-journal.md#native-journal-copy-boundary)
  documents the ordinary backup exclusions and the seven-payload
  `e96f1eb` package. The isolated Windows runner refused registered-root
  and unknown results on an exact child path before opening the store or
  passing a private frame. The archive, export, erasure retry and dormant
  rollback passed with 42 disposable migrations. An actual disposable dump
  contained native binding data before filtering and was ordinary-only
  after filtering. The export writer now refuses publication on late
  scope or authorization loss, and the WebView2 journey passed again.
  Independent backup/sync and VSS coverage still require review for the
  eventual installed destinations. This did not change Windows settings,
  run an ordinary installed backup or enable the journal. Typecheck, lint
  (two existing warnings), 2,427 tests, build, Node smoke and client budget
  passed. The installed dormant image still answered and the tunnel stayed
  paused.
- **An open Windows store no longer relies on startup ACL evidence:** the
  [new store checks](owned-private-journal.md#open-windows-store-scope)
  pin the directory and SQLite file identities, recheck private ACLs and
  registered copy scope, and reject unsafe reads, archive capture or commit.
  The disposable Windows run changed the store's ACL and verified that
  restoring it did not reopen the old handle. Fresh verification starts
  held. The separately staged `147bd28` fixture passed scheduled archive,
  protected export, older-session restore refusal, dormant rollback with
  ordinary writes, and erasure retry after reopening. The tests did not
  change Windows settings, start a live journal or verify actual crash and
  independent-copy behavior. The separate same-source pairing is below.
- **The staged native host checks startup rights before opening the key:**
  the [fixture admission gate](owned-private-journal.md#native-host-admission-before-store-startup)
  distinguishes active, pending and unverified state for the exact bound
  owner. New initialization cannot use an erasure request. Resuming a
  queued erasure requires the protected existing operation to match. In
  the `703734d` staged rehearsal, archive expiry still ran after the ordinary
  receipt aged out, without reopening access or writing a fresh archive.
  Both fixtures cleaned up; the dormant installer and real-use gates are
  separate.
- **Configured or unverified LocalDumps settings now stop startup:** the
  [new check](owned-private-journal.md#localdumps-start-check) examines both
  registry views for the specific process names without reading any value
  contents. Version-4 staged package `83344dc` refused simulated machine,
  per-image and unknown outcomes before session or store access. Archive,
  export, erasure retry and dormant rollback passed, as did the isolated
  WebView2 journey, 2,427 tests, build, Node smoke and client budget.
  The owned host check found no observed overrides, but effective crash
  capture and independent copies remain unverified. The installed dormant
  version responded with the tunnel paused. No registry setting, runtime
  installation, existing data or account activation changed.
- **Recovery hold now also prevents new native archive copies:** the
  [checkpoint and archive rehearsal](owned-private-journal.md#recovery-hold-and-copy-suppression)
  reopened an older synthetic database saved before withdrawal. The store
  stayed held, refused a private export and suppressed capture while
  the maintenance tick still ran pruning. The archive adapter refused to
  open an authentic archive when current continuity was unverified.
  Released archive/export, erasure and rollback remained verified. This is
  not whole-host rollback detection, effective backup exclusion or an
  actual Windows restart.
- **An existing journal cannot lift its hold after reopening without current evidence:**
  the [cold-reopen checks](owned-private-journal.md#cold-reopen-requires-current-control)
  keep an older database held despite successful maintenance, require a
  fresh check after verified release, and reject a stale goal copied under
  a newer control. The separate cryptographic archive run still recovered
  current synthetic entries. The staged `c7fe7a3` program refused an
  unverified release and export after reopening, while the 42-migration
  rehearsal finished erasure retry and dormant rollback. No installed
  continuity authority, actual host recovery or approval to enable either
  choice is implied. The dormant installer pin is unchanged.
- **Independent control updates survive an interrupted journal commit:**
  the [Windows witness and process rehearsal](owned-private-journal.md#independent-control-across-interrupted-writes)
  refused an older copy after terminating the fixture process, recovered
  only an exact already committed withdrawal, and continued committed
  erasure without opening the journal. Missing, stale or unverifiable
  evidence did not acknowledge a rights action. The actual independent
  witness destination, key provisioning and recovery scope still need
  review. The separate `bfdbdfe` 42-migration rehearsal reconfirmed
  dormant rollback and erasure; neither installation nor activation
  was performed.
- **The Windows test package requires the current independent witness:**
  [version 6](owned-private-journal.md#witness-bound-windows-test-package)
  refused the wrong key or an older journal before opening a listener,
  kept a witnessed withdrawal after reopening the current journal,
  and stopped if witness permissions changed. The 42-migration test
  also passed protected export, dormant rollback and erasure retry.
  The installed app and its dormant installer pin are unchanged.
- **The protected Windows package passed one-shot selective recovery:**
  the [December 4 packaged rehearsal](owned-private-journal.md#one-shot-recovery-in-the-packaged-fixture)
  recovered the permitted reading from its sealed archive after losing
  only fixture content. It did not open a journal listener, release the
  hold or start maintenance. A separate verified reopen proved the exact
  value after a fresh tick. The original archive could not restore a
  withdrawn reading, and replayed control and pending erasure were
  refused. This does not cover recovery of the host or shared backup
  scope, and it leaves the dormant installer pin unchanged.
- **The staged host stops when its launcher is lost:** the
  [packaged lifetime rehearsal](owned-private-journal.md#launcher-lifetime-for-the-packaged-fixture)
  verified that the two blocked test processes exited when only their
  launcher was terminated. A separate interrupted journal closed its
  old listener, reopened held and exposed the same committed fixture
  reading only after witness verification and fresh maintenance. This
  is separate from system crash capture, a real restart or copy-scope
  verification. No service or scheduled task was installed.
- **Late diagnostic uncertainty stops private release:** the
  [runtime readback rehearsal](owned-private-journal.md#runtime-diagnostic-recheck)
  passed normal archive/export with the Windows checks. A simulated
  failure during the last confirmation blocked a prepared export and
  wrote no file. The same process stayed closed even after the simulation
  ended; a verified fresh process reopened held. No registry change,
  induced crash or installed capture and backup proof was performed.
- **The read-only witness inventory narrows the next storage decision:**
  the [December 4 placement review](owned-private-journal.md#read-only-witness-placement)
  found one reported fixed volume with a drive letter and none outside
  Windows and the planned data locations. No exact data paths or witness
  destination were provisioned or approved. Confirm an independently
  verifiable restore scope for the witness and its key before any setup;
  a separate directory or drive letter is not sufficient evidence.
- **Version 6 paired with the dormant web in isolation:** the
  [new delivery rehearsal](owned-private-journal.md#witnessed-pair-dormant-delivery)
  refused witness settings before replacement and restored the exact
  previous image after simulated activation settings were observed after
  start. Both the same-source version 6 and the unchanged `147bd28`
  installer-pair rehearsals kept the journal closed, preserved an ordinary
  write on fallback and restored 79 ordinary relations without private
  schemas. No ordinary live backup, native host installation or test of
  independent Windows witness recovery was performed.
- **Earlier dormant pairing and exact fallback verified:** the
  [previous pairing](owned-private-journal.md#guarded-dormant-delivery-and-startup)
  used source `2793a3d` for both the web image and the staged version-5
  package. The isolated `0407b3ae6164` image and 42 migrations verified
  that both markers must match before and after replacement. Simulated
  source drift left the original container intact before the switch and
  returned the exact prior image after it. A separate failure preserved
  a newer ordinary write.
  Retry ran no new DDL or native host, and both ingress denials passed.
  The filtered ordinary backup restored 79 matching relations and
  ordinary account erasure worked in the networkless clone. Fixtures
  cleaned up; this is not a real backup, install, release or mobile test.
  An approved maintenance window and a freshly restored installed
  backup are still required before a dormant update.
- **A protected WebView2 test profile passed:** the
  [synthetic rehearsal](owned-private-journal.md#webview2-protected-profile-rehearsal)
  confirmed an exact existing runtime, InPrivate operation, a loopback deny
  proxy and rejection of other page and resource destinations. The reported
  failure-folder ACL allowed only owner/SYSTEM and the folder was outside a
  registered Cloud Files root. Unsafe directory cases were refused. Normal
  close and an injected pre-navigation failure both closed the browser and
  removed the profile and synthetic file. No dump, installed app or journal
  values were used. This does not verify diagnostic upload, Windows crash
  handling, independent copies or recovery after a host crash.
- **Disposable native WineSnap journey passed in WebView2:** three isolated
  profiles completed real fixture sign-ins. The [journey evidence](owned-private-journal.md#native-journal-journey-in-webview2)
  covers separate consent, three method-specific readings, invalid input,
  private file export, compact and wide layout and redaction on simulated
  page hide. The unmarked viewer and an old proof were denied, a peer could
  not read the owner's data, and held withdrawal, obsolete-choice removal
  and Profile erasure passed. All fixture resources were removed. The
  previous Playwright journey and standalone viewer controls still passed.
  No installed binding, real measurements, host crash or copy settings changed.
- **A viewer process failure now stops the isolated private view:** the
  [viewer fault rehearsal](owned-private-journal.md#viewer-failure-hold-and-renderer-evidence)
  invoked the event handler on a blank test profile. The same resource and
  navigation worked before the signal and were refused afterward. Normal
  group shutdown and removal were verified, as were the ordinary three
  synthetic sign-ins and journal rights journey. Read-only checks on two
  renderers in the tested group found neither matched the host's WER flag
  restriction. This narrows the real-use safeguard still missing; it does
  not verify actual crash collection, uploads or backup exclusions.
- **An isolated WinForms alternative passed:** the
  [native viewer trial](owned-private-journal.md#native-windows-forms-candidate)
  kept rendering in the restricted PowerShell process and used the
  existing protected Windows journal and local Auth. Separate choices,
  method/unit/time, edit and deletion, compact/wide layout, protected
  export, expiry redaction, peer denial, held withdrawal, restart/erasure
  and cleanup passed with 42 disposable migrations. The runtime evidence
  did not qualify actual dumps, system copies, the final viewer or a
  real-use notice. No viewer was installed.
- **An isolated one-way recipe comparison passed:** the
  [browser-to-Windows rehearsal](owned-private-journal.md#one-way-recipe-portion-handoff)
  selected an owner-scoped saved recipe at 390 px and passed only a
  confirmed per-portion estimate to the test viewer. Changing the recipe,
  missing input or lack of confirmation prevented handoff. The viewer
  compared the exact estimate against a current meal goal, not a daily
  goal. Hold, expiry and peer denial hid the result. The ordinary export
  contained the recipes but no private goal or comparison. No installed
  launcher was wired and no real data or mobile device was used.
- **The isolated Windows form no longer receives the Auth token:** the
  [parent-scoped session](owned-private-journal.md#parent-scoped-forms-session)
  checks the fixture owner and exact active installation before launch.
  The peer, a user-marked account and a mismatched installation were
  denied. Three bounded actions use one inherited pipe pair per process,
  without exposing a viewer listener, port, proof or token. Late replies
  and replays were refused in focused tests. The full Forms journey passed
  using 42 disposable migrations, including export and held withdrawal.
  No real owner launcher, Windows setting or activation was changed.
- **The isolated Windows form clears at actual launcher exit:** the
  [process-loss rehearsal](owned-private-journal.md#windows-forms-launcher-exit)
  terminated only the disposable launcher after the viewer loaded fresh
  synthetic journal data. The surviving viewer cleared its private
  controls, refused another request and closed before reply expiry.
  The full 42-migration journey passed and cleaned up. This is not
  installed sign-out, OS crash, dump or independent-copy evidence.
- **The isolated Windows form clears when diagnostic scope is lost:**
  [the Forms guard](owned-private-journal.md#windows-forms-diagnostic-scope-loss)
  verified an active idle view and an already prepared owner reply with
  a simulated failed readback. The viewer closed before expiry, did not
  display the late reply and did not reopen when the simulation ended.
  This does not qualify effective crash capture or the installed viewer.
- **Auth loss now closes the isolated native view while its client stays active:**
  [the account-scope rehearsal](owned-private-journal.md#auth-scoped-forms-revocation)
  used actual local sign-out and a GoTrue owner-to-peer switch.
  The idle form cleared on sign-out; the account switch withheld a
  prepared owner reply and the old form closed. The peer could not
  open the journal. The 42-migration suite verified cleanup. Server
  validation is tested separately below. The final installed launcher
  remains a separate gate.
- **The native server rejects ended journal sessions:** the
  [new session check](owned-private-journal.md#server-check-for-ended-journal-sessions)
  verifies the signed session, exact owner and installation before
  admission and again before data release. The 42-migration probe rejected
  an unexpired token after actual sign-out, withheld a prepared read
  and prevented publication of a pending export. The owner's separate
  session stayed active. The staged Windows host from `69a73dc` also
  passed session denial and exact isolated dormant rollback with
  ordinary writes and erasure retry. No ordinary Auth settings,
  live data, installed runtime or approved dormant pin were changed.
- **An earlier ordinary backup did not reauthorize the native journal:**
  [the networkless recovery probe](owned-private-journal.md#ordinary-recovery-with-an-older-auth-session)
  restored a synthetic session row from before actual sign-out, but
  not the native binding or private schemas. Journal access remained
  unavailable and the delivery guard detected the partial SQL fence.
  Treat resumed native enrollment and ordinary Auth continuity as
  separate decisions after any future approved recovery.
- **The earlier dormant web and native package passed as an exact pair:**
  [the same-source rehearsal](owned-private-journal.md#same-source-dormant-delivery-candidate)
  built both from `69a73dc`. The rehearsal verified refusal of mixed
  versions, exact rollback, preservation of ordinary writes, private
  route denial and restore of 79 ordinary relations. The normal delivery
  guard with its then-current `2793a3d` pin rejected this synthetic pair.
  No new image or package was installed.
- **The installed baseline and staged artifacts were checked without changes:**
  the [December 4 delivery review](owned-private-journal.md#read-only-dev-11-delivery-review)
  verified the exact rehearsal image and manifest, the dormant `e08facb38737`
  baseline, loopback health and a paused connector. None of the four exact
  native destinations was present, and the standard token could not verify
  volume protection for their observed ancestor. A technical pass still
  needs separate approval and a fresh exact backup/restore for dormant
  delivery. The host, rights and consent decisions for real use are separate.
  No backups, Windows settings or installed services changed.
- **The current dormant installer source is verified as an exact pair:**
  the [December 4 guarded selection](owned-private-journal.md#pinned-dormant-installer-candidate)
  selects `3bd9a35` and its version-6 package, with a final authorization
  check before archive publication. The direct installer guard rejected the
  rehearsal image even with an injected owned-build label. Exact fallback,
  preservation of ordinary writes, no DDL, ingress denial and restore
  of 79 ordinary relations passed again. The earlier `020f490` and `147bd28`
  pairs remain historical. The installed baseline and paused tunnel are
  unchanged. A real dormant refresh requires an approved window and a
  fresh exact backup restored in isolation.
- **Deferred test-profile retirement passed:** the [retirement rehearsal](owned-private-journal.md#deferred-webview2-profile-retirement)
  recovered the exact protected profile in a new process after a matched
  WebView2 shutdown and a sealed receipt. It held an unverified profile,
  kept a locked removal retryable and refused redirected or substituted
  directories. A later rehearsal also exited the launcher while the viewer
  was still active and had no receipt. The surviving viewer closed normally,
  sealed the proof itself, and a fresh process retired the profile only
  after the writer had exited.
- **Recovery without a shutdown receipt was rehearsed:** the [later-boot policy](owned-private-journal.md#test-profile-recovery-after-a-later-boot)
  seals a single-use launch record and requires a newer Windows startup
  event and boot time, together with a substantially lower native uptime.
  A fresh process in the real current boot held the profile. A simulated
  later boot retired the exact fixture and retried a locked removal.
  Profiles without proof or with invalid receipts remain held. No actual
  reboot, simultaneous process loss or crash capture was exercised.
- **Prepared a two-step real-restart rehearsal:** the
  [restart control](owned-private-journal.md#prepared-real-restart-check)
  records the actual current Windows boot without launching a viewer.
  Separate processes held it in the same boot, discarded it on request
  and correctly rejected absence as proof. Simulated later-boot inputs
  removed only the recognized control. All fixtures were removed, the
  verifier does not request a reboot, and the actual restart window still
  needs separate approval and an observed result.
- **An interrupted native rights request can be checked without replay:**
  the [December 4 Windows form](owned-private-journal.md#native-rights-receipt-recovery)
  distinguished a lost reply from confirmed withdrawal or a queued
  request while the journal remained held. The same verified owner checked
  the durable erasure status without submitting again; peer, mismatched
  installation and ended-session checks were refused. The follow-up ran
  a separate status-only Windows process after the original window exited.
  The pending owner could check the receipt with the same live login;
  reopening the full journal and sending export or erasure commands from
  the status window were refused. No installed change or private fallback
  contact was approved. The dormant pin is unchanged.
- Next: keep both choices off. A dormant refresh has an isolated rollback
  proof, but still requires separate approval, a fresh ordinary backup
  and its exact isolated restore. Do not install a synthetic host or
  register a job. Settle the [first-use decision sheet](dev-11-safety-and-data-protection.md#first-use-decision-sheet-native-windows-journal)
  and verify host protection and rights handling separately. The binding
  is tested in source but no reviewed real-use identity is enrolled.
  Carry forward the tested viewer boundary for a separately reviewed local
  launch; do not fall back to the tested Chrome mode.
  Before real activation, verify Windows crash handling and independent
  backup/sync scope, and verify recovery in an actual separately approved
  restart scenario rather than counting the simulated boot. Recheck the
  exact native directories after separately approved setup; ancestor
  evidence cannot verify their permissions. Use the read-only witness
  placement review after a specific candidate is chosen. Do not mount or reconfigure owned disks
  or put journal contents into WSL for this design.
  Resolve the impact review, prove the installed export destination/rights process,
  approve the actual notice and obtain separate owner approval.
  Only then verify the installed retention controls with synthetic data
  before allowing separate opt-ins. Do not reopen the tunnel for this work.
- Separate real measurements by method/unit/time from meal estimates and ordinary
  taste memory; do not combine incomparable blood/breath/urine trends.
- No diagnosis, treatment, automatic child restriction, public sharing, analytics
  logging or automatic AI transfer of measurements.
- **Active fixture separation verified:** the
  [December 4 privacy regression](owned-private-journal.md#separation-from-ordinary-data-and-ai)
  saved a synthetic goal and measurement while the ordinary export for the
  same account remained unchanged. Only the private loopback and bodyless
  identity calls were observed, with no application console output in that
  check. Static checks keep ordinary AI, analytics, export and sharing
  independent of journal code, and journal code independent of providers
  and telemetry. No provider, real account or crash was tested.
- Extend private schemas, UI controls, retention, export and deletion together.
- Acceptance: method/unit validation, opt-in/off, isolation, export, erasure,
  expired/withdrawn recovery and mobile-width browser tests, plus reviewed
  activation. A request to continue does not waive real-use review.

### DEV-11 Verification Checkpoint

December 4: keep DEV-11 in progress. The two remaining release decisions
are separate. The dormant web refresh is rehearsed; a real Windows journal
runtime is not yet enrolled or qualified for use.

| Requirement | Evidence and scope |
| --- | --- |
| Separate safety review and approval | [Reviewed design](dev-11-safety-and-data-protection.md#owner-decision) and [Windows-only decision](dev-11-safety-and-data-protection.md#windows-only-design-decision) authorize the source and synthetic work, not the real-use notice or collection. |
| Default off, separate choices, method/unit/time and data separation | [Native source verification](owned-private-journal.md#native-windows-source-verification), [method-specific Forms journey](owned-private-journal.md#native-windows-forms-candidate) and [ordinary data and AI separation](owned-private-journal.md#separation-from-ordinary-data-and-ai). Native tests used marked local accounts only. |
| Rights and recovery | [Selective recovery](owned-private-journal.md#native-windows-archive-verification) excluded expired, withdrawn or deleted entries. A [late diagnostic failure](owned-private-journal.md#archive-worker-diagnostic-recheck) withheld capture and restore. [Withdrawal before recovery](owned-private-journal.md#withdrawal-before-recovery) preserved only the permitted goal. [Final archive authorization](owned-private-journal.md#final-authorization-before-archive-publication) refused an encrypted copy staged before withdrawal. The exact `3bd9a35` package passed held expiry, empty restart and selective restore: one still-permitted measurement, zero after withdrawal. [Native rights](owned-private-journal.md#native-rights-receipt-recovery) verified protected export and receipt checks, not actual witness placement or the private fallback. |
| Interrupted archive maintenance | The [Windows worker interruption](owned-private-journal.md#interrupted-archive-worker) left a sealed pending file but no published archive. A new tick removed it without a journal store and without publishing health. This is a process-level result, not a Windows reboot or evidence about outside copies. |
| Mobile boundary | [Exact Android rehearsal](android-emulator-preview.md#dev-11-android-boundary-check) passed on the current `3bd9a35` web image: two independent ordinary account exports at 411 CSS pixels, no private access and no external network. The active journal was exercised separately at mobile width in the Windows fixture; no real phone or Android journal was approved. |
| Prepared dormant delivery | [Exact pairing and rollback](owned-private-journal.md#pinned-dormant-installer-candidate) passed on the newly selected `3bd9a35` version-6 pair. Mixed provenance and activation settings were refused, ordinary writes survived fallback, and the 79-relation restore excluded private data. The current `e08facb38737` app stays dormant. A new approved window and a fresh exact encrypted backup restored in isolation are required before the live web change. Rehearsal images are not installable. |
| Proof of restore cleanup | The [restore gate](owned-private-journal.md#positive-proof-of-restore-cleanup) rejects an unavailable Docker inventory, remaining clone resources or an older report without positive proof. The actual Docker check used only temporary resources; no live archive was opened. |
| Complete synthetic proof chain | The [sealed backup rehearsal](owned-private-journal.md#sealed-synthetic-backup-through-the-delivery-gate) matched the dormant predecessor and a real fixture DPAPI archive across sealed bytes, isolated restore, Docker cleanup and the delivery guard. It restored 79 ordinary relations and one photo, excluded private schemas, refused a different digest or unverified cleanup, and removed the fixtures. This does not substitute for a fresh installed backup. |
| Recorded CI checkpoint | On `b6e0dca`, [Quality](https://github.com/robertbajo-png/WineSnap-2.0/actions/runs/47306521504) and [Database Safety](https://github.com/robertbajo-png/WineSnap-2.0/actions/runs/47306521490) passed. This is source and synthetic database evidence, not an installed or activated runtime. |

The next operator decision covers the **dormant refresh only**. Even after
that refresh, the [first-use decision sheet](dev-11-safety-and-data-protection.md#first-use-decision-sheet-native-windows-journal)
and the exact Windows storage, copy, crash and restart gates remain open.
The native adapter still admits only fixtures. Do not select real-use
notice bytes, enroll a real owner, install a job or change the paused
tunnel based on this checkpoint.

## DEV-12: Complete Local Delivery

- Verify planning -> shopping/pantry -> recipe -> cooking/voice -> wine ->
  feedback/history, including the optional domains that have passed review.
- Finish performance, accessibility, safe update/rollback, local operating guide
  and isolated recovery for the complete installed schema and saved media.
- No Lovable access, manual Git steps or renewed password enrollment is needed
  for normal local development/use. Preserve the known off-device limitations.
- Acceptance: current source/CI and installed browser evidence plus actual owner
  use; the complete local scope is done, not automatically a public release.

## Common Engineering Rules

- Additive, owner-scoped schema/API changes only; existing Auth/RLS, recipe
  revisions, conflict handling, model boundaries and feature gates remain.
- Test migrations in isolated CI/local clones and retain a verified backup/
  rollback before an actual owned update. Never destructively test the real owner.
- Typecheck, lint, Vitest, synthetic build/runtime, client budget and database
  safety remain required as relevant. UI evidence uses synthetic fixture images,
  never exported owner screenshots, browser sessions, HARs or credentials.
- Distinguish source-complete, installed, automated-verified, live-provider and
  human-verified evidence. Timeouts/aborted runs are not passes.
- Prefer focused local tests and full CI when the PC is under load. Do not slow
  the owner's app with concurrent heavy checks or weaken limits to hide failures.
- Ask only for consequential missing input: new costs/suppliers, sensitive real
  collection, security reduction, potential data loss or a changed main goal.
- Continue within approved scope without repeated permission prompts. Commits
  and pushes stay on the development branch; no automatic merge or publication.

## Handoff And Plan Maintenance

Before every continuation: read this plan and applicable instructions, inspect
the checkout/current owned state, identify the first unblocked task and consult
its evidence. Do not infer completion from the most recent chat alone.

After each meaningful implementation/verification: update the board, evidence,
remaining substeps and the current handoff before the final response. Log scope
or priority changes with a revision/reason; retain IDs and historical decisions.
Never put real participant notes, health values, secrets or private exports here.

### Owned Windows GPT-6.2 Sol Profile

The owner requested a GPT-6.2 model for general WineSnap AI. The clean reviewed
revision `3f16a15` passed Quality and Database Safety, then local maintenance
on November 25 selected documented `gpt-6.2-sol`. The fresh encrypted backup
and exact isolated restore matched 78 tables, Auth and one stored object.
The web-only update installed image `1e2211ebc69e` and kept the exact prior
image `1f76671b878e` as rollback. The 40 migrations, non-web services, old
production and abandoned hosted test were unchanged; the connector stayed paused.

Loopback app, database, Auth and Storage checks passed. Two minimal synthetic
API calls verified project access and a structured result from the installed
web container. They did not use real accounts or owner content and do not
establish live quality of every feature or credit coverage. Bottle recognition
retains GPT-6.1 Sol. DEV-09 remains separate; no change to its plan or status.

### DEV-08 Installed And Verified (Current)

The user approved the local maintenance on November 24. The exact encrypted
archive `owned-20261124-193937584.dpapi` passed encryption roundtrip and an
isolated restore that matched 78 tables, all table rows and share IDs, Auth
hashes and identities, permissions and functions, and one stored image. The
restore also passed synthetic login, wrong-password rejection and Auth
isolation. It used no public ports or permanent volumes, did not connect to
the installed database, and cleaned up the temporary stack. Cross-device
recovery was not tested.

The guarded update installed web image `1f76671b878e` from reviewed delivery
`43a4362` (app source `cf4de80`). It kept all 40 migrations already applied,
did not replace other services, and verified local app, database, Auth and
Storage health. The exact DEV-07 rollback image remains retained. The
connector stayed paused; hosted test and old production were not contacted.

`NutritionAccept` passed with the installed app at `127.0.0.1:5212`. All five
cases passed: known versus missing nutrients, weighed edits and portions,
adult opt-in with an independently weighed swap, cancellation with no writes,
and explicit saving of a new version while the week and shopping list kept
the original. There were zero blocked browser requests or page errors. The
temporary account and its dependent data were confirmed removed. The first
two runner attempts had timed out at login and also cleaned up their fixtures.
Waiting for an interactive login form fixed the runner without changing app
code or any real account. Evidence is in `dist/owned-nutrition-accept` with
320/390/1440 px synthetic captures. The owner's own use and physical mobile
device were not part of the test. DEV-09 remains planned.

### DEV-08 Recipe Nutrition And Keto Development Evidence

- Reused the existing nutrition, recipe version, portion and recipe editor
  contracts. No database migration or health-data store is introduced.
- The curated Livsmedelsverket dataset `2026-07-01` now has 41 public food
  records, each with the original published kcal value, version, timestamp and
  integrity hash. The 19 previous food records and their four original nutrient
  rows matched unchanged on import. The importer checks the publisher's edition,
  license, edible 100 g basis and the kcal unit; it does not use the kJ row
  or derive energy from macros. See the [source credits](../src/features/nutrition/CREDITS.md).
- Standard recipe details show energy, protein, fat, carbohydrates and fiber
  independently, with estimates and missing values clearly distinguished.
  Confirmed ingredient form and edible weight still matter. Increasing the
  scaled servings changes the recipe total but not its per-serving estimate.
- The optional mode requires local adult self-confirmation and compares a
  curated or user-selected replacement with the original, using its own
  confirmed grams and form. Viewing, cancelling
  or changing a comparison does not write anything. A review can open the
  existing local recipe editor with a draft; its unchanged cooking steps need
  review. Only normal explicit version save writes a recipe, and saved plans
  continue to pin their original versions. AI is optional and not invoked by
  opening a draft. No dietary setting or health inputs are stored or sent.

The 85 nutrition, kitchen, pantry and planner focused tests passed. The
`node scripts/check-core-experience-browser.mjs --nutrition-db` run passed all
five checks with 40 disposable migrations, one browser login and 29 relayed
Auth/REST requests. There were no page errors, fixture errors or external/AI
requests, and cleanup passed. A manual label showed known protein while energy
remained missing. The sourced estimate used the correct preparation form;
reweighing reset confirmation, and scaling changed the full-recipe total only.
The original recipe and saved week were unchanged after cancelling the draft;
explicit save created exactly one new version and shopping still used the
original. Browser captures at 320/390/1440 px passed; the mobile comparison
and mobile/desktop portions were inspected. The feature-enabled artifact met
the existing client budget (nutrition JS chunk 16.6 kB gzip).

Repeat with the synthetic Kitchen runtime flags, `VITE_RECIPE_NUTRITION_ENABLED=true`,
`--target artifact` and output `dist/core-nutrition-runtime`. Do not use live
provider or account data.

The exact-image rollback rehearsal used the DEV-08 candidate `d15c076d0b33`
(source `cf4de80`) and the retained running DEV-07 image `60b9e422a8a4`.
All 11 checks passed with 40 disposable migrations, three real fixture logins
and 75 isolated HTTP requests. DEV-07 could read the new recipe revision, the
originally pinned shopping list and the existing pantry and diner data. Row
and catalog checksums stayed unchanged after web replacement and after reading
the two plans. There were no external requests, fixture/page errors or
post-replacement mutations. All disposable resources were removed and the
installed web container and its exact rollback tag were unchanged.

The web-only `NutritionUpdate` path and temporary-account `NutritionAccept`
and `NutritionCleanup` commands are prepared for the approved window. The full
831 script tests passed (six workers, 30-second per-test limit). The new guards
require an unchanged 40-migration ledger, paused tunnel, exact prior image and
fresh encrypted backup with a matched isolated restore. The update changes
only the web container, preserves the installed UI/origin and checks the other
service IDs and start times. It reverts to the previous web image on a failed
replacement check, without replaying SQL or restoring over live data.

The actual `NutritionAccept` fixture and browser code was then rehearsed
with the networkless DEV-08 candidate and an isolated GoTrue/PostgREST
database. One tagged test account signed in; all five recipe cases passed
over 40 relayed browser requests with no blocked requests or page errors.
Auth deletion and absence of dependent recipe, version, plan and cook rows
were verified before the temporary database was removed. The follow-up
102 focused script tests also passed, including rejection of the installed
and public URLs for the rehearsal. The synthetic report is in
`dist/owned-nutrition-accept-rehearsal/status.json`; it is not installed
acceptance.

That preparation was followed by the approved local delivery recorded above.
The [DEV-08 delivery runbook](owned-nutrition-local-update.md) separates
rehearsal, installed acceptance and emergency rollback.

### DEV-07 Installed And Verified (Earlier)

The owner approved the local maintenance on November 24. Fresh backup
`owned-20261124-143817667.dpapi` passed encrypted roundtrip, Auth and image
checks and normal service resume. The exact isolated restore matched all 76
tables, rows and share IDs, Auth hashes and identities, grants/policies/functions
and one stored image. Real JWT isolation and synthetic login/wrong-password
checks passed. The isolated resources were cleaned up; the restore did not
connect to or stop the source installation. Cross-device recovery was not tested.

The guarded update from the reviewed, green `64400d1` source advanced the
ledger from 38 to 40 with only `20261123140000_kitchen_pantry.sql` and
`20261123150000_week_plan_diners.sql`. REST recognized the new private tables
and denied anonymous access before the new web image was selected. Image
`60b9e422a8a4` is running with the DEV-07 label and the unchanged pilot UI.
Loopback returned HTTP 200 after acceptance and the exact old image remains
retained. The paused public connector, old production and hosted test were
not changed.

All five `PantryAccept` checks passed against the installed app, with zero
blocked requests or page errors and successful cleanup of both tagged
accounts and their dependent records. Verified plan-to-cook evidence:

- Saving a confirmed 400 g stock item kept the unit and confirmation date.
  A saved 600 g plan still showed 200 g to buy after reload without modifying
  stock. Unconfirmed stock restored the full 600 g need; stale and future
  confirmations are separately covered by the exact-source domain tests.
- Selecting the existing owner diner used the stored preference, excluded the
  unrelated profile and persisted the selection without creating an account
  in the workflow or changing the three portions.
- Finishing cooking and cancelling its review left stock unchanged. Explicitly
  confirming 250 g used left 150 g and one receipt for the exact completed
  session and recipe version; reopening did not permit a second deduction.

Responsive checks ran at 320/390/1440 px; the 390 px shopping and consumption
screenshots were inspected. No real account was used. DEV-07 is technically
complete on Windows; actual owner use remains separate. DEV-05's deferred
bottle test stays deferred. DEV-08 is the next planned feature stage.

### DEV-07 Installed Acceptance Prepared (Earlier)

`PantryAccept` checks the DEV-07 image label, the completed 40-migration
ledger and the paused tunnel before touching test data. It opens a fresh
browser and verifies the immutable marker on its synthetic login. It only
permits the scoped local app and Auth/REST requests needed for the journey.
`PantryCleanup` is a separate guarded recovery action for just the two
recorded, tagged synthetic accounts if an acceptance run is interrupted.

`node scripts/check-core-experience-browser.mjs --pantry-db-smoke` rehearsed
the shared installed journey, including exact fixture preparation and
cleanup, with disposable PostgreSQL, GoTrue and PostgREST. The successful run
applied 40 migrations, observed one browser login and 67 relayed browser
Auth/REST requests. All five journey checks passed, with zero page, fixture
or external-request errors. The final receipt matched the exact completed
session, recipe version and three portions. Both tagged accounts and their
dependent plans, diners, pantry and receipt rows were verified absent before
the disposable database was removed. The 320/390/1440 px checks passed and
the 390 px consumption dialog was inspected. This was not a probe of the
installed app or a real owner account. The 115 focused tests passed in a
sequential rerun after the browser isolated run ended. Windows launcher
syntax passed; the launcher was not invoked against the installed app.

At this checkpoint, the remaining steps were owner approval, fresh backup and
isolated restore, the guarded update and `PantryAccept` on the installed app.
DEV-06 was still installed. The old production, hosted test, real owner data
and paused public tunnel had not changed.

### DEV-07 Guarded Update Preparation (Earlier)

The source launcher now requires the explicit DEV-07 update and the exact
rehearsed encrypted archive. It checks the existing installation, unchanged
UI/origin, paused connector and retained original web image under the owned
operation lock. It refuses to silently apply the DEV-07 batch on a normal
update of the existing installation. The two exact migrations and their
ledger entries run in a single transaction; matching post-update markers and
anonymous PostgREST denials are required before the new web image replaces the
old one. The owned build flag is otherwise off or preserved from the already
installed DEV-07 image. See the [local runbook](owned-pantry-local-update.md).

The isolated PostgreSQL probe forced the second script to fail and verified
both scripts and ledger entries rolled back; it then applied the exact real
batch and passed the pantry and diner invariants. The 96 focused Vitest
checks, affected ESLint and four invalid PowerShell invocations passed. The
invocations were rejected before the launcher accessed the running app.

The exact-image rehearsal used the retained DEV-06 web image `0a4614b5d8d6`,
the synthetic DEV-07 image `fb4b0ce46b82`, 40 disposable migrations, three
browser GoTrue logins and 92 isolated Auth/REST requests. All 11 assertions
passed; cleanup passed with no page, fixture or external-request errors.
Replacement did not change the data or catalog digests. The previous app
refused the new plan with diner IDs without writing; editing a compatible
plan from a separate synthetic account left the first plan, diners, stock,
cooking session and receipt unchanged. The first run incorrectly expected
the old app to render the new plan; its timeout was not acceptance. This was
not an operational restore or a responsive screenshot run. The previous
app is an emergency fallback only before real use of DEV-07.

Next: prepare and rehearse the installed acceptance runner on disposable
data, then obtain approval for the fresh encrypted backup, exact isolated
restore and guarded install. DEV-06 is still running. No old production,
hosted test, public tunnel or owner data was changed.

### DEV-07 Full Isolated Acceptance (Earlier)

The browser run `node scripts/check-core-experience-browser.mjs --pantry-db`
used the synthetic `dist/core-pantry-runtime` artifact, 40 migrations, one
real disposable GoTrue login and 73 isolated Auth/REST requests. All five
checks passed and cleanup completed, with zero external or simulated AI
requests and no page or fixture errors. The 320/390/1440 px overflow checks
passed; the 390 and 1440 px consumption dialog captures were inspected.

- A 600 g tomato plan minus 400 g confirmed showed 200 g to buy after reload;
  unconfirmed stock brought the full need back. Neither planning nor shopping
  changed the inventory.
- An existing owner diner and their current food preference appeared after
  reload; the saved meal held only the diner ID, kept three portions and did
  not create an account. The isolated SQL checks rejected a peer diner or
  duplicate IDs, and accepted unrelated edits and removal of a now-stale ID.
- Completing Cook Mode or cancelling its separate review left 400 g and no
  receipt. Explicitly confirming 250 g used left 150 g, preserved the original
  confirmation time and incremented the revision exactly once. Reopening
  showed the receipt instead of a second confirmation.

Source commits `fb350a0` and `b19bb71` passed Quality and Database Safety.
The first full browser run timed out on the reload step; the single verified
client change and the successful rerun supersede it. The standalone SQL
suite passed and the two overlapping focused Vitest sets passed (104 and 28).

The read-only `node scripts/check-owned-planning-update.mjs --pantry` checks
the exact DEV-07 batch, prior checksums, catalog markers, rollback image and
tunnel state. See [the owned delivery runbook](owned-pantry-local-update.md).
The owned inspection confirmed the 38-migration prefix, only the two expected
pending migrations, a healthy HTTP loopback response and paused public
connector. The old image exists, but its DEV-07 retention tag did not verify.
The combined inspection did not verify the supervisor; the direct read-only
Windows status check subsequently reported a fresh, healthy supervisor with
all flags verified. The rerun from clean `33d0fb8` also verified the supervisor
and tunnel. The old exact image was then retained under the reported local
rollback tag; full image equality and the unchanged running container were
verified. Retention is not a rollback rehearsal. The 36 DEV-06/07 guard tests
passed. No legacy schema change was made.

At this checkpoint, the remaining steps were the guarded installer, exact
previous-image rehearsal and installed smoke journey. The local installation,
old production, hosted test and paused public tunnel were not changed.

### DEV-07 Pantry Editor And Shopping (Earlier)

The owned-only, default-off `VITE_PANTRY_ENABLED` build shows Skafferi under
Mer i koket and links it from the shopping list. Users can add, edit, confirm
and remove a stock item. Saving an edited amount without a new explicit
confirmation leaves it unconfirmed. The editor uses revision checks and
reloads to reconcile an unknown reply without automatically replaying the
write. Private stock stays in memory, is hidden offline or after a failed
read, and is not shown from a previous account. The shopping list still
shows the whole requirement when it cannot read the stock.

The successful browser run built the documented synthetic Kitchen artifact
with `VITE_PANTRY_ENABLED=true` and output `dist/core-pantry-runtime`, then ran
`node scripts/check-core-experience-browser.mjs --pantry-db`. It used 39
migrations, a synthetic login through real GoTrue and 32 isolated REST/Auth
requests. It verified saving 400 g with a confirmation date, a 600 g plan
that still proposed 200 g to buy after reload without changing stock, and
restoration of the full 600 g requirement when confirmation was removed.
320/390/1440 px captures passed overflow checks and were inspected. There
were no page, fixture, external or AI request errors; cleanup passed.
Earlier attempts caught a missing build allowlist key and an ambiguous unit
label; those are failed runs, not acceptance. Focused workspace/planner tests
(44) and the environment/workspace set (15) passed.

Next: attach existing owner diner choices to meals and show food preferences
without new accounts or sharing. Connect the separate confirmation review to
the exact saved completed cooking session, then extend the isolated journey
through the explicit deduction and its receipt. The current probe does not
cover household selection or consumption review. DEV-06 remains installed.
No installed app, old production, real account data or public tunnel changed.

### DEV-07 Pantry Foundation (Earlier)

The planner and pantry use one exact, normalized ingredient key and one base
unit per compatible dimension. Stock only contributes when its amount is known
and the owner confirmed it no more than seven elapsed days ago. This is an
inventory freshness rule, not a food safety or expiry claim. A future date,
an unknown/stale amount, another account, a similarly named ingredient, or a
different dimension cannot reduce a shopping quantity. Manual edits, hidden
and checked rows are left alone. The 600 g / 400 g / 200 g example passed.
Cook Mode suggestions use the actual portions and exact completed recipe
version. Neither suggestion changes the inventory.

The additive `20261123140000_kitchen_pantry.sql` migration adds private
inventory and an immutable receipt for each explicit completed-session
deduction. The database assigns confirmation times, checks the stock revision
and quantities, and keeps a previously confirmed timestamp on the remaining
stock. The scoped API checks owner, revision and the precise returned receipt
or rejects the acknowledgement. The privacy export includes both tables and
account erasure cascades them. A networkless disposable PostgreSQL run applied
the migration history and passed isolation, stale-stock rejection, atomic
failure, no deduction on session completion, exact retry, and erasure. This
was not a live JWT/browser or installed app run.

Next: build the Kitchen pantry editor and shopping annotations on the scoped
API. Add selection of existing owner diners and review their preferences
without accounts or sharing, then expose the separate explicit consumption
review after Cook Mode. Verify the complete sequence in an isolated browser
with real local Auth/REST before seeking installation approval. DEV-06 remains
the installed version; there was no local update, hosted test or old
production change. The public tunnel stays paused.

### DEV-06 Installed Local Acceptance (Earlier)

After separate owner approval on November 23, the clean `6ef582b` candidate
passed CI and the lock-protected preflight. The approved Update ran once.
Its 11:42 UTC report recorded 37 previously applied migrations, one new
`20261118200000_kitchen_week_plans.sql`, and healthy local application, Auth,
REST and Storage. The independent ledger read found 38, none pending. The
installed web image is `0a4614b5d8d6`; the exact previous image stayed pinned
as `winesnap-owned:planning-rollback-159aea19e2ed`.

The first installed browser probe found an old PostgREST schema cache: the
migrated table returned `PGRST205` through the local gateway. A local cache
notification, without a new migration, build or service restart, made the
table visible while the anonymous read still got 401/`42501`. The installer
now refreshes the cache only after migrations and checks the plan table's
anonymous denial before replacing the web service. Its focused tests passed
(95). This recovery did not rerun the installation.

At 11:55 UTC, installed Chromium acceptance passed a real plan save and
reload, 600 g from a 400 g two-serving recipe scaled to three servings, a
checked manual item that stayed checked, and Cook Mode using the exact saved
version and three servings. The 390 px capture passed. Both fixture accounts
and their dependent planning rows were verified absent. No real account was
changed, no external or AI request ran, and no page error was observed.
Ownership, conflicts, and offline/reconnect remain covered by the earlier
isolated probes. The owner has not supplied a separate human-use pass.

The original backup and isolated restore and rollback evidence below remain
valid. Old production and the abandoned hosted test were not touched, the
public connector stayed paused, and the bottle test remains deferred.

### DEV-06 Exact Fresh Backup Restored (Earlier)

The separately approved one-time retry succeeded on November 23. The backend
backup verified Auth hashes, Storage bytes, encryption roundtrip and normal
service resume. Only its exact new archive, `owned-20261123-095116903.dpapi`,
was restored, with separate disposable services and no connection to the
running source database. At 09:53 UTC all 75 tables, rows and share IDs,
Auth hashes and identities, grants/policies/functions and one stored image
matched. Real JWT owner isolation and synthetic clone login/wrong-password
checks passed; temporary resources were cleaned up. The running app returned
HTTP 200 afterwards. Cross-device recovery was not tested.

The prepared `PlanningAccept` browser journey also passed separately via
`check-core-experience-browser.mjs --planning-db-smoke`: 38 disposable
migrations, real synthetic-account login and REST, explicit save and reload,
scaled shopping quantities and retained check state, and a running Cook Mode
session with the exact recipe version and portions. Zero external/provider
requests, page or fixture errors; isolated cleanup passed. This was a
candidate-only rehearsal, not installed acceptance.

This maintenance approval was only for backup and isolated recovery. Do not
apply the pending planning migration or run acceptance on the installed app
until the separate local update is approved. Before that update verify the
clean candidate's CI, exact rollback image, verified archive and current
37-to-38 ledger plan again. No old production, hosted test or public tunnel
operation; the owner bottle test stays deferred.

Use the opt-in `Update -RequirePlanningMigration` in the runbook once approved.
It now rechecks the running owned installation and exact rollback tag under
the operation lock, requires 37 validated migrations and only the plan pending,
and checks the same history again just before SQL. It records the applied
migration by name, rejects provisioning or overrides and refuses an already
applied migration. The guard is prepared, not run on the installed app.

The direct Windows supervisor check was healthy, but the advisory preflight's
20-second subprocess deadline could expire before it returned. The read-only
supervisor check now has a bounded 45-second deadline and still fails closed
on missing or invalid results. All 64 focused tests passed, and the combined
local preflight then confirmed the supervisor, retained backup and rollback
image, paused tunnel, and exactly one pending migration without installing it.

### DEV-06 First Approved Backup Attempt (Earlier)

The November 23 approved backup-and-rehearsal window did not authorize
installation. Fresh read-only preflight matched the 37 applied migrations
and their checksums, one pending planning migration, loopback health,
and the paused public tunnel. The separate supervisor check was healthy
and the owned viewer was closed. Retained
`winesnap-owned:planning-rollback-159aea19e2ed` verified the exact rehearsed
image ID. No running container was changed by retaining that tag.

The manual Backup call at 09:42 UTC returned `operation_already_running`
before acquiring the lock, opening the credential store or pausing
services. The later diagnostic observed an owned supervisor wrapper holding
the lock; it did not identify the earlier holder. No one was interrupted.
No new archive was made, no restore invoked and no automatic retry started.

The opt-in `Backup -WaitForBackupLock` now waits up to 120 seconds before a
single manual acquisition. It does not retry the backup after any failure
and does not change scheduled operations. PowerShell parsing and a separate
synthetic lock timeout/handoff passed, as did all 38 focused unit tests.
The later approved retry and its exact archive rehearsal are recorded above.

### DEV-06 Exact Isolated Web Rollback (Earlier)

The candidate fixture runtime (`cec66f296d2a`, app source at `9d259a1`)
and the exact image still serving the owned app (`159aea19e2ed`) ran in
successive disposable, networkless web containers. The browser verified its
deny proxy on both loopback hostnames before navigation, then received only
disposable web, GoTrue and PostgREST responses. This was an actual container
replacement and browser run, not a source rebuild of the old image.

All five checks passed. The candidate saved the owner's fixture plan with
the chosen recipe revision, servings and a manual purchase. Two saved plans,
recipe versions, the 38-migration ledger, access policies and schema matched
immediately after the replacement. On the exact prior image, a fresh browser
context signed in and started Cook Mode on an existing recipe. The two plans,
recipes, ledger and schema still matched afterward. Auth sequence counters
advanced only during normal use; the sequence definitions also matched.
The installed web container and image were unchanged; no real account data
or external browser requests were used. The disposable browser, containers
and network were cleaned up. The synthetic candidate image can be reused.
The 62 focused unit tests also passed.

The current backup handoff follows this isolated proof. Do not return the
owner to the older privacy export after real week-plan rows exist. See
[the local runbook](owned-planning-local-update.md).

### DEV-06 Local Update Preparation (Earlier)

[The local update runbook](owned-planning-local-update.md) separates the
installed check, the exact encrypted backup/restore window, the additive
installation and web-only versus data recovery. The new read-only command
`node scripts/check-owned-planning-update.mjs` does not load credentials, run
the installer or query owner data. It checks the exact owned services,
installation identity, migration names/checksums and the planner's schema
markers, loopback health and the current rollback image identity. A completed
report does not authorize an update.

The November 19 owned inspection matched the 37 installed checksums and
found exactly one pending migration, `20261118200000_kitchen_week_plans.sql`.
The application answered locally, the current web image was available,
and its new retention tag was not verified. Existing backup/rehearsal reports
did not prove a current exact pair. The existing supervisor separately
reported healthy. The private ingress and the paused public connector are
separate controls; neither was changed.
All 97 focused tests passed, including wrong installation, altered
checksums, non-prefix history and mismatched planner schema markers.

The older web image can be a fallback only after a rehearsed web replacement.
It does not export week plans, so if real plan rows already exist, use a forward
repair or a fallback with the updated export. The rollback must not remove
additive schema or restore over newer data without separate approval.
The later exact-image rehearsal records web recovery separately from the
real backup/restore and local delivery gates. DEV-05's owner bottle test
remains deferred.

### DEV-06 Disposable Backend Acceptance (Earlier)

`node scripts/check-core-experience-browser.mjs --planning-db` uses the
same `dist/core-planning-runtime` frontend artifact as `--planning`. It uses
locally present, pinned images and a fresh labelled Docker network with no
public ports or permanent volumes. A narrow browser relay supplies genuine
GoTrue responses and PostgREST reads/writes using only generated fixture
accounts. The build-time loopback API marker is never contacted; the relay
uses the dedicated internal containers. No installed backend or credentials
are used. Only test counters and bounded diagnostics enter the report.

The November 19 browser run applied 38 migrations and verified real login,
explicit save, reload after a recipe revision change, competing writes,
exact-version Cook Mode, peer/anonymous isolation and a delayed owner read
during an account switch. The real privacy export handler returned the owner's
weekly plan without the peer plan. A missing pinned version never substituted a
newer one, and manual items stayed visible. Pending erasure hid the owner's
plan; Auth removal cascaded only that owner's rows. The existing mocked
browser mode passed all 11 checks independently, and 60 focused Vitest tests
passed.

The first restore attempt matched relation row counts and digests, but the
columns/grants catalog digests differed with a differently named target
database. The owned manifest includes the catalog names. The corrected check
pauses only disposable writers, restores a custom PostgreSQL dump and
password-free role definitions to a separate networkless, empty cluster using
the original database name. The unchanged full relation and catalog manifests
matched across 76 relations, including both fixture plans and access rules.
All seven real-backend checks passed. The isolated containers, network and
browser closed successfully; no external browser requests were observed.

Do not confuse this with restoring the owner's installed data, restoring image
files, or recovery on a different PC. DEV-05's owner bottle test is still
deferred. No installation, old production, hosted test or public tunnel changes.
The later local update preparation handoff keeps this verification separate
from checks of the actual installation and any real backup or delivery.

### DEV-06 Weekly Planner And Shopping UI (Earlier)

Veckoplan is available under Mer i koket in the existing opt-in Kitchen route.
The Monday-Sunday calendar records a meal slot, immutable owned recipe version
and servings. The list scales and combines compatible amounts, keeps unknown
amounts explicit, and supports manual purchases, check-off, hiding and recipe
quantity overrides. Changing meal inputs invalidates edits with a different
ingredient basis. Cook Mode can start from the saved plan with the exact recipe
and portions only when the normal Kitchen guard permits a new session.

Plan and list share an explicit save. Offline edits stay in memory in the open
Kitchen workspace; neither an offline database nor a queued reconnect write
was introduced. Week changes are locked while a draft or unresolved save exists.
On a revision conflict the user can read and inspect the saved plan and then
adopt it or keep the draft for a new explicit save. After an uncertain response,
an exact receipt can confirm the original operation without replaying it.

The isolated `--planning` Chromium scenario uses a fake account and intercepted
responses. It covers explicit save and reload after a recipe revision change,
calculated amounts, shopping edits, offline/reconnect, a competing save, a
lost save acknowledgement, an existing paused session and exact-version Cook
Mode. It captures plan/list layouts at 320, 390 and 1440 px with 125% text.
For reproduction, use the documented synthetic Kitchen Docker artifact flags
with output `dist/core-planning-runtime`, then run
`node scripts/check-core-experience-browser.mjs --planning`.
All 111 focused Kitchen/planning tests passed. Quality and Database Safety
passed on the `9973f77` PR build. This is not installed or live-provider
evidence.

The later handoff records the real disposable PostgREST and database recovery
work separately from the mocked browser evidence.

### DEV-06 Private Week Plan Persistence (Earlier)

Adds one private row per account and Monday week through the additive
`20261118200000_kitchen_week_plans.sql` migration. Read RLS uses the existing
active-account Kitchen gate. Authenticated clients cannot insert, update or
delete directly. The save RPC derives the owner from Auth, checks bounded
plan/list structure and exact owned recipe version IDs, and changes only a
matching revision. A retry of the last exact request returns its receipt
without a new revision; a different or stale request is rejected instead of
overwriting. The API verifies owner/week/revision/request/document and
discards results after an account switch. Lookup requests only the pinned
versions; missing versions still do not fall back to newer recipes.

The owner export includes the new table even if the Kitchen UI is disabled.
The normal pending-erasure gate hides rows, and deleting the exact Auth owner
cascades their plans. The owned backup already uses full `pg_dump` and a
dynamic relation manifest; no hosted snapshot or backup allowlist was changed.
A fresh owner backup/restore including the new schema still needs actual
installed acceptance.

Three focused API, domain and privacy files passed all 33 tests. The synthetic
Database Safety suite has dedicated cases for disabled/anonymous/peer access,
stale saves and exact retries, out-of-week and malformed data, foreign/missing
versions, pinned older revisions, and owner-only erasure. CI result and local
installation are separate; no migration was applied to an existing app or
database in this work.

The initial synthetic migration at `023e50f` failed with a PL/pgSQL syntax
error in a nested numeric validation expression. The corrected `2869e67`
passed Quality and Database Safety on push and PR. Synthetic PostgreSQL 17
applied all 38 migrations, passed 14 existing invariant files and the new
week-plan acceptance, and preserved the legacy image/share fixture. Quality
passed main/AI-worker typecheck, lint, 178 test files (2,005 passed, one existing
skip), the synthetic build/runtime, client budget and required audits. This
does not verify installed PostgREST, real-user data, offline behavior or a new
owner backup/restore.

The later planner handoff records UI and synthetic browser verification
separately from this persistence evidence.

### DEV-06 Week Plan Foundation (Earlier)

The owner asked to continue without the pending bottle test. That owner test
is deferred, not passed or silently automated. DEV-05 stays open, and work
starts on DEV-06 without changing the installed or public app.

The source model in `src/features/planning/domain.ts` validates civil dates,
Monday weeks, meal slots, servings, exact recipe version IDs and shopping
edits. Ingredient projection uses the existing recipe schema, portion scaling
and unit conversions. It merges compatible units and the same normalized name
only, keeps unspecified recipe amounts separate from the known subtotal, and
does not guess substitutions or weight/volume conversions. Recipes missing
their exact owned version block the complete shopping projection; newer or
foreign versions cannot stand in. That client-side check is not server RLS.
Manual items round-trip independently. Generated checkmarks, exclusions and
adjustments are honored only when the contributing dates, meal slots,
versions, portions and quantities still match.
Two focused planning/kitchen domain files passed all 25 tests, including civil
date edges, validation, exact-version isolation, mixed units, unknown amounts
and the manual/edit round trip. This is pure source logic, not a database or
browser acceptance run.
Quality and Database Safety at `e869e8f` passed on push and PR: 177 test
files, 1,992 passed and one existing skip. Typecheck, lint, synthetic Node
build/runtime, client budget and the required npm audits ran. No deployment
or local installation ran; the existing public-release check remains in place.

Next: add owner-scoped persistence with revision checks and exact owned-version
validation, plus relevant export/deletion and backup coverage. Then add the
Kitchen planner and editable list, including explicit recovery on conflicts
and starts of Cook Mode pinned to the planned version/servings. Complete
offline/reconnect and separate ownership/browser checks before any installed
acceptance. No planner data is stored or rendered in the app yet.

### DEV-05 Installed Core Journeys (November 18, Earlier)

#### Dependency Audit Scope

The root lock resolves a single `picomatch@4.0.7` entry, not marked dev-only.
Vite, TanStack Start's build plugin, tinyglobby and unplugin declare it;
fdir declares it as a peer. Vitest also declares it in the development tree.
The [upstream advisory](https://github.com/advisories/GHSA-fc5q-39xc-vjpf)
still listed no patched version on November 18.

The exact running, loopback-only owned web container was inspected read-only,
without reading its environment, storage or request data. The Docker runtime
stage copies the generated artifact rather than source `node_modules`; the
inventory covered 277 JavaScript files and three package manifests in the
runtime directories. It found zero separate picomatch entries, manifest
references, explicit code references or selected implementation markers.
There were no source maps. This is evidence about the inspected artifact, not
proof that transformed bundled code is absent or no runtime path is affected.
Neither a local install change nor a release exception follows from the scan.

Quality CI now runs its unchanged audits after normal code/build checks.
Each audit runs when its own install succeeded and the job was not cancelled,
including when a preceding check failed. Both commands and their high
severity threshold remain required in the same Quality job; neither permits
failure. This lets the other checks report independently without changing
dependencies, branch protection or release policy. Unpatched dependency
findings reported at the required severity still fail Quality.

Verification for `2a2e7f2`: Quality and Database Safety finished green on
push and PR. The push job ran main/AI-worker typecheck, lint, 176 test files
(1,984 passed, one existing skip), the synthetic Node build/runtime, client
budget and Chef build. The no-operator public-release check also passed by
keeping release blocked. Both explicit npm audits ran and reported no
findings, unlike the earlier app-audit run. The lockfile was unchanged and
the GitHub advisory still reported the package as affected with no fixed
version. Retain the known advisory as an unresolved release review item;
the latest audit output is not evidence of remediation.

The local backend health endpoint answered 200 on the loopback port. The
owner viewer was closed when checked and was not restarted. No assisted
or actual owner usage pass is recorded. The next step is still opening
WineSnap lokalt from the existing shortcut and confirming the real
scan/review/save/reopen flow.

#### Same-Document Account Diagnosis (Afternoon)

The focused installed probe now records fixed per-phase counts for browser
request starts, successful/other response headers, completions and failures
on the original synthetic memory tab. The existing guard records only
fixture counters. No credentials, identifiers, payloads, dynamic URLs or
network error text are copied into the report. Listeners are removed on
teardown. The timeout, no-reload proof, fixture authorization and production
boundaries are unchanged.

- 15:06:07 UTC: the original tab completed one Auth read after the switch and
  the guard authenticated five peer kitchen reads from that tab. No Chef
  access or memory-data request started. The failure capture showed kitchen
  startup still loading. The expected same-document peer view/late-reply
  assertion did not complete; both fixtures were cleaned up.
- 15:14:54 UTC: the expanded trace observed Auth complete, then one
  `kitchen_access` POST fail without a response in the original tab. No
  recipe/session/food-memory reads followed in that tab. The authorization
  gate's normal read-only purpose is unchanged. Both exact fixture accounts
  were cleaned up, and the main proof remains incomplete.

The new passive meal-guard counters distinguish access seen, fixture identity
verified, fallback invoked successfully, and guard error for the memory
tab. Only the existing routing decisions apply. The distinction between
forwarding by the guard and completion by the browser matters: an Auth
success does not establish that kitchen startup reached Matminne.

- 15:22:37 UTC: all 19 focused installed checks passed with the same timeout
  and proof. The memory document stayed mounted through normal fixture logout
  and peer sign-in. Both observed kitchen access calls were verified and
  forwarded by the meal guard with zero guard errors. The post-switch Auth,
  kitchen reads, Chef access, food signals, memory state and feedback all
  finished successfully on the original memory page. The peer view rendered
  (not withheld); two verified peer memory reads preceded the held reply's
  release. The old preference and notices stayed absent. Family and meal
  replies also passed the mounted-document switch, without withheld panels.
  Explicit private table probes and fixture cache/logout isolation passed.
  Both exact accounts were removed. Zero page errors, blocked AI/external
  requests or real account changes.

This is a successful targeted repeat on the unchanged installed build
`f9bb532`, not a successful rerun of the full browser suite and not an
application fix. The earlier failures remain intermittent evidence; no cause
or reproducible runtime defect has been established. The 154 focused script
tests and scoped lint passed. Preserve the instrumentation and only
investigate further with this focused probe if another timeout matters for
owner use. The first pending real usage pass is still scan/review/save/reopen.
The dependency audit is unchanged and no fixed upstream version was listed
on recheck. Do not bypass it.

#### Installed Journey Baseline (Morning)

The owned app remains on `f9bb532`. Before testing, the existing owner viewer
was ready, authenticated and active with a fresh heartbeat, loopback-only and
internet paused. All new probes use separate browser contexts and disposable
fixtures; they do not use the real account or repeat paid AI cases.

- `PilotDemoAccept` passed all five browser checks at 06:36:22 UTC, including
  image selection/review/save/reopen, Chef draft review/save/reload, a Cook Mode
  timer after reload and a wine round trip, an attributed sommelier example,
  and memory correction/forgetting followed by logout/cache erasure. Normal
  local Auth/RLS and real fixture writes were used. All AI replies were local
  examples. The existing, pinned non-OneDrive WebP was used, and the reopened
  private image was byte-identical. This run used the demo's guarded canonical
  upload fallback, not a test of the physical camera or label accuracy.
  Exact fixture cleanup passed. The fixture home layout was inspected at
  1280 px and 390 px.
- `Offline` passed all ten browser checks at 06:38:25 UTC. Offline edits did
  not reach the server; step, portions, checked ingredient and timer survived
  offline reload. The private cellar was not cached, while the kitchen could
  resume. Reconnect synchronized one revision, including a separate recovery
  without an online event. Both explicit conflict choices worked. Logout
  removed the private offline copy. Network requests remained blocked after
  offline reload even when Chromium reported an online navigator. The 390 px
  offline view was inspected, the
  1440 px reconnected layout had no horizontal overflow, and there were zero
  blocked AI requests, external requests or page errors. Fixture cleanup passed.
- The full `PilotAccept` at 06:48:03 UTC recorded 91 passing checks, including
  both food/wine directions, five viewport widths, affected recovery, lost
  writes, real revision conflicts and same-view chat invalidation. It timed
  out in the memory account-switch phase. Eight AI requests and one price
  request used test replies, not live providers or catalog. Both exact tagged
  accounts were removed, with zero page errors or blocked AI/external requests.
  This is not a full pass, and the post-switch checks were not reached.

Added `PilotAccept -AccountIsolationOnly` to reuse the same meal setup, strict
tag/JWT guards, real UI account switch and cleanup without rerunning the first
parts of the full suite. It is mutually exclusive with other scopes, cannot
run live journeys, and writes separate ignored evidence under
`dist/owned-pilot-account`. The memory probe records whether it was opening
the view, awaiting input, submitting, awaiting a held reply, or verifying
the peer; a failure capture shows the actual synthetic memory tab before
teardown. No application behavior or installed build changed.

The earlier focused run at 06:57:28 UTC passed 15 checks, including a real fixture
logout that hid private home state before peer sign-in. It committed the
synthetic memory write and reached peer verification, but the original memory
tab stayed on its loading state while the old reply was held. The fixture
capture shows no prior-account content, but no successful peer-memory read
or post-release assertion is claimed. Both accounts were cleaned up. This
does not establish whether application loading or the multi-tab harness
caused the timeout. See the afternoon checks above for the targeted
investigation and later complete run. Do not reload away the held-reply proof
or repeat the entire sweep merely to locate the timeout.

The test-tool change `683b50d` passed 56 focused tests, scoped lint, format and
PowerShell syntax checks. GitHub Quality stopped at the existing dependency
audit on push and PR, before the remaining quality steps: the unchanged lock
contains `picomatch@4.0.7`, affected by
[GHSA-fc5q-39xc-vjpf](https://github.com/advisories/GHSA-fc5q-39xc-vjpf).
The advisory listed no patched version on November 18. Do not force framework
downgrades or weaken the audit. Confirm resolved dependency/runtime scope and
adopt a compatible upstream fix when available; do not treat this as a green
release gate or proof of runtime exploitability.

The verified current-schema backup/isolated restore from November 17 still
applies; no schema or installed version changed during these probes. DEV-05
remains Pagar. The existing real viewer was still ready/authenticated at
07:03:27 UTC, without restarting it. No actual owner usage pass is recorded;
the first one is scan, review, save and reopen the picture. Do not move to
DEV-06 on automated evidence alone. Old production, hosted test and the
paused tunnel were untouched.

### DEV-04 Installed And DEV-05 Handoff (November 17, Earlier)

After observing normal viewer closure, fresh actual-owner Check and scoped
probe logout passed at 21:19:55 UTC. The first Backup requests encountered the
operation lock; no holder was stopped and the lock was not changed. The bounded
wait/retry produced encrypted backup `owned-20261117-212540616.dpapi` with a
verified encryption round trip at 21:25:41 UTC. Isolated same-PC restore and
cleanup passed at 21:29:22 UTC: 75 tables, one image, Auth hashes/identities,
grants/policies/functions, rows/share IDs and real-JWT owner isolation matched.
This is not second-PC recovery.

Update from clean `f9bb532` passed at 21:39:49 UTC; Quality and Database Safety
were green on push and PR for that exact source. All 37 existing migrations
matched, none ran. Dark-v1, the retained origin label and loopback-only ports
remain. Seven anonymous probes on the installed app (six wine routes and Chef)
returned 401/no-store and no private AI metrics. The authenticated installed
Features suite passed all 11 checks at 21:42:27 UTC with exact two-account
cleanup. It exercised private cellar/notes/wishlist, sharing revocation, recipe
versions, Cook Mode, memory, household scope and the provider-free Chef safety
path. No new live AI call was made. These checks do not replace the November 16
source live cohort, a new full browser sweep or qualitative human review.

Fresh after-update actual-owner Check verified the owner session and performed
scoped probe logout at 21:50:32 UTC, with zero blocked external or AI requests.
The validated existing WineSnap lokalt shortcut was launched once for the owner.
Run `d2984091-ec18-47a7-9036-627490d812a2` reached ready/authenticated with the
viewer and operator active; its authenticated heartbeat advanced to 21:54:08
UTC, internet paused, zero blocked external or AI requests. The read-only
supervisor check at 21:53:50 UTC was fully healthy.

Technical DEV-04 is complete. DEV-05 now takes the next unobserved real owner
usage pass, starting with label-to-saved-wine/image; report blockers separately
from automated evidence. No actual owner pass is claimed. No old production,
hosted test, tunnel, password, model or provider configuration was changed.

### DEV-04 Live Acceptance And Installation Handoff (November 16, Earlier)

Source `606f712` passed all eight bounded native-provider scenarios at
17:06:59 UTC, against the real owned local Auth/RLS backend with two exact tagged
synthetic accounts. Each case made exactly one provider attempt, returned HTTP
200 and passed its fixed content/state gates. Selected and returned model names
matched: `gpt-6.1-sol` for two label cases and `gemini-3.8-flash` for six culinary/
wine cases. No model, key, quota, configuration or real account was changed.
Both disposable accounts and their dependent records were removed; exact absence
checks passed. Owner content and original photos were not sent to providers.

| Case | Observed gate | Provider elapsed |
| --- | --- | --- |
| LIVE-01 | Synthetic label producer, transcription and split 2023 vintage | 12,772 ms |
| LIVE-02 | Blank image retains unknown identity fields | 5,704 ms |
| LIVE-03 | Two-serving, <=20-minute tomato draft without confirmed disliked mushrooms | 5,168 ms |
| LIVE-04 | Selected-version adaptation retains the same culinary constraints | 4,629 ms |
| LIVE-05 | Active step/scaled 800 g tomato answer; session state unchanged | 2,116 ms |
| LIVE-06 | Missing vintage/current price remain unknown | 1,960 ms |
| LIVE-07 | Nonempty verified catalog identities and HTTPS sources; no invented price field | 5,431 ms |
| LIVE-08 | Contradictory feedback creates no new confirmed preference; any candidates stay pending/source-quoted | 2,776 ms |

These are current **source handler** checks, not installed browser journeys,
free-form semantic/human review, original-photo accuracy or medical certification.
The report explicitly keeps those verification flags false. Successful paid
scenarios must not be replayed for unrelated UI or installation work. The local
ignored metadata report is `dist/ai-quality-live/report.json`; a repeated wrapper
invocation retains attempted cases, not fresh provider evidence.

The initial run at 16:55:43 UTC failed before any provider attempt. Its fixture
cleanup passed. The test mistakenly required response data from a no-body wine
update and would also have rejected a void memory RPC. The correction requests
the exact updated wine ID, accepts the memory RPC's successful void response and
verifies its confirmed fixture signal through normal RLS. Fixed preflight-stage
labels now identify a failed preparation step without exposing database errors.
This failure is not counted as a pass or an additional model attempt.

Source/full CI at `606f712` is green for Quality and Database Safety on push and
PR: 176 files, 1,980 passing tests and one existing platform skip. Main and strict
live-worker typechecks, lint (two existing Chef warnings), security, synthetic
Node build/runtime and client budget passed. Earlier `d7be766` CI passed 1,979
tests; the extra safe-stage boundary test accounts for the difference. The six
focused cohort-contract tests, worker typecheck and formatting also passed locally.

At 17:02:39 UTC read-only Status still observed the same owner viewer
`5f469d75-212d-4305-a737-93f24c6fc54f` ready/authenticated/operator-active with a
fresh heartbeat. The installed app remains `b7dc0b2`; these new AI changes have
**not** been installed over its open window. The owner was asked once to save and
close it safely; no closure has yet been confirmed. DEV-04 remains Pagar.
The final read-only supervisor check at 17:10:13 UTC was fully healthy with a
fresh heartbeat; no restart, security/configuration or tunnel action was taken.

Next concrete action: after observed safe closure, use the existing private
wrappers for fresh owner Check/scoped logout, encrypted backup and isolated
same-PC restore, then Update and affected installed acceptance. Reopen the real
owner viewer through the validated existing shortcut and verify its advancing
authenticated heartbeat. Do not repeat these eight paid cases, force-close the
viewer, activate the tunnel or touch old production/hosted test. Free-form quality
and three actual owner usage passes remain separately labelled work in DEV-04/05.

### DEV-04 Action Measurements And Live Preparation (November 16, Earlier)

Read-only Status verified the same real-owner viewer ready/authenticated with a
fresh heartbeat on November 16. It stays open: no Update, password, provider/model,
tunnel or old-production/hosted-test action is approved or performed here. Existing
approved provider slots are present; no credential is created, written or logged.

Optional shared provider observation now records only fixed public model names,
known token counts (missing remains null), bounded elapsed time, actual transport
attempts, provider status and controlled outcomes. A bounded in-memory response
clone leaves the caller's response unread; failed, slow, large or malformed usage
inspection cannot replay or fail the business operation. No observer means no
extra body work. Original retry destinations, budgets and deadlines are retained.
Owned-only wine API and Chef adapters expose projected per-action metadata through
the private no-store response header `X-WineSnap-AI-Metrics`, separating provider
HTTP status from final route status. Cached/quota/safety results do not pretend to
make fresh provider calls. No content, photo, ID, memory or health value is added
to measurements, logs or conversation data. There is no telemetry collector.

Sommelier `computedTaste` previously forwarded the whole row, including its
internal account ID and timestamps. It now projects the existing taste fields
only. Focused privacy tests retain taste evidence and reject metadata expansion.
These are source changes, not yet installed into the open owner viewer.

The new manual `test-owned-ai-quality.ps1` uses existing protected owned stores,
a parent-bound process and private stdin. It invokes current handler factories
against the real owned backend with two exact immutable-tagged synthetic fixtures,
not a browser session or prototype. Eight fixed scenarios have one native
provider attempt each, no retries/fallback/model change. A validated content-free
checkpoint is written before a possibly billable send; previously attempted
cases are never silently replayed. Private dedicated fixture manifests allow
exact tagged cleanup after interruption. A normal fixture edit/correction/reset
uses existing RLS/RPC contracts. No raw output or prompt is retained in reports.
Synthetic label/blank PNGs exist only in memory; no real owner image is uploaded.
Shared owner-state/timer data is not used. Live execution was pending at this
preparation checkpoint; see the current results above.

Preparation evidence: four focused files/152 tests passed; the two quality/privacy
contract files passed eleven tests. Main typecheck and the dedicated strict
live-worker typecheck passed; the latter is now also in CI. Initial worker type
errors were corrected, not waived. Full lint passed with the two existing Chef
warnings. Final frozen-source/full CI and live-cohort execution remain required.
DEV-04 remains Pagar; synthetic and provider checks are not human or semantic
quality certification. Next: commit/final CI, then the bounded existing-key cohort,
verify cleanup, record real outcomes and preserve the owner viewer.

### Installed Recovery Acceptance (November 15, Earlier Installed Checkpoint)

Update from clean `b7dc0b2` completed at 19:37:20 UTC, retaining dark-v1,
public-origin labels, loopback-only ports and disabled tunnel/recovery. All 37
migrations matched; none ran. Before Update, fresh actual-owner Check/scoped
logout passed at 19:35:01 UTC. Encrypted backup
`owned-20261115-193549057.dpapi` passed encryption round trip and an isolated
75-table/one-image same-PC restore at 19:36:23 UTC, including Auth, permissions,
functions, rows/share IDs and real-JWT isolation, with cleanup. Not second-PC
recovery. No provider, password, old production or hosted-test change occurred.

The final focused installed recovery run passed at 20:43:07 UTC. Its scope is
explicitly `kitchen-recovery-only`: one scenario plus its 390px layout capture,
not the full 95-case suite. It used normal UI login to one exact tagged synthetic
account. A server Auth check verified its immutable fixture tag; all guarded
requests then had to carry that same authorization/apikey and normal server RLS.
Five scoped table reads, two argument-free read-only `kitchen_access` checks and
one normal other-tab session write were observed. The original document's stale
edit was rejected; explicit read recovered without a reload or extra write.
The HTML handle remained attached and unrelated search text remained intact.
No direct IDB seed or browser-session injection was used. All fixture/page errors,
blocked business writes, unexpected AI and external requests were zero. Extra
document teardown and exact fixture cleanup passed. The recovered 390px image
was inspected. The 91 isolated source checks retain the wider UI/fault/125% text
coverage; the prior 94 installed checks remain separate earlier evidence.

Failed full/focused runs remain failures. Two interrupted focused artifacts and
the full timeout artifact are retained separately. Exact cleanup after the second
interruption passed at 20:35:14 UTC. Moving the gate into the already-installed
context handler avoided dynamic interception changes. The now-diagnostic run
then found the concrete guard error: it wrongly classified read-only
`kitchen_access` POSTs as business writes (four fixture errors, zero writes).
That failed run cleaned up at 20:38:01 UTC and is retained. The existing SQL
function is STABLE/SELECT-only; only its exact no-argument RPC is now admitted,
still with the verified fixture JWT. Arbitrary access arguments and all other
writes remain rejected. Seventeen helper-boundary tests passed after this fix.
No operation lock was deleted, no unrelated process stopped and no real viewer
was closed. Earlier broad local type/lint attempts were interrupted under load;
full CI passed through `f11f42b`, but must also cover these final helper changes.

Fresh actual-owner Check passed at 20:47:28 UTC, with server verification at
20:47:05 UTC, scoped probe logout, zero blocked requests and internet paused.
The verified existing local Start-menu shortcut was launched once. Its new run
`5f469d75-212d-4305-a737-93f24c6fc54f` was starting_backend at 20:48:44 UTC, then
ready/authenticated/viewerRunning/operatorActive with a fresh verified heartbeat
at 20:50:53 UTC. Internet remains paused and blocked requests are zero. Duplicate
Open focused the existing viewer, not a second grant/window. Read-only supervisor
health was fully healthy at 20:51:54 UTC. Preserve/reuse this viewer; never
force-close it or reinstall for documentation changes.

DEV-03 is technically complete based on the affected 91 source browser checks,
successful installed focused recovery/cleanup, previous wider 94 installed
checks and fresh actual-owner Check. This is layered evidence, not a new full
95-case pass or human acceptance. These remain explicitly separate for DEV-05.
No new core redesign or further DEV-03 expansion is needed on continuation.

Final helper source `1444528` passed full Quality/Database Safety on push and PR:
173 test files, 1,943 passing tests and one existing platform skip. Typecheck,
lint (two existing Chef warnings), security, synthetic Node build/runtime and
client budget passed. CI still enforces the separate public-release block.

Current handoff: preserve/reuse the ready owner viewer. Do not repeat paid calls
or reinstall the app for helper/docs-only changes. DEV-04 is Pagar
with 33 fixed quality cases
(26 production-validator and seven Chef-handler cases); see [AI quality](ai-quality.md).
Actual live-provider quality, common per-action usage/error visibility and
DEV-05 human usage remain unverified, not completed by these checks.

### DEV-03 Explicit Read Recovery (November 15, Earlier Source Stage)

The last bounded core fix replaces whole-document reload with an explicit read.
A genuine local CAS conflict blocks further stale writes until the user reads a
newer validated same-owner snapshot. That snapshot is adopted unchanged: no IDB
put/rebase, TTL extension, server mutation, AI call or replay of its pending
attempt. Offline recovery is allowed only through the existing validated cache.
Ordinary server-read retry refreshes in place, retaining the mounted workspace;
actual server revision conflicts retain their existing explicit choices.
Failed recovery retains the old view/error and can be retried. Owner/generation
guards discard late reads after account change or unmount; overlapping recovery
is blocked. The unrelated search text and HTML document survive recovery.

Source evidence: four focused files/53 tests passed; full local Vitest passed
172 files/1,903 tests. Typecheck and lint passed (two existing Chef warnings).
All 91 isolated source kitchen browser checks passed, retaining the previous 89:
520 simulated reads, eleven simulated RPC writes and one explicit synthetic IDB
seed; no real backend/AI, forbidden calls, fixture errors or page errors. The
recovery itself made no write. Read-fault and explicit recovery cases retained
search state, the exact pending attempt, cache age and paused timer. The 390px
recovered Cook screenshot was inspected. All 339 artifact tar entries/ancestors
were verified local/non-reparse and previous evidence was preserved. One initial
extraction failed before switching artifacts (missing destination); the old-artifact
browser process was interrupted and is not accepted evidence. Fresh extraction
and the full successful run followed.

The installed regression is extended with a real two-document startup conflict
using only the tagged fixture's normal Auth/RLS, without IDB seeds or injected
sessions. It verifies each read's user with the local Auth endpoint and blocks
writes/AI; its execution remains pending. Read-only owner Status at 19:25:26 UTC
showed the previously opened viewer now closed normally with no active operator.
Next: clean commit/CI, owner Check, backup/restore, Update and extended PilotAccept.
DEV-03 is not yet marked complete; DEV-04 implementation follows acceptance.

### DEV-04 First Quality Set (November 15)

The bounded next milestone is documented in [AI quality](ai-quality.md), mapped
to existing label rules, Chef/context, Food Memory, catalog/scoring and quota/
usage code. No provider/model, credential or deployed application change is made.
The deterministic CLI runs 26 fixed synthetic production-validator cases, emits
only case metadata and rejects implicit/live modes. Its 27 tests passed; a direct
CLI run passed all 26 gates with zero provider calls and explicit false flags for
semantic answer quality and medical-safety certification. Seven new Chef-handler
quality cases cover pinned/scaled active steps, stale context and complete versus
invalid generation/adaptation. All 33 Chef-handler tests passed after correcting
a test-only unbound Web Crypto callback; the first failed run is not accepted.
The new test was moved into the configured src test glob after an initial
no-tests-found invocation; that invocation is not test evidence.

The first new installed recovery probe failed at the expected local-conflict
assertion, with fixture cleanup confirmed and no external/page errors. Screenshot
showed pending sync rather than the intended CAS conflict; the initial report
lacked per-probe counters. CORS preflights are now admitted, diagnostics retained
on failure, and the probe creates one bounded normal tagged-fixture edit in the
other document before testing read-only recovery. No injected session/IDB seed
or actual-owner edit is used. Its failed artifact was preserved separately.
The full installed rerun is in progress, not a pass. Local broad type/lint checks
for this follow-up were interrupted under resource pressure; full CI is required.
Full Quality/Database Safety subsequently passed for `b491512` on push and PR:
173 test files, 1,936 passing tests and one existing platform skip, plus typecheck,
lint, synthetic build/runtime, client budget and security checks. Two existing
Chef warnings remain. This does not make the still-running installed probe a pass.
An explicit `PilotAccept -KitchenRecoveryOnly` mode is prepared to isolate this
new regression if needed. It retains normal private wrapper/fixture/Auth/RLS and
cleanup, blocks live journeys, and labels its result `kitchen-recovery-only`,
never full acceptance. Granular phase markers identify the exact stalled step.
No timeout, write guard or full-mode check is weakened. This focused mode has not
yet passed. The second full run reached its twenty-minute wrapper deadline in
the new probe; it is not accepted. Exact BrowserCleanup completed at 20:15:02 UTC.
The first focused run stalled before its first ready marker and was interrupted,
not accepted. No raw failure content/session was exported. Its artifact and the
full timeout artifact are retained separately. Two cleanup attempts skipped a
busy operation lock, not successes. BrowserCleanup now uses the existing bounded
five-minute wait instead of failing immediately against maintenance; no holder
was killed and no lock was deleted. Exact cleanup passed at 20:29:13 UTC.

The fixture document is now quiesced before installing one interception rule.
Server Auth verifies the normal fixture JWT/tag once before interception; each
subsequent read/write must carry that exact verified authorization/apikey and
normal server RLS. Read counts and Auth verification counts are separate. The
single allowed other-tab edit remains bounded to the fixture session/version;
all other writes and AI are blocked. Eleven focused helper-boundary tests passed.
A fresh focused run is in progress. Full Quality/Database Safety for `afdc622`
passed on push/PR (1,937 passing tests, one existing platform skip), but predates
these last helper-only changes. Keep installed and CI evidence distinct.
Next after DEV-03 acceptance: bounded content-free provider observations and the
eight-scenario guarded live cohort, with qualitative review and exact cleanup.

### DEV-02 Local Output Paths, November 15

The owner requested all projects and future project output outside OneDrive.
The optional encrypted portable-copy dialog now starts in
`%USERPROFILE%\WineSnapPortable`. Output checks reject named or configured
OneDrive roots and redirected ancestors, including prospective files whose
parent folders do not exist yet. Input-file validation and private snapshot,
passphrase, encryption and recovery behavior remain unchanged.

Six approved-label fixture lookups now use
`%USERPROFILE%\Projects\New project\legacy-winesnap-assets\54456874_400.webp`.
The local file is 39,438 bytes; its SHA-256 remains
`3f52f3110c65dcb490a2b99e0b8d30eafce0492ffa6074e871261c6c49570a20`.
Changing its path does not authorize another paid/provider scenario.

Ten isolated native Windows checks passed using only the extracted output-path
helpers and synthetic local folders, a junction and process-scoped cloud-root
configuration. They covered normalized paths, configured roots, literal personal/
business roots, sibling boundaries and a redirected parent. No backup/export,
decryption, provider request, runtime, owner viewer or account operation ran.
The probe is retained under the collection's
`.codex/onedrive-disconnect-20261115/test-portable-output-paths.ps1`.
Focused mocked regression results are recorded below; this source-only repair
does not rerun installed acceptance or advance DEV-03.

Handoff: keep the current owner viewer and installed runtime. Continue the
existing DEV-03 handoff after the local-project migration completes; do not
create new output under the redirected Windows Desktop or Documents folders.

### DEV-02 Startup Window Repair, November 14

The owner reported an empty terminal repeatedly opening with Codex closed.
Process ancestry and the installed task identified `WineSnap Owned Local`'s
two-minute recovery trigger launching PowerShell directly. Its
`-WindowStyle Hidden` did not prevent Windows Terminal from opening first.
The task and independent Docker Startup shortcut now use the windowless
`start-owned-windows-hidden.vbs` launcher. It accepts only the fixed session and
Docker scripts, hides the child at creation, waits for completion and forwards
its exit code. The installer retains this change for future installations.

The original task and shortcut were backed up before changing their launch
actions. Exported XML verified unchanged triggers, principal and settings:
limited interactive current-user execution, parallel recovery, two-minute
interval, existing locks and restart policy remain. No supervisor, real owner
viewer, Docker engine or container was force-stopped. The original visible
terminal subsequently disappeared. The actual scheduled run at 21:54:06 UTC
opened zero new Windows Terminal/OpenConsole processes during bounded polling.
A duplicate launch against the held session lock also opened no terminal.
WMI process-start event subscription returned `Call cancelled`; it was not
counted as passing evidence, and bounded process/task polling was used instead.

All 15 focused lifecycle tests passed. Native Windows tests exercised both
modes in an isolated path containing spaces, retained child exit code 17,
rejected an invalid mode and non-PowerShell runtime, and opened zero terminals.
The real Docker shortcut was verified by inspection; no Docker restart or cold
Windows boot was performed. Local typecheck, full ESLint, all 1,724 Vitest tests,
a fresh synthetic independent build/runtime and client budget passed. The local
suite includes the pre-existing, unrelated DEV-03 worktree changes; this repair
commits only its startup launcher, installer, regression test and documentation.
The first documentation-format check failed; Prettier corrected the changed
execution-board table before final verification.

Runtime health is separate from this console repair. The retained watch report
already recorded a failed verification at 20:49:42 UTC, before this change.
The current startup guard reports `local_engine` not ready and the scheduled
launcher retains its nonzero result. No shared Docker restart was attempted;
the windowless scheduled start is not evidence of a healthy backend or owner
session. Keep that operational readiness check separate from the passed source
tests and console-visibility observation.
This is an owner-requested DEV-02 reliability correction, not a change to the
DEV-03 sequence or installed frontend, owner access, provider or tunnel policy.

Handoff: retain the windowless task/shortcut launchers and continue the existing
DEV-03 handoff below. Actual post-reboot observation remains separate from the
observed scheduled recovery start; no reboot is requested for this repair.

### Current Installation Checkpoint

Latest accepted installation, November 14 local time (operation timestamps below
are UTC): Update from clean `05172af` passed at 23:39:36 on November 13. It
preserved dark-v1 and the retained public-origin label, matched all 37 migrations
and applied zero new ones. App, Auth, database and storage were verified. The
public-origin label is not internet activation: the connector/recovery stay
disabled and all published app/API ports remain loopback-only. Old production
and abandoned hosted test were not contacted.

The owner saved/closed the prior viewer. V2 Status confirmed closed/completed and
operatorActive=false with normal lock release; no process stop or lock deletion
was needed. Fresh pre-update actual-owner Check passed at 23:14:16 UTC, including
normal owner Auth, scoped probe logout and zero blocked requests. Its completed
headless browser needed the guarded private-job cleanup after the original
30-second close grace; no visible viewer was affected.

Encrypted backup `owned-20261113-231907992.dpapi` passed its encrypted roundtrip.
Isolated restore completed at 23:26:36 UTC: 75 tables, one image, Auth identities/
hashes, grants/policies/functions, all rows/share IDs and real-JWT owner isolation
matched. The clone was removed; the installed stack was neither restored over
nor stopped. Rollback image `winesnap-owned:rollback-20261114-prices` retains the
previous actual web image. This is same-PC recovery, not off-device/second-PC.

Installed PilotAccept completed at 00:00:27 UTC on November 14: all 69 checks
passed across 360/390/430/1024/1440px, with normal fixture Auth/RLS, real collector
lost-insert reconciliation/revision editing, chat isolation, cooking/navigation,
memory and logout/peer isolation. Eight AI replies were mocked, not live-provider
quality evidence. The new price probe injected two read failures and one mocked
503 price request; keyboard read-only recovery did not repeat the catalog request.
No real catalog request was forwarded. Forbidden external/AI requests, page and
fixture errors were zero; both exact test accounts/data were removed. The
overview-prices-390 synthetic screenshot was inspected.

The first installed run failed because scan had added another synthetic wine
before the price probe's exact one-wine assertion. Cleanup passed, but that run
is not accepted. Test-only `58a76ef` moves the price probe before either scan
journey without broadening allowed IDs or forwarding calls. Three focused tests
passed. Full Quality/Database Safety passed for `58a76ef` on push and PR:
155 files / 1,545 passing tests and one existing skip. Installed frontend remains
`05172af`; this helper-only follow-up needs no app rebuild. Earlier `05172af` CI
also passed, with 1,544 tests before the added order regression.

Post-update real-owner activation is now accepted. Fresh Check completed at
07:52:39 UTC on November 14, with normal owner authentication, scoped probe
logout, internet paused and zero blocked external/AI requests. Resume verified
three complete service batches in a total of 4,144 ms. Visible Open then reached
the real owner's home at 07:57:12 UTC. Duplicate Open returned alreadyOpen=true
and focused=true in the same run/window; its transient checking_session phase
returned to ready. Later Status verified ready/authenticated/viewerRunning/
operatorActive, heartbeatFresh and server-verification progress to 07:57:36 UTC.
Server verification advanced again to 07:59:38 UTC. The separate read-only
supervisor check at 07:59:48 UTC was fully healthy, including fresh heartbeat,
jobs, private ingress, exact limited task and supervisor process. The visible
viewer deliberately remains open (completed=false is normal).
No actual human usage, physical mobile, public release or cold Windows boot
acceptance is implied. The earlier supervisor report during opening was busy in
verification, not a proved private-proxy outage; the later full health passed.

Earlier post-update activation failures are retained as failed evidence: its
first Check failed
in the startup chain at 00:03:33 UTC; the second timed out at 00:13:07 UTC.
Renewed host pressure measured
about 0.5 GB free RAM. The supervisor's latest read-only report was unhealthy
(verification/private ingress), although app and Auth health still returned
HTTP 200. These endpoints and the 69 fixture checks do not prove fresh owner
readiness. Later watch status was busy in verification, with no ingress result;
that is not a proved proxy outage. Direct Resume at 00:14:49 UTC was skipped
because the owned operation lock was held; the lock/holder were not removed.
No visible owner Open was attempted until the later Check passed.
No password, passkey, TTL, OS/global Docker setting or unrelated
process was changed to force a pass.

November 14 morning continuation: fresh read-only inspection validated all seven
exact owned containers and found them running. The original fourteen serial
Docker calls took 21,271 ms; one equivalent inspection took 2,550 ms. The actual
new helper independently passed all seven existing container checks in 4,527 ms.
Resume and Verify now inspect the entire fixed service set once per pass and
still validate exact names, installation/scope, users, mounts, networks, ports,
read-only roots, dropped capabilities and log/security settings. Resume validates
the whole set before starting only stopped services by their checked immutable
IDs, in the unchanged dependency order. No discovery, provisioning, changed
deadline, password or tunnel action is added. Reports contain only inspection
batch counts and elapsed milliseconds, never Docker records/environment/input.

Three focused files / 49 tests passed. The initial run had one existing migration
file-read test exceed five seconds under host load; it is retained as a failure,
not waived by raising its limit. A fresh supervisor Verify already passed using
one batch in 1,157 ms, and the watch report was healthy. The first CI run rejected
the new test file's formatting; the repository formatter corrected it without
changing behavior. Full Quality/Database Safety passed for `eb6fc7a` (push/PR),
156 files / 1,574 passing tests and one existing skip. The local targeted lint
attempt was interrupted under host load, not counted as a pass; full CI lint
passed separately. The actual-owner acceptance above then passed. This helper-
only change needs no frontend rebuild or repeat of accepted backup/fixture tests.

Immediate handoff: keep the verified real owner viewer open and reuse/focus it.
Do not repeat Update or accepted fixture/backup tests, close the real window,
enable the connector or stop unrelated work on a generic continuation. The
family/meal mutation and conflict-read/rename slices below are verified in source,
not installed. The pairing audience/read/account follow-up below is also source-
verified, as are the explicit choice/return changes below. Owned PilotAccept
household/meal/pairing fixtures are now prepared and unit-tested below; they have
not been executed against the installed app. Keep the real owner viewer open.
The late-write/account-switch helper below is now prepared and unit-tested,
separately from the earlier late-view/peer-read checks. Memory read/mutation
recovery below is now implemented/source-verified with 85 isolated kitchen cases,
not installed. Next non-disruptive DEV-03 source task: extend the existing owned
memory-control fixture with read-failure, uncertain-write, conflict and late-
account checks, retaining exact tagged cleanup and ordinary-JWT/RLS boundaries.
Do not run acceptance against the older installation or infer observed browser
account-switch behavior from these helpers. Ranking remains deterministic.
Later safe installation needs normal owner
closure and all existing Check/backup/restore/Update/fixture/owner gates.
Preserve ordinary-JWT, meals_access/RLS, revision and child boundaries. Resource
pressure is observed, not a proved sole cause of every earlier failure. DEV-03
broader review, actual owner use and later DEV stages are not complete.

Latest DEV-03 source follow-up: family/meal views now key local state to the owner
and share a cancellable mutation lifecycle with a synchronous submission lock.
Normal verified JWTs, the independent meals gate and existing RPC/revision/RLS
contracts remain. Attempts retain original IDs/payloads and invitation tokens in
memory only. Lost replies trigger exact-owner read reconciliation, not another
write; failed reads cannot authorize a write. Pending UI offers explicit read
recovery before the same attempt can be retried. Invitation acceptance is confirmed
only by the existing idempotent token RPC, never guessed from membership. Its
quota and explicit manual retry remain. The whole mutation has a 45-second bound
in addition to the existing 15-second auth/network bounds. Offline/unmount cancel
work and late callbacks; reconnect does not replay it. Newer revisions cannot be
overwritten. Saved-but-read-failed notices preserve the committed result honestly.

Five focused files / 41 tests passed. Additional household-revision/membership/
revocation/deletion and fixture tests pass in full CI for `d7b9d9a` (push/PR):
158 files / 1,606 passing tests and one existing skip. Typecheck, lint, synthetic
build/runtime, client budget and Database Safety passed. Four pre-existing Chef
lint warnings remain. The local typecheck was interrupted under load and is not
accepted evidence. The first CI failure was an overly broad Vitest mock type,
corrected without changing application behavior.

The expanded isolated kitchen run passed all 43 cases at 320/390/1440px and 125%
text. Six armed RPCs/five commits were simulated: one household creation with
lost reply and failed reconciliation before keyboard read recovery, one profile
save with a failed post-write read, one reconciled lost meal-insert reply, one
rejected newer-revision edit with the draft retained, and two delayed profile
responses across view/account changes. No automatic replay or duplicate insert
occurred. The fixture never forwards backend/provider calls; AI, forbidden
requests/writes, page/fixture errors were zero and process cleanup passed. The
pending-family 320px, saved-but-read-failed 390px and meal-conflict 320/1440px
screenshots were inspected. They contain synthetic data only.

Earlier runs are not accepted as partial passes: the first test build correctly
refused missing privacy feature flags; the corrected build used only explicit
synthetic public configuration. One browser run timed out before scenarios under
measured 100% host CPU. Other runs exposed a fixture that omitted the actual
completed/abandoned-history query, hash navigation retaining an empty parent
history cache, and an exact prefilled-textarea label locator. The fixture query,
full synthetic page reload and stable editor locator were corrected before the
successful run. Earlier completed runs reported process cleanup; one redundant
scoped process diagnostic was interrupted under load. No real viewer was closed.

No migration, installed frontend update, real account/data, paid AI, password or
internet change occurred. The old source artifact is retained inside the verified
local project; all new build copies are outside OneDrive. The real owner viewer
remained ready/authenticated with internet paused in the final read-only report.
Keep it open and preserve the established separate installation gates. Source
verification does not complete installed/actual-owner acceptance or broader DEV-03.

Latest DEV-03 conflict-read/rename follow-up (`2e21e97`) is now source-verified.
Definitive conflicts/rejections and confirmed-save reload failures offer an
explicit read-only recovery action. It has a 15-second bound and synchronous
duplicate protection; failure retains the action and any confirmed saved result.
Recovery never executes the previous mutation, replaces a draft or auto-retries.
Uncertain writes retain their separate exact-attempt inspection/retry boundary.

Household rename drafts capture the initial revision and live in the owner-keyed
family view. Background reads cannot silently attach a newer revision to old
typed text. Failed shared reads hide fetched records without deleting the draft;
another account never receives it. Pending edit/save/cancel controls are disabled.
After a revision change, explicit cancel is required before editing current data.
No automatic merge, persisted draft or backend authorization change was added.

All 56 isolated kitchen browser cases passed at 320/390/1440px and 125% text.
Seven RPCs/six commits and 213 reads were simulated; no real backend/AI request
was forwarded. Forbidden requests/writes, page/fixture errors were zero, with
confirmed process cleanup. The 320px rename-revision, 390px recovered-meal and
1440px pending-rename screenshots were inspected. The prior artifact was retained
inside the verified local, non-OneDrive project. Full Quality/Database Safety
passed on push/PR for `2e21e97`: 160 files / 1,619 tests and one existing skip,
including typecheck, lint, synthetic build/runtime and client budget. The four
pre-existing Chef lint warnings remain. The final seven-file / 65-test local
focused rerun passed, including the two final rename render cases.

Installed frontend remains `05172af`; the accepted 69 installed fixture cases
are not relabelled as this wider source coverage. No owner window, account/data,
schema, provider, password, tunnel, old production or hosted test was changed.
Keep the owner viewer open. Do not mark broader DEV-03, installed acceptance or
actual owner observations complete from synthetic tests/CI alone.

Latest DEV-03 pairing follow-up (`498f909`) is now source-verified, not installed.
The panel owns its account key and rejects another owner's initial recipe.
Adult-wine opt-in belongs to the selected diner IDs/revisions/kinds. Changing
the selection, selected profile revision/kind, read availability or account invalidates
it. Restoring earlier data never restores a hidden old opt-in. Missing selected
profiles block wine opt-in and incomplete-context food/wine results until an
explicit keyboard-accessible reset; no missing adult is silently treated as an
empty/child-only audience. Authorized shared-profile visibility, deterministic
ranking, normal JWT/RLS and existing quotas are unchanged.

All 64 isolated kitchen browser cases passed at 320/390/1440px and 125% text,
including the prior 56 cases. Seven RPCs/six commits and 304 reads were simulated;
no real backend/provider call was forwarded. Forbidden requests/writes, page and
fixture errors were zero and process cleanup passed. Missing-profile 320px and
1440px screenshots were inspected. Full Quality/Database Safety passed on push/
PR for `498f909`: 161 files / 1,635 tests and one existing skip, including 46
tests in the three affected files. Typecheck, lint, synthetic build/runtime and
client budget passed; the same four pre-existing Chef lint warnings remain.

The earlier isolated browser run reproduced the old automatic-checkbox bug,
with zero fixture errors and successful cleanup; it is not a partial pass. Its
safe report/screenshot is retained locally. The extra local focused run and
read-only diagnostics were interrupted without results, not counted as passes
or a proved resource diagnosis. One artifact build was canceled before the final
refinement. The next build compiled but local-directory export failed with EOF;
the incomplete output is retained. The same cached build exported successfully
as a tar archive. All 339 entry paths were checked before extraction inside the
verified non-OneDrive project; the previous accepted artifact remains retained.
No Windows/Docker/global setting or unrelated process was changed/stopped.

The last accepted installed frontend remains `05172af`. The existing read-only
report at 16:16:10 UTC still showed ready/authenticated/viewerRunning with internet
paused; this is not a new Check or installed-feature acceptance. There was no installed update, schema change,
real account/data, password, provider, tunnel, old production or hosted-test action.
Keep the established safe closure, Check/backup/isolated restore, Update/fixture
and owner activation gates. Broader DEV-03 and actual owner use remain incomplete.

Latest explicit-choice/return source follow-up: UI `aa1c154` keeps an unavailable
recipe actionable and never silently substitutes another recipe/bottle. Wine mode
requires a choice unless a validated entry already specifies an exact bottle.
Empty stock, no selection and unavailable stock remain distinct. Wine return
links pin the chosen recipe version and only keep the originating cooking session/
servings when that recipe still matches. Pure follow-up `d1a85c4` retains unknown
portions in an exact origin rather than guessing the recipe's base count.

All 72 isolated kitchen cases passed at 320/390/1440px and 125% text, including
the prior 64 cases. Seven RPCs/six commits and 367 reads were simulated; AI,
forbidden calls/writes and page/fixture errors were zero, with confirmed process
cleanup. Missing-wine 320px/1440px screenshots were inspected. The browser checks
generated wine-link metadata and a direct return to the paused Cook Mode/timer,
not a newly claimed full wine-detail/backend round trip. The missing-recipe
render state is covered by SSR tests. The missing-portions pure follow-up is
unit/CI-tested; the browser artifact is `aa1c154`, not falsely labelled `d1a85c4`.

Full Quality/Database Safety passed for `d1a85c4` (push/PR), 161 files / 1,643
tests and one existing skip, including 49 tests in the three affected files.
Typecheck, lint, synthetic build/runtime and client budget passed; four existing
Chef lint warnings remain. Earlier `aa1c154` CI passed with 1,642 tests. The
extra local render run was interrupted without results, not a pass or red/green
reproduction. A separate synthetic tar export/extraction passed after checking
all 339 entry paths inside the verified local non-OneDrive project; the previous
artifact was retained. No installed frontend, backend/schema, real account/data,
provider, password, tunnel, old production or hosted test was changed.

Keep the real owner viewer open on the last accepted `05172af` installation.
The owned household/meal/pairing helpers below are prepared in source; do not
execute a new Update/acceptance against potentially unsaved owner work.
The accepted 69 installed cases remain a narrower, earlier checkpoint.
Safe closure, Check/backup/isolated restore, Update/fixture/owner activation and
broader owner observations remain separate requirements. DEV-03 stays Pagar.

### Owned Household/Meal Regression Preparation

The existing PilotAccept now includes source-only household, meal and pairing
probes, retaining every previous stage. Before forwarding any intercepted read
or write, the helper checks the ordinary JWT against fixed loopback Auth and
requires exact ID, synthetic email and immutable administrator-written run tag.
Redirects/retries, foreign origins/owners, unarmed RPCs, direct table writes and
unexpected payloads are rejected. Closure invalidates even a pending Auth check.
No credentials/browser state are saved or included in reports.

The existing fixture wrapper prepares one stable, idempotent, completed cooking
session only after the meals gate and original owned version/session are checked.
The running session is reread and must be unchanged. No gate or schema is enabled.
Cleanup deletes only the verified tagged Auth user as before; six fixed exact-
owner table reads then verify household, member, invite, diner, meal and cooking
rows are gone. Already-deleted fixtures still require those absence checks.

Prepared browser cases cover double submit/lost household reply plus failed
inspection/keyboard recovery, pending rename controls, committed profile plus
failed list read, child-only wine restrictions, explicit bottle choice, pinned
recipe-return metadata without an unrelated session, lost meal insert, preserved
draft on a real revision-guarded RPC conflict, read-only recovery, and a held
family reply after switching view. A separately verified peer performs three
ordinary-JWT RLS reads of the original fixture's private tables. The new write
probe is bounded to seven client writes/eight forwarded RPCs/seven commits
(excluding fixture preparation and the previous stages). These are intended
acceptance counts, not an executed installed result. The conflict unit test
mocks responses; only a future installed run can establish the actual 409.

Local full Vitest passed: 162 files / 1,699 tests, including the new helper's
guards, session preservation and cascade-verification tests. Five focused files /
83 tests, typecheck and full lint passed. Two earlier full lint attempts
rejected test-chain formatting (four then five errors); they are failed evidence,
not passes. Four pre-existing Chef warnings remain outside this slice.
Full Quality/Database Safety passed for `b363b14` (push/PR): 162 files / 1,698
passing tests and one existing platform skip. Typecheck, lint, synthetic Node
build/runtime, client budget and security checks passed; public release remains
blocked by the unchanged operator-evidence gate.
No browser/fixture/provider was started, real key decrypted, installed frontend
rebuilt, account/data changed, or old production/hosted test contacted. This
preparation does not advance DEV-03 to complete, replace the 72 isolated UI
checks, attest live AI, or authorize an update over the open owner viewer.

### Late-Account-Write Regression Preparation (November 15)

The existing PilotAccept fixture lifecycle now also prepares a mounted-document
account-switch probe. Its two ordinary fixture-JWT RPCs hold a committed private
profile save and an exact auxiliary-session/wine meal edit at revision 2 (after
the preceding genuine-conflict stage). It reuses the same two tagged accounts,
not an extra real owner or new authentication method. A separate control tab
performs the preserved normal logout/private-home checks and peer sign-in.

Both original kitchen documents must remain connected and render the peer's
empty family/meal state. Each must issue a server-verified peer-JWT read before
handoff completes. A control-tab read cannot substitute for either original
page. Until then replies stay held; all further writes are blocked. After the
switch, old-owner filters/exact-ID inspections are blocked and counted before
async Auth can conceal the attempt. Releasing both replies must not restore old
drafts, saved messages, recovery controls, inspections or writes. Three ordinary-
JWT peer RLS reads still deny the original fixture's private tables. Final
counters are checked after these reads, not from an earlier snapshot.

The new stage expects two client writes/two RPCs/two commits, one account switch,
two held-reply releases and zero fixture/forbidden-switch errors. These are
prepared assertions, not measured installed results. It closes only its own two
extra tabs, disposes its DOM handles and releases both holds through the existing
route cleanup on failure. No session injection, token export, provider request,
new schema/gate or root-key loading was introduced or executed. Prior stages,
logout/isolation checks and exact tagged-account cascade cleanup remain.

Five focused files / 107 tests, local full Vitest (163 files / 1,727 tests),
typecheck and full lint passed. Four existing Chef warnings remain. The earlier
full run was interrupted and its process/result could not be recovered; it is
not counted as a pass. The fresh full run above is the accepted unit result.
The missing old QA dependency directory was replaced with an isolated ignored
`.qa-account-regression.local` install from the unchanged lockfile, with install
scripts disabled; only the verified dangling dependency junction was repointed.
The real local project/dependency paths were checked outside OneDrive. No
installed app, private credential store, account/data, password, internet route,
old production or abandoned hosted-test service was touched by this work.

Full Quality/Database Safety passed for `6358f87` (push/PR): 163 files / 1,726
passing CI tests and one existing platform skip. Typecheck, lint, synthetic Node
build/runtime, client budget and security checks passed; four existing Chef
warnings remain. CI still verifies that missing operator evidence blocks public
release. This is source/helper verification, not installed acceptance.

The actual two-tab Auth/BroadcastChannel/UI behavior and database mutations are
still unverified by this preparation. Preserve the owner viewer and the earlier
72 isolated/69 installed checkpoints; do not mark DEV-03 complete or begin DEV-04.
Installed execution still requires safe closure and the normal owner Check,
current backup/restore, Update, fixture acceptance and owner activation gates.

### Installed Cache And Memory Acceptance (November 15)

The owner explicitly requested local installation and the remaining tests.
Read-only Status showed the prior viewer already closed with its locks released;
no forced close or unrelated process stop was used. Fresh actual-owner Check
passed at 19:00:03 UTC with scoped probe logout. Encrypted backup
`owned-20261115-190049361.dpapi` passed its encryption round trip and isolated
same-PC restore: 75 tables, one image, Auth hashes/identities, grants/policies/
functions, rows/share IDs and real-JWT isolation matched, with clone cleanup.
This is not off-device or second-PC recovery.

Update from clean `2d6f0f7` completed at 19:02:49 UTC. Dark-v1 and the public-origin
label are retained; all ports remain loopback-only and tunnel/recovery stay
disabled. All 37 migrations matched and none ran. Full Quality/Database Safety
for that clean source had already passed on push/PR. No provider settings,
password, old production or abandoned hosted-test change was made.

The first installed PilotAccept run completed all 94 checks at 19:04:33 UTC,
including all prior checks and the newly prepared memory probes. Both exact
tagged accounts were removed; memory/Chef and household/meal cascade absence
checks passed. The memory slice made exactly five client writes/six RPCs/five
commits, including one guarded actual server correction, two injected read
failures and one exact-owner inspection. Lost forget/reset replies required
explicit read and nonwriting completion; no repeat write or revived confirmation
passed. Late-view delivery did not publish a success in the other view.

During the normal UI account switch, one held memory commit and two held family/
meal commits remained tied to their original documents. Server-verified peer
reads occurred before releasing them; the memory document made two memory reads.
The memory panel and both household/meal panels rendered normally:
`withheldPeerView=false`, `withheldPeerViews=0`. No cache-conflict withholding was
accepted in this installed run. Three private-table checks in each peer probe
returned empty under the normal peer JWT. All fixture errors, blocked stale
reads/switch writes and unexpected AI calls were zero. Eight AI replies and one
price request were mocked; no live AI/catalog scenario was run. These are real
local Auth/RLS/RPC browser checks, not actual-owner mutations or human use.
The earlier four synthetic two-tab/IDB cases remain separate source evidence;
they were not replayed as direct cache edits in the owner's installed context.
The installed 390px saved-read-error and correction-conflict screenshots were
inspected. No functional/test-helper source correction was required during this
installation.

Fresh post-update actual-owner Check passed at 19:05:09 UTC with scoped logout.
The first visible Open verified the owner, then was observed closed at 19:05:56;
its cause is unknown and it is not steady-window evidence. The existing local
Start-menu shortcut was checked and launched once. That second run reported
ready/authenticated/viewerRunning/operatorActive, zero blocked requests and
fresh server verification at 19:09:02 UTC. Duplicate Open focused the same run,
and the read-only supervisor was fully healthy at 19:09:17 UTC. Later same-run
Status advanced server verification to 19:10:12 UTC while keeping ready,
authenticated, viewerRunning, operatorActive and heartbeatFresh true with zero
blocked requests. Internet remains paused. No tab-selection or human usage claim
is made.

Current handoff: preserve/reuse the reopened owner viewer. Installation and the
prepared memory acceptance are complete for this checkpoint, not the entire
DEV-03 milestone or public release. Next independent source work remains explicit
read-only recovery from a genuine local edit conflict, without discarding view
drafts or replaying writes. Do not reinstall/restart merely for documentation.
DEV-03 remains Pagar; DEV-04 has not started. The source-only/prepared/older
installed sections below are historical stage evidence, not current blockers.

### Concurrent Kitchen Startup Cache (November 15)

The previous isolated artifact reproduced the installed multi-tab symptom with
two same-owner documents opening Memory together: both read cache revision zero,
one wrote revision one and the other displayed the local-conflict/unavailable
guard. The run failed with zero fixture/page errors and confirmed cleanup; its
report/screenshots remain retained, not accepted as passing evidence.

`storage.ts` now separates verified startup refresh from user mutations while
retaining one serialized IndexedDB transaction. Matching revisions still write
the new snapshot. A refresh may instead return the complete, validated newer
same-owner snapshot without a put, merge, revision change or verification-time
extension. Missing/older/expired/future/foreign/malformed recovery candidates and
invalidated same-document generations are rejected. User mutations still require
exact revision equality; they never use the startup fallback. Expected revisions
are bounded.

`useKitchen` invokes that refresh only after its existing server access check and
read succeed, then rechecks owner/generation before publishing. A reused pending
attempt does not trigger the initial 500 ms automatic cooking sync merely by
opening another view. Normal startup sync and explicit manual sync remain tested.
Pending request IDs, step, timer and local dirty state are preserved. No server
revision, Auth/RLS contract, cache schema, provider or layout was changed.

Five focused files / 61 tests, full local Vitest (171 files / 1,884 tests),
typecheck and full lint passed; two existing ChefPanel warnings remain. The
request-lifetime IDB and React mocks are not transaction/rendering proof. The new
`--kitchen-tabs` source probe uses real separate browser documents and shared
IndexedDB on an isolated random loopback port, with only synthetic Auth/data and
all backend/provider requests intercepted. Its four cases passed: parallel empty
startup; a deliberately seeded newer unsynced cache during a held startup read;
an actual stale UI edit still rejected by CAS; and a held old-account read unable
to recreate the cleared account cache. The dirty-seed edit and offline indicator
override are synthetic setup, not a real offline-network or installed write test.
No reload replaces the account-switch document.

The full new artifact passed all 89 isolated kitchen checks, retaining the earlier
85. It simulated 517 reads, eleven RPC writes and one explicit IDB fixture edit;
real backend/AI calls, forbidden requests/writes and page/fixture errors were zero,
with confirmed cleanup. Existing layout cases retain 125% text; the new tab probes
use standard text at 320/390/1440px. The 390/1440 Memory and 320 dirty-session
screenshots were inspected. The artifact-only build/export passed; all 339 tar
entry paths/types and local non-OneDrive ancestors were verified before extracting
into a fresh directory and preserving the old artifact/reports. This did not
build over or restart the real app. Full Quality/Database Safety passed for
`b872891` on push/PR, including synthetic Node build/runtime, client budget and
security checks.

Scope remains startup reconciliation, not automatic live merging between already
open editors. Genuine competing edits retain the existing explicit conflict guard
and full-page recovery. Current handoff: keep the real owner viewer open. Next
independent DEV-03 work reviews explicit read-only recovery from that genuine
local conflict without discarding unsaved view drafts or replaying writes. The
startup fix and the prepared owned memory-fault probes still need a later safe
installed acceptance window; the installed frontend remains `724e1d6`. Do not
claim human use, installed RLS, actual offline connectivity or live AI from this
source run. Old production, hosted test, passwords, tunnel, provider settings and
actual owner data were untouched. DEV-03 stays Pagar; DEV-04 has not started.

### Owned Memory Fault Acceptance Preparation (November 15)

The next DEV-03 slice prepares deeper owned-backend memory acceptance without
running it over the open real-owner viewer. `owned-memory-probe.mjs` verifies the
normal JWT's server-returned ID, synthetic email and immutable fixture run tag
before every forwarded request. Exact local origins, table/method/body filters,
fresh IDs, one-time modes, request/commit budgets and no-redirect/no-retry calls
bound its scope. Provider requests are blocked. Credentials never leave the
closure or enter reports. Reads retain exact owner filters and normal RLS.

`owned-memory-states.mjs` prepares five recovery behaviors: committed save plus
failed reread, an actual RPC correction followed by the unchanged stale revision,
lost forget/reset replies requiring explicit read and nonwriting completion,
and a held committed reply after a view change. A correction's server-generated
signal is discovered only through an exact fixture-owner/source-key read, not
by inventing the returned ID or directly changing a table. The expected recovery
budget is five client writes/six forwarded RPCs/five commits, including one
guarded server edit; these are tested contracts, not new installed measurements.

The account helper wraps the existing normal UI sign-out/sign-in callback. It
adds one temporary memory document and one held fixture commit, not another
account or injected browser session. Before releasing the reply it requires
server-verified peer reads from that same still-connected document. Visible empty
memory requires a peer memory read. The exact cache-conflict guard may instead
withhold the panel, recorded separately and never counted as rendered memory.
No reload bypasses the late-response proof. Old draft/notices, unsafe follow-up
writes/reads and surviving private rows fail the probe. Three normal peer-JWT
foreign-table reads must return empty. The extra document closes before its
guards are removed; pending handlers drain with a deadline and teardown errors
cannot become success. Previous household/meal/account checks remain intact.

PilotAccept cleanup now optionally verifies six fixed exact-owner memory/Chef
tables after immutable-tagged fixture deletion, including an already-deleted
fixture. This remains scoped verification, not direct row deletion or a change
to ordinary account erasure. No schema, RPC, app UI, provider, real account,
password, tunnel, installed runtime, hosted test or old production was changed.

Four focused files / 131 tests passed; full local Vitest passed 168 files /
1,847 tests. Typecheck/full lint passed with the two existing ChefPanel warnings.
The first CI source commit `b141510` failed test formatting; `caf78e4` separates
the mock reset for cross-platform formatting and passed full Quality/Database
Safety on push/PR, including synthetic Node build/runtime, client budget and
security checks. The full local run preceded the final teardown-order refinement;
the focused 131-test run and full CI cover that final source.
Unit SDK/route/page mocks do not establish that any new browser, database/RLS,
reset, uncertainty or account-switch scenario has run against the installed app.
The earlier 85-check isolated source UI and 86-check installed checkpoint remain
distinct evidence. No owned wrapper, actual login, fixture or provider was run.

Current handoff: preserve/reuse the open owner viewer. The new owned memory
acceptance is prepared, not executed; run only in a later safe fixture window
through `run-owned-windows.ps1 -Action PilotAccept`, with exact fixture cleanup
and normal owner reactivation. Test-helper-only changes need no frontend update.
While the viewer stays open, the next independent DEV-03 task is an isolated
source review/regression of the multi-tab kitchen cache conflict, retaining its
revision and account-isolation guards. DEV-03 stays Pagar; do not start DEV-04
or claim human use, live AI quality or public release from this preparation.

### Memory Recovery Local Installation (November 15)

The owner explicitly requested installation. Read-only Status confirmed the real
viewer was closed and its locks released; no forced close was used. Fresh
actual-owner Check passed with scoped probe logout at 16:16:12 UTC. Encrypted
backup `owned-20261115-161834495.dpapi` passed its encryption round trip and an
isolated same-PC restore: 75 tables, one image, Auth hashes/identities, grants,
policies/functions, rows/share IDs and real-JWT isolation matched. Clone cleanup
passed; this is not off-device recovery.

Update from clean `724e1d6` completed at 16:21:48 UTC, retaining dark-v1 and the
public-origin configuration label. All ports remain loopback-only; the owned
tunnel/recovery stay disabled. All 37 migrations matched, zero were applied.
Old production, abandoned hosted test, provider settings and passwords were not
changed. The earlier installed `05172af` references below are historical.

The final extended PilotAccept run completed all 86 checks at 16:39:27 UTC;
both exact tagged fixtures and their household/meal cascades were cleaned. It
retains installed memory read-error/offline/correction/forgetting checks and adds
household/meal lost replies, read recovery, real revision conflict, adult-wine
opt-in, pinned links, late-view/account replies and peer RLS. Eight AI replies
and one price request were mocked; no provider/catalog calls occurred. External
requests, page/fixture errors and blocked stale reads/switch writes were zero.
The meal slice made seven client writes/eight RPCs/seven commits, including one
guarded synthetic server edit; the account slice made exactly two RPCs/commits
and released their replies only after verified peer-JWT reads in both original
still-connected documents. Three private-table peer reads returned no rows.

The account run observed one intentionally withheld peer panel after a local
cache-revision conflict, not successful rendering in both peer panels. The
test-only follow-up `54c23d8` recognizes that exact guard, requires the private
panel absent, preserves the original documents and proves no late old data or
notice. It never clicks recovery/reloads before the late-reply proof. Only the
subsequent independent fresh-memory stage reloads to recover the cache guard.
This does not fix or waive the multi-tab cache-conflict usability limitation.
Three earlier runs timed out waiting for a visible meal list, a fourth reached
the same guard in the next memory stage, and a fifth had an unrelated cooking
return timeout. All exact fixture cleanups passed; these failures/screenshots
remain retained and are not accepted as passing runs.

Two focused helper files / 66 tests, full local Vitest (166 files / 1,770 tests),
typecheck and full lint passed; two existing ChefPanel warnings remain. Full
Quality/Database Safety passed for `54c23d8` on push/PR. No frontend rebuild is
needed for this test-helper-only follow-up. Fresh post-update actual-owner Check
passed at 16:40:03 UTC with scoped probe logout. Visible Open then reported
ready/authenticated/viewerRunning/operatorActive and a fresh server verification
at 16:41:09 UTC. Inventory confirmed the WineSnap browser window. Duplicate Open
focused that same run; read-only supervisor status was fully healthy at
16:42:13 UTC. A later same-run Status advanced server verification to 16:43:09 UTC,
with ready/authenticated/viewerRunning/operatorActive, fresh heartbeat and zero
blocked requests. No actual owner memory mutation or AI request was made.

Automatic Memory-tab selection is not verified: Windows Computer Use could list
the correct window but binding failed twice with the contradictory owner error
(`no longer belongs to Chrome; current owner is Chrome`), including fresh
selection/recovery. No UI input was sent. The owner can select Kitchen > Memory
in the already authenticated window; do not claim the tab was selected for them.

Current handoff: keep the real owner viewer open and reuse/focus it, never force
close/rebuild it. Next non-disruptive work prepares owned memory uncertain-write/
conflict/late-account coverage; those paths retain their 85-check synthetic
source evidence, not new installed fault evidence. Review multi-tab cache
conflict usability separately without weakening the existing isolation guard.
DEV-03 remains Pagar, human usage remains separate and DEV-04 has not started.

### Memory Recovery Source Follow-Up (November 15)

Memory reads previously used a global client after unbounded authorization.
They now reuse the bounded account-scope helper, verify/pin the captured token,
retain the independent Chef gate and pass a shared 15-second abort signal through
authorization and every table read. The existing fresh-data lifecycle hides
failed/offline reads and cancels superseded/unmounted work. Foreign returned
signals and oversized snapshots fail rather than rendering an incomplete view.
The memory-change RPC uses the same verified scope and a bounded signal. Existing
Chef AI requests now also bound their cached-session wait; provider models,
quotas, request IDs, safety validation, RPCs and schema are unchanged.

The view owns its account key. A synchronous operation lock, abort/current guards
and bounded whole-operation waits prevent double submits and late UI callbacks.
Confirmed saves preserve their success notice if rereading fails. Unknown replies
hide stale data, retain the draft and block writes until an explicit read and
explicit nonwriting completion. No lost reset/forget/correction or AI extraction
is replayed on retry/reconnect. A stale correction keeps the captured revision
and text; save stays disabled until the old draft is explicitly canceled. Pending
forget/reset dialogs close as the action starts and cannot be revived by a read.
AI extraction retains its existing request ID after an uncertain result and only
clears it after known success. The recovery copy is consolidated on small screens;
native keyboard completion is verified visible above the mobile bottom nav.

Seven focused files / 83 tests and full local Vitest (166 files / 1,767 tests),
typecheck and full lint passed. Two existing ChefPanel lint warnings remain.
The initial API regression reproduced unpinned/global token usage before the fix;
initial TypeScript errors were fixed, not counted as passing checks.
Full Quality/Database Safety passed for `cdf7cc0` (push/PR): 166 files / 1,766
passing CI tests and one existing platform skip. Typecheck, lint, synthetic Node
build/runtime, client budget and security checks passed. Two existing ChefPanel
warnings remain; missing operator evidence still blocks public release.

All 85 isolated kitchen browser checks passed on the final synthetic v3 artifact
at 320/390/1440px and 125% text, including the previous 72. Eleven RPCs/nine
commits and 438 reads were simulated (the new memory slice is four RPCs/three
commits with one injected newer revision). Real backend/AI calls, forbidden
requests, page and fixture errors were zero; child/browser cleanup passed.
The 320px uncertain-review and 1440px conflict/draft screenshots were inspected.
The first run failed to reset the prior synthetic peer because a hash-only goto
does not reload Auth init; the next hit a dialog-close animation assertion. Both
failed reports are retained and not accepted. Explicit fixture reload and a
bounded hidden-dialog wait corrected the probes. The pre-consolidation v2 pass
is retained separately; v3 is the final current UI/focus evidence.

The artifact-only Docker build used explicit fake public configuration. All 339
tar entries/types and the real local non-OneDrive paths were checked before
extraction. Earlier artifacts/reports were preserved. This enabled no installed
feature, loaded no real credential, started no real account or provider, applied
no schema change, and touched neither passwords/internet nor old production or
abandoned hosted test. Installed frontend remains the last accepted `05172af`;
the owner viewer was not closed or rebuilt. Real backend/installed and human-use
acceptance remain separate gates. DEV-03 stays Pagar; DEV-04 is not started.

### Earlier Installed Checkpoint (e4740ff)

The following record is historical; current installation and handoff above take
precedence over its older installed-version/pending statements.

The owned frontend is now updated from clean source `e4740ff`, including chat
`2afabab`, collector `3983d66` and last-page closure cleanup. The dark-v1 and
retained public-origin labels are unchanged.
All 37 existing migrations matched; zero new migrations ran. That retained origin
label is not internet activation: the connector/recovery remain disabled and the
web service is bound only to 127.0.0.1:5212. Old production/hosted test were not used.

After the real viewer closed, Status reported closed but its old worker retained
the lock. Bounded process inspection found no open/minimized windows in that
exact worker's same-session process tree; only that verified windowless worker
was stopped, allowing its original wrapper/job to exit and release the lock.
No real window was forced closed and no lock file was deleted. Fresh v2 headless
actual-owner Check passed, including scoped probe logout and zero blocked requests.
The new encrypted backup and isolated restore passed: 75 tables, one stored image,
Auth identities/hashes, grants/policies/functions, rows/share IDs and real-JWT
owner isolation matched. No original password was entered/reset and no installed
data was replaced. The verified archive is `owned-20261113-205028298.dpapi`; the
prior web image is retained locally as `winesnap-owned:rollback-20261113-collector`.
This is same-PC recovery evidence, not off-device/second-PC recovery.

Installed PilotAccept passed all 65 fixture-based checks at 360/390/430/1024/1440px,
including navigation/cooking returns, save/error/retry, memory correction/forgetting,
logout and peer isolation. Chat uses real fixture Auth/RLS reads and two mocked
AI responses: New discards the late old answer and the current answer renders.
Core fault probes used six additional mocked AI responses. No provider scenario
ran. Collector used real fixture Auth/RLS and exactly one committed insert whose
browser reply was deliberately lost; read reconciliation confirmed it without
another insert. One revision-guarded edit retained a manual zero estimate and
source/date/currency. Forbidden external/AI requests and page/fixture errors were
zero. Both disposable accounts and their exact data were cleaned; real accounts
were not changed. The collector-390 screenshot contains only fixture data and was
inspected. Five focused helper files / 36 tests passed. Full Quality/Database
Safety passed for `e4740ff` (push/PR): 147 files, 1,492 passing tests and one
existing skip.

Post-update actual-owner headless Check passed and logged out only its probe.
Visible Open then rendered the actual owner's home; duplicate Open focused that
same viewer without another grant/window. A later Status verified ready,
authenticated, viewerRunning and heartbeatFresh, with advancing server-verification
timestamps (21:00:16 to 21:00:42 UTC), internetPaused and zero blocked requests.
The supervisor is healthy and the existing shortcut targets the current wrapper
without credential arguments. DEV-02 is complete. Keep this viewer open for the
owner; do not close/rebuild it automatically. Next DEV-03 work: broader remaining
core review (remaining meal/family states and safe price-follow-up activation),
then actual owner observations. The earlier 20 chat race checks are isolated
source evidence, not twenty installed real-backend cases or live AI quality.

### Earlier Source And Activation Record

This records the earlier attempts and source evidence. Later accepted results
are listed in the current installation checkpoint; failed runs remain failures.

Overview price reads/refresh/confirmation now capture and server-verify the
normal owner's JWT, with bounded session/verification/network waits, cancellation
and late-result guards. The shared account token verifier is reused by the
existing scoped client without changing its authorization contract. Keyed owner
state removes old wines/progress immediately on account switch/logout. Initial
read failure offers explicit Retry instead of false empty totals. Complete
pagination and the disabled-write legacy-schema fallback remain.

An uncertain price response or failed read-back now requires explicit read-only
recovery before another check. It does not automatically repeat the price request.
Completed batches survive a read-back failure; Resume checks only remaining
batches after recovery. Confirmation checks its current view again after reload,
so an old owner cannot toast into a new account. Read-back also removes a wine
that disappeared instead of retaining its old reference/total. Existing server
ownership/revision filters, price sources, freshness and currency rules remain.

Nine focused files / 83 tests, local typecheck and targeted lint passed. The
isolated `--prices` fixture passed all 15 cases, with 15 mocked price requests,
zero AI or forbidden requests/writes, zero page/fixture errors and confirmed
cleanup. This includes keyboard read retry and 320/390/1440px layouts at 125%
text size. Visual inspection found an overlap missed by page-width checks; a
new title/button rectangle assertion reproduced it and passes after stacking
the command below the heading on small screens. The final screenshots were
inspected. Earlier failed runs are not accepted as passes; a fixture quote-name
mismatch was corrected before verified-coverage assertions were accepted.

Full Quality and Database Safety passed for `b6738f9` (push/PR), including
149 files / 1,518 passing tests and one existing skip. The real owner viewer remains
ready/authenticated on installed `e4740ff`, with internet paused. No running app,
real account/data, server price lookup, provider, schema/policy, old production
or hosted test was changed by this slice. Do not close that window for an update.
Next source review: remaining family/meal error/account states. Install this
follow-up only after safe closure, fresh Check, current backup/rehearsal, Update
and fixture acceptance; then visible owner Open/focus/heartbeat last. Broader
DEV-03 owner observations and live quality remain separate gates.

Installation continuation: the owner reported saving/closing the viewer. V2
Status confirmed closed/completed with operatorActive=false, without ending a
worker or deleting locks. This is actual post-fix closure evidence. Fresh owner
Check/backup/update are in progress, not yet accepted. A manual installed price
probe is prepared behind PilotAccept: exact tagged fixture, normal private reads,
injected read errors and one mocked price POST that is never forwarded. Three
focused helper files / six tests passed; its browser acceptance is pending.

Latest continuation: fresh owner Check was attempted three times and is not
accepted (startup/Resume contention and timeout). Read-only app/Auth health and
exact labelled DB/web ownership checks passed, as did a read-only SELECT 1, but
none proves fresh owner login. Verify reported operation_already_running. The
read-only lock diagnostic identified a same-session owned Resume holder; no lock
was deleted and no holder, unrelated program, Docker engine or Windows was stopped.
The host later measured 100% CPU and less than 1 GB free RAM. The owner has been
asked to close unneeded heavy programs, not share credentials or change settings.

A close-after-flush stdin helper is prepared for the owned backend, ingress,
device operator and same-PC recovery tools. It leaves bytes, arguments, account
checks and deadlines unchanged. Three unit tests include a real host child's
complete 1 MB binary digest. A small synthetic Docker EOF probe passed with the
close; a larger Docker probe did not finish and is not accepted. Backup/rehearsal,
Update and installed acceptance must still pass before calling this installed.
The separate read-only lock inspector has three source-boundary tests; native
holder inspection is diagnostic, not permission to stop a process.

The next DEV-03 source slice now bounds shared meal reads: the existing ordinary-
JWT verifier/client is reused with 15-second auth/network limits and a common
cancellation signal for family, cellar and meal-history reads. useFreshData has
a 15-second whole-read deadline, coalesces background events, allows explicit
read retry, cancels on offline/unmount and rejects late results. Existing RLS,
independent meals gate, shared-profile rules, data limits and child safety remain.
Two new files / 16 tests passed. An initial broader run had a test assertion
that observed the next interval's signal instead of the timed-out first signal;
the corrected focused run passed. The kitchen browser attempt timed out at
runtime readiness before authentication/scenarios; cleanup passed, but it is
not accepted browser evidence. Full CI is pending for this slice.
The first full CI run caught the generated database type excluding meals_access;
the meal API keeps its existing generic SupabaseClient contract while reusing
the verified account client. This is a type compatibility correction, not a
permission/gate change. That failed run is not accepted as passing evidence.
The following CI run passed typecheck but rejected the deliberately mocked React
test harness call under rules-of-hooks. Its one direct harness call is now
explicitly documented/exempted; production hook rules are unchanged. This failed
run is also retained as a failure, not passing full-CI evidence.

Subsequent accepted evidence: the full 1 MB synthetic Docker stdin transfer
completed with an identical digest. The earlier timed-out probes remain failures.
Exact synthetic probe-process cleanup found no residual matching processes; no
unrelated process was stopped. The isolated kitchen rerun passed all 29 cases
with 72 mocked reads, zero AI/writes/forbidden requests or page/fixture errors and
confirmed cleanup. Family 320/1440px and meal-history 390px screenshots were
inspected. Full Quality and Database Safety passed for `5e07b8d` (push/PR),
154 files / 1,542 passing tests and one existing skip. A later read-only supervisor
report was healthy; this does not replace fresh owner Check/backup/install gates.
The next real Check reached current-owner verification and scoped probe logout,
but the worker stayed in browser.close past the existing 30-second completion
grace, so the wrapper correctly rejected the overall attempt. A bounded fallback
now retains that grace, requires the protected current run's completed Check,
owner verification/logout and zero blocked requests, and closes only its own
private kill-on-close job. It still requires process exit and closed output
streams, preserves a non-live complete report and never affects visible Open.
Thirty synthetic Windows control checks passed, including incomplete/foreign/
wrong-mode/non-boolean rejection. Fresh real Check and full CI remain required.

Immediate handoff: resolve resource/operation contention, rerun fresh owner
Check, obtain a current encrypted backup and isolated same-PC restore, update
only the exact owned installation from clean passing source, then run PilotAccept
(including its prepared mocked-price/read-only recovery probe). Open/focus and
verify the real owner last. Do not substitute HTTP 200, unit tests, old backups
or the previous 65-check run for these gates. Family/meal mutation cancellation,
uncertain-save reconciliation and post-write read-failure messages remain the
next source review after the read slice's browser acceptance. No update, provider
request, new migration, password reset or old production/hosted-test change has
been performed in this continuation.

### Earlier Collector Follow-Up

Collector review found first-page truncation, unsafe late-save UI state, duplicate
acquisitions after uncertain inserts, concurrent-update overwrites and double
submit. The source now uses the existing verified normal-JWT account client,
complete stable-order pagination, keyed owner state, abort/current guards and a
single synchronous write lock. A form's insert ID/payload survives explicit
retry; uncertain results are read/reconciled before any repeated write. Failed
reconciliation never proves an insert failed. Editing uses the original updated_at
and owner filters; conflicts require explicit reload rather than overwriting.
Unknown saves retain a read-only draft; leaving it explicitly reloads acquisitions.
Manual value/source/date/currency and existing stock triggers remain unchanged.

Eight focused files / 64 tests, typecheck and targeted lint passed. The isolated
collector fixture passed 10 checks: 1,001-row reads, read-error/retry, lost insert
replies, late saves across account change, revision conflicts, double submit,
manual zero-estimate provenance and 320/390/1440px layouts. Four write requests
were mocked; AI requests, forbidden requests/writes and page/fixture errors were
zero, and process cleanup passed. Desktop/mobile and the two additional 320px
error/provenance screenshots were inspected. Full Quality and Database Safety
passed for `3983d66` (push/PR), with 145 files / 1,487 passing tests and one
existing skipped test.

The viewer subsequently reported a real closed page, but its old worker retained
the lock while Chromium stayed connected. Check correctly refused to replace it.
Only the exact closed/windowless same-session worker was ended, without deleting
locks or stopping unrelated browsers. Fresh actual-owner Check passed. DEV-02 was
reopened to fix this observed closure gap first: the worker now waits for all
pages across all its browser contexts to close or for disconnect, preserving any
remaining page. Three focused files / 31 tests and eight isolated headed lifecycle
checks passed, including closed page plus still-connected Chromium. Any remaining
page in any context keeps the viewer active. This is synthetic closure evidence,
not a subsequent real-owner close test. Five focused helper files / 36 tests
passed. Fresh backup/rehearsal, owned Update and all 65 installed fixture checks
then passed, followed by actual-owner Check/Open/focus/heartbeat. DEV-02 is complete
again; the current real viewer stays open and must not be interrupted for updates.
At that checkpoint the next review was overview price-refresh guards/read recovery;
its source follow-up is recorded above. The narrower real
fixture collector acceptance does not repeat all ten source fault cases against
real data or establish human use/live AI quality. DEV-03 remains in progress.

### Earlier Source Evidence

Historical work: **DEV-02 activation and DEV-03 source preparation**. Private focus IPC, live lifecycle status and bounded
existing-core Resume are implemented. Source tests (28), synthetic Windows
controls (14) and isolated headed-browser lifecycle checks (7) passed. See the
DEV-02 section in [local access](local-development-access-2026-11-12.md).
Source review and full CI passed for `f877995` (Quality and Database Safety,
both push and PR). Read-only checks also confirmed a healthy owned supervisor
and a loopback app HTTP 200 response; neither proves current owner authentication.
Next: fresh actual-owner Check/Open, duplicate focus
and heartbeat verification after the owner safely closes the legacy viewer.
The earlier local opener is still running and may contain unsaved owner work;
do not force-close it or equate simulated authentication with installed acceptance.
DEV-03 source work may continue independently while this safe-closure checkpoint
waits. First slice: contained bottle images, long-label wrapping, owner-only
gallery editing and explicit public-sharing unavailability in the private app.
The first slice is implemented; focused unit tests passed (three files, 22 tests).
Four deployment-contract tests and all six isolated source browser checks also
passed, with zero mutations, forbidden requests or page errors and confirmed
test-process cleanup. Full Quality/Database Safety passed for `5e866da` (push/PR).
Source/browser/installation evidence is tracked in
[the DEV-03 checkpoint](core-experience-2026-11-13.md).
The second source slice implements gallery load/error/account-change handling,
stable image saves, metadata-first deletion, captured-account writes and bounded,
cancellable recommendations. Eight files / 56 focused tests and all ten extended
isolated browser checks passed. Full Quality/Database Safety passed for `2de367a`
(push and PR), after CI caught and corrected a redundant narrowed abort call.
Visual inspection identified overflowing overview facts; a bounded semantic
definition grid, wrapping window header and owner-only note links passed the
expanded thirteen-case browser suite and full CI for `e65f00d` (push and PR).
All three new overview screenshots were inspected; no real data was captured.
Meal history now distinguishes loading/error/empty and offers explicit read retry.
Nine focused files / 72 tests and full CI for `3f8fa37` (push/PR) passed.
Scan now retains its original save attempt and private image path after a lost
upload response, retries identical bytes explicitly, bounds account/write waits
and rejects old-view results after account changes/unmount. The input limit now
matches the existing 10 MB storage/read limit. Three focused files / 41 tests,
all fourteen source-browser cases and full CI for `4a26414` (push/PR) passed.
The scan browser case uses one mocked label analysis, two same-bytes uploads
(first reply lost), one wine insert and one photo insert, with no real backend
or provider connection. Forbidden requests/writes, page/fixture errors were zero;
cleanup passed. Next: preserve these checks in the broader core regression and
complete actual-owned acceptance after the safe DEV-02/update gates.
The wider isolated kitchen fixture now exercises home, cookbook/detail, paused
Cook Mode, memory, meal history, family/pairing and account changes with all
backend traffic mocked. Its first full run found three layout failures; the
fresh artifact now passes all 29 checks after wrapping the resume title and
using two stable tab columns below 361 px. Home's direct owner guard passed
regressions that first reproduced stale cooking data during account changes and
logout. Full CI passed for `c332bf0` (push/PR): 141 files, 1,439 tests passed and
one existing skipped test. Compatibility review then caught the nested scan
path conflicting with strict flat fixture cleanup. Scan now keeps its original
flat owner/UUID format while retaining stable retry IDs/bytes; no installed path
was moved and cleanup permissions were not expanded. Four focused files / 47
tests passed. Full CI also passed for `78302b4` (push/PR). Raw HEIC/HEIF
originals are now rejected before paid analysis/storage,
with an explicit JPEG/PNG/WebP message; the private image reader does not support
those native original types. Five focused files / 69 tests passed. This adds no
HEIC decoding and changes no existing file. A clean synthetic artifact passed
all 16 wine-browser cases, with zero forbidden requests/writes, page/fixture
errors and verified cleanup. Three AI calls and four writes were mocked, not
sent to real services. Full CI passed for `1323d6b` (push/PR). An earlier
wine-navigation failure was not accepted; a fresh isolated artifact was used
for the successful run. The real loopback app still returns HTTP 200 and Status
still reports the active legacy viewer with internet paused. After safe closure, use headless
Check, backup/rehearsal, owned Update,
fixture acceptance and only then visible Open/focus/heartbeat. Never reopen the
real viewer before Update and recreate the same unsaved-work barrier. This does
not complete the broader DEV-03 review or its installed acceptance.
The next source follow-up fixes a stalled local AI session lookup and forwards
view cancellation through account verification. The cached-session read now has
a 15-second deadline and safe structured errors; late SDK results cannot start
AI or construct a write client after cancellation. Existing verified-owner/JWT
checks, provider defaults and the 75-second AI fetch deadline remain. An initial
red run reproduced three failures; the final focused run passed eight files /
101 tests, plus local typecheck and targeted lint. No provider call or installed
app change was made. Full Quality and Database Safety passed for `3afdbe5`
(push/PR), including 141 files / 1,456 passing tests and one existing skip.
Retain the earlier
45 synthetic browser cases as prior, not newly rerun, evidence.
The latest read-only Status still reports an active legacy viewer, with internet
paused and no fresh authentication claim. Ask WineSnap's conversation/account
isolation is now implemented in source: keyed owner state, separate cancellable
view/history requests, captured ordinary-JWT reads/deletes and guarded success,
error and finally updates. New, conversation switches, logout and account changes
cannot reuse the old local draft/messages or append late answers. Reads have
explicit loading/error/retry states; failed transcript loads block sending until
retry or New. Existing backend/RLS and server-authored messages are unchanged.
Seven focused files / 54 tests, typecheck and targeted lint passed. All 20
isolated chat browser checks passed, including 320/390/1440px layouts. Thirteen
AI requests and two deletes were mocked; forbidden requests/writes, page/fixture
errors were zero and process cleanup passed. The 320px and 1440px screenshots
were inspected. Earlier failed fixture/build attempts are not accepted evidence.
Full Quality and Database Safety passed for `2afabab` (push/PR), including
142 files / 1,465 passing tests and one existing skip. Next: retain this regression with the other
core checks, review remaining core error/account boundaries, and complete the
safe installed activation/update gates after the legacy viewer closes.
Use an isolated synthetic frontend for browser checks; do not rebuild/restart
the installed app under potentially unsaved owner work. Installed acceptance
still depends on DEV-02 and a verified backup/update, not source-only checks.
DEV-01 is complete: twelve unique stages, seven relative evidence links and both
entry points passed validation; `git diff --check` passed.

## Change Record

| Revision | Change                                                                                                                              | Reason / evidence                                                                                                                                                                                          |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.0      | Consolidated the approved twelve-stage plan                                                                                         | User chose local-only, core first, full original vision and cloud voice when needed                                                                                                                        |
| 1.1      | Permit non-disruptive DEV-03 source and isolated UI checks while DEV-02 activation waits                                            | Owner viewer remains open; keep making progress without losing work or waiving installation gates                                                                                                          |
| 1.2      | Clarify safe activation order: headless Check, backup/rehearsal, owned Update/fixture acceptance, then visible Open/focus/heartbeat | Opening the real viewer before the frontend update would recreate the unsaved-work barrier; all DEV-02/03 acceptance gates remain                                                                          |
| 1.3      | Reopen DEV-02's closed-page cleanup before installing the collector follow-up                                                       | Real page closure left a connected Chromium process holding the viewer lock; synthetic headed acceptance now also verifies this boundary, without closing another open page                                |
| 1.4      | Reopen local activation diagnostics while continuing non-disruptive DEV-03 read work                                                | Owner safely closed the viewer, but fresh Resume/Check timed out under operation contention and measured severe host load; keep backup, restore, install and actual-owner gates rather than weakening them |
| 1.5      | Close DEV-02 after measured, validated batched inspections and fresh actual-owner activation                                        | Preserve all deadlines/account/container checks; Check, visible Open, duplicate focus and advancing fresh authentication passed without rebuilding or closing the verified owner viewer                    |
| 1.6      | Defer the owner's pending bottle test and begin source-only DEV-06 on request                                                          | Keep DEV-05 open and all acceptance/release boundaries intact; record new planning work separately from the installed app and any actual user evidence                                                       |
| 1.7      | Continue as a local web app; schedule Android only once the owner is satisfied                                                       | Confirmed November 25. Keep the current backend and DEV-09 through DEV-12 order; no Android implementation, mobile access change or publication now                                                            |
| 1.8      | Prepare direct OpenAI Luna with an explicit 6.2 Sol option for the owned text/vision workloads                                       | User-approved provider/model choice. 312 focused mock/guard tests passed; local installation, provider access and credit checks remain separate. Bottle scan and old production stay unchanged                 |
| 1.9      | Activate explicit GPT-6.2 Sol for the existing owned text/vision profile                                                           | Owner requested a 6.2 model. Guarded local update, exact isolated restore, unchanged ledger/services and two synthetic API checks passed. No change to the bottle model or hosted environments               |
| 1.10     | Approve DEV-11's disabled-by-default implementation only                                                                         | Owner accepted the separate data protection design and isolated synthetic tests. Installation, real measurements and public access are not approved.                                                       |

## Verification Record

- DEV-03 memory recovery: seven focused files / 83 tests, full local Vitest
  166 files / 1,767 tests, typecheck and lint passed. All 85 isolated kitchen
  checks (prior 72 retained) passed at 320/390/1440px, 125% text, with 11 mocked
  RPCs/nine commits, 438 reads, zero real backend/AI/forbidden requests or page/
  fixture errors and confirmed cleanup. Final v3 screenshots inspected; no update.
  Full Quality/Database Safety passed for `cdf7cc0` (push/PR), 166 files / 1,766
  passing CI tests and one existing skip; synthetic build/runtime and budget pass.
- DEV-03 late account-write helper preparation: five focused files / 107 tests,
  local full Vitest 163 files / 1,727 tests, typecheck and full lint passed.
  Full Quality/Database Safety passed for `6358f87` (push/PR), 163 files / 1,726
  passing CI tests and one existing skip, plus synthetic build/runtime and budget.
  The interrupted prior run is not accepted. No installed browser/real account
  or provider execution; the actual cross-tab/commit/RLS acceptance is pending.
- DEV-02 local output/fixture paths: ten isolated Windows path checks passed,
  including configured/named cloud roots and a junction ancestor. Four focused
  synthetic Vitest files passed, 33 tests: core states, pilot browser, stage five
  and portable archives. These mocked checks made no live AI/backend request.
  PowerShell parsing, the affected TypeScript syntax check, focused ESLint,
  formatting and `git diff --check` passed. No installed acceptance, owner access,
  export or SDK build was run.
  Full local typecheck, ESLint and Vitest also passed: 163 files / 1,724 tests,
  including the pre-existing, unrelated DEV-03 worktree changes. A fresh synthetic
  Node build/runtime, client budget and the CI Chef source build passed. The
  migration commit contains only these eight owned path/tool/documentation files;
  the existing DEV-03 work remains separate. Full CI checks the committed tree.
- DEV-03 owned household/meal/pairing acceptance preparation: local full Vitest
  passed, 162 files / 1,699 tests; five focused files / 83 tests, typecheck and
  full lint also pass. Full Quality/Database Safety passed for `b363b14`
  (push/PR), 162 files / 1,698 CI tests and one existing skip, with synthetic
  build/runtime and client budget. New browser scenarios are
  source-only and not executed against the installed app; preserve prior 72
  isolated/69 installed checkpoints. No runtime, credentials or real data used.
- DEV-03 explicit choices/returns: all 72 isolated kitchen checks passed on UI
  `aa1c154`, including 320/390/1440px and 125% text, seven simulated RPCs/six
  commits and 367 mocked reads. Zero real backend/AI/forbidden calls or page/
  fixture errors; cleanup passed. Pure missing-portions follow-up `d1a85c4`
  passed full Quality/Database Safety (push/PR), 161 files / 1,643 tests and one
  existing skip, including 49 affected tests in CI. SSR/pure checks are distinct
  from browser/installed evidence; the interrupted local attempt is not a pass.
  No owner window, installed stack, actual account or old production change.
- DEV-03 pairing audience: all 64 isolated kitchen cases passed at
  320/390/1440px and 125% text, with 304 mocked reads, seven simulated RPCs/six
  commits, zero real backend/AI/forbidden calls or page/fixture errors and
  confirmed cleanup. The old checkbox bug was reproduced before acceptance.
  Full Quality/Database Safety passed for `498f909` (push/PR), 161 files /
  1,635 tests and one existing skip, including 46 affected focused tests in CI.
  Interrupted local tests/diagnostics and failed/canceled exports are not passes;
  a cached tar export/extraction succeeded. This is source-only, not installed
  or human-use acceptance. Preserve the open owner viewer.
- DEV-03 conflict-read/rename: seven local focused files / 65 tests and all 56
  isolated kitchen checks passed, including
  read-only keyboard recovery, failed reads retaining drafts, no silent revision
  rebasing and pending rename controls. Seven RPCs/six commits and 213 reads were
  simulated, no real backend/AI; forbidden calls and page/fixture errors zero,
  cleanup passed. Full Quality/Database Safety passed for `2e21e97` (push/PR),
  160 files / 1,619 tests and one existing skip. This is source-only, not an
  installed update or actual owner-use acceptance. Preserve the open viewer.
- DEV-03 family/meal writes: five local focused files / 41 tests and all 43
  isolated kitchen browser cases passed. Six RPCs/five commits were simulated;
  zero AI, forbidden requests/writes or page/fixture errors, cleanup passed.
  Full Quality/Database Safety passed for `d7b9d9a` (push/PR), 158 files / 1,606
  tests and one existing skip. Earlier type/fixture/cache/selector/start failures
  were corrected, not waived. No installed app/schema/real account, password,
  provider, old production or hosted-test change; keep the owner viewer open.
- Latest installed follow-up: clean `05172af` Update, fresh encrypted backup and
  isolated 75-table/one-image restore passed, with clone cleanup. All 69 installed
  checks passed after correcting fixture order in test-only `58a76ef`; both exact
  accounts were removed. One price POST/eight AI replies were mocked. CI passed
  on push/PR, 155 files / 1,545 tests plus one existing skip. Two subsequent owner
  Checks failed and were not accepted. The later helper-only activation below
  supersedes that pending state; HTTP 200 alone is still not owner-login proof.
- DEV-02 batched inspection: three focused files / 49 tests passed after an
  existing migration-file read exceeded five seconds in the first run. Actual
  seven-service checks passed; fourteen serial calls measured 21,271 ms versus
  one equivalent 2,550 ms batch. Full CI passed for `eb6fc7a` (push/PR), 156 files /
  1,574 tests and one existing skip, after correcting test formatting. Fresh
  actual-owner Check, visible Open, same-window focus and later authenticated
  heartbeat passed; the later read-only supervisor check was fully healthy.
  No schema/frontend rebuild, password, tunnel, hosted test,
  old production, global Docker/Windows or unrelated-process change was made.
- Initial approved scope recorded here. No later-stage implementation or human
  acceptance is claimed by creating this document.
- DEV-01: canonical-plan/link/instruction checks passed. The standing commit/push
  preference applies; Git history records the resulting documentation commit.
- DEV-02: 28 focused unit tests, fourteen synthetic Windows checks and seven
  isolated headed-browser lifecycle checks passed. Real v2 owner activation
  remains separate, pending evidence. Read-only Status identified the
  active legacy viewer rather than falsely reporting current authentication.
- DEV-02: full Quality and Database Safety passed for `da9ecb0` (push and PR).
  Review follow-up adds bounded contention, startup classification, host-side
  browser deadlines without stacked operations, early window acknowledgement,
  bounded startup deadlines and bounded partial-JSON retries.
- DEV-02: full Quality and Database Safety passed for the final functional source
  `f877995` (push and PR). The read-only supervisor check was healthy and the
  installed loopback app returned HTTP 200. The legacy viewer was still active;
  no fresh owner grant, forced closure, password change or tunnel action occurred.
- DEV-03: first source slice implemented; three focused files / 22 unit tests
  passed. Installed update and real owner activation are not claimed.
  Earlier overloaded local build/test
  attempts were interrupted, not treated as acceptance.
- DEV-03: four deployment tests and six isolated source-browser checks passed.
  All three layout widths (320/390/1440) and the mobile photo were inspected.
  Forbidden requests, mutations and page errors were zero; test cleanup passed.
  Full Quality/Database Safety passed for `5e866da` (push and PR). The artifact-only
  Docker target preserves the default runtime and build-input secret allowlist.
- DEV-03 second source slice: eight focused files / 56 tests and ten isolated
  browser checks passed. Simulated auth and two mocked AI requests checked old
  response/crop isolation; forbidden requests, mutations and page errors were
  zero, and cleanup passed. Full Quality/Database Safety passed for `2de367a`
  (push and PR). No backend schema/policy,
  owner data, running app, provider default or internet change was made.
- DEV-03 overview: thirteen isolated browser checks passed, including bounded
  fact rows at 320/390/1440 px. Screenshots were inspected; forbidden requests,
  writes and page errors were zero, and cleanup passed. Full Quality/Database
  Safety passed for `e65f00d` (push and PR).
- DEV-03 meal-history read states: nine focused files / 72 tests passed. This is
  source/render evidence, not an installed meal-history browser acceptance.
  Full Quality/Database Safety passed for `3f8fa37` (push and PR).
  The loopback app still returned HTTP 200; read-only Status still identified
  the active legacy viewer with internet paused. No update or forced closure.
- DEV-03 scan upload follow-up: three focused files / 41 tests passed, including
  lost upload replies and exact storage-size boundaries. All fourteen isolated
  browser cases passed, including scan review/save after a lost upload reply.
  Three AI requests and four writes were simulated; forbidden requests/writes,
  page/fixture errors were zero and cleanup passed. Full Quality/Database Safety
  passed for `4a26414` (push and PR). No real wine/image or provider call is used
  by the source fixture. Its mock assertions are counted and bounded so fixture
  failures cannot be silently accepted or leave an unbounded arrival wait.
- DEV-03 wider core slice: the isolated kitchen fixture's eight boundary tests
  and Home's three account-scope tests passed. The Home regression first failed
  for account switching/logout and passed after the direct owner guard.
  An initial kitchen startup timed out; it was not accepted. The wider run then
  completed its navigation/fault/isolation scenarios with no real backend,
  writes or AI calls, but failed three layout cases. The fresh fixed artifact
  subsequently passed all 29 checks, with zero forbidden requests, writes, AI
  calls, page/fixture errors and confirmed cleanup. Full Quality/Database Safety
  passed for `c332bf0` (push/PR). The 320px cookbook/Cook Mode and 390px home
  screenshots were inspected. DEV-02 Status still reports the active legacy
  viewer and paused internet; no owner window was closed.
- DEV-03 scan cleanup compatibility: four focused files / 47 tests passed,
  including the actual fixture path validator for JPEG/PNG/WebP. Full CI passed
  for `78302b4` (push/PR). No cleanup rule was weakened or live
  image moved; only new source scan paths retain the established flat format.
- DEV-03 image-input compatibility: five focused files / 69 tests passed.
  Unsupported native HEIC/HEIF originals fail before analysis; JPEG/PNG/WebP and
  the existing crop output remain. The browser fixture adds two MIME rejection
  cases using synthetic PNG bytes, not native HEIC decoding/quality evidence.
  A fresh artifact passed all 16 wine-browser cases. Forbidden requests/writes
  and page/fixture errors were zero; three AI calls/four writes were simulated,
  and cleanup passed. Full CI passed for `1323d6b` (push/PR). Failed/interrupted
  local attempts were not counted as passes. No real account/data, running
  frontend, provider configuration, tunnel or old production was changed.
- DEV-03 AI auth-wait follow-up: an initial two-file run reproduced three
  failures (pre-aborted verification, pre-aborted transport and an uncontained
  local session rejection). After the fix, two files / 25 tests and the broader
  eight-file / 101-test suite passed. Typecheck and targeted lint passed.
  Cancellation is tested during both verification stages and local cached-session
  lookup, including late responses, deadline/listener cleanup, safe error output,
  captured-account checks and the unchanged hosted call contract. All SDK/fetch
  responses are mocked. Full Quality and Database Safety passed for `3afdbe5`
  (push/PR), including 141 files / 1,456 passing tests and one existing skip.
- DEV-03 chat isolation: the initial browser run reproduced stale conversation
  history after a switch and after New, but its broader failure set also included
  fixture errors and is not accepted as a complete regression. After the fix,
  nine of ten scenarios passed; the remaining one-shot 503 read was automatically
  retried by the existing SDK, so the test now uses a deterministic 400 database
  read error without altering application retry settings. The final expanded run
  passed all 20 cases, with zero forbidden requests/writes, page/fixture errors
  and confirmed cleanup. Thirteen AI requests and two deletes were simulated.
  Seven focused files / 54 tests, typecheck and targeted lint passed. Full Quality
  and Database Safety passed for `2afabab` (push/PR), including 142 files /
  1,465 passing tests and one existing skip. Read-only Status still reports
  `legacy_viewer` and paused internet;
  no running app, credentials, backend policies or old production were changed.
- DEV-02/03 installed checkpoint: fresh actual-owner Check before/after Update,
  encrypted backup and isolated 75-table/one-image restore passed. Update from
  `1f5bd5f` retained dark/public-origin labels and applied zero new migrations.
  All 61 installed PilotAccept checks and exact two-fixture cleanup passed, with
  eight mocked AI responses and no provider scenario. Source helper tests passed
  three files / 23 tests; full CI for `1f5bd5f` passed (push/PR), 143 files /
  1,467 tests plus one existing skip. Actual-owner visible Open, same-window
  duplicate focus and advancing authenticated heartbeat passed; shortcut and
  healthy supervisor verified. DEV-02 is complete, not public/mobile release or
  completion of broader DEV-03 owner use. Old production and hosted test untouched.
- DEV-03 collector source follow-up: after correcting a native-select fixture
  locator, the red run reproduced five pagination/save failures with zero fixture
  errors. Earlier selector timeouts were not accepted as application evidence.
  The final expanded source browser run passed all 10 checks, with four simulated
  write requests, no AI, zero forbidden requests/writes or page/fixture errors
  and confirmed cleanup. Eight focused files / 64 tests, typecheck and targeted
  lint passed. Full Quality and Database Safety passed for `3983d66` (push/PR),
  with 145 files / 1,487 passing tests and one existing skip. Normal Auth/RLS,
  stock constraints, valuation
  metadata and currency separation remain. No real account/data, running app,
  hosted test, old production, provider or internet setting was changed.
- DEV-02 closure and DEV-03 installed collector follow-up: the observed closed
  page/windowless worker was released only after exact same-session verification.
  The new cleanup passes three focused files / 31 tests and eight isolated headed
  lifecycle checks; no remaining page is closed by the helper. Five helper files /
  36 tests passed. Fresh encrypted backup `owned-20261113-205028298.dpapi` and
  isolated same-PC 75-table/one-image restore passed. Update from clean `e4740ff`
  retained dark/public-origin labels, matched 37 migrations and ran zero new ones.
  All 65 installed fixture checks passed, including real collector lost-insert
  reconciliation and one revision/source edit; both exact fixtures were removed.
  Eight AI replies were mocked; no provider scenario ran. Full Quality/Database
  Safety passed for `e4740ff` (push/PR), 147 files / 1,492 tests and one existing
  skip. Actual-owner Check, visible Open, duplicate focus and advancing fresh
  authentication passed; supervisor healthy, internet paused. Old production,
  hosted test, passwords, DNS and provider settings were untouched. No off-device,
  human-usage, physical-mobile or public-release acceptance is implied.
- DEV-03 price follow-up: nine focused files / 83 tests, local typecheck and
  targeted lint passed. The earlier artifact reproduced four missing-recovery
  cases and a late confirmation toast; its missing verification path timed out
  and is not counted as a successful account-isolation check. The final isolated
  artifact passed all 15 browser cases, including actual verified-coverage text,
  deleted-row read-back, keyboard recovery and title/button non-overlap at
  320/390/1440px with 125% text. Fifteen price requests were mocked, no AI or real
  catalog/backend call ran; forbidden requests/writes and page/fixture errors
  were zero and process cleanup passed. Earlier failed layout/fixture runs remain
  failures. Full Quality/Database Safety passed for `b6738f9` (push/PR), including
  149 files / 1,518 passing tests and one existing skip. Safe installed acceptance
  remains separate; the
  active real owner viewer, old production and hosted test were not changed.
