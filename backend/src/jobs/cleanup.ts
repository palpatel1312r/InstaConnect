import { readdir, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { db, env, one } from '../config/db.js'
// Local-only, explicit maintenance command. Quarantine window protects active uploads.
try {
  if (env.S3_BUCKET)
    throw Error(
      'Only local uploads are supported. Use bucket lifecycle and a reference reconciliation job for S3.',
    )
  const apply = process.argv.includes('--apply')
  const files = await readdir('uploads')
  let count = 0
  for (const file of files) {
    if (!/^[0-9a-f-]{36}(_[a-z0-9]+)?\.(webp|mp4|m4a|m3u8|ts)$/.test(file)) continue
    const path = join('uploads', file)
    if ((await stat(path)).mtimeMs > Date.now() - 48 * 3600000) continue
    const key = file.replace(/_[a-z0-9]+\.(ts|m3u8)$/, '.mp4')
    if (
      await one(
        'SELECT 1 FROM user_profiles WHERE avatar=? UNION ALL SELECT 1 FROM post_media WHERE file=? OR poster=? UNION ALL SELECT 1 FROM stories WHERE file=? UNION ALL SELECT 1 FROM message_attachments a JOIN messages m ON a.message_id=m.id WHERE file=? AND m.unsent=0 LIMIT 1',
        [key, key, key, key, key],
      )
    )
      continue
    console.log(apply ? 'Removing' : 'Unreferenced', file)
    count++
    if (apply) await unlink(path)
  }
  console.log(count, 'eligible files')
} finally {
  await db.end()
}
