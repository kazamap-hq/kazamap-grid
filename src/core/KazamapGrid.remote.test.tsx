// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GetRowsParams, GridApi, GridDataSource, GridQuery, GridSelectAllState, KazamapColumnDef, KazamapGridProps } from '../types';
import { KazamapGrid } from './KazamapGrid';
import { GRID_LOCALE_JA } from './locales';

// End-to-end tests of the grid with a dataSource. jsdom gives elements zero height, so virtual scrolling would render no rows; only the height is faked
// (TanStack Virtual reads the viewport's offsetHeight). Scrolling visuals are checked in the demo

interface Item {
  id: string;
  name: string;
}

const VIEW_HEIGHT = 320;
const TOTAL = 1000;
const m = GRID_LOCALE_JA.messages;

const columns: KazamapColumnDef<Item>[] = [
  { accessorKey: 'id', header: 'ID', dataType: 'string', floatingFilter: false },
  { accessorKey: 'name', header: '名前', dataType: 'string', floatingFilter: { operator: 'contains', debounceMs: 0 } },
];

const idOf = (i: number) => `r${i}`;

/** A dataSource that answers immediately. Setting failing to true makes getRows and getRowIndex fail */
const createSource = () => {
  const state = { failing: false };
  const calls: GetRowsParams[] = [];
  const source: GridDataSource<Item> = {
    getRows: async params => {
      calls.push(params);
      if (state.failing) throw new Error('failed');
      const rows = Array.from({ length: Math.min(params.endRow, TOTAL) - params.startRow }, (_, i) => ({ id: idOf(params.startRow + i), name: `name ${params.startRow + i}` }));
      return { rows, totalCount: TOTAL };
    },
    getRowIndex: async rowId => {
      if (state.failing) throw new Error('failed');
      const i = Number(rowId.slice(1));
      return rowId.startsWith('r') && i < TOTAL ? i : -1;
    },
  };
  return { source, state, calls };
};

const renderGrid = (source: GridDataSource<Item>, props: Partial<KazamapGridProps<Item>> = {}) =>
  render(<KazamapGrid<Item> columns={columns} dataSource={source} getRowId={row => row.id} locale={GRID_LOCALE_JA} {...(props as object)} />);

const viewport = () => document.querySelector<HTMLElement>('.kz-grid-scroll-viewport')!;
const rowIds = () => [...document.querySelectorAll<HTMLElement>('tr[data-row-id]')].map(tr => tr.dataset.rowId);
const errorRows = () => document.querySelectorAll<HTMLElement>('tr.kz-grid-row-error');
const headerCheckbox = () => screen.getByLabelText<HTMLInputElement>(m.selection.selectAll);
const rowCheckbox = (rowId: string) => document.querySelector<HTMLInputElement>(`tr[data-row-id="${rowId}"] .kz-grid-select-checkbox`)!;
const countText = () => document.querySelector('.kz-grid-toolbar-count')!.textContent;
const loaded = () => waitFor(() => expect(rowIds().length).toBeGreaterThan(0));
const scrollTo = (top: number) =>
  act(() => {
    viewport().scrollTop = top;
    fireEvent.scroll(viewport());
  });

const offsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('kz-grid-scroll-viewport') ? VIEW_HEIGHT : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('kz-grid-scroll-viewport') ? VIEW_HEIGHT : 0;
    },
  });
});
afterAll(() => {
  if (offsetHeight) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', offsetHeight);
  delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
});
afterEach(cleanup);

