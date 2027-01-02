# Design System — Responsive & iOS-First

The household uses iPhones. The app is a website. Everything below exists
because that combination has sharp edges that desktop-first development does
not reveal until someone opens it on a phone.

Related: `docs/superpowers/specs/2026-09-02-family-hub-design.md` §4

---

## 1. Non-negotiables

| Rule | Why |
| ---- | --- |
| **`100dvh`, never `100vh`** | On iOS Safari `100vh` is the height *without* the toolbar. Use `vh` and the bottom of every full-height screen sits under the browser chrome. `dvh` tracks the visible viewport. |
| **Respect safe areas** | `padding-bottom: env(safe-area-inset-bottom)` on the bottom nav, `env(safe-area-inset-top)` on the header. Otherwise the home indicator sits on top of the primary action. |
| **44 × 44 px minimum touch target** | Apple HIG minimum, and also the WCAG AA target size. Applies to icon buttons, which are the ones that get this wrong. |
| **`font-size: 16px` minimum on inputs** | Anything smaller makes iOS Safari zoom on focus and the layout never fully recovers. |
| **No hover-only affordances** | Touch has no hover. Any information behind `:hover` is invisible on the primary device. |
| **`-webkit-tap-highlight-color: transparent`** plus a real `:active` state | The default grey flash looks broken; removing it without an `:active` state makes taps feel dead. |
| **`overscroll-behavior: contain` on scroll containers** | Prevents the whole page rubber-banding when a list is scrolled to its end. |
| **`touch-action: manipulation`** | Removes the 300 ms double-tap-zoom delay on buttons. |
| **No `position: fixed` inside a scrolling container** | iOS Safari positions these unpredictably during momentum scroll. Fixed elements attach to the viewport root only. |

---

## 2. Layout

Mobile-first. Breakpoints are Tailwind defaults; only two matter in Phase 1.

| Width | Layout |
| ----- | ------ |
| `< 768px` | Single column. Bottom tab bar. Full-screen sheets for forms. Cards stack. |
| `≥ 768px` | Two columns on the dashboard. A collapsible sidebar replaces the tab bar. Family forms become centred modals, max width `32rem`; personal forms are a panel from the right edge. |
| `≥ 1024px` | Pages split: the content on the left, a `22.5rem` column with the actions and figures on the right. |
| `≥ 1280px` | A page that marks itself `data-wide` uses up to `90rem`; the others stay at `72rem` (family) or `64rem` (`/finanzas`). The personal space uses up to `110rem`: see §9C. |

Content gutter `1rem` on mobile, `1.5rem` from `md` up. Space goes in multiples
of 8px. 4px is only for what reads as one thing: an icon and its text, or two
lines of the same item. The padding inside a control is its own business.

**What a page is about comes first.** On a phone, settings, links and summaries
that are not for today go after it, folded if they are long. Filters fold behind
`FilterButton`.

**Use the width by adding columns, not by stretching.** Lists of cards gain
columns; a row never puts a name and its amount a whole screen apart. A detail
page (`GoalDetail`, `DebtDetail`) has its summary on top, its history below in a
`HistoryCard` that scrolls by itself, and its actions on the right.

**A phone shows the first few, and says how many there are.** Long lists start
with five and end in "Ver los N". Editing or deleting a row waits behind
"Editar" or "Corregir". Nothing is hidden without a button that brings it back.

**Text at 200 % must fit at 390px.** A row with a name and an amount uses
`flex-wrap`: the amount goes down a line, and is never cut. A long name takes two
lines (`line-clamp-2`), not an ellipsis on the first. A button in a row that wraps
needs `!min-w-fit`, or the global 44px minimum lets it shrink under its own text.

---

## 3. Navigation

Two spaces, each with its own menu. A **Personal / Familia** switcher moves
between them; a member whose personal space was closed never sees it, and
`/personal/*` and `/finanzas/*` answer 404 for them.

**One registry.** `lib/modules.ts` lists every module: key, name, icon, address,
space and group. The sidebar, the phone bars and `locate()` read it, so a new
module is one entry there. `useModules()` is the only place that decides which
modules a member sees.

**Modules** of the personal space, behind a button per group and in this order:

