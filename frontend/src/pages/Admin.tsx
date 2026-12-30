import { useState } from 'react'
import { useApp } from '../context/app'
import { Data, useData, media, mutate, confirmDelete } from '../services/api'
import { State } from '../components/ui'
export function Admin() {
  const { me } = useApp(),
    admin = me.role === 'admin'
  const [tab, setTab] = useState('dashboard'),
    [q, set] = useState(''),
    [offset, page] = useState(0),
    [target, filter] = useState(0)
  const dashboard = useData<Data>('/admin/dashboard')
  const rows = useData(
    '/admin/' +
      (['users', 'reports'].includes(tab) ? tab : 'content/' + tab) +
      '?offset=' +
      offset +
      '&q=' +
      encodeURIComponent(q) +
      (target ? '&id=' + target : ''),
    tab !== 'dashboard',
  )
  function change(t: string, id = 0) {
    setTab(t)
    set('')
    page(0)
    filter(id)
  }
  function action(action: string, id?: number, value?: string | null, name?: string) {
    if (value !== null) void mutate('/admin/action', { action, id, value, name }, 'POST', 'Updated')
  }
  return (
    <div className="stack">
      <h1>Administration</h1>
      <div className="chips">
        {[
          'dashboard',
          'users',
          'reports',
          'posts',
          'reels',
          'stories',
          'comments',
          'live_sessions',
          'hashtags',
          'categories',
          'platform_settings',
          'report_actions',
        ].map((t) => (
          <button className={tab === t ? 'chosen' : ''} key={t} onClick={() => change(t)}>
            {t.replaceAll('_', ' ')}
          </button>
        ))}
      </div>
      {tab === 'dashboard' ? (
        dashboard.data ? (
          <>
            <div className="stats">
              {Object.entries(dashboard.data.stats).map(([k, v]) => (
                <div className="card" key={k}>
                  <h2>{String(v)}</h2>
                  {k}
                </div>
              ))}
            </div>
            <div className="card pad stack">
              <h3>Service configuration</h3>
              {Object.entries(dashboard.data.integrations).map(([k, v]) => (
                <div key={k} className="bar">
                  {k}
                  <b>{typeof v === 'string' ? v : v ? 'Configured' : 'Off'}</b>
                </div>
              ))}
            </div>
            <h3>Registrations by day</h3>
            {dashboard.data.registrations.map((x: Data) => (
              <div key={x.day} className="bar">
                {x.day}
                <b>{x.total}</b>
              </div>
            ))}
          </>
        ) : (
          <State q={dashboard} />
        )
      ) : (
        <>
          {tab === 'users' && (
            <input
              placeholder="Search users"
              value={q}
              onChange={(e) => {
                set(e.target.value)
                page(0)
              }}
            />
          )}
          {tab === 'categories' && admin && (
            <button
              className="soft"
              onClick={() => action('category', undefined, prompt('New category'))}
            >
              Add category
            </button>
          )}
          {!!target && <button onClick={() => change(tab)}>Show all</button>}
          {rows.data?.length ? (
            rows.data.map((x) => (
              <div className="card pad stack" key={x.id || x.name}>
                <div>
                  <small>
                    {x.id && '#' + x.id} {x.user_id && ' · User ' + x.user_id}
                  </small>
                  <b>{x.username || x.title || x.name || x.action || x.kind || x.caption || x.body}</b>{' '}
                  {x.reason || x.setting || x.full_name || x.target} {x.target_id && ' #' + x.target_id}{' '}
                  {x.role} {x.state}
                </div>
                {x.file &&
                  (x.file.endsWith('.mp4') ? (
                    <video className="max-h-60" src={media(x.file)} controls />
                  ) : (
                    <img alt="Review" className="max-h-60 object-contain" src={media(x.file)} />
                  ))}
                <div className="chips">
                  {tab === 'users' && admin && (
                    <>
                      <button onClick={() => action('name', x.id, prompt('Full name', x.full_name))}>
                        Edit
                      </button>
                      <button onClick={() => action('verify', x.id)}>
                        {x.verified ? 'Unverify' : 'Verify'}
                      </button>
                      {me.id !== x.id && (
                        <>
                          <button
                            onClick={() =>
                              action('state', x.id, x.state === 'active' ? 'suspended' : 'active')
                            }
                          >
                            {x.state === 'active' ? 'Suspend' : 'Reactivate'}
                          </button>
                          <button
                            onClick={() =>
                              action('role', x.id, prompt('user, moderator or admin', x.role || 'user'))
                            }
                          >
                            Set role
                          </button>
                        </>
                      )}
                    </>
                  )}
                  {tab === 'reports' && (
                    <>
                      <button
                        onClick={() =>
                          change(
                            x.kind === 'live'
                              ? 'live_sessions'
                              : x.kind === 'story'
                                ? 'stories'
                                : x.kind + 's',
                            x.target_id,
                          )
                        }
                      >
                        Inspect
                      </button>
                      {x.resolved ? (
                        'Resolved'
                      ) : (
                        <button
                          onClick={() => {
                            const a = prompt('Resolution notes')
                            if (a) void mutate('/admin/reports/' + x.id, { action: a }, 'PUT')
                          }}
                        >
                          Resolve
                        </button>
                      )}
                    </>
                  )}
                  {['stories', 'posts', 'comments', 'reels'].includes(tab) && (
                    <button
                      className="danger"
                      onClick={() => {
                        if (confirmDelete()) action(tab, x.id)
                      }}
                    >
                      Remove content
                    </button>
                  )}
                  {tab === 'live_sessions' && !x.ended_at && (
                    <button onClick={() => mutate('/live/' + x.id + '/end')}>End session</button>
                  )}
                  {tab === 'hashtags' && (
                    <button onClick={() => action('hide_tag', x.id)}>
                      {x.hidden ? 'Restore' : 'Hide from discovery'}
                    </button>
                  )}
                  {admin && tab === 'categories' && (
                    <button onClick={() => action('remove_category', x.id)}>Remove</button>
                  )}
                  {admin && tab === 'platform_settings' && (
                    <button
                      onClick={() =>
                        action(
                          'setting',
                          undefined,
                          prompt(x.name === 'guidelines' ? 'Guidelines' : 'on or off', x.setting),
                          x.name,
                        )
                      }
                    >
                      Change
                    </button>
                  )}
                </div>
              </div>
            ))
          ) : (
            <State q={rows} />
          )}
          <div className="bar">
            {offset > 0 && <button onClick={() => page(offset - 50)}>Previous</button>}
            {rows.data?.length === 50 && <button onClick={() => page(offset + 50)}>Next</button>}
          </div>
        </>
      )}
    </div>
  )
}
