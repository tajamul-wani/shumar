import { describe, expect, it, vi } from 'vitest'
import { parseWorkoutText } from './workoutImport.ts'
import {
  EMPTY_WORKOUT_DRAFT,
  createWorkoutExercises,
  fetchWorkoutExercise,
  fetchWorkoutExercises,
  isSuggestionApplied,
  parseWorkoutExercise,
  readWorkoutDraft,
  removeWorkoutExercise,
  removeWorkoutExercises,
  suggestWorkoutPlan,
  updateWorkoutExercise,
} from './workouts.ts'
import type { Profile } from './targets.ts'

const loseProfile: Profile = {
  sex: 'male',
  ageYears: 28,
  heightCm: 175,
  weightKg: 82,
  activity: 'moderate',
  goal: { kind: 'lose', kgPerWeek: 0.5 },
}

const gainProfile: Profile = {
  ...loseProfile,
  goal: { kind: 'gain' },
}

const olderProfile: Profile = {
  ...loseProfile,
  ageYears: 68,
  goal: { kind: 'maintain' },
}

describe('suggestWorkoutPlan', () => {
  it('recommends a 3-day full body muscle-retention split for fat loss', () => {
    const plan = suggestWorkoutPlan(loseProfile)
    expect(plan.id).toBe('deficit-full-body')
    expect(plan.citation).toContain('Helms et al. 2014')
    expect(plan.exercises.length).toBeGreaterThan(0)
  })

  it('recommends a 4-day upper/lower hypertrophy split for gain or recomp', () => {
    const plan = suggestWorkoutPlan(gainProfile)
    expect(plan.id).toBe('upper-lower-hypertrophy')
    expect(plan.citation).toContain('Schoenfeld et al. 2016')
  })

  it('recommends strength and balance for adults 65+', () => {
    const plan = suggestWorkoutPlan(olderProfile)
    expect(plan.id).toBe('older-adult-functional')
    expect(plan.citation).toContain('WHO 2020')
  })
})

describe('readWorkoutDraft', () => {
  it('validates fields and normalizes whitespace', () => {
    expect(
      readWorkoutDraft({
        dayLabel: '  Day   1 ',
        exercise: ' Bench   Press ',
        sets: '3',
        reps: ' 8-12 ',
        notes: ' 60 kg ',
      }),
    ).toEqual({
      item: {
        dayLabel: 'Day 1',
        exercise: 'Bench Press',
        sets: 3,
        reps: '8-12',
        notes: '60 kg',
      },
      problems: null,
    })
  })

  it('returns field-level problems for empty or invalid inputs', () => {
    const res = readWorkoutDraft({ ...EMPTY_WORKOUT_DRAFT, sets: '0' })
    expect(res.problems).toEqual({
      dayLabel: 'Enter a day, such as Monday or Wednesday.',
      exercise: 'Enter the exercise name.',
      sets: 'Enter a whole number of sets between 1 and 50.',
      reps: 'Enter the reps or time, such as 8-12 or 30 sec.',
    })
  })
})

describe('parseWorkoutText', () => {
  it('parses days, sets x reps, sets of reps, and parenthetical notes', () => {
    const sample = `
      Monday - Push
      • Bench Press 4x8-10 (70 kg)
      Overhead Press 3 x 10
      Tuesday: Pull
      Barbell Rows: 4 sets of 8
      Plank 3x45s
    `
    expect(parseWorkoutText(sample)).toEqual([
      { dayLabel: 'Monday - Push', exercise: 'Bench Press', sets: '4', reps: '8-10', notes: '70 kg' },
      { dayLabel: 'Monday - Push', exercise: 'Overhead Press', sets: '3', reps: '10', notes: '' },
      { dayLabel: 'Tuesday - Pull', exercise: 'Barbell Rows', sets: '4', reps: '8', notes: '' },
      { dayLabel: 'Tuesday - Pull', exercise: 'Plank', sets: '3', reps: '45s', notes: '' },
    ])
  })
})

