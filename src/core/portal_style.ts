import { createContext, useContext, type CSSProperties } from 'react';

/**
 * The grid root's theme (CSS variables) for popovers rendered into body (filters, menus, the tag editor, map popups).
 * body is not a descendant of the grid root, so variables set on the root do not reach them otherwise
 */
export const GridPortalStyleContext = createContext<CSSProperties | undefined>(undefined);

export const usePortalStyle = (): CSSProperties | undefined => useContext(GridPortalStyleContext);
