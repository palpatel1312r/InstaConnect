import { useState, useRef, useEffect } from 'react'
import { Link, useParams, useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Send,
  Paperclip,
  Ellipsis,
  Mic,
  Square,
  SquarePen,
  UsersRound,
  Plus,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { Data, useData, media, mutate, socket, age, profile, message } from '../services/api'
import { useApp } from '../context/app'
import { Avatar, Modal, Icon, State, Person } from '../components/ui'
export function Inbox() {
  const { me } = useApp(),
    go = useNavigate(),
    id = Number(useParams().id),
    list = useData('/messages/conversations', true, 25000),
    c = list.data?.find((x) => x.id === id)
  const [modal, open] = useState(''),
    [search, find] = useState(''),
    [term, lookup] = useState(''),
    [selected, select] = useState<number[]>([]),
    [group, title] = useState(''),
    [before, older] = useState<number>()
  const people = useData(
    '/users/directory?q=' + encodeURIComponent(term),
    modal === 'New conversation' || modal === 'Members',
  )
  const msgs = useData('/messages/' + id + (before ? '?before=' + before : ''), !!c?.approved, 20000)
  const [body, type] = useState(''),
    [file, attach] = useState<File>(),
    [record, setRecord] = useState(false),
    [reply, setReply] = useState<Data>(),
    [item, choose] = useState<Data>(),
    [busy, lock] = useState(false)
  const [typing, show] = useState(false),
    [online, setOnline] = useState<number[]>([])
  const recorder = useRef<MediaRecorder>(),
    end = useRef<HTMLDivElement>(null),
    last = useRef(0)
  const other = (x: Data) => x.people.find((p: Data) => p.id !== me.id) || {}
  const label = (x: Data) => x.title || other(x).username || 'Member'
  useEffect(() => {
    type('')
    attach(undefined)
    setReply(undefined)
    older(undefined)
    show(false)
    setOnline([])
    let timeout: number
    const tick = (v: Data) => {
      if (v.id === id) {
        show(true)
        clearTimeout(timeout)
        timeout = window.setTimeout(() => show(false), 1700)
      }
    }
    const status = (v: Data) => {
      if (v.id === id) setOnline(v.online)
    }
    const presence = () => {
      if (c?.approved) socket.emit('presence', id)
    }
    socket.on('typing', tick)
    socket.on('online', status)
    presence()
    const timer = setInterval(presence, 12000)
    return () => {
      clearInterval(timer)
      clearTimeout(timeout)
      socket.off('typing', tick)
      socket.off('online', status)
      if (recorder.current?.state === 'recording') {
        recorder.current.onstop = null
        recorder.current.stop()
        recorder.current.stream.getTracks().forEach((t) => t.stop())
        setRecord(false)
      }
    }
  }, [id, c?.approved])
  useEffect(() => {
    if (!before) end.current?.scrollIntoView({ block: 'nearest' })
  }, [msgs.data?.length, id, before])
  async function voice() {
    if (record) {
      recorder.current?.stop()
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true }),
        rec = (recorder.current = new MediaRecorder(stream)),
        chunks: Blob[] = []
      rec.ondataavailable = (e) => chunks.push(e.data)
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop())
        setRecord(false)
        attach(new File(chunks, 'voice.webm', { type: rec.mimeType || 'audio/webm' }))
      }
      rec.start()
      setRecord(true)
      setTimeout(() => {
        if (rec.state === 'recording') rec.stop()
      }, 120000)
    } catch (e) {
      toast.error(message(e))
    }
  }
  async function send() {
    const f = new FormData()
    f.set('body', body)
    if (file) f.set('files', file)
    if (reply) f.set('reply_id', String(reply.id))
    lock(true)
    if (await mutate('/messages/' + id, file ? f : Object.fromEntries(f))) {
      type('')
      attach(undefined)
      setReply(undefined)
      older(undefined)
    }
    lock(false)
  }
  const edit = (a: string, uid?: number) =>
    mutate('/messages/conversations/' + id + '/' + a, { user_id: uid })
  const action = async (a: string, data = {}) => {
    if (await mutate('/messages/item/' + item?.id + '/' + a, data)) open('')
  }
  const notes = useData('/stories/notes')
  return (
    <div className={'chat card ' + (id ? 'chatting' : '')}>
      <aside className="stack">
        <div className="bar">
          <h2>Messages</h2>
          <Icon
            label="New conversation"
            onClick={() => {
              open('New conversation')
              select([])
              title('')
              lookup('')
            }}
          >
            <SquarePen />
          </Icon>
        </div>
        <div className="chips">
          <button
            onClick={() => {
              const body = prompt('Leave a note for 24 hours')
              if (body) void mutate('/stories/notes', { body })
            }}
          >
            + Note
          </button>
          {notes.data?.map((n) => (
            <Link key={n.user_id} to={profile(n)}>
              {n.username} · {n.body}
            </Link>
          ))}
        </div>
        <input
          placeholder="Search conversations"
          value={search}
          onChange={(e) => find(e.target.value)}
        />
        {list.data?.length ? (
          list.data
            .filter((x) => label(x).toLowerCase().includes(search.toLowerCase()))
            .map((x) => (
              <Link
                key={x.id}
                className={'row chatlink ' + (id === x.id ? 'selected' : '')}
                to={'/messages/' + x.id}
              >
                {x.title ? <UsersRound /> : <Avatar u={other(x)} />}
                <div className="flex-1 min-w-0 truncate">
                  <b>{label(x)}</b>
                  <small>{!x.approved ? 'Message request' : age(x.updated_at)}</small>
                </div>
                {!!x.unread && <b className="badge">{x.unread}</b>}
              </Link>
            ))
        ) : (
          <State q={list} empty="Start a new conversation" />
        )}
      </aside>
      <section>
        {!c ? (
          <div className="empty">
            {id ? <Link to="/messages">Back to inbox</Link> : 'Choose a conversation'}
          </div>
        ) : (
          <>
            <div className="bar chathead">
              <Link to="/messages" aria-label="Back to inbox">
                <ArrowLeft />
              </Link>
              <div className="flex-1">
                <b>{label(c)}</b>
                <small>
                  {typing ? 'Typing…' : online.filter((x) => x !== me.id).length ? 'Online' : 'Offline'}
                </small>
              </div>
              <Icon label="Members" onClick={() => open('Members')}>
                <UsersRound />
              </Icon>
            </div>
            {!c.approved ? (
              <div className="empty">
                <button className="primary mx-auto" onClick={() => edit('accept')}>
                  Accept message request
                </button>
                <button
                  className="danger mt-4"
                  onClick={async () => {
                    await mutate('/users/' + other(c).id + '/blocks')
                    go('/messages')
                  }}
                >
                  Block sender
                </button>
              </div>
            ) : (
              <>
                <div className="bubbles">
                  {before && (
                    <button className="link" onClick={() => older(undefined)}>
                      Latest
                    </button>
                  )}
                  {msgs.data?.length === 80 && (
                    <button className="link" onClick={() => older(msgs.data?.[0].id)}>
                      Older messages
                    </button>
                  )}
                  {msgs.data?.map((m) => (
                    <div key={m.id} className={'bubble ' + (m.user_id === me.id ? 'out' : '')}>
                      <div className="bar">
                        <b>{m.username}</b>
                        <Icon
                          label="Message actions"
                          onClick={() => {
                            choose(m)
                            open('Message')
                          }}
                        >
                          <Ellipsis size={16} />
                        </Icon>
                      </div>
                      {m.reply_id && (
                        <blockquote>
                          {msgs.data?.find((v) => v.id === m.reply_id)?.body || 'Earlier message'}
                        </blockquote>
                      )}
                      {m.file &&
                        (m.file.endsWith('.mp4') ? (
                          <video src={media(m.file)} controls />
                        ) : m.file.endsWith('.m4a') ? (
                          <audio controls src={media(m.file)} />
                        ) : (
                          <img src={media(m.file)} loading="lazy" alt="Attachment" />
                        ))}
                      {m.post_id && (
                        <Link className="link" to={'/post/' + m.post_id}>
                          Open shared post ↗
                        </Link>
                      )}
                      {m.story_id && (
                        <Link className="link" to={'/story/' + m.story_id}>
                          Story reply ↗
                        </Link>
                      )}
                      <p>{m.body}</p>
                      <small>
                        {m.reactions} {age(m.created_at)}{' '}
                        {m.user_id === me.id &&
                        c.people.some((u: Data) => u.id !== me.id && u.last_read >= m.id)
                          ? '· Seen'
                          : ''}
                      </small>
                    </div>
                  ))}
                  <div ref={end} />
                </div>
                {(file || reply) && (
                  <button
                    className="soft"
                    onClick={() => {
                      attach(undefined)
                      setReply(undefined)
                    }}
                  >
                    {file?.name || 'Reply to ' + reply?.username} ×
                  </button>
                )}
                <form
                  className="row sendbox"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void send()
                  }}
                >
                  <label className="icon">
                    <Paperclip size={19} />
                    <input
                      type="file"
                      className="sr-only"
                      accept="image/*,video/*,audio/*"
                      onChange={(e) => {
                        attach(e.target.files?.[0])
                        e.target.value = ''
                      }}
                    />
                  </label>
                  <Icon label={record ? 'Stop recording' : 'Record voice'} onClick={voice}>
                    {record ? <Square className="danger" /> : <Mic size={20} />}
                  </Icon>
                  <input
                    placeholder="Message…"
                    value={body}
                    maxLength={4000}
                    onChange={(e) => {
                      type(e.target.value)
                      if (Date.now() - last.current > 800) {
                        socket.emit('typing', id)
                        last.current = Date.now()
                      }
                    }}
                  />
                  <button
                    className="link"
                    aria-label="Send message"
                    disabled={record || busy || (!body.trim() && !file)}
                  >
                    <Send />
                  </button>
                </form>
              </>
            )}
          </>
        )}
      </section>
      {modal && (
        <Modal title={modal} close={() => open('')}>
          <div className="stack">
            {modal === 'New conversation' && (
              <>
                <input placeholder="Find people" value={term} onChange={(e) => lookup(e.target.value)} />
                {people.data?.map((u) => (
                  <label className="row" key={u.id}>
                    <input
                      type="checkbox"
                      checked={selected.includes(u.id)}
                      onChange={() =>
                        select(
                          selected.includes(u.id)
                            ? selected.filter((i) => i !== u.id)
                            : [...selected, u.id],
                        )
                      }
                    />
                    <Avatar u={u} />
                    {u.username}
                  </label>
                ))}
                {selected.length > 1 && (
                  <input
                    placeholder="Group name"
                    value={group}
                    onChange={(e) => title(e.target.value)}
                  />
                )}
                <button
                  className="primary"
                  disabled={!selected.length || (selected.length > 1 && !group.trim())}
                  onClick={async () => {
                    const x = await mutate('/messages/conversations', {
                      members: selected,
                      title: selected.length > 1 ? group : '',
                    })
                    if (x) {
                      open('')
                      go('/messages/' + x.id)
                    }
                  }}
                >
                  Start chat
                </button>
              </>
            )}
            {modal === 'Members' && c && (
              <>
                {c.people.map((u: Data) => (
                  <div className="row flex-wrap" key={u.id}>
                    <Link to={profile(u)}>{u.username}</Link>
                    {!!u.is_admin && <small>Admin</small>}
                    {!!c.is_admin && me.id !== u.id && (
                      <>
                        <button className="danger" onClick={() => edit('remove', u.id)}>
                          Remove
                        </button>
                        {!u.is_admin && <button onClick={() => edit('admin', u.id)}>Make admin</button>}
                      </>
                    )}
                  </div>
                ))}
                {!!c.is_admin && (
                  <>
                    <input
                      placeholder="Add people"
                      value={term}
                      onChange={(e) => lookup(e.target.value)}
                    />
                    {people.data
                      ?.filter((u) => !c.people.some((v: Data) => v.id === u.id))
                      .map((u) => (
                        <button key={u.id} onClick={() => edit('add', u.id)}>
                          Add {u.username}
                        </button>
                      ))}
                  </>
                )}
                {!!c.title && (
                  <button
                    className="danger"
                    onClick={async () => {
                      await edit('leave')
                      open('')
                      go('/messages')
                    }}
                  >
                    Leave group
                  </button>
                )}
              </>
            )}
            {modal === 'Message' && (
              <>
                <div className="bar">
                  {['❤️', '👍', '😂', '👏'].map((v) => (
                    <button key={v} onClick={() => action('react', { reaction: v })}>
                      {v}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => {
                    setReply(item)
                    open('')
                  }}
                >
                  Reply
                </button>
                <button onClick={() => open('Forward')}>Forward</button>
                <button onClick={() => action('delete')}>Delete for me</button>
                {item?.user_id === me.id && (
                  <button className="danger" onClick={() => action('unsend')}>
                    Unsend
                  </button>
                )}
              </>
            )}
            {modal === 'Forward' &&
              list.data
                ?.filter((x) => x.approved)
                .map((x) => (
                  <button key={x.id} onClick={() => action('forward', { to: x.id })}>
                    {label(x)}
                  </button>
                ))}
          </div>
        </Modal>
      )}
    </div>
  )
}
