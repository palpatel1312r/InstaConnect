import { useState, useEffect, useRef } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ChevronLeft,
  ChevronRight,
  X,
  Heart,
  Plus,
  Ellipsis,
  Pause,
  Play,
  Send,
  Radio,
  ArrowUpRight,
  Search,
} from 'lucide-react'
import {
  Data,
  media,
  profile,
  mutate,
  api,
  report,
  useList,
  useData,
  confirmDelete,
} from '../services/api'
import { useApp } from '../context/app'
import { Avatar, Name, Modal, More, Person, State, Icon, Grid } from '../components/ui'
import { Post } from '../components/Post'
export function Home() {
  const { me, create } = useApp(),
    [mode, set] = useState('personal')
  const stories = useData('/stories/feed'),
    lives = useData('/live', true, 30000),
    suggest = useData('/users/directory?suggest=1'),
    topics = useData<Data>('/posts/discover')
  const posts = useList('/posts/feed?mode=' + mode),
    items = posts.data?.pages.flat() || []
  const mine = stories.data?.find((s) => s.user_id === me.id)
  const unique =
    stories.data?.filter(
      (s, i, a) => s.user_id !== me.id && a.findIndex((x) => x.user_id === s.user_id) === i,
    ) || []
  return (
    <div className="home">
      <div className="column">
        <section className="stories">
          <div className="relative">
            {mine ? (
              <Link to={'/story/' + mine.id}>
                <div className="ring">
                  <Avatar u={me} size={60} />
                </div>
                Your story
              </Link>
            ) : (
              <button onClick={() => create('Story')}>
                <div className="ring mine">
                  <Avatar u={me} size={60} />
                </div>
                Your story
              </button>
            )}
            <button aria-label="Add story" className="addstory" onClick={() => create('Story')}>
              <Plus size={16} />
            </button>
          </div>
          {lives.data?.map((s) => (
            <Link key={'l' + s.id} to={'/live/' + s.id}>
              <div className="ring">
                <Avatar u={s} size={60} />
              </div>
              <b className="danger">LIVE</b>
            </Link>
          ))}
          {unique.map((s) => (
            <Link key={s.id} to={'/story/' + s.id}>
              <div className={'ring ' + (s.viewed ? 'seen' : '')}>
                <Avatar u={s} size={60} />
              </div>
              {s.username}
            </Link>
          ))}
        </section>
        <div className="bar feedtitle">
          <h1>Feed</h1>
          <div className="tabs">
            {[
              ['personal', 'For you'],
              ['following', 'Following'],
              ['latest', 'Latest'],
            ].map(([v, t]) => (
              <button className={mode === v ? 'selected' : ''} key={v} onClick={() => set(v)}>
                {t}
              </button>
            ))}
          </div>
        </div>
        {items.length ? (
          items.map((p) => <Post key={p.id} p={p} />)
        ) : (
          <div className="card p-8 center">
            <State q={posts} empty="Your feed is waiting for its first post." />
            <Link className="link" to="/explore">
              Explore people and posts
            </Link>
          </div>
        )}
        <More query={posts} />
      </div>
      <aside className="suggest">
        <Person u={me}>
          <Link className="link" to={profile(me)}>
            Profile
          </Link>
        </Person>
        <div className="bar">
          <h3>Suggested for you</h3>
          <Link className="link text-xs" to="/explore">
            See all
          </Link>
        </div>
        {suggest.data?.length ? (
          suggest.data.slice(0, 5).map((u) => <Person u={u} key={u.id} />)
        ) : (
          <p className="muted">You’re all caught up.</p>
        )}
        {!!topics.data?.trends.length && (
          <div className="trend card">
            <h3>Trending now</h3>
            {topics.data.trends.slice(0, 4).map((h: Data) => (
              <Link className="bar" key={h.name} to={'/explore?q=%23' + h.name}>
                <b>#{h.name}</b>
                <ArrowUpRight size={16} />
              </Link>
            ))}
          </div>
        )}
        <Link to="/settings" className="muted text-xs">
          Privacy · Community guidelines
        </Link>
      </aside>
    </div>
  )
}
export function Story() {
  const { id } = useParams(),
    { me } = useApp(),
    go = useNavigate(),
    [dialog, set] = useState(''),
    [pause, stop] = useState(false),
    [progress, tick] = useState(0)
  const path = '/stories/' + id,
    q = useData<Data>(path),
    st = q.data,
    feed = useData('/stories/feed'),
    list = feed.data || [],
    index = list.findIndex((x) => x.id === Number(id)),
    views = useData(path + '/views', dialog === 'Views')
  const own = st?.user_id === me.id,
    x = useRef(0),
    vid = useRef<HTMLVideoElement>(null)
  const video = st?.file.endsWith('.mp4'),
    paused = pause || !!dialog
  function move(dir: number) {
    const target = index >= 0 ? list[index + dir] : null
    if (target) go('/story/' + target.id, { replace: true })
    else go('/')
  }
  useEffect(() => {
    tick(0)
    set('')
    stop(false)
    void api.post(path + '/view').catch(() => {})
  }, [id])
  useEffect(() => {
    if (vid.current) {
      if (paused) vid.current.pause()
      else void vid.current.play().catch(() => {})
    }
    if (!st || paused || video) return
    const timer = setInterval(() => tick((x) => x + 1), 80)
    return () => clearInterval(timer)
  }, [paused, st, video])
  useEffect(() => {
    if (progress >= 100) move(1)
  }, [progress])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (dialog) return
      if (e.key === 'ArrowRight') move(1)
      if (e.key === 'ArrowLeft') move(-1)
      if (e.key === 'Escape') go('/')
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  if (!st) return <State q={q} />
  return (
    <div
      className="viewer"
      onTouchStart={(e) => (x.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        const d = x.current - e.changedTouches[0].clientX
        if (Math.abs(d) > 50) move(Math.sign(d))
      }}
    >
      {video ? (
        <video
          key={id}
          src={media(st.file)}
          ref={vid}
          muted
          autoPlay
          playsInline
          onEnded={() => move(1)}
          onTimeUpdate={(e) => tick((e.currentTarget.currentTime / e.currentTarget.duration) * 100)}
        />
      ) : (
        <img src={media(st.file)} alt={st.caption} />
      )}
      <div className="storytop">
        <progress value={progress || 0} max={100} />
        <div className="row">
          <Avatar u={st} />
          <Link className="flex-1" to={profile(st)}>
            {st.username}
          </Link>
          <Icon label="Pause or play" onClick={() => stop(!pause)}>
            {paused ? <Play /> : <Pause />}
          </Icon>
          <Icon label="Story options" onClick={() => set('Options')}>
            <Ellipsis />
          </Icon>
          <Icon label="Exit story" onClick={() => go('/')}>
            <X />
          </Icon>
        </div>
      </div>
      <button className="prev" aria-label="Previous" onClick={() => move(-1)}>
        <ChevronLeft />
      </button>
      <button className="next" aria-label="Next" onClick={() => move(1)}>
        <ChevronRight />
      </button>
      <div className="storybottom">
        <p>{st.caption}</p>
        {own ? (
          <button onClick={() => set('Views')}>Viewers</button>
        ) : (
          <form
            className="row"
            onSubmit={async (e) => {
              e.preventDefault()
              const f = e.currentTarget
              if (
                await mutate(
                  path + '/reply',
                  { body: new FormData(f).get('body') },
                  'POST',
                  'Reply sent',
                )
              ) {
                f.reset()
                stop(false)
              }
            }}
          >
            <input name="body" required onFocus={() => stop(true)} placeholder="Send a reply…" />
            <button aria-label="Send">
              <Send />
            </button>
            <Icon
              label="React"
              onClick={() => mutate(path + '/react', { reaction: '❤️' }, 'POST', 'Reaction sent')}
            >
              <Heart />
            </Icon>
          </form>
        )}
      </div>
      {dialog && (
        <Modal title={dialog} close={() => set('')}>
          <div className="options">
            {dialog === 'Views' ? (
              views.data?.length ? (
                views.data.map((u) => (
                  <div className="row" key={u.username}>
                    <Avatar u={u} />
                    {u.username} {u.reaction}
                  </div>
                ))
              ) : (
                <State q={views} empty="No views yet" />
              )
            ) : own ? (
              <>
                <button
                  onClick={() => {
                    const name = prompt('Highlight name')
                    if (name) void mutate(path + '/highlight', { name }, 'POST', 'Added to highlights')
                    set('')
                  }}
                >
                  Add to highlights
                </button>
                <button
                  onClick={async () => {
                    if (confirmDelete() && (await mutate(path, {}, 'DELETE'))) go('/')
                  }}
                >
                  Delete story
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => {
                    void mutate('/users/' + st.user_id + '/muted_users', { stories_only: true })
                    go('/')
                  }}
                >
                  Mute stories
                </button>
                <button onClick={() => report('story', st.id)}>Report</button>
              </>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}
export function Explore() {
  const [params, set] = useSearchParams(),
    q = params.get('q') || '',
    cat = params.get('category') || '',
    [tab, choose] = useState('Posts')
  const discover = useData<Data>('/posts/discover'),
    people = useData('/users/directory?q=' + encodeURIComponent(q.replace(/^@/, '')))
  function find(v: string) {
    set(v ? { q: v } : {})
    if (v) void mutate('/posts/search', { term: v })
    choose('Posts')
  }
  return (
    <div className="stack">
      <h1>Explore</h1>
      <form
        className="row"
        key={q}
        onSubmit={(e) => {
          e.preventDefault()
          find(String(new FormData(e.currentTarget).get('q')).trim())
        }}
      >
        <input
          name="q"
          type="search"
          defaultValue={q}
          placeholder="People, places, posts or #hashtags"
          maxLength={100}
        />
        <button className="primary" aria-label="Search">
          <Search size={20} />
        </button>
      </form>
      <div className="chips">
        <button className={!cat ? 'chosen' : ''} onClick={() => find('')}>
          All
        </button>
        {discover.data?.categories.map((c: Data) => (
          <button
            className={String(c.id) === cat ? 'chosen' : ''}
            key={c.id}
            onClick={() => {
              set({ category: String(c.id) })
              choose('Posts')
            }}
          >
            {c.name}
          </button>
        ))}
      </div>
      {!q && !cat && (
        <>
          <div className="chips">
            {discover.data?.trends.map((h: Data) => (
              <button className="link" key={h.name} onClick={() => find('#' + h.name)}>
                #{h.name}
              </button>
            ))}
          </div>
          {!!discover.data?.recent.length && (
            <div className="row flex-wrap">
              <small>Recent</small>
              {discover.data.recent.map((v: Data) => (
                <button key={v.term} onClick={() => find(v.term)}>
                  {v.term}
                </button>
              ))}
              <button className="link" onClick={() => mutate('/posts/search', {}, 'DELETE')}>
                Clear
              </button>
            </div>
          )}
        </>
      )}
      {people.data?.length && tab !== 'People' && !cat ? (
        <div className="peoplegrid">
          {people.data.slice(0, 3).map((u) => (
            <Person key={u.id} u={u} />
          ))}
        </div>
      ) : null}
      <div className="tabs">
        {['Posts', 'Reels', 'People'].map((t) => (
          <button key={t} className={tab === t ? 'selected' : ''} onClick={() => choose(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'People' ? (
        people.data?.length ? (
          people.data.map((u) => <Person key={u.id} u={u} />)
        ) : (
          <State q={people} />
        )
      ) : (
        <Grid
          path={
            '/' +
            tab.toLowerCase() +
            '/feed?mode=popular&q=' +
            encodeURIComponent(q) +
            (cat ? '&category=' + cat : '')
          }
        />
      )}
    </div>
  )
}
