# Local installation

## Windows and WAMP

1. Install Node.js 24 LTS, npm, VS Code and MySQL 8.4. A recent MySQL 8.0 release with `utf8mb4_0900_ai_ci` also supports the schema. In WAMP, confirm you selected **MySQL**. MariaDB uses different collations. A database from XAMPP that runs MariaDB will require a separate MySQL 8 installation.
2. Install FFmpeg and ffprobe for video and voice uploads. On Windows you can run `winget install Gyan.FFmpeg`. Reopen the terminal and check `ffmpeg -version` and `ffprobe -version`. Use executable paths in the environment file if your installation is outside PATH.
3. Extract the ZIP, for example to `C:\Projects\instaconnect`. Open this folder in VS Code. Use a Command Prompt terminal if PowerShell disables npm scripts. Run the following from the folder containing the root package.json. The included `scripts\windows-setup.cmd` also performs these two steps.

```sh
npm run setup
npm ci
```

4. Open `backend/.env`. Setup created unique JWT, encryption, database and sample account secrets. Running setup again keeps an existing file. In MySQL Workbench or phpMyAdmin, connect with a database administrator account. Replace `REPLACE_WITH_DB_PASSWORD` with the generated DB_PASSWORD. Use a dedicated development database.

```sql
CREATE DATABASE instaconnect CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER 'instaconnect'@'localhost' IDENTIFIED BY 'REPLACE_WITH_DB_PASSWORD';
GRANT ALL PRIVILEGES ON instaconnect.* TO 'instaconnect'@'localhost';
```

5. Match `DB_HOST`, `DB_PORT` and the account in the environment file. WAMP may use port 3308. Leave `WEB_ORIGIN=http://localhost:5173` for Vite. Keep the origin free of trailing slashes. For a new database, choose the migration command. It creates tables and baseline categories. The seed command is optional.

```sh
npm run migrate
npm run seed
npm run dev
```

6. Visit [localhost:5173](http://localhost:5173). Vite proxies `/api` and `/socket.io` to port 4100. [Health check](http://localhost:4100/health) should return `{"ok":true}`. Use `alex` and the local SEED_PASSWORD, or create an account. Sign in from an incognito window as `maya` to test two users. Other sample usernames are noah, imani, leo and ben.
7. Grant staff access to your own registered account in a second terminal. Replace `your_username`. Reload the app.

```sh
npm run admin -- your_username
```

Email messages appear in the backend console in development when SMTP_URL is empty. Open the one-use verification or reset link there. Treat the console as private. Each token expires in 30 minutes. Google-only users can set a password with the reset flow before changing sensitive settings.

## Run the compiled app without Vite

Stop the development processes. Change WEB_ORIGIN to `http://localhost:4100` in the environment file, then run the commands below. Use a consistent hostname. Localhost and 127.0.0.1 have different cookie scopes.

```sh
npm run build
npm start
```

The server serves the compiled UI, handles deep links, and protects all API routes except authentication and health checks. For public use see [deployment](DEPLOYMENT.md).

## Testing

Use a disposable local database and local media folder, with outbound email and push disabled. Run the build, migrations and seed, grant `alex` admin access on this test database, then start the compiled app. In a second terminal run the commands below. The API suite creates temporary accounts. The admin test writes audit records. Browser tests save and soft-delete a draft. Live tests use synthetic camera and microphone input. Never point them at a production installation.

```sh
npm test
npx playwright install chromium
npm run test:browser
npm run test:live
```

To include the optional FFmpeg and moderation tests, set `TEST_VIDEO=1` and `TEST_ADMIN=1` in the terminal that runs npm test. For Windows PowerShell use the following lines. Set `ENABLE_HLS=true` in backend/.env before starting the API to exercise adaptive output.

```powershell
$env:TEST_VIDEO = "1"
$env:TEST_ADMIN = "1"
npm test
```

On Linux or macOS use `TEST_VIDEO=1 TEST_ADMIN=1 npm test`. Set CHROME_PATH to use an installed Chromium executable, or let Playwright use its own download. Browser tests use the compiled app at localhost and PORT unless TEST_URL overrides it. For Vite, set TEST_URL to http://localhost:5173. The optional API video and staff tests use PORT. Large numbers of back-to-back test runs can reach the sign-in rate limit. Run once per fresh server or wait until it resets.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Database access denied | Check MySQL port, user host and DB_PASSWORD. Docker database credentials are taken from the first volume initialization. Changing .env alone does not change a stored password. |
| Missing tables | Run `npm run migrate` from the root. Ensure the app and migration target the same database. |
| Origin or CSRF error | Match WEB_ORIGIN exactly to the browser address. For Compose, use DOCKER_ORIGIN instead. Keep the API and frontend on the same origin. |
| Blank images after moving | Restore backend/uploads together with the database or restore the matching private S3 objects. |
| Camera unavailable | Use localhost or HTTPS. Grant browser permission. For remote viewers, configure ICE_SERVERS with TURN. |
| Google or web push missing | These controls appear only after their configuration is available. Check the server environment and restart. |
| Build cannot load Sharp | Use a supported Node version and run npm ci with optional dependencies enabled on the destination OS. |
| Static UI appears outdated | Rebuild and restart Express. Development hot reload is on port 5173. |

Keep the same JWT_SECRET and DATA_KEY across restarts. Losing DATA_KEY prevents use of stored two-factor secrets. Back it up separately from the database.
