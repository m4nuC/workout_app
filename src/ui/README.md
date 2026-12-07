# Shared UI kit (`src/ui`)

Import from the barrel: `import { Button, Page, NumberStepper } from '@/ui'`
(or `'../../ui'`). Read-only for feature packages.

Dark, high-contrast, phone-first. Every interactive control is ≥ 44 px tall
(`min-h-11` / `size-11`); `lg` sizes are 56 px, Button `xl` is 80 px (player).

## Theme tokens (Tailwind utilities, defined in `src/index.css`)

| Token | Use |
| --- | --- |
| `bg-bg` | page background |
| `bg-surface`, `bg-surface-2` | cards / raised areas, inputs |
| `border-line` | borders, dividers |
| `text-fg`, `text-muted` | main text, secondary text |
| `bg-accent` + `text-accent-fg` | primary action, selected state, "work" |
| `text-danger` / `bg-danger` | delete, overrun (rest counting past zero) |
| `bg-rest` / `text-rest` | rest screens |
| `text-ok`, `text-warn` | success (records), warnings |

Use `clsx` for conditional classes. Icons: `lucide-react`.

## Components

All props are typed; optional ones in `[]`. Components forward the usual HTML
attributes where noted (`...button attrs`).

| Component | Props | Notes |
| --- | --- | --- |
| `Button` | `[variant: 'primary'\|'secondary'\|'ghost'\|'danger']`, `[size: 'md'\|'lg'\|'xl']`, `[block]`, `[icon]`, ...button attrs | `type="button"` by default. |
| `LinkButton` | same as Button + router `Link` props (`to`, …) | A Link that looks like a Button. |
| `buttonClass(variant?, size?, block?, className?)` | — | Class string to style anything as a button. |
| `IconButton` | `icon`, `label` (aria-label, required), `[variant]`, `[size: 'md'\|'lg']`, ...button attrs | Square 44 / 56 px. |
| `Input` | `[label]`, `[hint]`, `[error]`, ...input attrs | Label wired with `useId`. |
| `TextArea` | `[label]`, `[hint]`, `[error]`, `[rows=3]`, ...textarea attrs | Notes. |
| `Field` | `id`, `[label]`, `[hint]`, `[error]`, `children` | Label + hint wrapper for custom controls. `fieldClass` = input styling. |
| `NumberStepper` | `value: number\|null`, `onChange(n: number)`, `[step=1]`, `[min]`, `[max]`, `[label]`, `[unit]`, `[size: 'md'\|'lg']`, `[disabled]` | − / typeable field / +. Commits typed text on blur/Enter (comma accepted), clamps to min/max, invalid text reverts. `null` shows empty. |
| `DurationInput` | `value: number\|null` (seconds), `onChange(sec: number\|null)`, `[label]`, `[hint]`, `[placeholder='mm:ss']`, `[disabled]` | Shows `m:ss` / `h:mm:ss`. Accepts `mm:ss`, `h:mm:ss`, or a plain number = **minutes** (`4` → 4:00). Clearing → `null`. Commits on blur/Enter. |
| `Select<V>` | `value: V`, `onChange(v: V)`, `options: {value, label}[]`, `[label]`, `[disabled]` | Native select (best on phones). |
| `Switch` | `checked`, `onChange(checked)`, `label`, `[disabled]` | Full-row toggle (`role="switch"`). |
| `Modal` / `Sheet` | `open`, `onClose()`, `[title]`, `children`, `[footer]`, `[size: 'md'\|'lg']` | Bottom sheet on phones, centred dialog ≥ md. Escape / backdrop / × close. Renders nothing when `open` is false. `Sheet` is the same component. |
| `ConfirmDialog` | `open`, `title`, `[message]`, `[confirmLabel='Confirm']`, `[cancelLabel='Cancel']`, `[danger]`, `onConfirm()`, `onCancel()` | Does not close itself: set `open=false` in your handlers. |
| `Card` | `children`, `[to]` (Link), `[onClick]` (button), `[className]` | Rounded surface; interactive when `to` / `onClick` given. |
| `Chip` | `children`, `[selected]`, `[onClick]` (toggle chip), `[onRemove]` (shows ×) | Filters, tags. |
| `Tabs<V>` | `tabs: {value, label}[]`, `value`, `onChange(v)` | Segmented control. |
| `EmptyState` | `title`, `[message]`, `[icon]`, `[action]` | Centred placeholder for empty lists. |
| `PageHeader` | `title`, `[subtitle]`, `[back: string\|true]`, `[actions]` | Sticky top bar. `back="/library"` = link, `back` = history back. |
| `Page` | PageHeader props + `children`, `[wide]` | PageHeader + centred content column (`max-w-3xl`, `wide` = `max-w-5xl`), 16 px padding. Use it for every page. |
| `ExercisePicker` | `open`, `onClose()`, `onPick(exercise)`, `[title]`, `[modes: TrackingMode[]]` | Live list from Dexie; search (name + tags) + category chips. Closes itself after a pick. |
| `WorkoutPicker` | `open`, `onClose()`, `onPick(workout)`, `[title]` | Live list of workouts with search. Closes itself after a pick. |

## Layout notes

- The app shell (`src/app`) adds the bottom nav (phone) / side nav (≥ md) and
  bottom padding for it; pages only render their content (normally `<Page>`).
- `/play/*` pages get no shell: full screen, handle `env(safe-area-inset-*)`
  yourself if needed.
- Inputs use 16 px text so iOS does not zoom on focus.
