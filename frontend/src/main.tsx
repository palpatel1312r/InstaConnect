import { useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BrowserRouter,
  Routes,
  Route,
  Link,
  NavLink,
  useLocation,
  Navigate,
  useNavigate,
} from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import {
  House,
  Compass,
  Clapperboard,
  MessageCircle,
  Heart,
  Bookmark,
  BarChart3,
  Radio,
  Plus,
  Sun,
  Moon,
  Settings as Gear,
  ShieldCheck,
  Search,
  X,
  Menu,
} from 'lucide-react'
import { Toaster } from 'react-hot-toast'
import '@fontsource-variable/manrope'
import { cache, Data, invalidate, refresh, profile, socket, useData } from './services/api'
import { AppContext, Kind, useApp } from './context/app'
import { Icon, Avatar, Name, Brand, Modal, State } from './components/ui'
import { Compose } from './components/Compose'
import { Detail, Reels } from './components/Post'
import { Auth } from './pages/Auth'
import { Home, Story, Explore } from './pages/Feed'
import { Inbox } from './pages/Inbox'
import { Live } from './pages/Live'
import { Profile, Activity, Settings, Insights, Library, logout } from './pages/Account'
import { Admin } from './pages/Admin'
import './styles.css'
function Layout() {
  const { me, create, toggle, theme } = useApp(),
    where = useLocation(),
    go = useNavigate(),
    [drawer, show] = useState(false),
    [alerts, open] = useState(false)
  const notifications = useData('/notifications'),
    chats = useData('/messages/conversations')
  const count = notifications.data?.filter((n) => !n.seen).length || 0,
    unread = chats.data?.reduce((a, c) => a + c.unread, 0) || 0
  useEffect(() => {
    open(false)
    show(false)
    window.scrollTo(0, 0)
  }, [where])
  useEffect(() => {
    function activity() {
      void invalidate('/notifications', '/users/requests', '/posts/feed', '/live')
    }
    function inbox() {
      void invalidate('/messages/')
    }
    async function renew() {
      try {
        await refresh()
        socket.disconnect().connect()
      } catch {
        cache.setQueryData(['/auth/me'], null)
      }
    }
    function reconnect(reason: string) {
      if (reason === 'io server disconnect') void renew()
    }
    socket.on('notification', activity).on('inbox', inbox).on('disconnect', reconnect)
    socket.connect()
    const timer = setInterval(renew, 12 * 60000)
    return () => {
      clearInterval(timer)
      socket.off('notification', activity).off('inbox', inbox).off('disconnect', reconnect)
      socket.disconnect()
    }
  }, [me.id])
  const links = [
    ['/', 'Home', House],
    ['/explore', 'Explore', Compass],
    ['/reels', 'Reels', Clapperboard],
    ['/messages', 'Messages', MessageCircle, unread],
    ['/notifications', 'Notifications', Heart, count],
    ['/library', 'Saved', Bookmark],
    ['/live', 'Live', Radio],
    ['/insights', 'Insights', BarChart3],
    ...(me.role ? [['/admin', 'Administration', ShieldCheck]] : []),
  ] as [string, string, typeof House, number?][]
  const nav = links.map(([url, name, Symbol, badge]) => (
    <NavLink end={url === '/'} key={url} to={url} title={name}>
      <Symbol />
      <span>{name}</span>
      {!!badge && <b className="badge">{badge}</b>}
    </NavLink>
  ))
  const full = /^\/(story\/|reels)/.test(where.pathname)
  return (
    <div className={'shell ' + (full ? 'full' : '')}>
      <aside className={'rail ' + (drawer ? 'opened' : '')}>
        <div className="bar">
          <Brand />
          {drawer && (
            <Icon label="Close menu" onClick={() => show(false)}>
              <X />
            </Icon>
          )}
        </div>
        <nav>{nav}</nav>
        <button
          className="primary"
          title="Create post"
          onClick={() => {
            show(false)
            create('Post')
          }}
        >
          <Plus />
          <span>Create post</span>
        </button>
        <footer>
          <button onClick={toggle} title="Switch theme">
            {theme === 'light' ? <Moon /> : <Sun />}
            <span>{theme === 'light' ? 'Dark' : 'Light'} mode</span>
          </button>
          <Link to="/settings" title="Settings">
            <Gear />
            <span>Settings</span>
          </Link>
          <Link to={profile(me)} title="Profile">
            <Avatar u={me} size={32} />
            <span className="truncate">{me.full_name}</span>
          </Link>
        </footer>
      </aside>
      {drawer && <button className="scrim" aria-label="Close menu" onClick={() => show(false)} />}
      <div className="workspace">
        <header className="top">
          <div className="bar">
            <div className="mobilebrand row">
              <Icon label="Menu" onClick={() => show(true)}>
                <Menu />
              </Icon>
              <Brand />
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                go('/explore?q=' + encodeURIComponent(String(new FormData(e.currentTarget).get('q'))))
              }}
              className="row search"
            >
              <Search size={18} />
              <input name="q" placeholder="Search InstaConnect" aria-label="Search" />
            </form>
            <div className="row">
              <span className="mobileonly">
                <Icon label="Create" onClick={() => create('Post')}>
                  <Plus />
                </Icon>
              </span>
              <Icon label="Notifications" onClick={() => open(!alerts)}>
                <Heart />
                {!!count && <i />}
              </Icon>
              <Link to={profile(me)}>
                <Avatar u={me} size={36} />
              </Link>
            </div>
            {alerts && (
              <div className="dropdown card pad">
                <Activity compact />
              </div>
            )}
          </div>
        </header>
        <motion.main
          initial={{ opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18 }}
          key={where.pathname}
          className="content"
        >
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/explore" element={<Explore />} />
            <Route path="/reels" element={<Reels />} />
            <Route path="/post/:id" element={<Detail />} />
            <Route path="/story/:id" element={<Story />} />
            <Route path="/u/:username" element={<Profile />} />
            <Route path="/library" element={<Library />} />
            <Route path="/messages/:id?" element={<Inbox />} />
            <Route path="/live/:id?" element={<Live />} />
            <Route path="/settings" element={<Settings />} />
            <Route
              path="/notifications"
              element={
                <div className="narrow card pad">
                  <Activity />
                </div>
              }
            />
            <Route path="/insights" element={<Insights />} />
            {!!me.role && <Route path="/admin" element={<Admin />} />}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </motion.main>
      </div>
      <nav className="bottom">
        <NavLink end to="/" title="Home" aria-label="Home">
          <House />
        </NavLink>
        <NavLink to="/reels" title="Reels" aria-label="Reels">
          <Clapperboard />
        </NavLink>
        <NavLink to="/messages" title="Messages" aria-label="Messages">
          <MessageCircle />
          {!!unread && <b className="badge">{unread}</b>}
        </NavLink>
        <NavLink to="/explore" title="Search" aria-label="Search">
          <Search />
        </NavLink>
        <NavLink to={profile(me)} title="Profile" aria-label="Profile">
          <Avatar u={me} size={28} />
        </NavLink>
      </nav>
      {full && (
        <Link to="/" className="exitfull" aria-label="Close viewer">
          <X />
        </Link>
      )}
    </div>
  )
}
function App() {
  const [theme, set] = useState(localStorage.getItem('theme') || 'light')
  const me = useData<Data>('/auth/me')
  const [compose, show] = useState<{ kind: Kind; source?: number }>()
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('theme', theme)
  }, [theme])
  if (me.isLoading)
    return (
      <div className="splash">
        <Brand />
        <div className="loading-box" role="status" aria-label="Loading">
          <span className="spinner" aria-hidden="true" />
        </div>
      </div>
    )
  if (me.error && (me.error as any)?.response?.status !== 401) return <State q={me} />
  if (!me.data || /^#(reset|verify)=/.test(location.hash)) return <Auth />
  return (
    <AppContext.Provider
      value={{
        me: me.data,
        theme,
        toggle: () => set(theme === 'dark' ? 'light' : 'dark'),
        create: (kind, source) => show({ kind, source }),
      }}
    >
      <Layout />
      {compose && (
        <Compose initial={compose.kind} source={compose.source} close={() => show(undefined)} />
      )}
    </AppContext.Provider>
  )
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={cache}>
    <BrowserRouter>
      <App />
      <Toaster position="bottom-center" />
    </BrowserRouter>
  </QueryClientProvider>,
)
