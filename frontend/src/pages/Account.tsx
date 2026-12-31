import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import {
  Ellipsis,
  QrCode,
  Link2,
  Lock,
  Settings as Gear,
  Trash2,
  X,
  Heart,
  Camera,
  Check,
  LogOut,
} from 'lucide-react'
import toast from 'react-hot-toast'
import {
  Data,
  api,
  mutate,
  useData,
  profile,
  age,
  copy,
  report,
  media,
  cache,
  socket,
  message,
} from '../services/api'
import { useApp } from '../context/app'
import { Avatar, Follow, Grid, Icon, Modal, Name, Person, State } from '../components/ui'
export async function logout() {
  try {
    await api.post('/auth/logout')
  } catch (e) {
    toast.error(message(e))
    return
  }
  socket.disconnect()
  cache.clear()
  location.assign('/')
}
export function Profile() {
  const { username } = useParams(),
    { me } = useApp(),
    go = useNavigate(),
    [tab, set] = useState('Posts'),
    [modal, open] = useState('')
  const q = useData<Data>('/users/' + username),
    u = q.data,
    own = me.id === u?.id
  const list = useData(
    '/users/' + u?.id + '/' + modal,
    ['followers', 'following', 'mutual'].includes(modal),
  )
  if (!u) return <State q={q} />
  const highlights = u.highlights.filter(
    (x: Data, i: number, a: Data[]) => a.findIndex((z) => z.id === x.id) === i,
  )
  return (
    <div className="stack">
      <section className="profile card">
        <Avatar u={u} size={118} />
        <div className="stack flex-1 min-w-0">
          <div className="row flex-wrap">
            <h2>
              <Name u={u} />
            </h2>
            {own ? (
              <>
                <Link className="soft" to="/settings">
                  Edit profile
                </Link>
                <Link to="/settings" aria-label="Settings">
                  <Gear size={20} />
                </Link>
              </>
            ) : (
              <>
                <Follow u={u} />
                <button
                  className="soft"
                  onClick={async () => {
                    const c = await mutate('/messages/conversations', { members: [u.id] })
                    if (c) go('/messages/' + c.id)
                  }}
                >
                  Message
                </button>
                <Icon label="More" onClick={() => open('Options')}>
                  <Ellipsis />
                </Icon>
              </>
            )}
            <Icon label="Share profile" onClick={() => open('QR code')}>
              <QrCode />
            </Icon>
            {own && (
              <button type="button" className="soft danger ml-auto" onClick={logout}>
                <LogOut size={16} />
                Log out
              </button>
            )}
          </div>
          <div className="counts">
            <span>
              <b>{u.post_count}</b> {u.post_count === 1 ? 'post' : 'posts'}
            </span>
            {['followers', 'following'].map((k) => (
              <button disabled={!u.can_view} onClick={() => open(k)} key={k}>
                <b>{u[k + '_count']}</b> {k === 'followers' && u.followers_count === 1 ? 'follower' : k}
              </button>
            ))}
          </div>
          <div>
            <b>{u.full_name}</b>
            {u.kind !== 'personal' && <small className="capitalize">{u.kind}</small>}
            <p>{u.bio}</p>
            {u.website && (
              <a className="link row" href={u.website} rel="noreferrer" target="_blank">
                <Link2 size={16} />
                {u.website}
              </a>
            )}
            {!!u.mutual && !own && !!u.can_view && (
              <button className="link" onClick={() => open('mutual')}>
                {u.mutual} mutual connections
              </button>
            )}
          </div>
          {own && (
            <div className="row flex-wrap">
              <Link className="link" to="/library">
                Your library
              </Link>
              <Link className="link" to="/insights">
                Insights
              </Link>
            </div>
          )}
        </div>
      </section>
      {!u.can_view ? (
        <div className="empty">
          <Lock className="mx-auto my-2" />
          This account is private
        </div>
      ) : (
        <>
          {highlights.length > 0 && (
            <div className="stories">
              {highlights.map((h: Data) => (
                <button key={h.id} onClick={() => open('highlight' + h.id)}>
                  <div className="ring seen">
                    {h.file.endsWith('.mp4') ? (
                      <video className="avatar" src={media(h.file)} muted preload="metadata" />
                    ) : (
                      <Avatar u={{ avatar: h.file, username: h.name }} size={58} />
                    )}
                  </div>
                  {h.name}
                </button>
              ))}
            </div>
          )}
          <div className="tabs">
            {['Posts', 'Reels', 'Tagged', ...(own ? ['Saved'] : [])].map((t) => (
              <button className={t === tab ? 'selected' : ''} key={t} onClick={() => set(t)}>
                {t}
              </button>
            ))}
          </div>
          <Grid
            path={
              '/' +
              (tab === 'Reels' ? 'reels' : 'posts') +
              '/feed?user=' +
              u.id +
              '&mode=' +
              (tab === 'Tagged' ? 'tagged' : tab === 'Saved' && own ? 'saved' : 'latest')
            }
          />
        </>
      )}
      {modal && (
        <Modal title={modal.startsWith('highlight') ? 'Highlights' : modal} close={() => open('')}>
          {modal === 'QR code' ? (
            <div className="stack items-center">
              <QRCodeSVG value={location.href} size={220} marginSize={3} />
              <button className="link" onClick={() => copy(profile(u))}>
                Copy profile link
              </button>
            </div>
          ) : modal === 'Options' ? (
            <div className="options">
              {(
                [
                  ['close_friends', 'Close Friends', u.close_friend],
                  ['muted_users', 'Mute', u.muted],
                  ['restricted_users', 'Restrict', u.restricted],
                  ['blocks', 'Block', false],
                ] as const
              ).map(([a, label, active]) => (
                <button
                  key={a}
                  onClick={async () => {
                    if (await mutate('/users/' + u.id + '/' + a, {}, active ? 'DELETE' : 'POST')) {
                      open('')
                      if (a === 'blocks') go('/')
                    }
                  }}
                >
                  {active ? 'Undo · ' : ''}
                  {label}
                </button>
              ))}
              <button onClick={() => report('user', u.id)}>Report account</button>
            </div>
          ) : modal.startsWith('highlight') ? (
            <div className="options">
              {u.highlights
                .filter((h: Data) => 'highlight' + h.id === modal)
                .map((h: Data) => (
                  <Link key={h.story_id} to={'/story/' + h.story_id}>
                    {h.name} · {h.story_id}
                  </Link>
                ))}
            </div>
          ) : (
            <div className="stack">
              {list.data?.length ? (
                list.data.map((v) => (
                  <Person key={v.id} u={v}>
                    {own && modal === 'followers' ? (
                      <button onClick={() => mutate('/users/' + v.id + '/remove')}>Remove</button>
                    ) : undefined}
                  </Person>
                ))
              ) : (
                <State q={list} />
              )}
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}
export function Library() {
  const [tab, set] = useState('Saved'),
    [collection, select] = useState(''),
    discover = useData<Data>('/posts/discover'),
    stories = useData('/stories/archive', tab === 'Stories'),
    logs = useData('/users/activity', tab === 'Activity')
  return (
    <div className="stack">
      <h1>Your library</h1>
      <div className="chips">
        {['Saved', 'Drafts', 'Scheduled', 'Deleted', 'Stories', 'Activity'].map((t) => (
          <button key={t} className={t === tab ? 'chosen' : ''} onClick={() => set(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'Saved' && (
        <select value={collection} onChange={(e) => select(e.target.value)} aria-label="Collection">
          <option value="">All collections</option>
          {discover.data?.collections.map((c: Data) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      )}
      {tab === 'Deleted' && <p>Restore posts within 30 days.</p>}
      {tab === 'Stories' ? (
        stories.data?.length ? (
          <div className="gridposts">
            {stories.data.map((s) => (
              <Link className="tile" to={'/story/' + s.id} key={s.id}>
                {s.file.endsWith('.mp4') ? (
                  <video src={media(s.file)} />
                ) : (
                  <img src={media(s.file)} alt={s.caption} />
                )}
              </Link>
            ))}
          </div>
        ) : (
          <State q={stories} />
        )
      ) : tab === 'Activity' ? (
        logs.data?.length ? (
          logs.data.map((l) => (
            <div className="bar" key={l.id}>
              <span>
                {l.action} {l.target}
              </span>
              <small>{age(l.created_at)}</small>
            </div>
          ))
        ) : (
          <State q={logs} />
        )
      ) : (
        <Grid
          path={
            '/posts/feed?mode=' +
            tab.toLowerCase() +
            (tab === 'Saved' && collection ? '&collection=' + collection : '')
          }
          manage={tab !== 'Saved'}
        />
      )}
    </div>
  )
}
export function Insights() {
  const q = useData('/posts/insights')
  return (
    <div className="stack">
      <h1>Creator insights</h1>
      <p className="muted">Last 100 published posts and reels</p>
      <div className="stats">
        {['views', 'likes', 'comments', 'saves', 'shares'].map((k) => (
          <div className="card" key={k}>
            <h2>{q.data?.reduce((n, x) => n + Number(x[k]), 0) || 0}</h2>
            {k}
          </div>
        ))}
      </div>
      {q.data?.length ? (
        q.data.map((p) => (
          <Link key={p.id} className="card pad" to={'/post/' + p.id}>
            <b>{p.caption || 'Post ' + p.id}</b>
            <small>
              {p.views} unique views · {p.likes} likes · {p.comments} comments · {p.saves} saves ·{' '}
              {p.shares} shares
            </small>
          </Link>
        ))
      ) : (
        <State q={q} />
      )}
    </div>
  )
}
export function Activity({ compact = false }: { compact?: boolean }) {
  const q = useData('/notifications'),
    requests = useData('/users/requests'),
    go = useNavigate()
  return (
    <div className="stack">
      <div className="bar">
        <h2>Notifications</h2>
        <button className="link" onClick={() => mutate('/notifications/read-all', {}, 'PUT')}>
          Read all
        </button>
      </div>
      {requests.data?.map((u) => (
        <Person key={u.id} u={u}>
          <button className="link" onClick={() => mutate('/users/' + u.id + '/accept')}>
            Accept
          </button>
          <button onClick={() => mutate('/users/' + u.id + '/reject')}>Decline</button>
        </Person>
      ))}
      {q.data?.length ? (
        q.data.slice(0, compact ? 5 : 60).map((n) => (
          <div className={'row notice ' + (!n.seen ? 'unread' : '')} key={n.id}>
            <Link to={profile(n)}>
              <Avatar u={n} />
            </Link>
            <button
              className="flex-1 text-left"
              onClick={() => {
                void mutate('/notifications/' + n.id + '/read', {}, 'PUT')
                go(n.link)
              }}
            >
              <b>{n.username}</b> {n.kind} <small>{age(n.created_at)}</small>
            </button>
            <Icon
              label="Delete notification"
              onClick={() => mutate('/notifications/' + n.id, {}, 'DELETE')}
            >
              <X size={17} />
            </Icon>
          </div>
        ))
      ) : (
        <State q={q} empty="You’re all caught up." />
      )}
      {compact && (
        <Link className="link" to="/notifications">
          All notifications
        </Link>
      )}
    </div>
  )
}
async function enablePush(k: string) {
  try {
    const sw = await navigator.serviceWorker.register('/sw.js')
    await navigator.serviceWorker.ready
    const subscription = await sw.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: k,
    })
    await mutate('/push', subscription.toJSON(), 'POST', 'Push enabled')
  } catch (e) {
    toast.error(message(e))
  }
}
export function Settings() {
  const { me, theme, toggle } = useApp(),
    go = useNavigate(),
    prefs = useData<Data>('/users/settings'),
    config = useData<Data>('/auth/config'),
    sessions = useData('/auth/sessions')
  const [action, set] = useState('change'),
    [setup, show] = useState<Data | null>(null),
    [otpSent, setOtpSent] = useState(false),
    [otpCode, setOtpCode] = useState(''),
    [sendingOtp, setSendingOtp] = useState(false)
  const flags = {
    private: 'Private account',
    social: 'Social notifications',
    messages: 'Message notifications',
    live: 'Live alerts',
    email_news: 'Email notifications',
  }
  return (
    <div className="stack narrow">
      <div className="bar">
        <h1>Settings</h1>
        <button className="danger" onClick={logout}>
          Sign out
        </button>
      </div>
      <section className="card pad stack">
        <h2>Edit profile</h2>
        <div className="row">
          <Avatar u={me} size={68} />
          <label className="link">
            Change photo
            <input
              type="file"
              className="sr-only"
              accept="image/*"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) {
                  const fd = new FormData()
                  fd.set('files', f)
                  void mutate('/users/avatar', fd)
                }
              }}
            />
          </label>
        </div>
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault()
            const data = Object.fromEntries(new FormData(e.currentTarget))
            if (await mutate('/users/profile', data, 'PUT', 'Profile updated')) go('/u/' + data.username)
          }}
        >
          <label>
            Username
            <input required name="username" defaultValue={me.username} pattern="[a-zA-Z0-9_]{3,30}" />
          </label>
          <label>
            Full name
            <input required name="full_name" defaultValue={me.full_name} />
          </label>
          <label>
            Bio
            <textarea name="bio" maxLength={240} defaultValue={me.bio} />
          </label>
          <label>
            Website
            <input type="url" name="website" defaultValue={me.website} />
          </label>
          <label>
            Account type
            <select name="kind" defaultValue={me.kind}>
              {['personal', 'creator', 'business'].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <button className="primary">Save profile</button>
        </form>
      </section>
      <section className="card pad stack">
        <h2>Privacy and alerts</h2>
        <button className="soft" onClick={toggle}>
          Switch to {theme === 'dark' ? 'light' : 'dark'} mode
        </button>
        <form
          className="stack"
          key={me.updated_at}
          onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            void mutate(
              '/users/settings',
              Object.fromEntries(Object.keys(flags).map((k) => [k, f.has(k)])),
              'PUT',
              'Preferences saved',
            )
          }}
        >
          {Object.entries(flags).map(([k, label]) => (
            <label className="bar" key={k}>
              {label}
              <input type="checkbox" name={k} defaultChecked={!!me[k]} />
            </label>
          ))}
          <button className="soft">Save preferences</button>
        </form>
        {config.data?.push && (
          <div className="bar">
            <button className="link" onClick={() => enablePush(config.data?.push)}>
              Enable web push
            </button>
            <button onClick={() => mutate('/push', {}, 'DELETE', 'Push disabled')}>
              Disable on all devices
            </button>
          </div>
        )}
        {['blocks', 'restricted_users', 'muted_users', 'close_friends'].map((k) => (
          <details key={k}>
            <summary className="capitalize">
              {k.replaceAll('_', ' ')} ({prefs.data?.[k]?.length || 0})
            </summary>
            {prefs.data?.[k]?.map((u: Data) => (
              <Person u={u} key={u.id}>
                <button onClick={() => mutate('/users/' + u.id + '/' + k, {}, 'DELETE')}>Remove</button>
              </Person>
            ))}
          </details>
        ))}
      </section>
      <section className="card pad stack">
        <h2>Account security</h2>
        <div className="bar">
          <span>{me.email}</span>
          {me.email_verified ? (
            <Check />
          ) : (
            <button
              className="link"
              onClick={() => mutate('/auth/resend', {}, 'POST', 'Check your email')}
            >
              Verify email
            </button>
          )}
        </div>
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault()
            const f = e.currentTarget
            if (action === 'delete') {
              if (!otpSent) {
                setSendingOtp(true)
                const r = await mutate('/auth/delete/otp', {})
                setSendingOtp(false)
                if (r) {
                  setOtpSent(true)
                  toast.success('6-digit OTP sent to ' + me.email)
                }
                return
              }
              if (!confirm('Permanently delete your account, posts, and data? This cannot be undone.'))
                return
              const r = await mutate('/auth/delete/confirm', { otp: otpCode.trim() })
              if (r) {
                toast.success('Account permanently deleted')
                location.assign('/')
              }
              return
            }
            if (action === 'deactivate' && !confirm('Deactivate until your next sign-in?')) return
            const result = await mutate(
              '/auth/security/' + (setup ? 'enable' : action),
              Object.fromEntries(new FormData(f)),
            )
            if (!result) return
            if (result.uri) {
              show(result)
              return
            }
            if (action === 'deactivate') {
              location.assign('/')
              return
            }
            show(null)
            set('change')
            f.reset()
            toast.success('Security updated')
          }}
        >
          <select
            value={action}
            onChange={(e) => {
              set(e.target.value)
              show(null)
              setOtpSent(false)
              setOtpCode('')
            }}
          >
            <option value="change">Change password</option>
            <option value={me.two_factor ? 'disable' : 'setup'}>
              {me.two_factor ? 'Disable' : 'Set up'} two-factor authentication
            </option>
            <option value="deactivate">Deactivate account</option>
            <option value="delete">Delete account permanently (Email OTP)</option>
          </select>
          {action === 'delete' ? (
            <>
              <small>
                We will send a 6-digit OTP to <b>{me.email}</b> to confirm permanent deletion.
              </small>
              {otpSent && (
                <>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    pattern="\d{6}"
                    placeholder="Enter 6-digit OTP"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    required
                  />
                  <button
                    type="button"
                    className="link"
                    disabled={sendingOtp}
                    onClick={async () => {
                      setSendingOtp(true)
                      const r = await mutate('/auth/delete/otp', {})
                      setSendingOtp(false)
                      if (r) toast.success('OTP resent to ' + me.email)
                    }}
                  >
                    Resend OTP
                  </button>
                </>
              )}
              <button className="danger" disabled={sendingOtp}>
                {sendingOtp
                  ? 'Sending OTP…'
                  : otpSent
                    ? 'Confirm permanent deletion'
                    : 'Send OTP to email'}
              </button>
            </>
          ) : (
            <>
              <input
                type="password"
                name="current"
                placeholder="Current password"
                required
                autoComplete="current-password"
              />
              {action === 'change' && (
                <input
                  type="password"
                  name="password"
                  autoComplete="new-password"
                  minLength={10}
                  placeholder="New password"
                  required
                />
              )}
              {setup && (
                <>
                  <QRCodeSVG value={setup.uri} marginSize={3} />
                  <small>{setup.secret}</small>
                </>
              )}
              {(setup || !!me.two_factor) && (
                <input name="code" placeholder="Authenticator code" required />
              )}
              <button className="soft">{setup ? 'Confirm code' : 'Continue'}</button>
            </>
          )}
        </form>
        <h3>Signed-in devices</h3>
        {sessions.data?.map((d) => (
          <div className="bar" key={d.id}>
            <small>
              {d.agent} · {d.ip}
            </small>
            {me.sid === d.id ? (
              'Current'
            ) : (
              <button className="danger" onClick={() => mutate('/auth/sessions/' + d.id, {}, 'DELETE')}>
                Revoke
              </button>
            )}
          </div>
        ))}
      </section>
      <section className="card pad stack">
        <h3>Community guidelines</h3>
        <p>{prefs.data?.guidelines}</p>
      </section>
    </div>
  )
}
