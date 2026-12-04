import {
  MAX_DAY_LABEL,
  MAX_EXERCISE_NAME,
  MAX_REPS_TEXT,
  MAX_SETS,
  MAX_WORKOUT_NOTES,
  type WorkoutExerciseDraft,
} from './workouts.ts'

/**
 * Client-side workout plan extraction from text, PDFs (pdfjs-dist), and images (tesseract.js).
 * Files are processed in-memory on the user's device and never uploaded to any server.
 */

const MAX_IMPORT_ROWS = 50
const MAX_PDF_PAGES = 10
export const MAX_IMPORT_BYTES = 10 * 1024 * 1024

const DAY_TOKEN =
  '(?:monday|mon|tuesday|tue|tues|wednesday|wed|thursday|thu|thur|thurs|friday|fri|saturday|sat|sunday|sun|day\\s*\\d+|workout\\s*[a-z0-9]+|session\\s*\\d+|push|pull|legs|upper(?:\\s+body)?|lower(?:\\s+body)?|full\\s*body)'

const DAY_HEADING = new RegExp(
  `^(?:week\\s*\\d+\\s*[:\\-\\u2013]?\\s*)?(${DAY_TOKEN})(?:\\s*[:\\-\\u2013(]?\\s*(.+?)\\)?)?$`,
  'i',
)
const DAY_CELL = new RegExp(
  `^(?:week\\s*\\d+\\s*[:\\-\\u2013]?\\s*)?(${DAY_TOKEN})(?:\\s*[:\\-\\u2013(]?\\s*(.+?)\\)?)?$`,
  'i',
)

const REPS_TOKEN = '(?:\\d+(?:\\s*[-to]+\\s*\\d+)?(?:\\s*(?:sec|s|min|m|each|reps?|r))?|amrap|failure|max)'

/** Matches "Bench Press 3x10", "Squats 4*8-12", "Plank 3s x 45s (core)", etc. */
const SETS_X_REPS = new RegExp(
  `^(.+?)\\s*[-:|]?\\s*(\\d{1,2})\\s*(?:sets?|s)?\\s*[x×*]\\s*(${REPS_TOKEN})\\s*(?:\\(([^)]+)\\)|[-:|]\\s*(.+))?$`,
  'i',
)

/** Matches "Squats: 4 sets of 8-10" or "Squats 4 sets 10 reps". */
const SETS_OF_REPS = new RegExp(
  `^(.+?)\\s*[-:|]?\\s*(\\d{1,2})\\s+sets?\\s*(?:of|x|×|\\*)?\\s*(${REPS_TOKEN})\\s*(?:\\(([^)]+)\\)|[-:|]\\s*(.+))?$`,
  'i',
)

/** Matches standalone cells: "3" or "3 sets", and "8-12" or "10 reps" or "AMRAP". */
const SETS_CELL = /^(\d{1,2})(?:\s*sets?)?$/i
const REPS_CELL = new RegExp(`^(${REPS_TOKEN})$`, 'i')
const COMBINED_CELL = new RegExp(`^(\\d{1,2})\\s*(?:sets?|s)?\\s*[x×*]\\s*(${REPS_TOKEN})$`, 'i')

/** Matches space-separated tabular lines without column separators: "Bench Press 3 8-12". */
const TRAILING_SETS_REPS = new RegExp(`^(.+?)\\s+(\\d{1,2})\\s+(${REPS_TOKEN})$`, 'i')

const ROW_INDEX_CELL = /^(?:#?\d{1,2}[.)]?|[A-Z]\d)$/

const DAY_EXPANSIONS: Record<string, string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  tues: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  thur: 'Thursday',
  thurs: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
}

interface ColumnMap {
  dayCol: number | null
  exerciseCol: number | null
  setsCol: number | null
  repsCol: number | null
  notesCols: number[]
}

function clean(text: string, max: number): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, max)
}

function normalizeDay(raw: string, suffix?: string): string {
  const base = raw.replace(/\s+/g, ' ').trim()
  const expanded = DAY_EXPANSIONS[base.toLowerCase()] ?? base
  const titled = expanded.charAt(0).toUpperCase() + expanded.slice(1)
  return clean(suffix?.trim() ? `${titled} - ${suffix.trim()}` : titled, MAX_DAY_LABEL)
}

