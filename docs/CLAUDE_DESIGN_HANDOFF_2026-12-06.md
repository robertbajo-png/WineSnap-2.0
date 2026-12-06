# Design ownership handoff — Claude
**Project:** WineSnap → personal AI Chef + Wine + optional Keto ("Cucina AI" is a candidate working name, NOT a finalized/cleared brand)  
**Date:** 2026-12-06  
**Role:** Claude = accountable UX/UI and visual-design lead; Codex = engineering implementation/release lead  
**Deadline:** Android and iOS mobile applications ready by 2027-01-15, subject to independent review and external store approval. Android-first engineering, iOS-compatible design from day one.

## 1. Mandate and decision rights

The owner explicitly wants **Claude to take over the design of the real WineSnap product**. Treat this as a substantive product-design responsibility, not another decorative mockup or design commentary exercise.

Claude owns:
- UX architecture, information hierarchy, navigation proposal, brand/art direction, visual identity, design tokens and component-level appearance.
- User-flow simplification, Android/iOS patterns, interaction and animation specifications, responsive states, and accessibility requirements.
- Thorough visual QA and concrete feedback on Codex implementation, with prioritized changes and acceptance evidence.
- Implementation-ready artifacts (screens, annotated prototypes, assets/references and precise specs) committed to the active GitHub workstream in reviewable PRs or files.

Codex owns:
- React/TanStack code integration, backend/data/AI, native packaging, CI/tests, deployment and store release.
- Security, data migration, platform APIs, production operations and technical feasibility verification.

The owner approves the major visual direction and any consequential product-scope decisions. Claude may prototype UI code on a clearly isolated branch/PR coordinated with Codex, **but must not directly deploy production, alter database/auth/AI/business logic, merge unrelated work, or overwrite Codex's active branch**. Collaborate via GitHub issues/PRs with file ownership and explicit handoff. **Do not use Lovable** for design or implementation.

## 2. First read the actual product

**Repo:** https://github.com/robertbajo-png/WineSnap-2.0  
**Current active work:** PR #3, branch `codex/revocable-image-access`; `main` is materially behind. Verify the newest head SHA rather than assuming these notes are immutable.  
**Mobile launch work:** issue #4, `docs/mobile-launch-january-2027.md`.  
**Canonical plan:** `docs/development-plan.md` and restrictions in `AGENTS.md`.

Design-relevant starting points:
- `docs/dark-pilot-ui-2026-11-05.md` and `docs/pilot-development-plan-2026-11-05.md`: the owner explicitly selected **dark concept B** in November; actual local app implements a charcoal/sage/muted-wine/brass dark pilot with equal food/wine emphasis, Home/Kitchen/direct camera/Cellar/Profile, and focused Cook Mode without bottom nav. That is the **current practical baseline**, not a requirement to freeze all its details.
- `src/features/pilot/`, `src/styles.css`, `src/components/BottomNav.tsx`, `src/routes/`, and current actual Kitchen/Cook/Wine components: inspect the real UI implementation, not just concept art.
- `docs/ai-chef-design-prototype.md`: an earlier **separate light editorial Chef prototype**; useful inspiration, not the current running app or proof of working features.
- `docs/android-emulator-preview.md`: a disposable Android WebView demonstration was verified with synthetic data; **not a released or physically tested Android or iOS app**. Do not design around an imagined production mobile UI.
- `docs/ai-chef-food-memory-2026-10-24.md`, `docs/cooking-core-2026-10-24.md`, `docs/meals-households-2026-10-25.md`, `docs/recipe-nutrition-2026-10-25.md`: distinguish implemented workflows from aspirational features.

Perform visual inspection of the **actual current app screens**, capturing representative mobile and tablet views from a controlled environment (no real user data). List existing visual defects, weak hierarchy, incoherence between food and wine, generic patterns, navigation friction and source-to-screen inconsistencies. Source-only documentation does not equal direct visual observation.

## 3. Product experience and differentiator

