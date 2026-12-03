import test from "node:test";
import assert from "node:assert/strict";
import {
  EASTER_EGGS,
  MARSALA_POIS,
  bearingDegrees,
  getAdaptiveFogRadiusMeters,
  getCurrentCardEdition,
  getDailyBountyPoiId,
  getEffectiveUnlockRadius,
  getItalyDateString,
  getPreviousDateString,
  haversineMeters,
} from "../shared/pois.js";
import {
  COSMETICS_CATALOG,
  DEFAULT_AVATAR,
  MAX_PRESTIGE,
  PLAYER_TITLES,
  getTitleById,
  isCosmeticUnlocked,
  isTitleUnlocked,
  sanitizeAvatarConfig,
  sanitizeSuperuserOverrides,
} from "../shared/cosmetics.js";

test("MARSALA_POIS has 20 unique POIs within Marsala bounds", () => {
  assert.equal(MARSALA_POIS.length, 20);
  const ids = new Set(MARSALA_POIS.map((p) => p.id));
  assert.equal(ids.size, 20);
  for (const poi of MARSALA_POIS) {
    assert.ok(poi.lat >= 37.7 && poi.lat <= 37.95, `Invalid lat for ${poi.id}`);
    assert.ok(poi.lng >= 12.37 && poi.lng <= 12.57, `Invalid lng for ${poi.id}`);
    assert.ok(getAdaptiveFogRadiusMeters(poi) >= 180);
  }
});

test("EASTER_EGGS has 9 unique secrets", () => {
  assert.equal(EASTER_EGGS.length, 9);
  const ids = new Set(EASTER_EGGS.map((e) => e.id));
  assert.equal(ids.size, 9);
});

test("haversineMeters and prestige unlock radius behave accurately", () => {
  const zero = haversineMeters(37.79909, 12.43432, 37.79909, 12.43432);
  assert.ok(zero < 0.01);

  const duomo = MARSALA_POIS[0];
  assert.equal(getEffectiveUnlockRadius(duomo, 0), duomo.unlockRadiusMeters);
  assert.ok(getEffectiveUnlockRadius(duomo, 1) < duomo.unlockRadiusMeters);
  assert.ok(getEffectiveUnlockRadius(duomo, 1) >= 35);
});

test("daily bounty selection is deterministic for a given Italy date", () => {
  const dateStr = getItalyDateString(new Date("2026-07-15T12:00:00Z"));
  assert.equal(dateStr, "2026-07-15");
  assert.equal(getPreviousDateString("2026-03-01"), "2026-02-28");
  assert.equal(getPreviousDateString("2024-03-01"), "2024-02-29");
  assert.equal(getPreviousDateString("2026-10-26"), "2026-10-25");

  const north = Math.round(bearingDegrees(37.8, 12.43, 37.9, 12.43));
  const east = Math.round(bearingDegrees(37.8, 12.43, 37.8, 12.53));
  assert.equal(north, 0);
  assert.equal(east, 90);
  const poiA = getDailyBountyPoiId(dateStr);
  const poiB = getDailyBountyPoiId(dateStr);
  assert.equal(poiA, poiB);
  assert.ok(MARSALA_POIS.some((p) => p.id === poiA));
});

test("getCurrentCardEdition respects theme overrides and Italy hours", () => {
  assert.equal(getCurrentCardEdition("sunset"), "golden_hour");
  assert.equal(getCurrentCardEdition("night"), "night");
  // 18:00 Europe/Rome in summer (UTC+2) = 16:00Z
  assert.equal(
    getCurrentCardEdition(undefined, new Date("2026-07-15T16:00:00Z")),
    "golden_hour",
  );
  // 22:00 Europe/Rome in summer (UTC+2) = 20:00Z
  assert.equal(
    getCurrentCardEdition(undefined, new Date("2026-07-15T20:00:00Z")),
    "night",
  );
  // 12:00 Europe/Rome in summer (UTC+2) = 10:00Z
  assert.equal(
    getCurrentCardEdition(undefined, new Date("2026-07-15T10:00:00Z")),
    "standard",
  );
});

test("cosmetics and avatar sanitization prevent invalid/locked states", () => {
  const sanitized = sanitizeAvatarConfig({
    gender: "female",
    beard: "full",
    hat: "non-existent",
    skinTone: "invalid",
  });
  assert.equal(sanitized.gender, "female");
  assert.equal(sanitized.beard, "none");
  assert.equal(sanitized.hat, DEFAULT_AVATAR.hat);
  assert.equal(sanitized.skinTone, DEFAULT_AVATAR.skinTone);

  const suCrown = COSMETICS_CATALOG.find((c) => c.id === "hat-su-crown")!;
  assert.equal(isCosmeticUnlocked(suCrown, 20, [], MAX_PRESTIGE, undefined, false), false);
  assert.equal(isCosmeticUnlocked(suCrown, 0, [], 0, undefined, true), true);

  const immortalTitle = getTitleById("title-immortale");
  assert.equal(
    isTitleUnlocked(immortalTitle, {
      unlockedCardsCount: 19,
      easterEggs: [],
      prestige: MAX_PRESTIGE,
      bountyStreak: 0,
      editionsOwned: [],
    }),
    false,
  );
  assert.equal(
    isTitleUnlocked(immortalTitle, {
      unlockedCardsCount: 20,
      easterEggs: [],
      prestige: MAX_PRESTIGE,
      bountyStreak: 0,
      editionsOwned: [],
    }),
    true,
  );

  const overrides = sanitizeSuperuserOverrides({
    unlockedCosmetics: ["hat-straw", "bad-id", "hat-straw"],
    lockedTitles: [PLAYER_TITLES[1].id, "nope"],
  });
  assert.deepEqual(overrides.unlockedCosmetics, ["hat-straw"]);
  assert.deepEqual(overrides.lockedTitles, [PLAYER_TITLES[1].id]);
});