function splitColumns(line: string): string[] {
  if (line.includes('\t')) {
    return line
      .split(/\t+/)
      .map((c) => c.trim())
      .filter(Boolean)
  }
  if (line.includes('|')) {
    return line
      .split(/\|+/)
      .map((c) => c.trim())
      .filter(Boolean)
  }
  if (/\s{2,}/.test(line)) {
    return line
      .split(/\s{2,}/)
      .map((c) => c.trim())
      .filter(Boolean)
  }
  return [line]
}

function detectHeaderColumns(cols: string[]): ColumnMap | null {
  if (cols.length < 2) return null
  const map: ColumnMap = {
    dayCol: null,
    exerciseCol: null,
    setsCol: null,
    repsCol: null,
    notesCols: [],
  }
  let hits = 0
  cols.forEach((col, i) => {
    const c = col.toLowerCase().trim()
    if (/^(?:day|weekday|session)$/.test(c)) {
      map.dayCol = i
      hits += 1
    } else if (/^(?:exercise|exercises|movement|workout|name)$/.test(c)) {
      map.exerciseCol = i
      hits += 1
    } else if (/^sets?$/.test(c)) {
      map.setsCol = i
      hits += 1
    } else if (/^(?:reps?|repetitions?|duration|time)$/.test(c)) {
      map.repsCol = i
      hits += 1
    } else if (/^(?:notes?|rest|weight|load|rpe|tempo|target)$/.test(c)) {
      map.notesCols.push(i)
      hits += 1
    }
  })
  return hits >= 2 && (map.setsCol !== null || map.repsCol !== null) ? map : null
}

function stripLeadingIndex(cols: string[]): string[] {
  if (cols.length > 1 && ROW_INDEX_CELL.test(cols[0])) {
    return cols.slice(1)
  }
  return cols
}

function parseMappedRow(
  cols: string[],
  map: ColumnMap,
  currentDay: string,
): { draft: WorkoutExerciseDraft; day: string } | null {
  const day =
    map.dayCol !== null && cols[map.dayCol]
      ? (() => {
          const m = DAY_CELL.exec(cols[map.dayCol])
          return m ? normalizeDay(m[1], m[2]) : clean(cols[map.dayCol], MAX_DAY_LABEL)
        })()
      : currentDay

  const rawSets = map.setsCol !== null ? (cols[map.setsCol] ?? '') : ''
  const rawReps = map.repsCol !== null ? (cols[map.repsCol] ?? '') : ''
  const setsMatch = SETS_CELL.exec(rawSets)
  const repsMatch = REPS_CELL.exec(rawReps)
  if (!setsMatch || !repsMatch) return null

  const setsNum = Number(setsMatch[1])
  const reps = clean(repsMatch[1], MAX_REPS_TEXT)
  if (!Number.isInteger(setsNum) || setsNum < 1 || setsNum > MAX_SETS || !reps) return null

  const exercise =
    map.exerciseCol !== null && cols[map.exerciseCol]
      ? clean(cols[map.exerciseCol], MAX_EXERCISE_NAME)
      : clean(
          cols.find(
            (_, i) =>
              i !== map.dayCol && i !== map.setsCol && i !== map.repsCol && !map.notesCols.includes(i),
          ) ?? '',
          MAX_EXERCISE_NAME,
        )
  if (!exercise) return null

  const notes = clean(
    map.notesCols
      .map((i) => cols[i] ?? '')
      .filter(Boolean)
      .join(', '),
    MAX_WORKOUT_NOTES,
  )

  return { day, draft: { dayLabel: day, exercise, sets: String(setsNum), reps, notes } }
}

