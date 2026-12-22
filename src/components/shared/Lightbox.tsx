import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, EyeOff, Maximize2, Minimize2, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { PublicPhoto } from '../../types';

interface LightboxProps {
  photos: PublicPhoto[];
  index: number;
  onClose: () => void;
  onChangeIndex: (nextIndex: number) => void;
}

export function Lightbox({ photos, index, onClose, onChangeIndex }: LightboxProps) {
  const [zoomed, setZoomed] = useState(false);
  const [showOverlay, setShowOverlay] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const touchStartX = useRef<number | null>(null);
  const current = photos[index];

  useEffect(() => {
    setZoomed(false);
  }, [index]);

  const toggleFullscreen = useCallback(async () => {
    const el = dialogRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        setIsFullscreen(false);
      } else if (el.requestFullscreen) {
        await el.requestFullscreen();
        setIsFullscreen(true);
      } else {
        setIsFullscreen((prev) => !prev);
      }
    } catch {
      // Fallback to edge-to-edge CSS fullscreen mode when iframe blocks native Fullscreen API
      setIsFullscreen((prev) => !prev);
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else {
          onClose();
        }
      }
      if (e.key === 'ArrowRight' && photos.length > 1) {
        onChangeIndex((index + 1) % photos.length);
      }
      if (e.key === 'ArrowLeft' && photos.length > 1) {
        onChangeIndex((index - 1 + photos.length) % photos.length);
      }
      if (e.key.toLowerCase() === 'i') {
        setShowOverlay((prev) => !prev);
      }
      if (e.key.toLowerCase() === 'f') {
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [index, onChangeIndex, onClose, photos.length, toggleFullscreen]);

  if (!current) return null;

  const prev = () => onChangeIndex((index - 1 + photos.length) % photos.length);
  const next = () => onChangeIndex((index + 1) % photos.length);

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-50 flex flex-col bg-[#030303] backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={current.title || current.fileName}
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartX.current === null || photos.length <= 1) return;
        const dx = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
        touchStartX.current = null;
        if (Math.abs(dx) > 50) {
          if (dx < 0) next();
          else prev();
        }
      }}
    >
      {/* Floating minimal controls at top */}
      <div className="absolute inset-x-0 top-0 z-20 flex h-16 items-center justify-between px-5 sm:px-8 bg-gradient-to-b from-black/70 to-transparent pointer-events-none">
        <div className="flex items-center gap-3 min-w-0 text-xs text-[#CCCCCC] tabular-nums pointer-events-auto">
          {photos.length > 1 && (
            <span className="font-mono whitespace-nowrap">
              {String(index + 1).padStart(2, '0')} / {String(photos.length).padStart(2, '0')}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 pointer-events-auto">
          <button
            type="button"
            onClick={() => setShowOverlay((v) => !v)}
            className="inline-flex h-9 items-center gap-1.5 px-3 text-xs text-[#E5E5E5] bg-black/45 border border-white/15 hover:bg-black/75 hover:border-white/40 transition-colors cursor-pointer whitespace-nowrap"
            aria-label={showOverlay ? 'Hide info and parameters' : 'Show info and parameters'}
          >
            {showOverlay ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span>{showOverlay ? 'Hide Info' : 'Show Info'}</span>
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex h-9 items-center gap-1.5 px-3 text-xs text-[#E5E5E5] bg-black/45 border border-white/15 hover:bg-black/75 hover:border-white/40 transition-colors cursor-pointer whitespace-nowrap"
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
          </button>

          <button
            type="button"
            onClick={() => setZoomed((z) => !z)}
            className="flex h-9 w-9 items-center justify-center text-[#E5E5E5] bg-black/45 border border-white/15 hover:bg-black/75 hover:border-white/40 transition-colors cursor-pointer"
            aria-label={zoomed ? 'Zoom out' : 'Zoom in'}
          >
            {zoomed ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center text-[#E5E5E5] bg-black/45 border border-white/15 hover:bg-black/75 hover:border-white/40 transition-colors cursor-pointer"
            aria-label="Close viewer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main Photo Container — edge-to-edge when Fullscreen is active */}
      <div
        className={`relative flex flex-1 items-center justify-center overflow-hidden ${
          isFullscreen ? 'p-0' : 'p-3 sm:p-8'
        }`}
      >
        {photos.length > 1 && (
          <button
            type="button"
            onClick={prev}
            aria-label="Previous photograph"
            className="absolute left-3 sm:left-6 z-20 flex h-11 w-11 items-center justify-center bg-black/45 text-[#F2F2F2] border border-white/15 hover:bg-black/75 hover:border-white/40 transition-colors cursor-pointer"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        <div className={`relative flex items-center justify-center overflow-hidden ${isFullscreen ? 'h-screen w-screen' : 'max-h-full max-w-full'}`}>
          <img
            src={current.imageUrl}
            alt={current.title || current.fileName}
            referrerPolicy="no-referrer"
            onClick={() => setZoomed((z) => !z)}
            className={`object-contain select-none transition-transform duration-300 ease-out block ${
              isFullscreen ? 'h-full w-full' : 'max-h-[90vh] max-w-[94vw]'
            } ${zoomed ? 'scale-150 cursor-zoom-out' : 'scale-100 cursor-zoom-in'}`}
          />

          {/* Overlaid Description & EXIF directly on top of the photograph */}
          <div
            className={`pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-5 pb-5 pt-16 sm:px-8 sm:pb-7 flex flex-col sm:flex-row sm:items-end justify-between gap-3 transition-opacity duration-200 ${
              showOverlay ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <div className="max-w-xl">
              <p className="text-sm sm:text-base font-medium text-[#F5F5F5] leading-snug">
                {current.title || current.fileName}
              </p>
              {current.caption && (
                <p className="mt-1 text-xs sm:text-sm text-[#D6D6D6] leading-relaxed">
                  {current.caption}
                </p>
              )}
            </div>
            {current.exifLine && (
              <p className="font-mono text-[11px] tracking-[0.05em] text-[#D0D0D0] tabular-nums whitespace-nowrap shrink-0">
                {current.exifLine}
              </p>
            )}
          </div>
        </div>

        {photos.length > 1 && (
          <button
            type="button"
            onClick={next}
            aria-label="Next photograph"
            className="absolute right-3 sm:right-6 z-20 flex h-11 w-11 items-center justify-center bg-black/45 text-[#F2F2F2] border border-white/15 hover:bg-black/75 hover:border-white/40 transition-colors cursor-pointer"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>
    </div>
  );
}
