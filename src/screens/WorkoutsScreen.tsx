import { BookOpen, Dumbbell, Pencil, Plus, Trash2, Upload } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'wouter'
import { useAuth } from '../auth/context.ts'
import { Alert } from '../components/Alert.tsx'
import { Button } from '../components/Button.tsx'
import { toProfile } from '../lib/firstRun.ts'
import { LogError } from '../lib/logs.ts'
import { importWorkoutFile } from '../lib/workoutImport.ts'
import {
  EMPTY_WORKOUT_DRAFT,
  MAX_DAY_LABEL,
  MAX_EXERCISE_NAME,
  MAX_REPS_TEXT,
  MAX_WORKOUT_NOTES,
  createWorkoutExercises,
  fetchWorkoutExercises,
  readWorkoutDraft,
  removeWorkoutExercise,
  suggestWorkoutPlan,
  updateWorkoutExercise,
  type WorkoutDraftProblem,
  type WorkoutExercise,
  type WorkoutExerciseDraft,
  type WorkoutExerciseInput,
} from '../lib/workouts.ts'
import { useProfile } from '../profile/context.ts'
import { useDocumentTitle } from '../shell/useDocumentTitle.ts'

const CARD = 'flex flex-col gap-4 rounded-2xl border border-koshur-border bg-koshur-surface p-5 lg:p-6'
const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-deficit-ring'
const ICON_BTN = `inline-flex size-11 shrink-0 items-center justify-center rounded-xl border border-koshur-border text-koshur-muted transition-colors hover:border-deficit-ring hover:text-koshur-silk ${FOCUS_RING}`

interface FieldProps {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  placeholder: string
  problem?: string
  maxLength?: number
  inputMode?: 'numeric' | 'text'
}

function Field({
  id,
  label,
  value,
  onChange,
  placeholder,
  problem,
  maxLength,
  inputMode = 'text',
}: FieldProps) {
  const problemId = `${id}-problem`
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-body-sm text-koshur-muted">
        {label}
      </label>
      <div
        className={`flex h-12 items-center rounded-xl border bg-koshur-base px-3.5 has-focus-visible:ring-2 has-focus-visible:ring-deficit-ring ${
          problem ? 'border-alert-surplus' : 'border-koshur-border'
        }`}
      >
        <input
          id={id}
          type="text"
          inputMode={inputMode}
          autoComplete="off"
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? problemId : undefined}
          className="min-w-0 flex-1 bg-transparent text-body text-koshur-silk placeholder:text-koshur-muted outline-none"
        />
      </div>
      {problem && (
        <div id={problemId}>
          <Alert>{problem}</Alert>
        </div>
      )}
    </div>
  )
}

function groupByDay(items: readonly WorkoutExercise[]): [string, WorkoutExercise[]][] {
  const map = new Map<string, WorkoutExercise[]>()
  for (const item of items) {
    const list = map.get(item.dayLabel) ?? []
    list.push(item)
    map.set(item.dayLabel, list)
  }
  return [...map.entries()]
}

/**
 * Personal workout plan builder, science-backed split suggestions, and local PDF/image import.
 */
