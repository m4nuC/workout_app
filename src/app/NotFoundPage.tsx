import { LinkButton, Page } from '../ui'

export default function NotFoundPage() {
  return (
    <Page title="Not found">
      <p className="mb-4 text-muted">This page does not exist.</p>
      <LinkButton to="/">Go to Today</LinkButton>
    </Page>
  )
}