The app is **not just WineSnap plus a recipe tab** and not another bland recipe grid with a chatbot. It is an intelligent personal cooking companion that remembers meals and techniques, helps the user cook, and knows their wine tastes.

Four key ideas:
1. **Living Cookbook:** recipes become personal artifacts, with actual revisions, successful substitutions, cooking-session outcomes and evidence-backed memories.
2. **Interactive Kitchen Workbench:** users can begin from ingredients, available time, desired cuisine, occasion or a wine and move naturally toward a chosen meal.
3. **Cook Mode:** a dedicated high-focus, large-type, low-friction cooking workspace with steps, ingredient amounts, named timers, context help and session recovery; voice is an intended capability but current full release readiness is not verified.
4. **Food + Wine + optional Keto:** food and wine are *equally important*; the wine scanner and cellar must feel native to the culinary experience, while optional Keto/nutrition never dominates or stigmatizes the general app.

The app's AI should feel like a knowledgeable private chef/sommelier through **useful contextual content and transparent evidence**, not through a decorative mascot or anthropomorphic cartoon.

## 4. Creative direction: distinctive, not generic

The owner rejected earlier generic-looking options. We want an unmistakable premium culinary identity, not a reskinned recipe template, not the familiar black/gold wine-app cliché, and not a corporate AI dashboard.

Explore evolution of the selected dark baseline with editorial food photography, tactile natural materials, confident typography, intelligent spatial hierarchy and subtle cooking-specific motion. Warm ivory/sage/terracotta or light surfaces may be employed as a considered counterpoint, **but do not silently discard the owner-approved dark B direction**. If a substantial palette/navigation pivot would clearly improve the app, present a visual comparison and explicit rationale for owner approval.

Non-negotiables:
- Beautiful but practical: food and wine imagery shown in correct aspect ratio, legible at real phone sizes; no fake wine labels or photos falsely represented as the user's own meals.
- Cohesive visual grammar across cooking, recipes, AI, wine scan, cellar, household and nutrition. Distinct content, one product identity.
- No excessive nested cards, tiny text, gratuitous gradients/glows, generic dashboards, clone-like UI or decorative charts.
- Avoid unlicensed imagery, unverified AI-memory claims and fabricated nutrient values.
- Design for 360/390/411/430 CSS px phones and tablets, safe areas, Android back navigation and iOS gestures; 44 px-class comfortable touch targets, accessible contrast, dynamic text where feasible, reduced motion and keyboard/screen-reader semantics.

## 5. Priority screens and states

Design **complete real flows** rather than isolated polished hero screens. Required production handoff, in priority order:

**P0 (mobile release critical)**
- Home: context-aware personal AI Chef, what-to-cook entry, real saved recipes, active Cook resume and equal discovery path to wine.
- Kitchen / Living Cookbook: search, saved recipes, categories, ingredient/time constraints, honest new-user/empty state.
- Recipe detail: ingredients, quantities/portions, steps, saved personal variants, clear **Start Cook**.
- **Cook Mode:** one dominant step; relevant quantities; named timer(s), progress, next/back, pause/resume, help/ask, recovered session, error/offline, tablet layout. Visual design must remain usable with dirty/wet hands.
- AI Chef conversation and contextual entry from a recipe/current step; real loading, quota, failure and retry states, not mock model responses masquerading as live.
- Wine scan + review/confirm, cellar and wine detail, food↔wine pairing; preserve value of existing WineSnap.
- Auth/onboarding, profile, personal Food/Wine Memory inspect/edit/forget, privacy permissions, empty/error/sync states.

**P1 (only if time allows without risking P0)**
- Household preference controls, optional Keto recipe/nutrition presentation, saved ingredient workbench, richer meal plan.
- Design hooks for future photo logging, microphone, nutrition tracking and ketone measurements, **without representing those as shipped**.

For each P0 flow show **happy path and relevant non-happy states**: initial/no data, offline, timeout, denied camera permissions, unsaved edits, long text/wine names, account switching and session recovery. Prioritize a small excellent app over an overloaded one.

