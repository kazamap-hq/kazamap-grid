import { createContext } from 'react';
import type { DistinctFilterScope, LoadDistinctValues } from '../types';

/** The grid's `loadDistinctValues` and `distinctFilters` (used by DistinctFilter when the column's floatingFilter does not set them) */
export interface DistinctSource {
  load?: LoadDistinctValues;
  filters: DistinctFilterScope;
}

export const DistinctSourceContext = createContext<DistinctSource>({ filters: 'others' });
