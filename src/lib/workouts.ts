import type { SupabaseClient } from '@supabase/supabase-js'
import { LogError, numberIn, textUpTo } from './logs.ts'
import type { Profile } from './targets.ts'

/**
 * Personal workout plans and science-backed training split recommendations (SHU-45).
 * Every suggestion cites its peer-reviewed or public-health source.
 */

export const MAX_WORKOUT_EXERCISES = 200
export const MAX_DAY_LABEL = 40
export const MAX_EXERCISE_NAME = 80
export const MAX_REPS_TEXT = 30
export const MAX_WORKOUT_NOTES = 120
export const MAX_SETS = 50

export interface WorkoutExerciseInput {
  dayLabel: string
  exercise: string
  sets: number
  reps: string
  notes: string | null
  position?: number
}

export interface WorkoutExercise extends WorkoutExerciseInput {
  id: string
  position: number
}

export interface WorkoutExerciseDraft {
  dayLabel: string
  exercise: string
  sets: string
  reps: string
  notes: string
}

export const EMPTY_WORKOUT_DRAFT: WorkoutExerciseDraft = {
  dayLabel: '',
  exercise: '',
  sets: '',
  reps: '',
  notes: '',
}

export type WorkoutDraftProblem = keyof WorkoutExerciseDraft

export type WorkoutDraftCheck =
  | { item: WorkoutExerciseInput; problems: null }
  | { item: null; problems: Partial<Record<WorkoutDraftProblem, string>> }

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

export function readWorkoutDraft(draft: WorkoutExerciseDraft): WorkoutDraftCheck {
  const problems: Partial<Record<WorkoutDraftProblem, string>> = {}
  const dayLabel = oneLine(draft.dayLabel)
  const exercise = oneLine(draft.exercise)
  const reps = oneLine(draft.reps)
  const notes = oneLine(draft.notes)

  if (!dayLabel) problems.dayLabel = 'Enter a day, such as Monday or Wednesday.'
  else if (dayLabel.length > MAX_DAY_LABEL)
    problems.dayLabel = `Keep the day name to ${MAX_DAY_LABEL} characters.`

  if (!exercise) problems.exercise = 'Enter the exercise name.'
  else if (exercise.length > MAX_EXERCISE_NAME)
    problems.exercise = `Keep the exercise name to ${MAX_EXERCISE_NAME} characters.`

  const setsNum = Number(draft.sets.trim())
  if (!draft.sets.trim()) problems.sets = 'Enter the number of sets.'
  else if (!Number.isInteger(setsNum) || setsNum < 1 || setsNum > MAX_SETS) {
    problems.sets = `Enter a whole number of sets between 1 and ${MAX_SETS}.`
  }

  if (!reps) problems.reps = 'Enter the reps or time, such as 8-12 or 30 sec.'
  else if (reps.length > MAX_REPS_TEXT) problems.reps = `Keep reps to ${MAX_REPS_TEXT} characters.`

  if (notes.length > MAX_WORKOUT_NOTES) {
    problems.notes = `Keep notes to ${MAX_WORKOUT_NOTES} characters.`
  }

  if (Object.keys(problems).length > 0) return { item: null, problems }
  return {
    item: {
      dayLabel,
      exercise,
      sets: setsNum,
      reps,
      notes: notes || null,
    },
    problems: null,
  }
}

export interface WorkoutSuggestion {
  id: string
  title: string
  summary: string
  cardioNote: string
  citation: string
  exercises: WorkoutExerciseInput[]
}

/**
 * Recommends an evidence-based weekly workout split from the user's profile answers.
 * Sources:
 * - Bull et al. 2020 (WHO Guidelines on Physical Activity and Sedentary Behaviour, Br J Sports Med 54:1451-1462)
 * - Schoenfeld et al. 2016 (Sports Med 46:1689-1697, 2x/week frequency per muscle group)
 * - Schoenfeld et al. 2017 (J Sports Sci 35:1073-1082, 10+ weekly sets per muscle group)
 * - Helms et al. 2014 (J Int Soc Sports Nutr 11:20, retaining lean mass in a calorie deficit)
 * - ACSM 2009 Position Stand (Med Sci Sports Exerc 41:687-708, 8-12 reps, 48h recovery)
 */
