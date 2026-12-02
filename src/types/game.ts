import type { AvatarConfig, SuperuserOverrides } from "../../shared/cosmetics";
import type { CardEdition } from "../../shared/pois";

export type RetroTheme = "default" | "gameboy" | "sunset" | "night";

export type FeedbackCategory = "suggerimento" | "bug" | "apprezzamento";

export interface FeedbackItem {
  id: string;
  userId: string;
  username: string;
  category: FeedbackCategory;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface UserProfile {
  id: string;
  username: string;
  avatar: AvatarConfig;
  title: string;
  prestige: number;
  bountyStreak: number;
  lastBountyDate: string | null;
  isSuperuser?: boolean;
  superuserOverrides?: SuperuserOverrides;
  onboardingCompleted?: boolean;
}

export interface UnlockData {
  poiId: string;
  photoDataUrl: string;
  lat: number;
  lng: number;
  accuracy: number;
  xpEarned: number;
  isHolo: boolean;
  edition: CardEdition;
  unlockedAt: string;
}

export interface DailyBountyInfo {
  poiId: string;
  date: string;
  completedToday: boolean;
  bonusXp: number;
}

export interface LeaderboardEntry {
  username: string;
  avatar: AvatarConfig;
  title: string;
  prestige: number;
  bountyStreak: number;
  isSuperuser?: boolean;
  unlockedCount: number;
  percent: number;
  easterEggCount: number;
  totalXp: number;
}
