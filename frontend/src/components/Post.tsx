import { useEffect, useRef, useState } from 'react'
import { Link, useParams, useNavigate } from 'react-router-dom'
import {
  Heart,
  Send,
  Bookmark,
  Ellipsis,
  MessageCircle,
  MapPin,
  Music2,
  Link as LinkIcon,
  Flag,
} from 'lucide-react'
import toast from 'react-hot-toast'
import {
  api,
  cache,
  message,
  useData,
  Data,
  profile,
  age,
  mutate,
  report,
  copy,
  confirmDelete,
  useList,
} from '../services/api'
import { useApp } from '../context/app'
import { Avatar, Caption, Carousel, Follow, Icon, Modal, More, Name, State, Video } from './ui'
function Comments({ p, onAdded }: { p: Data; onAdded?: (delta: number) => void }) {
  const { me } = useApp()
  const path = '/posts/' + p.id + '/comments'
  const [reply, set] = useState<Data | null>(null),
    [body, type] = useState(''),
    [offset, next] = useState(0)
  const key = path + '?offset=' + offset
  const q = useData(key),
    input = useRef<HTMLInputElement>(null)
  async function likeComment(c: Data) {
    const prev = cache.getQueryData<Data[]>([key])
    const wasLiked = !!c.liked
    cache.setQueryData<Data[]>([key], (list = []) =>
      list.map((x) =>
        x.id === c.id
          ? { ...x, liked: wasLiked ? 0 : 1, likes: Math.max(0, Number(x.likes || 0) + (wasLiked ? -1 : 1)) }
          : x,
      ),
    )
    try {
      await api.post('/posts/comments/' + c.id + '/like')
    } catch (e) {
      cache.setQueryData([key], prev)
      toast.error(message(e))
    }
  }
  return (
    <div className="stack">
      <div className="comments">
        {!q.data?.length ? (
          <State q={q} empty="Be the first to comment." />
        ) : (
          q.data.map((c) => (
            <div className={'row items-start ' + (c.parent_id ? 'ml-6' : '')} key={c.id}>
              <Avatar u={c} size={30} />
              <div className="flex-1 min-w-0">
                <Link to={profile(c)}>
                  <b>{c.username}</b>
                </Link>{' '}
                <Caption value={c.body} />
                <div className="muted row text-xs">
                  {age(c.created_at)}
                  <button
                    onClick={() => {
                      set(c)
                      input.current?.focus()
                    }}
                  >
                    Reply
                  </button>
                  <button onClick={() => report('comment', c.id)}>Report</button>
                </div>
              </div>
              <button
                className="row"
                aria-label="Like comment"
                onClick={() => void likeComment(c)}
              >
                <Heart size={16} fill={c.liked ? '#ef4969' : 'none'} />
                {c.likes || ''}
              </button>
            </div>
          ))
        )}
      </div>
      <div className="row">
        {offset > 0 && <button onClick={() => next(offset - 100)}>Previous</button>}
        {q.data?.length === 100 && <button onClick={() => next(offset + 100)}>Next</button>}
      </div>
      {reply && <button onClick={() => set(null)}>Replying to @{reply.username} ×</button>}
      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault()
          const text = body.trim()
          if (!text) return
          const parentId = reply?.id || null
          const tempId = -Date.now()
          const prev = cache.getQueryData<Data[]>([key])
          type('')
          set(null)
          onAdded?.(1)
          cache.setQueryData<Data[]>([key], (list = []) => [
            ...list,
            {
              id: tempId,
              post_id: p.id,
              user_id: me.id,
              username: me.username,
              avatar: me.avatar,
              body: text,
              parent_id: parentId,
              likes: 0,
              liked: 0,
              created_at: new Date().toISOString(),
            },
          ])
          try {
            await api.post(path, { body: text, ...(parentId ? { parent_id: parentId } : {}) })
            void cache.invalidateQueries({ queryKey: [key] })
          } catch (err) {
            cache.setQueryData([key], prev)
            onAdded?.(-1)
            type(text)
            toast.error(message(err))
          }
        }}
      >
        <input
          value={body}
          ref={input}
          placeholder="Write a comment…"
          maxLength={1600}
          onChange={(e) => type(e.target.value)}
          required
        />
        <button className="link" disabled={!body.trim()}>
          Post
        </button>
      </form>
    </div>
  )
}
export function Post({
  p,
  reel = false,
  detail = false,
}: {
  p: Data
  reel?: boolean
  detail?: boolean
}) {
  const { me, create } = useApp(),
    own = me.id === p.user_id,
    url = '/posts/' + p.id,
    link = '/post/' + p.id,
    navigate = useNavigate()
  const [dialog, set] = useState(''),
    [active, activate] = useState(false),
    [liked, setLiked] = useState(!!p.liked),
    [likeCount, setLikeCount] = useState(Number(p.likes || 0)),
    [saved, setSaved] = useState(!!p.saved),
    [commentCount, setCommentCount] = useState(Number(p.comments || 0))
  useEffect(() => {
    setLiked(!!p.liked)
    setLikeCount(Number(p.likes || 0))
    setSaved(!!p.saved)
    setCommentCount(Number(p.comments || 0))
  }, [p.id, p.liked, p.likes, p.saved, p.comments])
  const el = useRef<HTMLElement>(null),
    seen = useRef(false)
  const inbox = useData('/messages/conversations', dialog === 'Share')
  useEffect(() => {
    const ob = new IntersectionObserver(
      ([entry]) => {
        activate(entry.isIntersecting)
        if (entry.isIntersecting && !seen.current) {
          seen.current = true
          void api.post(url + '/view').catch(() => {})
        }
      },
      { threshold: 0.45 },
    )
    ob.observe(el.current!)
    return () => ob.disconnect()
  }, [url])
  const action = (a: string, data = {}, note?: string) => mutate(url + '/' + a, data, 'POST', note)
  async function toggleLike() {
    const next = !liked
    setLiked(next)
    setLikeCount((n) => Math.max(0, n + (next ? 1 : -1)))
    try {
      await api.post(url + '/like')
    } catch (e) {
      setLiked(!next)
      setLikeCount((n) => Math.max(0, n + (next ? -1 : 1)))
      toast.error(message(e))
    }
  }
  async function toggleSave() {
    const next = !saved
    setSaved(next)
    try {
      await api.post(url + '/save')
    } catch (e) {
      setSaved(!next)
      toast.error(message(e))
    }
  }
  const header = (
    <div className="row">
      <Link to={profile(p)}>
        <Avatar u={p} />
      </Link>
      <div className="flex-1">
        <div className="row">
          <Link to={profile(p)}>
            <Name u={p} />
          </Link>
          {!reel && <small>· {age(p.publish_at)}</small>}
        </div>
        {p.location && (
          <Link className="text-xs" to={'/explore?q=' + encodeURIComponent(p.location)}>
            {p.location}
          </Link>
        )}
      </div>
      {reel && !own && <Follow u={{ ...p, id: p.user_id }} />}
      {!reel && (
        <Icon label="Post options" onClick={() => set('Options')}>
          <Ellipsis />
        </Icon>
      )}
    </div>
  )
  const actions = (
    <div className={'actions ' + (reel ? 'vertical' : 'row')}>
      <Icon label={liked ? 'Unlike' : 'Like'} onClick={() => void toggleLike()}>
        <Heart fill={liked ? '#f04e67' : 'none'} color={liked ? '#f04e67' : undefined} />
        {likeCount || ''}
      </Icon>
      <Icon label="Comments" onClick={() => set('Comments')}>
        <MessageCircle />
        {commentCount || ''}
      </Icon>
      <Icon label="Share" onClick={() => set('Share')}>
        <Send />
      </Icon>
      <span className="flex-1" />
      <Icon label={saved ? 'Unsave' : 'Save'} onClick={() => void toggleSave()}>
        <Bookmark fill={saved ? 'currentColor' : 'none'} />
      </Icon>
      {reel && (
        <Icon label="Options" onClick={() => set('Options')}>
          <Ellipsis />
        </Icon>
      )}
    </div>
  )
  const caption = (
    <div className="caption">
      {!!p.branded && <small>Paid partnership</small>}
      {!reel && (
        <Link className="mr-2" to={profile(p)}>
          <Name u={p} />
        </Link>
      )}
      <Caption value={p.caption} />
      {p.tags && (
        <div>
          <Caption value={p.tags} />
        </div>
      )}
      {p.remix_id && (
        <Link className="link block" to={'/post/' + p.remix_id}>
          View original
        </Link>
      )}
      {p.audio && (
        <span className="row mt-2 text-xs">
          <Music2 size={15} />
          {p.audio} · {p.views} views
        </span>
      )}
      {p.my_tag === 'invited' && (
        <button className="link" onClick={() => action('collaborate')}>
          Accept collaboration
        </button>
      )}
    </div>
  )
  return (
    <article className={reel ? 'reel' : 'post card'} ref={el}>
      {reel ? (
        <>
          <Video
            active={active}
            reel
            m={p.media[0]}
            onDoubleTap={() => {
              if (!liked) void toggleLike()
            }}
          />
          <div className="overlay">
            {header}
            {caption}
          </div>
          {actions}
        </>
      ) : (
        <>
          <div className="posthead">{header}</div>
          <Carousel p={p} active={active} />
          <div className="postbody">
            {actions}
            {caption}
            {detail ? (
              <Comments p={p} onAdded={(d) => setCommentCount((n) => Math.max(0, n + d))} />
            ) : (
              <button className="muted mt-2 text-sm" onClick={() => set('Comments')}>
                {commentCount
                  ? 'View ' + commentCount + ' comment' + (commentCount === 1 ? '' : 's')
                  : 'Add a comment…'}
              </button>
            )}
          </div>
        </>
      )}
      {dialog && (
        <Modal title={dialog} close={() => set('')}>
          {dialog === 'Comments' ? (
            <Comments p={p} onAdded={(d) => setCommentCount((n) => Math.max(0, n + d))} />
          ) : dialog === 'Share' ? (
            <div className="stack">
              <button
                className="soft"
                onClick={() => {
                  void copy(link)
                  void action('share')
                }}
              >
                <LinkIcon size={16} />
                Copy link
              </button>
              {inbox.data
                ?.filter((c) => c.approved)
                .map((c) => (
                  <button
                    className="bar"
                    key={c.id}
                    onClick={async () => {
                      if (await mutate('/messages/' + c.id, { post_id: p.id }, 'POST', 'Sent')) {
                        set('')
                        void action('share')
                      }
                    }}
                  >
                    {c.title || c.people.find((u: Data) => u.id !== me.id)?.username}
                    <Send size={18} />
                  </button>
                ))}
              <Link className="link" to="/messages">
                Open inbox
              </Link>
            </div>
          ) : dialog === 'Edit post' ? (
            <form
              className="stack"
              onSubmit={async (e) => {
                e.preventDefault()
                if (await mutate(url, Object.fromEntries(new FormData(e.currentTarget)), 'PUT')) set('')
              }}
            >
              <textarea name="caption" defaultValue={p.caption} />
              <input name="location" defaultValue={p.location} />
              <button className="primary">Save changes</button>
            </form>
          ) : (
            <div className="options">
              {(own || p.my_tag === 'collab') && (
                <button onClick={() => set('Edit post')}>Edit post</button>
              )}
              {own ? (
                <>
                  <button
                    onClick={() => {
                      void action('pin')
                      set('')
                    }}
                  >
                    {p.pinned ? 'Unpin' : 'Pin to profile'}
                  </button>
                  <Link to="/insights">View insights</Link>
                  <button
                    className="danger"
                    onClick={async () => {
                      if (
                        confirmDelete() &&
                        (await mutate(url, {}, 'DELETE', 'Moved to recently deleted'))
                      ) {
                        set('')
                        if (detail) navigate('/')
                      }
                    }}
                  >
                    Delete
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={() => {
                      void action('hide')
                      set('')
                      if (detail) navigate('/')
                    }}
                  >
                    Hide from feed
                  </button>
                  <button
                    onClick={() => {
                      void report(p.is_reel ? 'reel' : 'post', p.id)
                      set('')
                    }}
                  >
                    Report
                  </button>
                </>
              )}
              <button
                onClick={() => {
                  const name = prompt('Collection name')
                  if (name) void action('collect', { name }, 'Saved to ' + name)
                  set('')
                }}
              >
                Save to collection
              </button>
              <button
                onClick={() => {
                  create('Reel', p.id)
                  set('')
                }}
              >
                Create a remix response
              </button>
              <button onClick={() => copy(link)}>Copy link</button>
            </div>
          )}
        </Modal>
      )}
    </article>
  )
}
export function Detail() {
  const q = useData<Data>('/posts/' + useParams().id)
  return <div className="narrow">{q.data ? <Post p={q.data} detail /> : <State q={q} />}</div>
}
export function Reels() {
  const q = useList('/reels/feed'),
    data = q.data?.pages.flat() || []
  const { create } = useApp()
  return (
    <div className="reels">
      {!data.length && (
        <div className="reels-state">
          <State q={q} empty="No reels yet." />
          {!q.isLoading && !q.error && (
            <button className="primary mx-auto" onClick={() => create('Reel')}>
              Create reel
            </button>
          )}
        </div>
      )}
      {data.map((p) => (
        <Post key={p.id} p={p} reel />
      ))}
      <More query={q} />
    </div>
  )
}
