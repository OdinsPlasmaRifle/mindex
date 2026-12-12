import { useState, useSyncExternalStore } from 'react'
import { api } from '../lib/api'
import { closeReaderChooser, isReaderChooserOpen, subscribeReaderChooser } from '../lib/read'
import Modal from './Modal'
import ReaderOptions, { isReaderComplete, type ReaderDraft } from './ReaderOptions'
import { useTranslation } from 'react-i18next'

/** Asked once, the first time something is read. Changeable later in Settings. */
export default function ReaderChooserModal(): React.JSX.Element | null {
  const { t } = useTranslation()
  const open = useSyncExternalStore(subscribeReaderChooser, isReaderChooserOpen)
  const [config, setConfig] = useState<ReaderDraft>({ kind: 'minlay', path: null })
  const [error, setError] = useState<string | null>(null)

  const confirm = async (): Promise<void> => {
    if (!isReaderComplete(config)) return
    const result = await api.setReader(config)
    if (!result.ok) {
      setError(result.error ?? t('reader.saveFailed'))
      return
    }
    setError(null)
    closeReaderChooser(true)
  }

  return (
    <Modal
      open={open}
      onClose={() => closeReaderChooser(false)}
      title={t('reader.chooserTitle')}
      description={t('reader.chooserDescription')}
      footer={
        <>
          <button
            onClick={() => closeReaderChooser(false)}
            className="px-3 py-1.5 text-sm rounded border border-[var(--border)] hover:bg-[var(--secondary)] transition-colors"
          >
            {t('common.cancel')}
          </button>
          <button
            onClick={() => void confirm()}
            disabled={!isReaderComplete(config)}
            className="px-3 py-1.5 text-sm rounded bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {t('reader.open')}
          </button>
        </>
      }
    >
      <ReaderOptions value={config} onChange={setConfig} />
      {error && <p className="mt-3 text-sm text-red-500">{error}</p>}
    </Modal>
  )
}
