import test from "node:test";
import assert from "node:assert/strict";
import {
  clampAccuracy,
  computeSafeUnlockXp,
  isOriginAllowed,
  isPlainObject,
  isValidClientPhotoDataUrl,
  isValidCoordinate,
  isValidImageBuffer,
  parseAllowedOrigins,
  parseValidMarsalaTile,
  sanitizeControlChars,
  validateSecurityEnv,
} from "../server/security.js";

test("isPlainObject rejects arrays, primitives, and null", () => {
  assert.equal(isPlainObject({ a: 1 }), true);
  assert.equal(isPlainObject([]), false);
  assert.equal(isPlainObject(null), false);
  assert.equal(isPlainObject("str"), false);
  assert.equal(isPlainObject(42), false);
});

test("sanitizeControlChars strips dangerous control characters", () => {
  assert.equal(sanitizeControlChars("Ciao\u0000Mondo\u0007!\nOK"), "CiaoMondo!\nOK");
});

test("isValidCoordinate and clampAccuracy validate WGS84 and integer bounds", () => {
  assert.equal(isValidCoordinate(37.799, 12.434), true);
  assert.equal(isValidCoordinate(91, 12.434), false);
  assert.equal(isValidCoordinate(37.799, -181), false);
  assert.equal(isValidCoordinate(NaN, 12.434), false);
  assert.equal(isValidCoordinate("37.8", "12.4"), false);

  assert.equal(clampAccuracy(-50), 0);
  assert.equal(clampAccuracy(12.6), 13);
  assert.equal(clampAccuracy(1e15), 100_000);
  assert.equal(clampAccuracy("bad"), 0);
});

test("isValidClientPhotoDataUrl accepts valid PNG/JPEG/WebP and rejects SVG/spoofed headers", () => {
  const validPngHeader = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    0x49, 0x48, 0x44, 0x52,
  ]).toString("base64");
  const validJpegHeader = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  ]).toString("base64");
  const validWebpHeader = Buffer.from([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  ]).toString("base64");

  assert.equal(
    isValidClientPhotoDataUrl(`data:image/png;base64,${validPngHeader}`),
    true,
  );
  assert.equal(
    isValidClientPhotoDataUrl(`data:image/jpeg;base64,${validJpegHeader}`),
    true,
  );
  assert.equal(
    isValidClientPhotoDataUrl(`data:image/webp;base64,${validWebpHeader}`),
    true,
  );

  // Reject SVG XSS attempt
  assert.equal(
    isValidClientPhotoDataUrl("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="),
    false,
  );
  // Reject MIME spoofing (plain text claiming to be image/png)
  const fakePng = Buffer.from("<script>alert(1)</script>").toString("base64");
  assert.equal(isValidClientPhotoDataUrl(`data:image/png;base64,${fakePng}`), false);
});

test("isValidImageBuffer checks magic bytes and size bounds", () => {
  const validPng = Buffer.alloc(128, 0);
  validPng[0] = 0x89;
  validPng[1] = 0x50;
  validPng[2] = 0x4e;
  validPng[3] = 0x47;
  assert.equal(isValidImageBuffer(validPng), true);

  const tooSmall = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  assert.equal(isValidImageBuffer(tooSmall), false);

  const textPayload = Buffer.alloc(128, 0x41);
  assert.equal(isValidImageBuffer(textPayload), false);
});

test("parseValidMarsalaTile restricts zoom, format, and Marsala bounding box", () => {
  // Marsala ~ 37.80, 12.43 at zoom 13 -> x=4378, y=3163
  assert.deepEqual(parseValidMarsalaTile("13", "4378", "3163.png"), {
    z: 13,
    x: 4378,
    y: 3163,
  });
  // Reject non-integer strings
  assert.equal(parseValidMarsalaTile("13.5", "4378", "3163.png"), null);
  assert.equal(parseValidMarsalaTile("13", "4378px", "3163.png"), null);
  // Reject zoom outside [10, 16]
  assert.equal(parseValidMarsalaTile("9", "273", "197.png"), null);
  assert.equal(parseValidMarsalaTile("17", "70059", "50615.png"), null);
  // Reject coordinates outside Marsala (e.g., 0,0)
  assert.equal(parseValidMarsalaTile("13", "0", "0.png"), null);
});

test("computeSafeUnlockXp prevents infinite +50 XP farming across editions", () => {
  // First unlock in standard -> 200 XP, 0 bonus
  const first = computeSafeUnlockXp({
    poiBaseXp: 200,
    prestige: 0,
    edition: "standard",
  });
  assert.deepEqual(first, { earnedXp: 200, editionBonusXp: 0 });

  // Re-shoot in golden_hour -> 250 XP, +50 bonus
  const golden = computeSafeUnlockXp({
    poiBaseXp: 200,
    prestige: 0,
    prevXpEarned: first.earnedXp,
    edition: "golden_hour",
  });
  assert.deepEqual(golden, { earnedXp: 250, editionBonusXp: 50 });

  // Re-shoot in night -> still capped at 250 XP, 0 extra bonus (no farming!)
  const night = computeSafeUnlockXp({
    poiBaseXp: 200,
    prestige: 0,
    prevXpEarned: golden.earnedXp,
    edition: "night",
  });
  assert.deepEqual(night, { earnedXp: 250, editionBonusXp: 0 });

  // Prestige 2 multiplier (1 + 2*0.25 = 1.5 -> 300) + night edition (+50 -> 350)
  const prestigeUnlock = computeSafeUnlockXp({
    poiBaseXp: 200,
    prestige: 2,
    edition: "night",
  });
  assert.deepEqual(prestigeUnlock, { earnedXp: 350, editionBonusXp: 50 });
});

test("CORS origin validation enforces allowed origins in production", () => {
  const allowed = parseAllowedOrigins(
    "https://marsala-quest-8bit.vercel.app/, https://custom.example.com",
  );
  assert.equal(
    isOriginAllowed("https://marsala-quest-8bit.vercel.app", allowed, true),
    true,
  );
  assert.equal(isOriginAllowed("https://evil.example.com", allowed, true), false);
  assert.equal(isOriginAllowed("http://localhost:5173", allowed, true), false);
  assert.equal(isOriginAllowed("http://localhost:5173", allowed, false), true);
  assert.equal(isOriginAllowed("not-a-url", allowed, true), false);
});

test("validateSecurityEnv rejects weak or missing JWT_SECRET in production", () => {
  assert.throws(() =>
    validateSecurityEnv({
      isProd: true,
      jwtSecret: "short",
      frontendUrl: "https://marsala-quest-8bit.vercel.app",
    }),
  );
  assert.throws(() =>
    validateSecurityEnv({
      isProd: true,
      jwtSecret: "inserisci-una-chiave-casuale-di-almeno-32-caratteri",
      frontendUrl: "https://marsala-quest-8bit.vercel.app",
    }),
  );
  const res = validateSecurityEnv({
    isProd: true,
    jwtSecret: "a".repeat(32),
    frontendUrl: "https://marsala-quest-8bit.vercel.app",
  });
  assert.equal(res.warnings.length, 0);
});