## 6. Required deliverables and format

Deliver design in GitHub as **reviewable, buildable and implementable material**, not just prose or screenshots:
1. **Design audit** with current screenshots, list of top 10 UX/UI issues, severity and expected user impact; note what is observed vs inferred.
2. **Two concrete art-direction treatments** for the *same* Home, Recipe, Cook Mode and Cellar screens, showing how the existing selected dark approach can be improved versus an alternative. Owner selects or approves a hybrid.
3. **One coherent design system**: token table / CSS variables, type ramp, spacing, radii, colors/contrast, icons, photography/crops, responsive layout, motion and component states. Avoid diverging variants within the product.
4. **Annotated screen flows** and a clickable prototype or a responsive front-end-only branch/PR using existing code/components where safe. No throwaway duplicated product. Include home/kitchen/recipe/cook/wine/AI and all essential states.
5. **Codex implementation handoff**: prioritized issue list, components/routes/files, acceptance criteria and examples or screenshots with exact reference commit. Clearly identify which tasks Claude will prototype and which Codex will implement to avoid racing over files.
6. **Visual QA rounds** on Codex builds at multiple sizes, with before/after evidence and unambiguous change requests. Track accepted/deferred/rejected comments rather than endlessly restarting visual direction.

Each delivery must be labeled: source/design only, prototype, integrated app, emulator, or physically device-tested. Never claim real release readiness from a mockup.

## 7. Immediate calendar

The owner wants **both Android and iOS ready by January 15, 2027**; external store review may be outside the team's control. Design cannot become the critical path. Plan around these **proposed review checkpoints**:

- **Dec 6–8:** inspect current actual UI; produce concise audit + first two meaningful, distinctive directions (not 10 generic options).
- **By Dec 10:** owner chooses/approves art direction; give Codex design tokens, nav and first P0 components immediately, with no massive rewrite mandate.
- **By Dec 12:** complete P0 Home/Kitchen/Recipe/Cook and Wine screen specs; one coherent system; explicitly resolve camera navigation and Cook Mode behavior.
- **By Dec 15:** visual QA on Android implemented flows; deliver prioritized defects and assets/specs. Work iOS constraints in parallel.
- **Dec 16–29:** iterative Android + iOS visual QA, fix release-blocking UX defects and prepare store screenshots/icons if technically appropriate.
- **Jan 1–15:** polish and regression only unless the owner explicitly approves a change; avoid large design pivots after feature freeze.

If Claude cannot access a live UI, state it and use controlled source builds/screenshots shared by Codex. Do not invent observations or pretend to have opened the owner's local Windows installation.

## 8. Collaboration and guardrails

- Create/maintain one distinct **design workstream** linked to mobile issue #4. Request any coordination needed with Codex through clear GitHub comments and scoped tasks.
- For major UI changes, work on a **separate design branch** with a clean PR; do not amend Codex's PR #3 or `main` directly without an explicit coordination agreement.
- No Lovable. No destructive changes to local Windows runtime or old production, no server access changes, secrets, database migrations, AI provider changes or app store submissions.
- Reuse the existing React/TanStack/Tailwind structures; protect data, routes, accessibility, localization (Swedish and English), and regression tests.
- Track visual quality and real task completion, not just code cleanliness. Owner approves product design, Codex implements and verifies, Claude reviews and iterates.
- Raise a clear tradeoff if visual ambition conflicts with a working Android/iOS launch. **Functional, coherent, excellent core screens beat a broad unfinished redesign.**

## 9. First reply requested from Claude

Do not start by asking for brand names or running another generic moodboard.

Respond with:
- what you confirmed in the latest branch and actual UI;
- the five highest-value design improvements;
- what you will deliver first and where to review it;
- what input from Codex is needed, if any;
- the concrete critical-path impact on January 15.

**Owner's design brief in one sentence:** *Make WineSnap feel like a distinctive, beautifully considered personal kitchen — one that remembers food and wine and becomes exceptionally usable once cooking begins.*
