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
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setStage(primaryUrl ? 'primary' : fallbackUrl ? 'raw' : 'failed');
  }, [primaryUrl, fallbackUrl]);

  const currentUrl = stage === 'primary' ? primaryUrl : stage === 'raw' ? fallbackUrl : '';

  if (stage === 'failed' || !currentUrl) {
    return (
      <div
        className={`flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#161924] via-[#10131C] to-[#0B0D13] p-4 text-center ${className}`}
      >
        <Film className="mb-2.5 h-8 w-8 text-zinc-600" strokeWidth={1.6} />
        <span className="line-clamp-3 text-xs font-medium text-zinc-400">{alt}</span>
      </div>
    );
  }

  return (
    <div className={`relative h-full w-full overflow-hidden bg-[#12141C] ${className}`}>
      {!loaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-[#171A24] to-[#11131B]"
        />
      )}
      <img
        src={currentUrl}
        alt={alt}
        referrerPolicy="no-referrer"
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => {
          if (stage === 'primary' && fallbackUrl && fallbackUrl !== primaryUrl) {
            setStage('raw');
          } else {
            setStage('failed');
          }
        }}
        className={`h-full w-full object-cover transition-opacity duration-200 ${
          loaded ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
}
