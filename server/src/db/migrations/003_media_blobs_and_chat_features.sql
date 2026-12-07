-- NEXUS 2.0 — Durable PostgreSQL Media Blobs (100% Free Tier) & Chat Features (Reply, Edit, Delete, Avatars)

-- 1. Separate binary media table so runtime JSONB snapshot stays fast and lightweight
CREATE TABLE IF NOT EXISTS media_blobs (
  storage_key TEXT PRIMARY KEY,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Allow 'postgres' as a media storage driver in media_attachments
ALTER TABLE media_attachments
  DROP CONSTRAINT IF EXISTS media_attachments_storage_driver_check;

ALTER TABLE media_attachments
  ADD CONSTRAINT media_attachments_storage_driver_check
  CHECK (storage_driver IN ('local', 's3', 'postgres'));

-- 3. Extend users with Google OAuth subject and profile avatar URL
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS google_sub TEXT,
  ADD COLUMN IF NOT EXISTS avatar_url TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub
  ON users (google_sub)
  WHERE google_sub IS NOT NULL;

-- 4. Extend messages for replies, editing, and soft deletion
ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS reply_to_message_id TEXT,
  ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
