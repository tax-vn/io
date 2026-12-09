import { MovieDetailResponse, MovieListResult, NamedSlug } from '../types/movie';
import { apiCache } from './cache';

export const API_BASE = 'https://phimapi.com';
export const DEFAULT_IMG_CDN = 'https://phimimg.com';

export const TAB_LABELS: Record<string, string> = {
  'moi-cap-nhat': 'Phim mới cập nhật',
  'phim-le': 'Phim lẻ',
  'phim-bo': 'Phim bộ',
  'hoat-hinh': 'Hoạt hình',
  'tv-shows': 'TV Shows',
  favorites: 'Phim yêu thích',
  history: 'Lịch sử xem gần đây',
};

export const FALLBACK_CATEGORIES: NamedSlug[] = [
  { slug: 'hanh-dong', name: 'Hành Động' },
  { slug: 'tinh-cam', name: 'Tình Cảm' },
  { slug: 'hai-huoc', name: 'Hài Hước' },
  { slug: 'co-trang', name: 'Cổ Trang' },
  { slug: 'tam-ly', name: 'Tâm Lý' },
  { slug: 'hinh-su', name: 'Hình Sự' },
  { slug: 'chien-tranh', name: 'Chiến Tranh' },
  { slug: 'the-thao', name: 'Thể Thao' },
  { slug: 'vo-thuat', name: 'Võ Thuật' },
  { slug: 'vien-tuong', name: 'Viễn Tưởng' },
  { slug: 'phieu-luu', name: 'Phiêu Lưu' },
  { slug: 'khoa-hoc', name: 'Khoa Học' },
  { slug: 'kinh-di', name: 'Kinh Dị' },
  { slug: 'am-nhac', name: 'Âm Nhạc' },
  { slug: 'than-thoai', name: 'Thần Thoại' },
  { slug: 'tai-lieu', name: 'Tài Liệu' },
  { slug: 'gia-dinh', name: 'Gia Đình' },
  { slug: 'chinh-kich', name: 'Chính Kịch' },
  { slug: 'bi-an', name: 'Bí Ẩn' },
  { slug: 'hoc-duong', name: 'Học Đường' },
  { slug: 'kinh-dien', name: 'Kinh Điển' },
];

export const FALLBACK_COUNTRIES: NamedSlug[] = [
  { slug: 'trung-quoc', name: 'Trung Quốc' },
  { slug: 'han-quoc', name: 'Hàn Quốc' },
  { slug: 'nhat-ban', name: 'Nhật Bản' },
  { slug: 'au-my', name: 'Âu Mỹ' },
  { slug: 'thai-lan', name: 'Thái Lan' },
  { slug: 'viet-nam', name: 'Việt Nam' },
  { slug: 'dai-loan', name: 'Đài Loan' },
  { slug: 'hong-kong', name: 'Hồng Kông' },
  { slug: 'an-do', name: 'Ấn Độ' },
  { slug: 'anh', name: 'Anh' },
  { slug: 'phap', name: 'Pháp' },
  { slug: 'canada', name: 'Canada' },
  { slug: 'duc', name: 'Đức' },
  { slug: 'tay-ban-nha', name: 'Tây Ban Nha' },
  { slug: 'nga', name: 'Nga' },
  { slug: 'uc', name: 'Úc' },
  { slug: 'indonesia', name: 'Indonesia' },
  { slug: 'philippines', name: 'Philippines' },
];

// Deduplicate simultaneous identical network calls
const inFlightRequests = new Map<string, Promise<unknown>>();
const warmedManifests = new Set<string>();

export function resolveRawImageUrl(url?: string, cdn: string = DEFAULT_IMG_CDN): string {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  return `${cdn.replace(/\/$/, '')}/${url.replace(/^\//, '')}`;
}

export function resolveOptimizedImageUrl(
  url?: string,
  cdn: string = DEFAULT_IMG_CDN,
  useWebpProxy: boolean = true
): string {
  const raw = resolveRawImageUrl(url, cdn);
  if (!raw) return '';
  if (!useWebpProxy) return raw;
  // Use KKPhim's official WebP proxy to drastically cut RAM & bandwidth on projectors/TVs
  if (raw.includes('phimapi.com/image.php')) return raw;
  return `${API_BASE}/image.php?url=${encodeURIComponent(raw)}`;
}

