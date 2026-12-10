import { Heart, Play, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_IMG_CDN,
  fetchMovieDetail,
  formatTime,
  prefetchM3u8Manifest,
  resolveRawImageUrl,
  stripHtml,
} from '../services/api';
import {
  ActiveEpisode,
  EpisodeServer,
  HistoryItem,
  MovieDetail,
  TVSettings,
} from '../types/movie';
import { CinemaPlayer, enterDocumentFullscreen, exitFullscreen } from './CinemaPlayer';
import { PosterImage } from './PosterImage';

interface MovieDetailModalProps {
  slug: string;
  settings: TVSettings;
  isFavorite: boolean;
  historyEntry: HistoryItem | null;
  onToggleFavorite: (movie: MovieDetail, resolvedPoster: string) => void;
  onUpdateHistory: (
    movie: MovieDetail,
    resolvedPoster: string,
    ep: { name: string; slug: string; server: string },
    currentTime: number,
    duration: number,
    silent?: boolean
  ) => void;
  onTheaterModeChange?: (active: boolean) => void;
  onToast: (text: string, tone?: 'neutral' | 'success' | 'warning') => void;
  onClose: () => void;
}

const EPISODES_PER_GROUP = 36;

export function MovieDetailModal({
  slug,
  settings,
  isFavorite,
  historyEntry,
  onToggleFavorite,
  onUpdateHistory,
  onTheaterModeChange,
  onToast,
  onClose,
}: MovieDetailModalProps) {
  const modalScrollRef = useRef<HTMLDivElement>(null);
  const primaryActionRef = useRef<HTMLButtonElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [movie, setMovie] = useState<MovieDetail | null>(null);
  const [servers, setServers] = useState<EpisodeServer[]>([]);
  const [selectedServerIdx, setSelectedServerIdx] = useState(0);
  const [epGroupIdx, setEpGroupIdx] = useState(0);
  const [activeEpisode, setActiveEpisode] = useState<ActiveEpisode | null>(null);
  const [isTheaterMode, setIsTheaterMode] = useState(false);
  const [resumeSeconds, setResumeSeconds] = useState(0);

  useEffect(() => {
    const active = Boolean(activeEpisode && isTheaterMode);
    onTheaterModeChange?.(active);
    return () => {
      onTheaterModeChange?.(false);
    };
  }, [activeEpisode, isTheaterMode, onTheaterModeChange]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setMovie(null);
    setServers([]);
    setActiveEpisode(null);
    setIsTheaterMode(false);
    setSelectedServerIdx(0);
    setEpGroupIdx(0);

    fetchMovieDetail(slug, {
      signal: controller.signal,
      onRevalidated: (fresh) => {
        if (fresh?.status && fresh.movie) {
          setMovie(fresh.movie);
          setServers(fresh.episodes || []);
        }
      },
    })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (!data.status || !data.movie) {
          setError('Không tìm thấy thông tin bộ phim này.');
          setLoading(false);
          window.setTimeout(() => closeBtnRef.current?.focus(), 40);
          return;
        }
        setMovie(data.movie);
        const epServers = data.episodes || [];
        setServers(epServers);

        let targetM3u8 = epServers[0]?.server_data?.[0]?.link_m3u8;

        // Pre-select server matching watch history if available
        if (historyEntry?.epServer) {
          const foundIdx = epServers.findIndex((s) => s.server_name === historyEntry.epServer);
          if (foundIdx >= 0) {
            setSelectedServerIdx(foundIdx);
            const epIdx = (epServers[foundIdx].server_data || []).findIndex(
              (e) => e.name === historyEntry.epName
            );
            if (epIdx >= 0) {
              setEpGroupIdx(Math.floor(epIdx / EPISODES_PER_GROUP));
              targetM3u8 = epServers[foundIdx].server_data[epIdx]?.link_m3u8 || targetM3u8;
            }
          }
        }

        if (settings.prefetchEnabled && targetM3u8) {
          prefetchM3u8Manifest(targetM3u8);
        }

        setLoading(false);
        window.setTimeout(() => {
          (primaryActionRef.current || closeBtnRef.current)?.focus();
        }, 40);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Lỗi tải chi tiết phim.');
        setLoading(false);
        window.setTimeout(() => closeBtnRef.current?.focus(), 40);
      });

    return () => {
      controller.abort();
      exitFullscreen();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  const resolvedPoster = useMemo(() => {
    if (!movie) return '';
    return resolveRawImageUrl(movie.poster_url || movie.thumb_url, DEFAULT_IMG_CDN);
  }, [movie]);

  const activeServer = servers[selectedServerIdx] || null;
  const serverEpisodes = useMemo(() => activeServer?.server_data || [], [activeServer]);

  const totalGroups = Math.max(1, Math.ceil(serverEpisodes.length / EPISODES_PER_GROUP));
  const visibleEpisodes = useMemo(() => {
    const start = epGroupIdx * EPISODES_PER_GROUP;
    return serverEpisodes.slice(start, start + EPISODES_PER_GROUP).map((ep, offset) => ({
      ep,
      globalIndex: start + offset,
    }));
  }, [epGroupIdx, serverEpisodes]);

  const startEpisode = useCallback(
    (serverIdx: number, epIdx: number) => {
      const srv = servers[serverIdx];
      const ep = srv?.server_data?.[epIdx];
      if (!movie || !srv || !ep) return;

      const serverName = srv.server_name || `Server ${serverIdx + 1}`;
      const epName = ep.name || `Tập ${epIdx + 1}`;
      const epSlug = ep.slug || epName;

      const resume =
        historyEntry && historyEntry.epName === epName && historyEntry.currentTime > 5
          ? historyEntry.currentTime
          : 0;

      // Trigger browser fullscreen synchronously inside the user click gesture (critical for Android projectors)
      if (settings.autoFullscreen) {
        enterDocumentFullscreen();
      }

      setSelectedServerIdx(serverIdx);
      setEpGroupIdx(Math.floor(epIdx / EPISODES_PER_GROUP));
      setResumeSeconds(resume);
      setIsTheaterMode(true);
      setActiveEpisode({
        name: epName,
        slug: epSlug,
        server: serverName,
        embed: ep.link_embed || '',
        m3u8: ep.link_m3u8 || '',
        serverIndex: serverIdx,
        episodeIndex: epIdx,
      });

      onUpdateHistory(
        movie,
        resolvedPoster,
        { name: epName, slug: epSlug, server: serverName },
        resume,
        historyEntry && historyEntry.epName === epName ? historyEntry.duration : 0
      );

      modalScrollRef.current?.scrollTo(0, 0);
    },
    [historyEntry, movie, onUpdateHistory, resolvedPoster, servers, settings.autoFullscreen]
  );

  const handleWatchPrimary = useCallback(() => {
    if (!servers.length) return;
    if (historyEntry) {
      for (let s = 0; s < servers.length; s++) {
        const list = servers[s].server_data || [];
        const matchIdx = list.findIndex((e) => e.name === historyEntry.epName);
        if (matchIdx >= 0) {
          if (!historyEntry.epServer || servers[s].server_name === historyEntry.epServer) {
            startEpisode(s, matchIdx);
            return;
          }
        }
      }
      // Fallback: match episode name on any server
      for (let s = 0; s < servers.length; s++) {
        const list = servers[s].server_data || [];
        const matchIdx = list.findIndex((e) => e.name === historyEntry.epName);
        if (matchIdx >= 0) {
          startEpisode(s, matchIdx);
          return;
        }
      }
    }
    if ((servers[0]?.server_data?.length || 0) > 0) {
      startEpisode(0, 0);
    }
  }, [historyEntry, servers, startEpisode]);

  const prevEpisode = useMemo<ActiveEpisode | null>(() => {
    if (!activeEpisode) return null;
    const srv = servers[activeEpisode.serverIndex];
    const prevIdx = activeEpisode.episodeIndex - 1;
    const ep = srv?.server_data?.[prevIdx];
    if (!srv || !ep) return null;
    return {
      name: ep.name || `Tập ${prevIdx + 1}`,
      slug: ep.slug || ep.name || `tap-${prevIdx + 1}`,
      server: srv.server_name || `Server ${activeEpisode.serverIndex + 1}`,
      embed: ep.link_embed || '',
      m3u8: ep.link_m3u8 || '',
      serverIndex: activeEpisode.serverIndex,
      episodeIndex: prevIdx,
    };
  }, [activeEpisode, servers]);

  const nextEpisode = useMemo<ActiveEpisode | null>(() => {
    if (!activeEpisode) return null;
    const srv = servers[activeEpisode.serverIndex];
    const nextIdx = activeEpisode.episodeIndex + 1;
    const ep = srv?.server_data?.[nextIdx];
    if (!srv || !ep) return null;
    return {
      name: ep.name || `Tập ${nextIdx + 1}`,
      slug: ep.slug || ep.name || `tap-${nextIdx + 1}`,
      server: srv.server_name || `Server ${activeEpisode.serverIndex + 1}`,
      embed: ep.link_embed || '',
      m3u8: ep.link_m3u8 || '',
      serverIndex: activeEpisode.serverIndex,
      episodeIndex: nextIdx,
    };
  }, [activeEpisode, servers]);

  const metaPieces = useMemo(() => {
    if (!movie) return [];
    const list: string[] = [];
    if (movie.quality) list.push(movie.quality);
    if (movie.lang) list.push(movie.lang);
    if (movie.year) list.push(String(movie.year));
    if (movie.time) list.push(movie.time);
    if (movie.episode_current) list.push(movie.episode_current);
    return list;
  }, [movie]);

  const joinNames = (arr?: { name: string }[]) =>
    arr && arr.length > 0 ? arr.map((x) => x.name).filter(Boolean).join(', ') : 'Đang cập nhật';

  const joinStrings = (arr?: string[]) =>
    arr && arr.length > 0 ? arr.filter(Boolean).join(', ') : 'Đang cập nhật';

  const hasAnyEpisode = servers.some((s) => (s.server_data?.length || 0) > 0);

  // Bare-metal full-viewport Theater Mode: zero modal borders/shadows/scroll containers/background DOM
  // so Android projector GPUs can promote <video> straight to Hardware Direct Scanout.
  if (activeEpisode && movie && isTheaterMode) {
    return (
      <div data-tv-modal="true" className="fixed inset-0 z-50 bg-black">
        <CinemaPlayer
          movie={movie}
          episode={activeEpisode}
          prevEpisode={prevEpisode}
          nextEpisode={nextEpisode}
          resumeTime={resumeSeconds}
          settings={settings}
          theaterMode
          onExitTheater={() => {
            exitFullscreen();
            setIsTheaterMode(false);
          }}
          onProgress={(time, dur) =>
            onUpdateHistory(
              movie,
              resolvedPoster,
              {
                name: activeEpisode.name,
                slug: activeEpisode.slug,
                server: activeEpisode.server,
              },
              time,
              dur,
              true
            )
          }
          onSelectEpisode={(targetEp) =>
            startEpisode(targetEp.serverIndex, targetEp.episodeIndex)
          }
          onToast={onToast}
        />
      </div>
    );
  }

  return (
    <div
      data-tv-modal="true"
      ref={modalScrollRef}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          exitFullscreen();
          onClose();
        }
      }}
      className={`fixed inset-0 z-40 flex items-start justify-center overflow-y-auto px-3 py-5 sm:px-6 ${
        activeEpisode ? 'bg-[#08090C]' : 'bg-black/90'
      }`}
    >
      <div className="relative my-auto w-full max-w-5xl overflow-hidden rounded-2xl border border-[#262B3A] bg-[#12141B] shadow-2xl">
        <button
          ref={closeBtnRef}
          type="button"
          data-tv-focus="true"
          onClick={() => {
            exitFullscreen();
            onClose();
          }}
          aria-label="Đóng chi tiết phim"
          title="Đóng (ESC / Back)"
          className="absolute right-3.5 top-3.5 z-30 flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/80 text-white transition-colors hover:bg-[#E50914]"
        >
          <X className="h-5 w-5" />
        </button>

        {activeEpisode && movie && (
          <CinemaPlayer
            movie={movie}
            episode={activeEpisode}
            prevEpisode={prevEpisode}
            nextEpisode={nextEpisode}
            resumeTime={resumeSeconds}
            settings={settings}
            theaterMode={false}
            onEnterTheater={() => {
              if (settings.autoFullscreen) {
                enterDocumentFullscreen();
              }
              setIsTheaterMode(true);
            }}
            onProgress={(time, dur) =>
              onUpdateHistory(
                movie,
                resolvedPoster,
                {
                  name: activeEpisode.name,
                  slug: activeEpisode.slug,
                  server: activeEpisode.server,
                },
                time,
                dur,
                true
              )
            }
            onSelectEpisode={(targetEp) =>
              startEpisode(targetEp.serverIndex, targetEp.episodeIndex)
            }
            onToast={onToast}
          />
        )}

        <div className="p-6 sm:p-8">
          {loading ? (
            <div className="flex flex-col sm:flex-row">
              <div className="mb-5 h-64 w-44 shrink-0 animate-pulse rounded-xl bg-[#1A1E2A] sm:mb-0 sm:mr-6" />
              <div className="flex-1 space-y-3">
                <div className="h-8 w-2/3 animate-pulse rounded-lg bg-[#1A1E2A]" />
                <div className="h-4 w-1/3 animate-pulse rounded bg-[#1A1E2A]" />
                <div className="h-11 w-48 animate-pulse rounded-lg bg-[#1A1E2A]" />
                <div className="h-24 w-full animate-pulse rounded-lg bg-[#1A1E2A]" />
              </div>
            </div>
          ) : error || !movie ? (
            <div className="py-12 text-center">
              <p className="text-base text-red-400">{error || 'Không tải được thông tin phim.'}</p>
              <button
                type="button"
                data-tv-focus="true"
                onClick={onClose}
                className="mt-4 h-11 rounded-lg bg-[#1E222F] px-6 text-sm font-medium text-white hover:bg-[#2A2F40]"
              >
                Quay lại danh sách
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row">
                <div className="mb-5 w-36 shrink-0 overflow-hidden rounded-xl border border-[#262B3A] bg-[#0D0F15] sm:mb-0 sm:mr-6 sm:w-44">
                  <div className="relative block h-0 w-full pb-[150%]">
                    <PosterImage
                      src={movie.poster_url || movie.thumb_url}
                      alt={movie.name}
                      webpOptimization={settings.webpOptimization}
                      priority
                    />
                  </div>
                </div>

                <div className="min-w-0 flex-1">
                  <h2 className="pr-10 font-[var(--font-display)] text-2xl font-bold leading-tight text-[#F4F5F7] text-balance sm:text-3xl">
                    {movie.name}
                  </h2>

                  {movie.origin_name && (
                    <p className="mt-1 text-sm text-zinc-400">{movie.origin_name}</p>
                  )}

                  {metaPieces.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center text-sm text-zinc-300">
                      {metaPieces.map((item, idx) => (
                        <span key={`${item}-${idx}`} className="mb-1 mr-2 inline-flex items-center">
                          {idx > 0 && (
                            <span aria-hidden="true" className="mr-2 text-zinc-600">
                              ·
                            </span>
                          )}
                          <span className={idx === 0 ? 'font-semibold text-[#FACC15]' : ''}>
                            {item}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="mt-5 flex flex-wrap items-center">
                    {hasAnyEpisode && (
                      <button
                        ref={primaryActionRef}
                        type="button"
                        data-tv-focus="true"
                        onClick={handleWatchPrimary}
                        className="mb-2 mr-3 flex h-11 items-center rounded-lg bg-[#E50914] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#c80812] whitespace-nowrap shrink-0"
                      >
                        <Play className="mr-2 h-4 w-4 fill-current" />
                        <span>
                          {historyEntry
                            ? `Xem tiếp · ${historyEntry.epName}${
                                historyEntry.currentTime > 5
                                  ? ` (${formatTime(historyEntry.currentTime)})`
                                  : ''
                              }`
                            : 'Xem ngay'}
                        </span>
                      </button>
                    )}

                    <button
                      ref={!hasAnyEpisode ? primaryActionRef : undefined}
                      type="button"
                      data-tv-focus="true"
                      onClick={() => onToggleFavorite(movie, resolvedPoster)}
                      className={`mb-2 flex h-11 items-center rounded-lg border px-5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        isFavorite
                          ? 'border-[#BE123C] bg-[#BE123C] text-white'
                          : 'border-[#2A2F3E] bg-[#191C26] text-zinc-100 hover:bg-[#232735]'
                      }`}
                    >
                      <Heart className={`mr-2 h-4 w-4 ${isFavorite ? 'fill-current' : ''}`} />
                      <span>{isFavorite ? 'Đã yêu thích' : 'Yêu thích'}</span>
                    </button>
                  </div>

                  <dl className="mt-5 grid grid-cols-1 gap-y-1.5 text-sm text-zinc-400 sm:grid-cols-2 sm:gap-x-6">
                    <div>
                      <dt className="inline font-medium text-zinc-200">Thể loại: </dt>
                      <dd className="inline">{joinNames(movie.category)}</dd>
                    </div>
                    <div>
                      <dt className="inline font-medium text-zinc-200">Quốc gia: </dt>
                      <dd className="inline">{joinNames(movie.country)}</dd>
                    </div>
                    <div>
                      <dt className="inline font-medium text-zinc-200">Đạo diễn: </dt>
                      <dd className="inline">{joinStrings(movie.director)}</dd>
                    </div>
                    <div>
                      <dt className="inline font-medium text-zinc-200">Diễn viên: </dt>
                      <dd className="inline">{joinStrings(movie.actor)}</dd>
                    </div>
                  </dl>
                </div>
              </div>

              <p className="mt-6 border-t border-[#232735] pt-5 text-sm leading-relaxed text-zinc-300">
                {stripHtml(movie.content) || 'Chưa có mô tả nội dung cho bộ phim này.'}
              </p>

              {/* Episodes Section */}
              <section className="mt-6 border-t border-[#232735] pt-6">
                {servers.length === 0 ? (
                  <p className="text-sm text-zinc-400">Phim hiện chưa có tập phát sóng.</p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between">
                      <div className="flex flex-wrap items-center">
                        {servers.map((srv, idx) => {
                          const selected = idx === selectedServerIdx;
                          return (
                            <button
                              key={`${srv.server_name}-${idx}`}
                              type="button"
                              data-tv-focus="true"
                              onClick={() => {
                                setSelectedServerIdx(idx);
                                setEpGroupIdx(0);
                              }}
                              className={`mb-2 mr-2 h-10 rounded-lg border px-4 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                                selected
                                  ? 'border-[#FACC15] bg-[#1F2330] text-[#FACC15]'
                                  : 'border-[#262B3A] bg-[#161922] text-zinc-300 hover:bg-[#1E222E]'
                              }`}
                            >
                              {srv.server_name || `Server ${idx + 1}`} (
                              {srv.server_data?.length || 0})
                            </button>
                          );
                        })}
                      </div>

                      {totalGroups > 1 && (
                        <div className="flex flex-wrap items-center">
                          {Array.from({ length: totalGroups }).map((_, gIdx) => {
                            const startNum = gIdx * EPISODES_PER_GROUP + 1;
                            const endNum = Math.min(
                              serverEpisodes.length,
                              (gIdx + 1) * EPISODES_PER_GROUP
                            );
                            const active = gIdx === epGroupIdx;
                            return (
                              <button
                                key={gIdx}
                                type="button"
                                data-tv-focus="true"
                                onClick={() => setEpGroupIdx(gIdx)}
                                className={`mb-2 mr-1.5 h-9 rounded-lg border px-3 font-mono text-xs font-medium tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                                  active
                                    ? 'border-[#E50914] bg-[#E50914] text-white'
                                    : 'border-[#262B3A] bg-[#161922] text-zinc-300 hover:bg-[#1E222E]'
                                }`}
                              >
                                {startNum}–{endNum}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="-mx-1 mt-3 flex flex-wrap">
                      {visibleEpisodes.map(({ ep, globalIndex }) => {
                        const epName = ep.name || `Tập ${globalIndex + 1}`;
                        const isPlayingNow =
                          activeEpisode?.serverIndex === selectedServerIdx &&
                          activeEpisode?.episodeIndex === globalIndex;
                        const isWatched = historyEntry?.epName === epName;
                        return (
                          <div
                            key={`${ep.slug || epName}-${globalIndex}`}
                            className="mb-2 w-1/3 px-1 sm:w-1/6 md:w-[11.111%]"
                          >
                            <button
                              type="button"
                              data-tv-focus="true"
                              onClick={() => startEpisode(selectedServerIdx, globalIndex)}
                              className={`h-11 w-full rounded-lg border px-2 text-center text-sm font-medium transition-colors truncate ${
                                isPlayingNow
                                  ? 'border-[#E50914] bg-[#E50914] font-semibold text-white'
                                  : isWatched
                                  ? 'border-[#FACC15]/50 bg-[#1B1E2A] text-[#FACC15]'
                                  : 'border-[#262B3A] bg-[#0F1118] text-zinc-200 hover:bg-[#1B1F2C]'
                              }`}
                            >
                              {epName}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
