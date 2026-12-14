import { useEffect, useRef } from 'react';

// Replaced by the consumer's bundler (false in production builds, so the warning code below is removed).
// This library's build (Vite lib mode) leaves process.env as is
declare const process: { env: { NODE_ENV?: string } };

/** Whether two arrays have the same items in the same order (two undefined are the same) */
export const isSameItems = <T>(a: readonly T[] | undefined, b: readonly T[] | undefined): boolean =>
  a === b || (a !== undefined && b !== undefined && a.length === b.length && a.every((item, i) => item === b[i]));

/** Returns the previous value while the content is the same (so props recreated inline can be useMemo / useEffect dependencies) */
export const useStable = <T>(value: T, isSame: (a: T, b: T) => boolean): T => {
  const ref = useRef(value);
  if (!isSame(ref.current, value)) ref.current = value;
  return ref.current;
};

/**
 * Whether this is a production build. process.env.NODE_ENV must be written exactly like this (with typeof process or
 * ?. bundlers stop replacing it, and since browsers have no process it would always count as production). Where it is
 * not replaced and there is no process (native ESM etc.), it counts as production
 */
const isProduction = (): boolean => {
  try {
    return process.env.NODE_ENV === 'production';
  } catch {
    return true;
  }
};

/** Warn when a prop was recreated on this many consecutive parent renders */
const RECREATION_LIMIT = 5;

/**
 * Warns once in development when props that are expensive to recreate (columns, dataSource, plugin items) are
 * recreated on every parent render. The props object is new only when the parent re-renders (it stays the same for
 * re-renders from the grid's own state and StrictMode's second render), so only parent renders are counted
 */
export const useRecreationWarning = (props: object, watched: Record<string, unknown>, hint: string): void => {
  const state = useRef({ props, watched, streak: {} as Record<string, number>, warned: new Set<string>() });
  useEffect(() => {
    if (isProduction()) return;
    const st = state.current;
    if (st.props === props) return;
    for (const [name, value] of Object.entries(watched)) {
      const recreated = value !== undefined && st.watched[name] !== undefined && value !== st.watched[name];
      st.streak[name] = recreated ? (st.streak[name] ?? 0) + 1 : 0;
      if (st.streak[name] >= RECREATION_LIMIT && !st.warned.has(name)) {
        st.warned.add(name);
        console.warn(`[kazamap-grid] \`${name}\` was recreated on ${RECREATION_LIMIT} consecutive renders. ${hint}`);
      }
    }
    st.props = props;
    st.watched = watched;
  });
};
