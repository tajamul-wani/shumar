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
  '(?:monday|mon|tuesday|tue|tues|wednesday|wed|thursday|thu|thur|thurs|friday|fri|saturday|sat|sunday|sun|day\\s*\\d+|push|pull|legs|upper|lower|full\\s*body)'

const DAY_HEADING = new RegExp(`^(?:(${DAY_TOKEN})(?:\\s*[:\\-\\u2013]\\s*(.+))?)$`, 'i')
const DAY_CELL = new RegExp(`^(${DAY_TOKEN})(?:\\s*[:\\-\\u2013]\\s*(.+))?$`, 'i')

const TABLE_HEADER = /^(?:day|weekday|session|exercise|movement|workout)\b.*\b(?:sets?|reps?)\b/i

/** Matches "Bench Press 3x10", "Squats - 4 x 8-12", "Plank 3x45s (core)", etc. */
const SETS_X_REPS =
  /^(.+?)\s*[-:|]?\s*(\d{1,2})\s*(?:sets?)?\s*[x×]\s*(\d+(?:\s*-\s*\d+)?(?:\s*(?:sec|s|min|m|each|reps?))?)\s*(?:\(([^)]+)\))?$/i

/** Matches "Squats: 4 sets of 8-10" or "Squats 4 sets 10 reps". */
const SETS_OF_REPS =
  /^(.+?)\s*[-:|]?\s*(\d{1,2})\s+sets?\s*(?:of|x|×)?\s*(\d+(?:\s*-\s*\d+)?(?:\s*(?:sec|s|min|m|each|reps?))?)\s*(?:\(([^)]+)\))?$/i

/** Matches a standalone Sets cell ("3" or "3 sets") and Reps cell ("8-12", "10 reps", "45 sec"). */
const SETS_CELL = /^(\d{1,2})(?:\s*sets?)?$/i
const REPS_CELL = /^(\d+(?:\s*-\s*\d+)?(?:\s*(?:sec|s|min|m|each|reps?))?)$/i

/** Matches space-separated tabular lines without column separators: "Bench Press 3 8-12". */
const TRAILING_SETS_REPS = /^(.+?)\s+(\d{1,2})\s+(\d+(?:\s*-\s*\d+)?(?:\s*(?:sec|s|min|m|each|reps?))?)$/i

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

function clean(text: string, max: number): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, max)
}

function normalizeDay(raw: string, suffix?: string): string {
  const base = raw.replace(/\s+/g, ' ').trim()
  const expanded = DAY_EXPANSIONS[base.toLowerCase()] ?? base
  return clean(suffix?.trim() ? `${expanded} - ${suffix.trim()}` : expanded, MAX_DAY_LABEL)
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

function parseTableRow(
  cols: string[],
  currentDay: string,
): { draft: WorkoutExerciseDraft; day: string } | null {
  if (cols.length < 3) return null
  let day = currentDay
  let offset = 0

  const firstDay = DAY_CELL.exec(cols[0])
  if (firstDay && cols.length >= 4) {
    day = normalizeDay(firstDay[1], firstDay[2])
    offset = 1
  }

  const exercise = clean(cols[offset] ?? '', MAX_EXERCISE_NAME)
  const setsMatch = SETS_CELL.exec(cols[offset + 1] ?? '')
  const repsMatch = REPS_CELL.exec(cols[offset + 2] ?? '')
  if (!exercise || !setsMatch || !repsMatch) return null

  const setsNum = Number(setsMatch[1])
  const reps = clean(repsMatch[1], MAX_REPS_TEXT)
  if (!Number.isInteger(setsNum) || setsNum < 1 || setsNum > MAX_SETS || !reps) return null

  const notes = clean(cols.slice(offset + 3).join(', '), MAX_WORKOUT_NOTES)
  return {
    day,
    draft: { dayLabel: day, exercise, sets: String(setsNum), reps, notes },
  }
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
  const drafts: WorkoutExerciseDraft[] = []

  for (const line of lines) {
    if (drafts.length >= MAX_IMPORT_ROWS) break
    if (TABLE_HEADER.test(line)) continue

    const dayMatch = DAY_HEADING.exec(line)
    if (dayMatch) {
      currentDay = normalizeDay(dayMatch[1], dayMatch[2])
      continue
    }

    const cols = splitColumns(line)
    const tableRow = parseTableRow(cols, currentDay)
    if (tableRow) {
      currentDay = tableRow.day
      drafts.push(tableRow.draft)
      continue
    }

    let restOfLine = line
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
    const notes = match[4] ? clean(match[4], MAX_WORKOUT_NOTES) : ''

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

export async function importWorkoutFile(file: File): Promise<WorkoutExerciseDraft[]> {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
  const text = isPdf ? await extractTextFromPdf(file) : await extractTextFromImage(file)
  return parseWorkoutText(text)
}
