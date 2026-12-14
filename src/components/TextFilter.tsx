import type { Column } from '@tanstack/react-table';
import { useDebouncedFilter } from '../core/useDebouncedFilter';
import { useGridLocale } from '../core/locales';
import { isComposingKey } from '../core/ime';

export interface TextFilterProps<TData> {
  column: Column<TData, unknown>;
  placeholder?: string;
  debounceMs?: number;
  /** Accessible name of the input and buttons */
  label?: string;
}

const toDraft = (v: unknown) => (typeof v === 'string' ? v : '');
const toFilter = (draft: string) => draft || undefined;

/** Substring floating filter (for columns that are not distinct). Shows a clear button (×) only while there is a value */
export function TextFilter<TData>({ column, placeholder, debounceMs, label }: TextFilterProps<TData>) {
  const { messages: m } = useGridLocale();
  const { draft, setDraft, flush } = useDebouncedFilter(column, toDraft, toFilter, debounceMs);
  return (
    <div className="kz-grid-text-filter">
      <input
        type="text"
        className="kz-grid-filter-input"
        aria-label={label}
        placeholder={placeholder ?? m.filter.text}
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => {
          if (isComposingKey(e)) return;
          if (e.key === 'Enter') flush();
          if (e.key === 'Escape' && draft) setDraft('', { immediate: true });
        }}
      />
      {draft && (
        <button type="button" className="kz-grid-filter-clear" title={m.filter.clearText} aria-label={m.filter.clearText} onClick={() => setDraft('', { immediate: true })}>
          ×
        </button>
      )}
    </div>
  );
}
