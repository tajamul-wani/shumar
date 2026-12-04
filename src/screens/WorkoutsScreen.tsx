import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Dumbbell,
  Plus,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'wouter'
import { useAuth } from '../auth/context.ts'
import { Alert } from '../components/Alert.tsx'
import { Button } from '../components/Button.tsx'
import { buttonClass } from '../components/buttonStyles.ts'
import { toProfile } from '../lib/firstRun.ts'
import { LogError } from '../lib/logs.ts'
import {
  createWorkoutExercises,
  fetchWorkoutExercises,
  isSuggestionApplied,
  removeWorkoutExercises,
  suggestWorkoutPlan,
  type WorkoutExercise,
} from '../lib/workouts.ts'
import { useProfile } from '../profile/context.ts'
import { ADD_WORKOUT_PATH, editWorkoutPath } from '../shell/nav.ts'
import { useDocumentTitle } from '../shell/useDocumentTitle.ts'

const CARD = 'flex flex-col gap-4 rounded-2xl border border-koshur-border bg-koshur-surface p-5 lg:p-6'
const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-deficit-ring'

function groupByDay<T extends { dayLabel: string }>(items: readonly T[]): [string, T[]][] {
  const map = new Map<string, T[]>()
  for (const item of items) {
    const list = map.get(item.dayLabel) ?? []
    list.push(item)
    map.set(item.dayLabel, list)
  }
  return [...map.entries()]
}

function DeleteWorkoutDialog({
  suggested,
  count,
  deleting,
  onConfirm,
  onClose,
}: {
  suggested: boolean
  count: number
  deleting: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const closingOurselves = useRef(false)
  const titleId = useId()
  const descId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
    return () => {
      if (dialog.open && typeof dialog.close === 'function') {
        closingOurselves.current = true
        dialog.close()
      }
    }
  }, [])

  function onDialogClose() {
    if (closingOurselves.current) {
      closingOurselves.current = false
      return
    }
    onClose()
  }

  function onDialogCancel(e: React.SyntheticEvent<HTMLDialogElement, Event>) {
    if (deleting) {
      e.preventDefault()
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onDialogClose}
      onCancel={onDialogCancel}
      aria-labelledby={titleId}
      aria-describedby={descId}
      className="fixed inset-0 m-auto flex h-fit max-h-none w-full max-w-sm flex-col overflow-hidden rounded-2xl border border-koshur-border bg-koshur-surface p-5 text-koshur-silk shadow-2xl backdrop:bg-koshur-base/80 open:flex"
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2.5 text-alert-surplus">
          <TriangleAlert aria-hidden="true" size={20} strokeWidth={2} className="size-5 shrink-0" />
          <h4 id={titleId} className="m-0 text-title font-semibold text-koshur-silk">
            {suggested ? 'Delete workout program?' : 'Delete workout plan?'}
          </h4>
        </div>
        <p id={descId} className="m-0 text-body-sm text-koshur-muted">
          {suggested
            ? `This program is built from science-backed guidelines for your goal. Deleting it will remove all ${count} exercises from your plan.`
            : `This will remove all ${count} ${count === 1 ? 'exercise' : 'exercises'} from your workout plan. This cannot be undone.`}
        </p>
        <div className="mt-2 flex flex-wrap items-center justify-end gap-2.5">
          <Button variant="secondary" size="small" disabled={deleting} onClick={onClose}>
            Cancel
          </Button>
          <button
            type="button"
            disabled={deleting}
            onClick={onConfirm}
            className={`inline-flex min-h-11 items-center justify-center rounded-xl bg-alert-surplus px-3.5 text-body-sm font-semibold text-koshur-surface dark:text-koshur-base hover:brightness-110 disabled:opacity-60 transition ${FOCUS_RING}`}
          >
            {deleting ? 'Deleting' : suggested ? 'Delete program' : 'Delete plan'}
          </button>
        </div>
      </div>
    </dialog>
  )
}

/**
 * Workouts overview:
 * - Empty state: clear two-card choice between a science-backed split and adding/importing your own.
 * - Active state: clean day-by-day cards, with read-only rows for suggested programs and chevron links for custom plans.
 */
function formatRepsLabel(reps: string): string {
  const trimmed = reps.trim()
  return /[a-zA-Z]/.test(trimmed) ? trimmed : `${trimmed} reps`
}

function ExerciseStats({ sets, reps, notes }: { sets: number; reps: string; notes?: string | null }) {
  return (
    <p className="m-0 mt-0.5 text-caption text-koshur-muted">
      <span className="font-semibold text-deficit-ring">
        {sets} {sets === 1 ? 'set' : 'sets'}
      </span>
      {' × '}
      <span className="font-semibold text-macro-protein">{formatRepsLabel(reps)}</span>
      {notes ? ` · ${notes}` : ''}
    </p>
  )
}

