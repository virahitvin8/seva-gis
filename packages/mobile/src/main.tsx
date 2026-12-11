import { createRoot } from 'react-dom/client'
import { LiteShell } from './LiteShell'
import { UIModeProvider } from '@seva-gis/shared'

const container = document.getElementById('root')
if (container) {
  createRoot(container).render(
    <UIModeProvider>
      <LiteShell />
    </UIModeProvider>
  )
} else {
  console.error('Root element not found')
}