-- NEXUS 2.0 — Messenger Users, Direct/Group Chats, Reactions & Durable Runtime State
-- Idempotent migration compatible with PostgreSQL 15–18 (including Neon).

-- 1. Extend users for public messenger profiles (@username, bio, last_seen_at)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS username TEXT,
  ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower
  ON users (LOWER(username))
  WHERE username IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower
  ON users (LOWER(email));

-- 2. Extend conversations for real 1-on-1 direct chats and multi-user group chats
ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS channel_type TEXT NOT NULL DEFAULT 'workspace',
  ADD COLUMN IF NOT EXISTS direct_key TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'conversations_channel_type_check'
  ) THEN
    ALTER TABLE conversations
      ADD CONSTRAINT conversations_channel_type_check
      CHECK (channel_type IN ('workspace', 'direct', 'group'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_direct_key
  ON conversations (direct_key)
  WHERE direct_key IS NOT NULL;

-- 3. Conversation participants (per-user access control & unread counts)
CREATE TABLE IF NOT EXISTS conversation_participants (
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  unread_count INTEGER NOT NULL DEFAULT 0 CHECK (unread_count >= 0),
  last_read_message_id TEXT,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_conv_participants_user
  ON conversation_participants (user_id);

-- 4. Message reactions (one reaction per user per message)
CREATE TABLE IF NOT EXISTS message_reactions (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_message_reactions_msg
  ON message_reactions (message_id);

-- 5. Durable runtime state snapshot for seamless hydration across restarts
CREATE TABLE IF NOT EXISTS nexus_runtime_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  state JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
