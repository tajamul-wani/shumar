import { ChevronLeft, Loader2, Plus, Trash2, Upload } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation } from 'wouter'
import { useAuth } from '../auth/context.ts'
import { Alert } from '../components/Alert.tsx'
import { Button } from '../components/Button.tsx'
import { buttonClass } from '../components/buttonStyles.ts'
import { LogError } from '../lib/logs.ts'
import { extractTextFromFile, parseWorkoutText } from '../lib/workoutImport.ts'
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
const DEFAULT_ROW_COUNT = 5
const WEEKDAYS = [
  ['Mon', 'Monday'],
  ['Tue', 'Tuesday'],
  ['Wed', 'Wednesday'],
  ['Thu', 'Thursday'],
  ['Fri', 'Friday'],
  ['Sat', 'Saturday'],
  ['Sun', 'Sunday'],
] as const

interface RowDraft {
  sets: string
  reps: string
  notes: string
  exercise: string
}

type RowProblem = Partial<Record<'sets' | 'reps' | 'notes' | 'exercise', string>>

const DEFAULT_PLACEHOLDERS: readonly RowDraft[] = [
  { exercise: 'Bench press', sets: '3', reps: '8-10', notes: '60 kg (optional)' },
  { exercise: 'Incline dumbbell press', sets: '3', reps: '8-12', notes: '90s rest' },
  { exercise: 'Lat pulldown', sets: '4', reps: '10-12', notes: 'Controlled' },
  { exercise: 'Overhead press', sets: '3', reps: '8-10', notes: 'Optional' },
  { exercise: 'Plank', sets: '3', reps: '45 sec', notes: 'Core' },
]

function placeholderFor(index: number): RowDraft {
  return DEFAULT_PLACEHOLDERS[index] ?? { exercise: `Exercise ${index + 1}`, sets: '', reps: '', notes: '' }
}
function emptyRow(): RowDraft {
  return { sets: '', reps: '', notes: '', exercise: '' }
}

function createDefaultRows(): RowDraft[] {
  return Array.from({ length: DEFAULT_ROW_COUNT }, emptyRow)
}

function isRowBlank(row: RowDraft): boolean {
  return !row.sets.trim() && !row.reps.trim() && !row.notes.trim() && !row.exercise.trim()
}

