import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { NamedSlug } from '../types/movie';

interface FilterPickerModalProps {
  title: string;
  options: NamedSlug[];
  selectedValue: string;
  allLabel: string;
  onSelect: (slug: string) => void;
  onClose: () => void;
}

export function FilterPickerModal({
  title,
  options,
  selectedValue,
  allLabel,
  onSelect,
  onClose,
}: FilterPickerModalProps) {
  const activeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    window.setTimeout(() => {
      activeRef.current?.focus();
    }, 30);
  }, []);

  return (
    <div
      data-tv-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/88 p-4"
    >
      <div className="flex max-h-[82vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#262B3A] bg-[#12141B] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#232735] px-6 py-4">
          <h2 className="font-[var(--font-display)] text-lg font-bold text-[#F4F5F7]">{title}</h2>
          <button
            type="button"
            data-tv-focus="true"
            onClick={onClose}
            aria-label="Đóng"
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#2A2F3E] bg-[#191C26] text-zinc-200 hover:bg-[#232735]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-6">
          <div className="-mx-1.5 flex flex-wrap">
            <div className="mb-2.5 w-1/2 px-1.5 sm:w-1/3 md:w-1/4">
              <button
                ref={selectedValue === '' ? activeRef : undefined}
                type="button"
                data-tv-focus="true"
                onClick={() => {
                  onSelect('');
                  onClose();
                }}
                className={`h-11 w-full rounded-lg border px-4 text-left text-sm font-medium transition-colors whitespace-nowrap truncate ${
                  selectedValue === ''
                    ? 'border-[#E50914] bg-[#E50914] text-white'
                    : 'border-[#262B3A] bg-[#191C26] text-zinc-200 hover:bg-[#222634]'
                }`}
              >
                {allLabel}
              </button>
            </div>

            {options.map((opt) => {
              const isSelected = selectedValue === opt.slug;
              return (
                <div key={opt.slug} className="mb-2.5 w-1/2 px-1.5 sm:w-1/3 md:w-1/4">
                  <button
                    ref={isSelected ? activeRef : undefined}
                    type="button"
                    data-tv-focus="true"
                    onClick={() => {
                      onSelect(opt.slug);
                      onClose();
                    }}
                    className={`h-11 w-full rounded-lg border px-4 text-left text-sm font-medium transition-colors whitespace-nowrap truncate ${
                      isSelected
                        ? 'border-[#E50914] bg-[#E50914] text-white'
                        : 'border-[#262B3A] bg-[#191C26] text-zinc-200 hover:bg-[#222634]'
                    }`}
                  >
                    {opt.name}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
