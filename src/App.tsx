import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Heart,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FilterPickerModal } from './components/FilterPickerModal';
import { MovieCard } from './components/MovieCard';
import { MovieDetailModal } from './components/MovieDetailModal';
import { SearchModal } from './components/SearchModal';
import { TvSettingsModal } from './components/TvSettingsModal';
import { useSpatialNavigation } from './hooks/useSpatialNavigation';
import {
  DEFAULT_IMG_CDN,
  FALLBACK_CATEGORIES,
  FALLBACK_COUNTRIES,
  TAB_LABELS,
  fetchMovieList,
  fetchTaxonomies,
  prefetchMovieList,
} from './services/api';
import {
  BUFFER_PROFILES,
  addRecentSearch,
  loadFavorites,
  loadHistory,
  loadRecentSearches,
  loadTVSettings,
  removeRecentSearch,
  saveFavorites,
  saveHistory,
  saveTVSettings,
  toggleFavoriteItem,
  upsertHistoryItem,
} from './services/storage';
import {
  FavoriteItem,
  HistoryItem,
  MovieDetail,
  MovieSummary,
  NamedSlug,
  NavTabType,
  TVSettings,
  ToastMessage,
} from './types/movie';

const PRIMARY_NAV_TABS: Array<{ id: NavTabType; label: string }> = [
  { id: 'moi-cap-nhat', label: 'Mới cập nhật' },
  { id: 'phim-le', label: 'Phim lẻ' },
  { id: 'phim-bo', label: 'Phim bộ' },
  { id: 'hoat-hinh', label: 'Hoạt hình' },
  { id: 'tv-shows', label: 'TV Shows' },
];

type PickerKind = 'category' | 'country' | 'year' | null;