export function WorkoutsScreen() {
  useDocumentTitle('Workouts')
  const { client } = useAuth()
  const { answers } = useProfile()
  const profile = answers ? toProfile(answers) : null
  const suggestion = suggestWorkoutPlan(profile)

  const [items, setItems] = useState<WorkoutExercise[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [deletingPlan, setDeletingPlan] = useState(false)
  const [confirmDeletePlan, setConfirmDeletePlan] = useState(false)
  const [showPreview, setShowPreview] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    fetchWorkoutExercises(client).then(
      (rows) => {
        if (active) setItems(rows)
      },
      (err: unknown) => {
        if (active) {
          setLoadError(err instanceof LogError ? err.message : "We couldn't load your workout plan.")
        }
      },
    )
    return () => {
      active = false
    }
  }, [client])

  async function handleDeletePlan() {
    if (!items || items.length === 0) return
    setDeletingPlan(true)
    setActionError(null)
    try {
      await removeWorkoutExercises(
        client,
        items.map((x) => x.id),
      )
      setItems([])
      setConfirmDeletePlan(false)
    } catch (err: unknown) {
      setActionError(err instanceof LogError ? err.message : "We couldn't delete your workout plan.")
    } finally {
      setDeletingPlan(false)
    }
  }

  async function handleUseSuggestion() {
    setSaving(true)
    setActionError(null)
    try {
      const created = await createWorkoutExercises(client, suggestion.exercises, items?.length ?? 0)
      setItems((cur) => (cur ? [...cur, ...created] : created))
    } catch (err: unknown) {
      setActionError(err instanceof LogError ? err.message : "We couldn't add the suggested plan.")
    } finally {
      setSaving(false)
    }
  }

  const days = items ? groupByDay(items) : []
  const suggestionDays = groupByDay(suggestion.exercises)
  const isSuggestedPlan = items !== null && isSuggestionApplied(suggestion, items)
  const showSuggestion = items !== null && !isSuggestedPlan
  const hasPlan = items !== null && items.length > 0

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 tabIndex={-1} className="m-0 text-heading font-semibold focus:outline-none">
            Workouts
          </h1>
          <p className="m-0 text-body-sm text-koshur-muted text-balance!">
            Keep your weekly training plan beside your nutrition.
          </p>
        </div>
        <Link href={ADD_WORKOUT_PATH} className={buttonClass('primary', 'small')}>
          <Plus aria-hidden="true" size={16} strokeWidth={2.5} />
          Add workout
        </Link>
      </header>

      {actionError && <Alert>{actionError}</Alert>}

      {loadError ? (
        <div className={CARD}>
          <Alert>{loadError}</Alert>
        </div>
      ) : items === null ? (
        <div className={`${CARD} animate-pulse`} aria-busy="true">
          <div className="h-5 w-28 rounded-lg bg-koshur-border" />
          <div className="h-12 w-full rounded-xl bg-koshur-border" />
          <div className="h-12 w-full rounded-xl bg-koshur-border" />
        </div>
      ) : hasPlan ? (
        <section aria-labelledby="workout-plan-heading" className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2
              id="workout-plan-heading"
              className="m-0 min-w-0 text-body font-semibold text-balance! sm:text-title"
            >
              Your Active Workout Plan
            </h2>
            <Button
              variant="secondary"
              size="small"
              aria-label="Delete Workout Plan"
              onClick={() => setConfirmDeletePlan(true)}
              className="shrink-0 px-2.5 text-alert-surplus hover:border-alert-surplus hover:text-alert-surplus sm:px-3.5"
            >
              <Trash2 aria-hidden="true" size={16} strokeWidth={2} />
              <span className="sm:hidden">Delete</span>
              <span className="hidden sm:inline">Delete Workout Plan</span>
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:items-start">
            {days.map(([day, exercises]) => (
              <article key={day} className={CARD}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="m-0 text-title font-semibold text-koshur-silk">{day}</h3>
                  <span className="rounded-full border border-koshur-border bg-koshur-base px-2.5 py-0.5 text-caption text-koshur-muted">
                    {exercises.length} {exercises.length === 1 ? 'exercise' : 'exercises'}
                  </span>
                </div>
                <ul className="m-0 flex list-none flex-col divide-y divide-koshur-border p-0">
                  {exercises.map((item) => (
                    <li key={item.id} className="first:pt-0 last:pb-0">
                      {isSuggestedPlan ? (
                        <div className="py-3">
                          <p className="m-0 text-body font-semibold text-koshur-silk">{item.exercise}</p>
                          <ExerciseStats sets={item.sets} reps={item.reps} notes={item.notes} />
                        </div>
                      ) : (
                        <Link
                          href={editWorkoutPath(item.id)}
                          className={`flex min-h-11 items-start justify-between gap-3 rounded-xl py-3 ${FOCUS_RING}`}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="m-0 text-body font-semibold text-koshur-silk">{item.exercise}</p>
                            <ExerciseStats sets={item.sets} reps={item.reps} notes={item.notes} />
                          </div>
                          <span className="sr-only">, edit or remove</span>
                          <ChevronRight
                            aria-hidden="true"
                            size={16}
                            strokeWidth={2}
                            className="mt-0.5 size-4 shrink-0 text-koshur-muted"
                          />
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {showSuggestion && (
        <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
          <section
            aria-labelledby="workout-suggestion-heading"
            className={`${CARD} ${hasPlan ? 'lg:col-span-12' : 'lg:col-span-7'}`}
          >
            <div className="flex items-center gap-2">
              <BookOpen aria-hidden="true" size={18} strokeWidth={2} className="text-deficit-ring" />
              <h2 id="workout-suggestion-heading" className="m-0 text-body font-semibold">
                Suggested for your goal
              </h2>
            </div>

            <div className="flex flex-col gap-2">
              <p className="m-0 text-title font-semibold text-koshur-silk">{suggestion.title}</p>
              <p className="m-0 text-body-sm text-koshur-muted">{suggestion.summary}</p>
              <p className="m-0 text-body-sm text-koshur-muted">{suggestion.cardioNote}</p>
            </div>

            <div className="flex flex-wrap gap-2">
              {suggestionDays.map(([day, exercises]) => (
                <span
                  key={day}
                  className="rounded-full border border-koshur-border bg-koshur-base px-3 py-1 text-caption text-koshur-silk"
                >
                  {day} · {exercises.length}
                </span>
              ))}
            </div>

            <button
              type="button"
              aria-expanded={showPreview}
              onClick={() => setShowPreview((cur) => !cur)}
              className={`inline-flex min-h-11 items-center gap-1.5 self-start rounded-xl text-body-sm font-semibold text-koshur-muted transition-colors hover:text-koshur-silk ${FOCUS_RING}`}
            >
              {showPreview ? 'Hide exercises' : 'Preview exercises'}
              {showPreview ? (
                <ChevronUp aria-hidden="true" size={16} strokeWidth={2} />
              ) : (
                <ChevronDown aria-hidden="true" size={16} strokeWidth={2} />
              )}
            </button>

            {showPreview && (
              <div className="flex flex-col gap-4 rounded-xl border border-koshur-border bg-koshur-base p-4">
                {suggestionDays.map(([day, exercises]) => (
                  <div key={day} className="flex flex-col gap-1.5">
                    <h3 className="m-0 text-caption font-semibold text-koshur-muted">{day}</h3>
                    <ul className="m-0 flex list-none flex-col divide-y divide-koshur-border p-0 text-body-sm">
                      {exercises.map((ex, i) => (
                        <li
                          key={`${day}-${ex.exercise}-${i}`}
                          className="flex items-start justify-between gap-3 py-2 first:pt-1 last:pb-0"
                        >
                          <span className="min-w-0 flex-1 text-koshur-silk text-balance!">{ex.exercise}</span>
                          <span className="shrink-0 text-caption">
                            <span className="font-semibold text-deficit-ring">
                              {ex.sets} {ex.sets === 1 ? 'set' : 'sets'}
                            </span>
                            <span className="text-koshur-muted"> × </span>
                            <span className="font-semibold text-macro-protein">
                              {formatRepsLabel(ex.reps)}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-col items-start gap-1.5 rounded-xl border border-koshur-border bg-koshur-base p-3.5 text-caption text-koshur-muted">
              <p className="m-0">
                <span className="font-semibold text-koshur-silk">Research basis: </span>
                {suggestion.citation}
              </p>
              <Link href="/sources" className={`font-semibold text-koshur-silk underline ${FOCUS_RING}`}>
                See sources
              </Link>
            </div>

            <Button
              variant="secondary"
              disabled={saving}
              onClick={handleUseSuggestion}
              className="sm:self-start"
            >
              {saving ? 'Adding' : 'Use suggested plan'}
            </Button>
          </section>

          {!hasPlan && (
            <section aria-labelledby="workout-own-heading" className={`${CARD} lg:col-span-5`}>
              <div className="flex items-center gap-2">
                <Dumbbell aria-hidden="true" size={18} strokeWidth={2} className="text-deficit-ring" />
                <h2 id="workout-own-heading" className="m-0 text-body font-semibold">
                  Add your own plan
                </h2>
              </div>
              <p className="m-0 text-body-sm text-koshur-muted text-balance!">
                Import your workout from a PDF or image, or add your favourite exercises one by one.
              </p>
              <Link href={ADD_WORKOUT_PATH} className={buttonClass('primary', 'large')}>
                <Plus aria-hidden="true" size={16} strokeWidth={2.5} />
                Add or import workout
              </Link>
            </section>
          )}
        </div>
      )}

      {confirmDeletePlan && items && items.length > 0 && (
        <DeleteWorkoutDialog
          suggested={isSuggestedPlan}
          count={items.length}
          deleting={deletingPlan}
          onConfirm={handleDeletePlan}
          onClose={() => setConfirmDeletePlan(false)}
        />
      )}
    </div>
  )
}