describe('workout CRUD', () => {
  it('parses valid rows and drops invalid ones', () => {
    expect(
      parseWorkoutExercise({
        id: 'w1',
        day_label: 'Day 1',
        exercise: 'Squats',
        sets: 3,
        reps: '8-10',
        notes: null,
        position: 0,
      }),
    ).toEqual({
      id: 'w1',
      dayLabel: 'Day 1',
      exercise: 'Squats',
      sets: 3,
      reps: '8-10',
      notes: null,
      position: 0,
    })
    expect(
      parseWorkoutExercise({ id: 'w2', day_label: 'Day 1', exercise: 'Squats', sets: 0, reps: '10' }),
    ).toBeNull()
  })

  it('fetches, creates, updates, and removes exercises', async () => {
    const row = {
      id: 'w1',
      day_label: 'Day 1',
      exercise: 'Squats',
      sets: 3,
      reps: '8-10',
      notes: null,
      position: 0,
    }
    const queue = [
      { data: [row], error: null },
      { data: [row], error: null },
      { data: { ...row, sets: 4 }, error: null },
      { data: null, error: null },
    ]
    const from = vi.fn<() => unknown>(() => {
      const res = queue.shift() ?? { data: null, error: null }
      const q: Record<string, unknown> = {
        then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
          Promise.resolve(res).then(resolve, reject),
      }
      for (const m of ['select', 'order', 'insert', 'update', 'delete', 'eq', 'in', 'maybeSingle']) {
        q[m] = () => q
      }
      return q
    })
    const client = { from } as unknown as Parameters<typeof fetchWorkoutExercises>[0]
    expect(await fetchWorkoutExercises(client)).toHaveLength(1)
    expect(
      await createWorkoutExercises(client, [
        { dayLabel: 'Day 1', exercise: 'Squats', sets: 3, reps: '8-10', notes: null },
      ]),
    ).toHaveLength(1)
    expect(
      (
        await updateWorkoutExercise(client, 'w1', {
          dayLabel: 'Day 1',
          exercise: 'Squats',
          sets: 4,
          reps: '8-10',
          notes: null,
        })
      ).sets,
    ).toBe(4)
    await expect(removeWorkoutExercise(client, 'w1')).resolves.toBeUndefined()
  })
})

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  getDocument: vi.fn<() => unknown>(() => ({
    promise: Promise.resolve({
      numPages: 1,
      getPage: () =>
        Promise.resolve({
          getTextContent: () =>
            Promise.resolve({
              items: [
                { str: '3x10', transform: [1, 0, 0, 1, 150, 80], width: 30 },
                { str: 'Monday', transform: [1, 0, 0, 1, 0, 100], width: 40 },
                { str: 'Squats', transform: [1, 0, 0, 1, 0, 80], width: 40 },
              ],
            }),
        }),
    }),
  })),
}))

vi.mock('tesseract.js', () => ({
  createWorker: vi.fn<() => unknown>(() =>
    Promise.resolve({
      recognize: () => Promise.resolve({ data: { text: 'Day 2\nDeadlifts 3x5' } }),
      terminate: () => Promise.resolve(),
    }),
  ),
}))

describe('workout suggestions and limits', () => {
  it('parses tabular workout plans with headers, tabs, pipes, and separate sets/reps columns', () => {
    const raw = [
      'Day\tExercise\tSets\tReps\tNotes',
      'Mon\tBench Press\t4\t8-10\t60 kg',
      'Wed | Romanian Deadlift | 3 sets | 10 reps | Controlled',
      'Incline Dumbbell Press  3  10-12',
      'Friday Plank 3 45 sec',
    ].join('\n')

    expect(parseWorkoutText(raw)).toEqual([
      { dayLabel: 'Monday', exercise: 'Bench Press', sets: '4', reps: '8-10', notes: '60 kg' },
      {
        dayLabel: 'Wednesday',
        exercise: 'Romanian Deadlift',
        sets: '3',
        reps: '10 reps',
        notes: 'Controlled',
      },
      { dayLabel: 'Wednesday', exercise: 'Incline Dumbbell Press', sets: '3', reps: '10-12', notes: '' },
      { dayLabel: 'Friday', exercise: 'Plank', sets: '3', reps: '45 sec', notes: '' },
    ])
  })

  it('parses arbitrary column orders, extra metadata columns, and flexible sets/reps tokens', () => {
    const raw = [
      'Monday Upper Body',
      'Sets\tReps\tNotes\tExercise',
      '4\t8-10\t60 kg\tBarbell Bench Press',
      '',
      '# | Movement | Muscle | Sets | Reps | Rest',
      '1 | Incline Dumbbell Press | Chest | 3 | 10-12 | 90s',
      '2 | Lat Pulldown | Back | 3 | AMRAP | Controlled',
      '3 | Barbell Row | Back | 4*8',
    ].join('\n')

    expect(parseWorkoutText(raw)).toEqual([
      {
        dayLabel: 'Monday - Upper Body',
        exercise: 'Barbell Bench Press',
        sets: '4',
        reps: '8-10',
        notes: '60 kg',
      },
      {
        dayLabel: 'Monday - Upper Body',
        exercise: 'Incline Dumbbell Press',
        sets: '3',
        reps: '10-12',
        notes: '90s',
      },
      {
        dayLabel: 'Monday - Upper Body',
        exercise: 'Lat Pulldown',
        sets: '3',
        reps: 'AMRAP',
        notes: 'Controlled',
      },
      {
        dayLabel: 'Monday - Upper Body',
        exercise: 'Barbell Row',
        sets: '4',
        reps: '8',
        notes: 'Back',
      },
    ])
  })

  it('returns balanced plan when profile is null', () => {
    const plan = suggestWorkoutPlan(null)
    expect(plan.id).toBe('balanced-full-body')
  })

  it('rejects oversized fields in readWorkoutDraft', () => {
    const res = readWorkoutDraft({
      dayLabel: 'd'.repeat(41),
      exercise: 'e'.repeat(81),
      sets: '51',
      reps: 'r'.repeat(31),
      notes: 'n'.repeat(121),
    })
    expect(res.problems).toEqual({
      dayLabel: 'Keep the day name to 40 characters.',
      exercise: 'Keep the exercise name to 80 characters.',
      sets: 'Enter a whole number of sets between 1 and 50.',
      reps: 'Keep reps to 30 characters.',
      notes: 'Keep notes to 120 characters.',
    })
  })

  it('handles workout CRUD errors and SH006 limit', async () => {
    const makeErrClient = (err: { code?: string; message: string }) => {
      const q: Record<string, unknown> = {
        then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: null, error: err }).then(resolve),
      }
      for (const m of ['select', 'order', 'insert', 'update', 'delete', 'eq', 'in', 'maybeSingle']) {
        q[m] = () => q
      }
      return { from: () => q } as unknown as Parameters<typeof fetchWorkoutExercises>[0]
    }

    await expect(fetchWorkoutExercises(makeErrClient({ message: 'fail' }))).rejects.toThrow(
      "We couldn't load your workout plan.",
    )
    await expect(fetchWorkoutExercise(makeErrClient({ message: 'fail' }), 'w1')).rejects.toThrow(
      "We couldn't load this exercise.",
    )
    await expect(
      createWorkoutExercises(makeErrClient({ code: 'SH006', message: 'limit' }), [
        { dayLabel: 'Day 1', exercise: 'Squats', sets: 3, reps: '10', notes: null },
      ]),
    ).rejects.toThrow('You have 200 exercises in your workout plan.')
    await expect(createWorkoutExercises(makeErrClient({ message: 'x' }), [])).resolves.toEqual([])
    await expect(
      updateWorkoutExercise(makeErrClient({ message: 'fail' }), 'w1', {
        dayLabel: 'Day 1',
        exercise: 'Squats',
        sets: 3,
        reps: '10',
        notes: null,
      }),
    ).rejects.toThrow("We couldn't save your changes.")
    await expect(removeWorkoutExercise(makeErrClient({ message: 'fail' }), 'w1')).rejects.toThrow(
      "We couldn't remove this exercise.",
    )
    await expect(removeWorkoutExercises(makeErrClient({ message: 'fail' }), [])).resolves.toBeUndefined()
    await expect(removeWorkoutExercises(makeErrClient({ message: 'fail' }), ['w1'])).rejects.toThrow(
      "We couldn't delete your workout plan.",
    )
  })
})