function parseFlexibleColumns(
  rawCols: string[],
  currentDay: string,
): { draft: WorkoutExerciseDraft; day: string } | null {
  const cols = stripLeadingIndex(rawCols)
  if (cols.length < 2) return null

  let day = currentDay
  let start = 0
  const firstDay = DAY_CELL.exec(cols[0])
  if (firstDay && cols.length >= 3) {
    day = normalizeDay(firstDay[1], firstDay[2])
    start = 1
  }

  // Case 1: combined cell like "3 x 10" anywhere in the row.
  for (let i = start; i < cols.length; i += 1) {
    const combo = COMBINED_CELL.exec(cols[i])
    if (!combo) continue
    const setsNum = Number(combo[1])
    const reps = clean(combo[2], MAX_REPS_TEXT)
    const before = cols.slice(start, i)
    const exercise = clean(before[0] ?? '', MAX_EXERCISE_NAME)
    const notes = clean([...before.slice(1), ...cols.slice(i + 1)].join(', '), MAX_WORKOUT_NOTES)
    if (exercise && Number.isInteger(setsNum) && setsNum >= 1 && setsNum <= MAX_SETS && reps) {
      return { day, draft: { dayLabel: day, exercise, sets: String(setsNum), reps, notes } }
    }
  }

  // Case 2: adjacent (Sets, Reps) cells anywhere after the exercise column.
  for (let i = start + 1; i < cols.length - 1; i += 1) {
    const setsMatch = SETS_CELL.exec(cols[i])
    const repsMatch = REPS_CELL.exec(cols[i + 1])
    if (!setsMatch || !repsMatch) continue
    const setsNum = Number(setsMatch[1])
    const reps = clean(repsMatch[1], MAX_REPS_TEXT)
    // If there are extra metadata columns before Sets (like Muscle/Category), take the first text column as Exercise
    // and fold any extra columns into Notes.
    const before = cols.slice(start, i)
    const exercise = clean(before[0] ?? '', MAX_EXERCISE_NAME)
    const extraBefore = before.slice(1)
    const after = cols.slice(i + 2)
    const notes = clean([...extraBefore, ...after].join(', '), MAX_WORKOUT_NOTES)
    if (exercise && Number.isInteger(setsNum) && setsNum >= 1 && setsNum <= MAX_SETS && reps) {
      return { day, draft: { dayLabel: day, exercise, sets: String(setsNum), reps, notes } }
    }
  }

  return null
}

/**
 * Parses plain text (from a PDF, table, or OCR image) into editable workout exercise drafts.
 */
