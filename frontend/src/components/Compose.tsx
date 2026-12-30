import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ImagePlus, Video as Camera } from 'lucide-react'
import { Kind } from '../context/app'
import { Data, mutate, useData } from '../services/api'
import { Modal } from './ui'
export function Compose({
  initial,
  close,
  source,
}: {
  initial: Kind
  close: () => void
  source?: number
}) {
  const [kind, set] = useState(initial),
    [files, pick] = useState<File[]>([]),
    [busy, setBusy] = useState(false),
    [urls, preview] = useState<string[]>([])
  const categories = useData<Data>('/posts/discover').data?.categories || [],
    navigate = useNavigate()
  useEffect(() => {
    const u = files.map((f) => URL.createObjectURL(f))
    preview(u)
    return () => u.forEach((x) => URL.revokeObjectURL(x))
  }, [files])
  const story = kind === 'Story',
    live = kind === 'Live',
    reel = kind === 'Reel'
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    for (const [k, v] of Array.from(form.entries())) if (!v) form.delete(k)
    for (const f of files) form.append('files', f)
    if (source) form.set('remix', String(source))
    const at = form.get('publish_at')
    if (at) form.set('publish_at', new Date(String(at)).toISOString())
    const draft = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'draft'
    if (draft) form.set('draft', '1')
    setBusy(true)
    const result = live
      ? await mutate('/live', { title: form.get('title') })
      : await mutate(
          story ? '/stories' : reel ? '/reels' : '/posts',
          form,
          'POST',
          draft ? 'Draft saved' : at ? 'Post scheduled' : 'Shared',
        )
    setBusy(false)
    if (result) {
      close()
      navigate(
        live
          ? '/live/' + result.id
          : story
            ? '/story/' + result.id
            : draft || at
              ? '/library'
              : reel
                ? '/reels'
                : '/post/' + result.id,
      )
    }
  }
  return (
    <Modal title={source ? 'Publish a remix' : 'Create'} close={close}>
      <form className="stack" onSubmit={submit}>
        {!source && (
          <div className="tabs">
            {(['Post', 'Story', 'Reel', 'Live'] as Kind[]).map((k) => (
              <button
                key={k}
                className={k === kind ? 'selected' : ''}
                onClick={() => {
                  set(k)
                  pick([])
                }}
                type="button"
              >
                {k}
              </button>
            ))}
          </div>
        )}
        {live ? (
          <>
            <label>
              Live title
              <input name="title" maxLength={100} required />
            </label>
            <p>
              Camera and microphone access are required. Participants connect directly to your browser.
            </p>
          </>
        ) : (
          <>
            <label className="drop">
              <ImagePlus />
              {files.length
                ? files.length + ' selected'
                : reel
                  ? 'Choose a video'
                  : 'Choose photos or video'}
              <small>{kind === 'Post' ? 'Up to 5 files · ' : ''}48 MB each</small>
              <input
                aria-label="Upload media"
                type="file"
                accept={reel ? 'video/*' : 'image/jpeg,image/webp,image/png,video/*'}
                multiple={kind === 'Post'}
                onChange={(e) => pick([...(e.target.files || [])].slice(0, kind === 'Post' ? 5 : 1))}
              />
            </label>
            <label className="camera link row">
              <Camera size={18} />
              Use camera
              <input
                type="file"
                capture="environment"
                accept={reel ? 'video/*' : 'image/*'}
                onChange={(e) => pick([...(e.target.files || [])])}
              />
            </label>
            {files.length > 0 && (
              <div className="previews">
                {urls.map((url, i) =>
                  files[i]?.type.startsWith('video') ? (
                    <video key={url} src={url} controls />
                  ) : (
                    <img key={url} src={url} alt="Preview" />
                  ),
                )}
              </div>
            )}
            <textarea
              name="caption"
              placeholder="Write a caption, #hashtag or @mention"
              maxLength={story ? 240 : 2200}
            />
            {story ? (
              <label className="row">
                <input type="checkbox" name="close_only" value="1" /> Close Friends only
              </label>
            ) : (
              <>
                <input name="location" placeholder="Add location" maxLength={120} />
                {reel && <input name="audio" placeholder="Original audio · credit" maxLength={150} />}
                <select name="category" aria-label="Category">
                  <option value="">Choose category</option>
                  {categories.map((c: Data) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <details>
                  <summary>Tags, accessibility and scheduling</summary>
                  <div className="stack pt-3">
                    <input name="tags" placeholder="Tag usernames, separated by commas" />
                    <input name="collab" placeholder="Invite collaborator by username" />
                    <input name="alt" placeholder="Alternative text" maxLength={200} />
                    <label>
                      Publish later
                      <input type="datetime-local" name="publish_at" />
                    </label>
                    <label className="row">
                      <input type="checkbox" name="branded" value="1" /> Paid partnership
                    </label>
                  </div>
                </details>
              </>
            )}
          </>
        )}
        <div className="row">
          {!live && !story && (
            <button value="draft" className="soft" disabled={busy || !files.length}>
              Save draft
            </button>
          )}
          <button className="primary flex-1" disabled={busy || (!live && !files.length)}>
            {busy ? 'Processing…' : live ? 'Start live' : 'Share ' + kind.toLowerCase()}
          </button>
        </div>
      </form>
    </Modal>
  )
}
