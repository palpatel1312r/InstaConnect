# HTTP and Socket.IO reference

Paths below are relative to `/api`. The same origin also serves `GET /health`, the React application and Socket.IO at `/socket.io`. All writes require `X-InstaConnect: 1`. If present, the Origin header must equal WEB_ORIGIN. For browser requests use same-origin credentials. Use a cookie jar for command-line clients. File links require an authenticated account and are rechecked at delivery.

## Calling the API

```sh
curl -c jar.txt -H 'X-InstaConnect: 1' -H 'Content-Type: application/json' \
  -d '{"login":"your_username","password":"your_password"}' \
  http://localhost:4100/api/auth/login
curl -b jar.txt 'http://localhost:4100/api/posts/feed?mode=latest&offset=0'
curl -b jar.txt -H 'X-InstaConnect: 1' -F 'files=@photo.jpg' \
  -F 'caption=Morning in #Surat' http://localhost:4100/api/posts
curl -b jar.txt -c jar.txt -X POST -H 'X-InstaConnect: 1' http://localhost:4100/api/auth/refresh
```

Replace the illustrative values. Keep the cookie jar private and delete it when done. Use JSON except for uploads. Most single resource responses are objects. Lists are arrays. A new post returns HTTP 201 and `{"id":123}`. Mutations generally return `{"ok":true}` or a resource ID. Dates are UTC. A client should refresh once on a 401, save the new cookies and retry once. Login failures need corrected credentials. A 403 with an authenticator message requires a TOTP code. Invalid input returns 400, missing or inaccessible resources usually return 404, duplicate keys return 409, oversized uploads 413, throttling 429 and an unavailable integration 503.

## Accounts

| Method and route | Body or purpose |
| --- | --- |
| GET /auth/config | Public Google client ID, push public key and registration flag |
| GET /auth/available?username=alex | Returns availability |
| POST /auth/register | username, email, password, full_name |
| POST /auth/login | login (email or username), password, optional code |
| POST /auth/google | credential from Google Identity Services, optional code |
| POST /auth/refresh or /auth/logout | Refresh cookie, no body needed |
| POST /auth/forgot-password | email. The response does not reveal whether the user exists |
| POST /auth/reset-password | token, password |
| POST /auth/verify or /auth/resend | token for verification. Resend uses the current session |
| GET /auth/me or /auth/sessions | Current user and preferences, or active devices |
| DELETE /auth/sessions/:id | Revoke a device |
| POST /auth/security/:action | current password as `current` and current `code` if enabled. Actions are change, setup, enable, disable, deactivate, delete. Change also requires `password`. Setup returns the TOTP enrollment URI. Enable requires the new code. Delete cascades through related data. |

Usernames are 3–30 letters, numbers or underscores. Passwords have a 10-character minimum and a bcrypt limit of 72 UTF-8 bytes. The access cookie holds a 15-minute signed JWT. Refresh tokens are random opaque values with a 30-day server-side limit and a stored digest. They rotate on every use.

## Users and relationships

| Method and route | Details |
| --- | --- |
| GET /users/directory | q, suggest=1, offset. 24 users |
| GET /users/:username | Profile, counts, permissions, relationship flags and permitted highlights |
| PUT /users/profile | username, full_name, bio, website, kind (personal, creator or business) |
| POST /users/avatar | One multipart files field |
| GET or PUT /users/settings | GET returns relationship lists and guidelines. PUT expects boolean private, social, messages, live, email_news |
| GET /users/requests or /users/activity | Pending followers or recent activity |
| GET /users/:id/:list | followers, following or mutual. Offset paging in 50s |
| POST or DELETE /users/:id/follow | Request/follow, or cancel/unfollow |
| POST /users/:id/:action | accept, reject or remove a follower |
| POST or DELETE /users/:id/:list | blocks, muted_users, restricted_users or close_friends. POST muted_users accepts stories_only |

A private profile exposes its basic identity and counts. Following approval unlocks posts. A block removes follow links and prevents retrieval of shared conversation history by the two accounts. Restriction limits visibility of comments on the restricting user's posts and suppresses alerts. New restricted contacts must be approved to chat.

## Posts, reels and discovery