export default function App() {
  const [mode, setMode] = useState<'category' | 'search' | 'favorites' | 'history'>('category');
  const [category, setCategory] = useState<NavTabType>('moi-cap-nhat');
  const [keyword, setKeyword] = useState('');
  const [filterCategory, setFilterCategory] = useState('');
  const [filterCountry, setFilterCountry] = useState('');
  const [filterYear, setFilterYear] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [movies, setMovies] = useState<MovieSummary[]>([]);
  const [cdnImage, setCdnImage] = useState(DEFAULT_IMG_CDN);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [categories, setCategories] = useState<NamedSlug[]>(FALLBACK_CATEGORIES);
  const [countries, setCountries] = useState<NamedSlug[]>(FALLBACK_COUNTRIES);

  const [favorites, setFavorites] = useState<FavoriteItem[]>(() => loadFavorites());
  const [history, setHistory] = useState<HistoryItem[]>(() => loadHistory());
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());
  const [settings, setSettings] = useState<TVSettings>(() => loadTVSettings());

  const [activeMovieSlug, setActiveMovieSlug] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [activePicker, setActivePicker] = useState<PickerKind>(null);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const gridContainerRef = useRef<HTMLDivElement>(null);
  const toastIdRef = useRef(0);

  const yearOptions = useMemo<NamedSlug[]>(() => {
    const currentYear = new Date().getFullYear();
    const list: NamedSlug[] = [];
    for (let y = currentYear; y >= 1990; y--) {
      list.push({ slug: String(y), name: `Năm ${y}` });
    }
    return list;
  }, []);

  const showToast = useCallback(
    (text: string, tone: 'neutral' | 'success' | 'warning' = 'neutral') => {
      const id = ++toastIdRef.current;
      setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 2800);
    },
    []
  );

  // Load taxonomies once (cached 24h in IndexedDB)
  useEffect(() => {
    void fetchTaxonomies().then((res) => {
      setCategories(res.categories);
      setCountries(res.countries);
    });
  }, []);

  // Load movie list from Two-Tier SWR Cache + API
  useEffect(() => {
    if (mode === 'favorites' || mode === 'history') {
      setLoading(false);
      setError(null);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const queryParams = {
      mode: mode === 'search' ? ('search' as const) : ('category' as const),
      category,
      keyword,
      filterCategory,
      filterCountry,
      filterYear,
      page,
      limit: 18,
    };

    fetchMovieList(queryParams, {
      signal: controller.signal,
      forceRefresh: reloadNonce > 0,
      onRevalidated: (fresh) => {
        if (!controller.signal.aborted) {
          setMovies(fresh.items);
          setCdnImage(fresh.cdnImage);
          setTotalPages(fresh.totalPages);
        }
      },
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        setMovies(result.items);
        setCdnImage(result.cdnImage);
        setTotalPages(result.totalPages);
        setLoading(false);

        // Predictive prefetch of the next page for instant Channel Down / Page Next
        if (settings.prefetchEnabled && page < result.totalPages) {
          window.setTimeout(() => {
            prefetchMovieList({ ...queryParams, page: page + 1 });
          }, 500);
        }
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Không thể tải danh sách phim.');
        setLoading(false);
      });

    return () => controller.abort();
  }, [
    mode,
    category,
    keyword,
    filterCategory,
    filterCountry,
    filterYear,
    page,
    reloadNonce,
    settings.prefetchEnabled,
  ]);

  const restoreFocus = useCallback(() => {
    window.setTimeout(() => {
      const el = lastFocusedRef.current;
      if (el && document.body.contains(el)) {
        el.focus();
      } else {
        const firstCard = gridContainerRef.current?.querySelector<HTMLElement>('[data-movie-card="true"]');
        firstCard?.focus();
      }
    }, 30);
  }, []);

  const openModalWithFocusMemory = useCallback((opener: () => void) => {
    lastFocusedRef.current = document.activeElement as HTMLElement | null;
    opener();
  }, []);

  const handleCloseDetail = useCallback(() => {
    setActiveMovieSlug(null);
    restoreFocus();
  }, [restoreFocus]);

  const handleCloseTopModal = useCallback((): boolean => {
    if (activePicker) {
      setActivePicker(null);
      restoreFocus();
      return true;
    }
    if (searchOpen) {
      setSearchOpen(false);
      restoreFocus();
      return true;
    }
    if (settingsOpen) {
      setSettingsOpen(false);
      restoreFocus();
      return true;
    }
    if (activeMovieSlug) {
      handleCloseDetail();
      return true;
    }
    if (confirmClearHistory) {
      setConfirmClearHistory(false);
      return true;
    }
    if (mode === 'search' || mode === 'favorites' || mode === 'history') {
      setMode('category');
      setCategory('moi-cap-nhat');
      setKeyword('');
      setPage(1);
      return true;
    }
    return false;
  }, [
    activeMovieSlug,
    activePicker,
    confirmClearHistory,
    handleCloseDetail,
    mode,
    restoreFocus,
    searchOpen,
    settingsOpen,
  ]);

  const goPrevPage = useCallback(() => {
    if (mode === 'favorites' || mode === 'history' || page <= 1) return;
    setPage((p) => Math.max(1, p - 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [mode, page]);

  const goNextPage = useCallback(() => {
    if (mode === 'favorites' || mode === 'history' || page >= totalPages) return;
    setPage((p) => Math.min(totalPages, p + 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [mode, page, totalPages]);

  useSpatialNavigation({
    onBack: handleCloseTopModal,
    onPagePrev: goPrevPage,
    onPageNext: goNextPage,
    onOpenSearch: () => openModalWithFocusMemory(() => setSearchOpen(true)),
  });

  const handleUpdateSettings = useCallback(
    (patch: Partial<TVSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        saveTVSettings(next);
        return next;
      });
    },
    []
  );

  const handleSelectNavTab = (tabId: NavTabType) => {
    setConfirmClearHistory(false);
    setReloadNonce(0);
    setPage(1);
    if (tabId === 'favorites' || tabId === 'history') {
      setMode(tabId);
    } else {
      setMode('category');
      setCategory(tabId);
      setKeyword('');
    }
  };

  const handleHomeReset = () => {
    setMode('category');
    setCategory('moi-cap-nhat');
    setKeyword('');
    setFilterCategory('');
    setFilterCountry('');
    setFilterYear('');
    setPage(1);
    setReloadNonce(0);
  };

  const handleSearchSubmit = (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setRecentSearches(addRecentSearch(clean));
    setKeyword(clean);
    setMode('search');
    setPage(1);
    setReloadNonce(0);
  };

  const handleResetFilters = () => {
    setFilterCategory('');
    setFilterCountry('');
    setFilterYear('');
    setPage(1);
  };

  const handleToggleFavorite = useCallback(
    (movie: MovieDetail, resolvedPoster: string) => {
      setFavorites((prev) => {
        const { list, isFav } = toggleFavoriteItem(prev, movie, resolvedPoster);
        showToast(isFav ? `Đã thêm "${movie.name}" vào Yêu thích` : `Đã bỏ yêu thích "${movie.name}"`, 'success');
        return list;
      });
    },
    [showToast]
  );

  const handleUpdateHistory = useCallback(
    (
      movie: MovieDetail,
      resolvedPoster: string,
      ep: { name: string; slug: string; server: string },
      currentTime: number,
      duration: number
    ) => {
      setHistory((prev) =>
        upsertHistoryItem(prev, movie, resolvedPoster, ep, currentTime, duration)
      );
    },
    []
  );

  const handleRemoveFavorite = (slug: string) => {
    const next = favorites.filter((f) => f.slug !== slug);
    saveFavorites(next);
    setFavorites(next);
  };

  const handleRemoveHistoryItem = (slug: string) => {
    const next = history.filter((h) => h.slug !== slug);
    saveHistory(next);
    setHistory(next);
  };

  const handleClearAllHistory = () => {
    saveHistory([]);
    setHistory([]);
    setConfirmClearHistory(false);
    showToast('Đã xóa toàn bộ lịch sử xem phim.', 'neutral');
  };

  const historyMap = useMemo(() => {
    const map = new Map<string, HistoryItem>();
    for (const item of history) {
      map.set(item.slug, item);
    }
    return map;
  }, [history]);

  const hasFilters = Boolean(filterCategory || filterCountry || filterYear);
  const selectedCategoryLabel =
    categories.find((c) => c.slug === filterCategory)?.name || 'Thể loại';
  const selectedCountryLabel =
    countries.find((c) => c.slug === filterCountry)?.name || 'Quốc gia';
  const selectedYearLabel = filterYear ? `Năm ${filterYear}` : 'Năm phát hành';

  const displayedItems: MovieSummary[] =
    mode === 'favorites'
      ? favorites
      : mode === 'history'
      ? history
      : movies;

  const headingTitle =
    mode === 'search'
      ? `Kết quả cho "${keyword}"`
      : mode === 'favorites'
      ? 'Phim yêu thích'
      : mode === 'history'
      ? 'Lịch sử xem gần đây'
      : TAB_LABELS[category] || 'Danh sách phim';

  const activeFilterSummary = [
    filterCategory ? selectedCategoryLabel : null,
    filterCountry ? selectedCountryLabel : null,
    filterYear ? `Năm ${filterYear}` : null,
  ].filter(Boolean) as string[];

  const activeBufferProfile = BUFFER_PROFILES[settings.bufferProfile];

  return (
    <div className={`min-h-screen bg-[#08090C] text-[#F4F5F7] ${settings.showRemoteHints ? 'pb-16' : 'pb-10'}`}>
      {/* Top Bar: Clean 3-zone contract (Wordmark — 5 single-line nav links — 1 primary Search CTA) */}
      <header className="sticky top-0 z-30 border-b border-[#1E222E] bg-[#08090C]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-5 py-3.5 sm:px-8">
          <button
            type="button"
            data-tv-focus="true"
            onClick={handleHomeReset}
            className="font-[var(--font-display)] text-2xl font-extrabold tracking-tight text-[#F4F5F7] whitespace-nowrap shrink-0"
          >
            <span className="text-[#E50914]">KK</span>Phim
          </button>

          <nav
            aria-label="Danh mục chính"
            className="hidden items-center gap-6 lg:flex"
          >
            {PRIMARY_NAV_TABS.map((tab) => {
              const active = mode === 'category' && category === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-tv-focus="true"
                  onClick={() => handleSelectNavTab(tab.id)}
                  className={`relative py-1.5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'text-white' : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {tab.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 -bottom-1 h-0.5 rounded-full bg-[#E50914]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            data-tv-focus="true"
            onClick={() => openModalWithFocusMemory(() => setSearchOpen(true))}
            className="flex h-10 items-center gap-2 rounded-lg bg-[#E50914] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#c80812] whitespace-nowrap shrink-0"
          >
            <Search className="h-4 w-4" />
            <span>Tìm phim</span>
          </button>
        </div>

        {/* Mobile / Narrow TV Category Row */}
        <div className="flex items-center gap-4 overflow-x-auto border-t border-[#161923] px-5 py-2.5 lg:hidden">
          {PRIMARY_NAV_TABS.map((tab) => {
            const active = mode === 'category' && category === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-tv-focus="true"
                onClick={() => handleSelectNavTab(tab.id)}
                className={`text-sm font-semibold whitespace-nowrap shrink-0 ${
                  active ? 'text-[#FACC15]' : 'text-zinc-400'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Workspace Control Strip: Library Tabs, TV-Friendly Filters & TV Optimization Drawer */}
      <section className="mx-auto max-w-[1440px] px-5 pt-5 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1D212D] pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-tv-focus="true"
              onClick={() => handleSelectNavTab('favorites')}
              className={`flex h-10 items-center gap-2 rounded-lg border px-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'favorites'
                  ? 'border-[#E50914] bg-[#E50914] text-white'
                  : 'border-[#232735] bg-[#12141B] text-zinc-200 hover:bg-[#191C26]'
              }`}
            >
              <Heart className="h-4 w-4" />
              <span>Yêu thích</span>
              <span className="font-mono text-xs tabular-nums opacity-80">{favorites.length}</span>
            </button>

            <button
              type="button"
              data-tv-focus="true"
              onClick={() => handleSelectNavTab('history')}
              className={`flex h-10 items-center gap-2 rounded-lg border px-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'history'
                  ? 'border-[#E50914] bg-[#E50914] text-white'
                  : 'border-[#232735] bg-[#12141B] text-zinc-200 hover:bg-[#191C26]'
              }`}
            >
              <Clock className="h-4 w-4" />
              <span>Lịch sử</span>
              <span className="font-mono text-xs tabular-nums opacity-80">{history.length}</span>
            </button>

            {mode !== 'favorites' && mode !== 'history' && (
              <>
                <span aria-hidden="true" className="mx-1 hidden h-5 w-px bg-[#232735] sm:inline-block" />

                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => openModalWithFocusMemory(() => setActivePicker('category'))}
                  className={`h-10 rounded-lg border px-3.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    filterCategory
                      ? 'border-[#FACC15]/70 bg-[#1B1F2C] text-[#FACC15]'
                      : 'border-[#232735] bg-[#12141B] text-zinc-200 hover:bg-[#191C26]'
                  }`}
                >
                  {selectedCategoryLabel}
                </button>

                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => openModalWithFocusMemory(() => setActivePicker('country'))}
                  className={`h-10 rounded-lg border px-3.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    filterCountry
                      ? 'border-[#FACC15]/70 bg-[#1B1F2C] text-[#FACC15]'
                      : 'border-[#232735] bg-[#12141B] text-zinc-200 hover:bg-[#191C26]'
                  }`}
                >
                  {selectedCountryLabel}
                </button>

                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => openModalWithFocusMemory(() => setActivePicker('year'))}
                  className={`h-10 rounded-lg border px-3.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    filterYear
                      ? 'border-[#FACC15]/70 bg-[#1B1F2C] text-[#FACC15]'
                      : 'border-[#232735] bg-[#12141B] text-zinc-200 hover:bg-[#191C26]'
                  }`}
                >
                  {selectedYearLabel}
                </button>

                {hasFilters && (
                  <button
                    type="button"
                    data-tv-focus="true"
                    onClick={handleResetFilters}
                    className="flex h-10 items-center gap-1.5 rounded-lg border border-[#2A2F3E] bg-[#191C26] px-3.5 text-xs font-medium text-zinc-300 hover:bg-[#232735] whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Đặt lại lọc</span>
                  </button>
                )}
              </>
            )}
          </div>

          <button
            type="button"
            data-tv-focus="true"
            onClick={() => openModalWithFocusMemory(() => setSettingsOpen(true))}
            className="flex h-10 items-center gap-2 rounded-lg border border-[#262B3A] bg-[#141720] px-4 text-sm font-medium text-zinc-100 transition-colors hover:bg-[#1C202C] whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="h-4 w-4 text-[#FACC15]" />
            <span>Tối ưu TV · {activeBufferProfile.shortLabel}</span>
          </button>
        </div>
      </section>

      {/* Main Content Area */}
      <main className="mx-auto max-w-[1440px] px-5 pt-6 sm:px-8">
        <div className="mb-5 flex flex-wrap items-baseline justify-between gap-4">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="font-[var(--font-display)] text-2xl font-bold tracking-tight text-[#F4F5F7]">
              {headingTitle}
            </h1>
            {activeFilterSummary.length > 0 && (
              <span className="text-sm text-zinc-400">
                {activeFilterSummary.join(' · ')}
              </span>
            )}
            {mode !== 'favorites' && mode !== 'history' && !loading && (
              <span className="font-mono text-xs tabular-nums text-zinc-500">
                Trang {page} / {totalPages}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {mode === 'search' && (
              <button
                type="button"
                data-tv-focus="true"
                onClick={handleHomeReset}
                className="h-9 rounded-lg border border-[#2A2F3E] bg-[#141720] px-3.5 text-xs font-medium text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
              >
                Xóa tìm kiếm
              </button>
            )}

            {mode === 'history' && history.length > 0 && !confirmClearHistory && (
              <button
                type="button"
                data-tv-focus="true"
                onClick={() => setConfirmClearHistory(true)}
                className="flex h-9 items-center gap-1.5 rounded-lg border border-[#2A2F3E] bg-[#141720] px-3.5 text-xs font-medium text-zinc-200 hover:bg-[#1E222E] whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Xóa lịch sử</span>
              </button>
            )}

            {confirmClearHistory && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-zinc-300">Xóa toàn bộ lịch sử?</span>
                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={handleClearAllHistory}
                  className="h-9 rounded-lg bg-[#E50914] px-3.5 text-xs font-semibold text-white hover:bg-[#c80812]"
                >
                  Xác nhận xóa
                </button>
                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => setConfirmClearHistory(false)}
                  className="h-9 rounded-lg border border-[#2A2F3E] bg-[#141720] px-3 text-xs font-medium text-zinc-200 hover:bg-[#1E222E]"
                >
                  Hủy
                </button>
              </div>
            )}

            {mode !== 'favorites' && mode !== 'history' && (
              <button
                type="button"
                data-tv-focus="true"
                onClick={() => setReloadNonce((n) => n + 1)}
                title="Tải mới từ máy chủ"
                className="flex h-9 items-center gap-1.5 rounded-lg border border-[#232735] bg-[#12141B] px-3 text-xs font-medium text-zinc-300 hover:bg-[#1A1E2A] whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Làm mới</span>
              </button>
            )}
          </div>
        </div>

        {/* Movie Grid / Skeleton / Empty / Error */}
        <div ref={gridContainerRef}>
          {loading ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {Array.from({ length: 12 }).map((_, idx) => (
                <div
                  key={idx}
                  className="overflow-hidden rounded-xl border border-[#1E222E] bg-[#12141B]"
                >
                  <div className="aspect-[2/3] w-full animate-pulse bg-[#181C27]" />
                  <div className="space-y-2 p-3">
                    <div className="h-4 w-4/5 animate-pulse rounded bg-[#1E222F]" />
                    <div className="h-3 w-1/2 animate-pulse rounded bg-[#181C27]" />
                  </div>
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-[#262B3A] bg-[#12141B] px-6 py-16 text-center">
              <p className="text-base font-medium text-red-400">{error}</p>
              <p className="mt-1.5 text-sm text-zinc-400">
                Kiểm tra kết nối mạng Wi-Fi / LAN trên TV hoặc thử tải lại.
              </p>
              <button
                type="button"
                data-tv-focus="true"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="mt-5 flex h-11 items-center gap-2 rounded-lg bg-[#E50914] px-6 text-sm font-semibold text-white hover:bg-[#c80812]"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Thử tải lại</span>
              </button>
            </div>
          ) : displayedItems.length === 0 ? (
            <div className="rounded-2xl border border-[#232735] bg-[#12141B] px-6 py-20 text-center">
              <p className="text-base text-zinc-300">
                {mode === 'favorites'
                  ? 'Bạn chưa lưu bộ phim yêu thích nào.'
                  : mode === 'history'
                  ? 'Chưa có lịch sử xem phim trên thiết bị này.'
                  : 'Không tìm thấy bộ phim nào phù hợp với bộ lọc hiện tại.'}
              </p>
              {(hasFilters || mode === 'search') && (
                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={handleHomeReset}
                  className="mt-5 h-10 rounded-lg bg-[#E50914] px-5 text-sm font-semibold text-white hover:bg-[#c80812]"
                >
                  Xem phim mới cập nhật
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {displayedItems.map((movie, idx) => (
                <MovieCard
                  key={`${movie.slug}-${idx}`}
                  movie={movie}
                  cdn={mode === 'favorites' || mode === 'history' ? DEFAULT_IMG_CDN : cdnImage}
                  historyMeta={historyMap.get(movie.slug)}
                  webpOptimization={settings.webpOptimization}
                  prefetchEnabled={settings.prefetchEnabled}
                  removable={mode === 'favorites' || mode === 'history'}
                  onRemove={
                    mode === 'favorites'
                      ? handleRemoveFavorite
                      : mode === 'history'
                      ? handleRemoveHistoryItem
                      : undefined
                  }
                  onSelect={(slug) =>
                    openModalWithFocusMemory(() => setActiveMovieSlug(slug))
                  }
                  priority={idx < 6}
                />
              ))}
            </div>
          )}
        </div>

        {/* Pagination */}
        {mode !== 'favorites' && mode !== 'history' && !loading && !error && movies.length > 0 && (
          <div className="mt-10 flex items-center justify-center gap-4">
            <button
              type="button"
              data-tv-focus="true"
              disabled={page <= 1}
              onClick={goPrevPage}
              className="flex h-11 items-center gap-2 rounded-lg border border-[#262B3A] bg-[#12141B] px-5 text-sm font-semibold text-zinc-100 transition-colors hover:bg-[#1C202C] disabled:cursor-not-allowed disabled:opacity-35 whitespace-nowrap"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Trang trước</span>
            </button>

            <span className="font-mono text-sm tabular-nums text-zinc-300">
              Trang {page} / {totalPages}
            </span>

            <button
              type="button"
              data-tv-focus="true"
              disabled={page >= totalPages}
              onClick={goNextPage}
              className="flex h-11 items-center gap-2 rounded-lg border border-[#262B3A] bg-[#12141B] px-5 text-sm font-semibold text-zinc-100 transition-colors hover:bg-[#1C202C] disabled:cursor-not-allowed disabled:opacity-35 whitespace-nowrap"
            >
              <span>Trang sau</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </main>

      {/* Optional Quiet Remote Control Hint Bar (User-toggleable in Settings) */}
      {settings.showRemoteHints && (
        <footer className="fixed inset-x-0 bottom-0 z-20 hidden border-t border-[#1D212D] bg-[#08090C]/95 px-6 py-2 text-center text-xs text-zinc-400 backdrop-blur-sm md:block">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-center gap-x-5 gap-y-1">
            <span>
              <strong className="font-mono text-[#FACC15]">▲ ▼ ◀ ▶</strong> Di chuyển
            </span>
            <span>
              <strong className="font-mono text-[#FACC15]">OK</strong> Chọn / Phát-Dừng
            </span>
            <span>
              <strong className="font-mono text-[#FACC15]">◀ ▶</strong> Tua tăng tốc khi phát
            </span>
            <span>
              <strong className="font-mono text-[#FACC15]">CH+ / CH-</strong> Đổi trang / Đổi tập
            </span>
            <span>
              <strong className="font-mono text-[#FACC15]">F</strong> Toàn màn hình
            </span>
            <span>
              <strong className="font-mono text-[#FACC15]">Back / ESC</strong> Quay lại
            </span>
          </div>
        </footer>
      )}

      {/* Modals */}
      {activePicker === 'category' && (
        <FilterPickerModal
          title="Chọn thể loại phim"
          options={categories}
          selectedValue={filterCategory}
          allLabel="Tất cả thể loại"
          onSelect={(val) => {
            setFilterCategory(val);
            setPage(1);
          }}
          onClose={() => {
            setActivePicker(null);
            restoreFocus();
          }}
        />
      )}

      {activePicker === 'country' && (
        <FilterPickerModal
          title="Chọn quốc gia"
          options={countries}
          selectedValue={filterCountry}
          allLabel="Tất cả quốc gia"
          onSelect={(val) => {
            setFilterCountry(val);
            setPage(1);
          }}
          onClose={() => {
            setActivePicker(null);
            restoreFocus();
          }}
        />
      )}

      {activePicker === 'year' && (
        <FilterPickerModal
          title="Chọn năm phát hành"
          options={yearOptions}
          selectedValue={filterYear}
          allLabel="Tất cả năm"
          onSelect={(val) => {
            setFilterYear(val);
            setPage(1);
          }}
          onClose={() => {
            setActivePicker(null);
            restoreFocus();
          }}
        />
      )}

      {searchOpen && (
        <SearchModal
          initialKeyword={keyword}
          recentSearches={recentSearches}
          onSubmitSearch={handleSearchSubmit}
          onRemoveRecent={(term) => setRecentSearches(removeRecentSearch(term))}
          onClose={() => {
            setSearchOpen(false);
            restoreFocus();
          }}
        />
      )}

      {settingsOpen && (
        <TvSettingsModal
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onCacheCleared={() => {
            showToast('Đã xóa bộ nhớ đệm API. Đang tải dữ liệu mới...', 'success');
            setReloadNonce((n) => n + 1);
          }}
          onClose={() => {
            setSettingsOpen(false);
            restoreFocus();
          }}
        />
      )}

      {activeMovieSlug && (
        <MovieDetailModal
          slug={activeMovieSlug}
          settings={settings}
          isFavorite={favorites.some((f) => f.slug === activeMovieSlug)}
          historyEntry={historyMap.get(activeMovieSlug) || null}
          onToggleFavorite={handleToggleFavorite}
          onUpdateHistory={handleUpdateHistory}
          onToast={showToast}
          onClose={handleCloseDetail}
        />
      )}

      {/* Non-blocking Toast Notifications (No window.alert) */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed bottom-14 right-5 z-50 flex flex-col gap-2"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`rounded-xl border px-4 py-3 text-sm font-medium shadow-2xl ${
                t.tone === 'success'
                  ? 'border-emerald-700/70 bg-[#102018] text-emerald-100'
                  : t.tone === 'warning'
                  ? 'border-amber-600/70 bg-[#241B0E] text-amber-100'
                  : 'border-[#2A2F3E] bg-[#161923] text-zinc-100'
              }`}
            >
              {t.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
