import { ChevronLeft, Loader2, Plus, Trash2, Upload } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation } from 'wouter'
import { useAuth } from '../auth/context.ts'
import { Alert } from '../components/Alert.tsx'
import { Button } from '../components/Button.tsx'
import { buttonClass } from '../components/buttonStyles.ts'
import { LogError } from '../lib/logs.ts'
import { importWorkoutFile } from '../lib/workoutImport.ts'
import {
  EMPTY_WORKOUT_DRAFT,
  MAX_DAY_LABEL,
  MAX_EXERCISE_NAME,
  MAX_REPS_TEXT,
  MAX_WORKOUT_NOTES,
  createWorkoutExercises,
  fetchWorkoutExercise,
  fetchWorkoutExercises,
  readWorkoutDraft,
  removeWorkoutExercise,
  updateWorkoutExercise,
  type WorkoutDraftProblem,
  type WorkoutExerciseDraft,
  type WorkoutExerciseInput,
} from '../lib/workouts.ts'
import { useDocumentTitle } from '../shell/useDocumentTitle.ts'

const CARD = 'flex flex-col gap-4 rounded-2xl border border-koshur-border bg-koshur-surface p-5 lg:p-6'
const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-deficit-ring'
const WEEKDAYS = [
  ['Mon', 'Monday'],
  ['Tue', 'Tuesday'],
  ['Wed', 'Wednesday'],
  ['Thu', 'Thursday'],
  ['Fri', 'Friday'],
  ['Sat', 'Saturday'],
  ['Sun', 'Sunday'],
] as const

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

/**
 * Dedicated Workouts subpage for importing a PDF/image or adding and editing exercises manually.
 */
