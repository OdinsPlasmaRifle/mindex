import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import ReaderOptions, { isReaderComplete, type ReaderDraft } from './ReaderOptions'
import { showError, showSuccess } from './StatusToast'
import { useTranslation } from 'react-i18next'

/** Settings-page control for the application that opens comics. */
export default function ReaderSettings(): React.JSX.Element | null {
  const { t } = useTranslation()
  // Null until loaded, so the options mount once with the saved choice.
  const [config, setConfig] = useState<ReaderDraft | null>(null)

  useEffect(() => {
    // Nothing saved yet shows nothing selected: visiting Settings must not pick
    // a reader on the user's behalf.
    api.getReader().then((saved) => setConfig(saved ?? { kind: null, path: null }))
  }, [])

  if (!config) return null

  // Saved as soon as the choice is usable; an option still missing its
  // application is only held locally until one is picked.
  const change = async (next: ReaderDraft): Promise<void> => {
    setConfig(next)
    if (!isReaderComplete(next)) return
    const result = await api.setReader(next)
    if (result.ok) showSuccess(t('reader.updated'))
    else showError(result.error ?? t('reader.saveFailed'))
  }

  return <ReaderOptions value={config} onChange={(next) => void change(next)} />
}
