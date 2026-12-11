import { createContext, useContext, useState, type ReactNode } from 'react'
import { detectAppRuntime, type UIMode } from './appRuntime'

export { detectAppRuntime, type UIMode }

interface UIModeContextValue {
  mode: UIMode
  setMode: (next: UIMode) => void
  isApp: boolean
  canSwitchMode: boolean
}

const UIModeContext = createContext<UIModeContextValue>({
  mode: 'pro',
  setMode: () => {},
  isApp: false,
  canSwitchMode: false,
})

/**
 * Enforces strict platform separation:
 * - Mobile Field App (`isApp === true`): exclusively runs Simplified Mode (`'lite'`).
 * - Researcher / Scholar Web Portal (`isApp === false`): exclusively runs Advanced Workbench (`'pro'`).
 */
export function UIModeProvider({ children }: { children: ReactNode }) {
  const [isApp] = useState<boolean>(() => detectAppRuntime())
  const enforcedMode: UIMode = isApp ? 'lite' : 'pro'

  const setMode = (_next: UIMode) => {
    // Platform mode is strictly determined by runtime (Web Portal = pro, Mobile App = lite).
  }

  return (
    <UIModeContext.Provider value={{ mode: enforcedMode, setMode, isApp, canSwitchMode: false }}>
      {children}
    </UIModeContext.Provider>
  )
}

export const useUIMode = () => useContext(UIModeContext)

