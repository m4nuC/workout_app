# App shell (`src/app`)

Read-only for feature packages.

- `App.tsx` — `createBrowserRouter(routes)` + `RouterProvider` (react-router v8,
  import hooks/components from `'react-router'`).
- `routes.tsx` — the route table from `docs/PLAN.md`. Routes inside
  `AppLayout` get the nav; `/play/:sessionId` and `/play/:sessionId/summary`
  are top-level routes rendered full screen with no nav. Unknown paths show
  `NotFoundPage`.
- `AppLayout.tsx` — bottom nav on phones, side nav on ≥ md (`nav.ts` lists the
  items: Today, Calendar, Workouts, Library, Settings). Both navs have
  `aria-label="Main"`.
- `src/main.tsx` calls `seedIfEmpty()` once on startup, then renders `<App />`.

## Page convention

**Every page component is the file's `default export`**, at the exact path in
the PLAN route table, e.g.

```tsx
// src/features/library/LibraryPage.tsx
import { Page } from '../../ui'

export default function LibraryPage() {
  return <Page title="Library">…</Page>
}
```

Keep the file name and the default export; add any other files/components you
need inside your feature folder. Read route params with `useParams()`
(`exerciseId`, `workoutId`, `sessionId`; the value `new` means "create" for
`/workouts/new` and `/library/new/edit`). Navigate between features only by
path (`<Link to>`, `useNavigate()`), never by importing another feature.

The current placeholders render the page title (and the route param) so every
route is visibly alive.

## Imports

`@/` is an alias for `src/` (configured in `tsconfig.json` and
`vite.config.ts`), e.g. `import { useExercises } from '@/db'`. Relative imports
work too.
