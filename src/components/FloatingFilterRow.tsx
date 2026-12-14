import type { HeaderGroup } from '@tanstack/react-table';
import type { KazamapColumnDef } from '../types';
import { BLANK_OPTION, isDistinctFilter, isFloatingFilterEnabled } from '../core/distinct';
import { formatMessage, useGridLocale } from '../core/locales';
import { pinnedCellProps } from '../core/pinning';
import { DistinctFilter } from './DistinctFilter';
import { NumberFilter } from './NumberFilter';
import { TextFilter } from './TextFilter';
import { DateFilter } from './DateFilter';
import { BooleanFilter } from './BooleanFilter';

export interface FloatingFilterRowProps<TData> {
  headerGroup: HeaderGroup<TData>;
  /** aria-rowindex (the row after the header rows) */
  rowIndex: number;
  cellRole: 'gridcell' | 'cell';
}

export function FloatingFilterRow<TData>({ headerGroup, rowIndex, cellRole }: FloatingFilterRowProps<TData>) {
  const { lang, messages: m } = useGridLocale();
  return (
    <tr className="kz-grid-floating-filter-row" role="row" aria-rowindex={rowIndex}>
      {headerGroup.headers.map((header, i) => {
        const colDef = header.column.columnDef as KazamapColumnDef<TData>;
        const filterConfig = typeof colDef.floatingFilter === 'object' ? colDef.floatingFilter : {};
        const enabled = isFloatingFilterEnabled(colDef);

        const currentVal = (header.column.getFilterValue() as string) ?? '';
        const pinned = pinnedCellProps(header.column);
        const className = `kz-grid-floating-filter-cell ${pinned.className}`;

        if (!enabled) {
          return <td key={header.id} role={cellRole} aria-colindex={i + 1} className={className} style={pinned.style} />;
        }

        // Accessible name of the input and buttons. The column id when the header is not text
        const label = formatMessage(m.filter.label, { column: typeof colDef.header === 'string' ? colDef.header : header.column.id }, lang);

        return (
          <td key={header.id} role={cellRole} aria-colindex={i + 1} className={className} style={pinned.style}>
            {isDistinctFilter(colDef) ? (
              <DistinctFilter column={header.column} table={header.getContext().table} label={label} />
            ) : colDef.dataType === 'enum' || colDef.dataType === 'badge' ? (
              <select className="kz-grid-filter-input" aria-label={label} value={currentVal} onChange={e => header.column.setFilterValue(e.target.value || undefined)}>
                <option value="">{m.filter.all}</option>
                <option value={BLANK_OPTION}>{m.filter.blank}</option>
                {(filterConfig.options ?? colDef.options)?.map(opt => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            ) : colDef.dataType === 'geometry' ? (
              <select className="kz-grid-filter-input" aria-label={label} value={currentVal} onChange={e => header.column.setFilterValue(e.target.value || undefined)}>
                <option value="">{m.filter.allShapes}</option>
                <option value="Point">Point 📍</option>
                <option value="Polygon">Polygon ⬡</option>
                <option value="LineString">LineString 〰️</option>
                <option value={BLANK_OPTION}>{m.filter.blank}</option>
              </select>
            ) : colDef.dataType === 'number' ? (
              <NumberFilter column={header.column} operator={filterConfig.operator} placeholder={filterConfig.placeholder} debounceMs={filterConfig.debounceMs} label={label} />
            ) : colDef.dataType === 'date' ? (
              <DateFilter column={header.column} debounceMs={filterConfig.debounceMs} withTime={filterConfig.withTime} label={label} />
            ) : colDef.dataType === 'boolean' ? (
              <BooleanFilter column={header.column} label={label} />
            ) : (
              <TextFilter
                column={header.column}
                placeholder={filterConfig.placeholder ?? (filterConfig.operator === 'equals' ? m.filter.textEquals : undefined)}
                debounceMs={filterConfig.debounceMs}
                label={label}
              />
            )}
          </td>
        );
      })}
    </tr>
  );
}
