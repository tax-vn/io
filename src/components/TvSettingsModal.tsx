import { Database, HardDrive, Keyboard, Monitor, RefreshCw, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { apiCache } from '../services/cache';
import { BUFFER_PROFILES } from '../services/storage';
import { BufferProfileId, CacheStats, MaxResolutionId, TVSettings } from '../types/movie';

interface TvSettingsModalProps {
  settings: TVSettings;
  onUpdateSettings: (patch: Partial<TVSettings>) => void;
  onCacheCleared: () => void;
  onClose: () => void;
}

const PROFILE_ORDER: BufferProfileId[] = ['projector-lite', 'tv-balanced', 'cinema-deep'];

const RESOLUTION_OPTIONS: Array<{
  id: MaxResolutionId;
  label: string;
  desc: string;
}> = [
  {
    id: 'max',
    label: 'Cao nhất (4K / Gốc)',
    desc: 'Không giới hạn, phát tối đa theo nguồn (Full HD / 4K).',
  },
  {
    id: 'auto',
    label: 'Tự động (ABR)',
    desc: 'Tự nâng lên 1080p/4K khi mạng mạnh, hạ nhẹ khi lag.',
  },
  {
    id: '1080p',
    label: 'Tối đa 1080p',
    desc: 'Giữ hình ảnh Full HD sắc nét, tránh tràn tải bitrate 4K.',
  },
  {
    id: '720p',
    label: 'Tối đa 720p',
    desc: 'Chỉ dùng nếu máy chiếu chip yếu bị giật ở Full HD.',
  },
];

export function TvSettingsModal({
  settings,
  onUpdateSettings,
  onCacheCleared,
  onClose,
}: TvSettingsModalProps) {
  const [stats, setStats] = useState<CacheStats | null>(null);
  const [clearing, setClearing] = useState(false);
  const firstProfileRef = useRef<HTMLButtonElement>(null);

  const loadStats = async () => {
    const s = await apiCache.getStats();
    setStats(s);
  };

  useEffect(() => {
    void loadStats();
    window.setTimeout(() => {
      firstProfileRef.current?.focus();
    }, 40);
  }, []);

  const handleClearCache = async () => {
    setClearing(true);
    await apiCache.clearAll();
    await loadStats();
    setClearing(false);
    onCacheCleared();
  };

  const toggleRows: Array<{
    key: keyof Pick<
      TVSettings,
      'prefetchEnabled' | 'webpOptimization' | 'autoFullscreen' | 'autoNext' | 'showRemoteHints'
    >;
    title: string;
    desc: string;
  }> = [
    {
      key: 'prefetchEnabled',
      title: 'Tự động tải trước trang kế & chi tiết phim',
      desc: 'Tải ngầm trang tiếp theo và chi tiết phim khi trỏ điều khiển vào poster để bấm OK mở ngay lập tức.',
    },
    {
      key: 'webpOptimization',
      title: 'Nén ảnh poster qua proxy WebP (chỉ bật nếu mạng rất chậm)',
      desc: 'Tắt mặc định để tải ảnh trực tiếp từ máy chủ CDN phimimg.com nhanh gấp nhiều lần trên máy chiếu.',
    },
    {
      key: 'autoFullscreen',
      title: 'Tự động phóng to toàn màn hình khi phát',
      desc: 'Vào chế độ rạp chiếu ngay khi chọn tập phim mới.',
    },
    {
      key: 'autoNext',
      title: 'Tự động chuyển tập tiếp theo',
      desc: 'Đếm ngược 5 giây ở cuối tập và tải trước luồng M3U8 của tập kế tiếp.',
    },
    {
      key: 'showRemoteHints',
      title: 'Hiển thị thanh hướng dẫn phím điều khiển',
      desc: 'Hiển thị phím tắt D-Pad, tua nhanh và chuyển trang ở cạnh dưới màn hình.',
    },
  ];

  return (
    <div
      data-tv-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/88 p-4"
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#262B3A] bg-[#12141B] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#232735] px-6 py-4">
          <div>
            <h2 className="font-[var(--font-display)] text-xl font-bold text-[#F4F5F7]">
              Tối ưu Máy chiếu, Bộ nhớ đệm & Điều khiển TV
            </h2>
            <p className="mt-0.5 text-sm text-zinc-400">
              Cấu hình bộ đệm HLS, bộ nhớ đệm API đa tầng và phím bấm điều khiển từ xa
            </p>
          </div>
          <button
            type="button"
            data-tv-focus="true"
            onClick={onClose}
            aria-label="Đóng cài đặt"
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#2A2F3E] bg-[#191C26] text-zinc-200 hover:bg-[#232735]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-8 overflow-y-auto p-6">
          {/* Section 1: Video Buffer Profiles */}
          <section>
            <div className="mb-3 flex items-center">
              <HardDrive className="mr-2 h-4 w-4 text-[#FACC15]" />
              <h3 className="font-[var(--font-display)] text-base font-semibold text-[#F4F5F7]">
                Chế độ bộ nhớ đệm phát video (HLS Buffer)
              </h3>
            </div>

            <div className="-mx-1.5 flex flex-wrap">
              {PROFILE_ORDER.map((id, idx) => {
                const prof = BUFFER_PROFILES[id];
                const active = settings.bufferProfile === id;
                return (
                  <div key={id} className="mb-3 w-full px-1.5 md:w-1/3">
                    <button
                      ref={idx === 0 ? firstProfileRef : undefined}
                      type="button"
                      data-tv-focus="true"
                      onClick={() => onUpdateSettings({ bufferProfile: id })}
                      className={`flex h-full w-full flex-col justify-between rounded-xl border p-4 text-left transition-colors ${
                        active
                          ? 'border-[#E50914] bg-[#1D1418]'
                          : 'border-[#262B3A] bg-[#171A23] hover:bg-[#1E222E]'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="mr-2 font-[var(--font-display)] text-sm font-bold text-white">
                            {prof.label}
                          </span>
                          <span
                            className={`text-xs font-semibold whitespace-nowrap ${
                              active ? 'text-[#FACC15]' : 'text-zinc-500'
                            }`}
                          >
                            {active ? 'Đang dùng' : 'Chọn'}
                          </span>
                        </div>
                        <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                          {prof.description}
                        </p>
                      </div>
                      <div className="mt-3 border-t border-white/10 pt-2.5 font-mono text-[11px] tabular-nums text-zinc-300">
                        Đệm trước {prof.maxBufferLength}s · Xả đệm cũ {prof.backBufferLength}s ·{' '}
                        {Math.round(prof.maxBufferSize / 1_000_000)}MB
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Section 1B: Maximum Video Resolution (4K / 1080p / 720p / Auto) */}
          <section className="border-t border-[#232735] pt-6">
            <div className="mb-3 flex items-center">
              <Monitor className="mr-2 h-4 w-4 text-[#FACC15]" />
              <h3 className="font-[var(--font-display)] text-base font-semibold text-[#F4F5F7]">
                Độ phân giải video (Hỗ trợ máy chiếu Full HD & 4K)
              </h3>
            </div>
            <div className="-mx-1.5 flex flex-wrap">
              {RESOLUTION_OPTIONS.map((opt) => {
                const active = settings.maxResolution === opt.id;
                return (
                  <div key={opt.id} className="mb-2.5 w-1/2 px-1.5 md:w-1/4">
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={() => onUpdateSettings({ maxResolution: opt.id })}
                      className={`flex h-full w-full flex-col justify-between rounded-xl border p-3.5 text-left transition-colors ${
                        active
                          ? 'border-[#E50914] bg-[#1D1418]'
                          : 'border-[#262B3A] bg-[#171A23] hover:bg-[#1E222E]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-[var(--font-display)] text-sm font-bold text-white">
                          {opt.label}
                        </span>
                        {active && (
                          <span className="ml-1 text-[11px] font-semibold text-[#FACC15]">✓</span>
                        )}
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{opt.desc}</p>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Section 2: Toggles */}
          <section className="border-t border-[#232735] pt-6">
            <h3 className="mb-3 font-[var(--font-display)] text-base font-semibold text-[#F4F5F7]">
              Tùy chọn mượt mà & tự động
            </h3>
            <div className="divide-y divide-[#202432] rounded-xl border border-[#262B3A] bg-[#171A23]">
              {toggleRows.map((row) => {
                const enabled = settings[row.key];
                return (
                  <button
                    key={row.key}
                    type="button"
                    data-tv-focus="true"
                    onClick={() => onUpdateSettings({ [row.key]: !enabled })}
                    className="flex w-full items-center justify-between px-4 py-3.5 text-left transition-colors hover:bg-[#1E222E]"
                  >
                    <div className="min-w-0 pr-4">
                      <div className="text-sm font-medium text-[#F4F5F7]">{row.title}</div>
                      <div className="mt-0.5 text-xs text-zinc-400">{row.desc}</div>
                    </div>
                    <span
                      className={`shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                        enabled
                          ? 'bg-emerald-700 text-white'
                          : 'border border-[#2E3445] bg-[#12141B] text-zinc-400'
                      }`}
                    >
                      {enabled ? 'Đang BẬT' : 'Đang TẮT'}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Section 3: Real API Cache Stats & Clear */}
          <section className="border-t border-[#232735] pt-6">
            <div className="flex flex-wrap items-center justify-between">
              <div className="mb-3 mr-4">
                <div className="flex items-center">
                  <Database className="mr-2 h-4 w-4 text-[#FACC15]" />
                  <h3 className="font-[var(--font-display)] text-base font-semibold text-[#F4F5F7]">
                    Bộ nhớ đệm API (RAM LRU + IndexedDB)
                  </h3>
                </div>
                <p className="mt-1 text-xs text-zinc-400">
                  {stats ? (
                    <span className="font-mono tabular-nums text-zinc-300">
                      {stats.listEntries} danh sách trang · {stats.detailEntries} phim chi tiết ·{' '}
                      {stats.ramEntries} mục trong RAM · ~{stats.estimatedKb} KB lưu đệm
                    </span>
                  ) : (
                    'Đang kiểm tra bộ nhớ đệm...'
                  )}
                </p>
              </div>

              <div className="mb-3 flex items-center">
                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => void loadStats()}
                  className="mr-2 flex h-10 items-center rounded-lg border border-[#2A2F3E] bg-[#191C26] px-4 text-xs font-medium text-zinc-200 hover:bg-[#232735] whitespace-nowrap"
                >
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                  <span>Cập nhật số liệu</span>
                </button>
                <button
                  type="button"
                  data-tv-focus="true"
                  disabled={clearing}
                  onClick={() => void handleClearCache()}
                  className="flex h-10 items-center rounded-lg bg-[#E50914] px-4 text-xs font-semibold text-white hover:bg-[#c80812] disabled:opacity-50 whitespace-nowrap"
                >
                  <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                  <span>{clearing ? 'Đang xóa...' : 'Xóa bộ nhớ đệm'}</span>
                </button>
              </div>
            </div>
          </section>

          {/* Section 4: TV Remote Shortcut Reference */}
          <section className="border-t border-[#232735] pt-6">
            <div className="mb-3 flex items-center">
              <Keyboard className="mr-2 h-4 w-4 text-[#FACC15]" />
              <h3 className="font-[var(--font-display)] text-base font-semibold text-[#F4F5F7]">
                Phím tắt điều khiển từ xa (Android TV / WebOS / Tizen)
              </h3>
            </div>
            <div className="grid grid-cols-1 gap-x-8 gap-y-2 text-xs text-zinc-300 sm:grid-cols-2">
              <div className="flex items-center justify-between border-b border-[#202432] py-2">
                <span className="text-zinc-400">Di chuyển chọn phim / nút</span>
                <span className="font-mono font-semibold text-[#FACC15]">▲ ▼ ◀ ▶</span>
              </div>
              <div className="flex items-center justify-between border-b border-[#202432] py-2">
                <span className="text-zinc-400">Tua nhanh tăng tốc khi đang phát</span>
                <span className="font-mono font-semibold text-[#FACC15]">◀ ▶ (±10s → ±60s)</span>
              </div>
              <div className="flex items-center justify-between border-b border-[#202432] py-2">
                <span className="text-zinc-400">Hiện / ẩn thanh công cụ trình phát</span>
                <span className="font-mono font-semibold text-[#FACC15]">▼ / ▲</span>
              </div>
              <div className="flex items-center justify-between border-b border-[#202432] py-2">
                <span className="text-zinc-400">Chuyển trang hoặc đổi tập nhanh</span>
                <span className="font-mono font-semibold text-[#FACC15]">CH+ / CH- / PgUp / PgDn</span>
              </div>
              <div className="flex items-center justify-between border-b border-[#202432] py-2">
                <span className="text-zinc-400">Nhảy nhanh theo % thời lượng phim</span>
                <span className="font-mono font-semibold text-[#FACC15]">Phím số 0 – 9</span>
              </div>
              <div className="flex items-center justify-between border-b border-[#202432] py-2">
                <span className="text-zinc-400">Toàn màn hình / Tắt tiếng / Quay lại</span>
                <span className="font-mono font-semibold text-[#FACC15]">F · M · Back / ESC</span>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
