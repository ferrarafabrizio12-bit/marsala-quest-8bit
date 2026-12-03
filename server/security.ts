import type { CardEdition } from "../shared/pois.js";

export const MAX_PHOTO_DATA_URL_LENGTH = 1_800_000;
export const MAX_TILE_BYTES = 1_048_576; // 1 MB

export const USERNAME_REGEX = /^[a-zA-Z0-9._-]+$/;
export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SAFE_RASTER_DATA_URL_REGEX =
  /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;

const STRICT_INT_REGEX = /^\d+$/;

const WEAK_PLACEHOLDER_SECRETS = new Set([
  "inserisci-una-chiave-casuale-di-almeno-32-caratteri",
  "dev-only-lilibeo-secret-not-for-prod",
  "changeme",
  "secret",
]);

/** Ensures req.body is a non-null plain object (rejecting arrays and primitives). */
export function isPlainObject(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw);
}

/** Strips ASCII control characters while preserving printable text and newlines. */
export function sanitizeControlChars(value: string): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}

/** Validates a single finite coordinate component within [min, max]. */
export function isValidCoordComponent(
  val: unknown,
  min: number,
  max: number,
): val is number {
  return (
    typeof val === "number" &&
    Number.isFinite(val) &&
    val >= min &&
    val <= max
  );
}

/** Validates geographic coordinates within standard WGS84 bounds. */
export function isValidCoordinate(lat: unknown, lng: unknown): boolean {
  return (
    isValidCoordComponent(lat, -90, 90) &&
    isValidCoordComponent(lng, -180, 180)
  );
}

/** Clamps reported GPS accuracy in meters to a safe integer range for PostgreSQL INTEGER. */
export function clampAccuracy(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(100_000, Math.round(raw)));
}

/** Validates a client-uploaded raster Data URL (JPEG, PNG, WebP) by regex, size, and magic bytes. */
export function isValidClientPhotoDataUrl(raw: unknown): raw is string {
  if (
    typeof raw !== "string" ||
    raw.length === 0 ||
    raw.length > MAX_PHOTO_DATA_URL_LENGTH ||
    !SAFE_RASTER_DATA_URL_REGEX.test(raw)
  ) {
    return false;
  }

  const commaIdx = raw.indexOf(",");
  if (commaIdx < 0) return false;

  const base64Payload = raw.slice(commaIdx + 1);
  if (base64Payload.length < 16 || base64Payload.length % 4 !== 0) {
    return false;
  }

  const headerChunk = Buffer.from(base64Payload.slice(0, 24), "base64");
  if (headerChunk.length < 12) return false;

  const isJpeg =
    headerChunk[0] === 0xff &&
    headerChunk[1] === 0xd8 &&
    headerChunk[2] === 0xff;
  const isPng =
    headerChunk[0] === 0x89 &&
    headerChunk[1] === 0x50 &&
    headerChunk[2] === 0x4e &&
    headerChunk[3] === 0x47 &&
    headerChunk[4] === 0x0d &&
    headerChunk[5] === 0x0a &&
    headerChunk[6] === 0x1a &&
    headerChunk[7] === 0x0a;
  const isWebp =
    headerChunk[0] === 0x52 &&
    headerChunk[1] === 0x49 &&
    headerChunk[2] === 0x46 &&
    headerChunk[3] === 0x46 &&
    headerChunk[8] === 0x57 &&
    headerChunk[9] === 0x45 &&
    headerChunk[10] === 0x42 &&
    headerChunk[11] === 0x50;

  return isJpeg || isPng || isWebp;
}

/** Validates raw image buffer magic bytes for PNG or JPEG map tiles. */
export function isValidImageBuffer(buf: Buffer): boolean {
  if (buf.length < 100 || buf.length > MAX_TILE_BYTES) return false;
  const isPng =
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  return isPng || isJpeg;
}

