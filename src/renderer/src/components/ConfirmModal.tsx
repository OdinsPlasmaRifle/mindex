import { useEffect, useState } from 'react'
import Modal from './Modal'
import { Trans, useTranslation } from 'react-i18next'

interface ConfirmModalProps {
  open: boolean
  onClose(): void
  title: string
  description: string
  /** Label of the button that goes ahead, e.g. "Delete Library". */
  confirmLabel: string
  /** Shown on that button while `onConfirm` runs. */
  busyLabel?: string
  /** When set, this word must be typed before the button unlocks. */
  requireText?: string
  /** The dialog stays open, with the button disabled, until this settles. */
  onConfirm(): Promise<void>
}

/** Asks before something destructive. Used for every delete that cannot be undone. */
export default function ConfirmModal({
  open,
  onClose,
  title,
  description,
  confirmLabel,
  busyLabel,
  requireText,
  onConfirm
}: ConfirmModalProps): React.JSX.Element | null {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  // Never reopen with the word still typed in.
  useEffect(() => {
    if (open) setText('')
  }, [open])

  const ready = !busy && (!requireText || text === requireText)

  const confirm = async (): Promise<void> => {
    if (!ready) return
    setBusy(true)
    try {
      await onConfirm()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onClose()
      }}
      title={title}
      description={description}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="px-3 py-1.5 text-sm rounded border border-[var(--border)] hover:bg-[var(--secondary)] transition-colors disabled:opacity-50"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={!ready}
            // With nothing to type, focus starts here so Enter confirms and Escape cancels.
            autoFocus={!requireText}
            className="px-3 py-1.5 text-sm rounded bg-red-500 text-white hover:bg-red-600 transition-colors disabled:opacity-50"
          >
            {busy ? (busyLabel ?? t('common.deleting')) : confirmLabel}
          </button>
        </>
      }
    >
      {requireText && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void confirm()
          }}
        >
          <label className="block text-sm mb-2" htmlFor="confirm-text">
            <Trans
              i18nKey="confirm.typeToConfirm"
              values={{ word: requireText }}
              components={{ word: <span className="font-mono font-semibold" /> }}
            />
          </label>
          <input
            id="confirm-text"
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={busy}
            className="w-full px-3 py-1.5 text-sm rounded-md border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-red-500"
            placeholder={requireText}
            autoComplete="off"
            spellCheck={false}
            autoFocus
          />
        </form>
      )}
    </Modal>
  )
}