| Method and route | Details |
| --- | --- |
| GET /posts/feed or /reels/feed | offset in 12s, mode, optional q, user, category, collection. Modes personal, following, latest, popular, saved, tagged, drafts, scheduled and deleted. Prefix a hashtag with URL-encoded %23 |
| GET /posts/discover | categories, recent, trends and collections |
| POST or DELETE /posts/search | Supply term to record, DELETE clears all |
| GET /posts/insights | Owner metrics for latest 100 published items |
| POST /posts or /reels | Multipart files repeated up to five times for posts. One video for reels. Optional caption, location, category ID, tags, collab, remix source ID, alt, audio, branded=1, draft=1, publish_at (UTC ISO 8601) |
| GET, PUT or DELETE /posts/:id | Read, edit caption and location, or soft-delete |
| POST /posts/:id/:action | like and save toggle. Actions also include view, share, hide, pin, restore, publish, collaborate and collect (name) |
| GET or POST /posts/:id/comments | GET offset in 100s. POST body and optional parent_id |
| POST /posts/comments/:id/like | Toggle comment like |
| GET /media/:file | Private file or HLS component. Supports byte ranges |

Reels share the posts router and IDs. Likes, comments and saved state refer to the same content from either route. Views count unique accounts. The personalized feed weights follow relationships, likes and age. Full-text queries include a substring fallback. Hashtags are normalized through a join table.

## Stories and notes

| Method and route | Details |
| --- | --- |
| GET /stories/feed or /stories/archive | Active followed stories, or owner's last 200 stories |
| GET or POST /stories/notes | Read current notes, or send body up to 80 characters for 24 hours |
| POST /stories | Multipart files, optional caption and close_only=1 |
| GET or DELETE /stories/:id | Read permitted story, or owner deletes |
| GET /stories/:id/views | Owner-only list |
| POST /stories/:id/:action | view, react (reaction), reply (body) or highlight (name) |

## Conversations, notifications and safety

| Method and route | Details |
| --- | --- |
| GET or POST /messages/conversations | GET offset in 100s. POST members as user ID array, optional title. Supply title for a group |
| POST /messages/conversations/:id/:action | accept, leave, add, remove or admin. Last three require user_id and group administrator rights |
| GET /messages/:id | Last 80 messages, optional before message ID. Reading updates last_read |
| POST /messages/:id | body, post_id, story_id or one files attachment, optional reply_id. JSON or multipart |
| POST /messages/item/:id/:action | react (reaction), delete for self, unsend as sender or forward (to conversation ID) |
| GET /notifications | Offset paging in 60s |
| PUT /notifications/:id/read or /notifications/read-all | Mark one or all read |
| DELETE /notifications/:id | Remove from inbox |
| POST or DELETE /push | Browser subscription JSON or remove subscriptions on all devices |
| POST /reports | kind (post, reel, story, comment, user, live), target_id, reason |
| GET or POST /live | List visible rooms or start with title |
| GET /live/:id | Session, ICE settings and recent comments |
| POST /live/:id/end or /live/:id/ban | Host or staff. Supply user_id to ban |

Socket.IO authenticates using the access cookie. Server events `notification` and `inbox` invalidate cached data. A member emits `typing` or `presence` with the conversation ID. Other members receive typing signals and the requester receives `online`. For WebRTC, emit `watch` with a live ID. Hosts handle `viewer` and exchange `signal` objects with `to` and `payload` containing SDP or ICE. Received signals include `from`. Other events are `viewers`, `left`, `liveChat`, `leave`, `heartbeat`, `denied` and `ended`. The video bytes travel through WebRTC. Hosts send a heartbeat every 15 seconds. Rooms time out after about 70 seconds without one.

## Staff routes

| Method and route | Details |
| --- | --- |
| GET /admin/dashboard | Activity, registration totals, aggregate engagement and service status |
| GET /admin/users | Optional q, id and offset |
| GET /admin/reports | Unresolved first |
| PUT /admin/reports/:id | action as resolution notes |
| GET /admin/content/:kind | posts, reels, stories, comments, live_sessions, hashtags, categories, platform_settings or report_actions. Optional id and offset |
| POST /admin/action | action, id, optional name/value. Moderator actions posts, reels, stories, comments remove content. hide_tag toggles discovery. Administrator actions category, remove_category, setting, state, verify, role, name control the catalog and users. |

Staff lists return 50 entries per page. Role values are user, moderator or admin. State accepts active or suspended. Platform settings use name and value, usually on or off. Secrets are deployment configuration and are never returned by these endpoints.
