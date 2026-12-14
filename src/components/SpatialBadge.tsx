import type { FC } from 'react';
import { countVertices, geometryTypeOf } from '../core/spatial';

export interface SpatialValue {
  type: string;
  pts?: number;
  coordinates?: any;
}

export interface SpatialBadgeProps {
  value: SpatialValue | string | null | undefined | unknown;
}

const iconOf = (type: string) => (type.endsWith('Point') ? '📍' : type.endsWith('Polygon') ? '⬡' : '〰️');

export const SpatialBadge: FC<SpatialBadgeProps> = ({ value }) => {
  const geomType = geometryTypeOf(value);
  if (!geomType) {
    return <span style={{ color: 'var(--kz-grid-text-muted)' }}>-</span>;
  }
  const ptsCount = countVertices(value);

  return (
    <span className="kz-spatial-badge">
      <span>{iconOf(geomType)}</span>
      <span>{geomType}</span>
      {ptsCount !== undefined && <span style={{ fontSize: '9px', opacity: 0.7 }}>({ptsCount}v)</span>}
    </span>
  );
};