interface FieldProps {
  id: string
  label: string
  hideLabelOnDesktop?: boolean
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
  hideLabelOnDesktop = false,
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
      <label
        htmlFor={id}
        className={
          hideLabelOnDesktop ? 'text-caption text-koshur-muted md:sr-only' : 'text-body-sm text-koshur-muted'
        }
      >
        {label}
      </label>
      <div
        className={`flex h-11 items-center rounded-xl border bg-koshur-base px-3 has-focus-visible:ring-2 has-focus-visible:ring-deficit-ring ${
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
          className="min-w-0 flex-1 bg-transparent text-body-sm text-koshur-silk placeholder:text-koshur-muted outline-none sm:text-body"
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

function DaySelector({
  id,
  value,
  problem,
  onChange,
}: {
  id: string
  value: string
  problem?: string
  onChange: (value: string) => void
}) {
  return (
    <div className="flex flex-col gap-2">
      <fieldset className="m-0 flex flex-wrap gap-1.5 border-0 p-0">
        <legend className="sr-only">Quick day presets</legend>
        {WEEKDAYS.map(([short, full]) => {
          const selected = value.trim().toLowerCase() === full.toLowerCase()
          return (
            <button
              key={full}
              type="button"
              onClick={() => onChange(full)}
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
        id={id}
        label="Day"
        value={value}
        onChange={onChange}
        placeholder="Monday"
        problem={problem}
        maxLength={MAX_DAY_LABEL}
      />
    </div>
  )
}

/**
 * Dedicated Workouts subpage for importing a PDF/image, batch-adding a day's exercises
 * in a 5-row table, or editing/removing a single saved exercise.
 */
export function AddWorkoutScreen({ editId }: { editId?: string }) {
  const isEditing = Boolean(editId)
  useDocumentTitle(isEditing ? 'Edit exercise' : 'Add workout')
  const { client } = useAuth()
  const [, setLocation] = useLocation()

  // Single-exercise edit state
  const [editDraft, setEditDraft] = useState<WorkoutExerciseDraft>(EMPTY_WORKOUT_DRAFT)
  const [editProblems, setEditProblems] = useState<Partial<Record<WorkoutDraftProblem, string>>>({})
  const [loadingEdit, setLoadingEdit] = useState(isEditing)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)

  // Batch per-day table state (5 rows by default)
  const [dayLabel, setDayLabel] = useState('')
  const [dayProblem, setDayProblem] = useState<string | undefined>(undefined)
  const [rows, setRows] = useState<RowDraft[]>(createDefaultRows)
  const [rowProblems, setRowProblems] = useState<RowProblem[]>([])

  const [saving, setSaving] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  // File import state
  const [importing, setImporting] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const [extractedText, setExtractedText] = useState<string | null>(null)
  const [showRawText, setShowRawText] = useState(false)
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
          setEditDraft({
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

  function changeEdit(field: keyof WorkoutExerciseDraft, value: string) {
    setEditDraft((cur) => ({ ...cur, [field]: value }))
    setEditProblems((cur) => ({ ...cur, [field]: undefined }))
  }

  function changeRow(index: number, field: keyof RowDraft, value: string) {
    setRows((cur) => cur.map((r, i) => (i === index ? { ...r, [field]: value } : r)))
    setRowProblems((cur) => cur.map((p, i) => (i === index ? { ...p, [field]: undefined } : p)))
    setActionError(null)
  }

  function removeRow(index: number) {
    setRows((cur) => (cur.length > 1 ? cur.filter((_, i) => i !== index) : [emptyRow()]))
    setRowProblems((cur) => (cur.length > 1 ? cur.filter((_, i) => i !== index) : []))
  }

  async function saveEdit() {
    if (!editId) return
    const check = readWorkoutDraft(editDraft)
    if (check.problems) {
      setEditProblems(check.problems)
      return
    }
    setSaving(true)
    setActionError(null)
    try {
      await updateWorkoutExercise(client, editId, check.item)
      setLocation('/workouts')
    } catch (err: unknown) {
      setActionError(err instanceof LogError ? err.message : "We couldn't save your exercise.")
    } finally {
      setSaving(false)
    }
  }

  async function saveDayPlan() {
    const activeIndices = rows.map((row, i) => ({ row, i })).filter(({ row }) => !isRowBlank(row))

    if (activeIndices.length === 0) {
      const dayCheck = readWorkoutDraft({ ...EMPTY_WORKOUT_DRAFT, dayLabel })
      if (dayCheck.problems?.dayLabel) setDayProblem(dayCheck.problems.dayLabel)
      setActionError('Enter at least one exercise to save.')
      return
    }

    let nextDayProblem: string | undefined
    const nextRowProblems: RowProblem[] = rows.map(() => ({}))
    const validItems: WorkoutExerciseInput[] = []
    let hasErrors = false

    for (const { row, i } of activeIndices) {
      const check = readWorkoutDraft({
        dayLabel,
        exercise: row.exercise,
        sets: row.sets,
        reps: row.reps,
        notes: row.notes,
      })
      if (check.problems) {
        hasErrors = true
        if (check.problems.dayLabel) nextDayProblem = check.problems.dayLabel
        nextRowProblems[i] = {
          sets: check.problems.sets,
          reps: check.problems.reps,
          notes: check.problems.notes,
          exercise: check.problems.exercise,
        }
      } else {
        validItems.push(check.item)
      }
    }

    if (hasErrors) {
      setDayProblem(nextDayProblem)
      setRowProblems(nextRowProblems)
      return
    }

    setSaving(true)
    setActionError(null)
    try {
      const existing = await fetchWorkoutExercises(client)
      await createWorkoutExercises(client, validItems, existing.length)
      setLocation('/workouts')
    } catch (err: unknown) {
      setActionError(err instanceof LogError ? err.message : "We couldn't save your workout plan.")
    } finally {
      setSaving(false)
    }
  }

  async function handleRemoveEdit() {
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
    setExtractedText(null)
    setShowRawText(false)
    setImportedDrafts(null)
    try {
      const text = await extractTextFromFile(file)
      const parsed = parseWorkoutText(text)
      if (parsed.length === 0) {
        setExtractedText(text.trim() || null)
        setImportError(
          'No exercises were matched in that file. Check the extracted text below or enter your plan in the table.',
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

  function changeImported(idx: number, field: keyof WorkoutExerciseDraft, value: string) {
    setImportedDrafts((cur) =>
      cur ? cur.map((row, i) => (i === idx ? { ...row, [field]: value } : row)) : null,
    )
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
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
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
            ? 'Update or remove this exercise from your plan.'
            : 'Import a PDF or image on this device, or fill in a day plan below.'}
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
                Scanning days, exercises, sets, and reps on this device.
              </p>
              <div className="flex animate-pulse flex-col gap-2">
                <div className="h-9 w-full rounded-lg bg-koshur-border" />
                <div className="h-9 w-4/5 rounded-lg bg-koshur-border" />
              </div>
            </output>
          )}

          {importError && <Alert>{importError}</Alert>}

          {extractedText && (
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setShowRawText((cur) => !cur)}
                className={`self-start text-caption font-semibold text-koshur-muted underline hover:text-koshur-silk ${FOCUS_RING}`}
              >
                {showRawText ? 'Hide extracted text' : 'View extracted text'}
              </button>
              {showRawText && (
                <pre className="m-0 max-h-48 overflow-auto rounded-xl border border-koshur-border bg-koshur-base p-3 text-caption whitespace-pre-wrap text-koshur-muted">
                  {extractedText}
                </pre>
              )}
            </div>
          )}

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
                  <li key={idx} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                    <div className="grid grid-cols-2 gap-2 md:grid-cols-12">
                      <div className="col-span-2 md:col-span-2">
                        <Field
                          id={`${formId}-imp-day-${idx}`}
                          label="Day"
                          value={row.dayLabel}
                          onChange={(v) => changeImported(idx, 'dayLabel', v)}
                          placeholder="Monday"
                          maxLength={MAX_DAY_LABEL}
                        />
                      </div>
                      <div className="md:col-span-2">
                        <Field
                          id={`${formId}-imp-sets-${idx}`}
                          label="Sets"
                          value={row.sets}
                          onChange={(v) => changeImported(idx, 'sets', v)}
                          placeholder="3"
                          inputMode="numeric"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <Field
                          id={`${formId}-imp-reps-${idx}`}
                          label="Reps"
                          value={row.reps}
                          onChange={(v) => changeImported(idx, 'reps', v)}
                          placeholder="8-12"
                          maxLength={MAX_REPS_TEXT}
                        />
                      </div>
                      <div className="col-span-2 md:col-span-2">
                        <Field
                          id={`${formId}-imp-notes-${idx}`}
                          label="Notes"
                          value={row.notes}
                          onChange={(v) => changeImported(idx, 'notes', v)}
                          placeholder="Notes"
                          maxLength={MAX_WORKOUT_NOTES}
                        />
                      </div>
                      <div className="col-span-2 md:col-span-3">
                        <Field
                          id={`${formId}-imp-ex-${idx}`}
                          label="Exercise"
                          value={row.exercise}
                          onChange={(v) => changeImported(idx, 'exercise', v)}
                          placeholder="Exercise"
                          maxLength={MAX_EXERCISE_NAME}
                        />
                      </div>
                      <div className="col-span-2 flex items-end justify-end md:col-span-1">
                        <button
                          type="button"
                          aria-label={`Remove imported ${row.exercise || idx + 1}`}
                          onClick={() =>
                            setImportedDrafts((cur) => (cur ? cur.filter((_, i) => i !== idx) : null))
                          }
                          className={`inline-flex size-11 items-center justify-center rounded-xl text-koshur-muted hover:text-alert-surplus ${FOCUS_RING}`}
                        >
                          <Trash2 aria-hidden="true" size={16} strokeWidth={2} />
                        </button>
                      </div>
                    </div>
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
        ) : isEditing ? (
          <>
            <DaySelector
              id={`${formId}-edit-day`}
              value={editDraft.dayLabel}
              problem={editProblems.dayLabel}
              onChange={(v) => changeEdit('dayLabel', v)}
            />
            <div className="grid grid-cols-2 gap-3 md:grid-cols-12">
              <div className="col-span-2 md:col-span-5">
                <Field
                  id={`${formId}-edit-exercise`}
                  label="Exercise name"
                  value={editDraft.exercise}
                  onChange={(v) => changeEdit('exercise', v)}
                  placeholder="Bench press"
                  problem={editProblems.exercise}
                  maxLength={MAX_EXERCISE_NAME}
                />
              </div>
              <div className="md:col-span-1">
                <Field
                  id={`${formId}-edit-sets`}
                  label="Sets"
                  value={editDraft.sets}
                  onChange={(v) => changeEdit('sets', v)}
                  placeholder="3"
                  problem={editProblems.sets}
                  inputMode="numeric"
                />
              </div>
              <div className="md:col-span-2">
                <Field
                  id={`${formId}-edit-reps`}
                  label="Reps"
                  value={editDraft.reps}
                  onChange={(v) => changeEdit('reps', v)}
                  placeholder="8-12"
                  problem={editProblems.reps}
                  maxLength={MAX_REPS_TEXT}
                />
              </div>
              <div className="col-span-2 md:col-span-4">
                <Field
                  id={`${formId}-edit-notes`}
                  label="Notes"
                  value={editDraft.notes}
                  onChange={(v) => changeEdit('notes', v)}
                  placeholder="Optional (e.g. 60 kg)"
                  problem={editProblems.notes}
                  maxLength={MAX_WORKOUT_NOTES}
                />
              </div>
            </div>

            {actionError && <Alert>{actionError}</Alert>}

            <div className="flex flex-wrap gap-2.5">
              <Button disabled={saving || removing} onClick={saveEdit} className="flex-1">
                {saving ? 'Saving' : 'Save changes'}
              </Button>
              <Link href="/workouts" className={buttonClass('secondary', 'large')}>
                Cancel
              </Link>
            </div>
            <Button
              variant="secondary"
              disabled={saving || removing}
              onClick={handleRemoveEdit}
              className="w-full"
            >
              <Trash2 aria-hidden="true" size={16} strokeWidth={2} />
              {removing ? 'Removing' : 'Remove exercise'}
            </Button>
          </>
        ) : (
          <>
            <DaySelector
              id={`${formId}-day`}
              value={dayLabel}
              problem={dayProblem}
              onChange={(v) => {
                setDayLabel(v)
                setDayProblem(undefined)
              }}
            />

            <div className="flex flex-col gap-3">
              <div className="hidden grid-cols-12 gap-2.5 px-1 text-caption font-semibold text-koshur-muted md:grid">
                <span className="col-span-4">Exercise name</span>
                <span className="col-span-1">Sets</span>
                <span className="col-span-2">Reps</span>
                <span className="col-span-4">Notes</span>
                <span className="col-span-1 text-right">Remove</span>
              </div>

              <div className="flex flex-col divide-y divide-koshur-border rounded-xl border border-koshur-border bg-koshur-base/40 px-3.5 py-2 md:px-4">
                {rows.map((row, idx) => {
                  const rowProblem = rowProblems[idx] ?? {}
                  const ph = placeholderFor(idx)
                  return (
                    <div key={idx} className="flex flex-col gap-2 py-3 first:pt-1.5 last:pb-1.5">
                      <div className="flex items-center justify-between md:hidden">
                        <span className="text-caption font-semibold text-koshur-muted">
                          Exercise {idx + 1}
                        </span>
                        {rows.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeRow(idx)}
                            className={`inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-body-sm font-semibold text-alert-surplus hover:underline ${FOCUS_RING}`}
                          >
                            <Trash2 aria-hidden="true" size={14} strokeWidth={2} />
                            Remove
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-12 md:items-start">
                        <div className="col-span-2 md:col-span-4">
                          <Field
                            id={`${formId}-row-${idx}-exercise`}
                            label="Exercise name"
                            hideLabelOnDesktop
                            value={row.exercise}
                            onChange={(v) => changeRow(idx, 'exercise', v)}
                            placeholder={ph.exercise}
                            problem={rowProblem.exercise}
                            maxLength={MAX_EXERCISE_NAME}
                          />
                        </div>
                        <div className="md:col-span-1">
                          <Field
                            id={`${formId}-row-${idx}-sets`}
                            label="Sets"
                            hideLabelOnDesktop
                            value={row.sets}
                            onChange={(v) => changeRow(idx, 'sets', v)}
                            placeholder={ph.sets}
                            problem={rowProblem.sets}
                            inputMode="numeric"
                          />
                        </div>
                        <div className="md:col-span-2">
                          <Field
                            id={`${formId}-row-${idx}-reps`}
                            label="Reps"
                            hideLabelOnDesktop
                            value={row.reps}
                            onChange={(v) => changeRow(idx, 'reps', v)}
                            placeholder={ph.reps}
                            problem={rowProblem.reps}
                            maxLength={MAX_REPS_TEXT}
                          />
                        </div>
                        <div className="col-span-2 md:col-span-4">
                          <Field
                            id={`${formId}-row-${idx}-notes`}
                            label="Notes"
                            hideLabelOnDesktop
                            value={row.notes}
                            onChange={(v) => changeRow(idx, 'notes', v)}
                            placeholder={ph.notes}
                            problem={rowProblem.notes}
                            maxLength={MAX_WORKOUT_NOTES}
                          />
                        </div>
                        <div className="hidden md:col-span-1 md:flex md:justify-end">
                          {rows.length > 1 && (
                            <button
                              type="button"
                              aria-label={`Remove row ${idx + 1}`}
                              onClick={() => removeRow(idx)}
                              className={`inline-flex size-11 items-center justify-center rounded-xl text-alert-surplus hover:brightness-110 ${FOCUS_RING}`}
                            >
                              <Trash2 aria-hidden="true" size={16} strokeWidth={2} />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>

              <Button
                variant="secondary"
                size="small"
                disabled={saving}
                onClick={() => setRows((cur) => [...cur, emptyRow()])}
                className="self-start"
              >
                <Plus aria-hidden="true" size={16} strokeWidth={2.5} />
                Add another exercise
              </Button>
            </div>

            {actionError && <Alert>{actionError}</Alert>}

            <Button disabled={saving} onClick={saveDayPlan} className="w-full sm:w-auto sm:self-start">
              {saving ? 'Saving' : 'Save workout'}
            </Button>
          </>
        )}
      </section>
    </div>
  )
}