export function parseWorkoutText(rawText: string): WorkoutExerciseDraft[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) =>
      line
        .trim()
        .replace(/^[•*-]\s*/, '')
        .trim(),
    )
    .filter(Boolean)

  let currentDay = 'Monday'
  let columnMap: ColumnMap | null = null
  const drafts: WorkoutExerciseDraft[] = []

  for (const line of lines) {
    if (drafts.length >= MAX_IMPORT_ROWS) break

    const cols = splitColumns(line)
    const header = detectHeaderColumns(cols)
    if (header) {
      columnMap = header
      continue
    }

    if (cols.length === 1) {
      const looksLikeExercise =
        SETS_X_REPS.test(line) || SETS_OF_REPS.test(line) || TRAILING_SETS_REPS.test(line)
      const dayMatch = !looksLikeExercise ? DAY_HEADING.exec(line) : null
      if (dayMatch) {
        currentDay = normalizeDay(dayMatch[1], dayMatch[2])
        continue
      }
    }

    if (columnMap) {
      const mapped = parseMappedRow(cols, columnMap, currentDay)
      if (mapped) {
        currentDay = mapped.day
        drafts.push(mapped.draft)
        continue
      }
    }

    const tableRow = parseFlexibleColumns(cols, currentDay)
    if (tableRow) {
      currentDay = tableRow.day
      drafts.push(tableRow.draft)
      continue
    }

    let restOfLine = line.replace(/^(?:#?\d{1,2}[.)]\s+)/, '')
    if (cols.length >= 2) {
      const colDay = DAY_CELL.exec(cols[0])
      if (colDay) {
        currentDay = normalizeDay(colDay[1], colDay[2])
        restOfLine = cols.slice(1).join(' ')
      }
    }

    const match =
      SETS_X_REPS.exec(restOfLine) ?? SETS_OF_REPS.exec(restOfLine) ?? TRAILING_SETS_REPS.exec(restOfLine)
    if (!match) continue

    let rawExercise = match[1]
    const leadingDay = new RegExp(`^(${DAY_TOKEN})\\s+(.+)$`, 'i').exec(rawExercise)
    if (leadingDay) {
      currentDay = normalizeDay(leadingDay[1])
      rawExercise = leadingDay[2]
    }

    const exercise = clean(rawExercise, MAX_EXERCISE_NAME)
    const setsNum = Number(match[2])
    const reps = clean(match[3], MAX_REPS_TEXT)
    const notes = clean(match[4] ?? match[5] ?? '', MAX_WORKOUT_NOTES)

    if (!exercise || !Number.isInteger(setsNum) || setsNum < 1 || setsNum > MAX_SETS || !reps) {
      continue
    }

    drafts.push({
      dayLabel: currentDay,
      exercise,
      sets: String(setsNum),
      reps,
      notes,
    })
  }

  return drafts
}

interface PdfCell {
  x: number
  y: number
  endX: number
  str: string
}

/**
 * Extracts text from a PDF file locally in the browser using Mozilla's pdfjs-dist.
 * Sorts items by row (y) and column (x) and inserts tabs across column gaps so tables parse cleanly.
 */
export async function extractTextFromPdf(file: File): Promise<string> {
  if (file.size > MAX_IMPORT_BYTES) {
    throw new Error('Keep the PDF under 10 MB.')
  }
  const pdfjsLib = await import('pdfjs-dist')
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/ocr/pdf.worker.min.mjs'

  const data = new Uint8Array(await file.arrayBuffer())
  const pdf = await pdfjsLib.getDocument({ data }).promise
  const pageCount = Math.min(pdf.numPages, MAX_PDF_PAGES)
  const pages: string[] = []

  for (let i = 1; i <= pageCount; i += 1) {
    const page = await pdf.getPage(i)
    const content = await page.getTextContent()
    const cells: PdfCell[] = []

    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue
      const x = Array.isArray(item.transform) ? Number(item.transform[4]) : 0
      const y = Array.isArray(item.transform) ? Number(item.transform[5]) : 0
      const width = 'width' in item && typeof item.width === 'number' ? item.width : 0
      cells.push({ x, y, endX: x + width, str: item.str.trim() })
    }

    cells.sort((a, b) => (Math.abs(a.y - b.y) > 4 ? b.y - a.y : a.x - b.x))

    const lines: string[] = []
    let currentLine = ''
    let rowY: number | null = null
    let prevEndX = 0

    for (const cell of cells) {
      if (rowY !== null && Math.abs(cell.y - rowY) > 4) {
        if (currentLine.trim()) lines.push(currentLine.trim())
        currentLine = cell.str
        rowY = cell.y
      } else {
        const sep = currentLine ? (cell.x - prevEndX > 10 ? '\t' : ' ') : ''
        currentLine = `${currentLine}${sep}${cell.str}`
        if (rowY === null) rowY = cell.y
      }
      prevEndX = cell.endX
    }
    if (currentLine.trim()) lines.push(currentLine.trim())
    pages.push(lines.join('\n'))
  }

  return pages.join('\n')
}

/**
 * Extracts text from an image locally in the browser using Tesseract.js.
 */
export async function extractTextFromImage(file: File): Promise<string> {
  if (file.size > MAX_IMPORT_BYTES) {
    throw new Error('Keep the image under 10 MB.')
  }
  const { createWorker } = await import('tesseract.js')
  const worker = await createWorker('eng', 1, {
    workerBlobURL: false,
    workerPath: '/ocr/worker.min.js',
    corePath: '/ocr/tesseract-core-lstm.wasm.js',
    langPath: '/ocr',
  })
  try {
    const { data } = await worker.recognize(file)
    return data.text
  } finally {
    await worker.terminate()
  }
}

export async function extractTextFromFile(file: File): Promise<string> {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
  return isPdf ? extractTextFromPdf(file) : extractTextFromImage(file)
}

export async function importWorkoutFile(file: File): Promise<WorkoutExerciseDraft[]> {
  const text = await extractTextFromFile(file)
  return parseWorkoutText(text)
}