| Group | Module | Opens | Stays active on |
| ----- | ------ | ----- | --------------- |
| Finanzas | Resumen | `/personal/finanzas` | `/finanzas/movimientos/*` |
| Finanzas | Ahorros | `/finanzas?tab=savings` | `/finanzas/ahorros/*` |
| Finanzas | Deudas | `/finanzas?tab=debts` | `/finanzas/deudas/*` |
| Finanzas | Tarjetas | `/finanzas/tarjetas` | `/finanzas/tarjetas/*` |
| Finanzas | Presupuesto | `/personal/presupuestos` | |
| Finanzas | Préstamos | `/finanzas/prestamos` | |
| Espacio | Gym | `/personal/gym` | `/personal/gym/*` |
| Espacio | Viajes | `/personal/viajes` | |
| Espacio | Listas | `/personal/listas` | |
| Espacio | Notas | `/personal/notas` | |

A group with a single module leads straight to it, and one with none is not
drawn. The mark is on the module, or on its group while that one is closed.

**A module that is off** leaves both menus and every shortcut to it, and
`ModuleGate` answers any of its addresses with what it is, that nothing was
deleted and, for whoever may, the button that brings it back. The totals never
change: a card's debt still counts. Without `Resumen`, `Registrar movimiento`
goes too, and the space opens on the first module left. When the API does not
answer, everything is shown.

**Family space:**

| Tab | Opens | Stays active on |
| --- | ----- | --------------- |
| Inicio | `/` | |
| Pozo | `/aportes` | `/aportes/*`, `/hogar/gastos` |
| Tareas | `/tareas` | `/tareas/*`, `/ajustes/ausencias` |
| Hogar | `/hogar` | `/hogar/miembros/*` |

**Mobile: bottom tab bar.** The family space shows its four tabs. The personal
space holds groups, not pages: a raised circle for each one, with
`Registrar movimiento` in the middle. A circle pours out its modules; its own
button, spinning into place where the circle was, closes them, and so do Escape,
a touch outside and going to any page. Settings are reached through the profile
in the header.

`/finanzas` without one of those tabs, `/finanzas/nuevo` and
`/finanzas/movimientos` are old addresses: they redirect to
`/personal/finanzas`, keeping a valid `?mes=`.

**Personal money stays in Personal.** The family space shows shared money only:
contributions, the pot and the household ledger. The one exception is
`/hogar/miembros/[id]`, which shows what that member chose to share.

`locate()` in `lib/navigation.ts` decides the active tab for every menu. Never
compare paths inside a menu.

**Settings** are not a tab. They open from the profile (avatar at the top right
on mobile, foot of the sidebar on desktop) and mark no tab and no space. The
light or dark theme is chosen there, under Visualización; nothing floats over
the page to change it.

The tab bar is `position: fixed; bottom: 0` with safe-area padding, and the
page reserves `padding-bottom` equal to its height plus the inset. In the
personal space the page itself scrolls, so anything `sticky` at the bottom
must clear the tab bar.

**Theme.** `Apariencia` spreads the new theme from the option pressed: a lumpy
stain creeps to the corners (`lib/liquid.ts`, 0.9 s). A touch anywhere finishes
it. With reduced motion, or without view
transitions, it changes at once.

**Desktop:** both spaces share one left sidebar (`layout/AppSidebar`): the
space switcher on top, the modules, the profile at the foot. A group opens its
modules under its button, pushing the menu down and never over the page. Several
can be open; after going to a page only the group of that page stays so. Escape
closes the one that has the focus. In a short window only the modules scroll,
with a shade where there are more: the profile and signing out stay in sight. It
collapses to icons, each naming itself in a tooltip on hover and focus. The choice lives in
the `fh-sidebar` cookie so the server renders it without a flash. Personal's
carries the notices bell.

**Nothing floats over the content** beyond the circle's rim: a button above the
tab bar covers whatever amount is under it. On a phone, recording a movement is
the middle item of the bottom bar, `Registrar movimiento`; it is an action, so it
never marks a tab. From `md` it is `Nuevo movimiento` in the page's header. Both
open `?registrar=1` on `/personal/finanzas`. Creating anything else (a goal, a
debt, a household expense, a chore, a routine) is an `AddButton` by the page's
title, in both spaces. The one exception is the timer of a gym session, which
stays in sight above the tab bar while training.

