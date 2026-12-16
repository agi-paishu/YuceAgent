import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import RuntimeLogWindowPage from './components/logs/RuntimeLogWindowPage.tsx'
import AiModelGeneratorWindowPage from './features/reference-workbench/AiModelGeneratorWindowPage.tsx'
import { I18nProvider } from './i18n'

const isRuntimeLogWindow = new URLSearchParams(window.location.search).get('runtimeLogs') === '1'
const isReferenceAiModelWindow = new URLSearchParams(window.location.search).get('referenceAiModel') === '1'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      {isRuntimeLogWindow ? <RuntimeLogWindowPage /> : isReferenceAiModelWindow ? <AiModelGeneratorWindowPage /> : <App />}
    </I18nProvider>
  </StrictMode>,
)