export function WorkoutsScreen() {
  useDocumentTitle('Workouts')
  const { client } = useAuth()
  const { answers } = useProfile()
  const profile = answers ? toProfile(answers) : null
  const suggestion = suggestWorkoutPlan(profile)

  const [items, setItems] = useState<WorkoutExercise[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [draft, setDraft] = useState<WorkoutExerciseDraft>(EMPTY_WORKOUT_DRAFT)
  const [problems, setProblems] = useState<Partial<Record<WorkoutDraftProblem, string>>>({})
  const [editingId, setEditingId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const [importing, setImporting] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const [importedDrafts, setImportedDrafts] = useState<WorkoutExerciseDraft[] | null>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const formId = useId()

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

  function change(field: keyof WorkoutExerciseDraft, value: string) {
    setDraft((cur) => ({ ...cur, [field]: value }))
    setProblems((cur) => ({ ...cur, [field]: undefined }))
  }

  async function saveManual() {
    const check = readWorkoutDraft(draft)
    if (check.problems) {
      setProblems(check.problems)
      return
    }
    setSaving(true)
    setActionError(null)
    try {
      if (editingId) {
        const updated = await updateWorkoutExercise(client, editingId, check.item)
        setItems((cur) => (cur ? cur.map((x) => (x.id === editingId ? updated : x)) : [updated]))
        setEditingId(null)
      } else {
        const created = await createWorkoutExercises(client, [check.item], items?.length ?? 0)
        setItems((cur) => (cur ? [...cur, ...created] : created))
      }
      setDraft(EMPTY_WORKOUT_DRAFT)
      setProblems({})
    } catch (err: unknown) {
      setActionError(err instanceof LogError ? err.message : "We couldn't save your exercise.")
    } finally {
      setSaving(false)
    }
  }

  function startEdit(item: WorkoutExercise) {
    setEditingId(item.id)
    setDraft({
      dayLabel: item.dayLabel,
      exercise: item.exercise,
      sets: String(item.sets),
      reps: item.reps,
      notes: item.notes ?? '',
    })
    setProblems({})
  }

  function cancelEdit() {
    setEditingId(null)
    setDraft(EMPTY_WORKOUT_DRAFT)
    setProblems({})
  }

  async function handleRemove(id: string) {
    setActionError(null)
    try {
      await removeWorkoutExercise(client, id)
      setItems((cur) => (cur ? cur.filter((x) => x.id !== id) : cur))
      if (editingId === id) cancelEdit()
    } catch (err: unknown) {
      setActionError(err instanceof LogError ? err.message : "We couldn't remove this exercise.")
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

  async function handleFileSelect(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setImporting(true)
    setImportError(null)
    setImportedDrafts(null)
    try {
      const parsed = await importWorkoutFile(file)
      if (parsed.length === 0) {
        setImportError(
          'No exercises were matched in that file. Look for lines like "Bench press 3x10" or add them manually below.',
        )
      } else {
        setImportedDrafts(parsed)
      }
    } catch (err: unknown) {
      setImportError(err instanceof Error ? err.message : "We couldn't read that file.")
    } finally {
      setImporting(false)
    }
  }

  async function saveImported() {
    if (!importedDrafts) return
    const valid: WorkoutExerciseInput[] = []
    for (const row of importedDrafts) {
      const check = readWorkoutDraft(row)
      if (check.item) valid.push(check.item)
    }
    if (valid.length === 0) {
      setImportError('Fix or remove invalid rows before saving.')
      return
    }
    setSaving(true)
    setImportError(null)
    try {
      const created = await createWorkoutExercises(client, valid, items?.length ?? 0)
      setItems((cur) => (cur ? [...cur, ...created] : created))
      setImportedDrafts(null)
    } catch (err: unknown) {
      setImportError(err instanceof LogError ? err.message : "We couldn't save the imported plan.")
    } finally {
      setSaving(false)
    }
  }

  const days = items ? groupByDay(items) : []

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 tabIndex={-1} className="m-0 text-heading font-semibold focus:outline-none">
          Workouts
        </h1>
        <p className="m-0 text-body-sm text-koshur-muted text-balance!">
          Build your weekly plan or use a suggested workout split.
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        <div className="flex flex-col gap-6 lg:col-span-7">
          <section aria-labelledby="workout-form-heading" className={CARD}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="workout-form-heading" className="m-0 text-body font-semibold">
                {editingId ? 'Edit exercise' : 'Add to your plan'}
              </h2>
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,application/pdf,image/*"
                  onChange={handleFileSelect}
                  className="sr-only"
                  aria-label="Upload workout PDF or image"
                />
                <Button
                  variant="secondary"
                  size="small"
                  disabled={importing || saving}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload aria-hidden="true" size={16} strokeWidth={2} />
                  {importing ? 'Reading file' : 'Import PDF or image'}
                </Button>
              </div>
            </div>

            {importError && <Alert>{importError}</Alert>}

            {importedDrafts && (
              <div className="flex flex-col gap-3 rounded-xl border border-koshur-border bg-koshur-base p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="m-0 text-body-sm font-semibold text-koshur-silk">
                    Imported exercises ({importedDrafts.length})
                  </p>
                  <button
                    type="button"
                    onClick={() => setImportedDrafts(null)}
                    className={`rounded-lg px-2 py-1 text-caption text-koshur-muted hover:text-koshur-silk ${FOCUS_RING}`}
                  >
                    Discard
                  </button>
                </div>
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {importedDrafts.map((row, idx) => (
                    <li
                      key={`${row.dayLabel}-${row.exercise}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-koshur-border bg-koshur-surface px-3 py-2 text-body-sm"
                    >
                      <span className="min-w-0 truncate">
                        <span className="text-koshur-muted">{row.dayLabel}: </span>
                        <span className="font-semibold text-koshur-silk">{row.exercise}</span>
                        <span className="text-koshur-muted">
                          {' '}
                          ({row.sets} × {row.reps})
                        </span>
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove imported ${row.exercise}`}
                        onClick={() =>
                          setImportedDrafts((cur) => (cur ? cur.filter((_, i) => i !== idx) : null))
                        }
                        className="text-caption text-koshur-muted hover:text-alert-surplus"
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
                <Button size="small" disabled={saving} onClick={saveImported}>
                  {saving ? 'Saving' : 'Save imported plan'}
                </Button>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field
                id={`${formId}-day`}
                label="Day"
                value={draft.dayLabel}
                onChange={(v) => change('dayLabel', v)}
                placeholder="Day 1 or Monday"
                problem={problems.dayLabel}
                maxLength={MAX_DAY_LABEL}
              />
              <Field
                id={`${formId}-exercise`}
                label="Exercise"
                value={draft.exercise}
                onChange={(v) => change('exercise', v)}
                placeholder="Bench press"
                problem={problems.exercise}
                maxLength={MAX_EXERCISE_NAME}
              />
              <Field
                id={`${formId}-sets`}
                label="Sets"
                value={draft.sets}
                onChange={(v) => change('sets', v)}
                placeholder="3"
                problem={problems.sets}
                inputMode="numeric"
              />
              <Field
                id={`${formId}-reps`}
                label="Reps"
                value={draft.reps}
                onChange={(v) => change('reps', v)}
                placeholder="8-12"
                problem={problems.reps}
                maxLength={MAX_REPS_TEXT}
              />
            </div>
            <Field
              id={`${formId}-notes`}
              label="Notes"
              value={draft.notes}
              onChange={(v) => change('notes', v)}
              placeholder="Optional, such as 60 kg or rest 90 sec"
              problem={problems.notes}
              maxLength={MAX_WORKOUT_NOTES}
            />

            {actionError && <Alert>{actionError}</Alert>}

            <div className="flex flex-wrap gap-2.5">
              <Button disabled={saving} onClick={saveManual} className="flex-1">
                <Plus aria-hidden="true" size={16} strokeWidth={2.5} />
                {saving ? 'Saving' : editingId ? 'Save changes' : 'Add exercise'}
              </Button>
              {editingId && (
                <Button variant="secondary" onClick={cancelEdit}>
                  Cancel
                </Button>
              )}
            </div>
          </section>

          <section aria-labelledby="workout-plan-heading" className={CARD}>
            <div className="flex items-center gap-2">
              <Dumbbell aria-hidden="true" size={18} strokeWidth={2} className="text-deficit-ring" />
              <h2 id="workout-plan-heading" className="m-0 text-body font-semibold">
                Your workout plan
              </h2>
            </div>

            {loadError ? (
              <Alert>{loadError}</Alert>
            ) : items === null ? (
              <p className="m-0 text-body-sm text-koshur-muted">Loading your workout plan...</p>
            ) : days.length === 0 ? (
              <p className="m-0 text-body-sm text-koshur-muted">
                No exercises added yet. Type one above, import a PDF or image, or add the suggested plan.
              </p>
            ) : (
              <div className="flex flex-col gap-5">
                {days.map(([day, exercises]) => (
                  <div key={day} className="flex flex-col gap-2">
                    <h3 className="m-0 text-body-sm font-semibold text-koshur-silk">{day}</h3>
                    <ul className="m-0 flex list-none flex-col gap-2 p-0">
                      {exercises.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-3 rounded-xl border border-koshur-border bg-koshur-base px-3.5 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="m-0 text-body-sm font-semibold text-koshur-silk">{item.exercise}</p>
                            <p className="m-0 text-caption text-koshur-muted">
                              {item.sets} {item.sets === 1 ? 'set' : 'sets'} × {item.reps}
                              {item.notes ? ` · ${item.notes}` : ''}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={`Edit ${item.exercise}`}
                              onClick={() => startEdit(item)}
                              className={ICON_BTN}
                            >
                              <Pencil aria-hidden="true" size={16} strokeWidth={2} />
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove ${item.exercise}`}
                              onClick={() => handleRemove(item.id)}
                              className={ICON_BTN}
                            >
                              <Trash2 aria-hidden="true" size={16} strokeWidth={2} />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <section aria-labelledby="workout-suggestion-heading" className={`${CARD} lg:col-span-5`}>
          <div className="flex items-center gap-2">
            <BookOpen aria-hidden="true" size={18} strokeWidth={2} className="text-deficit-ring" />
            <h2 id="workout-suggestion-heading" className="m-0 text-body font-semibold">
              Suggested for your goal
            </h2>
          </div>
          <div className="flex flex-col gap-1.5">
            <p className="m-0 text-title font-semibold text-koshur-silk">{suggestion.title}</p>
            <p className="m-0 text-body-sm text-koshur-muted">{suggestion.summary}</p>
            <p className="m-0 text-body-sm text-koshur-muted">{suggestion.cardioNote}</p>
          </div>
          <div className="rounded-xl border border-koshur-border bg-koshur-base p-3 text-caption text-koshur-muted">
            <span className="font-semibold text-koshur-silk">Research basis: </span>
            {suggestion.citation}{' '}
            <Link href="/sources" className={`font-semibold text-koshur-silk underline ${FOCUS_RING}`}>
              See sources
            </Link>
          </div>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-body-sm">
            {suggestion.exercises.slice(0, 6).map((ex, i) => (
              <li key={`${ex.dayLabel}-${ex.exercise}-${i}`} className="flex justify-between gap-2">
                <span className="text-koshur-silk">
                  <span className="text-koshur-muted">{ex.dayLabel}: </span>
                  {ex.exercise}
                </span>
                <span className="shrink-0 text-koshur-muted">
                  {ex.sets} × {ex.reps}
                </span>
              </li>
            ))}
            {suggestion.exercises.length > 6 && (
              <li className="text-caption text-koshur-muted">
                +{suggestion.exercises.length - 6} more exercises across the week
              </li>
            )}
          </ul>
          <Button variant="secondary" disabled={saving} onClick={handleUseSuggestion} className="w-full">
            {saving ? 'Adding' : 'Use suggested plan'}
          </Button>
        </section>
      </div>
    </div>
  )
}
