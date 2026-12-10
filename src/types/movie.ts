export type NavTabType =
  | 'moi-cap-nhat'
  | 'phim-le'
  | 'phim-bo'
  | 'hoat-hinh'
  | 'tv-shows'
  | 'favorites'
  | 'history';

export type BufferProfileId = 'projector-lite' | 'tv-balanced' | 'cinema-deep';

export interface BufferProfileConfig {
  id: BufferProfileId;
  label: string;
  shortLabel: string;
  description: string;
  maxBufferLength: number;
  maxMaxBufferLength: number;
  backBufferLength: number;
  maxBufferSize: number;
  enableWorker: boolean;
  startFragPrefetch: boolean;
  fragLoadingMaxRetry: number;
  manifestLoadingMaxRetry: number;
}

export type MaxResolutionId = 'max' | 'auto' | '1080p' | '720p';

export interface TVSettings {
  bufferProfile: BufferProfileId;
  maxResolution: MaxResolutionId;
  prefetchEnabled: boolean;
  webpOptimization: boolean;
  autoFullscreen: boolean;
  autoNext: boolean;
  showRemoteHints: boolean;
}

export interface NamedSlug {
  id?: string;
  slug: string;
  name: string;
}

export interface MovieSummary {
  _id?: string;
  slug: string;
  name: string;
  origin_name?: string;
  poster_url?: string;
  thumb_url?: string;
  year?: number | string;
  episode_current?: string;
  quality?: string;
  lang?: string;
  time?: string;
  category?: NamedSlug[];
  country?: NamedSlug[];
}

export interface MovieDetail extends MovieSummary {
  content?: string;
  type?: string;
  status?: string;
  episode_total?: string;
  actor?: string[];
  director?: string[];
  trailer_url?: string;
}

export interface EpisodeItem {
  name: string;
  slug: string;
  filename?: string;
  link_embed?: string;
  link_m3u8?: string;
}

export interface EpisodeServer {
  server_name: string;
  server_data: EpisodeItem[];
}

export interface MovieDetailResponse {
  status: boolean;
  msg?: string;
  movie: MovieDetail;
  episodes: EpisodeServer[];
}

export interface MovieListResult {
  items: MovieSummary[];
  cdnImage: string;
  page: number;
  totalPages: number;
  totalItems: number;
  fromCache: boolean;
}

export interface FavoriteItem {
  slug: string;
  name: string;
  origin_name: string;
  poster_url: string;
  year: string | number;
  episode_current: string;
  quality?: string;
  lang?: string;
  addedAt: number;
}

export interface HistoryItem {
  slug: string;
  name: string;
  origin_name: string;
  poster_url: string;
  year: string | number;
  epName: string;
  epSlug: string;
  epServer: string;
  currentTime: number;
  duration: number;
  updatedAt: number;
}

export interface ActiveEpisode {
  name: string;
  slug: string;
  server: string;
  embed: string;
  m3u8: string;
  serverIndex: number;
  episodeIndex: number;
}

export interface CacheStats {
  ramEntries: number;
  diskEntries: number;
  listEntries: number;
  detailEntries: number;
  estimatedKb: number;
}

export interface ToastMessage {
  id: number;
  text: string;
  tone?: 'neutral' | 'success' | 'warning';
}
