'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

/*
 * Bangladesh district choropleth, drawn as plain SVG.
 *
 * The geometry (64 districts, geoBoundaries ADM2, simplified to ~130 KB) is fetched
 * from /bd-districts.geo.json instead of being bundled, so it stays out of the JS
 * payload and is cached by the browser. Its district names were already mapped to the
 * CRM's canonical spellings when the file was generated, so joining is a plain lookup.
 *
 * Bangladesh spans ~5 degrees of latitude, where Mercator distortion is not worth a
 * projection library: longitude is scaled by cos(latitude) at the country's midpoint,
 * which keeps the shape true at this size.
 */

export interface MapFeature {
  /** Canonical district name. */
  d: string;
  /** Division. */
  v: string;
  /** Outer rings, [lon, lat] pairs. */
  g: [number, number][][];
}

export interface MapData {
  bbox: [number, number, number, number];
  features: MapFeature[];
  source: string;
  license: string;
}

const MID_LAT_RAD = (23.7 * Math.PI) / 180;
const LON_SCALE = Math.cos(MID_LAT_RAD);
const PAD = 0.04;

export function useBdMap() {
  const [data, setData] = React.useState<MapData | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let alive = true;
    fetch('/bd-districts.geo.json')
      .then((r) => {
        if (!r.ok) throw new Error(`Map file failed to load (${r.status})`);
        return r.json() as Promise<MapData>;
      })
      .then((d) => alive && setData(d))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, []);

  return { data, error };
}

interface Geometry {
  width: number;
  height: number;
  paths: { district: string; division: string; d: string; cx: number; cy: number }[];
}

/** Projects every ring once and caches the result; re-rendering on hover must not re-project. */
export function useGeometry(data: MapData | null): Geometry | null {
  return React.useMemo(() => {
    if (!data) return null;
    const [minLon, minLat, maxLon, maxLat] = data.bbox;
    const x = (lon: number) => (lon - minLon) * LON_SCALE;
    const y = (lat: number) => maxLat - lat;
    const width = x(maxLon);
    const height = y(minLat);

    const paths = data.features.map((f) => {
      let d = '';
      let sumX = 0;
      let sumY = 0;
      let n = 0;
      // Label anchor: the centroid of the largest ring, so an island never drags the label offshore.
      let bestRing = -1;
      let bestLen = -1;
      f.g.forEach((ring, i) => {
        if (ring.length > bestLen) {
          bestLen = ring.length;
          bestRing = i;
        }
        d += ring.map((p, j) => `${j === 0 ? 'M' : 'L'}${x(p[0]).toFixed(3)} ${y(p[1]).toFixed(3)}`).join('') + 'Z';
      });
      for (const p of f.g[bestRing] ?? []) {
        sumX += x(p[0]);
        sumY += y(p[1]);
        n += 1;
      }
      return { district: f.d, division: f.v, d, cx: n ? sumX / n : 0, cy: n ? sumY / n : 0 };
    });

    return { width, height, paths };
  }, [data]);
}

export interface BdMapProps {
  geometry: Geometry;
  /** Fill for one district, as a CSS color. */
  fillFor: (district: string) => string;
  onHover: (district: string | null, point: { x: number; y: number } | null) => void;
  onSelect?: (district: string) => void;
  selected?: string | null;
  highlighted?: string | null;
  /** Districts to outline as a group (division view). */
  className?: string;
}

export function BdMap({ geometry, fillFor, onHover, onSelect, selected, highlighted, className }: BdMapProps) {
  const { width, height, paths } = geometry;
  const vb = `${-width * PAD} ${-height * PAD} ${width * (1 + PAD * 2)} ${height * (1 + PAD * 2)}`;
  const stroke = Math.max(width, height) * 0.0016;

  return (
    <svg
      viewBox={vb}
      className={cn('h-full w-full', className)}
      role="img"
      aria-label="Map of Bangladesh shaded by district"
      onMouseLeave={() => onHover(null, null)}
    >
      {paths.map((p) => {
        const isActive = selected === p.district || highlighted === p.district;
        return (
          <path
            key={p.district}
            d={p.d}
            fill={fillFor(p.district)}
            stroke={isActive ? 'var(--foreground)' : 'var(--map-stroke)'}
            strokeWidth={isActive ? stroke * 2.5 : stroke}
            strokeLinejoin="round"
            className="cursor-pointer transition-[stroke] duration-100"
            style={isActive ? { paintOrder: 'fill stroke' } : undefined}
            onMouseMove={(e) => onHover(p.district, { x: e.clientX, y: e.clientY })}
            onClick={() => onSelect?.(p.district)}
          >
            <title>{p.district}</title>
          </path>
        );
      })}
      {/* Selected district drawn last so its outline is never overlapped by a neighbour. */}
      {selected &&
        paths
          .filter((p) => p.district === selected)
          .map((p) => (
            <path
              key={`${p.district}-top`}
              d={p.d}
              fill="none"
              stroke="var(--foreground)"
              strokeWidth={stroke * 2.5}
              strokeLinejoin="round"
              pointerEvents="none"
            />
          ))}
    </svg>
  );
}
