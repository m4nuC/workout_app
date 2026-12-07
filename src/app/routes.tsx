import type { RouteObject } from 'react-router'
import CalendarPage from '../features/planner/CalendarPage'
import ExerciseEditPage from '../features/library/ExerciseEditPage'
import ExercisePage from '../features/library/ExercisePage'
import LibraryPage from '../features/library/LibraryPage'
import PlayerPage from '../features/player/PlayerPage'
import SchedulePage from '../features/planner/SchedulePage'
import SessionPage from '../features/history/SessionPage'
import SettingsPage from '../features/settings/SettingsPage'
import SummaryPage from '../features/player/SummaryPage'
import TodayPage from '../features/planner/TodayPage'
import WorkoutEditorPage from '../features/workouts/WorkoutEditorPage'
import WorkoutsPage from '../features/workouts/WorkoutsPage'
import { AppLayout } from './AppLayout'
import NotFoundPage from './NotFoundPage'

/** Route table — see docs/PLAN.md "Routes". Pages are default exports. */
export const routes: RouteObject[] = [
  {
    element: <AppLayout />,
    children: [
      { path: '/', element: <TodayPage /> },
      { path: '/calendar', element: <CalendarPage /> },
      { path: '/schedule', element: <SchedulePage /> },
      { path: '/sessions/:sessionId', element: <SessionPage /> },
      { path: '/workouts', element: <WorkoutsPage /> },
      { path: '/workouts/:workoutId', element: <WorkoutEditorPage /> },
      { path: '/library', element: <LibraryPage /> },
      { path: '/library/:exerciseId', element: <ExercisePage /> },
      { path: '/library/:exerciseId/edit', element: <ExerciseEditPage /> },
      { path: '/settings', element: <SettingsPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  // Full screen, no nav.
  { path: '/play/:sessionId', element: <PlayerPage /> },
  { path: '/play/:sessionId/summary', element: <SummaryPage /> },
]
