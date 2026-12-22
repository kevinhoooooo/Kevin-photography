import { useState } from 'react';
import { ImageOff } from 'lucide-react';

interface SafeImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  imgClassName?: string;
  aspectRatio?: number;
  loading?: 'lazy' | 'eager';
  fallbackLabel?: string;
  onClick?: () => void;
}

export function SafeImage({
  src,
  alt,
  className = '',
  imgClassName = '',
  aspectRatio,
  loading = 'lazy',
  fallbackLabel,
  onClick,
}: SafeImageProps) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  const showFallback = !src || failed;

  return (
    <div
      className={`relative overflow-hidden bg-[#141414] ${onClick ? 'cursor-zoom-in' : ''} ${className}`}
      style={aspectRatio ? { aspectRatio: `${aspectRatio}` } : undefined}
      onClick={onClick}
    >
      {showFallback ? (
        <div className="flex h-full w-full min-h-[160px] flex-col items-center justify-center gap-2 bg-[#141414] p-6 text-center text-[#777777]">
          <ImageOff className="h-5 w-5 opacity-60" strokeWidth={1.5} />
          <span className="text-xs tracking-wide">{fallbackLabel || alt}</span>
        </div>
      ) : (
        <img
          src={src}
          alt={alt}
          loading={loading}
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={`h-full w-full object-cover transition-opacity duration-500 ease-out ${
            loaded ? 'opacity-100' : 'opacity-0'
          } ${imgClassName}`}
        />
      )}
    </div>
  );
}
