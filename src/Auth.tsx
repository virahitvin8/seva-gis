import LogoLoader from './LogoLoader'
import { MitraBye } from './Mitra'
import { clearGreeting } from './lib/greet'
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import {
  ArrowLeft,
  BookOpen,
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  HelpCircle,
  LogIn,
  ShieldCheck,
  Sparkles,
  Sprout,
  Star,
  User as UserIcon,
  UserPlus,
  X,
  Zap,
} from 'lucide-react'
import MethodologyModal from './MethodologyModal'
import Lang from './Lang'
import ClockwiseParticleShowcase from './components/ClockwiseParticleShowcase'
import { detectAppRuntime } from './lib/appRuntime'
import { LANGUAGE_OPTIONS, useI18n } from './lib/i18n'
import { recordUserLogin } from './services/securityAuditService'
import {
  GUEST,
  closeWorkspace,
  db,
  login,
  openWorkspace,
  register,
  registerOrLoginGoogleUser,
  sessionId,
  setSession,
} from './lib/db'
import {
  authenticateWithGoogle,
  consumeGoogleOAuthCallback,
  discoverRuntimeGoogleClientId,
  disconnectGoogle,
  getGoogleClientId,
  getGoogleUser,
  isGoogleRedirectOAuthAvailable,
  isRealGoogleClientId,
  startGoogleRedirectSignIn,
} from './lib/googleDriveVault'
import { logoMark as logo } from './assets/brand'

const REMEMBER = 'seva-remembered'
const SESSION_KEY = 'seva-session'
const SESSION_USER_KEY = 'seva-session-user'
const GUEST_NAME_KEY = 'seva-guest-name'
const REMEMBER_FLAG_KEY = 'seva-remember-me'
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

type Known = { name: string; email: string }
type AuthFormState = { name: string; email: string; password: string; confirmPassword: string }
type TranslateFn = (key: string, fallback?: string) => string

const known = (): Known[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(REMEMBER) || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

const remember = (k: Known) => {
  try {
    localStorage.setItem(
      REMEMBER,
      JSON.stringify([k, ...known().filter(x => x.email !== k.email)].slice(0, 4))
    )
  } catch {}
}

const forget = (email: string) => {
  try {
    localStorage.setItem(REMEMBER, JSON.stringify(known().filter(x => x.email !== email)))
  } catch {}
}

export type Who = { id: string; name: string; email: string; isGoogle?: boolean; picture?: string }

const Ctx = createContext<{ who: Who; signOut: () => void }>({
  who: { id: GUEST, name: 'Guest', email: '' },
  signOut: () => {},
})

export const useAccount = () => useContext(Ctx)

function GoogleLogo({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} style={{ minWidth: size }} aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
      />
    </svg>
  )
}

function RememberCheckbox({
  checked,
  onChange,
  label,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
}) {
  return (
    <label
      className="au-remember-box"
      style={{
        display: 'flex',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        fontSize: 12.5,
        fontWeight: 600,
        color: '#334155',
        cursor: 'pointer',
      }}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={e => onChange(e.target.checked)}
        style={{ width: 16, height: 16, accentColor: '#047857', margin: 0 }}
      />
      <span>{label}</span>
    </label>
  )
}

function GuestNameForm({
  guestName,
  setGuestName,
  rememberMe,
  setRememberMe,
  error,
  busy,
  onSubmit,
  onBack,
  inputRef,
  compact,
  t,
}: {
  guestName: string
  setGuestName: (v: string) => void
  rememberMe: boolean
  setRememberMe: (v: boolean) => void
  error: string
  busy: boolean
  onSubmit: (e: React.FormEvent) => void
  onBack: () => void
  inputRef: RefObject<HTMLInputElement | null>
  compact?: boolean
  t: TranslateFn
}) {
  return (
    <form className={compact ? undefined : 'au-card'} noValidate onSubmit={onSubmit} style={compact ? { display: 'grid', gap: 12 } : undefined}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        {compact ? (
          <strong style={{ fontSize: 14, color: '#0f172a' }}>{t('auth.guestPromptTitle', 'Enter your display name')}</strong>
        ) : (
          <h1>{t('auth.guestPromptTitle', 'Enter your display name')}</h1>
        )}
        <button
          type="button"
          onClick={onBack}
          style={{
            fontSize: 12.5,
            fontWeight: 700,
            color: '#475569',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            cursor: 'pointer',
          }}
        >
          <ArrowLeft size={14} /> {t('auth.back', 'Back')}
        </button>
      </div>
      <p style={compact ? { margin: 0, fontSize: 12.5, color: '#475569' } : undefined}>
        {t('auth.guestPromptSub', 'Choose the name shown on your profile and field reports.')}
      </p>
      <label style={compact ? { display: 'grid', gap: 4, fontSize: 12, fontWeight: 700, color: '#334155' } : undefined}>
        <span>{t('auth.guestPromptTitle', 'Enter your display name')}</span>
        <input
          ref={inputRef}
          type="text"
          required
          minLength={2}
          maxLength={60}
          value={guestName}
          onChange={e => setGuestName(e.target.value)}
          autoComplete="name"
          placeholder={t('auth.guestNamePlaceholder', 'e.g., Ravi Kumar')}
          style={
            compact
              ? {
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '11px 13px',
                  borderRadius: 12,
                  border: '1.5px solid #cbd5e1',
                  background: '#f8fafc',
                  color: '#0f172a',
                  fontSize: 14,
                }
              : undefined
          }
        />
      </label>
      <RememberCheckbox
        checked={rememberMe}
        onChange={setRememberMe}
        label={t('auth.rememberDevice', 'Remember me on this device')}
      />
      {error && (
        <div className="au-err" role="alert">
          {error}
        </div>
      )}
      <button
        type="submit"
        className={compact ? undefined : 'au-go'}
        disabled={busy}
        style={
          compact
            ? {
                padding: '12px 16px',
                borderRadius: 12,
                background: '#047857',
                color: '#ffffff',
                fontWeight: 700,
                fontSize: 14,
                border: 'none',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
              }
            : undefined
        }
      >
        {busy ? (
          <LogoLoader inline size={18} text={t('auth.pleaseWait', 'Please wait…')} />
        ) : (
          <>
            <UserIcon size={16} />
            <span>{t('auth.enterPortal', 'Enter SEVA.GIS')}</span>
          </>
        )}
      </button>
      {!compact && (
        <small>{t('auth.localPrivacyNote', 'Your account stays on this device. Passwords are hashed locally and never transmitted.')}</small>
      )}
    </form>
  )
}

function SavedAccountChips({
  saved,
  onPick,
  onForget,
  t,
}: {
  saved: Known[]
  onPick: (email: string) => void
  onForget: (email: string) => void
  t: TranslateFn
}) {
  if (saved.length === 0) return null
  return (
    <div className="au-known">
      <span>{t('auth.tapSaved', 'Welcome back, tap your name')}</span>
      {saved.map(k => (
        <div className="au-chip" key={k.email}>
          <button type="button" onClick={() => onPick(k.email)}>
            <b>{(k.name || k.email)[0].toUpperCase()}</b>
            <span>
              {k.name}
              <small>{k.email}</small>
            </span>
          </button>
          <button type="button" aria-label={`Forget ${k.name}`} onClick={() => onForget(k.email)}>
            ×
          </button>
        </div>
      ))}
    </div>
  )
}