export function AddWorkoutScreen({ editId }: { editId?: string }) {
  const isEditing = Boolean(editId)
  useDocumentTitle(isEditing ? 'Edit exercise' : 'Add workout')
  const { client } = useAuth()
  const [, setLocation] = useLocation()

  const [draft, setDraft] = useState<WorkoutExerciseDraft>(EMPTY_WORKOUT_DRAFT)
  const [problems, setProblems] = useState<Partial<Record<WorkoutDraftProblem, string>>>({})
  const [loadingEdit, setLoadingEdit] = useState(isEditing)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const [importing, setImporting] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const [importedDrafts, setImportedDrafts] = useState<WorkoutExerciseDraft[] | null>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const formId = useId()

  useEffect(() => {
    if (!editId) return
    let active = true
    fetchWorkoutExercise(client, editId).then(
      (item) => {
        if (!active) return
        if (!item) {
          setLoadError('This exercise could not be found.')
        } else {
          setDraft({
            dayLabel: item.dayLabel,
            exercise: item.exercise,
            sets: String(item.sets),
            reps: item.reps,
            notes: item.notes ?? '',
          })
        }
        setLoadingEdit(false)
      },
      (err: unknown) => {
        if (!active) return
        setLoadError(err instanceof LogError ? err.message : "We couldn't load this exercise.")
        setLoadingEdit(false)
      },
    )
    return () => {
      active = false
    }
  }, [client, editId])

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
      if (editId) {
        await updateWorkoutExercise(client, editId, check.item)
      } else {
        const existing = await fetchWorkoutExercises(client)
        await createWorkoutExercises(client, [check.item], existing.length)
      }
      setLocation('/workouts')
    } catch (err: unknown) {
      setActionError(err instanceof LogError ? err.message : "We couldn't save your exercise.")
    } finally {
      setSaving(false)
    }
  }

  async function handleRemove() {
    if (!editId) return
    setRemoving(true)
    setActionError(null)
    try {
      await removeWorkoutExercise(client, editId)
      setLocation('/workouts')
    } catch (err: unknown) {
      setActionError(err instanceof LogError ? err.message : "We couldn't remove this exercise.")
      setRemoving(false)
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
      const existing = await fetchWorkoutExercises(client)
      await createWorkoutExercises(client, valid, existing.length)
      setLocation('/workouts')
    } catch (err: unknown) {
      setImportError(err instanceof LogError ? err.message : "We couldn't save the imported plan.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href="/workouts"
          className={`inline-flex min-h-11 items-center gap-1 self-start text-body-sm font-semibold text-koshur-silk transition-colors hover:text-deficit-ring ${FOCUS_RING}`}
        >
          <ChevronLeft aria-hidden="true" size={20} strokeWidth={2} />
          Workouts
        </Link>
        <h1 tabIndex={-1} className="m-0 text-heading font-semibold focus:outline-none">
          {isEditing ? 'Edit exercise' : 'Add workout'}
        </h1>
        <p className="m-0 text-body-sm text-koshur-muted text-balance!">
          {isEditing
            ? 'Update the details for this exercise.'
            : 'Import a workout file on this device or type your exercises manually.'}
        </p>
      </div>

      {!isEditing && (
        <section aria-labelledby="workout-import-heading" className={CARD}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <h2 id="workout-import-heading" className="m-0 text-body font-semibold">
                Import PDF or image
              </h2>
              <p className="m-0 text-body-sm text-koshur-muted text-balance!">
                Reads your plan locally in your browser without uploading the file.
              </p>
            </div>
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
                {importing ? (
                  <Loader2 aria-hidden="true" size={16} strokeWidth={2} className="animate-spin" />
                ) : (
                  <Upload aria-hidden="true" size={16} strokeWidth={2} />
                )}
                {importing ? 'Reading file' : 'Choose file'}
              </Button>
            </div>
          </div>

          {importing && (
            <output
              aria-busy="true"
              className="flex flex-col gap-3 rounded-xl border border-koshur-border bg-koshur-base p-4"
            >
              <div className="flex items-center gap-2.5">
                <Loader2
                  aria-hidden="true"
                  size={18}
                  strokeWidth={2}
                  className="animate-spin text-deficit-ring"
                />
                <p className="m-0 text-body-sm font-semibold text-koshur-silk">
                  Reading your workout file...
                </p>
              </div>
              <p className="m-0 text-caption text-koshur-muted">
                Extracting days, exercises, sets, and reps on this device.
              </p>
              <div className="flex animate-pulse flex-col gap-2">
                <div className="h-9 w-full rounded-lg bg-koshur-border" />
                <div className="h-9 w-4/5 rounded-lg bg-koshur-border" />
              </div>
            </output>
          )}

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
                  className={`min-h-11 rounded-lg px-2.5 text-caption text-koshur-muted hover:text-koshur-silk ${FOCUS_RING}`}
                >
                  Discard
                </button>
              </div>
              <ul className="m-0 flex list-none flex-col divide-y divide-koshur-border p-0">
                {importedDrafts.map((row, idx) => (
                  <li
                    key={`${row.dayLabel}-${row.exercise}-${idx}`}
                    className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0 text-body-sm"
                  >
                    <span className="min-w-0">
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
                      className={`min-h-11 shrink-0 rounded-lg px-2 text-caption text-koshur-muted hover:text-alert-surplus ${FOCUS_RING}`}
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
        </section>
      )}

      <section aria-labelledby="workout-form-heading" className={CARD}>
        <h2 id="workout-form-heading" className="m-0 text-body font-semibold">
          {isEditing ? 'Exercise details' : 'Add manually'}
        </h2>

        {loadError ? (
          <Alert>{loadError}</Alert>
        ) : loadingEdit ? (
          <p className="m-0 text-body-sm text-koshur-muted">Loading exercise...</p>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <fieldset className="m-0 flex flex-wrap gap-1.5 border-0 p-0">
                <legend className="sr-only">Quick day presets</legend>
                {WEEKDAYS.map(([short, full]) => {
                  const selected = draft.dayLabel.trim().toLowerCase() === full.toLowerCase()
                  return (
                    <button
                      key={full}
                      type="button"
                      onClick={() => change('dayLabel', full)}
                      className={`min-h-11 rounded-full border px-3 text-caption font-semibold transition-colors ${FOCUS_RING} ${
                        selected
                          ? 'border-deficit-ring bg-koshur-base text-deficit-ring'
                          : 'border-koshur-border bg-koshur-base text-koshur-muted hover:border-deficit-ring hover:text-koshur-silk'
                      }`}
                    >
                      {short}
                    </button>
                  )
                })}
              </fieldset>
              <Field
                id={`${formId}-day`}
                label="Day"
                value={draft.dayLabel}
                onChange={(v) => change('dayLabel', v)}
                placeholder="Monday"
                problem={problems.dayLabel}
                maxLength={MAX_DAY_LABEL}
              />
            </div>
            <Field
              id={`${formId}-exercise`}
              label="Exercise"
              value={draft.exercise}
              onChange={(v) => change('exercise', v)}
              placeholder="Bench press"
              problem={problems.exercise}
              maxLength={MAX_EXERCISE_NAME}
            />
            <div className="grid grid-cols-2 gap-3">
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
              placeholder="Optional (e.g. 60 kg, 90s rest)"
              problem={problems.notes}
              maxLength={MAX_WORKOUT_NOTES}
            />

            {actionError && <Alert>{actionError}</Alert>}

            <div className="flex flex-wrap gap-2.5">
              <Button disabled={saving || removing} onClick={saveManual} className="flex-1">
                <Plus aria-hidden="true" size={16} strokeWidth={2.5} />
                {saving ? 'Saving' : isEditing ? 'Save changes' : 'Add exercise'}
              </Button>
              {isEditing && (
                <Link href="/workouts" className={buttonClass('secondary', 'large')}>
                  Cancel
                </Link>
              )}
            </div>
            {isEditing && (
              <Button
                variant="secondary"
                disabled={saving || removing}
                onClick={handleRemove}
                className="w-full"
              >
                <Trash2 aria-hidden="true" size={16} strokeWidth={2} />
                {removing ? 'Removing' : 'Remove exercise'}
              </Button>
            )}
          </>
        )}
      </section>
    </div>
  )
}
