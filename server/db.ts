import { Pool } from "pg";
import {
  type AvatarConfig,
  DEFAULT_AVATAR,
  DEFAULT_SUPERUSER_OVERRIDES,
  DEFAULT_TITLE_ID,
  MAX_PRESTIGE,
  type SuperuserOverrides,
  sanitizeAvatarConfig,
  sanitizeSuperuserOverrides,
  sanitizeTitleId,
} from "../shared/cosmetics.js";
import {
  type CardEdition,
  EASTER_EGGS,
  MARSALA_POIS,
} from "../shared/pois.js";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL non configurata nelle variabili d’ambiente.");
}

const useSsl =
  !connectionString.includes("localhost") &&
  !connectionString.includes("127.0.0.1") &&
  !connectionString.includes("sslmode=disable");

const pool = new Pool({
  connectionString,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
  statement_timeout: 15_000,
  ssl: useSsl ? { rejectUnauthorized: false } : false,
});

pool.on("error", (err) => {
  console.error("[PG POOL ERROR]", err.message);
});

export async function pingDb(): Promise<boolean> {
  await pool.query("SELECT 1");
  return true;
}

export async function closePool(): Promise<void> {
  await pool.end();
}

export type FeedbackCategoryRecord = "suggerimento" | "bug" | "apprezzamento";

export interface UserRecord {
  id: string;
  username: string;
  passwordHash: string;
  avatar: AvatarConfig;
  title: string;
  prestige: number;
  bonusXp: number;
  bountyStreak: number;
  lastBountyDate: string | null;
  isSuperuser: boolean;
  superuserOverrides: SuperuserOverrides;
  onboardingCompleted: boolean;
  lastFeedbackAt: string | null;
  createdAt: string;
}

export interface UnlockSummary {
  poiId: string;
  xpEarned: number;
  isHolo: boolean;
  edition: CardEdition;
}

export interface UnlockRecord extends UnlockSummary {
  photoDataUrl: string;
  lat: number;
  lng: number;
  accuracy: number;
  unlockedAt: string;
}

