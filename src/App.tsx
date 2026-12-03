import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  EASTER_EGGS,
  MARSALA_POIS,
  type PoiDefinition,
  getDailyBountyPoiId,
  getItalyDateString,
  getPreviousDateString,
} from "../shared/pois";
import {
  type AvatarConfig,
  COSMETICS_CATALOG,
  MAX_PRESTIGE,
  type SuperuserOverrides,
  getTitleById,
  hasCompletedMaxPrestige,
} from "../shared/cosmetics";
import {
  ApiError,
  api,
  getStoredToken,
  setOnUnauthorized,
  setStoredToken,
} from "./services/api";
import { useRealGps } from "./hooks/useRealGps";
import {
  isLilibeoNightHour,
  isStagnoneSunsetHour,
  useKonamiCode,
} from "./hooks/useEasterEggs";
import { type WalkingRouteData, fetchWalkingRoute } from "./utils/walkingRoute";
import { sound8bit } from "./utils/sound8bit";
import { AuthScreen } from "./components/AuthScreen";
import { MarsalaFogMap } from "./components/MarsalaFogMap";
import { WayfinderCompass } from "./components/WayfinderCompass";
import {
  BottomDock,
  DexModal,
  HudBar,
  LeaderboardModal,
} from "./components/HudAndDex";

const CameraCardModal = lazy(() =>
  import("./components/CameraCardModal").then((m) => ({
    default: m.CameraCardModal,
  })),
);
const LilibeoMedalModal = lazy(() =>
  import("./components/LilibeoMedalModal").then((m) => ({
    default: m.LilibeoMedalModal,
  })),
);
const AvatarWardrobeModal = lazy(() =>
  import("./components/AvatarWardrobeModal").then((m) => ({
    default: m.AvatarWardrobeModal,
  })),
);
const TravelPostcardModal = lazy(() =>
  import("./components/TravelPostcardModal").then((m) => ({
    default: m.TravelPostcardModal,
  })),
);
const OnboardingTutorialModal = lazy(() =>
  import("./components/OnboardingTutorialModal").then((m) => ({
    default: m.OnboardingTutorialModal,
  })),
);
const InfoFeedbackModal = lazy(() =>
  import("./components/InfoFeedbackModal").then((m) => ({
    default: m.InfoFeedbackModal,
  })),
);
import type {
  DailyBountyInfo,
  LeaderboardEntry,
  RetroTheme,
  UnlockData,
  UserProfile,
} from "./types/game";