**Settings** sit in one frame (`ajustes/SettingsPage.tsx`), at most `64rem` wide,
with their cards side by side from `lg`.

**One way back**: `PageHeader`, an arrow and the trail from `lib/breadcrumb.ts`.
A page reached from somewhere its address does not say, such as
`/ajustes/ausencias`, gets its trail there. No page writes its own back link.

**A panel worth coming back to lives in the address** (`useUrlPanel` in
`lib/urlPanel.ts`): `?ver=movimientos`, `?ver=ejercicios`, `?registrar=1` and
`?avisos=1`. Back closes it instead of leaving the page, and reloading keeps it.
`?mes=` survives them.

**The bell is in Personal only**, beside the profile in the header or atop the sidebar: the notices are
one member's own. The number on it is `--danger` when something is overdue or
over its limit and `--warning` otherwise, and its accessible name says how many.
Each notice says its state in words and leads to its card, debt or budget. Any
successful change reads them again (`lib/query.tsx`), so no form has to.

---

## 4. Color tokens

One palette for the whole app: Personal and Familia use the same colors, in
light and dark. The tokens are CSS custom properties in
`apps/web/src/app/globals.css`, in three blocks: `:root`, the system's dark
scheme, and `[data-theme="dark"]` for the choice made in Ajustes. The two dark
blocks are identical. `personal.css` defines no color.

Semantic names only — no component may reference a raw hex value.

| Token | Light | Dark | Use |
| ----- | ----- | ---- | --- |
| `--bg` | `#F5F5F7` | `#0A0A0B` | Page background |
| `--surface` | `#FFFFFF` | `#121214` | Cards and panels |
| `--surface-sunken` | `#EFEFF2` | `#18181B` | Wells, tracks, the private block |
| `--border` | `rgb(0 0 0 / 0.07)` | `#27272A` | Decoration: card edges, dividers |
| `--outline` | `#7F7F85` | `#7C7C82` | The edge of an input, select or textarea |
| `--text` | `#1D1D1F` | `#F5F5F7` | |
| `--text-muted` | `#66666B` | `#A1A1A6` | |
| `--brand` | `#0F766E` | `#2DD4BF` | Action or progress |
| `--brand-contrast` | `#FFFFFF` | `#0A0A0B` | Text on brand, brand-pressed and danger |
| `--brand-pressed` | `#0B5B55` | `#14B8A6` | :active; there is no hover state |
| `--brand-tint` | `#E1F2F0` | `#12332F` | Quiet wash behind pills and chips |
| `--income` | `#137333` | `#4ADE80` | Money in |
| `--expense` | `#1D1D1F` | `#F5F5F7` | Money out: normal, so it reads as text |
| `--savings` | `#1D4ED8` | `#60A5FA` | |
| `--debt` | `#9333B0` | `#D58CF0` | Debt only |
| `--private` | `#66666B` | `#A1A1A6` | The locked state, deliberately grey |
| `--danger` | `#B91C1C` | `#F87171` | Error, overdue, limit exceeded, delete |
| `--warning` | `#8A5300` | `#FBBF24` | Needs attention, nothing failed |
| `--success` | `#137333` | `#4ADE80` | Done, healthy, paid |
| `--chart-neutral` | `#C9C9CF` | `#48484C` | Expenses in the split bar of the month; land on the travel map |
| `--glass` | `rgb(255 255 255 / 0.72)` | `rgb(18 18 20 / 0.72)` | Header, tab bar and sheets of the personal space |
| `--card-shadow` | two soft layers | `none` | Every card, through `hub-card` |

Each block also sets `color-scheme`, so native date pickers and selects follow
the theme.

**Each color has one meaning:**

- `brand` is an action or progress, never a problem.
- `danger` is an error, something overdue, a limit exceeded, or deleting.
- `warning` asks for attention when nothing has failed.
- `debt` is only for debt.
- An ordinary expense is never red.
- `outline` is the edge of a field; cards and buttons keep `border`.
- A label on a tinted card sits on `surface`: on the tint it falls below 4.5:1.

There is no `--private-panel` and no `--skeleton`: the private block paints on
`--surface-sunken`, and skeletons are deliberately rejected for that state
(§7). The dark `--surface-sunken` must differ from `--bg`, or every sunken
panel disappears.

