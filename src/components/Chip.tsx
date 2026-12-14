import type { CSSProperties, FC } from 'react';
import type { ChipColors } from '../types';

/** Colors for values not in `colors` (picked from the value, so the same value always gets the same color) */
export const CHIP_PALETTE = ['#2563eb', '#059669', '#d97706', '#dc2626', '#7c3aed', '#0891b2', '#db2777', '#65a30d'];

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

export const chipColorOf = (value: string, colors?: ChipColors): string =>
  (typeof colors === 'function' ? colors(value) : colors?.[value]) ?? CHIP_PALETTE[hash(value) % CHIP_PALETTE.length];

export interface ChipProps {
  value: unknown;
  colors?: ChipColors;
}

/** A colored tag (a badge value or a list item) */
export const Chip: FC<ChipProps> = ({ value, colors }) => {
  const text = String(value);
  return (
    <span className="kz-grid-chip" style={{ '--kz-chip-color': chipColorOf(text, colors) } as CSSProperties}>
      {text}
    </span>
  );
};
