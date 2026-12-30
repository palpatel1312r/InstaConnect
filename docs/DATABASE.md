# MySQL 8 data model

The baseline contains 52 InnoDB tables and two read views. The migration runner also creates `schema_migrations`. The full field definitions, defaults, indexes and deletion rules live in `database/schema.sql`. The first migration is identical. Installation uses `npm run migrate`. Import the SQL directly only when an administrator needs manual provisioning. The file assumes an already selected database.

## Relations

| Area | Tables and views | Rules |
| --- | --- | --- |
| Identity | users, user_profiles, user_settings, admin_users | Unique username, email and Google subject. Profile and settings share the user ID. Staff is an optional role row. Email verification and the public badge are distinct. |
| Access | user_devices, user_sessions, tokens, push_subscriptions | A session belongs to one user/device. Reset and verify tokens, refresh digests and endpoint digests are indexed. TOTP secrets are encrypted under DATA_KEY. |
| Network | follows, follow_requests, blocks, restricted_users, muted_users, close_friends | Directional unique pairs with reverse indexes and self-link checks. Follow acceptance and block cleanup use transactions. |
| Publishing | posts, post_media, reels, categories, mentions | Ordered assets with unique positions. Reel metadata shares the post ID. A remix references the original. Invitations become collaborative editing permissions on acceptance. |
| Engagement | post_likes, post_views, hidden_posts, comments, comment_replies, comment_likes, creator_analytics | Likes and unique views use composite primary keys. Replies point to comments in the same post. Shares accumulate per post. `reel_likes` and `reel_views` expose only reel records from the shared tables. |
| Search | hashtags, post_hashtags, recent_searches | Each normalized tag has one row. MySQL FULLTEXT covers caption/location and profile name. Search history is unique per account and term. |
| Collections | saved_posts, saved_collections, saved_collection_items | Saved state belongs to the user. Collection names are unique per user. Unsaving removes that user's collection memberships for the item. |
| Stories | stories, story_views, story_reactions, story_highlights, story_highlight_items, notes | The feed filters expiry. Owned archives persist. A highlight allows longer visibility subject to the original privacy checks. Notes expire after one day. |
| Conversations | conversations, conversation_members, messages, message_attachments, message_reactions, deleted_messages | A sorted pair key deduplicates one-to-one chats. Groups have a NULL pair key. Membership stores approval, admin status and read position. Per-user deletion and sender unsend are separate. |
| Activity | notifications, user_activity_logs | Indexed notification inbox, seen flags and selected account events. |
| Live | live_sessions, live_comments, live_bans | Heartbeat, owner and end time are stored. WebRTC connection state and transient reactions are ephemeral. No recordings are stored. |
| Administration | reports, report_actions, platform_settings | Report targets use kind and target_id, a polymorphic reference. Inspectors can still see a report after the reported item disappears. Moderation log rows refer to staff and optionally a report. |

## Lifecycle

All stored times are UTC. Clients pass schedule times in ISO 8601 form. Immediate publication uses MySQL NOW(). A scheduled row becomes readable through the publication predicate, so the platform needs no external cron for visibility. Saved drafts stay hidden until explicit publication. Post trash is restorable for 30 days. Staff removal is distinct and cannot be undone through owner restore. Expired stories remain in the owner's archive.

Most IDs are MySQL BIGINT UNSIGNED. The API currently accepts safe JavaScript integers. Switch to string IDs in the transport before exceeding 2^53 − 1. SQL bind parameters cover user data. Dynamic identifiers and ordering use fixed server-side lists, and pagination and numeric IDs are validated.

The migration job takes a named MySQL lock, applies files in lexical order and records each completed file. Add forward-only files such as `002_add_index.sql`. MySQL DDL may implicitly commit. Back up before changes and rehearse restore. Use independent DDL and runtime credentials on hosted installations. The sample setup grants ownership only on the development database.

## Retention and storage

Account deletion removes associated database rows via foreign keys, including messages sent by that account. Moderation records can also be removed by cascades. Before regulated use, establish a separate retention and legal-hold policy. Stored media must be reconciled separately. A private file without a permitted live reference cannot be fetched through the API.

Run `npm run uploads:check` to list local unreferenced objects older than 48 hours. After backup and review, `npm run uploads:check -- --apply` deletes qualifying local objects. The job checks the active database, so point it at the matching upload directory. Keep S3 lifecycle policies independent. The local job refuses S3 mode. Hard-deleting a database or migration history is never part of normal maintenance.