Tailwind v4 reads these from CSS through `@theme inline`, so **a class whose
token is missing compiles to nothing and fails silently.** `tokens.test.ts`
scans every `.tsx` for semantic colour classes and fails if any lacks a token —
that guard exists because this exact defect shipped once. It also checks the
table above.

**Every pairing must hit WCAG AA 4.5:1 for text and 3:1 for UI boundaries, in
both schemes.** `tokens.test.ts` checks it.

Color never carries meaning alone: income and expense also differ by sign,
icon, and label, because roughly 1 in 12 men has a color vision deficiency and
the household has men in it.

---

## 5. Typography

System font stack — it renders instantly, matches the OS, and needs no
download budget:

```css
font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto,
             "Helvetica Neue", Arial, sans-serif;
```

| Token | Size / line-height | Use |
| ----- | ------------------ | --- |
| `display` | 40px, 700 | The one number a screen is about |
| `heading` | 28px, 700 | Page and sheet titles; `display` when the amount is long |
| `figure` | 22px, 700 | A figure inside a card; icons of the tab bar |
| `title` | 18px, 600 | A card that stands for one thing |
| `body` | 16px, 400 | Reading text, fields, panel titles |
| `label` | 14px, 500 | Rows of a list, buttons, form labels |
| `caption` | 12px, 400 | Dates, helper text, tab labels |

No other size, and nothing below 12px; `typeScale.test.ts` checks it. Tailwind
has no class for 22, 28 and 40px: write `text-[1.375rem]`, `text-[1.75rem]` and
`text-[2.5rem]`, the only sizes written out. A long amount goes down a size, or
follows the screen with `min(2.5rem, 11.5vw)`: it is never cut.

**Monetary figures use tabular numerals** (`font-variant-numeric: tabular-nums`).
Without it, columns of amounts visibly jitter and comparison gets harder.

---

## 6. Money presentation

| Rule | Detail |
| ---- | ------ |
| Formatting | `Intl.NumberFormat('es-CO', {style:'currency', currency:'COP', maximumFractionDigits:0})` → **`$ 2.000.000`, with the space after the symbol kept.** The design uses it throughout. Do **not** strip whitespace from the formatter's output — an earlier draft of Plan 4's `formatMoney` did exactly that. |
| Negative | `−$ 890.000` — true minus (U+2212) **before** the symbol, space after it. |
| Source | The API sends `amount_minor` integers. The client formats. **The client never does arithmetic on money** — totals come from the server, where they are computed in integers. |
| Input | `inputmode="numeric"`, live thousands grouping as the user types, caret preserved on reformat. No spinner arrows, no `type="number"` (its mobile keyboard and validation are both wrong for currency). |
| Emphasis | Amounts are the largest text in their row. A transaction row is amount-first in the visual hierarchy, description second. |
| Sign | Income `+$50.000` in `--income`, expense `−$50.000` in `--expense`, with the true minus sign `−` (U+2212), not a hyphen. |

---

## 7. Privacy UI

The visibility model only works if members understand it at a glance. It gets
first-class components.

### `<VisibilityBadge level>`

| Level | Label | Icon | Color |
| ----- | ----- | ---- | ----- |
| `private` | Privado | lock | `--private` |
| `summary` | Resumen | closed eye | `--text-muted` |
| `public` | Público | eye | `--brand` |

### `<PrivateBlock member?>`

Renders where a private module would appear on another member's card. A muted
panel on `--private-panel` reading **"Privado"** with a lock icon — **not** a
blurred number, not a skeleton, not a `$—`. A blurred or placeholder figure
invites people to guess at a magnitude, and a skeleton implies data is loading
and will arrive.

**When the owner is known, a second line names them:**

> Privado
> *Julián decidió no compartir este monto*

That line matters more than it looks. "Privado" alone reads as the app hiding
something; naming the person reframes it as *their decision, respected* — which
is exactly what it is, and the difference between a member feeling surveilled
and a member feeling safe entering real numbers.

The lock icon and the word say the same thing twice on purpose, so colour never
carries the message alone.

### The settings screen

Shows each of the four modules with its level, and beneath them, in plain
Spanish, exactly what the household currently sees. It must render the
disclosure verbatim from the API (`/me/visibility`):

