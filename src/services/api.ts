import type {
  AvatarConfig,
  AvatarGender,
  BeardStyleId,
  HairColorId,
  HairStyleId,
  SkinToneId,
  SuperuserOverrides,
} from "../../shared/cosmetics";
import type {
  DailyBountyInfo,
  FeedbackCategory,
  FeedbackItem,
  LeaderboardEntry,
  RetroTheme,
  UnlockData,
  UserProfile,
} from "../types/game";

const TOKEN_KEY = "marsala_quest_jwt";
const API_BASE = (import.meta.env.VITE_API_URL || "")
  .trim()
  .replace(/\/+$/, "");

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

let onUnauthorizedHandler: ((message: string) => void) | null = null;
export function setOnUnauthorized(
  handler: ((message: string) => void) | null,
): void {
  onUnauthorizedHandler = handler;
}

const AUTH_CREDENTIAL_PATHS = new Set([
  "/auth/login",
  "/auth/register",
  "/auth/account",
]);

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Ignora errori di accesso a localStorage in ambienti restrittivi
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  timeoutMs = 20_000,
): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new Error(
      "Sei offline. Controlla la connessione Internet e riprova.",
    );
  }

  const token = getStoredToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${API_BASE}/api${path}`, {
      ...options,
      headers,
      signal: options.signal ?? controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const fallbackMsg =
        res.status === 502 || res.status === 503 || res.status === 504
          ? "Il server è momentaneamente non disponibile o in avvio. Riprova tra qualche secondo."
          : `Errore HTTP ${res.status}`;
      const message =
        typeof data.error === "string" && data.error ? data.error : fallbackMsg;

      if (
        res.status === 401 &&
        token &&
        !AUTH_CREDENTIAL_PATHS.has(path) &&
        onUnauthorizedHandler
      ) {
        onUnauthorizedHandler(message);
      }

      throw new ApiError(res.status, message);
    }
    return data as T;
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error(
        "Il server sta impiegando troppo tempo a rispondere. Riprova tra qualche secondo.",
      );
    }
    if (err instanceof TypeError) {
      throw new Error(
        "Impossibile contattare il server. Controlla la connessione.",
      );
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

export const api = {
  health: () =>
    request<{ status: string; service: string; version: string }>(
      "/health",
      {},
      35_000,
    ),

  register: (payload: {
    username: string;
    password: string;
    gender: AvatarGender;
    skinTone: SkinToneId;
    hairColor: HairColorId;
    hairStyle: HairStyleId;
    beard: BeardStyleId;
  }) =>
    request<{ token: string; user: UserProfile }>(
      "/auth/register",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
      35_000,
    ),

  login: (payload: { username: string; password: string }) =>
    request<{ token: string; user: UserProfile }>(
      "/auth/login",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
      35_000,
    ),

  completeOnboarding: () =>
    request<{ onboardingCompleted: boolean }>("/auth/onboarding-complete", {
      method: "PATCH",
    }),

  updateAvatar: (avatar: AvatarConfig) =>
    request<{ avatar: AvatarConfig }>("/auth/avatar", {
      method: "PATCH",
      body: JSON.stringify(avatar),
    }),

  updateTitle: (titleId: string) =>
    request<{ title: string }>("/auth/title", {
      method: "PATCH",
      body: JSON.stringify({ titleId }),
    }),

  updateSuperuserOverrides: (payload: {
    overrides: SuperuserOverrides;
    avatar?: AvatarConfig;
    title?: string;
  }) =>
    request<{ user: UserProfile }>("/auth/superuser-overrides", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  deleteAccount: (password: string) =>
    request<{ ok: boolean }>("/auth/account", {
      method: "DELETE",
      body: JSON.stringify({ password }),
    }),

  getProgress: () =>
    request<{
      user: UserProfile;
      unlocks: Record<string, UnlockData>;
      easterEggs: string[];
      dailyBounty: DailyBountyInfo;
      totalXp: number;
    }>("/progress", {}, 35_000),

  activatePrestige: () =>
    request<{
      user: UserProfile;
      unlocks: Record<string, UnlockData>;
      easterEggs: string[];
      dailyBounty: DailyBountyInfo;
      totalXp: number;
    }>("/progress/prestige", {
      method: "POST",
    }),

  unlockPoi: (payload: {
    poiId: string;
    lat: number | null;
    lng: number | null;
    accuracy: number;
    photoDataUrl: string;
    requestedEdition?: RetroTheme;
  }) =>
    request<{
      unlock: UnlockData;
      user: UserProfile;
      easterEggs: string[];
      newlyUnlockedEggs: string[];
      editionBonusXp: number;
      bountyClaimedNow: boolean;
      bountyXpAwarded: number;
      dailyBounty: DailyBountyInfo;
      totalXp: number;
    }>("/progress/unlock", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  unlockAllPois: () =>
    request<{
      user: UserProfile;
      unlocks: Record<string, UnlockData>;
      easterEggs: string[];
      dailyBounty: DailyBountyInfo;
      totalXp: number;
    }>("/progress/unlock-all", {
      method: "POST",
    }),

  lockPoi: (payload: { poiId?: string; all?: boolean }) =>
    request<{
      user: UserProfile;
      unlocks: Record<string, UnlockData>;
      easterEggs: string[];
      dailyBounty: DailyBountyInfo;
      totalXp: number;
    }>("/progress/lock", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  claimEasterEgg: (eggId: string) =>
    request<{ isNew: boolean; easterEggs: string[]; totalXp: number }>(
      "/progress/easter-egg",
      {
        method: "POST",
        body: JSON.stringify({ eggId }),
      },
    ),

  adminEasterEgg: (payload: {
    action: "unlock" | "lock" | "unlock_all" | "lock_all";
    eggId?: string;
  }) =>
    request<{ easterEggs: string[]; totalXp: number }>(
      "/progress/easter-egg/admin",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  getFeedbackStatus: () =>
    request<{
      canSubmit: boolean;
      nextAllowedAt: string | null;
      remainingMs: number;
    }>("/feedback/status"),

  submitFeedback: (payload: { category: FeedbackCategory; message: string }) =>
    request<{ ok: boolean; nextAllowedAt: string | null; remainingMs: number }>(
      "/feedback",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  getAdminFeedbacks: () =>
    request<{ feedbacks: FeedbackItem[] }>("/admin/feedbacks"),

  setFeedbackRead: (id: string, isRead: boolean) =>
    request<{ ok: boolean }>(
      `/admin/feedbacks/${encodeURIComponent(id)}/read`,
      {
        method: "PATCH",
        body: JSON.stringify({ isRead }),
      },
    ),

  deleteFeedback: (id: string) =>
    request<{ ok: boolean }>(`/admin/feedbacks/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  getLeaderboard: () =>
    request<{ leaderboard: LeaderboardEntry[] }>("/leaderboard"),
};
