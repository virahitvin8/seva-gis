import { createRoot } from 'react-dom/client'
import { App } from './App'
import { UIModeProvider } from '@seva-gis/shared'

const container = document.getElementById('root')
if (container) {
  createRoot(container).render(
    <UIModeProvider>
      <App />
    </UIModeProvider>
  )
} else {
  console.error('Root element not found')
}