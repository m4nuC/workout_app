import { createBrowserRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import LoginPage from '@/features/settings/LoginPage'
import { selectLocked, useAccount } from '@/sync/account'
import { routes } from './routes'

const router = createBrowserRouter(routes)

export function App() {
  const ready = useAccount((s) => s.ready)
  const locked = useAccount(selectLocked)
  // With sync configured, nothing is shown until an account owns this device.
  if (!ready) return null
  if (locked) return <LoginPage />
  return <RouterProvider router={router} />
}