export interface FeedbackRecord {
  id: string;
  userId: string;
  username: string;
  category: FeedbackCategoryRecord;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface LeaderboardRow {
  username: string;
  avatar: AvatarConfig;
  title: string;
  prestige: number;
  bountyStreak: number;
  isSuperuser: boolean;
  unlockedCount: number;
  easterEggCount: number;
  totalXp: number;
}

interface DbUserRow {
  id: string;
  username: string;
  password_hash: string;
  avatar_config: unknown;
  title: string | null;
  prestige: number | null;
  bonus_xp: number | null;
  bounty_streak: number | null;
  last_bounty_date: string | null;
  is_superuser: boolean | null;
  superuser_overrides: unknown;
  onboarding_completed: boolean | null;
  last_feedback_at: Date | string | null;
  created_at: Date | string;
}

function mapUserRow(row: DbUserRow): UserRecord {
  return {
    id: row.id,
    username: row.username,
    passwordHash: row.password_hash,
    avatar: sanitizeAvatarConfig(row.avatar_config),
    title: sanitizeTitleId(row.title),
    prestige: Math.max(0, Math.min(Number(row.prestige || 0), MAX_PRESTIGE)),
    bonusXp: Number(row.bonus_xp || 0),
    bountyStreak: Number(row.bounty_streak || 0),
    lastBountyDate: row.last_bounty_date || null,
    isSuperuser: Boolean(row.is_superuser),
    superuserOverrides: sanitizeSuperuserOverrides(row.superuser_overrides),
    onboardingCompleted: Boolean(row.onboarding_completed),
    lastFeedbackAt: row.last_feedback_at
      ? new Date(row.last_feedback_at).toISOString()
      : null,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function initDb(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY,
      username VARCHAR(20) NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      avatar_config JSONB NOT NULL DEFAULT '{}'::jsonb,
      title VARCHAR(64) NOT NULL DEFAULT '${DEFAULT_TITLE_ID}',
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
  `);

  await pool.query(`ALTER TABLE users DROP COLUMN IF EXISTS nickname;`);
  await pool.query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'users'
          AND column_name = 'equipped_title'
      ) THEN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = current_schema()
            AND table_name = 'users'
            AND column_name = 'title'
        ) THEN
          ALTER TABLE users RENAME COLUMN equipped_title TO title;
        ELSE
          UPDATE users
          SET title = COALESCE(NULLIF(title, ''), equipped_title, '${DEFAULT_TITLE_ID}')
          WHERE title IS NULL OR title = '';
          ALTER TABLE users DROP COLUMN equipped_title;
        END IF;
      END IF;
    END $$;
  `);
  await pool.query(
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS title VARCHAR(64) NOT NULL DEFAULT '${DEFAULT_TITLE_ID}';`,
  );
  await pool.query(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users (LOWER(username));`,
  );

  await pool.query(`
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
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_unlocks_user_id ON unlocks (user_id);
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS easter_eggs (
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      egg_id VARCHAR(64) NOT NULL,
      unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, egg_id)
    );
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_easter_eggs_user_id ON easter_eggs (user_id);
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS feedbacks (
      id UUID PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      username VARCHAR(20) NOT NULL,
      category VARCHAR(24) NOT NULL DEFAULT 'suggerimento',
      message TEXT NOT NULL,
      is_read BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_feedbacks_read_created
      ON feedbacks (is_read, created_at DESC);
  `);

  await pool.query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'feedbacks' AND column_name = 'nickname'
      ) THEN
        ALTER TABLE feedbacks RENAME COLUMN nickname TO username;
      END IF;
    END $$;
  `);
}

export async function findUserById(id: string): Promise<UserRecord | null> {
  const res = await pool.query<DbUserRow>(
    `SELECT * FROM users WHERE id = $1 LIMIT 1`,
    [id],
  );
  return res.rows[0] ? mapUserRow(res.rows[0]) : null;
}

export async function findUserByUsername(
  username: string,
): Promise<UserRecord | null> {
  const res = await pool.query<DbUserRow>(
    `SELECT * FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1`,
    [username.trim()],
  );
  return res.rows[0] ? mapUserRow(res.rows[0]) : null;
}

export async function createUser(input: {
  id: string;
  username: string;
  passwordHash: string;
  avatar?: AvatarConfig;
}): Promise<UserRecord> {
  const avatar = sanitizeAvatarConfig(input.avatar ?? DEFAULT_AVATAR);
  const res = await pool.query<DbUserRow>(
    `INSERT INTO users (id, username, password_hash, avatar_config, title, superuser_overrides)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6::jsonb)
     RETURNING *`,
    [
      input.id,
      input.username,
      input.passwordHash,
      JSON.stringify(avatar),
      DEFAULT_TITLE_ID,
      JSON.stringify(DEFAULT_SUPERUSER_OVERRIDES),
    ],
  );
  return mapUserRow(res.rows[0]);
}

export async function ensureSuperuser(
  id: string,
  username: string,
  passwordHash: string,
): Promise<void> {
  const existingByName = await findUserByUsername(username);
  if (existingByName && existingByName.id !== id) {
    await pool.query(
      `UPDATE users
       SET username = $2,
           password_hash = $3,
           is_superuser = TRUE,
           onboarding_completed = TRUE
       WHERE id = $1`,
      [existingByName.id, username, passwordHash],
    );
    return;
  }

  await pool.query(
    `INSERT INTO users (id, username, password_hash, avatar_config, is_superuser, onboarding_completed)
     VALUES ($1, $2, $3, $4::jsonb, TRUE, TRUE)
     ON CONFLICT (id) DO UPDATE SET
       username = EXCLUDED.username,
       password_hash = EXCLUDED.password_hash,
       is_superuser = TRUE`,
    [id, username, passwordHash, JSON.stringify(DEFAULT_AVATAR)],
  );
}

export async function markOnboardingCompleted(userId: string): Promise<void> {
  await pool.query(
    `UPDATE users SET onboarding_completed = TRUE WHERE id = $1`,
    [userId],
  );
}

export async function updateUserAvatar(
  userId: string,
  avatar: AvatarConfig,
): Promise<void> {
  await pool.query(`UPDATE users SET avatar_config = $2::jsonb WHERE id = $1`, [
    userId,
    JSON.stringify(sanitizeAvatarConfig(avatar)),
  ]);
}

export async function updateUserTitle(
  userId: string,
  titleId: string,
): Promise<void> {
  await pool.query(`UPDATE users SET title = $2 WHERE id = $1`, [
    userId,
    sanitizeTitleId(titleId),
  ]);
}

export async function updateSuperuserOverrides(
  userId: string,
  overrides: SuperuserOverrides,
): Promise<void> {
  await pool.query(
    `UPDATE users SET superuser_overrides = $2::jsonb WHERE id = $1`,
    [userId, JSON.stringify(sanitizeSuperuserOverrides(overrides))],
  );
}

export class DomainError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export async function activateUserPrestige(
  userId: string,
): Promise<UserRecord> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const lockedUserRes = await client.query<{
      prestige: number | null;
      is_superuser: boolean | null;
    }>(
      `SELECT prestige, is_superuser FROM users WHERE id = $1 FOR UPDATE`,
      [userId],
    );
    const lockedUser = lockedUserRes.rows[0];
    if (!lockedUser) {
      throw new DomainError(404, "Utente non trovato.");
    }

    const currentPrestige = Math.max(0, Number(lockedUser.prestige || 0));
    if (currentPrestige >= MAX_PRESTIGE) {
      throw new DomainError(
        400,
        `Hai già raggiunto il livello massimo di Prestigio (★P${MAX_PRESTIGE})!`,
      );
    }

    const xpRes = await client.query<{ cnt: number; earned: number }>(
      `SELECT COUNT(*)::int AS cnt, COALESCE(SUM(xp_earned), 0)::int AS earned
       FROM unlocks WHERE user_id = $1`,
      [userId],
    );
    const unlockedCount = Number(xpRes.rows[0]?.cnt || 0);
    const earnedPoiXp = Number(xpRes.rows[0]?.earned || 0);

    if (!lockedUser.is_superuser && unlockedCount < MARSALA_POIS.length) {
      throw new DomainError(
        403,
        `Devi prima completare tutti i ${MARSALA_POIS.length} luoghi di Marsala per attivare il Prestigio!`,
      );
    }

    await client.query(`DELETE FROM unlocks WHERE user_id = $1`, [userId]);

    const userRes = await client.query<DbUserRow>(
      `UPDATE users
       SET prestige = LEAST(prestige + 1, $2),
           bonus_xp = bonus_xp + $3
       WHERE id = $1
       RETURNING *`,
      [userId, MAX_PRESTIGE, earnedPoiXp],
    );

    await client.query("COMMIT");
    if (!userRes.rows[0]) {
      throw new DomainError(
        404,
        "Utente non trovato durante attivazione Prestigio.",
      );
    }
    return mapUserRow(userRes.rows[0]);
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function deleteUserAccount(userId: string): Promise<void> {
  await pool.query(`DELETE FROM users WHERE id = $1 AND is_superuser = FALSE`, [
    userId,
  ]);
}

export async function getUserUnlockSummaries(
  userId: string,
): Promise<Record<string, UnlockSummary>> {
  const res = await pool.query<{
    poi_id: string;
    xp_earned: number;
    is_holo: boolean;
    edition: string;
  }>(
    `SELECT poi_id, xp_earned, is_holo, edition FROM unlocks WHERE user_id = $1`,
    [userId],
  );

  const map: Record<string, UnlockSummary> = {};
  for (const r of res.rows) {
    const edition: CardEdition =
      r.edition === "golden_hour" || r.edition === "night"
        ? r.edition
        : "standard";
    map[r.poi_id] = {
      poiId: r.poi_id,
      xpEarned: Number(r.xp_earned || 0),
      isHolo: Boolean(r.is_holo),
      edition,
    };
  }
  return map;
}

export async function getUserUnlocks(
  userId: string,
): Promise<Record<string, UnlockRecord>> {
  const res = await pool.query<{
    poi_id: string;
    photo_data_url: string;
    lat: number;
    lng: number;
    accuracy: number;
    xp_earned: number;
    is_holo: boolean;
    edition: string;
    unlocked_at: Date | string;
  }>(`SELECT * FROM unlocks WHERE user_id = $1`, [userId]);

  const map: Record<string, UnlockRecord> = {};
  for (const r of res.rows) {
    const edition: CardEdition =
      r.edition === "golden_hour" || r.edition === "night"
        ? r.edition
        : "standard";
    map[r.poi_id] = {
      poiId: r.poi_id,
      photoDataUrl: r.photo_data_url,
      lat: Number(r.lat),
      lng: Number(r.lng),
      accuracy: Number(r.accuracy || 0),
      xpEarned: Number(r.xp_earned || 0),
      isHolo: Boolean(r.is_holo),
      edition,
      unlockedAt: new Date(r.unlocked_at).toISOString(),
    };
  }
  return map;
}

export async function upsertUnlock(
  userId: string,
  input: {
    poiId: string;
    photoDataUrl: string;
    lat: number;
    lng: number;
    accuracy: number;
    xpEarned: number;
    isHolo: boolean;
    edition: CardEdition;
  },
): Promise<UnlockRecord> {
  const res = await pool.query<{
    poi_id: string;
    photo_data_url: string;
    lat: number;
    lng: number;
    accuracy: number;
    xp_earned: number;
    is_holo: boolean;
    edition: string;
    unlocked_at: Date | string;
  }>(
    `INSERT INTO unlocks (user_id, poi_id, photo_data_url, lat, lng, accuracy, xp_earned, is_holo, edition, unlocked_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
     ON CONFLICT (user_id, poi_id) DO UPDATE SET
       photo_data_url = EXCLUDED.photo_data_url,
       lat = EXCLUDED.lat,
       lng = EXCLUDED.lng,
       accuracy = EXCLUDED.accuracy,
       xp_earned = GREATEST(unlocks.xp_earned, EXCLUDED.xp_earned),
       is_holo = unlocks.is_holo OR EXCLUDED.is_holo,
       edition = CASE
         WHEN EXCLUDED.edition <> 'standard' THEN EXCLUDED.edition
         ELSE unlocks.edition
       END,
       unlocked_at = NOW()
     RETURNING *`,
    [
      userId,
      input.poiId,
      input.photoDataUrl,
      input.lat,
      input.lng,
      input.accuracy,
      input.xpEarned,
      input.isHolo,
      input.edition,
    ],
  );

  const r = res.rows[0];
  return {
    poiId: r.poi_id,
    photoDataUrl: r.photo_data_url,
    lat: Number(r.lat),
    lng: Number(r.lng),
    accuracy: Number(r.accuracy || 0),
    xpEarned: Number(r.xp_earned || 0),
    isHolo: Boolean(r.is_holo),
    edition:
      r.edition === "golden_hour" || r.edition === "night"
        ? r.edition
        : "standard",
    unlockedAt: new Date(r.unlocked_at).toISOString(),
  };
}

export async function deleteUnlock(
  userId: string,
  poiId: string,
): Promise<void> {
  await pool.query(`DELETE FROM unlocks WHERE user_id = $1 AND poi_id = $2`, [
    userId,
    poiId,
  ]);
}

export async function deleteAllUnlocks(userId: string): Promise<void> {
  await pool.query(`DELETE FROM unlocks WHERE user_id = $1`, [userId]);
}

export async function claimDailyBountyReward(
  userId: string,
  todayStr: string,
  yesterdayStr: string,
): Promise<{
  claimedNow: boolean;
  bountyXpAwarded: number;
  bountyStreak: number;
  bonusXp: number;
}> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const userRes = await client.query<{
      bounty_streak: number | null;
      last_bounty_date: string | null;
      bonus_xp: number | null;
    }>(
      `SELECT bounty_streak, last_bounty_date, bonus_xp
       FROM users
       WHERE id = $1
       FOR UPDATE`,
      [userId],
    );

    const row = userRes.rows[0];
    if (!row) {
      await client.query("ROLLBACK");
      return {
        claimedNow: false,
        bountyXpAwarded: 0,
        bountyStreak: 0,
        bonusXp: 0,
      };
    }

    const currentStreak = Number(row.bounty_streak || 0);
    const currentBonusXp = Number(row.bonus_xp || 0);
    if (row.last_bounty_date === todayStr) {
      await client.query("COMMIT");
      return {
        claimedNow: false,
        bountyXpAwarded: 0,
        bountyStreak: currentStreak,
        bonusXp: currentBonusXp,
      };
    }

    const nextStreak =
      row.last_bounty_date === yesterdayStr ? currentStreak + 1 : 1;
    const award = nextStreak >= 3 ? 150 : 100;
    const nextBonusXp = currentBonusXp + award;

    await client.query(
      `UPDATE users
       SET bounty_streak = $2,
           last_bounty_date = $3,
           bonus_xp = $4
       WHERE id = $1`,
      [userId, nextStreak, todayStr, nextBonusXp],
    );

    await client.query("COMMIT");
    return {
      claimedNow: true,
      bountyXpAwarded: award,
      bountyStreak: nextStreak,
      bonusXp: nextBonusXp,
    };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function getUserEasterEggs(userId: string): Promise<string[]> {
  const res = await pool.query<{ egg_id: string }>(
    `SELECT egg_id FROM easter_eggs WHERE user_id = $1 ORDER BY unlocked_at ASC`,
    [userId],
  );
  return res.rows.map((r) => r.egg_id);
}

export async function addEasterEgg(
  userId: string,
  eggId: string,
): Promise<boolean> {
  const res = await pool.query(
    `INSERT INTO easter_eggs (user_id, egg_id)
     VALUES ($1, $2)
     ON CONFLICT (user_id, egg_id) DO NOTHING`,
    [userId, eggId],
  );
  return (res.rowCount || 0) > 0;
}

export async function removeEasterEgg(
  userId: string,
  eggId: string,
): Promise<void> {
  await pool.query(
    `DELETE FROM easter_eggs WHERE user_id = $1 AND egg_id = $2`,
    [userId, eggId],
  );
}

export async function setAllEasterEggs(
  userId: string,
  eggIds: string[],
): Promise<void> {
  for (const id of eggIds) {
    await addEasterEgg(userId, id);
  }
}

export async function clearAllEasterEggs(userId: string): Promise<void> {
  await pool.query(`DELETE FROM easter_eggs WHERE user_id = $1`, [userId]);
}

export async function createFeedback(input: {
  id: string;
  userId: string;
  username: string;
  category: FeedbackCategoryRecord;
  message: string;
}): Promise<void> {
  await pool.query(
    `INSERT INTO feedbacks (id, user_id, username, category, message)
     VALUES ($1, $2, $3, $4, $5)`,
    [input.id, input.userId, input.username, input.category, input.message],
  );
}

export async function touchUserLastFeedback(userId: string): Promise<string> {
  const res = await pool.query<{ last_feedback_at: Date | string }>(
    `UPDATE users SET last_feedback_at = NOW() WHERE id = $1 RETURNING last_feedback_at`,
    [userId],
  );
  return new Date(res.rows[0]?.last_feedback_at || Date.now()).toISOString();
}

export async function getAllFeedbacks(): Promise<FeedbackRecord[]> {
  const res = await pool.query<{
    id: string;
    user_id: string;
    username: string;
    category: FeedbackCategoryRecord;
    message: string;
    is_read: boolean;
    created_at: Date | string;
  }>(`SELECT * FROM feedbacks ORDER BY is_read ASC, created_at DESC LIMIT 200`);

  return res.rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    username: r.username,
    category: r.category,
    message: r.message,
    isRead: Boolean(r.is_read),
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export async function setFeedbackRead(
  feedbackId: string,
  isRead: boolean,
): Promise<void> {
  await pool.query(`UPDATE feedbacks SET is_read = $2 WHERE id = $1`, [
    feedbackId,
    isRead,
  ]);
}

export async function deleteFeedback(feedbackId: string): Promise<void> {
  await pool.query(`DELETE FROM feedbacks WHERE id = $1`, [feedbackId]);
}

export async function getLeaderboardRows(limit = 20): Promise<LeaderboardRow[]> {
  const eggIds = EASTER_EGGS.map((e) => e.id);
  const eggXps = EASTER_EGGS.map((e) => e.xp);

  const res = await pool.query<{
    username: string;
    avatar_config: unknown;
    title: string | null;
    prestige: number | null;
    bounty_streak: number | null;
    is_superuser: boolean | null;
    unlocked_count: number;
    easter_egg_count: number;
    total_xp: number;
  }>(
    `
    WITH egg_catalog AS (
      SELECT * FROM unnest($1::text[], $2::int[]) AS t(id, xp)
    )
    SELECT
      u.username,
      u.avatar_config,
      u.title,
      u.prestige,
      u.bounty_streak,
      u.is_superuser,
      COALESCE(un.unlocked_count, 0)::int AS unlocked_count,
      COALESCE(ee.egg_count, 0)::int AS easter_egg_count,
      (
        COALESCE(u.bonus_xp, 0) +
        COALESCE(un.poi_xp, 0) +
        COALESCE(ee.egg_xp, 0)
      )::int AS total_xp
    FROM users u
    LEFT JOIN (
      SELECT user_id, COUNT(*)::int AS unlocked_count, COALESCE(SUM(xp_earned), 0)::int AS poi_xp
      FROM unlocks
      GROUP BY user_id
    ) un ON un.user_id = u.id
    LEFT JOIN (
      SELECT
        e.user_id,
        COUNT(*)::int AS egg_count,
        COALESCE(SUM(ec.xp), 0)::int AS egg_xp
      FROM easter_eggs e
      LEFT JOIN egg_catalog ec ON ec.id = e.egg_id
      GROUP BY e.user_id
    ) ee ON ee.user_id = u.id
    ORDER BY total_xp DESC, COALESCE(u.prestige, 0) DESC, unlocked_count DESC, u.created_at ASC
    LIMIT $3
    `,
    [eggIds, eggXps, limit],
  );

  return res.rows.map((r) => ({
    username: r.username,
    avatar: sanitizeAvatarConfig(r.avatar_config),
    title: sanitizeTitleId(r.title),
    prestige: Number(r.prestige || 0),
    bountyStreak: Number(r.bounty_streak || 0),
    isSuperuser: Boolean(r.is_superuser),
    unlockedCount: Number(r.unlocked_count || 0),
    easterEggCount: Number(r.easter_egg_count || 0),
    totalXp: Number(r.total_xp || 0),
  }));
}