export function suggestWorkoutPlan(profile: Profile | null): WorkoutSuggestion {
  if (profile && profile.ageYears >= 65) {
    return {
      id: 'older-adult-functional',
      title: '3-Day Strength & Balance',
      summary:
        'Three non-consecutive days of full-body strength and functional balance work to protect muscle mass, bone density, and joint stability.',
      cardioNote: 'Plus 150 min/week of brisk walking or moderate aerobic movement (WHO 2020).',
      citation: 'WHO 2020 Physical Activity Guidelines (older adults 65+) and ACSM 2009.',
      exercises: [
        {
          dayLabel: 'Monday',
          exercise: 'Chair squats or goblet squats',
          sets: 3,
          reps: '8-12',
          notes: 'Controlled tempo',
        },
        {
          dayLabel: 'Monday',
          exercise: 'Incline push-ups or chest press',
          sets: 3,
          reps: '8-12',
          notes: null,
        },
        { dayLabel: 'Monday', exercise: 'Seated cable or band rows', sets: 3, reps: '10-12', notes: null },
        {
          dayLabel: 'Wednesday',
          exercise: 'Single-leg balance hold',
          sets: 3,
          reps: '30 sec',
          notes: 'Each side',
        },
        { dayLabel: 'Wednesday', exercise: 'Romanian deadlifts (light)', sets: 3, reps: '10', notes: null },
        { dayLabel: 'Wednesday', exercise: 'Overhead dumbbell press', sets: 2, reps: '10-12', notes: null },
        { dayLabel: 'Friday', exercise: 'Step-ups', sets: 3, reps: '10 each', notes: null },
        {
          dayLabel: 'Friday',
          exercise: 'Lat pulldown or band pulldown',
          sets: 3,
          reps: '10-12',
          notes: null,
        },
        { dayLabel: 'Friday', exercise: 'Farmer carries', sets: 3, reps: '30 sec', notes: 'Posture upright' },
      ],
    }
  }

  if (profile?.goal.kind === 'lose') {
    return {
      id: 'deficit-full-body',
      title: '3-Day Full Body (Fat Loss)',
      summary:
        'Three full-body compound sessions per week keep mechanical tension high to preserve lean muscle while your calorie deficit drives fat loss.',
      cardioNote: 'Aim for 150 to 300 min/week of brisk walking or low-impact cardio (WHO 2020).',
      citation: 'Helms et al. 2014 (lean mass retention in deficit), Schoenfeld et al. 2016, WHO 2020.',
      exercises: [
        {
          dayLabel: 'Monday',
          exercise: 'Barbell or goblet squats',
          sets: 3,
          reps: '6-10',
          notes: 'Leave 1-2 reps in reserve',
        },
        {
          dayLabel: 'Monday',
          exercise: 'Dumbbell or barbell bench press',
          sets: 3,
          reps: '8-10',
          notes: null,
        },
        { dayLabel: 'Monday', exercise: 'Bent-over rows', sets: 3, reps: '8-12', notes: null },
        { dayLabel: 'Wednesday', exercise: 'Romanian deadlifts', sets: 3, reps: '8-10', notes: null },
        { dayLabel: 'Wednesday', exercise: 'Overhead press', sets: 3, reps: '8-10', notes: null },
        { dayLabel: 'Wednesday', exercise: 'Lat pulldowns or pull-ups', sets: 3, reps: '8-12', notes: null },
        {
          dayLabel: 'Friday',
          exercise: 'Walking lunges or split squats',
          sets: 3,
          reps: '10 each',
          notes: null,
        },
        { dayLabel: 'Friday', exercise: 'Incline dumbbell press', sets: 3, reps: '8-12', notes: null },
        { dayLabel: 'Friday', exercise: 'Plank', sets: 3, reps: '45 sec', notes: null },
      ],
    }
  }

  if (profile?.goal.kind === 'gain' || profile?.goal.kind === 'recomp') {
    return {
      id: 'upper-lower-hypertrophy',
      title: '4-Day Upper / Lower Split',
      summary:
        'Trains every major muscle group twice per week at 10+ weekly sets to maximize muscle protein synthesis and recovery.',
      cardioNote:
        'Include 150 min/week of moderate cardio for heart health without impairing recovery (WHO 2020).',
      citation: 'Schoenfeld et al. 2016 (2x/week frequency) & 2017 (10+ weekly sets), ACSM 2009.',
      exercises: [
        { dayLabel: 'Monday', exercise: 'Bench press', sets: 4, reps: '6-10', notes: 'Upper' },
        { dayLabel: 'Monday', exercise: 'Barbell or cable rows', sets: 4, reps: '8-12', notes: 'Upper' },
        {
          dayLabel: 'Monday',
          exercise: 'Overhead dumbbell press',
          sets: 3,
          reps: '8-12',
          notes: 'Upper',
        },
        { dayLabel: 'Monday', exercise: 'Lateral raises', sets: 3, reps: '12-15', notes: 'Upper' },
        { dayLabel: 'Tuesday', exercise: 'Squats', sets: 4, reps: '6-10', notes: 'Lower' },
        { dayLabel: 'Tuesday', exercise: 'Romanian deadlifts', sets: 3, reps: '8-12', notes: 'Lower' },
        { dayLabel: 'Tuesday', exercise: 'Leg press or lunges', sets: 3, reps: '10-12', notes: 'Lower' },
        { dayLabel: 'Tuesday', exercise: 'Standing calf raises', sets: 3, reps: '12-15', notes: 'Lower' },
        { dayLabel: 'Thursday', exercise: 'Incline dumbbell press', sets: 3, reps: '8-12', notes: 'Upper' },
        {
          dayLabel: 'Thursday',
          exercise: 'Pull-ups or lat pulldown',
          sets: 4,
          reps: '8-12',
          notes: 'Upper',
        },
        { dayLabel: 'Thursday', exercise: 'Bicep curls', sets: 3, reps: '10-12', notes: 'Upper' },
        { dayLabel: 'Thursday', exercise: 'Tricep pushdowns', sets: 3, reps: '10-12', notes: 'Upper' },
        {
          dayLabel: 'Friday',
          exercise: 'Deadlifts or hip thrusts',
          sets: 3,
          reps: '6-8',
          notes: 'Lower',
        },
        {
          dayLabel: 'Friday',
          exercise: 'Bulgarian split squats',
          sets: 3,
          reps: '8-12',
          notes: 'Lower, each leg',
        },
        { dayLabel: 'Friday', exercise: 'Hamstring curls', sets: 3, reps: '10-12', notes: 'Lower' },
        { dayLabel: 'Friday', exercise: 'Hanging knee raises', sets: 3, reps: '12-15', notes: 'Lower' },
      ],
    }
  }

  return {
    id: 'balanced-full-body',
    title: '3-Day Balanced Strength & Cardio',
    summary:
      'Meets global health guidelines by hitting all major muscle groups 2 to 3 times a week alongside steady aerobic movement.',
    cardioNote: 'Pair with 150 min/week of moderate walking, cycling, or jogging (WHO 2020).',
    citation: 'WHO 2020 Physical Activity Guidelines and ACSM 2009 Position Stand.',
    exercises: [
      { dayLabel: 'Monday', exercise: 'Goblet squats', sets: 3, reps: '8-12', notes: null },
      { dayLabel: 'Monday', exercise: 'Push-ups or bench press', sets: 3, reps: '8-12', notes: null },
      { dayLabel: 'Monday', exercise: 'Dumbbell rows', sets: 3, reps: '8-12', notes: null },
      { dayLabel: 'Wednesday', exercise: 'Romanian deadlifts', sets: 3, reps: '8-12', notes: null },
      { dayLabel: 'Wednesday', exercise: 'Overhead press', sets: 3, reps: '8-12', notes: null },
      { dayLabel: 'Wednesday', exercise: 'Lat pulldowns', sets: 3, reps: '8-12', notes: null },
      { dayLabel: 'Friday', exercise: 'Split squats or lunges', sets: 3, reps: '10 each', notes: null },
      { dayLabel: 'Friday', exercise: 'Face pulls', sets: 3, reps: '12-15', notes: null },
      { dayLabel: 'Friday', exercise: 'Plank', sets: 3, reps: '45 sec', notes: null },
    ],
  }
}

