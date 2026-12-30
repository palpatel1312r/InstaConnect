import fs from 'node:fs'
import { randomBytes } from 'node:crypto'
const secret = () => randomBytes(32).toString('hex')
if (!fs.existsSync('backend/.env')) {
  fs.writeFileSync(
    'backend/.env',
    fs
      .readFileSync('backend/.env.example', 'utf8')
      .replace('JWT_SECRET=', 'JWT_SECRET=' + secret())
      .replace('DATA_KEY=', 'DATA_KEY=' + secret())
      .replace('DB_PASSWORD=', 'DB_PASSWORD=' + secret())
      .replace('SEED_PASSWORD=', 'SEED_PASSWORD=' + secret().slice(0, 20)),
    { mode: 0o600, flag: 'wx' },
  )
  console.log('Created backend/.env with random secrets. Configure MySQL or use Docker Compose.')
} else console.log('Keeping your backend/.env')
