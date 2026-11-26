# Icon Library Research & Asset Architecture Report

## Executive Summary

We evaluated three MIT-licensed open-source SVG icon libraries for River Workbench (`@tabler/icons`, `lucide-static`, and `heroicons`) and recommend **`@tabler/icons` (`v3.53.0`, installed in `package.json`)** as our single unified icon library, paired with standalone individual `.svg` files under `public/svg/` and CSS `mask-image` rendering (`currentColor`).

This architecture replaces the monolithic `<defs><symbol>` sprite (`public/svg/icons.svg`) and legacy raster assets with clean, self-contained, MIT-licensed or original vector SVG files that render visibly both inside the dark workbench UI and when opened directly in a standalone browser tab.

---

## Candidate Comparison

| Criterion | `@tabler/icons@3.53.0` (Recommended) | `lucide-static` | `heroicons` |
| --- | --- | --- | --- |
| **License** | MIT | ISC | MIT |
| **Catalog Size** | **6,563 SVGs** (`5,509` outline + `1,054` filled across `5,509` icon concepts) | ~1,540+ outline SVGs | 316 icon concepts (outline/solid/mini/micro) |
| **Grid & Stroke** | Consistent `24×24` `viewBox`, `2px` rounded stroke (`outline/`), solid paths (`filled/`) | `24×24`, `2px` rounded stroke | `24×24` (`1.5px` stroke), `20×20` solid, `16×16` micro |
| **Filled Variants** | **1,054 filled icons** (`icons/filled/*.svg`) | Outline only (no dedicated filled set) | Solid + outline (limited catalog) |
| **Poker Domain Coverage** | **Complete native coverage**: `filled/spade.svg`, `filled/heart.svg`, `filled/diamonds.svg`, `filled/clubs.svg`, `outline/cards.svg`, `outline/poker-chip.svg`, `outline/trophy.svg` | Partial (`spade`, `heart`, `diamond`, `club` outline only; lacks filled solid suits) | Missing all poker suit & playing-card icons |
| **UI & Analytics Coverage** | Covers all 41 workbench `IconName` tokens + 4 grading badges (`rosette-discount-check`, `circle-check`, `alert-triangle`, `circle-x`) + `brand-discord` | Good general UI; missing `brand-discord` and filled grading badges | Too small; misses `cards`, `command`, `chart-histogram`, `brand-discord`, `crosshair`, etc. |
| **Standalone `.svg` Support** | Direct standalone `.svg` files per icon in `icons/outline/` and `icons/filled/` | Direct standalone `.svg` files | Direct standalone `.svg` files |
| **Zero-Build Compatibility** | 100% compatible with Bun + Remix 3 static serving & CSS `mask-image` | 100% compatible | 100% compatible |

### Why `@tabler/icons` Wins for River Workbench

1. **Native Poker Suits & Card Geometry**: `@tabler/icons/icons/filled/` provides crisp, optically balanced solid `spade.svg`, `heart.svg`, `diamonds.svg`, and `clubs.svg` on a unified `24×24` grid, plus `outline/cards.svg` and `outline/poker-chip.svg` for hand histories and poker concepts. Neither `lucide-static` nor `heroicons` provides filled poker suits.
2. **Dual Style System (`outline` + `filled`)**: All 41 navigation, toolbar, and menu icons use uniform `24×24` `2px` outline strokes (`icons/outline/*.svg`), while card suits and grading status badges (`best`, `correct`, `alert`, `blunder`) use high-contrast filled geometry (`icons/filled/*.svg`) so status badges remain legible at `18×18` px and suit pips remain sharp at `10×10`–`13×13` px.
3. **Complete Coverage Without Mixed Sets**: Every UI concept — including `brand-discord`, `command` (`⌘` hotkeys), `chart-histogram` (aggregated reports), `report-analytics` (GTO reports), `device-gamepad-2` (Trainer), `target-arrow` (Drills) — exists inside one coherent design language.
4. **Already Installed (`^3.53.0`)**: Zero extra runtime or build-time dependencies are needed.

---