async function fetchJsonWithRetry<T>(
  url: string,
  options?: { signal?: AbortSignal; timeoutMs?: number; retries?: number }
): Promise<T> {
  const timeoutMs = options?.timeoutMs ?? 12000;
  const retries = options?.retries ?? 2;

  // Deduplicate if no caller-specific abort signal or reuse ongoing fetch
  const existing = inFlightRequests.get(url);
  if (existing && !options?.signal) {
    return existing as Promise<T>;
  }

  const run = async (): Promise<T> => {
    let lastError: Error | null = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (options?.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const controller = new AbortController();
      const onParentAbort = () => controller.abort();
      options?.signal?.addEventListener('abort', onParentAbort, { once: true });

      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(url, {
          method: 'GET',
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        clearTimeout(timer);
        options?.signal?.removeEventListener('abort', onParentAbort);

        if (!res.ok) {
          throw new Error(`Máy chủ trả về mã lỗi ${res.status}`);
        }
        return (await res.json()) as T;
      } catch (err) {
        clearTimeout(timer);
        options?.signal?.removeEventListener('abort', onParentAbort);

        if (options?.signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        lastError =
          err instanceof Error
            ? err
            : new Error('Không thể kết nối tới phimapi.com (Kiểm tra mạng hoặc DNS)');

        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
        }
      }
    }
    throw lastError || new Error('Kết nối tới phimapi.com thất bại');
  };

  const promise = run().finally(() => {
    if (inFlightRequests.get(url) === promise) {
      inFlightRequests.delete(url);
    }
  });

  if (!options?.signal) {
    inFlightRequests.set(url, promise);
  }
  return promise;
}

export interface MovieQueryParams {
  mode: 'category' | 'search';
  category: string;
  keyword: string;
  filterCategory: string;
  filterCountry: string;
  filterYear: string;
  page: number;
  limit?: number;
}

export function buildMovieListUrl(params: MovieQueryParams): string {
  const limit = params.limit ?? 18;
  const q = new URLSearchParams();
  q.set('page', String(params.page));
  q.set('limit', String(limit));

  const hasFilters = Boolean(params.filterCategory || params.filterCountry || params.filterYear);

  if (params.mode === 'search') {
    q.set('keyword', params.keyword);
    if (params.filterCategory) q.set('category', params.filterCategory);
    if (params.filterCountry) q.set('country', params.filterCountry);
    if (params.filterYear) q.set('year', params.filterYear);
    return `${API_BASE}/v1/api/tim-kiem?${q.toString()}`;
  }

  if (params.category === 'moi-cap-nhat') {
    if (!hasFilters) {
      return `${API_BASE}/danh-sach/phim-moi-cap-nhat?page=${params.page}`;
    }
    if (params.filterCategory) {
      if (params.filterCountry) q.set('country', params.filterCountry);
      if (params.filterYear) q.set('year', params.filterYear);
      return `${API_BASE}/v1/api/the-loai/${params.filterCategory}?${q.toString()}`;
    }
    if (params.filterCountry) {
      if (params.filterYear) q.set('year', params.filterYear);
      return `${API_BASE}/v1/api/quoc-gia/${params.filterCountry}?${q.toString()}`;
    }
    return `${API_BASE}/v1/api/nam/${params.filterYear}?${q.toString()}`;
  }

  if (params.filterCategory) q.set('category', params.filterCategory);
  if (params.filterCountry) q.set('country', params.filterCountry);
  if (params.filterYear) q.set('year', params.filterYear);
  return `${API_BASE}/v1/api/danh-sach/${params.category}?${q.toString()}`;
}

interface RawListPayload {
  items?: MovieListResult['items'];
  pagination?: {
    totalItems?: number;
    totalItemsPerPage?: number;
    totalPages?: number;
  };
  data?: {
    items?: MovieListResult['items'];
    APP_DOMAIN_CDN_IMAGE?: string;
    params?: {
      pagination?: {
        totalItems?: number;
        totalItemsPerPage?: number;
        totalPages?: number;
      };
    };
  };
}

function normalizeMovieList(json: RawListPayload, page: number, fromCache: boolean): MovieListResult {
  const dataNode = json.data || json;
  const items = dataNode.items || [];
  const cdnImage = json.data?.APP_DOMAIN_CDN_IMAGE || DEFAULT_IMG_CDN;
  const pag = json.data?.params?.pagination || json.pagination || {};
  const totalItems = pag.totalItems || items.length;
  const perPage = pag.totalItemsPerPage || 18;
  const totalPages = pag.totalPages || Math.max(1, Math.ceil(totalItems / Math.max(1, perPage)));

  return {
    items,
    cdnImage,
    page,
    totalPages,
    totalItems,
    fromCache,
  };
}

const LIST_TTL_MS = 10 * 60 * 1000; // 10 min fresh
const LIST_STALE_MS = 60 * 60 * 1000; // 60 min SWR window
const DETAIL_TTL_MS = 30 * 60 * 1000; // 30 min fresh
const DETAIL_STALE_MS = 12 * 60 * 60 * 1000; // 12h SWR window
const META_TTL_MS = 24 * 60 * 60 * 1000; // 24h

export async function fetchMovieList(
  params: MovieQueryParams,
  options?: {
    signal?: AbortSignal;
    onRevalidated?: (fresh: MovieListResult) => void;
    forceRefresh?: boolean;
  }
): Promise<MovieListResult> {
  const url = buildMovieListUrl(params);
  const cacheKey = `list:${url}`;

  if (!options?.forceRefresh) {
    const cached = await apiCache.get<RawListPayload>(cacheKey);
    if (cached) {
      if (cached.isStale) {
        // Silent background refresh (Stale-While-Revalidate)
        void fetchJsonWithRetry<RawListPayload>(url, { retries: 1 })
          .then((freshJson) => {
            void apiCache.set(cacheKey, freshJson, {
              category: 'list',
              ttlMs: LIST_TTL_MS,
              staleMs: LIST_STALE_MS,
            });
            options?.onRevalidated?.(normalizeMovieList(freshJson, params.page, false));
          })
          .catch(() => {});
      }
      return normalizeMovieList(cached.data, params.page, true);
    }
  }

  const freshJson = await fetchJsonWithRetry<RawListPayload>(url, {
    signal: options?.signal,
    retries: 2,
  });
  await apiCache.set(cacheKey, freshJson, {
    category: 'list',
    ttlMs: LIST_TTL_MS,
    staleMs: LIST_STALE_MS,
  });
  return normalizeMovieList(freshJson, params.page, false);
}

export function prefetchMovieList(params: MovieQueryParams): void {
  const url = buildMovieListUrl(params);
  const cacheKey = `list:${url}`;
  if (apiCache.getRamSync(cacheKey)) return;

  void apiCache.get(cacheKey).then((hit) => {
    if (hit && !hit.isStale) return;
    return fetchJsonWithRetry<RawListPayload>(url, { retries: 0, timeoutMs: 8000 })
      .then((freshJson) =>
        apiCache.set(cacheKey, freshJson, {
          category: 'list',
          ttlMs: LIST_TTL_MS,
          staleMs: LIST_STALE_MS,
        })
      )
      .catch(() => {});
  });
}

export async function fetchMovieDetail(
  slug: string,
  options?: {
    signal?: AbortSignal;
    onRevalidated?: (fresh: MovieDetailResponse) => void;
  }
): Promise<{ data: MovieDetailResponse; fromCache: boolean }> {
  const url = `${API_BASE}/phim/${encodeURIComponent(slug)}`;
  const cacheKey = `detail:${slug}`;

  const cached = await apiCache.get<MovieDetailResponse>(cacheKey);
  if (cached) {
    if (cached.isStale) {
      void fetchJsonWithRetry<MovieDetailResponse>(url, { retries: 1 })
        .then((fresh) => {
          if (fresh && fresh.status && fresh.movie) {
            void apiCache.set(cacheKey, fresh, {
              category: 'detail',
              ttlMs: DETAIL_TTL_MS,
              staleMs: DETAIL_STALE_MS,
            });
            options?.onRevalidated?.(fresh);
          }
        })
        .catch(() => {});
    }
    return { data: cached.data, fromCache: true };
  }

  const fresh = await fetchJsonWithRetry<MovieDetailResponse>(url, {
    signal: options?.signal,
    retries: 2,
  });
  if (fresh && fresh.status && fresh.movie) {
    await apiCache.set(cacheKey, fresh, {
      category: 'detail',
      ttlMs: DETAIL_TTL_MS,
      staleMs: DETAIL_STALE_MS,
    });
  }
  return { data: fresh, fromCache: false };
}

export function prefetchMovieDetail(slug: string): void {
  if (!slug) return;
  const cacheKey = `detail:${slug}`;
  if (apiCache.getRamSync(cacheKey)) return;

  void apiCache.get(cacheKey).then((hit) => {
    if (hit && !hit.isStale) return;
    const url = `${API_BASE}/phim/${encodeURIComponent(slug)}`;
    return fetchJsonWithRetry<MovieDetailResponse>(url, { retries: 0, timeoutMs: 8000 })
      .then((fresh) => {
        if (fresh && fresh.status && fresh.movie) {
          return apiCache.set(cacheKey, fresh, {
            category: 'detail',
            ttlMs: DETAIL_TTL_MS,
            staleMs: DETAIL_STALE_MS,
          });
        }
      })
      .catch(() => {});
  });
}

/**
 * Quietly warms DNS + TLS + HTTP cache for the next episode's M3U8 manifest
 * before auto-next triggers so switching episodes on a TV/projector feels seamless.
 */
export function prefetchM3u8Manifest(m3u8Url?: string): void {
  if (!m3u8Url || warmedManifests.has(m3u8Url)) return;
  warmedManifests.add(m3u8Url);
  if (warmedManifests.size > 30) {
    const first = warmedManifests.values().next().value;
    if (first) warmedManifests.delete(first);
  }
  void fetch(m3u8Url, { method: 'GET', mode: 'cors' }).catch(() => {});
}

function extractTaxonomy(res: unknown): NamedSlug[] {
  if (Array.isArray(res)) return res as NamedSlug[];
  const obj = res as { data?: { items?: NamedSlug[] }; items?: NamedSlug[] } | null;
  if (obj?.data?.items && Array.isArray(obj.data.items)) return obj.data.items;
  if (obj?.items && Array.isArray(obj.items)) return obj.items;
  return [];
}

export async function fetchTaxonomies(): Promise<{
  categories: NamedSlug[];
  countries: NamedSlug[];
}> {
  const loadOne = async (path: string, fallback: NamedSlug[]): Promise<NamedSlug[]> => {
    const cacheKey = `meta:${path}`;
    const cached = await apiCache.get<NamedSlug[]>(cacheKey);
    if (cached && cached.data.length > 0) return cached.data;

    try {
      const raw = await fetchJsonWithRetry<unknown>(`${API_BASE}${path}`, {
        retries: 1,
        timeoutMs: 8000,
      });
      const list = extractTaxonomy(raw).filter((item) => item && item.slug && item.name);
      if (list.length > 0) {
        await apiCache.set(cacheKey, list, {
          category: 'meta',
          ttlMs: META_TTL_MS,
          staleMs: META_TTL_MS * 3,
        });
        return list;
      }
    } catch {
      // Graceful fallback
    }
    return fallback;
  };

  const [categories, countries] = await Promise.all([
    loadOne('/the-loai', FALLBACK_CATEGORIES),
    loadOne('/quoc-gia', FALLBACK_COUNTRIES),
  ]);

  return { categories, countries };
}

export function stripHtml(html?: string): string {
  if (!html) return '';
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#039;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatTime(sec?: number): string {
  if (!sec || Number.isNaN(sec) || sec < 0) return '00:00';
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
}
