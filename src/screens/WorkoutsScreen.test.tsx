import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../auth/context.ts'
import { suggestWorkoutPlan } from '../lib/workouts.ts'
import { ProfileContext } from '../profile/context.ts'
import { AddWorkoutScreen } from './AddWorkoutScreen.tsx'
import { WorkoutsScreen } from './WorkoutsScreen.tsx'

const profileAnswers = {
  sex: 'male' as const,
  ageYears: 28,
  heightCm: 175,
  weightKg: 80,
  weightUnit: 'kg' as const,
  activity: 'moderate' as const,
  goal: { kind: 'lose' as const, kgPerWeek: 0.5 as const },
}

function fakeClient(rows: Record<string, unknown>[] = []) {
  const from = vi.fn<() => unknown>(() => {
    const query: Record<string, unknown> = {
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
        Promise.resolve({ data: rows, error: null }).then(resolve, reject),
    }
    for (const m of ['select', 'order', 'insert', 'update', 'delete', 'eq', 'in', 'maybeSingle']) {
      query[m] = () => query
    }
    return query
  })
  return { from } as never
}

function renderWithContexts(ui: React.ReactNode, rows: Record<string, unknown>[] = []) {
  const client = fakeClient(rows)
  return render(
    <AuthContext.Provider value={{ client, session: null, loading: false }}>
      <ProfileContext.Provider
        value={{
          status: 'ready',
          answers: profileAnswers,
          error: null,
          editing: profileAnswers,
          save: vi.fn<() => Promise<void>>(),
          edit: vi.fn<() => void>(),
          reload: vi.fn<() => Promise<void>>(),
        }}
      >
        {ui}
      </ProfileContext.Provider>
    </AuthContext.Provider>,
  )
}

describe('WorkoutsScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows science-backed suggestions, Add workout link, and clickable custom exercise rows', async () => {
    renderWithContexts(<WorkoutsScreen />, [
      {
        id: 'w1',
        day_label: 'Monday',
        exercise: 'Goblet squats',
        sets: 3,
        reps: '8-10',
        notes: '30 kg',
        position: 0,
      },
    ])

    expect(screen.getByRole('heading', { level: 1, name: 'Workouts' })).toBeInTheDocument()
    expect(await screen.findByText('3-Day Full Body (Fat Loss)')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Add workout' })).toHaveAttribute('href', '/workouts/add')
    expect(screen.getByText(/Helms et al\. 2014/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Preview exercises' }))
    expect(screen.getByText('Barbell or goblet squats')).toBeInTheDocument()

    const plan = screen.getByRole('region', { name: 'Your Active Workout Plan' })
    expect(within(plan).getByRole('button', { name: 'Delete Workout Plan' })).toBeInTheDocument()
    const rowLink = within(plan).getByRole('link', { name: /Goblet squats/ })
    expect(rowLink).toHaveAttribute('href', '/workouts/edit/w1')
  })

  it('hides suggestion and per-row editing when a suggested program is active, and warns on delete', async () => {
    const suggestion = suggestWorkoutPlan({
      sex: 'male',
      ageYears: 28,
      heightCm: 175,
      weightKg: 80,
      activity: 'moderate',
      goal: { kind: 'lose', kgPerWeek: 0.5 },
    })
    const rows = suggestion.exercises.map((ex, i) => ({
      id: `s-${i}`,
      day_label: ex.dayLabel,
      exercise: ex.exercise,
      sets: ex.sets,
      reps: ex.reps,
      notes: ex.notes,
      position: i,
    }))

    renderWithContexts(<WorkoutsScreen />, rows)
    const plan = await screen.findByRole('region', { name: 'Your Active Workout Plan' })
    expect(within(plan).getByText(suggestion.exercises[0].exercise)).toBeInTheDocument()
    expect(within(plan).queryAllByRole('link')).toHaveLength(0)
    expect(screen.queryByRole('heading', { name: 'Suggested for your goal' })).not.toBeInTheDocument()

    await userEvent.click(within(plan).getByRole('button', { name: 'Delete Workout Plan' }))
    expect(screen.getByRole('heading', { name: 'Delete workout program?' })).toBeInTheDocument()
    expect(screen.getByText(/science-backed guidelines for your goal/)).toBeInTheDocument()
  })
  it('shows the two-card choice in empty state', async () => {
    renderWithContexts(<WorkoutsScreen />, [])
    expect(await screen.findByRole('heading', { name: 'Suggested for your goal' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Add your own plan' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Add or import workout' })).toHaveAttribute(
      'href',
      '/workouts/add',
    )
  })
})

describe('AddWorkoutScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows 5 default exercise rows, lets users add another row, and validates on save', async () => {
    renderWithContexts(<AddWorkoutScreen />)
    expect(screen.getByRole('heading', { level: 1, name: 'Add workout' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Workouts' })).toHaveAttribute('href', '/workouts')
    expect(screen.getAllByLabelText('Exercise name')).toHaveLength(5)

    await userEvent.click(screen.getByRole('button', { name: 'Add another exercise' }))
    expect(screen.getAllByLabelText('Exercise name')).toHaveLength(6)

    await userEvent.click(screen.getByRole('button', { name: 'Save workout' }))
    expect(screen.getByText('Enter a day, such as Monday or Wednesday.')).toBeInTheDocument()
    expect(screen.getByText('Enter at least one exercise to save.')).toBeInTheDocument()
  })
})
