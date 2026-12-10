import Hls, { Level } from 'hls.js';
import {
  Check,
  Copy,
  ExternalLink,
  FastForward,
  Maximize,
  Minimize,
  Pause,
  Play,
  Rewind,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Tv,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { moveSpatialFocus, normalizeRemoteKey } from '../hooks/useSpatialNavigation';
import { formatTime, prefetchM3u8Manifest } from '../services/api';
import { BUFFER_PROFILES } from '../services/storage';
import { ActiveEpisode, MovieDetail, TVSettings } from '../types/movie';

interface CinemaPlayerProps {
  movie: MovieDetail;
  episode: ActiveEpisode;
  prevEpisode: ActiveEpisode | null;
  nextEpisode: ActiveEpisode | null;
  resumeTime: number;
  settings: TVSettings;
  theaterMode?: boolean;
  onExitTheater?: () => void;
  onEnterTheater?: () => void;
  onProgress: (currentTime: number, duration: number) => void;
  onSelectEpisode: (ep: ActiveEpisode) => void;
  onToast: (text: string, tone?: 'neutral' | 'success' | 'warning') => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5];

function isAndroidOrTvBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /(Android|SmartTV|SMART-TV|Tizen|Web0S|GoogleTV|AFT|Projector|CrKey|MiTV|Mobile)/i.test(ua);
}

function browserSupportsNativeHls(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const v = document.createElement('video');
    return Boolean(
      v.canPlayType('application/vnd.apple.mpegurl') || v.canPlayType('application/x-mpegURL')
    );
  } catch {
    return false;
  }
}

function getPreferredInitialMode(hasM3u8: boolean): 'hls' | 'native' | 'embed' {
  if (!hasM3u8) return 'embed';
  // On Android projectors/TVs, Native HTML5 HLS routes straight to hardware MediaCodec/ExoPlayer
  // with zero JS MPEG-TS transmuxing overhead. Desktop browsers still default to HLS.js.
  if (isAndroidOrTvBrowser() && browserSupportsNativeHls()) {
    return 'native';
  }
  return 'hls';
}

function formatVideoResolution(width: number, height: number): string {
  if (height >= 2000 || width >= 3600) return '4K 2160p';
  if (height >= 1400 || width >= 2500) return '2K 1440p';
  if (height >= 1000 || width >= 1800) return 'Full HD 1080p';
  if (height >= 680 || width >= 1200) return 'HD 720p';
  if (height > 0) return `${height}p`;
  return '';
}

function applyResolutionPreference(
  hls: Hls,
  parsedLevels: Level[],
  pref: TVSettings['maxResolution']
): number {
  if (!parsedLevels.length) {
    hls.autoLevelCapping = -1;
    return -1;
  }
  if (parsedLevels.length === 1) {
    hls.autoLevelCapping = -1;
    return -1;
  }
  if (pref === 'max') {
    hls.autoLevelCapping = -1;
    let bestIdx = parsedLevels.length - 1;
    let bestScore = -1;
    for (let i = 0; i < parsedLevels.length; i++) {
      const score = (parsedLevels[i]?.height || 0) * 10_000_000 + (parsedLevels[i]?.bitrate || 0);
      if (score >= bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    hls.currentLevel = bestIdx;
    return bestIdx;
  }
  if (pref === '1080p' || pref === '720p') {
    const maxH = pref === '1080p' ? 1080 : 720;
    let capIdx = -1;
    let capHeight = -1;
    for (let i = 0; i < parsedLevels.length; i++) {
      const h = parsedLevels[i]?.height || 0;
      if (h > 0 && h <= maxH && h >= capHeight) {
        capHeight = h;
        capIdx = i;
      }
    }
    hls.autoLevelCapping = capIdx;
    hls.currentLevel = -1;
    return -1;
  }
  // 'auto'
  hls.autoLevelCapping = -1;
  hls.currentLevel = -1;
  return -1;
}

function isFullscreenActive(): boolean {
  const doc = document as Document & {
    webkitFullscreenElement?: Element;
    mozFullScreenElement?: Element;
  };
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement || doc.mozFullScreenElement);
}

function enterFullscreen(el: HTMLElement | null): void {
  if (!el || isFullscreenActive()) return;
  const target = el as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
    mozRequestFullScreen?: () => Promise<void> | void;
  };
  try {
    const fn =
      target.requestFullscreen || target.webkitRequestFullscreen || target.mozRequestFullScreen;
    if (fn) {
      const p = fn.call(target);
      if (p && typeof (p as Promise<void>).catch === 'function') {
        (p as Promise<void>).catch(() => {});
      }
    }
  } catch {
    // Fullscreen rejected by browser policy
  }
}

export function enterDocumentFullscreen(): void {
  if (typeof document === 'undefined') return;
  enterFullscreen(document.documentElement);
}

export function exitFullscreen(): void {
  if (!isFullscreenActive()) return;
  const doc = document as Document & {
    webkitExitFullscreen?: () => Promise<void> | void;
    mozCancelFullScreen?: () => Promise<void> | void;
  };
  try {
    const fn = doc.exitFullscreen || doc.webkitExitFullscreen || doc.mozCancelFullScreen;
    if (fn) {
      const p = fn.call(doc);
      if (p && typeof (p as Promise<void>).catch === 'function') {
        (p as Promise<void>).catch(() => {});
      }
    }
  } catch {
    // Ignore
  }
}