/**
 * Returns true when the user's saved plan currently contains at least half of the
 * suggested plan's exercises (matching day label and exercise name, case-insensitively).
 */
export function isSuggestionApplied(
  suggestion: WorkoutSuggestion,
  items: readonly WorkoutExercise[],
): boolean {
  if (suggestion.exercises.length === 0 || items.length === 0) return false
  const saved = new Set(
    items.map((item) => `${item.dayLabel.trim().toLowerCase()}::${item.exercise.trim().toLowerCase()}`),
  )
  let matches = 0
  for (const ex of suggestion.exercises) {
    const key = `${ex.dayLabel.trim().toLowerCase()}::${ex.exercise.trim().toLowerCase()}`
    if (saved.has(key)) matches += 1
  }
  return matches >= Math.ceil(suggestion.exercises.length / 2)
}

export function parseWorkoutExercise(value: unknown): WorkoutExercise | null {
  const row = (value ?? {}) as Record<string, unknown>
  const id = textUpTo(row.id, 64)
  const dayLabel = textUpTo(row.day_label, MAX_DAY_LABEL)
  const exercise = textUpTo(row.exercise, MAX_EXERCISE_NAME)
  const sets = numberIn(row.sets, 1, MAX_SETS)
  const reps = textUpTo(row.reps, MAX_REPS_TEXT)
  const notes = row.notes == null ? null : textUpTo(row.notes, MAX_WORKOUT_NOTES)
  const position = numberIn(row.position, 0, 10000) ?? 0
  if (!id || !dayLabel || !exercise || sets === null || !Number.isInteger(sets) || !reps) return null
  if (row.notes != null && !notes) return null
  return { id, dayLabel, exercise, sets, reps, notes, position }
}