## Standalone SVG & CSS `mask-image` Architecture

### Eliminating `<defs><symbol>` Sprites

Previously, `public/svg/icons.svg` bundled 46+ symbols into one monolithic SVG sprite referenced via `<svg><use href="/svg/icons.svg#..." /></svg>`. That approach had two drawbacks:
- Opening `/svg/icons.svg` in a browser tab rendered a blank white canvas because `<defs><symbol>` elements are non-rendering definitions.
- Every icon `<svg>` in TSX needed per-icon `viewBox` overrides (`CUSTOM_ICON_VIEWBOX`) and external `<use>` cross-references.

### New Individual File Architecture

1. **One Standalone File Per Asset (`public/svg/`)**:
   - **41 UI Icons**: `public/svg/icon-<name>.svg` sourced from `node_modules/@tabler/icons/icons/outline/*.svg`
   - **4 Poker Suits**: `public/svg/suit-{s,h,d,c}.svg` sourced from `node_modules/@tabler/icons/icons/filled/{spade,heart,diamonds,clubs}.svg`
   - **4 Grading Badges**: `public/svg/grade-{best,correct,alert,blunder}.svg` sourced from `node_modules/@tabler/icons/icons/filled/*.svg`
   - **2 Brand Marks**: `public/svg/logo-river-wordmark.svg` and `public/svg/logo-river-tools.svg`
   - **Study plan illustrations** in `public/svg/art/`.

2. **Browser-Visible Standalone Rendering + `currentColor` Masking**:
   - Every icon `.svg` under `public/svg/` replaces `currentColor` with `#1f2937` (preserving `fill="none"` / `stroke="none"` on the invisible `0 0 24 24` bounding path) and contains zero `<defs><symbol>` wrappers. Opening any `/svg/icon-*.svg`, `/svg/suit-*.svg`, or `/svg/grade-*.svg` directly in a browser tab displays a crisp dark `#1f2937` glyph on the default white tab background.
   - In the dark workbench UI, `<WorkbenchIcon>`, `<GradeBadgeIcon>`, and `<CardMini>` render `<span aria-hidden="true" class="rw-svg-icon ..." style={{ WebkitMaskImage: "url('/svg/...')", maskImage: "url('/svg/...')" }} />`. Because CSS `mask-image` samples the SVG's **alpha channel** and paints `background-color: currentColor`, every icon inherits theme tokens (`--palette-primary-main`, `--app-clr-best_move`, hover states, etc.) with zero inline `<path>` elements in `.ts`/`.tsx`.
   - Brand wordmarks (`<RiverWordmarkSvg />`, `<RiverToolsLogoSvg />`) render via `<img src="/svg/logo-*.svg" />` with explicit `#82ded1` emblem + `#f5f5f5` wordmark outlined by a subtle `#09090c` stroke (`paint-order="stroke"`).

---

## Complete Icon Mapping Inventory

### UI Icons (`public/svg/icon-<name>.svg` ← `@tabler/icons/icons/outline/`)