export function CinemaPlayer({
  movie,
  episode,
  prevEpisode,
  nextEpisode,
  resumeTime,
  settings,
  theaterMode = false,
  onExitTheater,
  onEnterTheater,
  onProgress,
  onSelectEpisode,
  onToast,
}: CinemaPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsBarRef = useRef<HTMLDivElement>(null);
  const playBtnRef = useRef<HTMLButtonElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const lastSaveRef = useRef(0);
  const hudTimerRef = useRef<number | null>(null);
  const osdTimerRef = useRef<number | null>(null);
  const seekBurstRef = useRef<{ dir: number; count: number; lastTs: number }>({
    dir: 0,
    count: 0,
    lastTs: 0,
  });
  const prefetchedNextRef = useRef(false);
  const triedModesRef = useRef<Set<string>>(new Set());
  const workerDisabledRef = useRef(false);
  const hudVisibleRef = useRef(true);
  const lastHudSyncRef = useRef(0);
  const lastPointerRef = useRef<{ x: number; y: number }>({ x: -1, y: -1 });
  const currentTimeRef = useRef(0);
  const durationRef = useRef(0);
  const bufferedEndRef = useRef(0);
  const frameSampleRef = useRef<{ ts: number; dropped: number; total: number }>({
    ts: 0,
    dropped: 0,
    total: 0,
  });

  const [playerMode, setPlayerMode] = useState<'hls' | 'native' | 'embed'>(() =>
    getPreferredInitialMode(Boolean(episode.m3u8))
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [loadingStage, setLoadingStage] = useState('Đang kết nối luồng phim...');
  const [needsManualPlay, setNeedsManualPlay] = useState(false);
  const [frameLagDetected, setFrameLagDetected] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFs, setIsFs] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [osdText, setOsdText] = useState<string | null>(null);
  const [levels, setLevels] = useState<Level[]>([]);
  const [currentLevel, setCurrentLevel] = useState<number>(-1); // -1 = Auto
  const [decodedRes, setDecodedRes] = useState('');
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);
  const [copiedM3u8, setCopiedM3u8] = useState(false);

  const manualPlayBtnRef = useRef<HTMLButtonElement>(null);
  const profile = BUFFER_PROFILES[settings.bufferProfile];

  useEffect(() => {
    hudVisibleRef.current = hudVisible;
  }, [hudVisible]);

  // Dynamically apply maxResolution changes without restarting playback
  useEffect(() => {
    const hls = hlsRef.current;
    if (!hls || levels.length <= 1) return;
    const applied = applyResolutionPreference(hls, levels, settings.maxResolution);
    setCurrentLevel(applied);
  }, [levels, settings.maxResolution]);

  const syncHudFromVideo = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    currentTimeRef.current = v.currentTime || 0;
    if (v.duration && !Number.isNaN(v.duration)) {
      durationRef.current = v.duration;
    }
    if (v.buffered && v.buffered.length > 0) {
      for (let i = 0; i < v.buffered.length; i++) {
        if (v.buffered.start(i) <= v.currentTime + 1 && v.buffered.end(i) >= v.currentTime) {
          bufferedEndRef.current = v.buffered.end(i);
          break;
        }
      }
    }
    const resLabel = formatVideoResolution(v.videoWidth || 0, v.videoHeight || 0);
    if (resLabel) {
      setDecodedRes(resLabel);
    }
    lastHudSyncRef.current = Date.now();
    setCurrentTime(currentTimeRef.current);
    setDuration(durationRef.current);
    setBufferedEnd(bufferedEndRef.current);
  }, []);

  const switchModeManually = useCallback((nextMode: 'hls' | 'native' | 'embed') => {
    triedModesRef.current.clear();
    setFrameLagDetected(false);
    setPlayerMode(nextMode);
  }, []);

  const showOsd = useCallback((text: string) => {
    setOsdText(text);
    if (osdTimerRef.current) window.clearTimeout(osdTimerRef.current);
    osdTimerRef.current = window.setTimeout(() => {
      setOsdText(null);
    }, 1250);
  }, []);

  const revealHud = useCallback(
    (autoHide = true) => {
      hudVisibleRef.current = true;
      setHudVisible(true);
      syncHudFromVideo();
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
      if (autoHide) {
        hudTimerRef.current = window.setTimeout(() => {
          const video = videoRef.current;
          if (video && !video.paused) {
            hudVisibleRef.current = false;
            setHudVisible(false);
          }
        }, 3000);
      }
    },
    [syncHudFromVideo]
  );

  // Reset playback state when episode changes, preserving a working playerMode if compatible
  useEffect(() => {
    triedModesRef.current.clear();
    setPlayerMode((prev) => {
      if (!episode.m3u8) return 'embed';
      if (prev === 'embed' && !episode.embed) return getPreferredInitialMode(true);
      return prev;
    });
    setNextCountdown(null);
    setNeedsManualPlay(false);
    setFrameLagDetected(false);
    setLevels([]);
    setCurrentLevel(-1);
    setDecodedRes('');
    currentTimeRef.current = 0;
    durationRef.current = 0;
    bufferedEndRef.current = 0;
    frameSampleRef.current = { ts: 0, dropped: 0, total: 0 };
    setCurrentTime(0);
    setDuration(0);
    setBufferedEnd(0);
    prefetchedNextRef.current = false;
  }, [episode]);

  // Track fullscreen changes
  useEffect(() => {
    const onFsChange = () => setIsFs(isFullscreenActive());
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  // Cleanup timers and flush latest resume position on unmount
  useEffect(() => {
    return () => {
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
      if (osdTimerRef.current) window.clearTimeout(osdTimerRef.current);
      if (currentTimeRef.current > 5 && durationRef.current > 0) {
        onProgress(currentTimeRef.current, durationRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Initialize HLS.js, Native Android HLS, or Embed playback
  useEffect(() => {
    const video = videoRef.current;

    let startupWatchdog: number | null = null;
    let disposed = false;

    const clearWatchdog = () => {
      if (startupWatchdog !== null) {
        window.clearTimeout(startupWatchdog);
        startupWatchdog = null;
      }
    };

    const cleanupVideo = () => {
      clearWatchdog();
      if (hlsRef.current) {
        try {
          hlsRef.current.destroy();
        } catch {
          // Ignore
        }
        hlsRef.current = null;
      }
      if (video) {
        try {
          video.pause();
        } catch {
          // Ignore
        }
        video.removeAttribute('src');
        try {
          video.load();
        } catch {
          // Ignore
        }
      }
    };

    if (playerMode === 'embed' || !episode.m3u8) {
      cleanupVideo();
      setIsBuffering(false);
      setNeedsManualPlay(false);
      if (settings.autoFullscreen && episode.embed) {
        enterFullscreen(containerRef.current);
      }
      return;
    }

    if (!video) return;

    triedModesRef.current.add(playerMode);
    cleanupVideo();
    setIsBuffering(true);
    setNeedsManualPlay(false);
    setFrameLagDetected(false);
    frameSampleRef.current = { ts: 0, dropped: 0, total: 0 };
    setLoadingStage(
      playerMode === 'native'
        ? 'Đang mở luồng phần cứng Native TV...'
        : `Đang tải danh sách phát M3U8 (${profile.shortLabel})...`
    );
    revealHud(true);

    if (settings.autoFullscreen) {
      enterFullscreen(containerRef.current);
    }

    window.setTimeout(() => {
      videoRef.current?.focus();
    }, 60);

    const attemptStartPlayback = () => {
      if (disposed) return;
      if (resumeTime > 5 && video.currentTime < 2) {
        try {
          video.currentTime = resumeTime;
        } catch {
          // Seek before metadata ignored
        }
      }
      try {
        video.playbackRate = playbackRate;
      } catch {
        // Ignore
      }

      const playPromise = video.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            if (disposed) return;
            clearWatchdog();
            setIsBuffering(false);
            setNeedsManualPlay(false);
          })
          .catch(() => {
            if (disposed) return;
            // Autoplay blocked by Android TV/projector browser: STOP spinner & show instant OK play button
            clearWatchdog();
            setIsBuffering(false);
            setNeedsManualPlay(true);
            hudVisibleRef.current = true;
            setHudVisible(true);
            window.setTimeout(() => {
              manualPlayBtnRef.current?.focus();
            }, 40);
          });
      }
    };

    const fallbackNextMode = (reason: string) => {
      if (disposed) return;
      clearWatchdog();
      const canNative = Boolean(
        video.canPlayType('application/vnd.apple.mpegurl') ||
          video.canPlayType('application/x-mpegURL')
      );
      if (!triedModesRef.current.has('native') && canNative) {
        onToast(`${reason} Đang chuyển sang giải mã phần cứng Native TV...`, 'warning');
        setPlayerMode('native');
        return;
      }
      if (!triedModesRef.current.has('hls') && Hls.isSupported()) {
        onToast(`${reason} Đang chuyển sang bộ phát HLS tăng tốc...`, 'warning');
        setPlayerMode('hls');
        return;
      }
      if (!triedModesRef.current.has('embed') && episode.embed) {
        onToast(`${reason} Tự động chuyển sang trình phát dự phòng (Embed).`, 'warning');
        setPlayerMode('embed');
        return;
      }
      setIsBuffering(false);
      setNeedsManualPlay(true);
      onToast(`${reason} Hãy bấm "Mở VLC" hoặc "MX Player" để xem mượt 60fps.`, 'warning');
    };

    // 10-second startup watchdog: never let projector sit forever on "Đang tải bộ nhớ đệm"
    startupWatchdog = window.setTimeout(() => {
      if (disposed) return;
      if (video.readyState < 2) {
        fallbackNextMode('Luồng phát phản hồi quá chậm trên trình duyệt máy chiếu.');
      } else if (video.paused) {
        setIsBuffering(false);
        setNeedsManualPlay(true);
        hudVisibleRef.current = true;
        setHudVisible(true);
        window.setTimeout(() => {
          manualPlayBtnRef.current?.focus();
        }, 40);
      }
    }, 10000);

    // Native HTML5 HLS mode (uses Android hardware Stagefright/ExoPlayer directly — smoothest FPS!)
    if (playerMode === 'native') {
      video.src = episode.m3u8;
      const onLoadedMeta = () => {
        if (disposed) return;
        setLoadingStage('Đã nạp phim phần cứng, đang bắt đầu phát...');
        attemptStartPlayback();
      };
      const onNativeError = () => {
        if (disposed) return;
        fallbackNextMode('Trình phát gốc không hỗ trợ luồng này.');
      };
      video.addEventListener('loadedmetadata', onLoadedMeta);
      video.addEventListener('error', onNativeError);
      return () => {
        disposed = true;
        video.removeEventListener('loadedmetadata', onLoadedMeta);
        video.removeEventListener('error', onNativeError);
        cleanupVideo();
      };
    }

    // Standard HLS.js mode tuned for smooth FPS on Android Projector Chromium WebViews
    let networkRecoveries = 0;
    let mediaRecoveries = 0;

    if (Hls.isSupported()) {
      const canUseWorker =
        !workerDisabledRef.current &&
        profile.enableWorker &&
        typeof Worker !== 'undefined' &&
        typeof Blob !== 'undefined';

      const createHlsInstance = (useWorker: boolean) =>
        new Hls({
          // Offload MPEG-TS -> fMP4 transmuxing to a background CPU core so video frames stay smooth
          enableWorker: useWorker,
          lowLatencyMode: false,
          // Keep progressive: false (XMLHttpRequest) so older Android WebViews never hang on Fetch ReadableStream
          progressive: false,
          testBandwidth: false,
          startFragPrefetch: false,
          capLevelToPlayerSize: false,
          // Only auto-drop resolution on FPS drops in 'auto' mode; in 'max' mode preserve 4K/original sharpness
          capLevelOnFPSDrop: settings.maxResolution === 'auto',
          fpsDroppedMonitoringPeriod: 3000,
          fpsDroppedMonitoringThreshold: 0.15,
          // Smooth over KKPhim MPEG-TS segment PTS gaps so frames do not stutter every 3-5s
          stretchShortVideoTrack: true,
          maxBufferHole: 0.8,
          maxAudioFramesDrift: 2,
          appendErrorMaxRetry: 3,
          abrMaxWithRealBitrate: true,
          maxBufferLength: profile.maxBufferLength,
          maxMaxBufferLength: profile.maxMaxBufferLength,
          backBufferLength: profile.backBufferLength,
          maxBufferSize: profile.maxBufferSize,
          fragLoadingMaxRetry: profile.fragLoadingMaxRetry,
          manifestLoadingMaxRetry: profile.manifestLoadingMaxRetry,
          fragLoadingTimeOut: 12000,
          manifestLoadingTimeOut: 10000,
          highBufferWatchdogPeriod: 3,
          nudgeMaxRetry: 5,
          maxStarvationDelay: 2,
          maxLoadingDelay: 2,
          abrEwmaDefaultEstimate: settings.maxResolution === 'max' ? 5_000_000 : 1_200_000,
        });

      let hls: Hls;
      try {
        hls = createHlsInstance(canUseWorker);
      } catch {
        workerDisabledRef.current = true;
        hls = createHlsInstance(false);
      }

      hlsRef.current = hls;

      // Official HLS.js sequence for older MSE: attachMedia FIRST, then loadSource on MEDIA_ATTACHED
      hls.on(Hls.Events.MEDIA_ATTACHED, () => {
        if (disposed) return;
        hls.loadSource(episode.m3u8);
      });

      hls.on(Hls.Events.MANIFEST_PARSED, (_ev, data) => {
        if (disposed) return;
        const parsedLevels = data.levels || [];
        setLevels(parsedLevels);
        const appliedLevel = applyResolutionPreference(hls, parsedLevels, settings.maxResolution);
        setCurrentLevel(appliedLevel);

        setLoadingStage('Đang nạp khung hình đầu tiên...');
        attemptStartPlayback();
      });

      hls.on(Hls.Events.FRAG_BUFFERED, () => {
        if (disposed) return;
        clearWatchdog();
        if (video.readyState >= 2) {
          setIsBuffering(false);
        }
      });

      hls.on(Hls.Events.ERROR, (_ev, data) => {
        if (disposed) return;
        if (!data.fatal) {
          if (data.details === 'bufferStalledError' && video.readyState < 2) {
            setLoadingStage('Mạng đang chậm, đang cố nạp dữ liệu video...');
          }
          return;
        }

        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRecoveries < 2) {
          networkRecoveries++;
          showOsd(`Đang kết nối lại (${networkRecoveries}/2)...`);
          setLoadingStage(`Đang kết nối lại luồng phát (${networkRecoveries}/2)...`);
          hls.startLoad();
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveries < 2) {
          mediaRecoveries++;
          showOsd('Đang phục hồi bộ giải mã video...');
          setLoadingStage('Đang phục hồi bộ giải mã video...');
          hls.recoverMediaError();
          return;
        }

        fallbackNextMode('Nguồn HLS gặp lỗi trên trình duyệt.');
      });

      hls.attachMedia(video);
    } else if (
      video.canPlayType('application/vnd.apple.mpegurl') ||
      video.canPlayType('application/x-mpegURL')
    ) {
      setPlayerMode('native');
    } else if (episode.embed) {
      setPlayerMode('embed');
    } else {
      setIsBuffering(false);
      onToast('Trình duyệt không hỗ trợ HLS. Hãy mở bằng VLC hoặc MX Player.', 'warning');
    }

    return () => {
      disposed = true;
      cleanupVideo();
    };
    // Intentionally re-init on episode, playerMode, or buffer profile change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [episode.m3u8, episode.embed, episode.slug, playerMode, profile.id]);

  // Auto-next countdown ticker
  useEffect(() => {
    if (nextCountdown === null) return;
    if (nextCountdown <= 0) {
      if (nextEpisode) {
        setNextCountdown(null);
        onSelectEpisode(nextEpisode);
      }
      return;
    }
    const t = window.setTimeout(() => {
      setNextCountdown((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => window.clearTimeout(t);
  }, [nextCountdown, nextEpisode, onSelectEpisode]);

  const isVideoMode = (playerMode === 'hls' || playerMode === 'native') && Boolean(episode.m3u8);

  const startManualPlayback = useCallback(() => {
    const video = videoRef.current;
    if (!video || !isVideoMode) return;
    setNeedsManualPlay(false);
    const p = video.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        setIsBuffering(false);
        setNeedsManualPlay(false);
        revealHud(true);
      }).catch(() => {
        onToast('Trình duyệt không thể phát trực tiếp. Hãy thử nút Native TV, Embed hoặc Mở VLC.', 'warning');
        setNeedsManualPlay(true);
      });
    }
  }, [isVideoMode, onToast, revealHud]);

  const togglePlayPause = useCallback(() => {
    const video = videoRef.current;
    if (!video || !isVideoMode) return;
    if (video.paused) {
      setNeedsManualPlay(false);
      video
        .play()
        .then(() => {
          setIsBuffering(false);
          setNeedsManualPlay(false);
        })
        .catch(() => {
          setNeedsManualPlay(true);
        });
      showOsd('Phát');
      revealHud(true);
    } else {
      video.pause();
      showOsd('Tạm dừng');
      revealHud(false);
    }
  }, [isVideoMode, revealHud, showOsd]);

  const seekBy = useCallback(
    (baseDelta: number, accelerate = false) => {
      const video = videoRef.current;
      if (!video || !isVideoMode) return;

      let delta = baseDelta;
      if (accelerate) {
        const now = Date.now();
        const dir = baseDelta >= 0 ? 1 : -1;
        if (seekBurstRef.current.dir === dir && now - seekBurstRef.current.lastTs < 750) {
          seekBurstRef.current.count += 1;
        } else {
          seekBurstRef.current.dir = dir;
          seekBurstRef.current.count = 1;
        }
        seekBurstRef.current.lastTs = now;

        const step =
          seekBurstRef.current.count >= 6 ? 60 : seekBurstRef.current.count >= 3 ? 30 : 10;
        delta = dir * step;
      }

      const maxDur = video.duration || currentTimeRef.current + Math.abs(delta);
      const next = Math.max(0, Math.min(maxDur, video.currentTime + delta));
      video.currentTime = next;
      currentTimeRef.current = next;
      setCurrentTime(next);
      showOsd(`${delta > 0 ? `+${delta}s` : `${delta}s`} · ${formatTime(next)}`);
      revealHud(true);
    },
    [isVideoMode, revealHud, showOsd]
  );

  const adjustVolume = useCallback(
    (delta: number) => {
      const video = videoRef.current;
      if (!video || !isVideoMode) return;
      const nextVol = Math.min(1, Math.max(0, Math.round((video.volume + delta) * 100) / 100));
      video.volume = nextVol;
      video.muted = nextVol === 0;
      setVolume(nextVol);
      setMuted(video.muted);
      showOsd(`Âm lượng ${Math.round(nextVol * 100)}%`);
    },
    [isVideoMode, showOsd]
  );

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video || !isVideoMode) return;
    video.muted = !video.muted;
    setMuted(video.muted);
    showOsd(video.muted ? 'Đã tắt tiếng' : `Âm lượng ${Math.round(video.volume * 100)}%`);
  }, [isVideoMode, showOsd]);

  const cycleQuality = useCallback(() => {
    const hls = hlsRef.current;
    if (!hls || levels.length <= 1) return;
    // Allow full manual selection even if projector-lite capped auto ABR at 720p
    hls.autoLevelCapping = -1;
    // Cycle: Auto (-1) -> highest -> ... -> lowest -> Auto (-1)
    const nextIdx = currentLevel === -1 ? levels.length - 1 : currentLevel - 1;
    hls.currentLevel = nextIdx;
    setCurrentLevel(nextIdx);
    const label =
      nextIdx === -1
        ? 'Tự động'
        : levels[nextIdx]?.height
        ? `${levels[nextIdx].height}p`
        : `Mức ${nextIdx + 1}`;
    showOsd(`Chất lượng: ${label}`);
  }, [currentLevel, levels, showOsd]);

  const cycleSpeed = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const idx = SPEED_OPTIONS.indexOf(playbackRate);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    video.playbackRate = next;
    setPlaybackRate(next);
    showOsd(`Tốc độ: ${next}x`);
  }, [playbackRate, showOsd]);

  const openExternalApp = useCallback(
    (target: 'vlc' | 'mx' | 'any') => {
      if (!episode.m3u8) {
        onToast('Tập này không có luồng M3U8 để mở bằng ứng dụng ngoài.', 'warning');
        return;
      }
      if (videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause();
      }
      exitFullscreen();

      const title = `${movie.name} - ${episode.name}`;
      const match = episode.m3u8.match(/^(https?):\/\/(.+)$/i);
      const scheme = match ? match[1].toLowerCase() : 'https';
      const cleanUrl = match ? match[2] : episode.m3u8.replace(/^https?:\/\//i, '');

      let intentUrl = '';
      if (target === 'vlc') {
        intentUrl = `intent://${cleanUrl}#Intent;scheme=${scheme};package=org.videolan.vlc;type=video/*;S.title=${encodeURIComponent(
          title
        )};end`;
      } else if (target === 'mx') {
        intentUrl = `intent://${cleanUrl}#Intent;scheme=${scheme};package=com.mxtech.videoplayer.ad;type=video/*;S.title=${encodeURIComponent(
          title
        )};end`;
      } else {
        intentUrl = `intent://${cleanUrl}#Intent;scheme=${scheme};action=android.intent.action.VIEW;type=video/*;S.title=${encodeURIComponent(
          title
        )};end`;
      }
      window.location.href = intentUrl;
    },
    [episode.m3u8, episode.name, movie.name, onToast]
  );

  const copyM3u8 = useCallback(() => {
    if (!episode.m3u8) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(episode.m3u8)
        .then(() => {
          setCopiedM3u8(true);
          onToast('Đã sao chép đường dẫn M3U8 vào bộ nhớ tạm.', 'success');
          window.setTimeout(() => setCopiedM3u8(false), 1800);
        })
        .catch(() => {
          onToast('Trình duyệt TV không cho phép sao chép tự động.', 'warning');
        });
    } else {
      onToast('Trình duyệt không hỗ trợ sao chép nhanh.', 'warning');
    }
  }, [episode.m3u8, onToast]);

  // Dedicated TV Remote Key Handler for the Player
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = normalizeRemoteKey(e);
      const active = document.activeElement as HTMLElement | null;
      const inPlayer = Boolean(containerRef.current && active && containerRef.current.contains(active));
      const inControls = Boolean(controlsBarRef.current && active && controlsBarRef.current.contains(active));
      const videoFocused = active === videoRef.current;

      // Fullscreen toggle anywhere in modal
      if ((key === 'f' || key === 'F') && active?.tagName !== 'INPUT') {
        e.preventDefault();
        if (isFullscreenActive()) exitFullscreen();
        else enterFullscreen(containerRef.current);
        return;
      }

      // Mute toggle
      if ((key === 'm' || key === 'M') && isVideoMode && active?.tagName !== 'INPUT') {
        e.preventDefault();
        toggleMute();
        return;
      }

      // Hardware Media Remote keys work regardless of focus inside detail modal
      if (isVideoMode) {
        if (key === 'MediaPlayPause') {
          e.preventDefault();
          togglePlayPause();
          return;
        }
        if (key === 'MediaPlay') {
          e.preventDefault();
          videoRef.current?.play().catch(() => {});
          showOsd('Phát');
          return;
        }
        if (key === 'MediaPause') {
          e.preventDefault();
          videoRef.current?.pause();
          showOsd('Tạm dừng');
          return;
        }
        if (key === 'MediaRewind') {
          e.preventDefault();
          seekBy(-10, true);
          return;
        }
        if (key === 'MediaFastForward') {
          e.preventDefault();
          seekBy(10, true);
          return;
        }
        if (key === 'MediaTrackNext' && nextEpisode) {
          e.preventDefault();
          onSelectEpisode(nextEpisode);
          return;
        }
        if (key === 'MediaTrackPrevious' && prevEpisode) {
          e.preventDefault();
          onSelectEpisode(prevEpisode);
          return;
        }
      }

      const isImmersive = isFullscreenActive() || theaterMode;

      // Channel Up/Down switches episodes while playing in fullscreen or theater mode
      if (isImmersive) {
        if (key === 'ChannelUp' && nextEpisode) {
          e.preventDefault();
          onSelectEpisode(nextEpisode);
          return;
        }
        if (key === 'ChannelDown' && prevEpisode) {
          e.preventDefault();
          onSelectEpisode(prevEpisode);
          return;
        }
      }

      // Auto-next overlay Back cancels countdown
      if (nextCountdown !== null && (key === 'Back' || key === 'Escape' || key === 'Backspace')) {
        e.preventDefault();
        setNextCountdown(null);
        videoRef.current?.focus();
        return;
      }

      // Fullscreen / Theater Back exits cleanly back to Movie Details & Episodes first
      if (isImmersive && (key === 'Back' || key === 'Escape' || key === 'Backspace')) {
        e.preventDefault();
        e.stopPropagation();
        if (inControls && hudVisibleRef.current) {
          hudVisibleRef.current = false;
          setHudVisible(false);
          videoRef.current?.focus();
        } else if (theaterMode && onExitTheater) {
          exitFullscreen();
          onExitTheater();
        } else {
          exitFullscreen();
        }
        return;
      }

      // Number keys 0-9 jump to 0%-90% when video surface is focused or immersive
      const liveDuration = videoRef.current?.duration || durationRef.current;
      if (
        isVideoMode &&
        (videoFocused || isImmersive) &&
        /^[0-9]$/.test(key) &&
        liveDuration > 0 &&
        !Number.isNaN(liveDuration)
      ) {
        e.preventDefault();
        const pct = Number(key) * 10;
        const target = (liveDuration * pct) / 100;
        if (videoRef.current) {
          videoRef.current.currentTime = target;
          currentTimeRef.current = target;
          setCurrentTime(target);
          showOsd(`Nhảy tới ${pct}% · ${formatTime(target)}`);
          revealHud(true);
        }
        return;
      }

      // When focused inside the TV Control Bar, handle Left/Right inside bar and Up back to video
      if (inControls && isVideoMode) {
        revealHud(true);
        if (key === 'ArrowLeft' || key === 'ArrowRight') {
          e.preventDefault();
          moveSpatialFocus(key, controlsBarRef.current || undefined);
          return;
        }
        if (key === 'ArrowUp') {
          e.preventDefault();
          videoRef.current?.focus();
          if (isImmersive) {
            hudVisibleRef.current = false;
            setHudVisible(false);
          }
          return;
        }
        if (key === 'ArrowDown' && isImmersive) {
          e.preventDefault();
          return;
        }
      }

      // When video surface itself has focus (or immersive without control bar focus)
      if (isVideoMode && (videoFocused || (isImmersive && !inControls))) {
        if (key === 'ArrowLeft') {
          e.preventDefault();
          seekBy(-10, true);
          return;
        }
        if (key === 'ArrowRight') {
          e.preventDefault();
          seekBy(10, true);
          return;
        }
        if (key === 'Enter' || key === ' ') {
          e.preventDefault();
          togglePlayPause();
          return;
        }
        if (key === 'ArrowDown') {
          e.preventDefault();
          revealHud(false);
          window.setTimeout(() => {
            playBtnRef.current?.focus();
          }, 45);
          return;
        }
        if (key === 'ArrowUp' && isImmersive) {
          e.preventDefault();
          adjustVolume(0.1);
          return;
        }
        if (key === '+' || key === '=') {
          e.preventDefault();
          adjustVolume(0.1);
          return;
        }
        if (key === '-' || key === '_') {
          e.preventDefault();
          adjustVolume(-0.1);
          return;
        }
      }

      // Prevent background modal drift when fullscreen or theater mode
      if (isImmersive && inPlayer && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(key)) {
        e.preventDefault();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [
    adjustVolume,
    isVideoMode,
    nextCountdown,
    nextEpisode,
    onExitTheater,
    onSelectEpisode,
    prevEpisode,
    revealHud,
    seekBy,
    showOsd,
    theaterMode,
    toggleMute,
    togglePlayPause,
  ]);

  const bufferedAheadSec = Math.max(0, Math.round(bufferedEnd - currentTime));
  const playedPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;
  const qualityLabel =
    currentLevel === -1
      ? 'Tự động'
      : levels[currentLevel]?.height
      ? `${levels[currentLevel].height}p`
      : `HD`;

  const handleScrubClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const video = videoRef.current;
    if (!video || !duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const target = ratio * duration;
    video.currentTime = target;
    setCurrentTime(target);
    revealHud(true);
  };

  const handlePointerMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const prev = lastPointerRef.current;
    if (prev.x < 0) {
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      return;
    }
    const dist = Math.abs(e.clientX - prev.x) + Math.abs(e.clientY - prev.y);
    if (dist >= 14) {
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      revealHud(true);
    }
  };

  return (
    <div className={theaterMode ? 'h-full w-full bg-black' : 'w-full bg-black'}>
      <div
        ref={containerRef}
        onMouseMove={handlePointerMove}
        className={
          theaterMode
            ? 'relative h-full w-full bg-black'
            : 'relative block h-0 w-full overflow-hidden bg-black pb-[56.25%]'
        }
      >
        {isVideoMode ? (
          <>
            <video
              ref={videoRef}
              tabIndex={0}
              playsInline
              preload="auto"
              disablePictureInPicture
              data-tv-capture="true"
              onClick={togglePlayPause}
              onDoubleClick={() => {
                if (isFullscreenActive()) exitFullscreen();
                else enterFullscreen(containerRef.current);
              }}
              onPlay={() => {
                setIsPlaying(true);
                setIsBuffering(false);
                setNeedsManualPlay(false);
                revealHud(true);
              }}
              onPause={() => {
                setIsPlaying(false);
                const v = videoRef.current;
                if (v && v.duration > 0) {
                  onProgress(v.currentTime, v.duration);
                }
                revealHud(false);
              }}
              onWaiting={() => setIsBuffering(true)}
              onLoadedData={() => setIsBuffering(false)}
              onPlaying={() => {
                setIsBuffering(false);
                setNeedsManualPlay(false);
              }}
              onCanPlay={() => setIsBuffering(false)}
              onTimeUpdate={() => {
                const v = videoRef.current;
                if (!v) return;
                const now = Date.now();
                currentTimeRef.current = v.currentTime;
                if (v.duration && !Number.isNaN(v.duration)) {
                  durationRef.current = v.duration;
                }

                // Zero React re-renders while watching with HUD hidden!
                // Only sync React timeline UI at max 1Hz when HUD is actually visible.
                if (hudVisibleRef.current && now - lastHudSyncRef.current >= 1000) {
                  syncHudFromVideo();
                }

                // Prefetch next episode M3U8 manifest during final 90s
                if (
                  settings.prefetchEnabled &&
                  nextEpisode?.m3u8 &&
                  !prefetchedNextRef.current &&
                  v.duration > 120 &&
                  v.duration - v.currentTime <= 90
                ) {
                  prefetchedNextRef.current = true;
                  prefetchM3u8Manifest(nextEpisode.m3u8);
                }

                // Throttle silent localStorage history writes to once every 25 seconds
                if (now - lastSaveRef.current >= 25000 && v.duration > 0) {
                  lastSaveRef.current = now;
                  onProgress(v.currentTime, v.duration);
                }

                // Passive dropped-frame monitor (checks every 8s without re-rendering unless lag > 22%)
                if (!frameLagDetected && typeof v.getVideoPlaybackQuality === 'function') {
                  const q = v.getVideoPlaybackQuality();
                  const prev = frameSampleRef.current;
                  if (prev.ts === 0) {
                    frameSampleRef.current = {
                      ts: now,
                      dropped: q.droppedVideoFrames,
                      total: q.totalVideoFrames,
                    };
                  } else if (now - prev.ts >= 8000) {
                    const deltaTotal = q.totalVideoFrames - prev.total;
                    const deltaDropped = q.droppedVideoFrames - prev.dropped;
                    frameSampleRef.current = {
                      ts: now,
                      dropped: q.droppedVideoFrames,
                      total: q.totalVideoFrames,
                    };
                    if (deltaTotal >= 45 && deltaDropped / deltaTotal >= 0.22) {
                      setFrameLagDetected(true);
                    }
                  }
                }
              }}
              onEnded={() => {
                const v = videoRef.current;
                onProgress(0, v?.duration || durationRef.current);
                setIsPlaying(false);
                if (settings.autoNext && nextEpisode) {
                  setNextCountdown(5);
                } else {
                  revealHud(false);
                }
              }}
              className={
                theaterMode
                  ? 'block h-full w-full cursor-pointer bg-black object-contain focus:outline-none'
                  : 'absolute inset-0 h-full w-full cursor-pointer bg-black focus:outline-none'
              }
            />

            {/* Buffering overlay with instant TV escape actions */}
            {isBuffering && !needsManualPlay && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/55 px-4 text-center">
                <div className="h-11 w-11 animate-spin rounded-full border-3 border-white/25 border-t-[#FACC15]" />
                <span className="mt-3 text-sm font-medium text-zinc-100">
                  {loadingStage}
                </span>
                <div className="mt-4 flex flex-wrap items-center justify-center">
                  {playerMode !== 'native' && episode.m3u8 && (
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={() => switchModeManually('native')}
                      className="mb-1.5 mr-2 h-9 rounded-lg border border-white/20 bg-[#181B25] px-3.5 text-xs font-medium text-white hover:bg-[#242938] whitespace-nowrap"
                    >
                      Chuyển Native TV
                    </button>
                  )}
                  {playerMode !== 'hls' && episode.m3u8 && (
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={() => switchModeManually('hls')}
                      className="mb-1.5 mr-2 h-9 rounded-lg border border-white/20 bg-[#181B25] px-3.5 text-xs font-medium text-white hover:bg-[#242938] whitespace-nowrap"
                    >
                      Chuyển sang HLS
                    </button>
                  )}
                  {episode.embed && (
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={() => switchModeManually('embed')}
                      className="mb-1.5 mr-2 h-9 rounded-lg border border-white/20 bg-[#181B25] px-3.5 text-xs font-medium text-white hover:bg-[#242938] whitespace-nowrap"
                    >
                      Chuyển sang Embed
                    </button>
                  )}
                  {episode.m3u8 && (
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={() => openExternalApp('vlc')}
                      className="mb-1.5 h-9 rounded-lg bg-[#C2410C] px-3.5 text-xs font-semibold text-white hover:bg-[#9A3412] whitespace-nowrap"
                    >
                      Mở VLC
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Autoplay-blocked manual unlock overlay (1 OK press on projector remote) */}
            {needsManualPlay && (
              <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/70 px-6 text-center">
                <button
                  ref={manualPlayBtnRef}
                  type="button"
                  autoFocus
                  data-tv-focus="true"
                  onClick={startManualPlayback}
                  className="flex h-14 items-center rounded-xl border-2 border-[#FACC15] bg-[#E50914] px-7 text-base font-bold text-white shadow-2xl hover:bg-[#c80812] whitespace-nowrap"
                >
                  <Play className="mr-2.5 h-5 w-5" />
                  <span>Nhấn OK để phát phim</span>
                </button>
                <p className="mt-3 max-w-md text-xs text-zinc-300">
                  Trình duyệt máy chiếu yêu cầu bấm xác nhận để bắt đầu phát âm thanh và hình ảnh.
                </p>
              </div>
            )}

            {/* Center Remote OSD Feedback */}
            {osdText && (
              <div className="pointer-events-none absolute left-1/2 top-1/2 z-30 -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-[#FACC15] bg-black/88 px-6 py-3 font-mono text-lg font-semibold tabular-nums text-white shadow-2xl">
                {osdText}
              </div>
            )}

            {/* Unmount HUD overlays completely when idle so Android GPU promotes <video> to hardware direct-scanout */}
            {hudVisible && (
              <>
                <div className="pointer-events-none absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/85 via-black/45 to-transparent px-5 pb-10 pt-4">
                  <div className="flex items-center justify-between">
                    <div className="min-w-0">
                      <div className="truncate font-[var(--font-display)] text-base font-bold text-white sm:text-lg">
                        {movie.name}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center text-xs text-zinc-300">
                        <span className="mr-2">{episode.name}</span>
                        <span aria-hidden="true" className="mr-2">·</span>
                        <span className="mr-2">{episode.server}</span>
                        {decodedRes && (
                          <>
                            <span aria-hidden="true" className="mr-2">·</span>
                            <span className="mr-2 font-mono font-semibold text-[#FACC15]">
                              {decodedRes}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true" className="mr-2">·</span>
                        <span className="font-mono tabular-nums text-zinc-200">
                          {playerMode === 'native'
                            ? `Native TV phần cứng · Đệm +${bufferedAheadSec}s`
                            : `HLS Worker · Đệm +${bufferedAheadSec}s (${profile.shortLabel})`}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Bottom 10-Foot TV Player Controls Overlay */}
                <div
                  ref={controlsBarRef}
                  data-tv-capture="true"
                  className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-5 pb-4 pt-12"
                >
              {/* Timeline bar with real buffered range */}
              <div
                onClick={handleScrubClick}
                role="slider"
                aria-label="Thanh thời lượng phát"
                aria-valuemin={0}
                aria-valuemax={Math.floor(duration)}
                aria-valuenow={Math.floor(currentTime)}
                className="group mb-3 flex h-5 cursor-pointer items-center"
              >
                <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/20 transition-all group-hover:h-2.5">
                  <div
                    className="absolute inset-y-0 left-0 bg-white/40 transition-all duration-200"
                    style={{ width: `${bufferedPct}%` }}
                  />
                  <div
                    className="absolute inset-y-0 left-0 bg-[#E50914]"
                    style={{ width: `${playedPct}%` }}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between">
                <div className="flex flex-wrap items-center">
                  <button
                    ref={playBtnRef}
                    type="button"
                    data-tv-focus="true"
                    onClick={togglePlayPause}
                    className="mb-1.5 mr-2 flex h-10 items-center rounded-lg bg-[#E50914] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#c80812] whitespace-nowrap shrink-0"
                  >
                    {isPlaying ? <Pause className="mr-1.5 h-4 w-4" /> : <Play className="mr-1.5 h-4 w-4" />}
                    <span>{isPlaying ? 'Tạm dừng' : 'Phát'}</span>
                  </button>

                  <button
                    type="button"
                    data-tv-focus="true"
                    onClick={() => seekBy(-10)}
                    aria-label="Tua lùi 10 giây"
                    className="mb-1.5 mr-2 flex h-10 items-center rounded-lg border border-white/15 bg-white/10 px-3 text-xs font-medium text-white hover:bg-white/20 whitespace-nowrap shrink-0"
                  >
                    <Rewind className="mr-1 h-4 w-4" />
                    <span className="font-mono tabular-nums">-10s</span>
                  </button>

                  <button
                    type="button"
                    data-tv-focus="true"
                    onClick={() => seekBy(10)}
                    aria-label="Tua tới 10 giây"
                    className="mb-1.5 mr-2 flex h-10 items-center rounded-lg border border-white/15 bg-white/10 px-3 text-xs font-medium text-white hover:bg-white/20 whitespace-nowrap shrink-0"
                  >
                    <FastForward className="mr-1 h-4 w-4" />
                    <span className="font-mono tabular-nums">+10s</span>
                  </button>

                  {prevEpisode && (
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={() => onSelectEpisode(prevEpisode)}
                      aria-label="Tập trước"
                      className="mb-1.5 mr-2 flex h-10 items-center rounded-lg border border-white/15 bg-white/10 px-3 text-xs font-medium text-white hover:bg-white/20 whitespace-nowrap shrink-0"
                    >
                      <SkipBack className="mr-1.5 h-4 w-4" />
                      <span className="hidden sm:inline">Tập trước</span>
                    </button>
                  )}

                  {nextEpisode && (
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={() => onSelectEpisode(nextEpisode)}
                      aria-label="Tập tiếp theo"
                      className="mb-1.5 mr-2 flex h-10 items-center rounded-lg border border-white/15 bg-white/10 px-3 text-xs font-medium text-white hover:bg-white/20 whitespace-nowrap shrink-0"
                    >
                      <SkipForward className="mr-1.5 h-4 w-4" />
                      <span>Tập tiếp</span>
                    </button>
                  )}

                  <span className="mb-1.5 mr-3 font-mono text-xs tabular-nums text-zinc-200 whitespace-nowrap shrink-0">
                    {formatTime(currentTime)} / {formatTime(duration)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center">
                  <button
                    type="button"
                    data-tv-focus="true"
                    onClick={toggleMute}
                    aria-label={muted ? 'Bật tiếng' : 'Tắt tiếng'}
                    className="mb-1.5 mr-2 flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 bg-white/10 text-white hover:bg-white/20 shrink-0"
                  >
                    {muted || volume === 0 ? (
                      <VolumeX className="h-4 w-4" />
                    ) : (
                      <Volume2 className="h-4 w-4" />
                    )}
                  </button>

                  {playerMode === 'hls' && levels.length > 1 && (
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={cycleQuality}
                      className="mb-1.5 mr-2 flex h-10 items-center rounded-lg border border-white/15 bg-white/10 px-3 text-xs font-medium text-white hover:bg-white/20 whitespace-nowrap shrink-0"
                    >
                      <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" />
                      <span className="font-mono tabular-nums">{qualityLabel}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-tv-focus="true"
                    onClick={cycleSpeed}
                    className="mb-1.5 mr-2 flex h-10 items-center rounded-lg border border-white/15 bg-white/10 px-3 font-mono text-xs font-medium tabular-nums text-white hover:bg-white/20 whitespace-nowrap shrink-0"
                  >
                    {playbackRate}x
                  </button>

                  {theaterMode && episode.m3u8 && (
                    <>
                      <button
                        type="button"
                        data-tv-focus="true"
                        onClick={() => switchModeManually(playerMode === 'native' ? 'hls' : 'native')}
                        className="mb-1.5 mr-2 flex h-10 items-center rounded-lg border border-white/15 bg-white/10 px-3 text-xs font-medium text-white hover:bg-white/20 whitespace-nowrap shrink-0"
                      >
                        <span>{playerMode === 'native' ? 'Đổi HLS' : 'Native TV'}</span>
                      </button>

                      <button
                        type="button"
                        data-tv-focus="true"
                        onClick={() => openExternalApp('vlc')}
                        className="mb-1.5 mr-2 flex h-10 items-center rounded-lg bg-[#C2410C] px-3 text-xs font-semibold text-white hover:bg-[#9A3412] whitespace-nowrap shrink-0"
                      >
                        <Tv className="mr-1.5 h-3.5 w-3.5" />
                        <span>VLC</span>
                      </button>
                    </>
                  )}

                  {theaterMode && onExitTheater ? (
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={() => {
                        exitFullscreen();
                        onExitTheater();
                      }}
                      className="mb-1.5 mr-2 flex h-10 items-center rounded-lg border border-white/20 bg-white/10 px-3 text-xs font-medium text-white hover:bg-white/20 whitespace-nowrap shrink-0"
                    >
                      <span>Chọn tập</span>
                    </button>
                  ) : (
                    onEnterTheater && (
                      <button
                        type="button"
                        data-tv-focus="true"
                        onClick={onEnterTheater}
                        className="mb-1.5 mr-2 flex h-10 items-center rounded-lg bg-[#E50914] px-3 text-xs font-semibold text-white hover:bg-[#c80812] whitespace-nowrap shrink-0"
                      >
                        <span>Rạp chiếu mượt</span>
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    data-tv-focus="true"
                    onClick={() => {
                      if (isFullscreenActive()) exitFullscreen();
                      else enterFullscreen(theaterMode ? document.documentElement : containerRef.current);
                    }}
                    aria-label={isFs ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
                    className="mb-1.5 flex h-10 items-center rounded-lg border border-white/15 bg-white/10 px-3 text-xs font-medium text-white hover:bg-white/20 whitespace-nowrap shrink-0"
                  >
                    {isFs ? <Minimize className="mr-1.5 h-4 w-4" /> : <Maximize className="mr-1.5 h-4 w-4" />}
                    <span className="hidden md:inline">{isFs ? 'Thu nhỏ' : 'Toàn màn hình'}</span>
                  </button>
                </div>
              </div>
            </div>
              </>
            )}

            {/* Auto-Next Countdown Overlay */}
            {nextCountdown !== null && nextEpisode && (
              <div
                data-tv-modal="true"
                className="absolute bottom-20 right-6 z-40 w-80 rounded-xl border-2 border-[#FACC15] bg-[#12141B] p-5 shadow-2xl"
              >
                <p className="text-xs font-medium text-zinc-400">
                  Tự động chuyển tập sau{' '}
                  <span className="font-mono font-semibold tabular-nums text-[#FACC15]">
                    {nextCountdown}s
                  </span>
                </p>
                <p className="mt-1 line-clamp-2 font-[var(--font-display)] text-base font-bold text-white">
                  {movie.name} — {nextEpisode.name}
                </p>
                <div className="mt-4 flex items-center">
                  <button
                    type="button"
                    autoFocus
                    data-tv-focus="true"
                    onClick={() => {
                      setNextCountdown(null);
                      onSelectEpisode(nextEpisode);
                    }}
                    className="mr-2.5 flex h-10 flex-1 items-center justify-center rounded-lg bg-[#E50914] px-4 text-sm font-semibold text-white hover:bg-[#c80812] whitespace-nowrap"
                  >
                    <Play className="mr-1.5 h-4 w-4" />
                    <span>Xem ngay</span>
                  </button>
                  <button
                    type="button"
                    data-tv-focus="true"
                    onClick={() => {
                      setNextCountdown(null);
                      videoRef.current?.focus();
                    }}
                    className="h-10 rounded-lg border border-[#2A2F3E] bg-[#1B1F2B] px-4 text-sm font-medium text-zinc-200 hover:bg-[#242938] whitespace-nowrap"
                  >
                    Hủy
                  </button>
                </div>
              </div>
            )}
            {/* Compact Theater-mode lag tip (only appears if real dropped frames > 22%) */}
            {theaterMode && frameLagDetected && episode.m3u8 && (
              <div className="absolute right-4 top-4 z-40 flex flex-wrap items-center rounded-xl border border-amber-500/60 bg-[#1B1408] px-3.5 py-2 text-xs text-amber-100 shadow-2xl">
                <span className="mr-2.5">Rớt khung hình?</span>
                {playerMode !== 'native' && (
                  <button
                    type="button"
                    data-tv-focus="true"
                    onClick={() => switchModeManually('native')}
                    className="mr-2 h-8 rounded-lg bg-[#E50914] px-2.5 text-xs font-semibold text-white whitespace-nowrap"
                  >
                    Native TV
                  </button>
                )}
                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => openExternalApp('vlc')}
                  className="mr-2 h-8 rounded-lg bg-[#C2410C] px-2.5 text-xs font-semibold text-white whitespace-nowrap"
                >
                  Mở VLC (60fps)
                </button>
                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => setFrameLagDetected(false)}
                  className="h-8 rounded-lg border border-amber-600/40 px-2 text-xs text-amber-200 whitespace-nowrap"
                >
                  Ẩn
                </button>
              </div>
            )}
          </>
        ) : episode.embed ? (
          <>
            <iframe
              src={episode.embed}
              title={`${movie.name} - ${episode.name}`}
              allowFullScreen
              allow="autoplay; encrypted-media; fullscreen"
              className="absolute inset-0 h-full w-full border-0 bg-black"
            />
            {theaterMode && onExitTheater && (
              <button
                type="button"
                data-tv-focus="true"
                onClick={() => {
                  exitFullscreen();
                  onExitTheater();
                }}
                className="absolute left-4 top-4 z-30 h-9 rounded-lg border border-white/25 bg-black/80 px-3.5 text-xs font-semibold text-white hover:bg-[#E50914]"
              >
                ← Chọn tập
              </button>
            )}
          </>
        ) : (
          <div className="absolute inset-0 flex h-full w-full items-center justify-center text-sm text-zinc-400">
            Tập này chưa có nguồn phát khả dụng.
          </div>
        )}
      </div>

      {/* Frame-drop tip bar & External TV Apps bar (shown in inline mode so Theater Mode stays 100% pure video) */}
      {!theaterMode && frameLagDetected && episode.m3u8 && (
        <div className="flex flex-wrap items-center justify-between border-b border-amber-700/50 bg-[#23190B] px-5 py-2.5 text-xs text-amber-100">
          <span className="mb-1 mr-3">
            Phát hiện máy chiếu bị rớt khung hình trên trình duyệt — hãy chuyển sang{' '}
            <strong className="text-[#FACC15]">Native TV</strong> hoặc{' '}
            <strong className="text-[#FACC15]">Mở VLC / MX Player</strong> để giải mã phần cứng mượt nhất.
          </span>
          <div className="flex flex-wrap items-center">
            {playerMode !== 'native' && (
              <button
                type="button"
                data-tv-focus="true"
                onClick={() => switchModeManually('native')}
                className="mb-1 mr-2 h-8 rounded-lg bg-[#E50914] px-3 text-xs font-semibold text-white hover:bg-[#c80812] whitespace-nowrap"
              >
                Thử Native TV
              </button>
            )}
            <button
              type="button"
              data-tv-focus="true"
              onClick={() => openExternalApp('vlc')}
              className="mb-1 mr-2 h-8 rounded-lg bg-[#C2410C] px-3 text-xs font-semibold text-white hover:bg-[#9A3412] whitespace-nowrap"
            >
              Mở VLC ngay
            </button>
            <button
              type="button"
              data-tv-focus="true"
              onClick={() => setFrameLagDetected(false)}
              className="mb-1 h-8 rounded-lg border border-amber-600/40 px-2.5 text-xs text-amber-200 hover:bg-amber-900/40 whitespace-nowrap"
            >
              Ẩn
            </button>
          </div>
        </div>
      )}

      {/* External TV Apps & Stream Switching Bar (inline mode only; Theater Mode has quick buttons inside auto-hiding HUD) */}
      {!theaterMode && (
        <div className="flex flex-wrap items-center justify-between border-b border-[#232735] bg-[#101219] px-5 py-3">
          <div className="mb-1.5 mr-4 flex min-w-0 items-center text-sm text-zinc-300">
            <span className="mr-2 font-mono text-xs font-semibold uppercase tracking-wide text-[#FACC15]">
              {playerMode === 'hls' ? 'HLS M3U8' : playerMode === 'native' ? 'NATIVE TV' : 'EMBED'}
            </span>
            <span aria-hidden="true" className="mr-2 text-zinc-600">
              ·
            </span>
            <span className="truncate font-medium text-zinc-100">
              {movie.name} — {episode.name}
            </span>
          </div>

          <div className="flex flex-wrap items-center">
            {episode.m3u8 && (
              <>
                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => switchModeManually('native')}
                  className={`mb-1.5 mr-2 h-9 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    playerMode === 'native'
                      ? 'border-[#FACC15] bg-[#E50914] text-white'
                      : 'border-[#2A2F3E] bg-[#181B25] text-zinc-200 hover:bg-[#222736]'
                  }`}
                >
                  Native TV
                </button>

                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => switchModeManually('hls')}
                  className={`mb-1.5 mr-2 h-9 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    playerMode === 'hls'
                      ? 'border-[#FACC15] bg-[#E50914] text-white'
                      : 'border-[#2A2F3E] bg-[#181B25] text-zinc-200 hover:bg-[#222736]'
                  }`}
                >
                  HLS
                </button>
              </>
            )}

            {episode.embed && (
              <button
                type="button"
                data-tv-focus="true"
                onClick={() => switchModeManually('embed')}
                className={`mb-1.5 mr-2 h-9 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  playerMode === 'embed'
                    ? 'border-[#FACC15] bg-[#E50914] text-white'
                    : 'border-[#2A2F3E] bg-[#181B25] text-zinc-200 hover:bg-[#222736]'
                }`}
              >
                Embed
              </button>
            )}

            {episode.m3u8 && (
              <>
                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => openExternalApp('vlc')}
                  className="mb-1.5 mr-2 flex h-9 items-center rounded-lg bg-[#C2410C] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#9A3412] whitespace-nowrap shrink-0"
                >
                  <Tv className="mr-1.5 h-3.5 w-3.5" />
                  <span>Mở VLC</span>
                </button>

                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => openExternalApp('mx')}
                  className="mb-1.5 mr-2 flex h-9 items-center rounded-lg bg-[#0369A1] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#075985] whitespace-nowrap shrink-0"
                >
                  <Play className="mr-1.5 h-3.5 w-3.5" />
                  <span>MX Player</span>
                </button>

                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => openExternalApp('any')}
                  className="mb-1.5 mr-2 flex h-9 items-center rounded-lg border border-[#2A2F3E] bg-[#181B25] px-3.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-[#222736] whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                  <span>App khác</span>
                </button>

                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={copyM3u8}
                  className="mb-1.5 flex h-9 items-center rounded-lg border border-[#2A2F3E] bg-[#181B25] px-3.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-[#222736] whitespace-nowrap shrink-0"
                >
                  {copiedM3u8 ? (
                    <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  <span>{copiedM3u8 ? 'Đã chép' : 'Copy M3U8'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