function buildFallbackDailyBounty(
  lastBountyDate?: string | null,
  bountyStreak = 0,
): DailyBountyInfo {
  const today = getItalyDateString();
  const yesterday = getPreviousDateString(today);
  const completedToday = lastBountyDate === today;
  const nextStreak = completedToday
    ? bountyStreak
    : lastBountyDate === yesterday
      ? bountyStreak + 1
      : 1;
  return {
    poiId: getDailyBountyPoiId(today),
    date: today,
    completedToday,
    bonusXp: nextStreak >= 3 ? 150 : 100,
  };
}

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState(true);
  const [slowBoot, setSlowBoot] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [unlocks, setUnlocks] = useState<Record<string, UnlockData>>({});
  const [easterEggs, setEasterEggs] = useState<string[]>([]);
  const [dailyBounty, setDailyBounty] = useState<DailyBountyInfo>(() =>
    buildFallbackDailyBounty(),
  );
  const [totalXp, setTotalXp] = useState(0);

  const [selectedPoi, setSelectedPoi] = useState<PoiDefinition | null>(null);
  const [navTargetPoi, setNavTargetPoi] = useState<PoiDefinition | null>(null);
  const [walkingRoute, setWalkingRoute] = useState<WalkingRouteData | null>(
    null,
  );
  const [justSyncedPoiId, setJustSyncedPoiId] = useState<string | null>(null);
  const [showDex, setShowDex] = useState(false);
  const [showWardrobe, setShowWardrobe] = useState(false);
  const [showPostcard, setShowPostcard] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [showMedal, setShowMedal] = useState(false);
  const [showPrestigeConfirm, setShowPrestigeConfirm] = useState(false);
  const [activatingPrestige, setActivatingPrestige] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [showInfoModal, setShowInfoModal] = useState(false);

  const [sortByNearest, setSortByNearest] = useState<boolean>(
    () => localStorage.getItem("marsala_filter_nearest") === "1",
  );
  const [onlyMissing, setOnlyMissing] = useState<boolean>(
    () => localStorage.getItem("marsala_filter_only_missing") === "1",
  );

  const [theme, setTheme] = useState<RetroTheme>("default");
  const [crtEnabled, setCrtEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem("marsala_crt") !== "0";
    } catch {
      return true;
    }
  });
  const [muted, setMuted] = useState<boolean>(() => {
    try {
      const isMuted = localStorage.getItem("marsala_muted") === "1";
      sound8bit.muted = isMuted;
      return isMuted;
    } catch {
      return false;
    }
  });
  const [toast, setToast] = useState<string | null>(null);

  const [showShips1860, setShowShips1860] = useState(false);
  const [showPunicShip, setShowPunicShip] = useState(false);
  const [showStagnoneKites, setShowStagnoneKites] = useState(false);
  const [sibillaDialog, setSibillaDialog] = useState(false);

  const titleTapsRef = useRef(0);
  const skyTapsRef = useRef(0);
  const radarTapsRef = useRef(0);
  const progressTapsRef = useRef(0);
  const fitMapTapsRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const syncPulseTimerRef = useRef<number | null>(null);
  const shipsTimerRef = useRef<number | null>(null);
  const punicTimerRef = useRef<number | null>(null);
  const kitesTimerRef = useRef<number | null>(null);

  const gps = useRealGps(Boolean(user));
  const unlockedCount = Object.keys(unlocks).length;
  const isCompleted = unlockedCount >= MARSALA_POIS.length;
  const editionsOwned = Object.values(unlocks).map((u) => u.edition);

  const toggleSortByNearest = useCallback(() => {
    setSortByNearest((prev) => {
      const next = !prev;
      localStorage.setItem("marsala_filter_nearest", next ? "1" : "0");
      return next;
    });
  }, []);

  const toggleOnlyMissing = useCallback(() => {
    setOnlyMissing((prev) => {
      const next = !prev;
      localStorage.setItem("marsala_filter_only_missing", next ? "1" : "0");
      return next;
    });
  }, []);

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4800);
  }, []);

  const clearUserSession = useCallback(() => {
    setStoredToken(null);
    setUser(null);
    setUnlocks({});
    setEasterEggs([]);
    setDailyBounty(buildFallbackDailyBounty());
    setNavTargetPoi(null);
    setWalkingRoute(null);
    setTotalXp(0);
    setSelectedPoi(null);
    setShowDex(false);
    setShowWardrobe(false);
    setShowPostcard(false);
    setShowLeaderboard(false);
    setShowMedal(false);
    setShowPrestigeConfirm(false);
    setShowTutorial(false);
    setShowInfoModal(false);
    setTheme("default");
  }, []);

  useEffect(() => {
    setOnUnauthorized((msg) => {
      clearUserSession();
      showToast(`🔑 ${msg || "Sessione scaduta. Effettua di nuovo il login."}`);
    });
    return () => setOnUnauthorized(null);
  }, [clearUserSession, showToast]);

  useEffect(() => {
    return () => {
      [
        toastTimerRef,
        syncPulseTimerRef,
        shipsTimerRef,
        punicTimerRef,
        kitesTimerRef,
      ].forEach((ref) => {
        if (ref.current !== null) window.clearTimeout(ref.current);
      });
    };
  }, []);

  const loadProgress = useCallback(
    async (hasActiveUser = false) => {
      setBootError(null);
      const timer = setTimeout(() => setSlowBoot(true), 3000);
      try {
        const data = await api.getProgress();
        setUser(data.user);
        setUnlocks(data.unlocks);
        setEasterEggs(data.easterEggs);
        setDailyBounty(
          data.dailyBounty ??
            buildFallbackDailyBounty(
              data.user.lastBountyDate,
              data.user.bountyStreak,
            ),
        );
        setTotalXp(data.totalXp);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "";
        const isAuthFailure =
          (err instanceof ApiError &&
            (err.status === 401 || err.status === 404)) ||
          /token|sessione|login|utente non trovato|non valida|401|404/i.test(
            msg,
          );
        if (isAuthFailure) {
          clearUserSession();
        } else if (hasActiveUser) {
          showToast(
            msg || "Errore sincronizzazione progressi. Riprova tra poco.",
          );
        } else {
          setBootError(
            msg || "Impossibile contattare il server. Controlla la connessione.",
          );
        }
      } finally {
        clearTimeout(timer);
        setSlowBoot(false);
        setBooting(false);
      }
    },
    [clearUserSession, showToast],
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (showTutorial) return;
      if (sibillaDialog) setSibillaDialog(false);
      else if (showPrestigeConfirm && !activatingPrestige)
        setShowPrestigeConfirm(false);
      else if (showInfoModal) setShowInfoModal(false);
      else if (showMedal) setShowMedal(false);
      else if (showLeaderboard) setShowLeaderboard(false);
      else if (showPostcard) setShowPostcard(false);
      else if (showWardrobe) setShowWardrobe(false);
      else if (showDex) setShowDex(false);
      else if (selectedPoi) setSelectedPoi(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    showTutorial,
    sibillaDialog,
    showPrestigeConfirm,
    activatingPrestige,
    showInfoModal,
    showMedal,
    showLeaderboard,
    showPostcard,
    showWardrobe,
    showDex,
    selectedPoi,
  ]);

  useEffect(() => {
    if (getStoredToken()) void loadProgress();
    else setBooting(false);
  }, [loadProgress]);

  useEffect(() => {
    if (user && user.onboardingCompleted === false) {
      setShowTutorial(true);
    }
  }, [user?.id, user?.onboardingCompleted]);

  const handleFinishTutorial = async () => {
    setShowTutorial(false);
    if (user && user.onboardingCompleted === false) {
      setUser((prev) => (prev ? { ...prev, onboardingCompleted: true } : prev));
      try {
        await api.completeOnboarding();
      } catch {
        // Ignora errore temporaneo di rete
      }
    }
  };

  useEffect(() => {
    if (!navTargetPoi || gps.lat === null || gps.lng === null) {
      setWalkingRoute(null);
      return;
    }

    let cancelled = false;
    void fetchWalkingRoute(
      gps.lat,
      gps.lng,
      navTargetPoi.lat,
      navTargetPoi.lng,
    ).then((route) => {
      if (!cancelled) setWalkingRoute(route);
    });

    return () => {
      cancelled = true;
    };
  }, [navTargetPoi, gps.lat, gps.lng]);

  const triggerEasterEgg = useCallback(
    async (eggId: string) => {
      if (!user) return;
      sound8bit.prime();
      sound8bit.easterEgg();
      try {
        const res = await api.claimEasterEgg(eggId);
        setEasterEggs(res.easterEggs);
        setTotalXp(res.totalXp);
        const def = EASTER_EGGS.find((e) => e.id === eggId);
        if (def) {
          const rewardItems = COSMETICS_CATALOG.filter(
            (c) =>
              c.requirement.type === "easter_egg" &&
              c.requirement.eggId === eggId,
          );
          if (res.isNew && rewardItems.length > 0) {
            setTimeout(() => sound8bit.claimReward(), 520);
          }
          const rewardSuffix =
            res.isNew && rewardItems.length > 0
              ? ` • 👕 Sbloccato in LOOK: ${rewardItems.map((r) => r.name).join(" + ")}!`
              : "";
          showToast(
            res.isNew
              ? `🎉 SEGRETO: ${def.badge} ${def.title} (+${def.xp} XP)${rewardSuffix}`
              : `${def.badge} ${def.title} attivo!`,
          );
        }
      } catch {
        // Ignora se offline
      }
    },
    [user, showToast],
  );

  const activateGameBoy = useCallback(() => {
    setTheme((prev) => (prev === "gameboy" ? "default" : "gameboy"));
    void triggerEasterEgg("konami-gameboy");
  }, [triggerEasterEgg]);

  useKonamiCode(activateGameBoy);

  useEffect(() => {
    if (!user) return;
    if (isStagnoneSunsetHour() && !easterEggs.includes("tramonto-stagnone")) {
      setTheme("sunset");
      void triggerEasterEgg("tramonto-stagnone");
    } else if (isLilibeoNightHour() && !easterEggs.includes("notte-lilibeo")) {
      setTheme("night");
      void triggerEasterEgg("notte-lilibeo");
    }
  }, [user, easterEggs, triggerEasterEgg]);

  const handleToggleMute = () => {
    const next = !muted;
    sound8bit.muted = next;
    setMuted(next);
    try {
      localStorage.setItem("marsala_muted", next ? "1" : "0");
    } catch {
      // Ignora errori storage
    }
    if (!next) {
      sound8bit.prime();
      sound8bit.click();
    }
  };

  const handleToggleCrt = () => {
    sound8bit.click();
    setCrtEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("marsala_crt", next ? "1" : "0");
      } catch {
        // Ignora errori storage
      }
      return next;
    });
  };

  const handleTitleTap = () => {
    sound8bit.prime();
    titleTapsRef.current += 1;
    if (titleTapsRef.current >= 7) {
      titleTapsRef.current = 0;
      activateGameBoy();
    }
  };

  const handleSkyTap = () => {
    sound8bit.click();
    skyTapsRef.current += 1;
    if (skyTapsRef.current >= 3) {
      skyTapsRef.current = 0;
      setTheme((prev) => (prev === "sunset" ? "default" : "sunset"));
      void triggerEasterEgg("tramonto-stagnone");
    }
  };

  const handleProgressTap = () => {
    sound8bit.click();
    progressTapsRef.current += 1;
    if (progressTapsRef.current >= 4) {
      progressTapsRef.current = 0;
      setTheme((prev) => (prev === "night" ? "default" : "night"));
      void triggerEasterEgg("notte-lilibeo");
    }
  };

  const handleFitMarsalaTap = () => {
    sound8bit.prime();
    fitMapTapsRef.current += 1;
    if (fitMapTapsRef.current >= 5) {
      fitMapTapsRef.current = 0;
      setShowStagnoneKites(true);
      void triggerEasterEgg("vento-stagnone");
      if (kitesTimerRef.current !== null) {
        window.clearTimeout(kitesTimerRef.current);
      }
      kitesTimerRef.current = window.setTimeout(
        () => setShowStagnoneKites(false),
        6200,
      );
    }
  };

  const handleRadarTap = () => {
    sound8bit.click();
    void gps.requestCompassPermission();
    if (gps.status !== "LOCKED") {
      gps.retry();
      return;
    }
    radarTapsRef.current += 1;
    if (radarTapsRef.current >= 5) {
      radarTapsRef.current = 0;
      setSibillaDialog(true);
      void triggerEasterEgg("oracolo-sibilla");
    }
  };

  const handleTrigger1860 = () => {
    setShowDex(false);
    setShowShips1860(true);
    void triggerEasterEgg("sbarco-1860");
    if (shipsTimerRef.current !== null) {
      window.clearTimeout(shipsTimerRef.current);
    }
    shipsTimerRef.current = window.setTimeout(
      () => setShowShips1860(false),
      6800,
    );
  };

  const handleTriggerPunic = () => {
    setShowDex(false);
    setShowPunicShip(true);
    void triggerEasterEgg("nave-punica");
    if (punicTimerRef.current !== null) {
      window.clearTimeout(punicTimerRef.current);
    }
    punicTimerRef.current = window.setTimeout(
      () => setShowPunicShip(false),
      6800,
    );
  };

  const handleSaveAvatar = async (nextAvatar: AvatarConfig) => {
    sound8bit.prime();
    const res = await api.updateAvatar(nextAvatar);
    setUser((prev) => (prev ? { ...prev, avatar: res.avatar } : prev));
    sound8bit.claimReward();
    showToast("👕 Nuovo look salvato su mappa e classifica!");
  };

  const handleSaveTitle = async (nextTitleId: string) => {
    sound8bit.prime();
    const res = await api.updateTitle(nextTitleId);
    const titleObj = getTitleById(res.title);
    setUser((prev) => (prev ? { ...prev, title: res.title } : prev));
    sound8bit.claimReward();
    showToast(`🏷️ Titolo equipaggiato: ${titleObj.icon} ${titleObj.label}`);
  };

  const handleSaveSuperuserOverrides = async (
    nextOverrides: SuperuserOverrides,
    nextAvatar: AvatarConfig,
    nextTitle: string,
  ) => {
    sound8bit.prime();
    const res = await api.updateSuperuserOverrides({
      overrides: nextOverrides,
      avatar: nextAvatar,
      title: nextTitle,
    });
    setUser(res.user);
    const wearingCreatorItem =
      nextTitle === "title-creator-su" ||
      nextAvatar.hat === "hat-su-crown" ||
      nextAvatar.glasses === "glasses-su-matrix" ||
      nextAvatar.top === "top-su-architect" ||
      nextAvatar.bottom === "bottom-su-architect";
    if (wearingCreatorItem) sound8bit.creatorSupreme();
    else sound8bit.claimReward();
    showToast("⚡ Look, titoli e permessi Superuser aggiornati!");
  };

  const handleConfirmPrestige = async () => {
    sound8bit.prime();
    if (!user || user.prestige >= MAX_PRESTIGE) {
      setShowPrestigeConfirm(false);
      return;
    }
    setActivatingPrestige(true);
    try {
      const res = await api.activatePrestige();
      setUser(res.user);
      setUnlocks(res.unlocks);
      setEasterEggs(res.easterEggs);
      setDailyBounty(
        res.dailyBounty ??
          buildFallbackDailyBounty(
            res.user.lastBountyDate,
            res.user.bountyStreak,
          ),
      );
      setTotalXp(res.totalXp);
      setNavTargetPoi(null);
      setWalkingRoute(null);
      setShowPrestigeConfirm(false);
      sound8bit.prestigeActivate();
      showToast(
        res.user.prestige >= MAX_PRESTIGE
          ? `⚜️ PRESTIGIO FINALE ★${MAX_PRESTIGE}/${MAX_PRESTIGE} ATTIVATO! Completa 20/20 per le ricompense Immortale!`
          : `⚡ PRESTIGIO ★${res.user.prestige}/${MAX_PRESTIGE} ATTIVATO! Card Olografiche & nuovi capi in LOOK!`,
      );
    } catch (err) {
      sound8bit.error();
      showToast(
        err instanceof Error ? err.message : "Errore attivazione Prestigio.",
      );
    } finally {
      setActivatingPrestige(false);
    }
  };

  const handleUnlockSubmit = async (photoDataUrl: string) => {
    if (!selectedPoi || !user) return;
    if (!user.isSuperuser && (gps.lat === null || gps.lng === null)) return;
    sound8bit.prime();

    const prevCount = Object.keys(unlocks).length;
    const res = await api.unlockPoi({
      poiId: selectedPoi.id,
      lat: gps.lat,
      lng: gps.lng,
      accuracy: gps.accuracy || 0,
      photoDataUrl,
      requestedEdition: theme,
    });

    const nextUnlocks = { ...unlocks, [selectedPoi.id]: res.unlock };
    const nextCount = Object.keys(nextUnlocks).length;
    const justHitMaxPrestige =
      prevCount < MARSALA_POIS.length &&
      hasCompletedMaxPrestige(res.user.prestige, nextCount);

    setUser(res.user);
    setUnlocks(nextUnlocks);
    setEasterEggs(res.easterEggs);
    setDailyBounty(
      res.dailyBounty ??
        buildFallbackDailyBounty(
          res.user.lastBountyDate,
          res.user.bountyStreak,
        ),
    );
    setTotalXp(res.totalXp);
    if (navTargetPoi?.id === selectedPoi.id) {
      setNavTargetPoi(null);
      setWalkingRoute(null);
    }
    setSelectedPoi(null);

    setJustSyncedPoiId(selectedPoi.id);

    const cardCosmetic =
      nextCount > prevCount && res.user.prestige === 0
        ? COSMETICS_CATALOG.find(
            (c) =>
              c.requirement.type === "cards" &&
              c.requirement.count === nextCount,
          )
        : undefined;

    if (justHitMaxPrestige) {
      sound8bit.immortalPrestige5();
      showToast(
        `⚜️ PRESTIGIO ★${MAX_PRESTIGE} COMPLETATO! Sbloccati: Immortale di Lilibeo ★5, Manto Imperiale ★5 e Medaglia ★5!`,
      );
    } else if (res.bountyClaimedNow) {
      sound8bit.bountyClaimed();
      showToast(
        `🎯 OBIETTIVO DEL GIORNO COMPLETATO (+${res.bountyXpAwarded} XP • Streak 🔥${res.user.bountyStreak}d)!`,
      );
    } else if (res.editionBonusXp > 0) {
      sound8bit.specialEdition();
      const edLabel =
        res.unlock.edition === "golden_hour"
          ? "🌅 GOLDEN HOUR"
          : "🌙 NIGHT EDITION";
      showToast(
        `${edLabel} SBLOCCATA: ${selectedPoi.name} (+${res.editionBonusXp} XP bonus)!`,
      );
    } else if (cardCosmetic) {
      sound8bit.syncViewpoint();
      setTimeout(() => sound8bit.claimReward(), 850);
      showToast(
        `★ ZONA COLORATA: ${selectedPoi.name} • 👕 Sbloccato: ${cardCosmetic.name}!`,
      );
    } else if (res.unlock.isHolo) {
      sound8bit.holoCard();
      showToast(
        `✦ CARD HOLO: ${selectedPoi.name} (+${res.unlock.xpEarned} XP)`,
      );
    } else {
      sound8bit.syncViewpoint();
      showToast(
        `★ ZONA COLORATA: ${selectedPoi.name} (+${res.unlock.xpEarned} XP)`,
      );
    }

    if (syncPulseTimerRef.current !== null) {
      window.clearTimeout(syncPulseTimerRef.current);
    }
    syncPulseTimerRef.current = window.setTimeout(
      () => setJustSyncedPoiId(null),
      1900,
    );

    (res.newlyUnlockedEggs || []).forEach((eggId, idx) => {
      const def = EASTER_EGGS.find((e) => e.id === eggId);
      if (def) {
        setTimeout(
          () => {
            sound8bit.easterEgg();
            showToast(
              `${def.badge} ${def.title.toUpperCase()} (+${def.xp} XP) • 👕 Nuovo capo!`,
            );
          },
          2100 + idx * 2400,
        );
      }
    });

    if (nextCount >= MARSALA_POIS.length) {
      setTimeout(() => {
        if (justHitMaxPrestige) sound8bit.claimReward();
        else sound8bit.victoryMedal();
        setShowMedal(true);
      }, 2200);
    }
  };

  const handleQuickUnlockPoi = async (poi: PoiDefinition) => {
    if (!user) return;
    sound8bit.prime();
    try {
      const prevCount = Object.keys(unlocks).length;
      const res = await api.unlockPoi({
        poiId: poi.id,
        lat: gps.lat,
        lng: gps.lng,
        accuracy: gps.accuracy || 0,
        photoDataUrl: "",
        requestedEdition: theme,
      });
      const nextUnlocks = { ...unlocks, [poi.id]: res.unlock };
      const nextCount = Object.keys(nextUnlocks).length;

      setUser(res.user);
      setUnlocks(nextUnlocks);
      setEasterEggs(res.easterEggs);
      setDailyBounty(res.dailyBounty);
      setTotalXp(res.totalXp);
      setJustSyncedPoiId(poi.id);
      if (syncPulseTimerRef.current !== null) {
        window.clearTimeout(syncPulseTimerRef.current);
      }
      syncPulseTimerRef.current = window.setTimeout(
        () => setJustSyncedPoiId(null),
        1900,
      );

      if (
        prevCount < MARSALA_POIS.length &&
        hasCompletedMaxPrestige(res.user.prestige, nextCount)
      ) {
        sound8bit.immortalPrestige5();
      } else if (res.bountyClaimedNow) {
        sound8bit.bountyClaimed();
      } else if (res.editionBonusXp > 0) {
        sound8bit.specialEdition();
      } else if (res.unlock.isHolo) {
        sound8bit.holoCard();
      } else {
        sound8bit.syncViewpoint();
      }
      showToast(`⚡ Sbloccato: ${poi.name}`);
    } catch (err) {
      sound8bit.error();
      showToast(
        err instanceof Error ? err.message : "Errore sblocco rapido POI.",
      );
    }
  };

  const handleLockPoi = async (poiId: string) => {
    sound8bit.prime();
    try {
      const res = await api.lockPoi({ poiId });
      setUser(res.user);
      setUnlocks(res.unlocks);
      setEasterEggs(res.easterEggs);
      setDailyBounty(res.dailyBounty);
      setTotalXp(res.totalXp);
      sound8bit.back();
      const poiName = MARSALA_POIS.find((p) => p.id === poiId)?.name || poiId;
      showToast(`🔒 Card & territorio ribloccati: ${poiName}`);
    } catch (err) {
      sound8bit.error();
      showToast(
        err instanceof Error ? err.message : "Errore rollback Card/territorio.",
      );
    }
  };

  const handleUnlockAllPois = async () => {
    sound8bit.prime();
    try {
      const res = await api.unlockAllPois();
      setUser(res.user);
      setUnlocks(res.unlocks);
      setEasterEggs(res.easterEggs);
      setDailyBounty(res.dailyBounty);
      setTotalXp(res.totalXp);
      if (
        hasCompletedMaxPrestige(
          res.user.prestige,
          Object.keys(res.unlocks).length,
        )
      ) {
        sound8bit.immortalPrestige5();
        showToast(
          `⚜️ 20/20 AL PRESTIGIO ★${MAX_PRESTIGE}! Sbloccati Manto Imperiale ★5, titolo e Medaglia ★5!`,
        );
      } else {
        sound8bit.victoryMedal();
        showToast("⚡ Tutti i 20 luoghi di Marsala sbloccati!");
      }
    } catch (err) {
      sound8bit.error();
      showToast(
        err instanceof Error ? err.message : "Errore sblocco massivo POI.",
      );
    }
  };

  const handleLockAllPois = async () => {
    sound8bit.prime();
    try {
      const res = await api.lockPoi({ all: true });
      setUser(res.user);
      setUnlocks(res.unlocks);
      setEasterEggs(res.easterEggs);
      setDailyBounty(res.dailyBounty);
      setTotalXp(res.totalXp);
      sound8bit.back();
      showToast("🔒 Mappa completamente resettata (0/20)!");
    } catch (err) {
      sound8bit.error();
      showToast(
        err instanceof Error ? err.message : "Errore reset mappa Superuser.",
      );
    }
  };

  const handleAdminEasterEgg = async (
    action: "unlock" | "lock" | "unlock_all" | "lock_all",
    eggId?: string,
  ) => {
    sound8bit.prime();
    try {
      const res = await api.adminEasterEgg({ action, eggId });
      setEasterEggs(res.easterEggs);
      setTotalXp(res.totalXp);
      if (action === "unlock" || action === "unlock_all") {
        sound8bit.easterEgg();
        showToast(
          action === "unlock_all"
            ? "⚡ Tutti i segreti sbloccati!"
            : "🔓 Segreto sbloccato!",
        );
      } else {
        sound8bit.back();
        showToast(
          action === "lock_all"
            ? "🔒 Tutti i segreti ribloccati!"
            : "🔒 Segreto ribloccato!",
        );
      }
    } catch (err) {
      sound8bit.error();
      showToast(
        err instanceof Error
          ? err.message
          : "Errore gestione segreti Superuser.",
      );
    }
  };

  const handleOpenLeaderboard = async () => {
    sound8bit.prime();
    try {
      const data = await api.getLeaderboard();
      setLeaderboard(data.leaderboard);
      setShowLeaderboard(true);
    } catch {
      sound8bit.error();
      showToast("Impossibile caricare gli High Scores.");
    }
  };

  const handleLogout = () => {
    sound8bit.logout();
    clearUserSession();
  };

  if (booting) {
    return (
      <div className="h-[100dvh] w-screen flex flex-col items-center justify-center p-6 text-center bg-[#0b0e1a] gap-3">
        <p className="font-pixel text-xs text-[#ffd166]">
          CARICAMENTO LILIBEO...
        </p>
        {slowBoot && (
          <p className="text-xl text-[#4cc9f0] max-w-xs">
            Risveglio del server in corso (al primo accesso su Render può
            impiegare 20–30 secondi).
          </p>
        )}
      </div>
    );
  }

  if (!user && bootError) {
    return (
      <div className="h-[100dvh] w-screen flex items-center justify-center p-4 bg-[#0b0e1a]">
        <div className="nes-box-gold max-w-md w-full p-5 text-center space-y-3">
          <p className="text-4xl">📡</p>
          <h1 className="font-pixel text-xs text-[#ffd166]">
            SERVER NON RAGGIUNGIBILE
          </h1>
          <p className="text-xl text-[#cbd5e1] leading-snug">{bootError}</p>
          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setBooting(true);
                void loadProgress();
              }}
              className="nes-btn w-full py-3 bg-[#38e54d] text-black text-[9px]"
            >
              🔄 RIPROVA CONNESSIONE
            </button>
            <button
              type="button"
              onClick={() => {
                setStoredToken(null);
                setBootError(null);
              }}
              className="nes-btn w-full py-2.5 bg-[#26335c] text-white text-[8px]"
            >
              🔑 TORNA AL LOGIN
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onAuthenticated={async (u) => {
          await loadProgress(true);
          setUser((prev) => prev ?? u);
        }}
      />
    );
  }

  const themeClass =
    theme === "gameboy"
      ? "theme-gameboy"
      : theme === "sunset"
        ? "theme-sunset"
        : theme === "night"
          ? "theme-night"
          : "";

  const nextPrestigeLevel = Math.min(user.prestige + 1, MAX_PRESTIGE);

  return (
    <main
      className={`relative w-screen h-[100dvh] overflow-hidden ${themeClass}`}
    >
      <HudBar
        user={user}
        unlockedCount={unlockedCount}
        totalXp={totalXp}
        dailyBounty={dailyBounty}
        onlyMissing={onlyMissing}
        gps={gps}
        onTitleTap={handleTitleTap}
        onSkyTap={handleSkyTap}
        onOpenInfo={() => setShowInfoModal(true)}
        onRadarTap={handleRadarTap}
        onProgressTap={handleProgressTap}
        onToggleOnlyMissing={toggleOnlyMissing}
        onSelectBountyPoi={setSelectedPoi}
      />

      <MarsalaFogMap
        gps={gps}
        avatar={user.avatar}
        prestige={user.prestige}
        dailyBountyPoiId={dailyBounty.poiId}
        selectedPoi={selectedPoi}
        navTargetPoi={navTargetPoi}
        walkingRoute={walkingRoute}
        onlyMissing={onlyMissing}
        unlocks={unlocks}
        justSyncedPoiId={justSyncedPoiId}
        onSelectPoi={setSelectedPoi}
        onOpenWardrobe={() => setShowWardrobe(true)}
        onFitMarsalaTap={handleFitMarsalaTap}
      />

      <BottomDock
        topSlot={
          navTargetPoi && !selectedPoi ? (
            <WayfinderCompass
              targetPoi={navTargetPoi}
              walkingRoute={walkingRoute}
              gps={gps}
              prestige={user.prestige}
              onOpenPoi={(poi) => setSelectedPoi(poi)}
              onClearTarget={() => {
                sound8bit.back();
                setNavTargetPoi(null);
                setWalkingRoute(null);
              }}
            />
          ) : null
        }
        unlockedCount={unlockedCount}
        prestige={user.prestige}
        isSuperuser={Boolean(user.isSuperuser)}
        isCompleted={isCompleted}
        crtEnabled={crtEnabled}
        muted={muted}
        onOpenDex={() => setShowDex(true)}
        onOpenWardrobe={() => setShowWardrobe(true)}
        onOpenLeaderboard={() => void handleOpenLeaderboard()}
        onOpenMedal={() => setShowMedal(true)}
        onOpenPrestigeConfirm={() => setShowPrestigeConfirm(true)}
        onToggleCrt={handleToggleCrt}
        onToggleMute={handleToggleMute}
        onLogout={handleLogout}
      />

      {crtEnabled && (
        <div className="fixed inset-0 z-[500] pointer-events-none crt-scanlines opacity-40" />
      )}

      {!isOnline && (
        <div className="fixed top-2 left-1/2 -translate-x-1/2 z-[1200] bg-[#4c0519] border-2 border-[#ff4d6d] px-3 py-1 text-base text-[#ffe4e6] shadow-[2px_2px_0_#000] pointer-events-none">
          📡 OFFLINE • Connessione assente
        </div>
      )}

      {toast && (
        <div
          style={{
            bottom: `calc(${navTargetPoi && !selectedPoi ? 174 : 88}px + env(safe-area-inset-bottom, 0px))`,
          }}
          className="fixed left-1/2 -translate-x-1/2 z-[1100] nes-box-gold px-3.5 py-2 text-xl text-[#ffd166] text-center max-w-[92vw]"
        >
          {toast}
        </div>
      )}

      {showShips1860 && (
        <div className="fixed bottom-44 left-0 z-[1150] pointer-events-none ship-sail flex items-center gap-4 nes-box-gold px-3.5 py-2">
          <span className="text-3xl">🚢</span>
          <span className="font-pixel text-[9px] text-[#ffd166]">
            11 MAGGIO 1860 • PIEMONTE &amp; LOMBARDO!
          </span>
          <span className="text-3xl">🚢</span>
        </div>
      )}

      {showPunicShip && (
        <div className="fixed top-36 left-0 z-[1150] pointer-events-none punic-sail flex items-center gap-4 nes-box px-3.5 py-2">
          <span className="text-3xl">⛵</span>
          <span className="font-pixel text-[9px] text-[#4cc9f0]">
            397 A.C. • NAVE PUNICA VERSO CAPO BOEO!
          </span>
          <span className="text-3xl">🏺</span>
        </div>
      )}

      {showStagnoneKites && (
        <div className="fixed top-44 left-0 z-[1150] pointer-events-none kite-fly flex items-center gap-3 nes-box-gold px-3.5 py-2">
          <span className="text-3xl">🪁</span>
          <span className="font-pixel text-[9px] text-[#38e54d]">
            MAESTRALE 25 NODI • STAGNONE KITESURF!
          </span>
          <span className="text-3xl">🌊</span>
        </div>
      )}

      {sibillaDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Oracolo della Sibilla Lilibetana"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              sound8bit.click();
              setSibillaDialog(false);
            }
          }}
          className="fixed inset-0 z-[1150] bg-black/85 flex items-center justify-center p-4"
        >
          <div className="nes-box-gold max-w-md p-5 text-center">
            <p className="text-5xl mb-2">🔮</p>
            <h3 className="font-pixel text-xs text-[#4cc9f0] mb-3">
              ORACOLO DELLA SIBILLA LILIBETANA
            </h3>
            <p className="text-2xl text-[#f4f1de] mb-4 leading-snug">
              &laquo;Chi percorre Capo Boeo fino alle acque rosa dello Stagnone
              risveglierà tutti i colori di Lilibeo, {user.username}.&raquo;
            </p>
            <button
              onClick={() => {
                sound8bit.click();
                setSibillaDialog(false);
              }}
              className="nes-btn px-5 py-2.5 bg-[#ffd166] text-black text-[10px]"
            >
              PROSEGUI
            </button>
          </div>
        </div>
      )}

      {showPrestigeConfirm && user.prestige < MAX_PRESTIGE && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Conferma attivazione Prestigio"
          onClick={(e) => {
            if (e.target === e.currentTarget && !activatingPrestige) {
              sound8bit.back();
              setShowPrestigeConfirm(false);
            }
          }}
          className="fixed inset-0 z-[1150] bg-black/85 flex items-center justify-center p-4"
        >
          <div className="nes-box-gold holo-card max-w-md p-5 text-center">
            <p className="text-5xl mb-2">⚡</p>
            <h3 className="font-pixel text-xs text-[#f0abfc] mb-3">
              NEW GAME+ • PRESTIGIO ★{nextPrestigeLevel}/{MAX_PRESTIGE}
            </h3>
            <p className="text-xl text-[#f4f1de] mb-4 leading-snug">
              Hai illuminato tutta Marsala! Attivando il Prestigio:
              <br />• Conservi tutti gli <strong>XP</strong>, i{" "}
              <strong>vestiti</strong> e gli <strong>Easter Egg</strong>.
              <br />• La mappa torna grigia per una nuova sfida con{" "}
              <strong>raggio GPS stretto</strong>, <strong>+25% XP</strong> e{" "}
              <strong>Card Olografiche ✦</strong>!
              {nextPrestigeLevel === MAX_PRESTIGE && (
                <>
                  <br />• Completando il{" "}
                  <strong>20/20 al Prestigio ★{MAX_PRESTIGE}</strong> sblocchi
                  il titolo unico <strong>Immortale di Lilibeo ★5</strong>, il{" "}
                  <strong>Manto Imperiale ★5</strong> e la{" "}
                  <strong>Medaglia ★5 MAX</strong>!
                </>
              )}
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={activatingPrestige}
                onClick={() => {
                  sound8bit.back();
                  setShowPrestigeConfirm(false);
                }}
                className="nes-btn py-2.5 bg-[#26335c] text-white text-[9px]"
              >
                ANNULLA
              </button>
              <button
                type="button"
                disabled={activatingPrestige}
                onClick={() => void handleConfirmPrestige()}
                className="nes-btn py-2.5 bg-[#c026d3] text-white text-[9px]"
              >
                {activatingPrestige
                  ? "ATTIVAZIONE..."
                  : `★ AVVIA ★P${nextPrestigeLevel}`}
              </button>
            </div>
          </div>
        </div>
      )}

      <Suspense fallback={null}>
        {selectedPoi && (
          <CameraCardModal
            poi={selectedPoi}
            username={user.username}
            isSuperuser={Boolean(user.isSuperuser)}
            prestige={user.prestige}
            theme={theme}
            isDailyBounty={dailyBounty.poiId === selectedPoi.id}
            bountyCompletedToday={dailyBounty.completedToday}
            bountyBonusXp={dailyBounty.bonusXp}
            gps={gps}
            existingUnlock={unlocks[selectedPoi.id]}
            onClose={() => {
              sound8bit.back();
              setSelectedPoi(null);
            }}
            onTrackWithCompass={(poi) => {
              sound8bit.navStart();
              void gps.requestCompassPermission();
              setNavTargetPoi(poi);
              setSelectedPoi(null);
              showToast(`🧭 Percorso stradale avviato verso ${poi.name}!`);
            }}
            onSubmitUnlock={handleUnlockSubmit}
            onLockPoi={handleLockPoi}
          />
        )}

        {showWardrobe && (
          <AvatarWardrobeModal
            avatar={user.avatar}
            titleId={user.title}
            username={user.username}
            isSuperuser={Boolean(user.isSuperuser)}
            superuserOverrides={user.superuserOverrides}
            unlockedCardsCount={unlockedCount}
            easterEggs={easterEggs}
            prestige={user.prestige}
            bountyStreak={user.bountyStreak}
            editionsOwned={editionsOwned}
            onSave={handleSaveAvatar}
            onSaveTitle={handleSaveTitle}
            onSaveSuperuserOverrides={handleSaveSuperuserOverrides}
            onClose={() => {
              sound8bit.back();
              setShowWardrobe(false);
            }}
          />
        )}
      </Suspense>

      {showDex && (
        <DexModal
          isSuperuser={Boolean(user.isSuperuser)}
          unlocks={unlocks}
          easterEggs={easterEggs}
          dailyBounty={dailyBounty}
          bountyStreak={user.bountyStreak}
          gps={gps}
          sortByNearest={sortByNearest}
          onlyMissing={onlyMissing}
          onToggleSortByNearest={toggleSortByNearest}
          onToggleOnlyMissing={toggleOnlyMissing}
          onSelectPoi={setSelectedPoi}
          onQuickUnlockPoi={handleQuickUnlockPoi}
          onLockPoi={handleLockPoi}
          onUnlockAllPois={handleUnlockAllPois}
          onLockAllPois={handleLockAllPois}
          onAdminEasterEgg={handleAdminEasterEgg}
          onOpenPostcard={() => {
            sound8bit.postcardPrint();
            setShowPostcard(true);
          }}
          onTrigger1860={handleTrigger1860}
          onTriggerPunic={handleTriggerPunic}
          onClose={() => {
            sound8bit.back();
            setShowDex(false);
          }}
        />
      )}

      {showLeaderboard && (
        <LeaderboardModal
          entries={leaderboard}
          currentUsername={user.username}
          onClose={() => {
            sound8bit.back();
            setShowLeaderboard(false);
          }}
        />
      )}

      <Suspense fallback={null}>
        {showPostcard && (
          <TravelPostcardModal
            user={user}
            unlocks={unlocks}
            easterEggsCount={easterEggs.length}
            totalXp={totalXp}
            onClose={() => {
              sound8bit.back();
              setShowPostcard(false);
            }}
          />
        )}

        {showMedal && (
          <LilibeoMedalModal
            username={user.username}
            totalXp={totalXp}
            easterEggCount={easterEggs.length}
            prestige={user.prestige}
            unlockedCount={unlockedCount}
            isSuperuser={Boolean(user.isSuperuser)}
            avatar={user.avatar}
            titleId={user.title}
            onClose={() => {
              sound8bit.back();
              setShowMedal(false);
            }}
          />
        )}

        {showInfoModal && (
          <InfoFeedbackModal
            isSuperuser={Boolean(user.isSuperuser)}
            onOpenTutorial={() => setShowTutorial(true)}
            onAccountDeleted={handleLogout}
            onClose={() => {
              sound8bit.back();
              setShowInfoModal(false);
            }}
          />
        )}

        {showTutorial && (
          <OnboardingTutorialModal
            username={user.username}
            onFinish={handleFinishTutorial}
          />
        )}
      </Suspense>
    </main>
  );
}
