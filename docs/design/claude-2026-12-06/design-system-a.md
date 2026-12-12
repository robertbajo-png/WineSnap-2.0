# Design system A "Glöd" — v1 (2026-12-12)

Owner-approved direction: A, evolution of dark concept B (Robert, 2026-12-06).
Label: **design/spec only.** Nothing here is implemented until Codex lands it.
Tokens: [`tokens-a.css`](tokens-a.css) (drop-in for `:root.pilot-ui` in
`src/features/pilot/pilot.css`, same variable names + additive ones).

## 1. Principles
1. **One product, two worlds.** Same components everywhere; only the accent says where you
   are: sage = kitchen, wine = cellar, brass = the AI chef speaking. Never brass for buttons
   or headings that are not AI.
2. **Inspiring when choosing, practical when cooking.** Photography and serif headings on
   Home/Recipe; Cook Mode drops decoration and maximises size and contrast.
3. **Honest states.** Every screen has empty, loading, offline and error designs; copy says
   what happened and what the user can do.
4. **Thumb first.** Primary action in the bottom 30 % of the screen on phones.

## 2. Colour
See `tokens-a.css` for values and measured contrast. Rules:
- Body text: `--foreground` or `--muted-foreground` only. `--subtle-foreground` only for
  captions ≥12 px on `--background`/`--card`.
- `--border` is decorative. Inputs, segmented controls and outline buttons use `--input`
  (≥3:1, WCAG 1.4.11).
- Fills (`--kitchen-fill`, `--wine-fill`) carry `--foreground` text only.
- Destructive actions: `--destructive` text/icon on neutral surface; never a red-filled
  button outside confirm dialogs.

