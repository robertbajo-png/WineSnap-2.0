# Owner directive — Android + iOS release in January 2027

**Owner decision:** 2026-12-03. **Priority:** P0, supersedes earlier plan decisions that parked public hosting, mobile access, Android packaging, iOS, app distribution and branding.

**Mission:** Deliver a genuinely usable version of the existing WineSnap → personal AI Chef / Cook Mode / Wine / optional Keto project to **Android and iOS in January 2027**. The app's current working product name is "Cucina AI"; this is NOT a cleared public brand. Do not lose existing WineSnap source, functions, data, or code ownership.

**Delivery interpretation:** The owner gave January 2027, not a particular day. Use an aggressive internal plan: functioning installable Android and iOS builds before 2026-12-31 if feasible; feature-complete release candidate by **2027-01-15**; aim to submit to both stores by **2027-01-20** and be available by **2027-01-31**, subject to independent review and account requirements. Escalate immediately if external prerequisites make this impossible. No promise of approval by a date.

This directive is a **change in priority**, not an instruction to bypass earlier security, privacy, credentials, cost or production/cutover gates. Old production and owned Windows data stay protected. No automatic purchases, DNS changes, network exposure, deployment, store submission or main merge without specific authority.

## Baseline and implications

- Current active work is PR #3, `codex/revocable-image-access`, not default `main`. Do not work from the outdated main-only picture. Read the current `docs/development-plan.md` and latest branch code.
- Existing actual local work includes cooking recipes, Cook Mode/multi-timers, Food Memory, wine pairings, optional nutrition/Keto and a separated owned backend; do NOT rebuild these.
- The previous owner-approved plan explicitly targeted a local Windows app and parked mobile. This instruction reverses that priority.
- `DEV-09` Cook Mode voice remains blocked/unverified; `DEV-11` local protective operations are in progress. Do not confuse local Windows QA with phone acceptance.
- A public hosted, owner-controlled backend and actual mobile distribution/signing are not yet established by available repository evidence. Verify current state afresh.

## First actions — do these before expanding features

1. **Audit current branch**: produce a terse implemented-vs-unverified matrix for all release-critical journeys. Note external blockers, owner decisions and dates. Leave existing completed DEV work intact.
2. **Mobile feasibility spike**: evaluate adding Capacitor (Android+iOS) to current React/TanStack app, using the existing code; verify whether TanStack Start SSR requires a separate bundled client shell and a hosted API. Do not assume simply installing Capacitor creates usable binaries. Within this first milestone, generate and smoke-test actual Android and iOS projects/builds, or document the precise missing signing/Mac prerequisites. Prefer one maintained codebase; avoid a new app rewrite or Lovable.
3. **Backend and ownership**: determine secure and affordable independent HTTPS hosting for Node/API/Auth/Postgres/Storage and AI provider endpoints. The owner's Windows loopback backend is **not** a public backend and must not be exposed through a shortcut tunnel. Stage safe migration/replication with real owner-approved credentials and backups; don't perform cutover by default.
4. **Account readiness**: check Apple Developer membership, App Store Connect account and Apple team, Mac/Xcode or trusted macOS CI, signing certificates, push/privacy entitlements if actually needed; Google Play Console account, verified identity, signing keystore and testing-track eligibility. Record only yes/no/status, never credentials. If accounts are unavailable, make them a named owner-action blocker immediately.
5. **Lock MVP scope** and create tracked mobile issues for Android build, iOS build, public backend, auth/AI/camera, store assets/privacy, QA, distribution. Avoid endless concept redesign.

## Minimum January 1.0 scope

**Required:**
- A complete, polished mobile Home and Recipes/Living Cookbook journey.
- Functional AI Chef grounded in active recipe and user's authorized stored context; honest errors and quotas, not placeholder chat.
- Durable **Cook Mode**: accurate step progression, correct ingredient amounts, named working timers, pause/resume and session recovery, clear touch controls. Voice is an important goal but only ship as general-release functionality if verified on both platforms; never mislabel simulation as live. Show the actual blocked status and give a replan if voice cannot meet release gates.
- Existing WineSnap label scanning/camera, cellar, personalized wine functionality and relevant meal pairings, with backward-compatible data handling.
- Food Memory and personal recipe preferences with correction/deletion. Optional Keto recipe mode and evidence-based estimated carbs if already reliable. Never conflate estimation with a measured ketone value.
- Secure sign-in, session persistence, reset/recovery, profile and deletion/export controls as applicable, privacy disclosures, error/offline/permission states, accessibility and responsive tablet layout.
- A real independent test/staging backend with working HTTPS, AI requests, authorized storage and security checks; no dependency on Lovable or Windows loopback.

