import { useEffect, useRef, useState, ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  BadgeCheck,
  ChevronLeft,
  ChevronRight,
  X,
  Film,
  Images,
  Play,
  Volume2,
  VolumeX,
  Heart,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { Data, media, mutate, profile, message, useList, api } from '../services/api'
import { useApp } from '../context/app'
export function Brand() {
  return (
    <Link className="brand" to="/">
      <img src="/icon.svg" alt="" width="38" />
      InstaConnect
    </Link>
  )
}
export function Avatar({ u, size = 42 }: { u: Data; size?: number }) {
  const style = { width: size, height: size, fontSize: size * 0.38 }
  return u.avatar ? (
    <img style={style} className="avatar" src={media(u.avatar)} alt={u.username} />
  ) : (
    <span className="avatar" style={style}>
      {u.username?.[0]?.toUpperCase() || '?'}
    </span>
  )
}
export function Name({ u }: { u: Data }) {
  return (
    <span className="name">
      {u.username}
      {!!u.verified && <BadgeCheck size={16} fill="#087fc7" stroke="white" />}
    </span>
  )
}
export function Icon({
  label,
  children,
  onClick,
  active = false,
}: {
  label: string
  children: ReactNode
  onClick?: () => void
  active?: boolean
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={'icon ' + (active ? 'active' : '')}
    >
      {children}
    </button>
  )
}
export function Modal({
  title,
  children,
  close,
  wide = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
      className={wide ? 'wide' : ''}
    >
      <article>
        <header className="bar">
          <h2>{title}</h2>
          <Icon label="Close" onClick={close}>
            <X />
          </Icon>
        </header>
        {children}
      </article>
    </dialog>
  )
}
export function State({ q, empty = 'Nothing here yet' }: { q: any; empty?: string }) {
  return q.isLoading ? (
    <div className="loading-box" role="status" aria-label="Loading">
      <span className="spinner" aria-hidden="true" />
    </div>
  ) : q.error ? (
    <div className="empty">
      {message(q.error)}{' '}
      <button className="link" onClick={() => q.refetch()}>
        Retry
      </button>
    </div>
  ) : (
    <div className="empty">{empty}</div>
  )
}
export function Follow({ u }: { u: Data }) {
  const { me } = useApp()
  const [following, setFollowing] = useState(!!u.following)
  const [requested, setRequested] = useState(!!u.requested)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setFollowing(!!u.following)
    setRequested(!!u.requested)
  }, [u.id, u.following, u.requested])
  const on = following || requested
  async function toggle() {
    if (busy) return
    const prevF = following
    const prevR = requested
    if (on) {
      setFollowing(false)
      setRequested(false)
    } else {
      if (u.private) setRequested(true)
      else setFollowing(true)
    }
    setBusy(true)
    try {
      await api.request({ url: '/users/' + u.id + '/follow', method: on ? 'DELETE' : 'POST' })
    } catch (e) {
      setFollowing(prevF)
      setRequested(prevR)
      toast.error(message(e))
    } finally {
      setBusy(false)
    }
  }
  return me.id === u.id ? null : (
    <button
      className={on ? 'soft small' : 'link small'}
      onClick={() => void toggle()}
    >
      {following ? 'Following' : requested ? 'Requested' : 'Follow'}
    </button>
  )
}
export function Person({ u, children }: { u: Data; children?: ReactNode }) {
  return (
    <div className="row person">
      <Link className="row flex-1 min-w-0" to={profile(u)}>
        <Avatar u={u} />
        <span className="truncate">
          <Name u={u} />
          <small>{u.full_name || u.kind}</small>
        </span>
      </Link>
      {children || <Follow u={u} />}
    </div>
  )
}
export function More({ query }: { query: any }) {
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!ref.current || !query.hasNextPage) return
    const ob = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting && !query.isFetching) query.fetchNextPage()
      },
      { rootMargin: '200px' },
    )
    ob.observe(ref.current)
    return () => ob.disconnect()
  }, [query.isFetching, query.hasNextPage])
  return query.hasNextPage ? (
    <button className="soft my-4" ref={ref} onClick={() => query.fetchNextPage()}>
      Load more
    </button>
  ) : null
}
export function Grid({ path, manage = false }: { path: string; manage?: boolean }) {
  const q = useList(path),
    items = q.data?.pages.flat() || []
  if (!items.length) return <State q={q} />
  return (
    <>
      <div className="gridposts">
        {items.map((p) => (
          <div className="tile" key={p.id}>
            <Link to={manage ? '#' : '/post/' + p.id} aria-label={p.caption || 'Open post'}>
              <img
                loading="lazy"
                alt={p.media[0].alt || ''}
                src={media(p.media[0].poster || p.media[0].file)}
              />
              {!!p.is_reel ? <Film /> : p.media.length > 1 ? <Images /> : null}
            </Link>
            {manage && (
              <div className="tilebar">
                <small>
                  {p.deleted_at
                    ? 'Deleted'
                    : p.draft
                      ? 'Draft'
                      : new Date(p.publish_at).toLocaleString()}
                </small>
                <button
                  onClick={() => mutate('/posts/' + p.id + (p.deleted_at ? '/restore' : '/publish'))}
                >
                  {p.deleted_at ? 'Restore' : 'Publish now'}
                </button>
                {!p.deleted_at && (
                  <button onClick={() => mutate('/posts/' + p.id, {}, 'DELETE')}>Delete</button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      <More query={q} />
    </>
  )
}
export function Video({
  m,
  active = true,
  reel = false,
  onDoubleTap,
}: {
  m: Data
  active?: boolean
  reel?: boolean
  onDoubleTap?: () => void
}) {
  const ref = useRef<HTMLVideoElement>(null),
    tapTimer = useRef<number>(),
    lastTap = useRef(0),
    [muted, setMuted] = useState(false),
    [paused, setPaused] = useState(true),
    [burst, setBurst] = useState(false)
  useEffect(() => {
    const v = ref.current!
    let h: any,
      dead = false
    if (!m.hls) v.src = media(m.file)
    else {
      const url = media(m.file.replace('.mp4', '_index.m3u8'))
      if (v.canPlayType('application/vnd.apple.mpegurl')) v.src = url
      else
        void import('hls.js').then(({ default: H }) => {
          if (dead) return
          if (H.isSupported()) {
            h = new H()
            h.loadSource(url)
            h.attachMedia(v)
          } else v.src = media(m.file)
        })
    }
    return () => {
      dead = true
      h?.destroy()
    }
  }, [m.file])
  useEffect(() => {
    const v = ref.current!
    if (active && reel) {
      v.muted = muted
      void v.play().catch(() => {
        v.muted = true
        setMuted(true)
        void v.play().catch(() => {})
      })
    } else v.pause()
  }, [active, reel, m.file])
  function handleTap() {
    if (!reel) return
    const now = Date.now()
    if (now - lastTap.current < 280) {
      clearTimeout(tapTimer.current)
      lastTap.current = 0
      onDoubleTap?.()
      setBurst(true)
      window.setTimeout(() => setBurst(false), 650)
      return
    }
    lastTap.current = now
    tapTimer.current = window.setTimeout(() => {
      const v = ref.current
      if (v) v.paused ? void v.play() : v.pause()
    }, 240)
  }
  return (
    <>
      <video
        ref={ref}
        playsInline
        muted={muted}
        poster={m.poster ? media(m.poster) : undefined}
        controls={!reel}
        loop={reel}
        onPause={() => setPaused(true)}
        onPlay={() => setPaused(false)}
        onClick={handleTap}
      />
      {reel && (
        <>
          <button
            className="sound"
            aria-label="Toggle sound"
            onClick={(e) => {
              e.stopPropagation()
              setMuted(!muted)
            }}
          >
            {muted ? <VolumeX size={22} /> : <Volume2 size={22} />}
          </button>
          {paused && <Play className="playicon" size={48} />}
          {burst && <Heart className="reelheart" size={78} fill="#f04e67" color="#f04e67" />}
        </>
      )}
    </>
  )
}
export function Carousel({ p, active }: { p: Data; active: boolean }) {
  const [i, set] = useState(0),
    x = useRef(0),
    m = p.media[i]
  return (
    <div
      className="carousel"
      onTouchStart={(e) => (x.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        const d = x.current - e.changedTouches[0].clientX
        if (Math.abs(d) > 50) set(Math.min(p.media.length - 1, Math.max(i + Math.sign(d), 0)))
      }}
    >
      {m.file.endsWith('.mp4') ? (
        <Video m={m} active={active} />
      ) : (
        <img alt={m.alt || p.caption || 'Post'} loading="lazy" src={media(m.file)} />
      )}
      {p.media.length > 1 && (
        <>
          <span className="position">
            {i + 1} / {p.media.length}
          </span>
          {i > 0 && (
            <button aria-label="Previous" className="prev" onClick={() => set(i - 1)}>
              <ChevronLeft />
            </button>
          )}
          {i + 1 < p.media.length && (
            <button aria-label="Next" className="next" onClick={() => set(i + 1)}>
              <ChevronRight />
            </button>
          )}
        </>
      )}
    </div>
  )
}
export function Caption({ value }: { value: string }) {
  return (
    <>
      {value.split(/([#@][\p{L}\p{M}\p{N}_]+)/gu).map((v, i) =>
        v.startsWith('#') ? (
          <Link key={i} className="link" to={'/explore?q=' + encodeURIComponent(v)}>
            {v}
          </Link>
        ) : v.startsWith('@') ? (
          <Link key={i} className="link" to={'/u/' + v.slice(1)}>
            {v}
          </Link>
        ) : (
          v
        ),
      )}
    </>
  )
}
