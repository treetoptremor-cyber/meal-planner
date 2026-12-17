# Design: "Still life"

The app is styled as a painter's kitchen table, after Impressionist and Post-Impressionist
painting (Cézanne's still lifes and landscapes, Monet's irises and *Impression, Sunrise*,
Degas, loose watercolour). Food was Cézanne's subject, so a meal planner sits well there.

## Principles
- **Paper, not plastic.** Linen page, cream sheets with grain, pencilled edges and
  hand-cut, slightly uneven corners. No pure white, no pure black.
- **One colour means "do this".** Viridian (`leaf`) is the only filled colour, and only on
  the next action. Everything else is paper.
- **Colour carries meaning.** Ochre for notes and warnings, madder red for danger and
  errors, iris lavender for AI, cerulean (`sky`) for focus and help. Meal slots follow the
  day's light: breakfast ochre, lunch cerulean, dinner iris.
- **Painted, not decorated.** Washes and strokes stay behind the content and never cost
  legibility: body text is at least 4.5:1 on every surface.
- **Phone first.** 375 px wide, tap targets at least 44 px, no sideways scrolling.

## Tokens (src/app/globals.css)
| Role | Token | Value |
| --- | --- | --- |
| Page (linen) | `stone-100` | #f5efe4 |
| Sheet | `stone-50` / `card` | #fcfaf5 |
| Lines | `stone-200`, `stone-300` | #e9e0d0, #d4c7b1 |
| Muted text | `stone-600` | #5c5967 |
| Ink | `stone-900` | #23232e |
| Action | `leaf-700` / `paint-leaf` | #2e5d49 |
| Link | `leaf-800` | #244a3a |
| Notes | `ochre-50…900`, `wash-ochre` | |
| Danger | `madder-50…900` | |
| AI, dinner | `iris-*` | |
| Focus, help, lunch | `sky-*`, `wash-sky` | |

Type: **Fraunces** (soft axis on) for headings, **Figtree** for everything else. Both are
self-hosted from `src/app/fonts/` under the SIL Open Font License.

Utilities: `card` (a sheet of paper), `paint-leaf` (primary button), `paper-button`
(secondary), `wash-ochre`, `wash-sky`, `brushed` (stroke under the current tab).
Shared class strings live in `src/components/ui.tsx`. Decorative paintings are in
`src/components/art.tsx` and are always `aria-hidden`.