describe('KazamapGrid（dataSource）', () => {
  it('renders the rows in the visible range', async () => {
    const { source } = createSource();
    renderGrid(source);
    await loaded();
    expect(rowIds()[0]).toBe('r0');
    expect(rowIds().length).toBeLessThan(100);
    expect(countText()).toContain('1,000 行');
  });

  it('arrow keys return to the clicked row even after it was dropped (maxBlocks), instead of jumping to the first visible row', async () => {
    const { source } = createSource();
    renderGrid({ ...source, blockSize: 10, maxBlocks: 3 });
    await loaded();
    fireEvent.mouseDown(document.querySelector<HTMLElement>(`tr[data-row-id="${idOf(5)}"] td[data-column-id="name"]`)!);
    expect(document.querySelector('.kz-grid-cell-active')?.closest('tr')?.dataset.rowId).toBe(idOf(5));
    await scrollTo(600 * 32);
    await waitFor(() => expect(rowIds()).toContain(idOf(600)));
    expect(rowIds()).not.toContain(idOf(5));
    fireEvent.keyDown(viewport(), { key: 'ArrowDown' });
    expect(viewport().scrollTop).toBeLessThan(10 * 32);
    await scrollTo(viewport().scrollTop);
    await waitFor(() => expect(document.querySelector('.kz-grid-cell-active')?.closest('tr')?.dataset.rowId).toBe(idOf(5)));
  });

  it("selectionMode: 'cell': Delete and paste do nothing on a range spanning unloaded rows (loaded rows alone are not changed)", async () => {
    const { source } = createSource();
    const onEditsChange = vi.fn();
    const cellOf = (i: number) => document.querySelector<HTMLElement>(`tr[data-row-id="${idOf(i)}"] td[data-column-id="name"]`)!;
    renderGrid({ ...source, blockSize: 10, maxBlocks: 10 }, { selectionMode: 'cell', onEditsChange, columns: columns.map(c => ({ ...c, editable: true, nullable: true })) });
    await loaded();
    fireEvent.mouseDown(cellOf(0));
    fireEvent.mouseUp(window);
    await scrollTo(600 * 32);
    await waitFor(() => expect(rowIds()).toContain(idOf(600)));
    fireEvent.mouseDown(cellOf(600), { shiftKey: true });
    fireEvent.mouseUp(window);
    expect(cellOf(600).className).toContain('kz-grid-cell-range');
    fireEvent.keyDown(viewport(), { key: 'Delete' });
    expect(onEditsChange).not.toHaveBeenCalled();
    // Paste behaves the same (one value into the range)
    fireEvent.paste(viewport(), { clipboardData: { getData: () => 'X' } });
    expect(onEditsChange).not.toHaveBeenCalled();
    // Pastes into a range of loaded rows only
    fireEvent.mouseDown(cellOf(600));
    fireEvent.mouseUp(window);
    fireEvent.paste(viewport(), { clipboardData: { getData: () => 'X\nY' } });
    expect(onEditsChange).toHaveBeenCalledTimes(1);
    expect(Object.keys(onEditsChange.mock.lastCall![0])).toEqual([idOf(600), idOf(601)]);
  });

  it('Undo: skips cells of rows no longer loaded; recreating the dataSource clears the history', async () => {
    const { source } = createSource();
    const onCellValueChange = vi.fn();
    const cellOf = (i: number) => document.querySelector<HTMLElement>(`tr[data-row-id="${idOf(i)}"] td[data-column-id="name"]`)!;
    const props = { selectionMode: 'cell' as const, onCellValueChange, columns: columns.map(c => ({ ...c, editable: true })) };
    const { rerender } = renderGrid({ ...source, blockSize: 10, maxBlocks: 4 }, props);
    await loaded();
    fireEvent.mouseDown(cellOf(0));
    fireEvent.mouseUp(window);
    fireEvent.paste(viewport(), { clipboardData: { getData: () => 'X' } });
    // Load another part so that r0's block is dropped
    await scrollTo(600 * 32);
    await waitFor(() => expect(rowIds()).toContain(idOf(600)));
    await scrollTo(800 * 32);
    await waitFor(() => expect(rowIds()).toContain(idOf(800)));
    fireEvent.mouseDown(cellOf(800));
    fireEvent.mouseUp(window);
    fireEvent.paste(viewport(), { clipboardData: { getData: () => 'Y' } });
    expect(onCellValueChange).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(viewport(), { key: 'z', ctrlKey: true });
    expect(onCellValueChange).toHaveBeenCalledTimes(3);
    expect(cellOf(800).textContent).toBe('name 800');
    fireEvent.keyDown(viewport(), { key: 'z', ctrlKey: true });
    expect(onCellValueChange).toHaveBeenCalledTimes(3);

    // After recreating the dataSource, nothing can be undone
    fireEvent.paste(viewport(), { clipboardData: { getData: () => 'Z' } });
    expect(onCellValueChange).toHaveBeenCalledTimes(4);
    const next = createSource().source;
    rerender(<KazamapGrid<Item> dataSource={{ ...next, blockSize: 10, maxBlocks: 4 }} getRowId={row => row.id} locale={GRID_LOCALE_JA} {...props} />);
    await waitFor(() => expect(cellOf(800)?.textContent).toBe('Z'));
    fireEvent.keyDown(viewport(), { key: 'z', ctrlKey: true });
    expect(onCellValueChange).toHaveBeenCalledTimes(4);
  });

  it("selectionMode: 'cell': keeps the range while the query stays the same even if the anchor row is unloaded (clears it when the query changes)", async () => {
    const { source } = createSource();
    const onCellRangeChange = vi.fn();
    const cellOf = (i: number) => document.querySelector<HTMLElement>(`tr[data-row-id="${idOf(i)}"] td[data-column-id="name"]`)!;
    renderGrid({ ...source, blockSize: 10, maxBlocks: 4 }, { selectionMode: 'cell', onCellRangeChange });
    await loaded();
    fireEvent.mouseDown(cellOf(0));
    fireEvent.mouseUp(window);
    await scrollTo(600 * 32);
    await waitFor(() => expect(rowIds()).toContain(idOf(600)));
    fireEvent.mouseDown(cellOf(600), { shiftKey: true });
    fireEvent.mouseUp(window);
    // Load another part so that the anchor (r0) block is dropped
    await scrollTo(800 * 32);
    await waitFor(() => expect(rowIds()).toContain(idOf(800)));
    await scrollTo(600 * 32);
    await waitFor(() => expect(rowIds()).toContain(idOf(600)));
    expect(cellOf(600).className).toContain('kz-grid-cell-range');
    expect(onCellRangeChange).not.toHaveBeenLastCalledWith(null);
    // After changing the sort, the anchor row's position is unknown, so there is no range
    fireEvent.click(screen.getByText('名前'));
    await waitFor(() => expect(onCellRangeChange).toHaveBeenLastCalledWith(null));
  });

  it('the row in onCellValueChange is the edited row, even when sorted', async () => {
    const { source } = createSource();
    const onCellValueChange = vi.fn();
    renderGrid(source, { onCellValueChange, columns: columns.map(c => ({ ...c, editable: true })), initialColumnState: { sorting: [{ id: 'name', desc: true }] } });
    await loaded();
    const target = document.querySelectorAll<HTMLElement>('tr[data-row-id]')[3];
    const rowId = target.dataset.rowId!;
    fireEvent.doubleClick(target.querySelector<HTMLElement>('td[data-column-id="name"]')!);
    const input = within(target.querySelector<HTMLElement>('td[data-column-id="name"]')!).getByRole('textbox');
    fireEvent.change(input, { target: { value: 'edited' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onCellValueChange).toHaveBeenCalledWith(expect.objectContaining({ rowId, newValue: 'edited', row: { id: rowId, name: `name ${rowId.slice(1)}` } }));
  });

  it('ARIA: aria-rowcount is -1 until the total count arrives, then includes the header rows; row indexes are positions in the whole set', async () => {
    const { source } = createSource();
    renderGrid(source);
    expect(viewport().getAttribute('aria-rowcount')).toBe('-1');
    await loaded();
    // 1 header row + filter row + 1000 rows
    expect(viewport().getAttribute('aria-rowcount')).toBe(String(TOTAL + 2));
    expect(document.querySelector(`tr[data-row-id="${idOf(0)}"]`)!.getAttribute('aria-rowindex')).toBe('3');
    await scrollTo(600 * 32);
    await waitFor(() => expect(rowIds()).toContain(idOf(600)));
    expect(document.querySelector(`tr[data-row-id="${idOf(600)}"]`)!.getAttribute('aria-rowindex')).toBe('603');
  });

  it('shows failed rows for a failed block and reports it to onError; retry reloads it', async () => {
    const { source, state } = createSource();
    state.failing = true;
    const onError = vi.fn();
    renderGrid(source, { onError });
    await waitFor(() => expect(errorRows().length).toBeGreaterThan(0));
    expect(rowIds()).toEqual([]);
    expect(document.querySelector('.kz-grid-row-skeleton')).toBeNull();
    expect(errorRows()[0].textContent).toContain(m.dataSource.loadFailed);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][1]).toMatchObject({ startRow: 0, endRow: 100 });

    state.failing = false;
    fireEvent.click(within(errorRows()[0]).getByText(m.dataSource.retry));
    await loaded();
    expect(errorRows()).toHaveLength(0);
  });

  it('apiRef.refresh also reloads failed blocks', async () => {
    const { source, state } = createSource();
    state.failing = true;
    const apiRef = { current: null as GridApi | null };
    renderGrid(source, { apiRef });
    await waitFor(() => expect(errorRows().length).toBeGreaterThan(0));
    state.failing = false;
    await act(() => apiRef.current!.refresh());
    expect(errorRows()).toHaveLength(0);
    expect(rowIds()[0]).toBe('r0');
  });

  it('does not leave skeleton rows when a block returns fewer rows than totalCount', async () => {
    // totalCount is 105, but the last block returns only 3 rows (out of sync after a server-side update)
    const source: GridDataSource<Item> = {
      getRows: async ({ startRow, endRow }) => {
        const end = Math.min(endRow, 103);
        return { rows: Array.from({ length: end - startRow }, (_, i) => ({ id: idOf(startRow + i), name: `name ${startRow + i}` })), totalCount: 105 };
      },
    };
    renderGrid(source);
    await loaded();
    await scrollTo(105 * 32);
    await waitFor(() => expect(rowIds()).toContain(idOf(102)));
    expect(document.querySelector('.kz-grid-row-skeleton')).toBeNull();
  });

  it('the header checkbox is disabled with 0 rows (no select-all)', async () => {
    const source: GridDataSource<Item> = { getRows: async () => ({ rows: [], totalCount: 0 }) };
    renderGrid(source, { rowSelection: 'multiple' });
    await waitFor(() => expect(countText()).toContain('0 行'));
    fireEvent.click(headerCheckbox());
    expect(headerCheckbox().checked).toBe(false);
    expect(headerCheckbox().indeterminate).toBe(false);
  });

  it('apiRef.scrollToIndex: scrolls to unloaded positions too (false outside the row count)', async () => {
    const { source } = createSource();
    const apiRef = { current: null as GridApi | null };
    renderGrid(source, { apiRef });
    await loaded();
    let ok = false;
    act(() => {
      ok = apiRef.current!.scrollToIndex(640, { align: 'start' });
    });
    expect(ok).toBe(true);
    expect(viewport().scrollTop).toBe(640 * 32);
    await scrollTo(viewport().scrollTop);
    await waitFor(() => expect(rowIds()).toContain('r640'));
    expect(apiRef.current!.scrollToIndex(TOTAL)).toBe(false);
    expect(apiRef.current!.scrollToIndex(-1)).toBe(false);
  });

  describe('locateRow', () => {
    it('scrolls to the getRowIndex position for unloaded rows (scrollToRow stays false)', async () => {
      const { source } = createSource();
      const apiRef = { current: null as GridApi | null };
      renderGrid(source, { apiRef });
      await loaded();
      expect(apiRef.current!.scrollToRow('r640')).toBe(false);

      let ok = false;
      await act(async () => {
        ok = await apiRef.current!.locateRow('r640', { align: 'start' });
      });
      expect(ok).toBe(true);
      expect(viewport().scrollTop).toBe(640 * 32);
      await scrollTo(viewport().scrollTop);
      await waitFor(() => expect(rowIds()).toContain('r640'));
    });

    it('focus: focuses the cell once the row arrives', async () => {
      const { source } = createSource();
      const apiRef = { current: null as GridApi | null };
      renderGrid(source, { apiRef });
      await loaded();
      await act(async () => {
        expect(await apiRef.current!.locateRow('r640', { focus: 'name' })).toBe(true);
      });
      expect(document.activeElement).toBe(viewport());
      await scrollTo(viewport().scrollTop);
      await waitFor(() => expect(document.querySelector('.kz-grid-cell-active')?.closest('tr')?.dataset.rowId).toBe('r640'));
      expect(document.querySelector<HTMLElement>('.kz-grid-cell-active')!.dataset.columnId).toBe('name');
    });

    it('focus: drops the pending focus for a block that failed to load (no focus jump when it is reloaded)', async () => {
      const { source, state } = createSource();
      source.getRowIndex = async rowId => Number(rowId.slice(1));
      const apiRef = { current: null as GridApi | null };
      renderGrid(source, { apiRef });
      await loaded();
      state.failing = true;
      await act(async () => {
        expect(await apiRef.current!.locateRow('r640', { focus: 'name' })).toBe(true);
      });
      await scrollTo(viewport().scrollTop);
      await waitFor(() => expect(errorRows().length).toBeGreaterThan(0));

      state.failing = false;
      await act(async () => {
        await apiRef.current!.refresh();
      });
      await waitFor(() => expect(rowIds()).toContain('r640'));
      expect(document.querySelector('.kz-grid-cell-active')).toBeNull();
    });

    it('resolves to false for rows not matching the query or without getRowIndex; rejects when getRowIndex fails', async () => {
      const { source, state } = createSource();
      const apiRef = { current: null as GridApi | null };
      const { rerender } = renderGrid(source, { apiRef });
      await loaded();
      expect(await apiRef.current!.locateRow('gone')).toBe(false);
      state.failing = true;
      await expect(apiRef.current!.locateRow('r640')).rejects.toThrow('failed');
      state.failing = false;

      const { getRowIndex: _, ...without } = source;
      rerender(<KazamapGrid<Item> columns={columns} dataSource={without} getRowId={row => row.id} locale={GRID_LOCALE_JA} apiRef={apiRef} />);
      expect(await apiRef.current!.locateRow('r640')).toBe(false);
      expect(viewport().scrollTop).toBe(0);
    });

    it('the previous locateRow resolves to false when the next one is called (its signal is aborted)', async () => {
      const { source } = createSource();
      const signals: AbortSignal[] = [];
      const resolvers: ((i: number) => void)[] = [];
      source.getRowIndex = (_id, { signal }) =>
        new Promise(resolve => {
          signals.push(signal);
          resolvers.push(resolve);
        });
      const apiRef = { current: null as GridApi | null };
      renderGrid(source, { apiRef });
      await loaded();
      const first = apiRef.current!.locateRow('r640', { align: 'start' });
      const second = apiRef.current!.locateRow('r300', { align: 'start' });
      expect(signals[0].aborted).toBe(true);
      resolvers[0](640);
      resolvers[1](300);
      await act(async () => {
        expect(await first).toBe(false);
        expect(await second).toBe(true);
      });
      expect(viewport().scrollTop).toBe(300 * 32);
    });
  });

  describe('selecting all rows matching the query', () => {
    const setup = async (props: Partial<KazamapGridProps<Item>> = {}) => {
      const { source } = createSource();
      const onSelectAllChange = vi.fn<(state: GridSelectAllState | null, query: GridQuery) => void>();
      const onSelectionChange = vi.fn();
      const view = renderGrid(source, { rowSelection: 'multiple', onSelectAllChange, onSelectionChange, ...props });
      await loaded();
      return { source, onSelectAllChange, onSelectionChange, ...view };
    };

    it('with unloaded rows inside a Shift range, toggles only the clicked row instead of selecting the loaded rows sparsely', async () => {
      const { onSelectionChange } = await setup();
      fireEvent.click(rowCheckbox('r2'));
      await scrollTo(600 * 32);
      await waitFor(() => expect(rowIds()).toContain(idOf(605)));
      fireEvent.click(rowCheckbox('r605'), { shiftKey: true });
      expect(onSelectionChange).toHaveBeenLastCalledWith(expect.anything(), ['r2', 'r605']);
    });

    it('selects all rows with the header checkbox and deselects with a row checkbox', async () => {
      const { onSelectAllChange, onSelectionChange } = await setup();
      expect(headerCheckbox().checked).toBe(false);
      expect(countText()).toContain('0 件選択');

      fireEvent.click(headerCheckbox());
      expect(onSelectAllChange).toHaveBeenLastCalledWith({ excludedIds: [] }, { filters: [], sorting: [] });
      // There was no selection by row id, so that is not reported
      expect(onSelectionChange).not.toHaveBeenCalled();
      expect(headerCheckbox().checked).toBe(true);
      expect(rowCheckbox('r0').checked).toBe(true);
      expect(countText()).toContain('1,000 件選択');

      fireEvent.click(rowCheckbox('r1'));
      expect(onSelectAllChange).toHaveBeenLastCalledWith({ excludedIds: ['r1'] }, expect.anything());
      expect(rowCheckbox('r1').checked).toBe(false);
      expect(headerCheckbox().checked).toBe(false);
      expect(headerCheckbox().indeterminate).toBe(true);
      expect(countText()).toContain('999 件選択');

      // Shift deselects / reselects a range (loaded rows)
      fireEvent.click(rowCheckbox('r4'), { shiftKey: true });
      expect(onSelectAllChange).toHaveBeenLastCalledWith({ excludedIds: ['r1', 'r2', 'r3', 'r4'] }, expect.anything());
      fireEvent.click(rowCheckbox('r1'));
      fireEvent.click(rowCheckbox('r4'), { shiftKey: true });
      expect(onSelectAllChange).toHaveBeenLastCalledWith({ excludedIds: [] }, expect.anything());

      // Clicking while all are selected deselects all
      fireEvent.click(headerCheckbox());
      expect(onSelectAllChange).toHaveBeenLastCalledWith(null, expect.anything());
      expect(rowCheckbox('r0').checked).toBe(false);
      expect(countText()).toContain('0 件選択');
      expect(onSelectionChange).not.toHaveBeenCalled();
    });

    it('clicking the header selects all again when some rows are deselected', async () => {
      const { onSelectAllChange } = await setup();
      fireEvent.click(headerCheckbox());
      fireEvent.click(rowCheckbox('r1'));
      fireEvent.click(headerCheckbox());
      expect(onSelectAllChange).toHaveBeenLastCalledWith({ excludedIds: [] }, expect.anything());
      expect(rowCheckbox('r1').checked).toBe(true);
    });

    it('clears the selection by row id when entering select-all', async () => {
      const { onSelectAllChange, onSelectionChange } = await setup();
      fireEvent.click(rowCheckbox('r2'));
      expect(onSelectionChange).toHaveBeenLastCalledWith([{ id: 'r2', name: 'name 2' }], ['r2']);
      expect(headerCheckbox().indeterminate).toBe(true);
      expect(onSelectAllChange).not.toHaveBeenCalled();

      fireEvent.click(headerCheckbox());
      expect(onSelectionChange).toHaveBeenLastCalledWith([], []);
      expect(onSelectAllChange).toHaveBeenLastCalledWith({ excludedIds: [] }, expect.anything());
      // Deselecting does not restore the previous selection by row id
      fireEvent.click(headerCheckbox());
      expect(rowCheckbox('r2').checked).toBe(false);
    });

    it('clears select-all when the filter changes (not when sorting)', async () => {
      const { onSelectAllChange } = await setup();
      fireEvent.click(headerCheckbox());
      fireEvent.click(document.querySelector<HTMLElement>('thead th[data-column-id="name"]')!);
      await loaded();
      expect(headerCheckbox().checked).toBe(true);
      expect(onSelectAllChange).toHaveBeenCalledTimes(1);

      const input = within(document.querySelector<HTMLElement>('thead')!).getByPlaceholderText(m.filter.text);
      fireEvent.change(input, { target: { value: 'x' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      await waitFor(() => expect(onSelectAllChange).toHaveBeenLastCalledWith(null, expect.objectContaining({ filters: [{ id: 'name', value: 'x' }] })));
      expect(headerCheckbox().checked).toBe(false);
    });

    it('controlled: renders according to selectAll; changing it is up to the caller', async () => {
      const { onSelectAllChange, rerender, source } = await setup({ selectAll: { excludedIds: ['r0'] } });
      expect(rowCheckbox('r0').checked).toBe(false);
      expect(rowCheckbox('r1').checked).toBe(true);
      expect(countText()).toContain('999 件選択');
      fireEvent.click(rowCheckbox('r0'));
      expect(onSelectAllChange).toHaveBeenLastCalledWith({ excludedIds: [] }, expect.anything());
      // Unchanged until the passed value changes
      expect(rowCheckbox('r0').checked).toBe(false);

      // Cleared when a selection by row id comes in from outside during select-all
      rerender(
        <KazamapGrid<Item>
          columns={columns}
          dataSource={source}
          getRowId={row => row.id}
          locale={GRID_LOCALE_JA}
          rowSelection="multiple"
          selectAll={{ excludedIds: ['r0'] }}
          onSelectAllChange={onSelectAllChange}
          selectedRowIds={['r5']}
        />,
      );
      expect(onSelectAllChange).toHaveBeenLastCalledWith(null, expect.anything());
    });
  });
});
