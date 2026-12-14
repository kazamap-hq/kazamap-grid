import { useEffect, useState, type FC } from 'react';
import { useGridLocale } from '../core/locales';

/** How long the copied mark stays (ms) */
export const COPIED_MS = 1200;

/** Sub-label under the header (the column's headerSubLabel). Clicking copies it to the clipboard */
export const HeaderSubLabel: FC<{ text: string }> = ({ text }) => {
  const { messages: m } = useGridLocale();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <button
      type="button"
      className={`kz-grid-th-sublabel${copied ? ' kz-grid-th-sublabel-copied' : ''}`}
      // Not in the tab order (Tab would otherwise stop at every header)
      tabIndex={-1}
      title={`${text} — ${m.column.copySubLabel}`}
      // Not a header click (sorting)
      onClick={e => {
        e.stopPropagation();
        // clipboard is missing on insecure pages (http). Failures from missing permission are swallowed too
        void navigator.clipboard
          ?.writeText(text)
          .then(() => setCopied(true))
          .catch(() => {});
      }}
    >
      {text}
    </button>
  );
};
