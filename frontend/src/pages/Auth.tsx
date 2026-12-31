import { useState, useEffect, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ArrowRight, Eye, EyeOff, MapPin } from 'lucide-react'
import toast from 'react-hot-toast'
import { api, Data, get, message, useData, invalidate, cache } from '../services/api'
import { Brand } from '../components/ui'
const pass = z.string().min(10, 'Choose at least 10 characters').max(72)
const schemas = {
  login: z.object({
    login: z.string().trim().min(1),
    password: z.string().min(1),
    code: z.string().optional(),
  }),
  register: z.object({
    full_name: z.string().trim().min(1).max(80),
    username: z.string().regex(/^[a-zA-Z0-9_]{3,30}$/, 'Use 3–30 letters, numbers or underscores'),
    email: z.string().email(),
    password: pass,
  }),
  'forgot-password': z.object({ email: z.string().email() }),
  'reset-password': z.object({ password: pass }),
  verify: z.object({}),
}
type Mode = keyof typeof schemas
export function Auth() {
  const hash = new URLSearchParams(location.hash.slice(1))
  const [mode, setMode] = useState<Mode>(
    hash.has('verify') ? 'verify' : hash.has('reset') ? 'reset-password' : 'login',
  )
  const [show, setShow] = useState(false),
    [two, setTwo] = useState(false),
    [pickUser, setPickUser] = useState(false),
    [googleUser, setGoogleUser] = useState(''),
    [googlePw, setGooglePw] = useState(''),
    [credential, setCredential] = useState(''),
    [available, check] = useState(''),
    [info, setInfo] = useState('')
  const config = useData<Data>('/auth/config').data,
    google = useRef<HTMLDivElement>(null)
  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<Data>({ resolver: zodResolver(schemas[mode] as any) })
  const user = watch('username'),
    code = watch('code')
  function change(m: Mode) {
    history.replaceState(null, '', location.pathname)
    reset()
    setMode(m)
    setInfo('')
    setTwo(false)
    setPickUser(false)
    setGoogleUser('')
    setGooglePw('')
    setCredential('')
  }
  const success = async () => {
    await invalidate('/auth/me')
    if (!cache.getQueryData(['/auth/me'])) location.assign('/')
  }
  async function googleAuth(token: string, pin = '', chosen?: string, pw?: string) {
    try {
      const r = await api.post('/auth/google', {
        credential: token,
        code: pin,
        mode: pickUser ? 'register' : mode,
        ...(chosen ? { username: chosen } : {}),
        ...(pw ? { password: pw } : {}),
      })
      if (r.data?.chooseUsername) {
        setCredential(token)
        setPickUser(true)
        setGoogleUser(r.data.suggestion || '')
        return
      }
      await success()
    } catch (e) {
      if (message(e).includes('authenticator')) {
        setTwo(true)
        setCredential(token)
      }
      toast.error(message(e))
    }
  }
  useEffect(() => {
    const showGoogle = mode === 'login' || mode === 'register'
    if (!config?.google || !showGoogle || two || pickUser) return
    const render = () => {
      if (!google.current || !(window as any).google?.accounts?.id) return
      const g = (window as any).google.accounts.id
      g.initialize({ client_id: config.google, callback: (d: any) => googleAuth(d.credential) })
      google.current.innerHTML = ''
      const isDark =
        document.documentElement.dataset.theme === 'dark' ||
        document.documentElement.classList.contains('dark') ||
        localStorage.getItem('theme') === 'dark' ||
        window.matchMedia('(prefers-color-scheme: dark)').matches
      const w = Math.max(240, Math.min(400, Math.floor(google.current.parentElement?.clientWidth || 320)))
      g.renderButton(google.current, {
        size: 'large',
        width: w,
        shape: 'pill',
        theme: isDark ? 'filled_black' : 'outline',
        logo_alignment: 'center',
        text: mode === 'register' ? 'signup_with' : 'signin_with',
      })
    }
    if ((window as any).google?.accounts?.id) {
      render()
      return
    }
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.onload = render
    document.head.appendChild(s)
    return () => s.remove()
  }, [config?.google, mode, two, pickUser])
  useEffect(() => {
    check('')
    const activeUser = pickUser ? googleUser : mode === 'register' ? user : ''
    if (!activeUser || !/^\w{3,30}$/.test(activeUser)) return
    const timer = setTimeout(
      () =>
        get('/auth/available?username=' + encodeURIComponent(activeUser))
          .then((x) => check(x.available ? 'Username available' : 'Already taken'))
          .catch(() => {}),
      450,
    )
    return () => clearTimeout(timer)
  }, [user, googleUser, mode, pickUser])
  const titles = {
    login: 'Welcome back',
    register: 'Create your account',
    'forgot-password': 'Find your account',
    'reset-password': 'Reset password',
    verify: 'Verify your email',
  }
  const submit = handleSubmit(async (data) => {
    try {
      await api.post('/auth/' + mode, { ...data, token: hash.get('verify') || hash.get('reset') })
      if (mode === 'register' || mode === 'login') await success()
      else {
        const msg =
          mode === 'forgot-password'
            ? 'If your account exists, check your email for a reset link.'
            : mode === 'verify'
              ? 'Email verified.'
              : 'Password updated.'
        change('login')
        setInfo(msg)
        if (mode === 'verify' && cache.getQueryData(['/auth/me'])) location.assign('/')
      }
    } catch (e) {
      if (message(e).includes('authenticator')) setTwo(true)
      toast.error(message(e))
    }
  })
  const field = (key: string, label: string, type = 'text', placeholder = '') => (
    <label>
      {label}
      <span className="relative block">
        <input
          type={type === 'password' && show ? 'text' : type}
          placeholder={placeholder}
          {...register(key)}
          autoComplete={
            key === 'password' ? (mode === 'login' ? 'current-password' : 'new-password') : key
          }
        />
        {type === 'password' && (
          <button
            className="eye"
            type="button"
            aria-label="Show password"
            onClick={() => setShow(!show)}
          >
            {show ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        )}
      </span>
      {errors[key] && <small className="error">{String(errors[key]?.message)}</small>}
    </label>
  )
  return (
    <main className="auth">
      <section className="coast">
        <div className="sun" />
        <div>
          <h1>
            Life in the
            <br />
            little moments<span>.</span>
          </h1>
          <p>Share yours with the people you love.</p>
        </div>
        <span className="row">
          <MapPin size={16} /> By the sea
        </span>
      </section>
      <section className="authbox">
        <div className="stack">
          <Brand />
          <div>
            <h1>{two ? 'Two-step verification' : pickUser ? 'Choose a username' : titles[mode]}</h1>
            {mode === 'login' && !two && !pickUser && <p>Sign in to see what’s new.</p>}
            {pickUser && <p>Pick your username to finish creating your account.</p>}
            {info && <p className="link">{info}</p>}
          </div>
          <form
            className="stack"
            onSubmit={
              credential
                ? (e) => {
                    e.preventDefault()
                    void googleAuth(
                      credential,
                      code,
                      pickUser ? googleUser : undefined,
                      pickUser ? googlePw : undefined,
                    )
                  }
                : submit
            }
          >
            {pickUser && (
              <>
                <label className="field">
                  <span>Username</span>
                  <div className="control">
                    <input
                      type="text"
                      placeholder="Choose a username"
                      value={googleUser}
                      onChange={(e) => setGoogleUser(e.target.value)}
                      autoFocus
                      required
                    />
                  </div>
                </label>
                {available && <small>{available}</small>}
                <label className="field">
                  <span>Password (optional)</span>
                  <div className="control">
                    <input
                      type={show ? 'text' : 'password'}
                      placeholder="Optional — at least 10 characters"
                      minLength={10}
                      autoComplete="new-password"
                      value={googlePw}
                      onChange={(e) => setGooglePw(e.target.value)}
                    />
                    <button
                      type="button"
                      className="eye"
                      onClick={() => setShow(!show)}
                      aria-label={show ? 'Hide password' : 'Show password'}
                    >
                      {show ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </label>
              </>
            )}
            {mode === 'register' && !pickUser && (
              <>
                {field('full_name', 'Full name', 'text', 'Enter your full name')}
                {field('username', 'Username', 'text', 'Choose a username')}
                {available && <small>{available}</small>}
              </>
            )}
            {mode === 'login' &&
              !credential &&
              field('login', 'Email or username', 'text', 'Enter email or username')}
            {(mode === 'register' || mode === 'forgot-password') &&
              !pickUser &&
              field('email', 'Email', 'email', 'Enter your email')}
            {mode !== 'forgot-password' &&
              mode !== 'verify' &&
              !credential &&
              field(
                'password',
                'Password',
                'password',
                mode === 'login' ? 'Enter your password' : 'At least 10 characters',
              )}
            {two && field('code', 'Authenticator code', 'text', 'Enter 6-digit code')}
            {mode === 'login' && !two && !pickUser && (
              <button type="button" className="link self-end" onClick={() => change('forgot-password')}>
                Forgot password?
              </button>
            )}
            <button className="primary" disabled={isSubmitting}>
              {isSubmitting
                ? 'Please wait…'
                : pickUser
                  ? 'Continue'
                  : mode === 'login'
                    ? 'Sign in'
                    : mode === 'forgot-password'
                      ? 'Send reset link'
                      : titles[mode]}
              <ArrowRight size={18} />
            </button>
          </form>
          {config?.google && (mode === 'login' || mode === 'register') && !two && !pickUser && (
            <div className="stack" style={{ gap: 12, width: '100%' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  width: '100%',
                  opacity: 0.55,
                  fontSize: 13,
                }}
              >
                <span style={{ height: 1, flex: 1, background: 'currentColor', opacity: 0.35 }} />
                <span>or</span>
                <span style={{ height: 1, flex: 1, background: 'currentColor', opacity: 0.35 }} />
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'center',
                  width: '100%',
                  borderRadius: 999,
                  overflow: 'hidden',
                  colorScheme: 'normal',
                }}
              >
                <div ref={google} style={{ display: 'flex', justifyContent: 'center', width: '100%' }} />
              </div>
            </div>
          )}
          {mode !== 'login' || two || pickUser ? (
            <button className="link" onClick={() => change('login')}>
              Back to sign in
            </button>
          ) : (
            config?.registration && (
              <p className="center">
                New to InstaConnect?{' '}
                <button className="link" onClick={() => change('register')}>
                  Create account
                </button>
              </p>
            )
          )}
        </div>
      </section>
    </main>
  )
}