/** Parses and validates OSM tile coordinates restricted strictly to the Marsala area. */
export function parseValidMarsalaTile(
  rawZ: string | undefined,
  rawX: string | undefined,
  rawYPng: string | undefined,
): { z: number; x: number; y: number } | null {
  const zStr = String(rawZ ?? "");
  const xStr = String(rawX ?? "");
  const yStr = String(rawYPng ?? "").replace(/\.png$/i, "");

  if (
    !STRICT_INT_REGEX.test(zStr) ||
    !STRICT_INT_REGEX.test(xStr) ||
    !STRICT_INT_REGEX.test(yStr)
  ) {
    return null;
  }

  const z = Number(zStr);
  const x = Number(xStr);
  const y = Number(yStr);

  if (z < 10 || z > 16) return null;
  const n = Math.pow(2, z);
  if (x < 0 || x >= n || y < 0 || y >= n) return null;

  const tileLng = (x / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
  const tileLat = (latRad * 180) / Math.PI;

  const inMarsalaArea =
    tileLng >= 11.8 && tileLng <= 13.0 && tileLat >= 37.4 && tileLat <= 38.2;

  return inMarsalaArea ? { z, x, y } : null;
}

/**
 * Computes POI unlock XP safely without allowing infinite "+50 XP" farming
 * by alternating golden_hour and night editions on the same POI.
 */
export function computeSafeUnlockXp(params: {
  poiBaseXp: number;
  prestige: number;
  prevXpEarned?: number;
  edition: CardEdition;
}): { earnedXp: number; editionBonusXp: number } {
  const baseXp =
    params.prestige > 0
      ? Math.round(params.poiBaseXp * (1 + params.prestige * 0.25))
      : params.poiBaseXp;

  const targetWithEdition = baseXp + (params.edition !== "standard" ? 50 : 0);
  const prevXp = params.prevXpEarned ?? 0;
  const earnedXp = Math.max(prevXp, targetWithEdition);
  const baselineForBonus = Math.max(prevXp, baseXp);
  const editionBonusXp = Math.max(0, earnedXp - baselineForBonus);

  return { earnedXp, editionBonusXp };
}

/** Parses comma-separated CORS origins into normalized origin strings. */
export function parseAllowedOrigins(rawFrontendUrl: string | undefined): string[] {
  return (rawFrontendUrl || "http://localhost:5173")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      try {
        return new URL(entry).origin;
      } catch {
        return entry.replace(/\/+$/, "");
      }
    });
}

export function isLocalNetworkOrigin(origin: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3})(:\d+)?$/.test(
    origin,
  );
}

/** Evaluates whether a request Origin header is permitted by CORS policy. */
export function isOriginAllowed(
  origin: string | undefined,
  allowedOrigins: string[],
  isProd: boolean,
): boolean {
  if (!origin) return true;
  let normalized: string;
  try {
    normalized = new URL(origin).origin;
  } catch {
    return false;
  }
  if (allowedOrigins.includes(normalized)) return true;
  if (!isProd && isLocalNetworkOrigin(normalized)) return true;
  return false;
}

/** Validates critical security environment variables on boot. */
export function validateSecurityEnv(env: {
  isProd: boolean;
  jwtSecret: string;
  frontendUrl?: string;
  superuserUsername?: string;
  superuserPassword?: string;
}): { warnings: string[] } {
  const warnings: string[] = [];

  if (!env.jwtSecret || WEAK_PLACEHOLDER_SECRETS.has(env.jwtSecret)) {
    if (env.isProd) {
      throw new Error(
        "JWT_SECRET non configurata o impostata su un valore di esempio in produzione.",
      );
    }
  }

  if (env.isProd && env.jwtSecret.length < 32) {
    throw new Error(
      "JWT_SECRET troppo corta in produzione: usa almeno 32 caratteri casuali.",
    );
  }

  if (env.isProd) {
    if (!env.frontendUrl || env.frontendUrl.includes("localhost")) {
      warnings.push(
        "FRONTEND_URL mancante o puntata a localhost in produzione: le richieste browser CORS verranno bloccate.",
      );
    }
    if (
      env.superuserUsername &&
      env.superuserPassword &&
      (env.superuserPassword.length < 12 ||
        env.superuserPassword === "inserisci-password-sicura")
    ) {
      warnings.push(
        "SUPERUSER_PASSWORD debole o segnaposto in produzione: usa almeno 12 caratteri complessi.",
      );
    }
  }

  return { warnings };
}