type WorkoutsClient = Pick<SupabaseClient, 'from'>

const COLUMNS = 'id, day_label, exercise, sets, reps, notes, position'

function rowFromInput(input: WorkoutExerciseInput, position: number) {
  return {
    day_label: input.dayLabel,
    exercise: input.exercise,
    sets: input.sets,
    reps: input.reps,
    notes: input.notes,
    position: input.position ?? position,
  }
}

function workoutError(error: { code?: string } | null, fallback: string): LogError {
  if (error?.code === 'SH006') {
    return new LogError('You have 200 exercises in your workout plan. Remove one to add another.')
  }
  return new LogError(fallback)
}

export async function fetchWorkoutExercises(client: WorkoutsClient): Promise<WorkoutExercise[]> {
  const { data, error } = await client
    .from('workout_exercises')
    .select(COLUMNS)
    .order('position')
    .order('created_at')
  if (error) throw new LogError("We couldn't load your workout plan. Check your connection and try again.")
  if (!Array.isArray(data)) return []
  return data.map(parseWorkoutExercise).filter((item): item is WorkoutExercise => item !== null)
}

export async function fetchWorkoutExercise(
  client: WorkoutsClient,
  id: string,
): Promise<WorkoutExercise | null> {
  const { data, error } = await client.from('workout_exercises').select(COLUMNS).eq('id', id).maybeSingle()
  if (error) throw new LogError("We couldn't load this exercise. Check your connection and try again.")
  return data ? parseWorkoutExercise(data) : null
}

export async function createWorkoutExercises(
  client: WorkoutsClient,
  inputs: readonly WorkoutExerciseInput[],
  startPosition = 0,
): Promise<WorkoutExercise[]> {
  if (inputs.length === 0) return []
  const payload = inputs.map((item, i) => rowFromInput(item, startPosition + i))
  const { data, error } = await client.from('workout_exercises').insert(payload).select(COLUMNS)
  if (error || !Array.isArray(data)) {
    throw workoutError(error, "We couldn't save your workout exercises. Check your connection and try again.")
  }
  return data.map(parseWorkoutExercise).filter((item): item is WorkoutExercise => item !== null)
}

export async function updateWorkoutExercise(
  client: WorkoutsClient,
  id: string,
  input: WorkoutExerciseInput,
): Promise<WorkoutExercise> {
  const { data, error } = await client
    .from('workout_exercises')
    .update({
      day_label: input.dayLabel,
      exercise: input.exercise,
      sets: input.sets,
      reps: input.reps,
      notes: input.notes,
    })
    .eq('id', id)
    .select(COLUMNS)
    .maybeSingle()
  const saved = error ? null : parseWorkoutExercise(data)
  if (!saved) {
    throw workoutError(error, "We couldn't save your changes. Check your connection and try again.")
  }
  return saved
}

export async function removeWorkoutExercise(client: WorkoutsClient, id: string): Promise<void> {
  const { error } = await client.from('workout_exercises').delete().eq('id', id)
  if (error) throw new LogError("We couldn't remove this exercise. Check your connection and try again.")
}

export async function removeWorkoutExercises(client: WorkoutsClient, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return
  const { error } = await client
    .from('workout_exercises')
    .delete()
    .in('id', [...ids])
  if (error) throw new LogError("We couldn't delete your workout plan. Check your connection and try again.")
}
