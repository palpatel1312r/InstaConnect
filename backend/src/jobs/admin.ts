import { run, db } from '../config/db.js'
import { handle, ensure } from '../middleware/core.js'
try {
  const username = handle.parse(process.argv[2])
  ensure(
    (
      await run(
        "INSERT INTO admin_users(user_id,role) SELECT id,'admin' FROM users WHERE username=? ON DUPLICATE KEY UPDATE role='admin'",
        [username],
      )
    ).affectedRows,
    404,
    'Register this account first',
  )
  console.log('Admin access granted to', username)
} finally {
  await db.end()
}