**Can be cut from 1.0 if necessary:** measured ketone tracker, AI meal-photo/macros, refrigerator recognition, advanced pantry inventory, complex week planning, new social functionality, voice enhancements without reliable device evidence, and paid subscriptions. Existing features may remain available if secure and stable; don't remove functional features without reason. If full vision conflicts with the deadline, preserve reliability and report the scope tradeoff explicitly.

## Platform strategy and official publication gates

Use **Capacitor as the first mobile feasibility candidate** because it can reuse an existing JS app. This is a feasibility decision, not a mandate to build on a fragile wrapper. Prove native camera, deep links/auth redirects, timers/app lifecycle, network calls and deployment bundling. Use a sustainable native alternative only if the spike demonstrates genuine blockers; avoid two independent frontends without justification.

iOS:
- Must satisfy Apple's current SDK upload requirement: Xcode 26+ with iOS 26+ SDK, and applicable iOS deployment targets; check latest at submission.
- iOS builds/signing require macOS/Xcode or a validated macOS CI provider.
- Test on a real iPhone through TestFlight; review camera/microphone permission messaging and app lifecycle.
- Satisfy App Review Guideline 4.2: substantive app-specific utility and native-quality interaction, not merely a repackaged website.
- Complete metadata, icon, privacy information, screenshots, accurate descriptions, review account or approved demo mode.

Android:
- Target at least **Android 16 / API level 36** for new Google Play submissions under the requirement in effect since 2026-08-31; confirm current rules at submission.
- Produce signed AAB; test on real Android device(s), not emulator alone; verify camera, lifecycle, permission and networking paths.
- If the account is a personal Google Play developer account opened after 2023-11-13, confirm whether **12 opted-in testers for 14 continuous days** and production access review apply. Start eligible closed testing early enough to fit January.
- Complete Data safety declaration, content rating, privacy policy, screenshots and review credentials.

The responsible developer must own all software build and release steps in GitHub/Codex. Signing credentials reside only in controlled secrets management. DO NOT use Lovable development, credits, preview or hosting.

## Internal milestones

| Target | Evidence required | Exit criteria |
|---|---|---|
| **Dec 3–10** | Mobile architecture decision, verified external dependencies, packaging spike on both platforms, owners assigned for accounts/hosting | Real Android build; iOS build path proved or documented external blocker |
| **Dec 11–20** | Hosted staging backend and functional mobile core; APIs/camera/auth; start required Play closed testing as soon as eligible | Remote sign-in, recipe/Cook/Wine working from devices; no Windows loopback |
| **Dec 21–31** | Real device smoke tests, security/privacy checks, usable installable builds for Android and iOS | App journeys work end-to-end on both platforms |
| **Jan 1–10** | Crash/lifecycle/network tests, accessibility, translations, app icons and store submission information | Feature freeze; outstanding P0 bugs = zero |
| **Jan 11–15** | Release candidate tested on both real devices, privacy and production go/no-go | Candidate sign-off, no simulated critical functions |
| **Jan 16–20** | Store packages, signing and completed submissions, after separate owner approval | App Store Connect / Play Console status and review evidence |
| **Jan 21–31** | Respond to review feedback and ship safe fixes | Public availability where platforms approve; otherwise documented pending review |

These are **planning targets, not verified progress**. Store review, enrollment, hosting decisions and cloud signing can become hard blockers.

## Non-negotiable quality gates

- Actual physical Android + iPhone evidence for sign-in/out, app restart/recovery, deep links, camera scan, AI Chef response, save/edit recipes, Cook Mode timers and state, user isolation, accessible UI, offline/network error handling and crash-free main flows.
- Clear separation of estimated carbs, explicit dietary preferences and measured ketone/health information; scope health features conservatively. App privacy/data processing review before external accounts/measurements.
- No regression to WineSnap cellar/photos/scans/legacy users; migration reconciliation and verified rollback if changing backend.
- CI production build, TypeScript, unit/integration/e2e and existing database/security tests pass. No secrets in mobile assets.
- TestFlight/Play internal or closed testing artifacts, actual store metadata and store review decision states are documented — don't claim "published" from local builds.

## Codex work protocol

- Treat this owner directive as top priority. Fold it into `docs/development-plan.md` as a dated scope override while preserving historical DEV statuses and evidence; add separate MOB-xx tasks rather than relabeling local tests as done.
- Begin **implementation**, not another multi-week design exercise; use existing current branch or a clear child branch. Keep current Windows stability while enabling mobile-specific work in parallel.
- At each milestone produce links to commits/build logs/screenshot/device evidence, blockers with owner actions and explicit scope changes.
- If a paid account, provider, signing key or publicly exposed service is needed, request specific owner authorization; no purchases or unsafe shortcuts.
- No main merge, old-prod cutover, public release, new legal/health attestations or store submission without explicit user approval.
