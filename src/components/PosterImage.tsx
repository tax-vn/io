import { Film } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DEFAULT_IMG_CDN, resolveOptimizedImageUrl, resolveRawImageUrl } from '../services/api';

interface PosterImageProps {
  src?: string;
  cdn?: string;
  alt: string;
  webpOptimization: boolean;
  className?: string;
  priority?: boolean;
}

export function PosterImage({
  src,
  cdn = DEFAULT_IMG_CDN,
  alt,
  webpOptimization,
  className = '',
  priority = false,
}: PosterImageProps) {
  const primaryUrl = resolveOptimizedImageUrl(src, cdn, webpOptimization);
  const fallbackUrl = resolveRawImageUrl(src, cdn);

  const [stage, setStage] = useState<'primary' | 'raw' | 'failed'>(
    primaryUrl ? 'primary' : fallbackUrl ? 'raw' : 'failed'
  );

  useEffect(() => {
    setStage(primaryUrl ? 'primary' : fallbackUrl ? 'raw' : 'failed');
  }, [primaryUrl, fallbackUrl]);

  const currentUrl = stage === 'primary' ? primaryUrl : stage === 'raw' ? fallbackUrl : '';

  if (stage === 'failed' || !currentUrl) {
    return (
      <div
        className={`absolute left-0 top-0 flex h-full w-full flex-col items-center justify-center bg-[#12141C] p-4 text-center ${className}`}
      >
        <Film className="mb-2 h-8 w-8 text-zinc-600" strokeWidth={1.6} />
        <span className="line-clamp-3 text-xs font-medium text-zinc-400">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={currentUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      onError={() => {
        if (stage === 'primary' && fallbackUrl && fallbackUrl !== primaryUrl) {
          setStage('raw');
        } else {
          setStage('failed');
        }
      }}
      className={`absolute left-0 top-0 block h-full w-full object-cover ${className}`}
    />
  );
}
