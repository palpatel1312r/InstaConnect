# InstaConnect

A self-hosted, mobile-friendly social network. The React app and Express API run on one site. MySQL stores users, sessions, social activity and media references. Images, videos and voice notes stay in private local storage or an S3-compatible bucket.

**Release status** — development and staging build. See [verification and remaining work](docs/STATUS.md) before using real user data. This archive contains source, built output, a dependency lock, seed assets and tests. Dependencies install with npm. No passwords, account data or private uploads ship in the archive.

## Start with Docker Desktop

Install Node.js 24 LTS and Docker Desktop with Compose v2. Open a terminal in the extracted `instaconnect` directory. Keep Docker running.

```sh
npm run setup
docker compose --env-file backend/.env up -d --build
docker compose --env-file backend/.env ps
```

Wait for the web service to become healthy. Open [localhost:4100](http://localhost:4100) and choose **Create account**. Docker supplies MySQL, Redis and FFmpeg and runs migrations at startup. This configuration binds the app to the local computer.

For sample content on a **fresh local database**, run the next command once.

```sh
docker compose --env-file backend/.env exec web node dist/jobs/seed.js
```

Sign in as `alex` with the randomly generated `SEED_PASSWORD` in `backend/.env`. For a staff account, register your own username, then replace `your_username` below.

```sh
docker compose --env-file backend/.env exec web node dist/jobs/admin.js your_username
```

## Start with Windows, WAMP or a local MySQL server

Follow [SETUP.md](docs/SETUP.md) for the database commands, local development URL, API configuration, tests and troubleshooting. Open the project in VS Code and use Node.js to run it. WAMP can supply MySQL 8. PHP is unnecessary.

## Project map

| Path | Contents |
| --- | --- |
| `frontend/src` | React, TypeScript, layouts, forms, pages, query cache and Socket.IO client |
| `frontend/public` | App icon, sign-in artwork and push worker |
| `backend/src` | API, access rules, media, mail, WebRTC signaling, Redis, CLI jobs |
| `database/schema.sql` | Full initial MySQL DDL |
| `backend/migrations` | Ordered migrations tracked in the database |
| `backend/seeds` | Optional sample images, credits and source links |
| `tests` | API, video, moderation, browser and WebRTC checks |
| `docs` | [API](docs/API.md), [database](docs/DATABASE.md), [deployment](docs/DEPLOYMENT.md) and [phase report](docs/STATUS.md) |

## Using the app

- **Home** shows suggested posts, a following feed and a chronological feed. Open a story ring to watch. The plus action creates a new story.
- **Create post** opens post, reel, story and live publishing. Add tags, an optional collaborator, alternative text or a schedule. Open **Saved** to reach collections, drafts, scheduled posts, recently deleted posts, archived stories and activity.
- **Explore** searches by username, location, hashtag or caption. The creator dashboard aggregates views, likes, saves, shares and comments.
- **Messages** supports individual and group conversations. Unapproved senders appear as requests. Open a conversation's member icon to manage the group.
- **Settings** controls privacy, message and social alerts, two-factor authentication, active sessions, account state and the community guidelines. Sign in again to reactivate a voluntarily deactivated account.
- **Administration** appears for elevated roles. Moderator access includes private published content and story review. Only assign it to trusted staff. The API denies staff endpoints to ordinary accounts.

The demo images are existing photographs from Unsplash. Credits and original URLs are in [the photo inventory](backend/seeds/photos/SOURCES.md). Demo identities and text are fictional. Replace demo content and review image rights and attribution before public launch.
