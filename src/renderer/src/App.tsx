import { useEffect } from 'react'
import { HashRouter, Routes, Route, useNavigate } from 'react-router-dom'
import { api } from './lib/api'
import { onImportFinished, onImportStarted } from './lib/ipcEvents'
import { showStatus } from './components/StatusToast'
import StatusToast from './components/StatusToast'
import HiddenContentToggle from './components/HiddenContentToggle'
import ReaderChooserModal from './components/ReaderChooserModal'
import LibrariesPage from './pages/LibrariesPage'
import LibraryComicsPage from './pages/LibraryComicsPage'
import AddLibraryPage from './pages/AddLibraryPage'
import EditLibraryPage from './pages/EditLibraryPage'
import ComicDetailPage from './pages/ComicDetailPage'
import EditComicPage from './pages/EditComicPage'
import VolumePage from './pages/VolumePage'
import SettingsPage from './pages/SettingsPage'
import { t } from './i18n'

function useImportStatus(): void {
  useEffect(() => {
    let dismiss: (() => void) | null = null
    const unsubStart = onImportStarted(() => {
      dismiss = showStatus(t('status.importing'))
    })
    const unsubEnd = onImportFinished(() => {
      dismiss?.()
      dismiss = null
    })
    return () => {
      unsubStart()
      unsubEnd()
      dismiss?.()
    }
  }, [])
}

function NavigateSettingsListener(): React.JSX.Element | null {
  const navigate = useNavigate()
  useEffect(() => {
    return api.onNavigateSettings(() => {
      navigate('/settings')
    })
  }, [navigate])
  return null
}

function NavigateAddLibraryListener(): React.JSX.Element | null {
  const navigate = useNavigate()
  useEffect(() => {
    return api.onNavigateAddLibrary(() => {
      navigate('/library/new')
    })
  }, [navigate])
  return null
}

export default function App(): React.JSX.Element {
  useImportStatus()

  return (
    <HashRouter>
      <NavigateSettingsListener />
      <NavigateAddLibraryListener />
      <Routes>
        <Route path="/" element={<LibrariesPage />} />
        <Route path="/library/new" element={<AddLibraryPage />} />
        <Route path="/library/:id" element={<LibraryComicsPage />} />
        <Route path="/library/:id/edit" element={<EditLibraryPage />} />
        <Route path="/comic/:id" element={<ComicDetailPage />} />
        <Route path="/comic/:id/edit" element={<EditComicPage />} />
        <Route path="/volume/:id" element={<VolumePage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Routes>
      <HiddenContentToggle />
      <ReaderChooserModal />
      <StatusToast />
    </HashRouter>
  )
}
