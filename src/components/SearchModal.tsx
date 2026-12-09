import { Clock, Search, X } from 'lucide-react';
import { FormEvent, useEffect, useRef, useState } from 'react';

interface SearchModalProps {
  initialKeyword: string;
  recentSearches: string[];
  onSubmitSearch: (keyword: string) => void;
  onRemoveRecent: (keyword: string) => void;
  onClose: () => void;
}

const QUICK_SUGGESTIONS = [
  'Doraemon',
  'Conan',
  'One Piece',
  'Châu Tinh Trì',
  'Hành động 2025',
  'Kiếm hiệp',
  'Kinh dị',
  'Hoạt hình 3D',
];

export function SearchModal({
  initialKeyword,
  recentSearches,
  onSubmitSearch,
  onRemoveRecent,
  onClose,
}: SearchModalProps) {
  const [query, setQuery] = useState(initialKeyword);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 40);
  }, []);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = query.trim();
    if (!clean) return;
    onSubmitSearch(clean);
    onClose();
  };

  return (
    <div
      data-tv-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/88 px-4 pt-16"
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-[#262B3A] bg-[#12141B] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#232735] px-6 py-4">
          <h2 className="font-[var(--font-display)] text-lg font-bold text-[#F4F5F7]">
            Tìm kiếm phim
          </h2>
          <button
            type="button"
            data-tv-focus="true"
            onClick={onClose}
            aria-label="Đóng tìm kiếm"
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#2A2F3E] bg-[#191C26] text-zinc-200 hover:bg-[#232735]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-6 p-6">
          <form onSubmit={handleSubmit} className="flex items-center">
            <div className="relative mr-3 flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-zinc-400" />
              <input
                ref={inputRef}
                type="text"
                data-tv-focus="true"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Nhập tên phim, diễn viên..."
                autoComplete="off"
                className="h-12 w-full rounded-xl border border-[#2A2F3E] bg-[#0B0D13] pl-11 pr-4 text-base text-[#F4F5F7] placeholder:text-zinc-500 focus:border-[#FACC15] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              data-tv-focus="true"
              className="h-12 rounded-xl bg-[#E50914] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#c80812] whitespace-nowrap shrink-0"
            >
              Tìm ngay
            </button>
          </form>

          {recentSearches.length > 0 && (
            <div>
              <div className="mb-3 flex items-center text-xs font-medium text-zinc-400">
                <Clock className="mr-2 h-3.5 w-3.5" />
                <span>Tìm kiếm gần đây (chọn nhanh bằng điều khiển)</span>
              </div>
              <div className="flex flex-wrap">
                {recentSearches.map((item) => (
                  <div key={item} className="mb-2 mr-2 flex items-center overflow-hidden rounded-lg border border-[#262B3A] bg-[#191C26]">
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={() => {
                        onSubmitSearch(item);
                        onClose();
                      }}
                      className="h-10 px-3.5 text-sm font-medium text-zinc-100 hover:bg-[#232735] whitespace-nowrap"
                    >
                      {item}
                    </button>
                    <button
                      type="button"
                      data-tv-focus="true"
                      aria-label={`Xóa từ khóa ${item}`}
                      onClick={() => onRemoveRecent(item)}
                      className="flex h-10 w-8 items-center justify-center border-l border-[#262B3A] text-zinc-400 hover:bg-[#232735] hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <p className="mb-3 text-xs font-medium text-zinc-400">Gợi ý tìm nhanh</p>
            <div className="-mx-1 flex flex-wrap">
              {QUICK_SUGGESTIONS.map((term) => (
                <div key={term} className="mb-2 w-1/2 px-1 sm:w-1/4">
                  <button
                    type="button"
                    data-tv-focus="true"
                    onClick={() => {
                      onSubmitSearch(term);
                      onClose();
                    }}
                    className="h-10 w-full rounded-lg border border-[#262B3A] bg-[#191C26] px-3 text-left text-sm font-medium text-zinc-200 transition-colors hover:bg-[#232735] whitespace-nowrap truncate"
                  >
                    {term}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
