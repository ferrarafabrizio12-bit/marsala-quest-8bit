CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  username VARCHAR(20) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  avatar_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  title VARCHAR(64) NOT NULL DEFAULT 'title-novizio',
  prestige INTEGER NOT NULL DEFAULT 0,
  bonus_xp INTEGER NOT NULL DEFAULT 0,
  bounty_streak INTEGER NOT NULL DEFAULT 0,
  last_bounty_date VARCHAR(10),
  is_superuser BOOLEAN NOT NULL DEFAULT FALSE,
  superuser_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  last_feedback_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower
  ON users (LOWER(username));

CREATE TABLE IF NOT EXISTS unlocks (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  poi_id VARCHAR(64) NOT NULL,
  photo_data_url TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  accuracy INTEGER NOT NULL DEFAULT 0,
  xp_earned INTEGER NOT NULL DEFAULT 0,
  is_holo BOOLEAN NOT NULL DEFAULT FALSE,
  edition VARCHAR(24) NOT NULL DEFAULT 'standard',
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, poi_id)
);

CREATE INDEX IF NOT EXISTS idx_unlocks_user_id
  ON unlocks (user_id);

CREATE TABLE IF NOT EXISTS easter_eggs (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  egg_id VARCHAR(64) NOT NULL,
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, egg_id)
);

CREATE INDEX IF NOT EXISTS idx_easter_eggs_user_id
  ON easter_eggs (user_id);

CREATE TABLE IF NOT EXISTS feedbacks (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  username VARCHAR(20) NOT NULL,
  category VARCHAR(24) NOT NULL DEFAULT 'suggerimento',
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_feedbacks_read_created
  ON feedbacks (is_read, created_at DESC);
