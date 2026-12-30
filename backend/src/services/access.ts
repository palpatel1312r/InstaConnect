import { one } from '../config/db.js'
import { ensure } from '../middleware/core.js'
// Only validated numeric IDs and constant column expressions enter these fragments.
export const blocked = (me: number, who = 'u.id') =>
  `EXISTS(SELECT 1 FROM blocks b WHERE (b.user_id=${me} AND b.target_id=${who}) OR (b.target_id=${me} AND b.user_id=${who}))`
export const following = (me: number, who = 'u.id') =>
  `EXISTS(SELECT 1 FROM follows f WHERE f.user_id=${me} AND f.target_id=${who})`
export const allowed = (me: number) =>
  `u.state='active' AND NOT ${blocked(me)} AND (u.id=${me} OR s.private=0 OR ${following(me)})`
export const profileJoin =
  ' JOIN user_profiles pr ON pr.user_id=u.id JOIN user_settings s ON s.user_id=u.id '
export const person = 'u.id,u.username,u.verified,pr.avatar,pr.full_name,pr.kind'
export const userJoin = (from: string) => ` JOIN users u ON u.id=${from} ${profileJoin} `
export const visible = (me: number) =>
  `${allowed(me)} AND p.deleted_at IS NULL AND p.removed=0 AND p.draft=0 AND p.publish_at<=NOW()`
export const storyVisible = (me: number) =>
  `${allowed(me)} AND (u.id=${me} OR ((st.expires>NOW() OR EXISTS(SELECT 1 FROM story_highlight_items hi WHERE hi.story_id=st.id)) AND (st.close_only=0 OR EXISTS(SELECT 1 FROM close_friends cf WHERE cf.user_id=u.id AND cf.target_id=${me}))))`
export async function getPost(me: number, pid: number) {
  const p = await one(
    `SELECT p.* FROM posts p ${userJoin('p.user_id')} WHERE p.id=? AND ${visible(me)}`,
    [pid],
  )
  ensure(p)
  return p
}
export async function getStory(me: number, sid: number) {
  const s = await one(
    `SELECT st.*,u.username,u.verified,pr.avatar FROM stories st ${userJoin('st.user_id')} WHERE st.id=? AND ${storyVisible(me)}`,
    [sid],
  )
  ensure(s)
  return s
}
export async function connected(me: number, uid: number) {
  const u = await one(
    `SELECT username FROM users u WHERE u.id=? AND u.state='active' AND NOT ${blocked(me)}`,
    [uid],
  )
  ensure(u)
  return u
}
export const conversationAllowed = (me: number, expr: string) =>
  `EXISTS (SELECT 1 FROM conversation_members cm WHERE cm.user_id=${me} AND cm.conversation_id=${expr} AND cm.approved=1) AND NOT EXISTS(SELECT 1 FROM conversation_members cx WHERE cx.conversation_id=${expr} AND ${blocked(me, 'cx.user_id')})`
export async function member(me: number, cid: number) {
  const m = await one(
    `SELECT m.*,c.pair_key FROM conversation_members m JOIN conversations c ON c.id=m.conversation_id WHERE m.user_id=? AND c.id=? AND ${conversationAllowed(me, 'c.id')}`,
    [me, cid],
  )
  ensure(m, 403, 'Conversation unavailable')
  return m
}
export async function canRead(me: number, file: string, staff: boolean) {
  const name = file.replace(/_[a-z0-9]+\.(ts|m3u8)$/, '.mp4')
  if (
    await one(
      `SELECT 1 FROM users u ${profileJoin} WHERE pr.avatar=? AND u.state='active' AND NOT ${blocked(me)}`,
      [name],
    )
  )
    return true
  if (
    await one(
      `SELECT 1 FROM post_media pm JOIN posts p ON p.id=pm.post_id ${userJoin('p.user_id')} WHERE (pm.file=? OR pm.poster=?) AND (p.user_id=? OR (${visible(me)}) ${staff ? 'OR (p.draft=0 AND p.publish_at<=NOW())' : ''})`,
      [name, name, me],
    )
  )
    return true
  if (
    await one(
      `SELECT 1 FROM stories st ${userJoin('st.user_id')} WHERE st.file=? AND (${staff ? '1' : storyVisible(me)})`,
      [name],
    )
  )
    return true
  return !!(await one(
    `SELECT 1 FROM message_attachments ma JOIN messages m ON m.id=ma.message_id WHERE ma.file=? AND m.unsent=0 AND ${conversationAllowed(me, 'm.conversation_id')} AND NOT EXISTS(SELECT 1 FROM deleted_messages d WHERE d.user_id=? AND d.message_id=m.id)`,
    [name, me],
  ))
}
