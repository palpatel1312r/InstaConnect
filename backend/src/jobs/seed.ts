import { env, db, run, one, production, tx } from '../config/db.js'
import { ensure, password } from '../middleware/core.js'
import { photo } from '../services/media.js'
import { newUser } from '../routes/auth.js'
import bcrypt from 'bcryptjs'
ensure(!production, 403, 'Development seed disabled in production')
const hash = await bcrypt.hash(password.parse(env.SEED_PASSWORD), 12)
const users = [
  ['alex', 'Alex Morgan'],
  ['noah', 'Noah Reed'],
  ['imani', 'Imani Jones'],
  ['leo', 'Leo Martin'],
  ['maya', 'Maya Patel'],
  ['ben', 'Ben Thomas'],
]
const posts = [
  [1, 9, 'The studio on move-in day. #design', 'Brooklyn, NY', 6],
  [3, 6, 'A quiet corner before the dinner rush. #food', 'London', 2],
  [4, 4, 'A blue hour walk through Midtown. #citylife', 'Manhattan, NY', 1],
  [2, 2, 'Up before the rest of the world. #sunrise', 'Dartmoor', 5],
  [5, 8, 'One last road trip before winter. #travel', 'Utah', 1],
  [3, 5, 'Follow the light. #outdoors', 'Isle of Skye', 5],
  [0, 1, 'A little salt air at the end of the day. #coast', 'Goa', 1],
  [2, 3, 'The long way home. #mountains #travel', 'Alberta', 5],
  [
    4,
    7,
    'Still water, cold air, and a whole morning to wander. #Dolomites #travel',
    'Lago di Braies, Italy',
    1,
  ],
] as const
try {
  const ids: number[] = []
  for (const [i, [name, full]] of users.entries()) {
    const email = name + '@demo.invalid'
    const existing = await one('SELECT id FROM users WHERE email=?', [email])
    if (existing) {
      ids.push(existing.id)
      continue
    }
    const uid = await newUser(name, full, email, hash)
    ids.push(uid)
    const file = await photo('seeds/photos/' + [10, 11, 12, 13, 14, 16][i] + '.jpg', 300)
    await run("UPDATE user_profiles SET bio=?,avatar=?,kind='creator' WHERE user_id=?", [
      'Collecting small moments from around the world.',
      file,
      uid,
    ])
    await run('UPDATE users SET verified=?,email_verified=1 WHERE id=?', [i === 4 || i === 2, uid])
  }
  for (const [i, [idx, img, caption, location, cat]] of posts.entries()) {
    const uid = ids[idx]
    if (await one('SELECT id FROM posts WHERE user_id=? AND caption=?', [uid, caption])) continue
    const file = await photo('seeds/photos/' + img + '.jpg')
    await tx(async (q) => {
      const { insertId: pid } = await q.run(
        'INSERT INTO posts(user_id,caption,location,category_id,publish_at) VALUES(?,?,?,?,?)',
        [uid, caption, location, cat, new Date(Date.now() - (9 - i) * 1200000)],
      )
      await q.run('INSERT INTO post_media(post_id,file,position,alt) VALUES(?,?,0,?)', [
        pid,
        file,
        location,
      ])
      for (const name of caption.match(/#\w+/g) || []) {
        await q.run('INSERT IGNORE INTO hashtags(name) VALUES(?)', [name.slice(1)])
        await q.run(
          'INSERT INTO post_hashtags(post_id,hashtag_id) SELECT ?,id FROM hashtags WHERE name=?',
          [pid, name.slice(1)],
        )
      }
      for (const other of ids.slice(1, 4))
        if (other !== uid)
          await q.run('INSERT IGNORE INTO post_likes(post_id,user_id) VALUES(?,?)', [pid, other])
      if (i === 8)
        await q.run('INSERT INTO comments(post_id,user_id,body) VALUES(?,?,?)', [
          pid,
          ids[1],
          'That reflection is unreal. What time did you get there?',
        ])
    })
  }
  for (const [i, uid] of ids.entries()) {
    if (i && i !== 3)
      await run('INSERT IGNORE INTO follows(user_id,target_id) VALUES(?,?)', [ids[0], uid])
    if (!(await one('SELECT id FROM stories WHERE user_id=? AND expires>NOW()', [uid]))) {
      const file = await photo('seeds/photos/' + [1, 9, 3, 5, 7, 8][i] + '.jpg')
      await run(
        "INSERT INTO stories(user_id,file,caption,expires) VALUES(?,?,'From my camera roll',NOW()+INTERVAL 1 DAY)",
        [uid, file],
      )
    }
  }
  console.log('Seeded. Sign in as alex with SEED_PASSWORD from backend/.env')
} finally {
  await db.end()
}
