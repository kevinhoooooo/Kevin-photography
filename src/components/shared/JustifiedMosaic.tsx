import { useEffect, useMemo, useRef, useState } from 'react';
import type { PublicPhoto } from '../../types';

interface JustifiedMosaicProps {
  photos: PublicPhoto[];
  onSelect: (index: number) => void;
  gap?: number;
  targetRowHeight?: number;
}

interface PositionedTile {
  photo: PublicPhoto;
  index: number;
  width: number;
  height: number;
}

interface MosaicRow {
  tiles: PositionedTile[];
  height: number;
}

/**
 * Balanced justified-row gallery mosaic inspired by editorial darkroom contact walls.
 * Preserves each photograph's natural aspect ratio with tight, uniform gutters and
 * crisp flush left/right edges.
 */
export function JustifiedMosaic({
  photos,
  onSelect,
  gap = 10,
  targetRowHeight = 360,
}: JustifiedMosaicProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(1200);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const update = () => {
      if (el.clientWidth > 0) setContainerWidth(el.clientWidth);
    };
    update();

    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const rows = useMemo<MosaicRow[]>(() => {
    if (photos.length === 0 || containerWidth <= 0) return [];

    // Responsive ideal row height so mobile and tablet stay comfortable
    const idealHeight =
      containerWidth < 640
        ? 260
        : containerWidth < 1024
          ? 300
          : targetRowHeight;

    // For very small albums (1-3 photos), keep all on one balanced dramatic row on desktop
    if (containerWidth >= 768 && photos.length <= 3) {
      const ratios = photos.map((p) => (p.width > 0 && p.height > 0 ? p.width / p.height : 4 / 3));
      const sumRatios = ratios.reduce((a, b) => a + b, 0);
      const availWidth = Math.max(100, containerWidth - gap * (photos.length - 1));
      const computedHeight = Math.min(Math.max(availWidth / sumRatios, 260), 680);
      const totalRenderedRatio = sumRatios * computedHeight;
      const scale = totalRenderedRatio > availWidth ? availWidth / totalRenderedRatio : 1;
      const rowH = computedHeight * scale;
      return [
        {
          height: rowH,
          tiles: photos.map((photo, index) => ({
            photo,
            index,
            width: Math.floor(ratios[index] * rowH),
            height: Math.floor(rowH),
          })),
        },
      ];
    }

    const result: MosaicRow[] = [];
    let current: Array<{ photo: PublicPhoto; index: number; ratio: number }> = [];
    let ratioSum = 0;

    photos.forEach((photo, index) => {
      const ratio = photo.width > 0 && photo.height > 0 ? photo.width / photo.height : 4 / 3;
      current.push({ photo, index, ratio });
      ratioSum += ratio;

      const estimatedWidth = ratioSum * idealHeight + gap * (current.length - 1);
      if (estimatedWidth >= containerWidth) {
        const availWidth = containerWidth - gap * (current.length - 1);
        const rowH = availWidth / ratioSum;
        result.push({
          height: rowH,
          tiles: current.map((item) => ({
            photo: item.photo,
            index: item.index,
            width: item.ratio * rowH,
            height: rowH,
          })),
        });
        current = [];
        ratioSum = 0;
      }
    });

    if (current.length > 0) {
      // Final row: justify cleanly if reasonably full, otherwise keep crisp ideal height
      const availWidth = containerWidth - gap * (current.length - 1);
      const naturalRowWidth = ratioSum * idealHeight + gap * (current.length - 1);
      const rowH =
        naturalRowWidth > containerWidth * 0.62
          ? availWidth / ratioSum
          : idealHeight;
      result.push({
        height: rowH,
        tiles: current.map((item) => ({
          photo: item.photo,
          index: item.index,
          width: item.ratio * rowH,
          height: rowH,
        })),
      });
    }

    return result;
  }, [photos, containerWidth, gap, targetRowHeight]);

  return (
    <div ref={containerRef} className="w-full" style={{ display: 'flex', flexDirection: 'column', gap }}>
      {rows.map((row, rIdx) => (
        <div
          key={rIdx}
          className="flex w-full overflow-hidden"
          style={{ gap }}
        >
          {row.tiles.map((tile) => (
            <button
              key={tile.photo.id}
              type="button"
              onClick={() => onSelect(tile.index)}
              style={{
                width: `${(tile.width / Math.max(1, containerWidth - gap * (row.tiles.length - 1))) * 100}%`,
                height: `${Math.round(row.height)}px`,
              }}
              className="group relative shrink min-w-0 overflow-hidden bg-[#141414] cursor-zoom-in focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#F2F2F2]"
              aria-label={`View ${tile.photo.title || tile.photo.fileName}`}
            >
              <img
                src={tile.photo.imageUrl}
                alt={tile.photo.title || tile.photo.fileName}
                referrerPolicy="no-referrer"
                loading={tile.index < 4 ? 'eager' : 'lazy'}
                className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.025]"
              />
              {/* Subtle caption whisper strictly on hover */}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-4 pb-3 pt-10 text-left opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                <p className="text-xs font-medium text-[#F2F2F2] truncate">
                  {tile.photo.title || tile.photo.fileName}
                </p>
                {tile.photo.exifLine && (
                  <p className="mt-0.5 font-mono text-[10px] text-[#CFCFCF] truncate tabular-nums">
                    {tile.photo.exifLine}
                  </p>
                )}
              </div>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