## 3. Typography
Display: Fraunces (OFL-1.1, https://github.com/undercasetype/Fraunces), ship as local
woff2 like the current fonts; weights 400/500 only. UI: Inter 400/500/600/700.

| Token | Font | Size / line | Weight | Use |
|---|---|---|---|---|
| display-xl | Fraunces | 34/37 | 500 | Home greeting |
| display-l | Fraunces | 28/32 | 500 | Recipe, wine title |
| display-m | Fraunces | 21/26 | 500 | Section headings |
| cook-step | Inter | 30/38 (min 26 at 360 px) | 600 | Cook Mode step text |
| cook-timer | Inter tabular | 44/44 | 700 | Active timer digits |
| title | Inter | 17/24 | 600 | Card titles, list primary |
| body | Inter | 15/22 | 400 | Default |
| label | Inter | 13/18 | 500 | Chips, meta, nav ≥11 |
| caption | Inter | 12/16 | 400 | Eyebrows, hints |

Rules: max 2 display sizes per screen; respect OS text size up to 200 % (layouts wrap, never
truncate step text); long wine names wrap to 2 lines then ellipsis in lists only.

## 4. Spacing, shape, elevation
- 4 px grid. Screen gutter 20 px (16 px in Cook Mode). Section gap 20–24 px; in-card 12–14 px.
- Radius: controls 12 px, cards/images 16 px, chips full. (Replaces the earlier 8 px cap.)
- No shadows on dark; separate with surface steps (`background` → `card` → `popover`).
- Touch: `--tap-min` 48 px everywhere, `--tap-cook` 72 px for Cook Mode primary controls.

## 5. Navigation
- Bottom nav (5): **Hem · Kök · Skanna · Källare · Du**. Skanna is an outlined brass-free
  camera key (not a filled disc). Hidden in Cook Mode, Scan and full-screen sheets.
- Max **one** in-page level. Kitchen becomes one scrolling page with sections
  (Pågående, Kokboken, Idéer) and a segmented control *Recept / Matminne*; Veckoplan,
  Familj, Måltider & vin move to a "Mer" list row at the bottom, replacing the select.
- Sync status: show only when not synced (offline/conflict/failed), as an inline banner.
- AI chef is reached from context (Home ask bar, recipe header, Cook Mode button), not a tab.

## 6. Core components
| Component | Spec |
|---|---|
| Button primary | 56 px (48 min), radius 12, `--primary` fill, 17/600 text. One per screen. |
| Button secondary | Same size, `--card` fill, `--input` 1 px border. |
| Icon button | 44–48 px square, radius 12, aria-label required. |
| Ask bar | `--card`, radius 14, brass spark icon, placeholder in muted, mic button 44 px (hidden until voice is verified). |
| Resume strip | `--kitchen-fill`, radius 14, live timer or step, label "Fortsätt". Appears on Home, Kitchen, Recipe when a session exists. |
| Pair row | 4 px wine bar + eyebrow "Från din källare" (`--wine`) + wine name + chevron. Used on Home card, Recipe, Cellar-to-food. |
| Memory note | `--card`, clock icon in brass, "Förra gången …" with link to changes. Only with real revision/memory evidence. |
| Segmented control | 44 px, `--input` border, selected fill `--wine-fill` (cellar) or `--kitchen-fill` (kitchen). Max 4 segments; never wraps. |
| Chip | 36 px high (44 px hit area), full radius, `--input` border. |
| List row | 72 px min, 16 px gap, bottle image in true proportion (26×72), title + meta + count right. |
| Banner | Inline, `--popover` fill, icon + one sentence + one action. Variants: offline, conflict, error, info. |
| Empty state | Display-m heading, one sentence, one primary action. No illustrations. |
| Skeleton | `--card` blocks, 1.2 s shimmer, off with reduced motion. |

## 7. Cook Mode spec (P0)
Route: full-screen, own layout. No app header, kitchen tabs, select, sync row or bottom nav.
Android back / iOS edge swipe = "Lämna" (session saved, no confirm).

Layout top→bottom (390×844 reference):
1. Top bar 48 px: Lämna (X), "Steg 3 av 7" + recipe name (1 line), keep-awake indicator.
2. Segmented progress (one segment per step).
3. Step text `cook-step`; then the step's ingredients as chips with bold amounts, scaled to
   current portions.
4. Timers: active timer card (`--kitchen-fill`, name + 44 px digits + 56 px pause), more
   timers as a horizontal list; "Ny timer" dashed button. A step's suggested timer appears as
   "Starta 08:00 · Blomkål i ugnen" button inside the step.
5. Bottom bar (fixed, safe-area aware): Föregående 72×72 · **Nästa steg** flex 72 h ·
   Fråga kocken 72×72 (brass).

States (all must be designed in implementation):
| State | Behaviour |
|---|---|
| Timer finished | Card turns `--timer-alert` fill with dark text, "Klart: Blomkål i ugnen", buttons Stäng / +1 min; vibration + sound; native local notification when backgrounded. |
| Resumed session | On entry after app restart: banner "Fortsätter där du var · steg 3", timers restored from absolute deadlines. |
| Paused | Timer digits muted + "Pausad"; one tap resumes. |
| Offline | Banner "Offline – allt sparas på telefonen och synkas sen". Never blocks steps/timers. |
| Sync conflict | Existing conflict choice UI, shown as sheet after leaving the step, never mid-step. |
| Last step | Primary becomes "Klar – hur blev det?" → existing feedback flow. |
| Ask chef | Bottom sheet over the step (step stays visible above), context = current step. |
| Tablet / landscape | Two columns: step + ingredients left, timers right; bottom bar spans. |
| Reduced motion | No progress animation; instant step change. |

Platform needs (Codex): keep screen awake while Cook Mode is open; local notification for
finished timers when backgrounded. Voice stays hidden until DEV-09 is verified.

## 8. Motion
Durations 120 ms (press), 200 ms (sheet/step), 280 ms (screen). Easing standard
`cubic-bezier(.2,0,0,1)`. Step change: 200 ms horizontal slide 24 px + fade. Respect
`prefers-reduced-motion`.

## 9. Imagery
Food photos 4:3 or 16:10 crops, never stretched; wine bottles always full proportion on
neutral. Illustrative images are never shown as the user's meal or bottle. No mascots.

## 10. Copy rules (Swedish first)
Short, warm, concrete. Errors: what happened + what to do ("Kunde inte hämta recepten. Du är
offline – sparade recept finns kvar." + "Försök igen"). Do not show "Synkat" when nothing
needs attention. Do not ask a signed-in user to "logga in".
