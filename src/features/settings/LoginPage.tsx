import { Dumbbell } from 'lucide-react'
import { Card } from '../../ui'
import { AuthForm } from './AuthForm'

/** Shown instead of the whole app until an account is signed in on this device. */
export default function LoginPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 p-4">
      <div className="flex flex-col items-center gap-2 text-center">
        <Dumbbell size={44} className="text-accent" aria-hidden="true" />
        <h1 className="text-3xl font-bold">Workout</h1>
        <p className="text-muted">Sign in to see your workouts.</p>
      </div>
      <Card>
        <AuthForm />
      </Card>
    </main>
  )
}
