import { ChevronDown, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { formatNumber } from '../lib/foodDisplay.ts'
import type { MicronutrientStatus } from '../lib/micronutrients.ts'
import { useMediaQuery } from '../shell/useMediaQuery.ts'
import { Button } from './Button.tsx'

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-deficit-ring'
const POPUP_QUERY = '(min-width: 787px)'

interface MicronutrientAccordionProps {
  items: readonly MicronutrientStatus[]
  /** Single column in narrow side cards (Trends), 2 columns on wider hero cards. */
  columns?: 1 | 2
}

function MicronutrientItems({
  items,
  gridClass,
  cardStyle = false,
}: {
  items: readonly MicronutrientStatus[]
  gridClass: string
  cardStyle?: boolean
}) {
  return (
    <div className={`grid gap-2.5 ${gridClass}`}>
      {items.map((item) => {
        const factor = item.decimals === 1 ? 10 : 1
        const formattedAmount =
          item.amount === null
            ? 'Not listed'
            : `${formatNumber(Math.round(item.amount * factor) / factor)} ${item.unit}`
        return (
          <div
            key={item.nutrient}
            className={
              cardStyle
                ? 'flex flex-col justify-between gap-1 rounded-xl border border-koshur-border bg-koshur-base p-2.5'
                : 'flex flex-col gap-0.5'
            }
          >
            <div className="flex items-baseline justify-between gap-2 text-body-sm">
              <span className={item.exceedsLimit ? 'font-semibold text-alert-surplus' : 'text-koshur-muted'}>
                {item.label}
              </span>
              <span
                className={`whitespace-nowrap ${item.exceedsLimit ? 'font-semibold text-alert-surplus' : 'text-koshur-silk'}`}
              >
                <span className="font-semibold">{formattedAmount}</span>
                {item.amount !== null && item.target !== null && (
                  <span
                    className={
                      item.exceedsLimit ? 'font-normal text-alert-surplus' : 'font-normal text-koshur-muted'
                    }
                  >
                    {' '}
                    / {formatNumber(item.target)} {item.unit}
                  </span>
                )}
              </span>
            </div>
            {item.warning && <p className="m-0 text-caption text-alert-surplus">{item.warning}</p>}
          </div>
        )
      })}
    </div>
  )
}

function MicronutrientDialog({
  items,
  onClose,
}: {
  items: readonly MicronutrientStatus[]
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

  return (
    <dialog
      ref={dialogRef}
      onClose={onDialogClose}
      aria-labelledby={titleId}
      aria-describedby={descId}
      className="fixed inset-0 m-auto flex h-fit max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-koshur-border bg-koshur-surface p-5 text-koshur-silk shadow-2xl backdrop:bg-koshur-base/80 open:flex"
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h4 id={titleId} className="m-0 text-title font-semibold text-koshur-silk">
              Micronutrients
            </h4>
            <p id={descId} className="m-0 text-caption text-koshur-muted">
              Daily totals against recommended intakes and upper limits (IOM, NASEM and WHO).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className={`inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-koshur-muted transition hover:text-koshur-silk ${FOCUS_RING}`}
          >
            <X size={20} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto py-1">
          <MicronutrientItems items={items} gridClass="grid-cols-1 sm:grid-cols-2" cardStyle />
        </div>

        <Button variant="secondary" onClick={onClose} className="w-full">
          Close
        </Button>
      </div>
    </dialog>
  )
}

/**
 * Micronutrient summary button. Opens a modal dialog on screens >= 787 px so the calorie ring
 * never shifts down, and an inline accordion on smaller screens.
 */
export function MicronutrientAccordion({ items, columns = 2 }: MicronutrientAccordionProps) {
  const [open, setOpen] = useState(false)
  const usePopup = useMediaQuery(POPUP_QUERY)
  const panelId = useId()
  const overLimitCount = items.filter((m) => m.exceedsLimit).length
  const gridClass = columns === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2 sm:gap-x-6'

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={usePopup ? undefined : panelId}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
        className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-koshur-border px-3.5 py-2 text-body-sm font-semibold text-koshur-silk transition-colors hover:border-deficit-ring ${FOCUS_RING}`}
      >
        <span className="flex items-center gap-2">
          <span>See micronutrients</span>
          {overLimitCount > 0 && (
            <span className="text-caption font-semibold text-alert-surplus">{overLimitCount} over limit</span>
          )}
        </span>
        <ChevronDown
          aria-hidden="true"
          size={18}
          strokeWidth={2}
          className={`size-4 shrink-0 text-koshur-muted transition-transform ${open && !usePopup ? 'rotate-180' : ''}`}
        />
      </button>
      {open && usePopup && <MicronutrientDialog items={items} onClose={() => setOpen(false)} />}
      {open && !usePopup && (
        <div id={panelId} className="rounded-xl border border-koshur-border p-3.5">
          <MicronutrientItems items={items} gridClass={gridClass} />
        </div>
      )}
    </div>
  )
}
