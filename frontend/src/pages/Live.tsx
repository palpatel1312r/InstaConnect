import { useEffect, useState, useRef } from 'react'
import { Link, useParams, useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Heart, Send } from 'lucide-react'
import { Data, useData, mutate, socket, report } from '../services/api'
import { useApp } from '../context/app'
import { State, Avatar } from '../components/ui'
export function Live() {
  const { me, create } = useApp(),
    id = Number(useParams().id),
    go = useNavigate(),
    q = useData<Data>('/live/' + id, !!id),
    list = useData('/live', !id, 20000)
  const host = me.id === q.data?.user_id,
    video = useRef<HTMLVideoElement>(null),
    [viewers, set] = useState(0),
    [messages, append] = useState<Data[]>([]),
    [fail, error] = useState(''),
    [media, enable] = useState(false)
  useEffect(() => {
    if (!q.data || !video.current) return
    append([...q.data.comments].reverse())
    error('')
    const peers = new Map<string, RTCPeerConnection>(),
      ice = new Map<string, RTCIceCandidateInit[]>()
    let stream: MediaStream | undefined,
      closed = false
    const send = (to: string, payload: any) => socket.emit('signal', { to, payload })
    function peer(to: string) {
      if (peers.has(to)) return peers.get(to)!
      const pc = new RTCPeerConnection({ iceServers: q.data?.iceServers })
      peers.set(to, pc)
      pc.onicecandidate = (e) => {
        if (e.candidate) send(to, { ice: e.candidate })
      }
      pc.ontrack = (e) => {
        if (video.current) {
          video.current.srcObject = e.streams[0]
          void video.current.play().catch(() => enable(true))
        }
      }
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed')
          error('Connection failed. Check your network or TURN server.')
      }
      if (stream) for (const track of stream.getTracks()) pc.addTrack(track, stream)
      return pc
    }
    async function viewer(to: string) {
      // The host and viewer may join at the same time. Send one offer per socket.
      if (!host || !stream || peers.has(to) || closed) return
      const pc = peer(to)
      try {
        await pc.setLocalDescription(await pc.createOffer())
        if (peers.get(to) === pc) send(to, { sdp: pc.localDescription })
      } catch {
        if (peers.get(to) === pc) {
          leave(to)
          error('Could not start the video connection. Ask the viewer to rejoin.')
        }
      }
    }
    async function signal({ from, payload }: Data) {
      const pc = peer(from)
      try {
        if (payload.sdp) {
          await pc.setRemoteDescription(payload.sdp)
          for (const c of ice.get(from) || []) await pc.addIceCandidate(c)
          ice.delete(from)
          if (payload.sdp.type === 'offer') {
            await pc.setLocalDescription(await pc.createAnswer())
            send(from, { sdp: pc.localDescription })
          }
        }
        if (payload.ice) {
          if (pc.remoteDescription) await pc.addIceCandidate(payload.ice)
          else ice.set(from, [...(ice.get(from) || []), payload.ice])
        }
      } catch {
        error('Could not negotiate this video connection.')
      }
    }
    function leave(from: string) {
      peers.get(from)?.close()
      peers.delete(from)
      ice.delete(from)
    }
    function ended() {
      toast('Live session ended')
      go('/')
    }
    function chat(m: Data) {
      append((a) => [...a.slice(-99), m])
    }
    const join = () => {
      if (!closed && socket.connected && (!host || stream)) socket.emit('watch', id)
    }
    const reset = () => {
      for (const p of peers.keys()) leave(p)
      if (video.current && !host) video.current.srcObject = null
    }
    socket
      .on('viewer', viewer)
      .on('signal', signal)
      .on('left', leave)
      .on('viewers', set)
      .on('liveChat', chat)
      .on('ended', ended)
      .on('connect', join)
      .on('disconnect', reset)
    if (host && !navigator.mediaDevices) error('Use HTTPS or localhost for the camera.')
    else if (host)
      navigator.mediaDevices
        .getUserMedia({ audio: true, video: true })
        .then((s) => {
          if (closed) {
            s.getTracks().forEach((t) => t.stop())
            return
          }
          stream = s
          video.current!.srcObject = s
          join()
        })
        .catch(() => error('Allow camera and microphone access, then reload.'))
    else join()
    const interval = setInterval(() => {
      if (host && stream) socket.emit('heartbeat')
    }, 15000)
    return () => {
      closed = true
      clearInterval(interval)
      socket.emit('leave')
      socket
        .off('viewer', viewer)
        .off('signal', signal)
        .off('left', leave)
        .off('viewers', set)
        .off('liveChat', chat)
        .off('ended', ended)
        .off('connect', join)
        .off('disconnect', reset)
      reset()
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [q.data?.id, host, id])
  if (!id)
    return (
      <div className="stack">
        <div className="bar">
          <h1>Live now</h1>
          <button className="primary" onClick={() => create('Live')}>
            Go live
          </button>
        </div>
        {list.data?.length ? (
          list.data.map((l) => (
            <Link className="card pad row" key={l.id} to={'/live/' + l.id}>
              <Avatar u={l} />
              <b>{l.username}</b>
              {l.title}
            </Link>
          ))
        ) : (
          <State q={list} empty="Nobody is live right now." />
        )}
      </div>
    )
  if (!q.data) return <State q={q} />
  return (
    <div className="narrow stack">
      <div className="bar">
        <h2>{q.data.title}</h2>
        <span>{viewers} watching</span>
        {host || me.role ? (
          <button
            className="danger"
            onClick={async () => {
              await mutate('/live/' + id + '/end')
              go('/')
            }}
          >
            End live
          </button>
        ) : (
          <button onClick={() => report('live', id)}>Report</button>
        )}
      </div>
      <video className="broadcast" muted={host} autoPlay playsInline controls ref={video} />
      {media && (
        <button className="link" onClick={() => video.current?.play()}>
          Tap to play
        </button>
      )}
      {fail && <p className="danger">{fail}</p>}
      <div className="livechat">
        {[...messages].reverse().map((m, i) => (
          <div key={i}>
            <b>{m.username}</b> {m.body}{' '}
            {(host || me.role) && me.id !== m.user_id && (
              <button
                className="danger"
                onClick={() => mutate('/live/' + id + '/ban', { user_id: m.user_id })}
              >
                Remove
              </button>
            )}
          </div>
        ))}
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          socket.emit('liveChat', { body: new FormData(e.currentTarget).get('body') })
          e.currentTarget.reset()
        }}
      >
        <input name="body" placeholder="Say something…" required maxLength={500} />
        <button aria-label="Send">
          <Send />
        </button>
        <button
          type="button"
          aria-label="React"
          onClick={() => socket.emit('liveChat', { reaction: true, body: '❤️' })}
        >
          <Heart />
        </button>
      </form>
    </div>
  )
}
