# Functional review — 2026-12-06 (Claude)

Base: `823bf38` (`codex/revocable-image-access`). Evidence label: **source tests + headless
browser, synthetic data**. Not physical-device, not live AI, not hosted backend.

## What I ran
- `vitest run`: 213 files / 2,477 tests passed, 25 skipped. One file failed only because the
  separate `scripts/portable` dependency (`age-encryption`) was not installed in this sandbox.
- `check-core-experience-browser.mjs`: `--kitchen` 91/91, `--chat` 20/20, `--collector` 10/10
  passed (recipes, cookbook, paused Cook Mode, memory read/conflict/forget, family/child wine
  rules, meal history, pairings, chat retry/account isolation/double submit, collector values).
- Own read-only captures of Home, Cellar, Wine detail, Scan and a Kitchen read failure.

## Works (in this evidence)
Recipes with versions and portions, Cook Mode with paused session and named timers, Food
Memory with correction/forget, pairings with child restrictions, AI chat state handling
(errors restore draft, no automatic AI retry, account switch clears), cellar list/detail,
scan screen with no-camera fallback. State handling is a real strength.

## Gaps and risks for the 15 Jan mobile release
1. **Feature gates are bound to the owned Windows backend.** Pilot UI and cooking features
   require the exact owned backend; hosted opt-ins fail validation
   (`docs/dark-pilot-ui-2026-11-05.md`). Mobile needs a hosted backend (MOB-03), so these gates
   must be redesigned, or the phone build gets the classic UI without Kitchen.
2. **No mobile packaging in the repo yet.** No Capacitor dependency or `android/`/`ios/`
   project on this branch; the Android APK is a login/demo preview only.
3. **Timers in background.** No notification/vibration code in `src/`; the UI itself says
   alarms in background cannot be guaranteed. On a phone this is the core Cook Mode promise.
   Needs native local notifications.
4. **Screen stays awake:** not implemented (no wake lock).
5. **Voice (DEV-09) blocked**; do not show it as a feature in 1.0 UI or store text.
6. **Keto/nutrition** is behind `VITE_RECIPE_NUTRITION_ENABLED`, installed on Windows (DEV-08)
   but not exercised in this review.
7. **Onboarding** is wine-only ("fota en vinetikett"); does not introduce the chef.
8. **Read-failure copy** (observed with an unreachable kitchen API): "Inte ansluten" shown
   with a check icon, "Ändringen kunde inte synkas" although no change was made, and
   "Anslut och logga in" while signed in. See `screens/now-kitchen-read-failure.png`.
9. **Navigation depth**: Week plan, Family, Meals & wine and Mat & vin are hidden in the
   "Mer i köket…" select; hard to discover on mobile.