describe('importWorkoutFile', () => {
  it('imports exercises from a PDF and an image', async () => {
    const { importWorkoutFile } = await import('./workoutImport.ts')
    const pdfFile = new File(['%PDF'], 'plan.pdf', { type: 'application/pdf' })
    Object.defineProperty(pdfFile, 'arrayBuffer', { value: () => Promise.resolve(new ArrayBuffer(8)) })
    expect(await importWorkoutFile(pdfFile)).toEqual([
      { dayLabel: 'Monday', exercise: 'Squats', sets: '3', reps: '10', notes: '' },
    ])

    const imgFile = new File(['img'], 'plan.png', { type: 'image/png' })
    expect(await importWorkoutFile(imgFile)).toEqual([
      { dayLabel: 'Day 2', exercise: 'Deadlifts', sets: '3', reps: '5', notes: '' },
    ])
  })

  it('rejects files over 10 MB', async () => {
    const { importWorkoutFile } = await import('./workoutImport.ts')
    const bigPdf = new File(['x'], 'big.pdf', { type: 'application/pdf' })
    Object.defineProperty(bigPdf, 'size', { value: 11 * 1024 * 1024 })
    await expect(importWorkoutFile(bigPdf)).rejects.toThrow('Keep the PDF under 10 MB.')

    const bigImg = new File(['x'], 'big.png', { type: 'image/png' })
    Object.defineProperty(bigImg, 'size', { value: 11 * 1024 * 1024 })
    await expect(importWorkoutFile(bigImg)).rejects.toThrow('Keep the image under 10 MB.')
  })
})

describe('isSuggestionApplied', () => {
  it('returns true once the suggested exercises are in the plan and false when removed', () => {
    const suggestion = suggestWorkoutPlan(loseProfile)
    expect(isSuggestionApplied(suggestion, [])).toBe(false)

    const saved = suggestion.exercises.map((ex, i) => ({
      ...ex,
      id: `w-${i}`,
      position: i,
    }))
    expect(isSuggestionApplied(suggestion, saved)).toBe(true)

    // Removing one exercise keeps it applied; removing almost all makes it false again.
    expect(isSuggestionApplied(suggestion, saved.slice(1))).toBe(true)
    expect(isSuggestionApplied(suggestion, saved.slice(0, 1))).toBe(false)
    expect(isSuggestionApplied({ ...suggestion, exercises: [] }, saved)).toBe(false)
  })
})
