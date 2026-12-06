# Design audit and two directions — 2026-12-06

Owner: Claude (design lead). Branch: `design/claude-direction-2026-12`, based on
`codex/revocable-image-access` at `823bf38`. Linked to issues #5 (design) and #4 (mobile).

**Evidence label: source build + browser, synthetic data.** The dark pilot UI was built
from `823bf38` with the pilot/cooking/Chef/meals flags on, served by the independent
Node runtime and driven in headless Chrome with the repository's own synthetic fixtures
(`scripts/check-core-experience-browser.mjs --kitchen/--chat/--collector`, all passed) plus
a small read-only route capture for Home/Cellar/Wine/Scan. Backend was fully intercepted;
no real account, installed app, production or provider was touched. Not tested on a
physical phone. Kitchen screenshots use the fixture's 125 % root font size.

Screens: [`screens/`](screens/). Visual comparison canvas (private to the owner) is linked
from issue #5.

## What is good and must be kept

- Dark B palette foundation (charcoal, sage, muted wine, brass) and equal Kitchen/Cellar weight.
- Direct camera in the bottom nav; Scan is the most focused screen in the app today.
- Cellar rows with full-proportion bottle images and real quantities.
- Robust state handling already exists in code (offline, conflict, retry, read errors). Design
  must surface it, not replace it.

## Top 10 observed issues

| # | Severity | Where | Observation | User impact |
|---|---|---|---|---|
| 1 | P0 | Cook Mode | Not focused: logo header, four Kitchen tabs, "Mer i köket…" select and sync row stay above the step. Step text starts ~300 px down at 390 px. | The core cooking moment competes with navigation; hard to use with busy hands. |
| 2 | P0 | Cook Mode | No screen wake lock anywhere in `src/` (grep `wakeLock`: no hits). | Phone dims/locks mid-recipe. |
| 3 | P0 | Cook Mode | Timer start button is low-contrast outline; timers sit below ingredients; Next/Previous are 48 px in the middle of the page. | Timers missed; primary action out of thumb reach. |
| 4 | P0 | Kitchen | Three stacked navigation layers (bottom nav, 4 tabs, "Mer i köket…" dropdown) plus a persistent sync row. | Navigation friction; Kitchen feels like an admin tool, not a cookbook. |
| 5 | P1 | Home | Two large colour blocks (Köket/Källaren) make Home a menu. No direct "ask the chef" entry; no personal suggestion. | The "personal AI chef that knows you" identity is invisible on first screen. |
| 6 | P1 | Cross-app | Two visual grammars: Kitchen uses white sans headings + sage; Cellar/Wine/Ask use brass headings, pink selected chip, pill filters. | Feels like two apps glued together; food and wine not one product. |
| 7 | P1 | Recipe | "Börja laga" sits below hero/tabs mid-page; no wine link or personal variant visible on the recipe. | Living Cookbook and food↔wine value not felt where decisions happen. |
| 8 | P1 | Wine detail | Five tabs wrap to two rows at 390 px; "Hitta recept till vinet" floats above the back arrow. | Looks broken on the most common phone width. |
| 9 | P2 | Cellar | Type filters wrap to two rows at 390 px; no food context on list level. | Minor layout defect; misses pairing value. |
| 10 | P2 | Onboarding | First run says "Välkommen till WineSnap – fota en vinetikett…" only. | New users are told it is a wine scanner, not a kitchen companion. |

Typography: Cormorant Garamond is used only for the wordmark; all hierarchy is Inter at
similar weights, so pages lack an editorial voice.

## Five most important improvements

1. **True focused Cook Mode** (P0): full-screen route without app header/tabs/nav; one step at
   ≥28 px; step ingredients inline with amounts; named timers at the top, large digits; 72 px
   Back/Next/Ask in the thumb zone; keep-awake indicator; resume card everywhere else.
2. **One navigation model**: bottom nav (Home, Kitchen, Scan, Cellar, You) + at most one
   in-page level. Replace "Mer i köket…" select with sections inside Kitchen; sync status
   only when not synced.
3. **Home = the chef**: ask bar (text, later voice), context chips, resume-cooking strip, one
   personal suggestion where food and wine are shown as one pair with the reason drawn from
   real memory.
4. **One visual grammar for food and wine**: shared tokens and components; accent per domain
   (sage = kitchen, wine = cellar), brass reserved for AI voice; one serif display face for
   headings; same list, chip, segmented-control and card styles everywhere.
5. **Recipe as living document**: sticky "Start cooking" bottom bar, visible "your version"
   note from memory/revisions, inline cellar pairing.

## Three directions (same Home / Recipe / Cook / Cellar)

**A — Glöd (evolution of approved dark B).** Warmer charcoal `#13120F`, surface `#1D1B17`,
text `#F4EFE7`, muted `#ABA396`, sage `#A3C4A8` (kitchen), wine text `#D9A0AE` / fill
`#5E2534`, brass `#D2B272` only for AI. Display serif (candidate: Fraunces, OFL) + Inter.
Lowest implementation cost: mostly tokens, Home composition, Cook Mode route and Recipe bar.

**B — Linne & spis (light cookbook, dark stove mode).** Ivory `#F5F1E8`, paper `#FFFCF6`, ink
`#1F1B16`, muted `#675F54`, terracotta `#A4441C`, wine `#7A2638`; Cook Mode switches to a
near-black high-contrast "stove mode" with amber timers `#F2B544`. Display serif (candidate:
Newsreader, OFL) + Inter. Stronger, more distinctive identity; larger change to the approved
dark design, needs explicit owner approval, more screens to retheme.

**C — Meny (free exploration, added on owner request).** The app speaks the language of a
restaurant: the chef composes tonight's *menu* (dish + glass + reason from memory), a recipe
is a *recipe card* with mise en place, Cook Mode is *kitchen tickets on a rail* (timers on the
rail, one ticket per step, swipe or 80 px button to complete), the cellar is a typographic
*wine list*. Newsprint `#F7F3EC`, ink `#141210`, tomato `#C8381F`, wine `#6E1F2E`; Cook Mode on
the dark pass `#141210` with coral timers `#FF7A5C`. Display: condensed grotesque (candidate:
Bricolage Grotesque, OFL) + Inter. Most distinctive, largest change; same data and flows.

All three are design proposals only. Colours are candidates; contrast will be verified per token
in the Dec 10 design-system delivery. Font candidates must ship locally like current fonts.

## Collaboration protocol with Codex

- Claude works only in `docs/design/**` and, for prototypes, new files under
  `src/features/design-preview/**` on design branches. Claude does not edit files Codex
  touches in PR #3 unless a scoped issue hands that file over.
- Each approved change becomes one GitHub issue: screen, files/components, exact tokens,
  acceptance criteria, before/after screenshots, reference commit. Codex implements.
- Order chosen to not block mobile packaging: tokens (CSS variables only) → Cook Mode route
  → navigation cleanup → Home → Recipe bar → Cellar/Wine consistency.
- Visual QA from Dec 15 on Codex Android builds at 360/390/411/430 px; findings logged as
  accepted / deferred / rejected, never re-opening the direction.

## Critical-path note

Design is not on the critical path if direction is chosen by Dec 10: tokens and Cook Mode
are small, isolated frontend changes. Keep-awake needs a native capability in the
Capacitor build (Codex scope). The release risk outside design is Google Play's testing
requirement for personal developer accounts created after 2023-11-13: 12 opted-in testers
for 14 consecutive days before applying for production, review usually within 7 days
(https://support.google.com/googleplay/android-developer/answer/14151465). Account type
not verified here.