function EmailCredentialFields({
  mode,
  form,
  setForm,
  showPassword,
  setShowPassword,
  pwRef,
  compact,
  t,
}: {
  mode: 'in' | 'up'
  form: AuthFormState
  setForm: React.Dispatch<React.SetStateAction<AuthFormState>>
  showPassword: boolean
  setShowPassword: React.Dispatch<React.SetStateAction<boolean>>
  pwRef: RefObject<HTMLInputElement | null>
  compact?: boolean
  t: TranslateFn
}) {
  const labelStyle: React.CSSProperties | undefined = compact
    ? { display: 'grid', gap: 4, fontSize: 12, fontWeight: 700, color: '#334155' }
    : undefined
  const inputStyle: React.CSSProperties | undefined = compact
    ? {
        width: '100%',
        boxSizing: 'border-box',
        padding: '10px 12px',
        borderRadius: 10,
        border: '1.5px solid #cbd5e1',
        background: '#f8fafc',
        color: '#0f172a',
        fontSize: 14,
      }
    : undefined

  return (
    <>
      {mode === 'up' && (
        <label style={labelStyle}>
          <span>{t('auth.yourName', 'Your full name')}</span>
          <input
            type="text"
            required
            minLength={2}
            value={form.name}
            onChange={e => setForm(prev => ({ ...prev, name: e.target.value }))}
            autoComplete="name"
            placeholder={t('auth.namePlaceholder', 'Your full name')}
            style={inputStyle}
          />
        </label>
      )}
      <label style={labelStyle}>
        <span>{t('auth.email', 'Email')}</span>
        <input
          type="email"
          required
          value={form.email}
          onChange={e => setForm(prev => ({ ...prev, email: e.target.value }))}
          autoComplete="email"
          placeholder={t('auth.emailPlaceholder', 'you@example.com')}
          style={inputStyle}
        />
      </label>
      <label style={labelStyle}>
        <span>{t('auth.password', 'Password')}</span>
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
          <input
            ref={pwRef}
            type={showPassword ? 'text' : 'password'}
            required
            minLength={mode === 'up' ? 8 : 1}
            value={form.password}
            onChange={e => setForm(prev => ({ ...prev, password: e.target.value }))}
            autoComplete={mode === 'up' ? 'new-password' : 'current-password'}
            placeholder={mode === 'up' ? t('auth.passwordPlaceholder', 'At least 8 characters') : ''}
            style={{ ...(inputStyle || {}), width: '100%', paddingRight: 40 }}
          />
          <button
            type="button"
            aria-label={showPassword ? t('auth.hidePassword', 'Hide password') : t('auth.showPassword', 'Show password')}
            onClick={() => setShowPassword(s => !s)}
            style={{ position: 'absolute', right: 10, color: '#475569', cursor: 'pointer' }}
          >
            {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
      </label>
      {mode === 'up' && (
        <label style={labelStyle}>
          <span>{t('auth.confirmPassword', 'Confirm password')}</span>
          <input
            type={showPassword ? 'text' : 'password'}
            required
            minLength={8}
            value={form.confirmPassword}
            onChange={e => setForm(prev => ({ ...prev, confirmPassword: e.target.value }))}
            autoComplete="new-password"
            placeholder={t('auth.confirmPasswordPlaceholder', 'Re-enter password')}
            style={inputStyle}
          />
        </label>
      )}
    </>
  )
}

function GooglePickerModal({
  open,
  onClose,
  configured,
  saved,
  busy,
  onLaunchOAuth,
  onLaunchRedirect,
  redirectAvailable,
  onPickSaved,
  onChooseEmail,
  onCreateEmail,
  onChooseGuest,
  t,
}: {
  open: boolean
  onClose: () => void
  configured: boolean
  saved: Known[]
  busy: boolean
  onLaunchOAuth: () => void
  onLaunchRedirect: () => void
  redirectAvailable: boolean
  onPickSaved: (email: string) => void
  onChooseEmail: () => void
  onCreateEmail: () => void
  onChooseGuest: () => void
  t: TranslateFn
}) {
  if (!open) return null
  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1300,
        background: 'rgba(15, 23, 42, 0.65)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="google-picker-title"
        onClick={e => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 440,
          background: '#ffffff',
          border: '1.5px solid #cbd5e1',
          borderRadius: 20,
          padding: 24,
          boxShadow: '0 24px 60px rgba(15, 23, 42, 0.28)',
          color: '#0f172a',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 12,
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <GoogleLogo size={20} />
            </div>
            <div>
              <h3 id="google-picker-title" style={{ margin: 0, fontSize: 17, fontWeight: 800, color: '#0f172a' }}>
                {t('auth.googleModalTitle', 'Sign in with Google')}
              </h3>
              <span style={{ fontSize: 12, color: '#475569', fontWeight: 600 }}>
                {t('auth.googleModalSub', 'Google Account Picker & OAuth status')}
              </span>
            </div>
          </div>
          <button
            type="button"
            aria-label={t('common.close', 'Close dialog')}
            onClick={onClose}
            style={{
              width: 34,
              height: 34,
              borderRadius: 999,
              background: '#f1f5f9',
              border: '1px solid #cbd5e1',
              color: '#0f172a',
              cursor: 'pointer',
              display: 'grid',
              placeItems: 'center',
            }}
          >
            <X size={17} />
          </button>
        </div>

        <div
          style={{
            padding: '12px 14px',
            borderRadius: 12,
            background: '#fffbeb',
            border: '1px solid #fde68a',
            color: '#78350f',
            fontSize: 13,
            lineHeight: 1.55,
            marginBottom: 16,
          }}
        >
          {configured
            ? t(
                'auth.googleConfiguredHint',
                'Select your Google account using Google Sign-In. We never auto-pick an account or fabricate credentials.'
              )
            : t(
                'auth.googleNotConfigured',
                'Google OAuth Client ID (VITE_GOOGLE_CLIENT_ID) is not configured on this deployment, so live Google account selection and Google Drive sync are unavailable right now. Exports still save directly to your device.'
              )}
        </div>

        {saved.length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 8 }}>
              {t('auth.googleSavedAccounts', 'Saved accounts on this device')}
            </div>
            <div style={{ display: 'grid', gap: 8 }}>
              {saved.map(acc => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => onPickSaved(acc.email)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 12,
                    border: '1px solid #cbd5e1',
                    background: '#f8fafc',
                    color: '#0f172a',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <span
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 999,
                      background: '#0284c7',
                      color: '#ffffff',
                      fontWeight: 800,
                      fontSize: 13,
                      display: 'grid',
                      placeItems: 'center',
                    }}
                  >
                    {(acc.name || acc.email)[0].toUpperCase()}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>{acc.name}</div>
                    <div style={{ fontSize: 11.5, color: '#475569' }}>{acc.email}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        <div style={{ display: 'grid', gap: 10 }}>
          {configured && (
            <button
              type="button"
              disabled={busy}
              onClick={onLaunchOAuth}
              style={{
                width: '100%',
                padding: '11px 16px',
                borderRadius: 12,
                background: '#0284c7',
                color: '#ffffff',
                fontWeight: 700,
                fontSize: 13.5,
                border: 'none',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
              }}
            >
              <GoogleLogo size={16} />
              <span>{t('auth.googleLaunchPicker', 'Choose a Google Account')}</span>
            </button>
          )}

          {configured && redirectAvailable && (
            <button
              type="button"
              disabled={busy}
              onClick={onLaunchRedirect}
              style={{
                width: '100%',
                padding: '10px 16px',
                borderRadius: 12,
                background: '#eff6ff',
                color: '#1d4ed8',
                fontWeight: 700,
                fontSize: 13,
                border: '1px solid #bfdbfe',
                cursor: 'pointer',
              }}
            >
              {t('auth.googleRedirectBtn', 'Continue via Google Redirect (if popup blocked)')}
            </button>
          )}

          <button
            type="button"
            onClick={onCreateEmail}
            style={{
              width: '100%',
              padding: '11px 16px',
              borderRadius: 12,
              background: '#ecfdf5',
              color: '#065f46',
              fontWeight: 700,
              fontSize: 13.5,
              border: '1px solid #86efac',
              cursor: 'pointer',
            }}
          >
            {t('auth.createGmailAccount', 'Create account with your @gmail.com / Email')}
          </button>

          <button
            type="button"
            onClick={onChooseEmail}
            style={{
              width: '100%',
              padding: '11px 16px',
              borderRadius: 12,
              background: '#f1f5f9',
              color: '#0f172a',
              fontWeight: 700,
              fontSize: 13.5,
              border: '1px solid #cbd5e1',
              cursor: 'pointer',
            }}
          >
            {t('auth.useEmailAccount', 'Sign in to Existing Email Account')}
          </button>

          <button
            type="button"
            onClick={onChooseGuest}
            style={{
              width: '100%',
              padding: '11px 16px',
              borderRadius: 12,
              background: '#047857',
              color: '#ffffff',
              fontWeight: 700,
              fontSize: 13.5,
              border: 'none',
              cursor: 'pointer',
            }}
          >
            {t('auth.useGuestWithName', 'Continue as Guest (enter name)')}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function AuthGate({ children }: { children: ReactNode }) {
  const { lang, setLang, t } = useI18n()
  const isAppRuntime = useMemo(() => detectAppRuntime(), [])

  const [who, setWho] = useState<Who | null>(null)
  const [booting, setBooting] = useState(true)
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [guestAsk, setGuestAsk] = useState(false)
  const [guestName, setGuestName] = useState('')
  const [mobileView, setMobileView] = useState<'choices' | 'guest' | 'in' | 'up'>('choices')
  const [form, setForm] = useState<AuthFormState>({ name: '', email: '', password: '', confirmPassword: '' })
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [missingAccountEmail, setMissingAccountEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [splashStage, setSplashStage] = useState<'logo' | 'loader' | 'ready'>(() => {
    if (!detectAppRuntime()) return 'ready'
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    return reduced ? 'ready' : 'logo'
  })
  const [saved, setSaved] = useState<Known[]>(known)
  const [guideModalOpen, setGuideModalOpen] = useState(false)
  const [googleModalOpen, setGoogleModalOpen] = useState(false)
  const [googleSignInConfigured, setGoogleSignInConfigured] = useState<boolean>(() => isRealGoogleClientId(getGoogleClientId()))
  const [googleRedirectAvailable, setGoogleRedirectAvailable] = useState<boolean>(() => isGoogleRedirectOAuthAvailable())
  const [rememberMe, setRememberMe] = useState<boolean>(() => {
    try {
      return localStorage.getItem(REMEMBER_FLAG_KEY) !== 'false'
    } catch {
      return true
    }
  })

  const pwRef = useRef<HTMLInputElement>(null)
  const guestInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    discoverRuntimeGoogleClientId().then(status => {
      setGoogleSignInConfigured(status.configured)
      setGoogleRedirectAvailable(status.redirectAvailable)
    })
  }, [])

  // Mobile App splash choreography: Logo appears -> transitions to website Loader -> opens Login
  useEffect(() => {
    if (splashStage === 'ready') return
    if (splashStage === 'logo') {
      const t1 = window.setTimeout(() => setSplashStage('loader'), 850)
      return () => window.clearTimeout(t1)
    }
    const t2 = window.setTimeout(() => setSplashStage('ready'), 800)
    return () => window.clearTimeout(t2)
  }, [splashStage])

  async function enter(w: Who, persistOnDevice = rememberMe) {
    sessionStorage.removeItem('seva-bye')
    await openWorkspace(w.id, { name: w.name, email: w.email })

    if (persistOnDevice) {
      setSession(w.id)
      try {
        localStorage.setItem(REMEMBER_FLAG_KEY, 'true')
        if (w.id === GUEST) {
          localStorage.setItem(GUEST_NAME_KEY, w.name)
        } else if (w.email) {
          remember({ name: w.name, email: w.email })
          setSaved(known())
        }
      } catch {}
      try {
        sessionStorage.removeItem(SESSION_KEY)
        sessionStorage.removeItem(GUEST_NAME_KEY)
        sessionStorage.removeItem(SESSION_USER_KEY)
      } catch {}
    } else {
      setSession(null)
      try {
        localStorage.setItem(REMEMBER_FLAG_KEY, 'false')
        localStorage.removeItem(GUEST_NAME_KEY)
      } catch {}
      try {
        sessionStorage.setItem(SESSION_KEY, w.id)
        sessionStorage.setItem(SESSION_USER_KEY, JSON.stringify(w))
        if (w.id === GUEST) {
          sessionStorage.setItem(GUEST_NAME_KEY, w.name)
        }
      } catch {}
    }

    setWho(w)
    void recordUserLogin({
      id: w.id,
      name: w.name,
      email: w.email,
      provider: w.isGoogle ? 'google' : w.id === GUEST ? 'guest' : 'email',
    })
  }

  useEffect(() => {
    ;(async () => {
      const oauthRes = await consumeGoogleOAuthCallback()
      if (oauthRes?.user) {
        const u = await registerOrLoginGoogleUser(oauthRes.user)
        await enter({ id: u.id, name: u.name, email: u.email, isGoogle: true, picture: oauthRes.user.picture }, rememberMe)
        setSplashStage('ready')
        setBooting(false)
        return
      }
      if (oauthRes?.error) {
        setError(oauthRes.error)
        setSplashStage('ready')
        setBooting(false)
        return
      }

      const params = new URLSearchParams(window.location.search)
      if (sessionStorage.getItem('seva-bye') || params.has('auth') || params.has('login') || params.has('signin')) {
        setBooting(false)
        return
      }

      const tabSessionId = sessionStorage.getItem(SESSION_KEY)
      const persistedId = sessionId()
      const activeId = tabSessionId || persistedId
      const isPersisted = !tabSessionId && Boolean(persistedId)

      if (!activeId) {
        // Never auto-login silently as Guest; require explicit sign-in or named guest entry.
        setBooting(false)
        return
      }

      if (activeId === GUEST) {
        const storedGuestName = (
          tabSessionId ? sessionStorage.getItem(GUEST_NAME_KEY) : localStorage.getItem(GUEST_NAME_KEY)
        )?.trim()
        if (storedGuestName && storedGuestName.length >= 2) {
          await enter({ id: GUEST, name: storedGuestName, email: '' }, isPersisted)
        } else {
          setSession(null)
          sessionStorage.removeItem(SESSION_KEY)
        }
        setBooting(false)
        return
      }

      const gUser = getGoogleUser()
      const u = await db.users.get(activeId)
      if (u) {
        const isG = Boolean(gUser?.id === u.id || u.hash === 'google_oauth_authenticated')
        await enter(
          { id: u.id, name: u.name, email: u.email, isGoogle: isG, picture: isG ? gUser?.picture : undefined },
          isPersisted
        )
      } else {
        const tabUserRaw = sessionStorage.getItem(SESSION_USER_KEY)
        if (tabUserRaw) {
          try {
            const parsed = JSON.parse(tabUserRaw) as Who
            if (parsed?.id && parsed?.name) {
              await enter(parsed, false)
              setBooting(false)
              return
            }
          } catch {}
        }
        setSession(null)
        sessionStorage.removeItem(SESSION_KEY)
      }
      setBooting(false)
    })().catch(() => setBooting(false))
  }, [])

  useEffect(() => {
    if (!googleModalOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGoogleModalOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [googleModalOpen])

  async function submitEmailAuth(e: React.FormEvent, activeMode: 'in' | 'up' = mode) {
    e.preventDefault()
    setError('')
    setMissingAccountEmail('')
    setBusy(true)
    try {
      const cleanEmail = form.email.trim().toLowerCase()
      if (!EMAIL_RE.test(cleanEmail)) {
        throw new Error(t('auth.errEmailInvalid', 'Enter a valid email address.'))
      }

      if (activeMode === 'up') {
        const cleanName = form.name.trim()
        if (cleanName.length < 2) {
          throw new Error(t('auth.errNameMin', 'Enter your full name (at least 2 characters).'))
        }
        if (form.password.length < 8) {
          throw new Error(t('auth.errPasswordMin', 'Use a password with at least 8 characters.'))
        }
        if (form.password !== form.confirmPassword) {
          throw new Error(t('auth.errPasswordMatch', 'Passwords do not match. Re-enter the same password.'))
        }
        const existingCount = await db.users.where('email').equals(cleanEmail).count()
        if (existingCount > 0) {
          throw new Error(
            t('auth.errDuplicateEmail', 'An account with this email already exists on this device. Try signing in.')
          )
        }
        const u = await register(cleanName, cleanEmail, form.password)
        await enter({ id: u.id, name: u.name, email: u.email }, rememberMe)
      } else {
        if (!form.password) {
          throw new Error(t('auth.errCredsEmpty', 'Enter both your email and password.'))
        }
        const existing = await db.users.where('email').equals(cleanEmail).first()
        if (!existing) {
          setMissingAccountEmail(cleanEmail)
          throw new Error(
            t('auth.errNoAccount', 'No account with this email exists on this device yet. Tap "Create account with this email" below.')
          )
        }
        if (existing.hash === 'google_oauth_authenticated') {
          throw new Error(t('auth.errGoogleOnly', 'This account uses Google Sign-In. Click Continue with Google.'))
        }
        try {
          const u = await login(cleanEmail, form.password)
          await enter({ id: u.id, name: u.name, email: u.email }, rememberMe)
        } catch {
          throw new Error(t('auth.errWrongPassword', 'Incorrect password. Please try again.'))
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication could not be completed.')
    } finally {
      setBusy(false)
    }
  }

  async function submitGuestName(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    const chosen = guestName.trim()
    if (chosen.length < 2) {
      setError(t('auth.errGuestName', 'Please enter a display name (at least 2 characters) to continue as guest.'))
      guestInputRef.current?.focus()
      return
    }
    setBusy(true)
    try {
      await enter({ id: GUEST, name: chosen, email: '' }, rememberMe)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open guest workspace.')
    } finally {
      setBusy(false)
    }
  }

  function openGuestPrompt() {
    setError('')
    setGuestAsk(true)
    if (isAppRuntime) setMobileView('guest')
    setTimeout(() => guestInputRef.current?.focus(), 40)
  }

  async function handleGoogleSignIn() {
    setError('')
    const discovered = await discoverRuntimeGoogleClientId()
    const configuredNow = discovered.configured || googleSignInConfigured
    setGoogleSignInConfigured(configuredNow)
    setGoogleRedirectAvailable(discovered.redirectAvailable)

    if (!configuredNow) {
      setGoogleModalOpen(true)
      return
    }
    setBusy(true)
    try {
      const res = await authenticateWithGoogle(form.email || undefined, { includeDriveScope: false })
      if (res.success && res.user) {
        const u = await registerOrLoginGoogleUser(res.user)
        await enter({ id: u.id, name: u.name, email: u.email, isGoogle: true, picture: res.user.picture }, rememberMe)
        return
      }
      if (res.error) setError(res.error)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in could not be completed.')
    } finally {
      setBusy(false)
    }
  }

  const signOut = () => {
    try {
      sessionStorage.setItem('seva-bye', '1')
      sessionStorage.removeItem(SESSION_KEY)
      sessionStorage.removeItem(GUEST_NAME_KEY)
      sessionStorage.removeItem(SESSION_USER_KEY)
    } catch {}
    try {
      localStorage.removeItem('seva-mitra-choice')
      localStorage.removeItem(GUEST_NAME_KEY)
      localStorage.removeItem(REMEMBER_FLAG_KEY)
    } catch {}
    disconnectGoogle()
    clearGreeting()
    closeWorkspace()
    setSession(null)
    setWho(null)
    setGuestAsk(false)
    setGuestName('')
    setMobileView('choices')
    setError('')
    setForm({ name: '', email: '', password: '', confirmPassword: '' })
  }

  const switchTab = (nextMode: 'in' | 'up') => {
    setMode(nextMode)
    setGuestAsk(false)
    setError('')
    setMissingAccountEmail('')
  }

  const pickRememberedEmail = (email: string) => {
    setGoogleModalOpen(false)
    setGuestAsk(false)
    setMode('in')
    if (isAppRuntime) setMobileView('in')
    setError('')
    setForm(prev => ({ ...prev, email, password: '' }))
    setTimeout(() => pwRef.current?.focus(), 40)
  }

  if (isAppRuntime && !who && splashStage === 'logo') {
    return (
      <div className="ll-full" style={{ background: 'linear-gradient(155deg, #07110c 0%, #0d1d15 55%, #0b1f35 100%)' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, color: '#ffffff', textAlign: 'center', padding: 24 }}>
          <img
            src={logo}
            alt="SEVA·GIS"
            style={{ width: 96, height: 96, objectFit: 'contain', filter: 'drop-shadow(0 10px 28px rgba(16,185,129,0.45))' }}
            onError={e => { e.currentTarget.src = '/logo.png' }}
          />
          <div style={{ fontSize: 28, fontWeight: 900, letterSpacing: '-0.02em' }}>
            SEVA<span style={{ color: '#34d399' }}>.GIS</span>
          </div>
          <div style={{ fontSize: 12.5, color: '#a7f3d0', fontWeight: 600 }}>Where Satellites Meet Soil</div>
        </div>
      </div>
    )
  }

  if (booting || (isAppRuntime && !who && splashStage === 'loader')) {
    return (
      <div className="ll-full">
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 18,
            padding: '36px 44px',
            background: 'rgba(255, 255, 255, 0.92)',
            border: '1.5px solid rgba(0, 102, 179, 0.16)',
            borderRadius: 28,
            boxShadow: '0 24px 60px rgba(13, 40, 71, 0.10)',
          }}
        >
          <div style={{ position: 'relative', width: 92, height: 92, display: 'grid', placeItems: 'center' }}>
            <img
              src={logo}
              alt="SEVA·GIS"
              style={{
                width: 80,
                height: 80,
                objectFit: 'contain',
                filter: 'drop-shadow(0 8px 24px rgba(0,102,179,0.28))',
                zIndex: 1,
              }}
              onError={e => {
                e.currentTarget.src = '/logo.png'
              }}
            />
          </div>
          <LogoLoader inline size={36} text={t('auth.opening', 'Opening SEVA.GIS…')} />
        </div>
      </div>
    )
  }

  if (who) return <Ctx.Provider value={{ who, signOut }}>{children}</Ctx.Provider>

  const googleModal = (
    <GooglePickerModal
      open={googleModalOpen}
      onClose={() => setGoogleModalOpen(false)}
      configured={googleSignInConfigured}
      redirectAvailable={googleRedirectAvailable}
      saved={saved}
      busy={busy}
      onLaunchOAuth={() => {
        setGoogleModalOpen(false)
        void handleGoogleSignIn()
      }}
      onLaunchRedirect={() => {
        setGoogleModalOpen(false)
        void startGoogleRedirectSignIn(form.email || undefined, false)
      }}
      onPickSaved={pickRememberedEmail}
      onChooseEmail={() => {
        setGoogleModalOpen(false)
        setGuestAsk(false)
        setMode('in')
        if (isAppRuntime) setMobileView('in')
      }}
      onCreateEmail={() => {
        setGoogleModalOpen(false)
        setGuestAsk(false)
        setMode('up')
        if (isAppRuntime) setMobileView('up')
      }}
      onChooseGuest={() => {
        setGoogleModalOpen(false)
        openGuestPrompt()
      }}
      t={t}
    />
  )

  // Mobile App / Standalone PWA: Crisp "Welcome to SEVA.GIS" welcome modal
  if (isAppRuntime) {
    return (
      <div
        className="au-wrap"
        style={{
          minHeight: '100vh',
          background: 'linear-gradient(155deg, #07110c 0%, #0d1d15 48%, #0b1f35 100%)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 16,
          position: 'relative',
        }}
      >
        {sessionStorage.getItem('seva-bye') && <MitraBye />}
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-welcome-title"
          style={{
            width: '100%',
            maxWidth: 440,
            background: '#ffffff',
            color: '#0f172a',
            borderRadius: 24,
            border: '1.5px solid #e2e8f0',
            boxShadow: '0 24px 64px rgba(0, 0, 0, 0.36)',
            padding: '24px 22px',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <img
                src={logo}
                alt={t('shell.logoAlt', 'SEVA.GIS official logo')}
                style={{ width: 46, height: 46, objectFit: 'contain' }}
                onError={e => {
                  e.currentTarget.src = '/logo.png'
                }}
              />
              <div>
                <h1 id="mobile-welcome-title" style={{ margin: 0, fontSize: 20, fontWeight: 800, color: '#0f172a' }}>
                  {t('auth.welcomeTitle', 'Welcome to SEVA.GIS')}
                </h1>
                <p style={{ margin: '2px 0 0', fontSize: 12.5, color: '#475569' }}>
                  {t('auth.welcomeSub', 'Choose how you want to start')}
                </p>
              </div>
            </div>
            <span
              style={{
                fontSize: 11,
                fontWeight: 800,
                fontFamily: 'monospace',
                padding: '3px 8px',
                borderRadius: 999,
                background: '#ecfdf5',
                color: '#047857',
                border: '1px solid #a7f3d0',
                whiteSpace: 'nowrap',
              }}
            >
              v4.7.0
            </span>
          </div>

          <div style={{ padding: '10px 12px', borderRadius: 14, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: '#475569', marginBottom: 8 }}>
              {t('auth.languageLabel', 'Language (applies across app)')}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
              {LANGUAGE_OPTIONS.map(opt => {
                const selected = lang === opt.code
                return (
                  <button
                    key={opt.code}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setLang(opt.code)}
                    style={{
                      padding: '8px 6px',
                      borderRadius: 10,
                      fontSize: 12.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: `1.5px solid ${selected ? '#047857' : '#cbd5e1'}`,
                      background: selected ? '#047857' : '#ffffff',
                      color: selected ? '#ffffff' : '#0f172a',
                    }}
                  >
                    {opt.native}
                  </button>
                )
              })}
            </div>
          </div>

          {mobileView === 'choices' && (
            <div style={{ display: 'grid', gap: 10 }}>
              <button
                type="button"
                onClick={openGuestPrompt}
                style={{
                  width: '100%',
                  padding: '13px 16px',
                  borderRadius: 14,
                  background: '#047857',
                  color: '#ffffff',
                  border: 'none',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  textAlign: 'left',
                  fontWeight: 700,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <UserIcon size={18} />
                  <div>
                    <div style={{ fontSize: 14 }}>{t('auth.continueGuest', 'Continue as Guest')}</div>
                    <div style={{ fontSize: 11.5, fontWeight: 500, opacity: 0.9 }}>
                      {t('auth.continueGuestSub', 'Enter your display name to start on this device')}
                    </div>
                  </div>
                </div>
                <Sparkles size={16} />
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleSignIn}
                style={{
                  width: '100%',
                  padding: '12px 16px',
                  borderRadius: 14,
                  background: '#ffffff',
                  color: '#0f172a',
                  border: '1.5px solid #cbd5e1',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  textAlign: 'left',
                  fontWeight: 700,
                }}
              >
                <GoogleLogo size={18} />
                <div>
                  <div style={{ fontSize: 13.5 }}>{t('auth.continueGoogle', 'Continue with Google')}</div>
                  <div style={{ fontSize: 11, fontWeight: 500, color: '#475569' }}>
                    {t('auth.continueGoogleSub', 'Select your Google account for Drive backup where configured')}
                  </div>
                </div>
              </button>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => {
                    setError('')
                    setMode('in')
                    setMobileView('in')
                  }}
                  style={{
                    padding: '11px 12px',
                    borderRadius: 12,
                    border: '1.5px solid #cbd5e1',
                    background: '#f8fafc',
                    color: '#0f172a',
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                  }}
                >
                  <LogIn size={15} />
                  <span>{t('auth.signIn', 'Sign in')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError('')
                    setMode('up')
                    setMobileView('up')
                  }}
                  style={{
                    padding: '11px 12px',
                    borderRadius: 12,
                    border: '1.5px solid #cbd5e1',
                    background: '#f8fafc',
                    color: '#0f172a',
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                  }}
                >
                  <UserPlus size={15} />
                  <span>{t('auth.createAccount', 'Create account')}</span>
                </button>
              </div>
              {error && (
                <div className="au-err" role="alert">
                  <div>{error}</div>
                  {missingAccountEmail && (
                    <button
                      type="button"
                      onClick={() => {
                        setForm(prev => ({ ...prev, email: missingAccountEmail }))
                        setMissingAccountEmail('')
                        setError('')
                        setMode('up')
                        setMobileView('up')
                      }}
                      style={{
                        marginTop: 6,
                        padding: '5px 10px',
                        borderRadius: 8,
                        background: '#ecfdf5',
                        border: '1px solid #10b981',
                        color: '#065f46',
                        fontWeight: 700,
                        fontSize: 12,
                        cursor: 'pointer',
                      }}
                    >
                      {t('auth.switchToCreate', 'Create account with this email →')}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {mobileView === 'guest' && (
            <GuestNameForm
              guestName={guestName}
              setGuestName={setGuestName}
              rememberMe={rememberMe}
              setRememberMe={setRememberMe}
              error={error}
              busy={busy}
              onSubmit={submitGuestName}
              onBack={() => {
                setError('')
                setMobileView('choices')
              }}
              inputRef={guestInputRef}
              compact
              t={t}
            />
          )}

          {(mobileView === 'in' || mobileView === 'up') && (
            <form noValidate onSubmit={e => submitEmailAuth(e, mobileView)} style={{ display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: 14, color: '#0f172a' }}>
                  {mobileView === 'up' ? t('auth.createAccount', 'Create account') : t('auth.signIn', 'Sign in')}
                </strong>
                <button
                  type="button"
                  onClick={() => {
                    setError('')
                    setMobileView('choices')
                  }}
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: '#475569',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    cursor: 'pointer',
                  }}
                >
                  <ArrowLeft size={14} /> {t('auth.back', 'Back')}
                </button>
              </div>
              {mobileView === 'in' && (
                <SavedAccountChips
                  saved={saved}
                  onPick={pickRememberedEmail}
                  onForget={email => {
                    forget(email)
                    setSaved(known())
                  }}
                  t={t}
                />
              )}
              <EmailCredentialFields
                mode={mobileView}
                form={form}
                setForm={setForm}
                showPassword={showPassword}
                setShowPassword={setShowPassword}
                pwRef={pwRef}
                compact
                t={t}
              />
              <RememberCheckbox
                checked={rememberMe}
                onChange={setRememberMe}
                label={t('auth.rememberDevice', 'Remember me on this device')}
              />
              {error && (
                <div className="au-err" role="alert">
                  <div>{error}</div>
                  {missingAccountEmail && (
                    <button
                      type="button"
                      onClick={() => {
                        setForm(prev => ({ ...prev, email: missingAccountEmail }))
                        setMissingAccountEmail('')
                        setError('')
                        setMode('up')
                        setMobileView('up')
                      }}
                      style={{
                        marginTop: 6,
                        padding: '5px 10px',
                        borderRadius: 8,
                        background: '#ecfdf5',
                        border: '1px solid #10b981',
                        color: '#065f46',
                        fontWeight: 700,
                        fontSize: 12,
                        cursor: 'pointer',
                      }}
                    >
                      {t('auth.switchToCreate', 'Create account with this email →')}
                    </button>
                  )}
                </div>
              )}
              <button
                type="submit"
                disabled={busy}
                style={{
                  padding: '12px 16px',
                  borderRadius: 12,
                  background: '#0284c7',
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: 14,
                  border: 'none',
                  cursor: 'pointer',
                }}
              >
                {busy
                  ? t('auth.pleaseWait', 'Please wait…')
                  : mobileView === 'up'
                    ? t('auth.createFreeAccount', 'Create free account')
                    : t('auth.signIn', 'Sign in')}
              </button>
            </form>
          )}

          <div
            style={{
              paddingTop: 10,
              borderTop: '1px solid #e2e8f0',
              fontSize: 11,
              color: '#475569',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <span>{t('shell.poweredBy', 'Powered by open data')}</span>
            <span>Apache-2.0</span>
          </div>
        </div>
        {googleModal}
      </div>
    )
  }

  return (
    <div className="au-wrap seva-premium cartoon-theme" style={{ position: 'relative' }}>
      <div style={{ position: 'absolute', top: 16, right: 20, zIndex: 100 }}>
        <Lang />
      </div>
      {sessionStorage.getItem('seva-bye') && <MitraBye />}
      <div className="au-main-split" style={{ position: 'relative', zIndex: 1 }}>
        <section className="au-hero">
          <div className="au-hero-copy">
            <div
              className="au-brand-lockup"
              style={{
                display: 'inline-flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                position: 'relative',
                marginBottom: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <img
                  src={logo}
                  alt={t('shell.logoAlt', 'SEVA.GIS official logo')}
                  style={{
                    width: 54,
                    height: 54,
                    objectFit: 'contain',
                    filter: 'drop-shadow(0 0 16px rgba(182, 243, 106, 0.5))',
                  }}
                  onError={e => {
                    e.currentTarget.src = '/logo.png'
                  }}
                />
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
                  <span
                    style={{
                      fontFamily: 'Manrope, sans-serif',
                      fontWeight: 900,
                      fontSize: 'clamp(34px, 4.5vw, 48px)',
                      color: '#ffffff',
                      letterSpacing: '-0.03em',
                      lineHeight: 1,
                    }}
                  >
                    SEVA<span style={{ color: '#b6f36a' }}>.GIS</span>
                  </span>
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 800,
                      fontFamily: 'monospace',
                      padding: '2px 8px',
                      borderRadius: 6,
                      background: 'rgba(182, 243, 106, 0.2)',
                      color: '#b6f36a',
                      border: '1px solid rgba(182, 243, 106, 0.4)',
                      marginLeft: 6,
                    }}
                  >
                    v4.7.0
                  </span>
                </div>
              </div>
              <svg
                style={{ width: '100%', maxWidth: 280, height: 14, marginTop: 2, overflow: 'visible' }}
                viewBox="0 0 280 16"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="sevaLogoUnderlineGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#b6f36a" />
                    <stop offset="45%" stopColor="#38f2d0" />
                    <stop offset="100%" stopColor="#c084fc" />
                  </linearGradient>
                </defs>
                <path
                  d="M4 10 C60 2 130 14 190 6 S255 4 276 8"
                  fill="none"
                  stroke="url(#sevaLogoUnderlineGrad)"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                />
              </svg>
            </div>

            <div
              className="au-pill-badge"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '5px 14px',
                borderRadius: 999,
                background: 'rgba(16, 185, 129, 0.15)',
                border: '1px solid rgba(16, 185, 129, 0.35)',
                color: '#34d399',
                fontSize: 12,
                fontWeight: 700,
                marginBottom: 14,
              }}
            >
              <Globe size={14} />
              <span>Sentinel-2 L2A BOA · Copernicus DEM · Local-First · Apache-2.0</span>
            </div>

            <h1
              className="au-brand-title notranslate"
              translate="no"
              style={{
                fontSize: 'clamp(28px, 4vw, 44px)',
                lineHeight: 1.18,
                marginBottom: 10,
                fontWeight: 900,
                letterSpacing: '-0.02em',
                color: '#f8fafc',
              }}
            >
              SEVA.GIS:{' '}
              <span
                style={{
                  background: 'linear-gradient(135deg, #34d399, #38bdf8)',
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                }}
              >
                Spatial Evaluation &amp; Vegetation Analytics — Geographic Information System
              </span>
            </h1>
            <div
              style={{
                fontSize: 14,
                fontWeight: 700,
                color: '#38bdf8',
                marginBottom: 14,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              Where Satellites Meet Soil: Open-Source Multi-Sensor Earth Observation &amp; Agronomic Intelligence
            </div>
            <p className="au-cherish" style={{ fontSize: 15.5, lineHeight: 1.65, color: '#cbd5e1', marginBottom: 24, maxWidth: 660 }}>
              Autonomous browser-first spatial analysis. Mark any area of interest, compute 30+ spectral indices, and export cartography and
              field advisories saved to your device, with optional Google Drive sync when configured.
            </p>

            <ul className="au-stats">
              <li>
                <i className="fa-solid fa-satellite" />
                <b>10 m</b>
                <span>Sentinel-2 BOA</span>
              </li>
              <li>
                <i className="fa-solid fa-mountain" />
                <b>30 m</b>
                <span>Copernicus DEM</span>
              </li>
              <li>
                <i className="fa-solid fa-cloud-sun-rain" />
                <b>Live</b>
                <span>Open-Meteo</span>
              </li>
              <li>
                <i className="fa-solid fa-hand-holding-heart" />
                <b>$0</b>
                <span>No API Keys</span>
              </li>
            </ul>

            <div className="au-flow" aria-label="How SEVA.GIS works: satellite, bands, indices, advice">
              {[
                ['fa-satellite-dish', 'Sentinel-2 BOA', '10m Ingestion'],
                ['fa-layer-group', 'Spectral Math', '30+ Indices'],
                ['fa-water', 'Hydrology & DEM', 'D8 / TWI / Streams'],
                ['fa-tractor', 'Field GPS', 'Waypoints & AOI'],
                ['fa-file-shield', 'Open Exports', 'GeoTIFF / Report'],
              ].map(([ic, title, sub], i) => (
                <div className="au-node" key={title} style={{ animationDelay: `${i * 0.4}s` }}>
                  <i className={`fa-solid ${ic}`} />
                  <b>{title}</b>
                  <span>{sub}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {guestAsk ? (
          <GuestNameForm
            guestName={guestName}
            setGuestName={setGuestName}
            rememberMe={rememberMe}
            setRememberMe={setRememberMe}
            error={error}
            busy={busy}
            onSubmit={submitGuestName}
            onBack={() => {
              setGuestAsk(false)
              setError('')
            }}
            inputRef={guestInputRef}
            t={t}
          />
        ) : (
          <form className="au-card" noValidate onSubmit={e => submitEmailAuth(e, mode)}>
            <h1>{mode === 'in' ? t('auth.welcomeBack', 'Welcome back') : t('auth.startFree', 'Start for free')}</h1>
            <p>
              {mode === 'in'
                ? t('auth.signInSub', 'Monitor your areas of interest on this device, every day.')
                : t('auth.signUpSub', 'Free setup. Save your boundaries and satellite records on this device.')}
            </p>

            {mode === 'in' && (
              <SavedAccountChips
                saved={saved}
                onPick={pickRememberedEmail}
                onForget={email => {
                  forget(email)
                  setSaved(known())
                }}
                t={t}
              />
            )}

            <div className="au-tabs">
              <button type="button" className={mode === 'in' ? 'on' : ''} onClick={() => switchTab('in')}>
                {t('auth.signIn', 'Sign in')}
              </button>
              <button type="button" className={mode === 'up' ? 'on' : ''} onClick={() => switchTab('up')}>
                {t('auth.createAccount', 'Create account')}
              </button>
            </div>

            <EmailCredentialFields
              mode={mode}
              form={form}
              setForm={setForm}
              showPassword={showPassword}
              setShowPassword={setShowPassword}
              pwRef={pwRef}
              t={t}
            />

            <RememberCheckbox
              checked={rememberMe}
              onChange={setRememberMe}
              label={t('auth.rememberDevice', 'Remember me on this device')}
            />

            {error && (
              <div className="au-err" role="alert">
                <div>{error}</div>
                {missingAccountEmail && (
                  <button
                    type="button"
                    onClick={() => {
                      setForm(prev => ({ ...prev, email: missingAccountEmail }))
                      setMissingAccountEmail('')
                      setError('')
                      setMode('up')
                    }}
                    style={{
                      marginTop: 6,
                      padding: '5px 10px',
                      borderRadius: 8,
                      background: '#ecfdf5',
                      border: '1px solid #10b981',
                      color: '#065f46',
                      fontWeight: 700,
                      fontSize: 12,
                      cursor: 'pointer',
                    }}
                  >
                    {t('auth.switchToCreate', 'Create account with this email →')}
                  </button>
                )}
              </div>
            )}

            <button className="au-go" disabled={busy}>
              {busy ? (
                <LogoLoader inline size={18} text={t('auth.pleaseWait', 'Please wait…')} />
              ) : mode === 'in' ? (
                <>
                  <LogIn size={16} />
                  <span>{t('auth.signIn', 'Sign in')}</span>
                </>
              ) : (
                <>
                  <UserPlus size={16} />
                  <span>{t('auth.createFreeAccount', 'Create free account')}</span>
                </>
              )}
            </button>

            <div className="au-or">
              <span>{t('auth.or', 'or')}</span>
            </div>

            <button
              type="button"
              className="au-google-btn"
              disabled={busy}
              onClick={handleGoogleSignIn}
              title={t('auth.continueGoogleSub', 'Select your Google account for Drive backup where configured')}
            >
              <GoogleLogo size={18} />
              <span>{t('auth.continueGoogle', 'Continue with Google')}</span>
              <span className="au-google-badge">{t('auth.optionalDriveSync', 'Optional Drive Sync')}</span>
            </button>

            <button type="button" className="au-guest" onClick={openGuestPrompt}>
              <UserIcon size={15} />
              <span>{t('auth.continueGuest', 'Continue as Guest')}</span>
            </button>

            <small>{t('auth.localPrivacyNote', 'Your account stays on this device. Passwords are hashed locally and never transmitted.')}</small>

            <div className="au-card-links">
              <a
                href="https://github.com/virahitvin8/seva-gis"
                target="_blank"
                rel="noreferrer"
                className="au-card-link-item"
                title="Open GitHub repository"
              >
                <Star size={12} />
                <span>GitHub</span>
              </a>
              <button
                type="button"
                onClick={() => setGuideModalOpen(true)}
                className="au-card-link-item"
                title="How SEVA·GIS works (methodology & workflow)"
              >
                <BookOpen size={12} />
                <span>Methodology</span>
              </button>
              <a href="/faq.html" className="au-card-link-item" title="Frequently asked questions">
                <HelpCircle size={12} />
                <span>FAQ</span>
              </a>
              <a href="/ndvi-explained.html" className="au-card-link-item" title="NDVI Explained guide">
                <Sprout size={12} />
                <span>NDVI</span>
              </a>
            </div>
          </form>
        )}
      </div>

      {/* SEVA.GIS 10-Second Clockwise Atom-Dispersion Showcase Box ONLY */}
      <section
        className="au-intents-section"
        aria-label={t('clockwise.sectionAria', 'SEVA.GIS 10-second clockwise geospatial showcase')}
        style={{
          width: '100%',
          background: 'linear-gradient(180deg, #f0f4fa 0%, #e2eaf4 100%)',
          borderTop: '2px solid #d0d8e8',
          padding: '56px 24px',
        }}
      >
        <ClockwiseParticleShowcase />
      </section>

      {/* 3-Step Production Workflow */}
      <section
        className="au-workflow-section"
        aria-label="3-Step Production Workflow"
        style={{ width: '100%', background: '#f8fafd', borderTop: '2px solid #d0d8e8', padding: '72px 24px' }}
      >
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <div style={{ textAlign: 'center', marginBottom: 44 }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '5px 16px',
                borderRadius: 999,
                background: 'rgba(0, 102, 179, 0.1)',
                border: '1.5px solid rgba(0, 102, 179, 0.35)',
                color: '#0066b3',
                fontSize: 12,
                fontWeight: 800,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                marginBottom: 14,
              }}
            >
              <Zap size={14} /> Friction-Free Execution
            </span>
            <h2
              style={{
                fontSize: 'clamp(28px, 4vw, 42px)',
                fontWeight: 900,
                color: '#0b1f35',
                margin: '0 0 14px',
                letterSpacing: '-0.02em',
              }}
            >
              From Area of Interest to Verified Reports in 3 Steps
            </h2>
            <p style={{ fontSize: 15.5, color: '#475569', maxWidth: 640, margin: '0 auto', lineHeight: 1.6 }}>
              Autonomous browser-native geospatial pipeline: zero external API keys, zero forced cloud lock-in, zero tracking.
            </p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 24 }}>
            <div
              style={{
                background: '#ffffff',
                border: '2px solid #d0d8e8',
                borderRadius: 16,
                padding: 28,
                position: 'relative',
                overflow: 'hidden',
                boxShadow: '0 8px 24px rgba(0, 102, 179, 0.06)',
              }}
            >
              <div style={{ fontSize: 36, fontWeight: 900, color: '#0066b3', lineHeight: 1, marginBottom: 14 }}>01</div>
              <h3 style={{ fontSize: 20, fontWeight: 800, color: '#0b1f35', margin: '0 0 10px' }}>Draw or Walk AOI</h3>
              <p style={{ fontSize: 14, color: '#475569', lineHeight: 1.65, margin: '0 0 14px' }}>
                Walk your boundary with live Handy GPS, tap directly on the basemap, or upload GeoJSON, KML, GPX, or zipped Shapefile boundaries.
              </p>
              <div style={{ fontSize: 11.5, color: '#0066b3', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Check size={14} /> RFC 7946 GeoJSON, KML, GPX &amp; Shapefile
              </div>
            </div>

            <div
              style={{
                background: '#ffffff',
                border: '2px solid #d0d8e8',
                borderRadius: 16,
                padding: 28,
                position: 'relative',
                overflow: 'hidden',
                boxShadow: '0 8px 24px rgba(0, 102, 179, 0.06)',
              }}
            >
              <div style={{ fontSize: 36, fontWeight: 900, color: '#0080d6', lineHeight: 1, marginBottom: 14 }}>02</div>
              <h3 style={{ fontSize: 20, fontWeight: 800, color: '#0b1f35', margin: '0 0 10px' }}>Stream Satellite &amp; Terrain</h3>
              <p style={{ fontSize: 14, color: '#475569', lineHeight: 1.65, margin: '0 0 14px' }}>
                Client-side STAC queries stream Sentinel-2 L2A reflectance and Copernicus GLO-30 elevation clipped strictly to your selected AOI polygon.
              </p>
              <div style={{ fontSize: 11.5, color: '#0080d6', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Check size={14} /> 10m Multi-Spectral &amp; 30m Elevation Ingestion
              </div>
            </div>

            <div
              style={{
                background: '#ffffff',
                border: '2px solid #d0d8e8',
                borderRadius: 16,
                padding: 28,
                position: 'relative',
                overflow: 'hidden',
                boxShadow: '0 8px 24px rgba(0, 102, 179, 0.06)',
              }}
            >
              <div style={{ fontSize: 36, fontWeight: 900, color: '#003f7a', lineHeight: 1, marginBottom: 14 }}>03</div>
              <h3 style={{ fontSize: 20, fontWeight: 800, color: '#0b1f35', margin: '0 0 10px' }}>Inspect &amp; Dispatch</h3>
              <p style={{ fontSize: 14, color: '#475569', lineHeight: 1.65, margin: '0 0 14px' }}>
                Review plain-language AOI condition scores, focused water estimates, and printable reports — share directly via WhatsApp, SMS, or Email.
              </p>
              <div style={{ fontSize: 11.5, color: '#003f7a', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Check size={14} /> GeoTIFF, Report &amp; Advisory Dispatch
              </div>
            </div>
          </div>
        </div>
      </section>

      {googleModal}

      {/* Full-width Knowledge Hub & Documentation Showcase */}
      <section className="au-hub" aria-label="Knowledge Hub and Documentation">
        <div className="au-hub-header">
          <span className="au-hub-tag">
            <ShieldCheck size={13} />
            Open Data &amp; Knowledge Base
          </span>
          <h2 className="au-hub-title">Everything you need to know about SEVA·GIS</h2>
          <p className="au-hub-desc">
            Transparent geospatial algorithms, open satellite pipelines, and clear agronomic guides. Zero tracking, zero hidden fees, and completely open source.
          </p>
        </div>

        <div className="au-hub-grid">
          <div className="au-hub-card">
            <div>
              <div className="au-hub-card-head">
                <div className="au-hub-card-icon">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
                    <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.04 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.58.23 2.75.11 3.04.74.81 1.19 1.83 1.19 3.09 0 4.42-2.7 5.4-5.27 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5z" />
                  </svg>
                </div>
                <span className="au-hub-card-badge">Apache-2.0</span>
              </div>
              <h3>Open Source Codebase</h3>
              <p>
                Inspect the source code, run locally with Vite + React 19, or contribute improvements. Built local-first under the Apache-2.0 license.
              </p>
              <ul style={{ margin: '0 0 14px', paddingLeft: 18, fontSize: 12, color: '#475569', lineHeight: 1.6 }}>
                <li>100% open-source under the Apache-2.0 license (v4.7.0)</li>
                <li>Farm boundaries stay on your device unless shared</li>
                <li>Inspect and audit satellite processing algorithms</li>
              </ul>
            </div>
            <div className="au-hub-card-foot">
              <span style={{ fontSize: 11, color: '#0066b3', fontWeight: 600 }}>virahitvin8 / seva-gis</span>
              <a href="https://github.com/virahitvin8/seva-gis" target="_blank" rel="noreferrer" className="au-hub-card-btn">
                <span>GitHub Repo</span>
                <ExternalLink size={13} />
              </a>
            </div>
          </div>

          <div className="au-hub-card">
            <div>
              <div className="au-hub-card-head">
                <div className="au-hub-card-icon">
                  <BookOpen size={22} />
                </div>
                <span className="au-hub-card-badge">Methodology</span>
              </div>
              <h3>How It Works Guide</h3>
              <p>
                Discover how SEVA.GIS queries Copernicus Sentinel-2 L2A tiles via Planetary Computer, removes cloud shadows, and computes vegetation indices.
              </p>
              <ul style={{ margin: '0 0 14px', paddingLeft: 18, fontSize: 12, color: '#475569', lineHeight: 1.6 }}>
                <li>Step-by-step farm boundary capture</li>
                <li>Sentinel-2 band math and 10 m raster grids</li>
                <li>Waypoints, water planning &amp; field inspection</li>
              </ul>
            </div>
            <div className="au-hub-card-foot">
              <span style={{ fontSize: 11, color: '#0066b3', fontWeight: 600 }}>Scientific Reference</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button
                  type="button"
                  onClick={() => setGuideModalOpen(true)}
                  className="au-hub-card-btn"
                  style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                  title="Open interactive research methodology & flowchart"
                >
                  <span>Read Guide</span>
                  <Sparkles size={13} />
                </button>
                <a
                  href="/how-it-works.html"
                  target="_blank"
                  rel="noreferrer"
                  title="Open full web guide in new tab"
                  style={{ color: '#0066b3', display: 'grid', placeItems: 'center', textDecoration: 'none' }}
                >
                  <ExternalLink size={12} />
                </a>
              </div>
            </div>
          </div>

          <div className="au-hub-card">
            <div>
              <div className="au-hub-card-head">
                <div className="au-hub-card-icon">
                  <HelpCircle size={22} />
                </div>
                <span className="au-hub-card-badge">Questions</span>
              </div>
              <h3>Frequently Asked Questions</h3>
              <p>
                Common answers regarding satellite pass frequencies, 10-metre pixel resolution, cloud cover handling, local storage safety, and offline mobile setup.
              </p>
              <ul style={{ margin: '0 0 14px', paddingLeft: 18, fontSize: 12, color: '#475569', lineHeight: 1.6 }}>
                <li>Why is it free forever with no API key?</li>
                <li>How your data remains on your device</li>
                <li>Multi-language support (English, Hindi, Telugu)</li>
              </ul>
            </div>
            <div className="au-hub-card-foot">
              <span style={{ fontSize: 11, color: '#0066b3', fontWeight: 600 }}>9 Answered Questions</span>
              <a href="/faq.html" className="au-hub-card-btn">
                <span>View FAQs</span>
                <ExternalLink size={13} />
              </a>
            </div>
          </div>

          <div className="au-hub-card">
            <div>
              <div className="au-hub-card-head">
                <div className="au-hub-card-icon">
                  <Sprout size={22} />
                </div>
                <span className="au-hub-card-badge">Agronomy</span>
              </div>
              <h3>NDVI Explained</h3>
              <p>
                Learn how plants absorb red light and reflect near-infrared light, how to translate colour maps into field walking points, and when to inspect moisture or nitrogen.
              </p>
              <ul style={{ margin: '0 0 14px', paddingLeft: 18, fontSize: 12, color: '#475569', lineHeight: 1.6 }}>
                <li>Understanding NDVI value ranges</li>
                <li>Differentiating soil, stress, and vigor</li>
                <li>Actionable field inspection checklist</li>
              </ul>
            </div>
            <div className="au-hub-card-foot">
              <span style={{ fontSize: 11, color: '#0066b3', fontWeight: 600 }}>Agronomic Reference</span>
              <a href="/ndvi-explained.html" className="au-hub-card-btn">
                <span>Read Guide</span>
                <ExternalLink size={13} />
              </a>
            </div>
          </div>
        </div>

        <div
          style={{
            maxWidth: 1200,
            margin: '36px auto 0',
            paddingTop: 20,
            borderTop: '1px solid #d0d8e8',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
            fontSize: 12,
            color: '#64748b',
          }}
        >
          <span>SEVA·GIS v4.7.0 — Spatial Evaluation &amp; Vegetation Analytics (Apache-2.0)</span>
          <div style={{ display: 'flex', gap: 16 }}>
            <a
              href="https://github.com/virahitvin8/seva-gis"
              target="_blank"
              rel="noreferrer"
              style={{ color: '#0066b3', textDecoration: 'none', fontWeight: 600 }}
            >
              GitHub
            </a>
            <a href="/how-it-works.html" style={{ color: '#0066b3', textDecoration: 'none', fontWeight: 600 }}>
              How it works
            </a>
            <a href="/faq.html" style={{ color: '#0066b3', textDecoration: 'none', fontWeight: 600 }}>
              FAQ
            </a>
            <a href="/ndvi-explained.html" style={{ color: '#0066b3', textDecoration: 'none', fontWeight: 600 }}>
              NDVI
            </a>
          </div>
        </div>
      </section>

      {guideModalOpen && <MethodologyModal onClose={() => setGuideModalOpen(false)} />}
    </div>
  )
}
