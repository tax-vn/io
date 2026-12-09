import {
  BufferProfileConfig,
  BufferProfileId,
  FavoriteItem,
  HistoryItem,
  MovieSummary,
  TVSettings,
} from '../types/movie';

const LS_FAV_KEY = 'kkphim_favorites_v1';
const LS_HIST_KEY = 'kkphim_history_v1';
const LS_SETTINGS_KEY = 'kkphim_tv_settings_v2';
const LS_RECENT_SEARCH_KEY = 'kkphim_recent_searches_v2';
// Legacy keys from original index.html for seamless migration
const LEGACY_AUTOFS_KEY = 'kkphim_autofs_v1';
const LEGACY_AUTONEXT_KEY = 'kkphim_autonext_v1';

export const BUFFER_PROFILES: Record<BufferProfileId, BufferProfileConfig> = {
  'projector-lite': {
    id: 'projector-lite',
    label: 'Máy chiếu / RAM thấp',
    shortLabel: 'RAM thấp',
    description:
      'Giới hạn đệm 20s và dọn sạch bộ đệm cũ sau 15s để máy chiếu Android 1–2GB RAM không bị giật hoặc văng trình duyệt.',
    maxBufferLength: 20,
    maxMaxBufferLength: 35,
    backBufferLength: 15,
    maxBufferSize: 24 * 1000 * 1000,
    enableWorker: false,
    startFragPrefetch: true,
    fragLoadingMaxRetry: 4,
    manifestLoadingMaxRetry: 3,
  },
  'tv-balanced': {
    id: 'tv-balanced',
    label: 'Smart TV Tiêu chuẩn',
    shortLabel: 'Tiêu chuẩn',
    description:
      'Đệm trước 35s với Web Worker và tự phục hồi lỗi mạng. Khuyên dùng cho Smart TV, Android Box và máy chiếu đời mới.',
    maxBufferLength: 35,
    maxMaxBufferLength: 60,
    backBufferLength: 25,
    maxBufferSize: 45 * 1000 * 1000,
    enableWorker: true,
    startFragPrefetch: true,
    fragLoadingMaxRetry: 5,
    manifestLoadingMaxRetry: 4,
  },
  'cinema-deep': {
    id: 'cinema-deep',
    label: 'Wi-Fi yếu / Đệm sâu',
    shortLabel: 'Đệm sâu',
    description:
      'Tải đệm trước tới 60–120s để chống đứng hình khi mạng Wi-Fi phòng chiếu chập chờn. Cần thiết bị có từ 2GB RAM trở lên.',
    maxBufferLength: 60,
    maxMaxBufferLength: 120,
    backBufferLength: 30,
    maxBufferSize: 80 * 1000 * 1000,
    enableWorker: true,
    startFragPrefetch: true,
    fragLoadingMaxRetry: 6,
    manifestLoadingMaxRetry: 5,
  },
};

export const DEFAULT_TV_SETTINGS: TVSettings = {
  bufferProfile: 'tv-balanced',
  prefetchEnabled: true,
  webpOptimization: true,
  autoFullscreen: true,
  autoNext: true,
  showRemoteHints: true,
};

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage quota exceeded or private browsing
  }
}

export function loadTVSettings(): TVSettings {
  const saved = safeReadJson<Partial<TVSettings> | null>(LS_SETTINGS_KEY, null);
  if (saved) {
    return {
      ...DEFAULT_TV_SETTINGS,
      ...saved,
      bufferProfile:
        saved.bufferProfile && BUFFER_PROFILES[saved.bufferProfile]
          ? saved.bufferProfile
          : DEFAULT_TV_SETTINGS.bufferProfile,
    };
  }

  // Migrate legacy settings if present
  try {
    const legacyFs = localStorage.getItem(LEGACY_AUTOFS_KEY);
    const legacyNext = localStorage.getItem(LEGACY_AUTONEXT_KEY);
    return {
      ...DEFAULT_TV_SETTINGS,
      autoFullscreen: legacyFs !== null ? legacyFs !== '0' : true,
      autoNext: legacyNext !== null ? legacyNext !== '0' : true,
    };
  } catch {
    return { ...DEFAULT_TV_SETTINGS };
  }
}

export function saveTVSettings(settings: TVSettings): void {
  safeWriteJson(LS_SETTINGS_KEY, settings);
}

export function loadFavorites(): FavoriteItem[] {
  const list = safeReadJson<FavoriteItem[]>(LS_FAV_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function saveFavorites(list: FavoriteItem[]): void {
  safeWriteJson(LS_FAV_KEY, list);
}

export function toggleFavoriteItem(
  current: FavoriteItem[],
  movie: MovieSummary,
  resolvedPoster: string
): { list: FavoriteItem[]; isFav: boolean } {
  const exists = current.some((item) => item.slug === movie.slug);
  if (exists) {
    const next = current.filter((item) => item.slug !== movie.slug);
    saveFavorites(next);
    return { list: next, isFav: false };
  }
  const next: FavoriteItem[] = [
    {
      slug: movie.slug,
      name: movie.name,
      origin_name: movie.origin_name || '',
      poster_url: resolvedPoster,
      year: movie.year || '',
      episode_current: movie.episode_current || movie.quality || '',
      quality: movie.quality,
      lang: movie.lang,
      addedAt: Date.now(),
    },
    ...current,
  ];
  saveFavorites(next);
  return { list: next, isFav: true };
}

export function loadHistory(): HistoryItem[] {
  const list = safeReadJson<HistoryItem[]>(LS_HIST_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function saveHistory(list: HistoryItem[]): void {
  safeWriteJson(LS_HIST_KEY, list.slice(0, 60));
}

export function upsertHistoryItem(
  current: HistoryItem[],
  movie: MovieSummary,
  resolvedPoster: string,
  ep: { name: string; slug: string; server: string },
  currentTime: number,
  duration: number
): HistoryItem[] {
  const prev = current.find((item) => item.slug === movie.slug);
  const sameEp = prev && prev.epName === ep.name;
  const keepTime = currentTime > 0 ? currentTime : sameEp ? prev.currentTime : 0;
  const keepDur = duration > 0 ? duration : sameEp ? prev.duration : 0;

  const entry: HistoryItem = {
    slug: movie.slug,
    name: movie.name,
    origin_name: movie.origin_name || '',
    poster_url: resolvedPoster,
    year: movie.year || '',
    epName: ep.name,
    epSlug: ep.slug,
    epServer: ep.server,
    currentTime: keepTime,
    duration: keepDur,
    updatedAt: Date.now(),
  };

  const next = [entry, ...current.filter((item) => item.slug !== movie.slug)].slice(0, 60);
  saveHistory(next);
  return next;
}

export function loadRecentSearches(): string[] {
  const list = safeReadJson<string[]>(LS_RECENT_SEARCH_KEY, []);
  return Array.isArray(list) ? list.slice(0, 10) : [];
}

export function addRecentSearch(keyword: string): string[] {
  const clean = keyword.trim();
  if (!clean) return loadRecentSearches();
  const prev = loadRecentSearches();
  const next = [clean, ...prev.filter((k) => k.toLowerCase() !== clean.toLowerCase())].slice(0, 10);
  safeWriteJson(LS_RECENT_SEARCH_KEY, next);
  return next;
}

export function removeRecentSearch(keyword: string): string[] {
  const next = loadRecentSearches().filter((k) => k !== keyword);
  safeWriteJson(LS_RECENT_SEARCH_KEY, next);
  return next;
}
