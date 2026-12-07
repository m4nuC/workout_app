// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { seedIfEmpty } from '../db/seed'
import { resetDb } from '../test/db'
import { Button, ConfirmDialog, DurationInput, ExercisePicker, NumberStepper, Page, Select, Switch, Tabs, WorkoutPicker } from '.'

beforeEach(resetDb)
afterEach(cleanup)

function StepperHarness({ initial = 5, ...props }: { initial?: number; step?: number; min?: number; max?: number }) {
  const [v, setV] = useState<number | null>(initial)
  return <NumberStepper label="Reps" value={v} onChange={setV} {...props} />
}

describe('NumberStepper', () => {
  it('steps, clamps and accepts typed values', () => {
    render(<StepperHarness initial={5} step={2.5} min={0} max={10} />)
    const input = screen.getByLabelText('Reps') as HTMLInputElement
    fireEvent.click(screen.getByLabelText('Increase'))
    expect(input.value).toBe('7.5')
    fireEvent.click(screen.getByLabelText('Increase'))
    fireEvent.click(screen.getByLabelText('Increase'))
    expect(input.value).toBe('10')
    fireEvent.change(input, { target: { value: '3,5' } })
    fireEvent.blur(input)
    expect(input.value).toBe('3.5')
    fireEvent.change(input, { target: { value: 'abc' } })
    fireEvent.blur(input)
    expect(input.value).toBe('3.5')
  })
})

describe('DurationInput', () => {
  it('shows mm:ss and parses typed text on blur', () => {
    const onChange = vi.fn()
    render(<DurationInput label="Work" value={240} onChange={onChange} />)
    const input = screen.getByLabelText('Work') as HTMLInputElement
    expect(input.value).toBe('4:00')
    fireEvent.change(input, { target: { value: '3:30' } })
    fireEvent.blur(input)
    expect(onChange).toHaveBeenCalledWith(210)
    fireEvent.change(input, { target: { value: 'nope' } })
    fireEvent.blur(input)
    expect(input.value).toBe('4:00')
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.blur(input)
    expect(onChange).toHaveBeenLastCalledWith(null)
  })
})

describe('small components', () => {
  it('Select, Tabs, Switch, Button call back', () => {
    const onSelect = vi.fn()
    const onTab = vi.fn()
    const onSwitch = vi.fn()
    const onClick = vi.fn()
    render(
      <>
        <Select label="Mode" value="a" onChange={onSelect} options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} />
        <Tabs tabs={[{ value: 'x', label: 'X' }, { value: 'y', label: 'Y' }]} value="x" onChange={onTab} />
        <Switch label="Sound" checked={false} onChange={onSwitch} />
        <Button onClick={onClick}>Go</Button>
      </>,
    )
    fireEvent.change(screen.getByLabelText('Mode'), { target: { value: 'b' } })
    fireEvent.click(screen.getByRole('tab', { name: 'Y' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Sound' }))
    fireEvent.click(screen.getByRole('button', { name: 'Go' }))
    expect([onSelect.mock.calls[0][0], onTab.mock.calls[0][0], onSwitch.mock.calls[0][0], onClick.mock.calls.length]).toEqual(['b', 'y', true, 1])
  })

  it('ConfirmDialog confirms, cancels on Escape, renders nothing when closed', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    const { rerender } = render(<ConfirmDialog open title="Delete?" danger confirmLabel="Delete" onConfirm={onConfirm} onCancel={onCancel} />)
    expect(screen.getByRole('dialog', { name: 'Delete?' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect([onConfirm.mock.calls.length, onCancel.mock.calls.length]).toEqual([1, 1])
    rerender(<ConfirmDialog open={false} title="Delete?" onConfirm={onConfirm} onCancel={onCancel} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Page renders a title and back link', () => {
    render(
      <MemoryRouter>
        <Page title="Library" back="/">
          body
        </Page>
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Library' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/')
  })
})

describe('pickers (live Dexie data)', () => {
  it('ExercisePicker searches, filters by mode and picks', async () => {
    await act(() => seedIfEmpty())
    const onPick = vi.fn()
    const onClose = vi.fn()
    render(<ExercisePicker open onClose={onClose} onPick={onPick} modes={['duration']} />)
    await screen.findByText('Elliptical')
    expect(screen.queryByText('Back Squat')).toBeNull()
    fireEvent.change(screen.getByLabelText('Search exercises'), { target: { value: 'air' } })
    await waitFor(() => expect(screen.queryByText('Elliptical')).toBeNull())
    fireEvent.click(screen.getByText('Airbike'))
    expect(onPick.mock.calls[0][0].name).toBe('Airbike')
    expect(onClose).toHaveBeenCalled()
  })

  it('WorkoutPicker lists the seeded workout', async () => {
    await act(() => seedIfEmpty())
    const onPick = vi.fn()
    render(<WorkoutPicker open onClose={() => {}} onPick={onPick} />)
    fireEvent.click(await screen.findByText('Elliptical + Norwegian 4×4'))
    expect(onPick.mock.calls[0][0].name).toBe('Elliptical + Norwegian 4×4')
  })
})
