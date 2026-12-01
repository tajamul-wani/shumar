import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../auth/context.ts'
import { ProfileContext } from '../profile/context.ts'
import { WorkoutsScreen } from './WorkoutsScreen.tsx'

function fakeClient(rows: Record<string, unknown>[] = []) {
  const from = vi.fn<() => unknown>(() => {
    const query: Record<string, unknown> = {
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
        Promise.resolve({ data: rows, error: null }).then(resolve, reject),
    }
    for (const m of ['select', 'order', 'insert', 'update', 'delete', 'eq', 'maybeSingle']) {
      query[m] = () => query
    }
    return query
  })
  return { from } as never
}

function renderWorkouts(rows: Record<string, unknown>[] = []) {
  const client = fakeClient(rows)
  return render(
    <AuthContext.Provider
      value={{
        client,
        session: null,
        loading: false,
      }}
    >
      <ProfileContext.Provider
        value={{
          status: 'ready',
          answers: {
            sex: 'male',
            ageYears: 28,
            heightCm: 175,
            weightKg: 80,
            weightUnit: 'kg',
            activity: 'moderate',
            goal: { kind: 'lose', kgPerWeek: 0.5 },
          },
          error: null,
          editing: {
            sex: 'male',
            ageYears: 28,
            heightCm: 175,
            weightKg: 80,
            weightUnit: 'kg',
            activity: 'moderate',
            goal: { kind: 'lose', kgPerWeek: 0.5 },
          },
          save: vi.fn<() => Promise<void>>(),
          edit: vi.fn<() => void>(),
          reload: vi.fn<() => Promise<void>>(),
        }}
      >
        <WorkoutsScreen />
      </ProfileContext.Provider>
    </AuthContext.Provider>,
  )
}

describe('WorkoutsScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows science-backed suggestions for the user goal and existing exercises', async () => {
    renderWorkouts([
      {
        id: 'w1',
        day_label: 'Day 1',
        exercise: 'Goblet squats',
        sets: 3,
        reps: '8-10',
        notes: '30 kg',
        position: 0,
      },
    ])

    expect(screen.getByRole('heading', { level: 1, name: 'Workouts' })).toBeInTheDocument()
    expect(screen.getByText('3-Day Full Body (Fat Loss)')).toBeInTheDocument()
    expect(screen.getByText(/Helms et al\. 2014/)).toBeInTheDocument()

    const plan = await screen.findByRole('region', { name: 'Your workout plan' })
    expect(within(plan).getByText('Goblet squats')).toBeInTheDocument()
    expect(within(plan).getByText(/3 sets × 8-10/)).toBeInTheDocument()
  })

  it('validates manual exercise input before saving', async () => {
    renderWorkouts([])
    await screen.findByText(/No exercises added yet/)
    await userEvent.click(screen.getByRole('button', { name: 'Add exercise' }))
    expect(screen.getByText('Enter a day or session name, such as Day 1 or Monday.')).toBeInTheDocument()
    expect(screen.getByText('Enter the exercise name.')).toBeInTheDocument()
  })
})