> Tus aportes y los gastos que pagas para el hogar los ven todos. Tu
> configuración controla quién ve tus ingresos, gastos, ahorros y deudas.

Copy lives with the rules, not in the component, so the two cannot drift apart.

---

## 8. Component inventory (Phase 1)

**Primitives** — `Button` (primary / secondary / ghost / danger), `Input`,
`MoneyInput`, `Select`, `DatePicker` (native `<input type="date">` on mobile;
iOS's own picker beats anything custom), `Textarea`, `Switch`, `Badge`,
`Avatar`, `Card`, `Sheet` (full-screen on mobile, modal ≥ md), `Tabs`,
`EmptyState`, `Skeleton`, `Toast`.

**Domain** — `MoneyDisplay`, `TransactionForm`, `CategoryPill`,
`GoalCard` (with progress ring), `DebtCard`, `LoanCard` (renders from the
caller's perspective — receivable or payable from the same row), `MemberCard`,
`MemberAvatarGroup`, `ContributionProgress`, `VisibilityBadge`,
`VisibilitySettingsForm`, `PrivateBlock`, `PeriodSelector`.

**Layout** — `AppShell`, `HubShell`, `AppSidebar`, `BottomTabBar`, `HubBottomBar`,
`PageHeader`.

### One of each

| Thing | Rule |
| ----- | ---- |
| Card | `Card`, or the `hub-card` class: 20px corners, `--card-shadow`, `p-4`. `flush` when it holds a list. Rows inside a card are divided by a line; they are not cards. |
| Field | Sunken background, 12px corners, `--outline`. `globals.css` does it for every field; `field-bare` is for one inside a box that already is the field. |
| One choice out of a few | `Segmented`. The chosen one is lifted and in `--brand`. |
| Something on or off | `Switch`, applied at once. Off is `--outline`, on is `--brand`. |
| Views of a page | `Tabs`, or `LinkTabs` when each has its address. Same look. |
| Filters | Chips; the chosen one is filled with `--brand`. |
| Quiet action | `--brand-tint` behind `--brand` text. Never to say that something is chosen. |
| Closing, removing, revoking | `ConfirmButton`: it asks in place and the focus goes to "No". |
| Date | "30 dic 2026", from `lib/dates.ts`. Never `2026-12-30`. |

`surfaces.test.ts` checks cards and fields.

### Icons

One set: [Phosphor](https://phosphoricons.com) 2.1.1 (MIT), copied as paths into
`ui/Icons.tsx`; there is no icon package. Regular weight, `currentColor`, `1em`,
`aria-hidden`. The active tab uses the `filled` weight.

- An icon says what a thing is. A circle, square or diamond says nothing, so
  none stands for a menu or a section. A small color dot in a legend is fine.
- Arrows are icons too, never the characters `›`, `‹` or `▾`.
- No two modules of a space, nor two groups, share an icon: Finanzas wallet, Espacio heart, Resumen
  rising line, Ahorros piggy bank, Deudas hand
  with coins, Préstamos handshake, Gym dumbbell, Viajes map, Listas checklist, Notas sheet,
  Inicio house, Pozo coins, Tareas checklist, Hogar people.
- Each category can choose its icon from `ui/categoryIcons.ts` (stored in
  `category.icon`). Without a choice, `CategoryIcon` picks by the category's
  name, ignoring case and accents; an unknown name gets a tag.
- A movement whose description names a known brand (`lib/merchants.ts`) wears
  that brand instead of its category. Logos come from Simple Icons (CC0),
  copied as paths; a brand without one gets its initial on the brand color.

---

## 9. Screen inventory (Phase 1)

| Route | Screen |
| ----- | ------ |
| `/login`, `/registro` | Auth |
| `/recuperar`, `/restablecer` | Ask for a password reset link, and use it |
| `/onboarding/hogar` | Create a household or join with a code |
| `/bienvenida` | A new member chooses their modules, then tours only those (see §9E) |
| `/` | Family home — contribution progress, pot, household expenses by category, each member's contribution to the open period |
| `/personal/finanzas` | Own income, expenses, what is due and savings goals (see §9C) |
| `/personal/presupuestos` | The plan of the month, line by line, and the limits per category with `?vista=categorias` (see §9C) |
| `/personal/gym` | Today's routine and the week, Monday to Sunday; lb or kg. Starts a session, or goes on with the open one |
| `/personal/gym/sesion/[id]` | One session, for one hand: a table per exercise with a row per set (the same set of the last time, weight, reps over its goal, done), the timer, records at the end. Works without a signal and says "Guardado" or "Pendiente" |
| `/personal/gym/historial` | The finished sessions by month; each one opens, and is corrected or deleted there |
| `/personal/gym/rutinas/[id]` | Create or edit a routine and its exercises. Leaving with unsaved changes asks first |
| `/personal/gym/importar` | Reads a routine from a CSV, reviews it and only then saves it |
| `/personal/gym/ejercicios` | The exercise catalog, and the member's own exercises. Filters by muscle from its list or from a map of the body |
| `/personal/gym/ejercicios/[ref]` | One exercise: drawings, muscles, steps and tips, its chart, its records and the last sets. Whatever it lacks is left out. Reached from the preview in the catalog, the routine and the training |
| `/personal/gym/progreso` | The last 12 weeks: trainings of each one, sets per muscle on a map of the body with the same in a list, and the records broken |
| `/personal/viajes` | A world map of where one was and wants to go, the figures, and the list with the same places (see §9D) |
| `/personal/listas` | One's own lists and, with `?lista=<id>`, what is in one: to buy, to watch or read, or only to tick (see §9F) |
| `/personal/notas` | One's own pages in a tree: favourites, areas, and pages inside pages. `?nota=<id>` opens a page (see §9G) |
| `/finanzas?tab=savings`, `/finanzas?tab=debts` | Own savings goals; own debts, cards and loans |
| `/finanzas/movimientos/[id]` | One movement: detail, edit, delete |
| `/finanzas/prestamos` | Loans between members, both perspectives |
| `/aportes` | Current contribution period, per-member progress, record a contribution |
| `/hogar` | Members, roles, invite codes |
| `/hogar/miembros/[id]` | Another member's finances, rendered at the resolved level |
| `/ajustes/modulos` | Which modules one uses, and the household's, which only an administrator switches |
| `/ajustes/privacidad` | The visibility settings screen |
| `/ajustes/perfil` | Own profile |
| `/ajustes/avisos` | Whether notices also arrive by email, and which |

---

## 9B. Specifics carried over from the published design

Reconciled from the Spec artifact (`docs/design-index.md`). Where these differ
from the rest of this document, these win — they are what the design actually
decided.

| Element | Spec |
| ------- | ---- |
| Button height | **48 px** actual, against a 44 px minimum touch target. All four variants. |
| Button states | normal · pressed · disabled. **No hover state exists**, in any variant. |
| Password inputs | Always `PasswordInput`: an eye button shows what was typed. Hidden to begin with. |
| Text inputs | 16 px minimum so Safari does not zoom on focus. |
| Date input | Native iOS picker, displayed `d/m/aaaa` in `es-CO`. |
| Money input | Dot grouping, no decimals, numeric keypad. |
| Transaction rows | The icon is the category's; the kind is in the sign (`+` or `−`) and, in a table with both kinds, in a word. Colour is the third signal, never the first. |
| Debt rows | Show installment progress inline in the list — `2 sep · 14 de 36` — not only inside the expanded card. **Plan 5 task 10 puts `InstallmentSummary` in `DebtCard` only; the list row needs it too.** |
| Error state | Two actions, not one: **Reintentar** and **Ver sin conexión**. |
| Empty state | One sentence plus the action that fills it — e.g. "Todavía no hay movimientos en septiembre." / "Registrar el primero". |

### Visibility levels, in the design's own words

Use this copy on the settings screen and the badges:

- **Privado** — nadie más lo ve.
- **Resumen** — los demás ven que existe y su efecto en el total, no el detalle.
- **Público** — lo ve toda la familia.

---

## 9C. The personal hub

`/personal/*` has its own look, defined in `apps/web/src/app/personal.css` and
scoped to `[data-space="personal"]`. It overrides the tokens of §4, so shared
components restyle themselves there and the family space never changes. Cards,
fields and sizes are the same in both (§5, §8). Three rules of this document are relaxed, **only inside the hub**:

- **The screen is the frame** from 1280px: the dashboard and a `22.5rem`
  column of movements fill `100dvh`, and each scrolls by itself.
- **Hover exists, as decoration.** It sits behind `@media (hover: hover)` and
  never reveals anything.
- **One accent.** Income and expense use the text colour and differ by sign and
  label. `--brand` marks the main action, selection and progress; an exceeded
  budget is `--danger`.

`--outline` is the edge of a control (3:1 or more). `--border` is decoration and
is not enough for one. Motion uses `cubic-bezier(0.22, 1, 0.36, 1)`: 200ms press,
250ms filters, 300ms sheets and module changes. `personalTokens.test.ts` checks
palette, contrast and scope.

**Never render a sheet inside a `hub-glass` element.** `backdrop-filter` makes it
the containing block of `position: fixed` children, so the sheet would be
trapped inside it. A sheet over another one is `stacked`: solid, because glass
never lies on glass. Escape closes only the one on top.

### The order of `/personal/finanzas`

What matters first, the detail after:

1. **Te queda este mes**: the remainder, its state in words, a bar split by the
   server's own amounts, what came in and went out, and four quick actions:
   Gasto, Ingreso, Abonar ahorro, Pagar tarjeta.
2. **Próximos pagos**: debt installments, card statements and recurring
   expenses, as `GET /me/hub/upcoming` returns them.
3. **Metas de ahorro**: what each holds against its target.
4. **Movimientos**: by day. The right-hand column from 1280px, the full width
   below that; five on a phone, the whole month in a sheet.
5. **En qué se fue**: categories and six months.

Budgets have their own page. The entry form is a panel, never a column.

**Rankings are bars, not a pie.** Shades of one color cannot be told apart;
lengths can.

### The order of `/personal/presupuestos`

Before a plan there is one button, and three questions: what comes in, what is
paid every month, what is for living and saving. Then, the same every month:

1. What is left if the plan is kept, what is done and what comes next. Beside
   the list from `xl`, above it below that.
2. "Sin presupuesto", only while a movement has no line.
3. One card per section, in the member's own order. A row has its plan, what
   really happened and one action; its day and what is missing show when the
   card has room (container queries, not the viewport). On a phone the action
   takes the place of a real amount still at zero.
4. How what is left comes out, section by section.

Debts and cards are read from their modules and never written here. Every
amount, sums included, comes from the server.

---

## 9D. The travel map

An SVG of our own, without a map library or service. Its data is
`public/travel/map.v1.json`, written by `scripts/build-travel-map.mjs`.

- **One accent.** Estuve is filled with `--brand`; Quiero ir is `--brand-tint` with
  a dashed `--brand` edge; the rest is `--chart-neutral`. Vivo aquí is a dot with a
  ring. The legend is always in sight.
- **The map is never the only way.** The list holds the same places, and each
  country in it opens the same card a tap on the map does.
- Without zoom, one finger scrolls the page. Two fingers, the buttons and the
  trackpad zoom; once closer, one finger moves the map.
- Only strokes, colors and the transform of one group move. No blur or filter.
- **Ver mi recorrido** lasts 15 seconds at most and can be stopped. It plays by
  itself once per session, and never with `prefers-reduced-motion`.
- Removing a place does not ask: the toast offers **Deshacer**.

---

## 9E. The welcome and the guided tour

A new account lands on `/bienvenida`, chooses its modules and tours those. An
existing one keeps everything on and gets a single card, "Conoce Orbit", that
blocks nothing. Whoever cannot switch the household's modules is told which are
active. **Ajustes → Preferencias** repeats the tour, whole or one module.

- **One place to write it.** `lib/tour/content.ts` holds up to three steps
  per module, and `lib/moduleInfo.ts` the sentence its switch and the welcome
  share. Both are typed by the module registry: a new module does not compile
  without its entry.
- **Anchors are `data-tour` attributes**, never classes or texts. Moving a card
  takes its attribute along; `tourContent.test.ts` fails if one is lost. A step
  whose anchor is not on the screen is skipped, and nothing invents data for it.
- **It never starts by itself**, except right after choosing. Closing it keeps
  the place, and "Sigue tu recorrido" offers it again.
- driver.js draws it, loaded only when a tour runs. `tour.css` gives it the
  tokens of §4, and reduced motion takes its animation away.

---

## 9F. Lists

Three kinds: to buy, to watch or read, and only to tick. Each asks for what it
has and nothing else.

- On a phone the lists come first and one takes their place; from md up they are
  beside each other. The open one is in the address, so Back and reloading work.
- **Every total is the API's.** What is on its way out is named in `?except=`, so
  the total already goes without it.
- **Nothing asks before going.** It leaves the screen, and it is deleted when its
  notice closes or on leaving the page. Only one notice at a time.
- **Ticking never records an expense.** The notice offers it, and the same
  `QuickEntry` opens filled. With Finanzas off it is not offered.

---

## 9G. Notes

- On a phone the tree and a page take turns; from md up the tree stays beside the
  page. Which one is open is in the address, so Back and reloading work.
- **A page is inside an area or inside another page**, up to 20 levels. The tree
  remembers which branches were open. From md up a page is dragged, between two
  others or onto one; "Mover a" does the same from a phone and the keyboard.
- **Saves by itself**, a second after the last key and on leaving. Only one save
  of a page at a time, and the next one waits for its answer. It says
  "Guardando…", "Guardado" or "No se pudo guardar", with what was written still
  there. Nothing moves, deletes or changes page until what is pending is saved.
- **Another screen saved first: it asks.** Keep this one, use the other, or save
  this one apart. Never replaced in silence.
- **Opening is not writing.** A page that was only read or touched saves nothing.
- **Deleting goes to the trash**, with the pages inside, for 30 days. Taking the
  block of a page away from the text deletes that page, so it says so, with
  "Deshacer".
- The text is blocks, never HTML: whatever is pasted goes through the schema of
  the editor, and what does not fit becomes text. Links are only http and https.
  A page with a block this version does not know opens to be read, not written.
- The six colors (`--note-*`) are backgrounds under the normal text color, for a
  block, a row of a table or some words. None of them means anything by itself.
- `/` opens the blocks and `@` the pages, from md up over the text and on a phone
  over the keyboard. The options of a block are in its handle at the left, in the
  bar of a phone and in Ctrl+/.
- **All of it from the keyboard.** Shift+Tab leaves a list without changing it, and
  Ctrl+Enter ticks the box of its line or opens its toggle.
- The editor loads when a page opens, never with the tree.
- On a phone the format bar takes the place of the module bar while writing, over
  the keyboard, and touching it does not close the keyboard.
- A wide table scrolls in its own box. Nothing else moves sideways.

---

## 10. States

Every list and card must define four states, and the empty state is the one
that gets skipped:

1. **Loading** — skeletons matching final layout dimensions, so nothing shifts.
2. **Empty** — an icon, one sentence of Spanish, and the action that fills it.
   A new household is entirely empty screens; they are the first impression.
3. **Error** — what failed and a retry. Never a raw error `type` slug.
4. **Populated**.

**Every mutation is optimistic with rollback on failure**, and a toast on
error. Financial entry happens in short bursts standing in a kitchen; waiting
on a spinner per transaction is how an app stops being used.

---

## 11. Accessibility

- WCAG 2.1 AA contrast in both color schemes.
- Every input has a real `<label>`. Placeholders are never labels.
- Focus is always visible: `:focus-visible` with a 2 px `--brand` ring.
- Sheets and modals trap focus and close on `Escape`.
- Every page has one `h1`. On a detail page it is the name of the thing
  (`titleAs="h1"` on its card).
- Live regions announce toasts.
- `prefers-reduced-motion` disables transitions.
- Icon-only buttons carry `aria-label` in Spanish.
- The page language is `<html lang="es-CO">`.

---

## 12. PWA

- `manifest.webmanifest`: name "Family Hub", `display: standalone`,
  `theme_color` `#0F766E`, 192/512 px icons plus a maskable icon.
- `apple-touch-icon` and `apple-mobile-web-app-status-bar-style` — iOS ignores
  parts of the manifest and reads these meta tags instead. Devices keep the icon
  they saw at an address: a new drawing gets new file names, the old addresses
  rewrite to them in `next.config.ts`, and the cache in `sw.js` gets a new name.
- Service worker caches the app shell; API responses are **never** cached to
  disk. A cached financial response is a copy of private data sitting in
  browser storage after a member's visibility setting has changed.
- An "Add to Home Screen" prompt appears once, dismissible. Phase 3 needs it
  installed for Web Push, so the habit is worth establishing early.