| `IconName` | Output File | Tabler Outline Source | Context |
| --- | --- | --- | --- |
| `study` | `/svg/icon-study.svg` | `school.svg` | Study workspace & tour |
| `reports` | `/svg/icon-reports.svg` | `chart-histogram.svg` | Aggregated flop reports |
| `plans` | `/svg/icon-plans.svg` | `book.svg` | Structured study plans |
| `coaching` | `/svg/icon-coaching.svg` | `presentation.svg` | Pro coaching sessions |
| `spot` | `/svg/icon-spot.svg` | `trophy.svg` | Weekly practice |
| `trainer` | `/svg/icon-trainer.svg` | `device-gamepad-2.svg` | Interactive GTO Trainer |
| `range` | `/svg/icon-range.svg` | `layout-grid.svg` | Range Builder matrix |
| `sessions` | `/svg/icon-sessions.svg` | `list-details.svg` | Practice sessions list |
| `stats` | `/svg/icon-stats.svg` | `chart-pie.svg` | Practice & Analyze statistics |
| `drills` | `/svg/icon-drills.svg` | `target-arrow.svg` | Practice drills & presets |
| `hands` | `/svg/icon-hands.svg` | `cards.svg` | Practiced & analyzed hands |
| `uploads` | `/svg/icon-uploads.svg` | `inbox.svg` | Uploaded hand batches |
| `results` | `/svg/icon-results.svg` | `chart-line.svg` | Winnings & All-in EV curve |
| `gtoReports` | `/svg/icon-gtoReports.svg` | `report-analytics.svg` | Analyze GTO leak reports |
| `custom` | `/svg/icon-custom.svg` | `sparkles.svg` | Custom AI solver |
| `deals` | `/svg/icon-deals.svg` | `discount.svg` | Rakeback & Deals / Tools |
| `upload` | `/svg/icon-upload.svg` | `upload.svg` | Upload hand history drawer |
| `expand` | `/svg/icon-expand.svg` | `arrows-maximize.svg` | Enter focus mode |
| `compress` | `/svg/icon-compress.svg` | `arrows-minimize.svg` | Exit focus mode |
| `help` | `/svg/icon-help.svg` | `help-circle.svg` | Help center & guides |
| `account` | `/svg/icon-account.svg` | `user-circle.svg` | Account menu & profile |
| `subscription` | `/svg/icon-subscription.svg` | `rocket.svg` | Subscription & upgrade |
| `settings` | `/svg/icon-settings.svg` | `settings.svg` | Analyzer game settings |
| `appearance` | `/svg/icon-appearance.svg` | `palette.svg` | Theme & card appearance |
| `hotkeys` | `/svg/icon-hotkeys.svg` | `command.svg` | Keyboard shortcuts |
| `lang` | `/svg/icon-lang.svg` | `language.svg` | Language switcher |
| `logout` | `/svg/icon-logout.svg` | `logout.svg` | Sign out action |
| `chevronDown` | `/svg/icon-chevronDown.svg` | `chevron-down.svg` | Dropdown disclosures |
| `chevronRight` | `/svg/icon-chevronRight.svg` | `chevron-right.svg` | Submenu & action links |
| `discord` | `/svg/icon-discord.svg` | `brand-discord.svg` | Community Discord link |
| `chat` | `/svg/icon-chat.svg` | `messages.svg` | Support chat |
| `suggest` | `/svg/icon-suggest.svg` | `message-plus.svg` | Feature suggestions |
| `mail` | `/svg/icon-mail.svg` | `mail.svg` | Email support |
| `close` | `/svg/icon-close.svg` | `x.svg` | Modal & drawer dismiss |
| `edit` | `/svg/icon-edit.svg` | `edit.svg` | Customize dashboard tiles |
| `search` | `/svg/icon-search.svg` | `search.svg` | Search spots & modes |
| `filter` | `/svg/icon-filter.svg` | `filter.svg` | Filter controls |
| `play` | `/svg/icon-play.svg` | `player-play.svg` | Launch table / play CTA |
| `star` | `/svg/icon-star.svg` | `star.svg` | Starred presets & filters |
| `check` | `/svg/icon-check.svg` | `check.svg` | Active selections & checks |

### Poker Suits & Grading Badges (`@tabler/icons/icons/filled/`)

| Token | Output File | Tabler Filled Source |
| --- | --- | --- |
| Suit `s` (Spades) | `/svg/suit-s.svg` | `spade.svg` |
| Suit `h` (Hearts) | `/svg/suit-h.svg` | `heart.svg` |
| Suit `d` (Diamonds) | `/svg/suit-d.svg` | `diamonds.svg` |
| Suit `c` (Clubs) | `/svg/suit-c.svg` | `clubs.svg` |
| Grade `best` | `/svg/grade-best.svg` | `rosette-discount-check.svg` |
| Grade `correct` | `/svg/grade-correct.svg` | `circle-check.svg` |
| Grade `alert` (`inaccuracy` / `mistake`) | `/svg/grade-alert.svg` | `alert-triangle.svg` |
| Grade `blunder` | `/svg/grade-blunder.svg` | `circle-x.svg` |
