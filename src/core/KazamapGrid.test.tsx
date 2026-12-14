// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode, useState } from 'react';
import type { Table } from '@tanstack/react-table';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CellEditorProps, EditBuffer, GridApi, KazamapColumnDef, KazamapGridPlugin, KazamapGridProps } from '../types';
import { KazamapGrid } from './KazamapGrid';
import { GRID_LOCALE_JA, createGridLocale } from './locales';

// Visuals and scrolling cannot be checked in jsdom (zero height). Virtualization is off, so all rows are rendered

interface Shelter {
  id: string;
  name: string | null;
  ward: string;
  capacity: number;
  open: boolean | null;
}

const data: Shelter[] = [
  { id: 's1', name: '代々木公園', ward: '渋谷区', capacity: 300, open: true },
  { id: 's2', name: '新宿中央公園', ward: '新宿区', capacity: 500, open: false },
  { id: 's3', name: '芝公園', ward: '港区', capacity: 120, open: null },
  { id: 's4', name: '区民センター', ward: '渋谷区', capacity: 80, open: true },
];

const columns: KazamapColumnDef<Shelter>[] = [
  { accessorKey: 'id', header: 'ID', dataType: 'string', floatingFilter: false },
  { accessorKey: 'name', header: '施設名', dataType: 'string', editable: true, nullable: true, floatingFilter: { operator: 'contains' } },
  { accessorKey: 'ward', header: '区', dataType: 'badge', options: ['渋谷区', '新宿区', '港区'] },
  { accessorKey: 'capacity', header: '定員', dataType: 'number', editable: true },
  { accessorKey: 'open', header: '開設', dataType: 'boolean', editable: true, nullable: true },
];

const renderGrid = (props: Partial<KazamapGridProps<Shelter>> = {}) =>
  render(<KazamapGrid<Shelter> columns={columns} data={data} getRowId={row => row.id} virtualized={false} locale={GRID_LOCALE_JA} {...(props as object)} />);

const viewport = () => document.querySelector<HTMLElement>('.kz-grid-scroll-viewport')!;
const rowIds = () => [...document.querySelectorAll<HTMLElement>('tr[data-row-id]')].map(tr => tr.dataset.rowId);
const cell = (rowId: string, columnId: string) => document.querySelector<HTMLElement>(`tr[data-row-id="${rowId}"] td[data-column-id="${columnId}"]`)!;
const header = (columnId: string) => document.querySelector<HTMLElement>(`thead th[data-column-id="${columnId}"]`)!;
const activeCell = () => {
  const td = document.querySelector<HTMLElement>('.kz-grid-cell-active');
  return td ? `${td.closest('tr')!.dataset.rowId}:${td.dataset.columnId}` : null;
};
const key = (k: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(viewport(), { key: k, ...init });

afterEach(cleanup);

describe('KazamapGrid', () => {
  it('apiRef.setQuery replaces filters / sorting from outside (an omitted side stays as is)', () => {
    const apiRef = { current: null as GridApi | null };
    const onQueryChange = vi.fn();
    renderGrid({ apiRef, onQueryChange });
    act(() => apiRef.current!.setQuery({ sorting: [{ id: 'capacity', desc: true }] }));
    expect(rowIds()).toEqual(['s2', 's1', 's3', 's4']);
    act(() => apiRef.current!.setQuery({ filters: [{ id: 'name', value: '公園' }] }));
    expect(rowIds()).toEqual(['s2', 's1', 's3']);
    // Also shown in the floating filter input
    expect((document.querySelector('.kz-grid-floating-filter-row input[type="text"]') as HTMLInputElement).value).toBe('公園');
    expect(onQueryChange).toHaveBeenLastCalledWith({ filters: [{ id: 'name', value: '公園' }], sorting: [{ id: 'capacity', desc: true }] });
    act(() => apiRef.current!.setQuery({ filters: [] }));
    expect(rowIds()).toEqual(['s2', 's1', 's3', 's4']);
  });

  it('adds the getRowClassName class names to rows', () => {
    renderGrid({ getRowClassName: (row, rowId) => (row.ward === '渋谷区' ? `shibuya ${rowId}` : undefined) });
    const tr = (id: string) => document.querySelector<HTMLElement>(`tr[data-row-id="${id}"]`)!;
    expect(tr('s1').classList.contains('shibuya')).toBe(true);
    expect(tr('s1').classList.contains('s1')).toBe(true);
    expect(tr('s2').classList.contains('shibuya')).toBe(false);
    expect(tr('s2').classList.contains('kz-grid-row')).toBe(true);
  });

  it('shows the reason for empty data and for all columns hidden (all hidden can be undone with "show all columns")', () => {
    renderGrid({ data: [] });
    expect(screen.getByRole('status').textContent).toBe('データがありません');
    cleanup();
    renderGrid({ initialColumnState: { visibility: Object.fromEntries(columns.map(c => [(c as { accessorKey: string }).accessorKey, false])) } });
    expect(screen.getByRole('status').textContent).toContain('表示する列がありません');
    fireEvent.click(screen.getByRole('button', { name: 'すべての列を表示' }));
    expect(screen.queryByText('表示する列がありません')).toBeNull();
    // Even if only the selection column (cannot be hidden) remains, it counts as zero columns and shows the reason. The reason is shown outside the grid (the scroll container)
    cleanup();
    renderGrid({ rowSelection: 'multiple', initialColumnState: { visibility: Object.fromEntries(columns.map(c => [(c as { accessorKey: string }).accessorKey, false])) } });
    expect(screen.getByRole('status').textContent).toContain('表示する列がありません');
    expect(viewport().contains(screen.getByRole('button', { name: 'すべての列を表示' }))).toBe(false);
    expect(viewport().querySelector('[role="status"]')).toBeNull();
  });

  it('renders the header and rows', () => {
    renderGrid();
    expect(header('name').textContent).toContain('施設名');
    expect(rowIds()).toEqual(['s1', 's2', 's3', 's4']);
    expect(cell('s1', 'name').textContent).toBe('代々木公園');
    expect(cell('s3', 'open').textContent).toContain('NULL');
    expect(document.querySelector('.kz-grid-toolbar-count')!.textContent).toContain('4 / 4 行');
  });

  it('filters with the text floating filter (after the debounce)', async () => {
    renderGrid();
    const input = within(document.querySelector<HTMLElement>('thead')!).getByPlaceholderText(GRID_LOCALE_JA.messages.filter.text);
    fireEvent.change(input, { target: { value: '公園' } });
    // Not filtered immediately
    expect(rowIds()).toHaveLength(4);
    await waitFor(() => expect(rowIds()).toEqual(['s1', 's2', 's3']));
    expect(document.querySelector('.kz-grid-toolbar-count')!.textContent).toContain('3 / 4 行');

    // Enter applies without waiting
    fireEvent.change(input, { target: { value: '新宿' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(rowIds()).toEqual(['s2']);
  });

  it('reads filters, sorting and visibility from initialColumnState (drops columns not in the column definitions)', () => {
    renderGrid({
      initialColumnState: {
        filters: [
          { id: 'ward', value: '渋谷区' },
          { id: 'gone', value: 'x' },
        ],
        sorting: [{ id: 'capacity', desc: false }],
        visibility: { id: false },
      },
    });
    expect(rowIds()).toEqual(['s4', 's1']);
    expect(header('id')).toBeNull();
  });

  it('sorts by clicking the header (asc -> desc -> none)', () => {
    renderGrid();
    fireEvent.click(header('capacity'));
    const asc = rowIds();
    fireEvent.click(header('capacity'));
    const desc = rowIds();
    fireEvent.click(header('capacity'));
    expect(new Set([asc.join(), desc.join()])).toEqual(new Set(['s4,s3,s1,s2', 's2,s1,s3,s4']));
    expect(rowIds()).toEqual(['s1', 's2', 's3', 's4']);
  });

  it('headerSubLabel: shown below the header, clicking copies it to the clipboard (does not change sorting; the column name stays the header)', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderGrid({ columns: columns.map(col => (col === columns[1] ? { ...col, headerSubLabel: 'shelter_name' } : col)) });
    const subLabel = screen.getByText('shelter_name');
    const th = subLabel.closest('th')!;
    expect(within(th).getByText('施設名')).toBeTruthy();
    // The header name has a title (readable on hover when truncated with an ellipsis)
    expect(within(th).getByText('施設名').getAttribute('title')).toBe('施設名');
    fireEvent.click(subLabel);
    expect(writeText).toHaveBeenLastCalledWith('shelter_name');
    expect(th.getAttribute('aria-sort')).toBe('none');
    await waitFor(() => expect(subLabel.className).toContain('kz-grid-th-sublabel-copied'));
    expect(screen.getByLabelText('施設名 の絞り込み')).toBeTruthy();
    delete (navigator as { clipboard?: unknown }).clipboard;
  });

  it('onHeaderClick: clicking the header fires the event instead of sorting; sorting is only via the indicator. Returning true marks the name', async () => {
    const onHeaderClick = vi.fn(() => true);
    renderGrid({ onHeaderClick });
    fireEvent.click(within(header('capacity')).getByText('定員'));
    expect(onHeaderClick).toHaveBeenLastCalledWith('capacity', expect.anything());
    expect(rowIds()).toEqual(['s1', 's2', 's3', 's4']);
    expect(header('capacity').getAttribute('aria-sort')).toBe('none');
    await waitFor(() => expect(within(header('capacity')).getByText('定員').className).toContain('kz-grid-th-label-done'));

    const sort = header('capacity').querySelector<HTMLElement>('.kz-grid-th-sort')!;
    expect(sort.className).toContain('kz-grid-th-sort-button');
    fireEvent.click(sort);
    expect(onHeaderClick).toHaveBeenCalledTimes(1);
    expect(header('capacity').getAttribute('aria-sort')).not.toBe('none');
  });

  it('double-click edits and Enter commits (goes into the pending edits and marks the cell as unsaved)', () => {
    const onEditsChange = vi.fn();
    const onCellValueChange = vi.fn();
    renderGrid({ onEditsChange, onCellValueChange });
    fireEvent.doubleClick(cell('s1', 'name'));
    const input = within(cell('s1', 'name')).getByRole('textbox');
    fireEvent.change(input, { target: { value: '代々木公園 防災広場' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onEditsChange).toHaveBeenCalledWith({ s1: { name: { value: '代々木公園 防災広場', original: '代々木公園' } } });
    expect(onCellValueChange).toHaveBeenCalledWith(
      expect.objectContaining({ rowId: 's1', columnId: 'name', oldValue: '代々木公園', newValue: '代々木公園 防災広場', row: data[0] }),
    );
    expect(cell('s1', 'name').textContent).toBe('代々木公園 防災広場');
    expect(cell('s1', 'name').className).toContain('kz-grid-cell-dirty');
  });

  it('the row in onCellValueChange is the edited row, even when sorted', () => {
    const onCellValueChange = vi.fn();
    renderGrid({ onCellValueChange, initialColumnState: { sorting: [{ id: 'capacity', desc: false }] } });
    expect(rowIds()).toEqual(['s4', 's3', 's1', 's2']);
    fireEvent.doubleClick(cell('s3', 'name'));
    const input = within(cell('s3', 'name')).getByRole('textbox');
    fireEvent.change(input, { target: { value: '芝公園 北' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onCellValueChange).toHaveBeenCalledWith(expect.objectContaining({ rowId: 's3', oldValue: '芝公園', newValue: '芝公園 北', row: data[2] }));
  });

  it('the cell being edited sits below pinned columns (z-index 2) when unpinned and above them when pinned', () => {
    renderGrid({ columns: columns.map(c => ('accessorKey' in c && c.accessorKey === 'capacity' ? { ...c, pinned: 'left' as const } : c)) });
    fireEvent.doubleClick(cell('s1', 'name'));
    expect(cell('s1', 'name').style.zIndex).toBe('1');
    fireEvent.keyDown(within(cell('s1', 'name')).getByRole('textbox'), { key: 'Escape' });
    fireEvent.doubleClick(cell('s1', 'capacity'));
    expect(cell('s1', 'capacity').style.zIndex).toBe('4');
  });

  it('Esc does not commit. An invalid value does not close even on Enter; Esc discards it', () => {
    const onEditsChange = vi.fn();
    renderGrid({ onEditsChange });
    fireEvent.doubleClick(cell('s1', 'name'));
    fireEvent.change(within(cell('s1', 'name')).getByRole('textbox'), { target: { value: 'x' } });
    fireEvent.keyDown(within(cell('s1', 'name')).getByRole('textbox'), { key: 'Escape' });
    expect(within(cell('s1', 'name')).queryByRole('textbox')).toBeNull();

    fireEvent.doubleClick(cell('s1', 'capacity'));
    const input = within(cell('s1', 'capacity')).getByRole('textbox');
    fireEvent.change(input, { target: { value: 'たくさん' } });
    expect(input.className).toContain('kz-grid-cell-editor-invalid');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(within(cell('s1', 'capacity')).getByRole('textbox')).toBe(input);
    expect(within(cell('s1', 'capacity')).getByRole('alert').textContent).toContain('数値で入力してください');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(within(cell('s1', 'capacity')).queryByRole('textbox')).toBeNull();
    expect(cell('s1', 'capacity').textContent).toContain('300');
    expect(onEditsChange).not.toHaveBeenCalled();
  });

  it('blurring with an invalid value does not close, shows a red border and the reason; fixing it and blurring commits', () => {
    const onEditsChange = vi.fn();
    renderGrid({ onEditsChange });
    fireEvent.doubleClick(cell('s1', 'capacity'));
    const input = within(cell('s1', 'capacity')).getByRole('textbox');
    fireEvent.change(input, { target: { value: 'たくさん' } });
    fireEvent.blur(input);
    expect(within(cell('s1', 'capacity')).getByRole('textbox')).toBe(input);
    expect(input.className).toContain('kz-grid-cell-editor-invalid');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(within(cell('s1', 'capacity')).getByRole('alert').textContent).toContain('数値で入力してください');
    expect(onEditsChange).not.toHaveBeenCalled();

    // Correctable input (full-width digits, comma separators) is normalized and committed on blur
    fireEvent.change(input, { target: { value: '１，２００' } });
    fireEvent.blur(input);
    expect(within(cell('s1', 'capacity')).queryByRole('textbox')).toBeNull();
    expect(onEditsChange).toHaveBeenCalledWith({ s1: { capacity: { value: 1200, original: 300 } } });
  });

  it('an editor left open with an invalid value does not close when another cell is clicked', () => {
    renderGrid();
    fireEvent.doubleClick(cell('s1', 'capacity'));
    const input = within(cell('s1', 'capacity')).getByRole('textbox');
    fireEvent.change(input, { target: { value: 'abc' } });
    fireEvent.mouseDown(cell('s2', 'capacity'));
    fireEvent.blur(input);
    fireEvent.click(cell('s2', 'capacity'));
    expect(within(cell('s1', 'capacity')).getByRole('textbox')).toBe(input);
  });

  it('an editor left open with an invalid value is not discarded by editing another cell or by keys (toggling another cell is allowed); the discard button closes it', () => {
    const onEditsChange = vi.fn();
    renderGrid({ onEditsChange });
    fireEvent.doubleClick(cell('s1', 'capacity'));
    const input = within(cell('s1', 'capacity')).getByRole('textbox');
    fireEvent.change(input, { target: { value: 'abc' } });
    fireEvent.mouseDown(cell('s2', 'name'));
    fireEvent.blur(input);
    // Double-clicking another cell does not switch; focus goes back to the open editor
    fireEvent.doubleClick(cell('s2', 'name'));
    expect(within(cell('s2', 'name')).queryByRole('textbox')).toBeNull();
    expect(within(cell('s1', 'capacity')).getByRole('textbox')).toBe(input);
    expect(document.activeElement).toBe(input);
    // Keys on the grid container (Delete clearing s2's name, Enter starting an edit) have no effect either
    key('Delete');
    key('Enter');
    expect(onEditsChange).not.toHaveBeenCalled();
    expect(within(cell('s1', 'capacity')).getByRole('textbox')).toBe(input);
    // Toggling a boolean in another cell is allowed and the editor stays open
    fireEvent.click(within(cell('s2', 'open')).getByRole('checkbox'));
    expect(onEditsChange).toHaveBeenLastCalledWith({ s2: { open: { value: null, original: false } } });
    expect(within(cell('s1', 'capacity')).getByRole('textbox')).toBe(input);
    // Close with the discard button (for devices without Esc)
    fireEvent.click(within(cell('s1', 'capacity')).getByRole('button', { name: '破棄' }));
    expect(within(cell('s1', 'capacity')).queryByRole('textbox')).toBeNull();
    expect(onEditsChange).toHaveBeenCalledTimes(1);
  });

  it("an editorPlacement: 'grid' editor stays open when its row disappears and commits to the row it was opened on; grid keys have no effect while it is open", () => {
    const GridEditor = ({ onCommit }: CellEditorProps<unknown>) => (
      <button type="button" className="test-grid-editor" onClick={() => onCommit('書き換え')}>
        apply
      </button>
    );
    const plugin: KazamapGridPlugin = { name: 'grid-editor', dataTypes: ['custom'], editor: GridEditor, editorPlacement: 'grid' };
    const gridColumns = columns.map(c => ((c as { accessorKey: string }).accessorKey === 'name' ? { ...c, dataType: 'custom' } : c));
    const onEditsChange = vi.fn();
    const grid = (rows: Shelter[]) => (
      <KazamapGrid<Shelter>
        columns={gridColumns}
        data={rows}
        plugins={[plugin]}
        getRowId={row => row.id}
        virtualized={false}
        locale={GRID_LOCALE_JA}
        onEditsChange={onEditsChange}
      />
    );
    const { rerender } = render(grid(data));
    fireEvent.mouseDown(cell('s1', 'name'));
    key('Enter');
    expect(document.querySelector('.test-grid-editor')).not.toBeNull();
    // Even with focus left on the container, Delete does not clear the cell behind
    key('Delete');
    expect(onEditsChange).not.toHaveBeenCalled();

    rerender(grid(data.filter(r => r.id !== 's1')));
    expect(rowIds()).toEqual(['s2', 's3', 's4']);
    fireEvent.click(document.querySelector('.test-grid-editor')!);
    expect(document.querySelector('.test-grid-editor')).toBeNull();
    expect(onEditsChange).toHaveBeenCalledWith({ s1: { name: { value: '書き換え', original: '代々木公園' } } });
  });

  it('TagEditor: blurring with invalid input keeps the committed tags, keeps the input and shows the reason', () => {
    interface Item {
      id: string;
      tags: string[];
    }
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      },
    );
    const onEditsChange = vi.fn();
    render(
      <KazamapGrid<Item>
        columns={[
          { accessorKey: 'id', header: 'ID', dataType: 'string' },
          { accessorKey: 'tags', header: 'タグ', dataType: 'list', editable: true, options: ['a', 'b', 'c'], disableFree: true },
        ]}
        data={[{ id: 'r1', tags: ['a'] }]}
        getRowId={row => row.id}
        virtualized={false}
        locale={GRID_LOCALE_JA}
        onEditsChange={onEditsChange}
      />,
    );
    fireEvent.doubleClick(document.querySelector('tr[data-row-id="r1"] td[data-column-id="tags"]')!);
    const editor = document.querySelector<HTMLElement>('.kz-grid-tag-editor')!;
    const input = within(editor).getByRole('textbox');
    fireEvent.change(input, { target: { value: 'zzz' } });
    fireEvent.blur(input);
    expect(document.querySelector('.kz-grid-tag-editor')).toBe(editor);
    expect((input as HTMLInputElement).value).toBe('zzz');
    expect(editor.className).toContain('kz-grid-tag-editor-invalid');
    expect(within(editor).getByRole('alert').textContent).toContain('一覧に無いタグです');
    expect(within(editor).getByText('a')).toBeTruthy();
    expect(onEditsChange).not.toHaveBeenCalled();

    // Fix the input and press Enter (candidate b) -> blur commits it along with the committed tags
    fireEvent.change(input, { target: { value: 'b' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.blur(input);
    expect(document.querySelector('.kz-grid-tag-editor')).toBeNull();
    expect(onEditsChange).toHaveBeenCalledWith({ r1: { tags: { value: ['a', 'b'], original: ['a'] } } });
    vi.unstubAllGlobals();
  });

  it('while editing, the original content is put in a clipping box (td is overflow: visible, so it does not spill into the right column); restored on close', () => {
    renderGrid();
    expect(cell('s1', 'name').querySelector('.kz-grid-td-content')).toBeNull();
    fireEvent.doubleClick(cell('s1', 'name'));
    expect(cell('s1', 'name').style.overflow).toBe('visible');
    expect(cell('s1', 'name').querySelector('.kz-grid-td-content')?.textContent).toBe('代々木公園');
    fireEvent.keyDown(within(cell('s1', 'name')).getByRole('textbox'), { key: 'Escape' });
    expect(cell('s1', 'name').querySelector('.kz-grid-td-content')).toBeNull();
    expect(cell('s1', 'name').textContent).toBe('代々木公園');
  });

  it('the editor box keeps a usable width in narrow columns and shifts left by the amount past the right edge of the table viewport', () => {
    renderGrid();
    // jsdom has no layout, so the positions of the viewport (right edge 300) and the box (200-320) are stubbed
    const rect = (left: number, width: number) => ({ left, right: left + width, top: 0, bottom: 32, width, height: 32, x: left, y: 0, toJSON: () => ({}) });
    vi.spyOn(viewport(), 'getBoundingClientRect').mockReturnValue(rect(0, 300));
    vi.spyOn(viewport(), 'clientWidth', 'get').mockReturnValue(300);
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect(200, 120));
    fireEvent.doubleClick(cell('s1', 'name'));
    const box = cell('s1', 'name').querySelector<HTMLElement>('.kz-grid-cell-editor-box')!;
    expect(box.style.minWidth).toBe('120px');
    expect(box.style.left).toBe('-20px');
    expect(box.style.width).toBe('120px');
    spy.mockRestore();
  });

  it('enableNullButton: false: no NULL button; only Enter on an empty NULL cell gives an empty string', () => {
    const onEditsChange = vi.fn();
    const cols = columns.map(c => ((c as { accessorKey?: string }).accessorKey === 'name' ? { ...c, enableNullButton: false } : c));
    renderGrid({ columns: cols, onEditsChange, data: data.map(d => (d.id === 's3' ? { ...d, name: null } : d)) as Shelter[] });
    // Cell with a value: no button; clearing it and pressing Enter gives NULL
    fireEvent.doubleClick(cell('s1', 'name'));
    expect(cell('s1', 'name').querySelector('.kz-grid-cell-editor-null')).toBeNull();
    const input = within(cell('s1', 'name')).getByRole('textbox');
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onEditsChange).toHaveBeenLastCalledWith({ s1: { name: { value: null, original: '代々木公園' } } });
    // NULL cell: losing focus alone does nothing
    fireEvent.doubleClick(cell('s3', 'name'));
    fireEvent.blur(within(cell('s3', 'name')).getByRole('textbox'));
    expect(onEditsChange).toHaveBeenCalledTimes(1);
    // NULL cell: Enter with nothing typed gives an empty string
    fireEvent.doubleClick(cell('s3', 'name'));
    fireEvent.keyDown(within(cell('s3', 'name')).getByRole('textbox'), { key: 'Enter' });
    expect(onEditsChange).toHaveBeenLastCalledWith(expect.objectContaining({ s3: { name: { value: '', original: null } } }));
  });

  it('double-clicking a non-editable column does not open an editor', () => {
    renderGrid();
    fireEvent.doubleClick(cell('s1', 'id'));
    expect(within(cell('s1', 'id')).queryByRole('textbox')).toBeNull();
  });

  it('passing edits makes it controlled (renders the passed edits on top and keeps none itself)', () => {
    const onEditsChange = vi.fn();
    renderGrid({ edits: { s2: { capacity: { value: 999, original: 500 } } }, onEditsChange });
    expect(cell('s2', 'capacity').textContent).toContain('999');
    expect(cell('s2', 'capacity').className).toContain('kz-grid-cell-dirty');

    fireEvent.doubleClick(cell('s2', 'capacity'));
    const input = within(cell('s2', 'capacity')).getByRole('textbox');
    fireEvent.change(input, { target: { value: '500' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    // Back to the original value, so the edit is removed. The passed edits are unchanged, so it still shows 999
    expect(onEditsChange).toHaveBeenCalledWith({});
    expect(cell('s2', 'capacity').textContent).toContain('999');
  });

  it('rowSelection: multiple: select with checkboxes, Shift+click for a range, the header for all rows', () => {
    const onSelectionChange = vi.fn();
    renderGrid({ rowSelection: 'multiple', onSelectionChange });
    const boxes = () => screen.getAllByLabelText(GRID_LOCALE_JA.messages.selection.selectRow);
    fireEvent.click(boxes()[0]);
    expect(onSelectionChange).toHaveBeenLastCalledWith([data[0]], ['s1']);
    fireEvent.click(boxes()[2], { shiftKey: true });
    expect(onSelectionChange).toHaveBeenLastCalledWith([data[0], data[1], data[2]], ['s1', 's2', 's3']);
    expect(document.querySelectorAll('.kz-grid-row-selected')).toHaveLength(3);

    fireEvent.click(screen.getByLabelText(GRID_LOCALE_JA.messages.selection.selectAll));
    expect(onSelectionChange).toHaveBeenLastCalledWith(data, ['s1', 's2', 's3', 's4']);
    fireEvent.click(screen.getByLabelText(GRID_LOCALE_JA.messages.selection.selectAll));
    expect(onSelectionChange).toHaveBeenLastCalledWith([], []);
  });

  it('rowSelection: multiple: dragging a pressed checkbox over other rows selects a range (moving back restores their previous state)', () => {
    const onSelectionChange = vi.fn();
    renderGrid({ rowSelection: 'multiple', onSelectionChange });
    const boxes = () => screen.getAllByLabelText(GRID_LOCALE_JA.messages.selection.selectRow);
    fireEvent.mouseDown(boxes()[0]);
    fireEvent.mouseMove(cell('s3', 'name'));
    expect(onSelectionChange).toHaveBeenLastCalledWith([data[0], data[1], data[2]], ['s1', 's2', 's3']);
    expect(document.querySelector('.kz-grid-drag-selecting')).not.toBeNull();
    fireEvent.mouseMove(cell('s2', 'id'));
    expect(onSelectionChange).toHaveBeenLastCalledWith([data[0], data[1]], ['s1', 's2']);
    fireEvent.mouseUp(cell('s2', 'id'));
    expect(document.querySelector('.kz-grid-drag-selecting')).toBeNull();
    // Moving after release changes nothing
    onSelectionChange.mockClear();
    fireEvent.mouseMove(cell('s4', 'id'));
    expect(onSelectionChange).not.toHaveBeenCalled();

    // Starting from a selected row deselects (same state as the pressed row)
    fireEvent.mouseDown(boxes()[1]);
    fireEvent.mouseMove(cell('s1', 'id'));
    expect(onSelectionChange).toHaveBeenLastCalledWith([], []);
    // Releasing back on the pressed row does not toggle it again with that click (stays as the previous state with only the pressed row deselected)
    fireEvent.mouseMove(boxes()[1]);
    expect(onSelectionChange).toHaveBeenLastCalledWith([data[0]], ['s1']);
    fireEvent.mouseUp(boxes()[1]);
    fireEvent.click(boxes()[1]);
    expect(onSelectionChange).toHaveBeenLastCalledWith([data[0]], ['s1']);

    // Releasing without moving is a normal click
    fireEvent.mouseDown(boxes()[3]);
    fireEvent.mouseUp(boxes()[3]);
    fireEvent.click(boxes()[3]);
    expect(onSelectionChange).toHaveBeenLastCalledWith([data[0], data[3]], ['s1', 's4']);
  });

  it('the header checkbox state depends on how many current rows are selected (ids not in data are not counted)', () => {
    const headerBox = () => screen.getByLabelText<HTMLInputElement>(GRID_LOCALE_JA.messages.selection.selectAll);
    const state = () => [headerBox().checked, headerBox().indeterminate];
    const { rerender } = renderGrid({ rowSelection: 'multiple', selectedRowIds: ['gone'] });
    const select = (ids: string[]) =>
      rerender(
        <KazamapGrid<Shelter> columns={columns} data={data} getRowId={row => row.id} virtualized={false} locale={GRID_LOCALE_JA} rowSelection="multiple" selectedRowIds={ids} />,
      );
    expect(state()).toEqual([false, false]);
    select(['s1', 'gone']);
    expect(state()).toEqual([false, true]);
    select(['s1', 's2', 's3', 's4', 'gone']);
    expect(state()).toEqual([true, false]);
  });

  it('rowSelection: single: row click selects, selecting another row replaces it', () => {
    const onSelectionChange = vi.fn();
    renderGrid({ rowSelection: 'single', onSelectionChange });
    fireEvent.click(cell('s2', 'id'));
    expect(onSelectionChange).toHaveBeenLastCalledWith([data[1]], ['s2']);
    fireEvent.click(cell('s3', 'id'));
    expect(onSelectionChange).toHaveBeenLastCalledWith([data[2]], ['s3']);
    expect(document.querySelectorAll('.kz-grid-row-selected')).toHaveLength(1);
  });

  it('selectOnRowClick: row click selects / deselects even in multiple (Shift for a range). By default row click does not select', () => {
    const onSelectionChange = vi.fn();
    const { rerender } = renderGrid({ rowSelection: 'multiple', onSelectionChange });
    fireEvent.click(cell('s1', 'id'));
    expect(onSelectionChange).not.toHaveBeenCalled();

    rerender(
      <KazamapGrid<Shelter>
        columns={columns}
        data={data}
        getRowId={row => row.id}
        virtualized={false}
        locale={GRID_LOCALE_JA}
        rowSelection="multiple"
        selectOnRowClick
        onSelectionChange={onSelectionChange}
      />,
    );
    fireEvent.click(cell('s1', 'id'));
    expect(onSelectionChange).toHaveBeenLastCalledWith([data[0]], ['s1']);
    fireEvent.click(cell('s3', 'name'), { shiftKey: true });
    expect(onSelectionChange).toHaveBeenLastCalledWith([data[0], data[1], data[2]], ['s1', 's2', 's3']);
    fireEvent.click(cell('s2', 'id'));
    expect(onSelectionChange).toHaveBeenLastCalledWith([data[0], data[2]], ['s1', 's3']);
    // Checkboxes work as before (not toggled twice together with the row click)
    fireEvent.click(screen.getAllByLabelText(GRID_LOCALE_JA.messages.selection.selectRow)[3]);
    expect(onSelectionChange).toHaveBeenLastCalledWith([data[0], data[2], data[3]], ['s1', 's3', 's4']);
    // The second click of a double-click changes nothing
    onSelectionChange.mockClear();
    fireEvent.click(cell('s2', 'id'), { detail: 2 });
    expect(onSelectionChange).not.toHaveBeenCalled();
  });

  it('passing selectedRowIds makes it controlled (ids not in data are ignored)', () => {
    renderGrid({ rowSelection: 'multiple', selectedRowIds: ['s2', 'gone'] });
    expect([...document.querySelectorAll<HTMLElement>('.kz-grid-row-selected')].map(tr => tr.dataset.rowId)).toEqual(['s2']);
  });

  describe('keyboard', () => {
    it('clicking a cell focuses it; arrows, Home / End and Mod+End move it (stopping at the edges)', () => {
      renderGrid();
      fireEvent.mouseDown(cell('s1', 'name'));
      expect(activeCell()).toBe('s1:name');
      key('ArrowDown');
      expect(activeCell()).toBe('s2:name');
      key('ArrowRight');
      expect(activeCell()).toBe('s2:ward');
      key('ArrowUp');
      key('ArrowUp');
      expect(activeCell()).toBe('s1:ward');
      key('End');
      expect(activeCell()).toBe('s1:open');
      key('Home');
      expect(activeCell()).toBe('s1:id');
      key('End', { ctrlKey: true });
      expect(activeCell()).toBe('s4:open');
      key('ArrowDown');
      expect(activeCell()).toBe('s4:open');
    });

    it('when focus enters (Tab) with no focused cell, goes to the first column of the first row; otherwise keeps it', () => {
      renderGrid({ rowSelection: 'multiple' });
      fireEvent.focus(viewport());
      // The selection column is skipped
      expect(activeCell()).toBe('s1:id');
      key('ArrowDown');
      fireEvent.blur(viewport());
      fireEvent.focus(viewport());
      expect(activeCell()).toBe('s2:id');
    });

    it('Tab wraps to the next row at the end of a row', () => {
      renderGrid();
      fireEvent.mouseDown(cell('s1', 'open'));
      key('Tab');
      expect(activeCell()).toBe('s2:id');
      key('Tab', { shiftKey: true });
      expect(activeCell()).toBe('s1:open');
    });

    it('Enter starts editing (does nothing on non-editable columns)', () => {
      renderGrid();
      fireEvent.mouseDown(cell('s1', 'id'));
      key('Enter');
      expect(within(cell('s1', 'id')).queryByRole('textbox')).toBeNull();
      key('ArrowRight');
      key('Enter');
      expect(within(cell('s1', 'name')).queryByRole('textbox')).not.toBeNull();
    });

    it('a held Enter (repeat) does not start editing, and a repeated Enter does not commit an open editor', () => {
      const onEditsChange = vi.fn();
      renderGrid({ onEditsChange });
      fireEvent.mouseDown(cell('s1', 'name'));
      key('Enter', { repeat: true });
      expect(within(cell('s1', 'name')).queryByRole('textbox')).toBeNull();
      key('Enter');
      const input = within(cell('s1', 'name')).getByRole('textbox');
      fireEvent.change(input, { target: { value: '代々木公園 北' } });
      fireEvent.keyDown(input, { key: 'Enter', repeat: true });
      expect(within(cell('s1', 'name')).queryByRole('textbox')).toBe(input);
      expect(onEditsChange).not.toHaveBeenCalled();
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(onEditsChange).toHaveBeenCalledTimes(1);
    });

    it('Delete clears the cell (NULL if nullable, otherwise nothing)', () => {
      const onEditsChange = vi.fn();
      renderGrid({ onEditsChange });
      fireEvent.mouseDown(cell('s1', 'name'));
      key('Delete');
      expect(onEditsChange).toHaveBeenLastCalledWith({ s1: { name: { value: null, original: '代々木公園' } } });
      expect(cell('s1', 'name').textContent).toBe('NULL');

      fireEvent.mouseDown(cell('s1', 'capacity'));
      key('Backspace');
      expect(onEditsChange).toHaveBeenCalledTimes(1);
    });

    it('Space toggles the value of a boolean cell and selects the row on other cells', () => {
      const onEditsChange = vi.fn();
      const onSelectionChange = vi.fn();
      renderGrid({ onEditsChange, onSelectionChange, rowSelection: 'multiple' });
      fireEvent.mouseDown(cell('s1', 'open'));
      key(' ');
      expect(onEditsChange).toHaveBeenLastCalledWith({ s1: { open: { value: false, original: true } } });
      key(' ');
      expect(onEditsChange).toHaveBeenLastCalledWith({ s1: { open: { value: null, original: true } } });
      expect(onSelectionChange).not.toHaveBeenCalled();

      key(' ', { shiftKey: true });
      expect(onSelectionChange).toHaveBeenLastCalledWith([data[0]], ['s1']);
      fireEvent.mouseDown(cell('s2', 'name'));
      key(' ');
      expect(onSelectionChange).toHaveBeenLastCalledWith([data[0], data[1]], ['s1', 's2']);
    });

    it('Mod+C copies the focused cell text to the clipboard (NULL is an empty string; does nothing while text is selected)', () => {
      const writeText = vi.fn(() => Promise.resolve());
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      const plugins = [{ name: 'upper', dataTypes: ['badge'], toCopyText: (v: unknown) => `区:${v}` }];
      const dated: KazamapColumnDef<Shelter>[] = [...columns, { id: 'opened', accessorFn: () => '2026-10-12T15:30:00Z', header: '開設日', dataType: 'date' }];
      renderGrid({ plugins, columns: dated, locale: { ...GRID_LOCALE_JA, timeZone: 'Asia/Tokyo' } });
      const copy = (rowId: string, columnId: string) => {
        fireEvent.mouseDown(cell(rowId, columnId));
        return key('c', { ctrlKey: true });
      };
      // Stops the default action (fireEvent returns false when preventDefault was called)
      expect(copy('s1', 'name')).toBe(false);
      expect(writeText).toHaveBeenLastCalledWith('代々木公園');
      copy('s1', 'capacity');
      expect(writeText).toHaveBeenLastCalledWith('300');
      copy('s2', 'open');
      expect(writeText).toHaveBeenLastCalledWith('false');
      copy('s3', 'open');
      expect(writeText).toHaveBeenLastCalledWith('');
      // The plugin's toCopyText, else toText (date uses the displayed text)
      copy('s1', 'ward');
      expect(writeText).toHaveBeenLastCalledWith('区:渋谷区');
      copy('s1', 'opened');
      expect(writeText).toHaveBeenLastCalledWith('2026-10-13 00:30');

      writeText.mockClear();
      const getSelection = vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => '公園' } as Selection);
      expect(copy('s1', 'name')).toBe(true);
      expect(writeText).not.toHaveBeenCalled();
      getSelection.mockRestore();
      delete (navigator as { clipboard?: unknown }).clipboard;
    });

    it('key sequences: "g g" in keyBindings and "d d" in a row action shortcut', () => {
      const onDelete = vi.fn();
      renderGrid({
        keyBindings: { moveTop: 'g g' },
        rowActions: [{ id: 'delete', label: '削除', shortcut: 'd d', onClick: onDelete }],
      });
      fireEvent.mouseDown(cell('s3', 'name'));
      // Waits after the first key (the default action is stopped)
      expect(key('g')).toBe(false);
      expect(activeCell()).toBe('s3:name');
      key('g');
      expect(activeCell()).toBe('s1:name');
      key('d');
      expect(onDelete).not.toHaveBeenCalled();
      // Pressing another key in between runs that key's action
      key('ArrowDown');
      expect(activeCell()).toBe('s2:name');
      key('d');
      key('d');
      expect(onDelete).toHaveBeenCalledWith(data[1], 's2');
    });

    it('booleanValues: renders a 1 / 0 column as boolean; Space and the editor write back in the same form. Filter values are true / false', () => {
      interface Flag {
        id: string;
        on: number | null;
      }
      const flags: Flag[] = [
        { id: 'a', on: 1 },
        { id: 'b', on: 0 },
        { id: 'c', on: null },
      ];
      const onEditsChange = vi.fn();
      render(
        <KazamapGrid<Flag>
          columns={[
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'on', header: '有効', dataType: 'boolean', editable: true, nullable: true, booleanValues: { true: 1, false: 0 } },
          ]}
          data={flags}
          getRowId={row => row.id}
          virtualized={false}
          locale={GRID_LOCALE_JA}
          onEditsChange={onEditsChange}
        />,
      );
      const box = (id: string) => cell(id, 'on').querySelector<HTMLInputElement>('input[type="checkbox"]')!;
      expect([box('a').checked, box('b').checked, box('c').indeterminate]).toEqual([true, false, true]);
      fireEvent.mouseDown(cell('a', 'on'));
      key(' ');
      expect(onEditsChange).toHaveBeenLastCalledWith({ a: { on: { value: 0, original: 1 } } });
      fireEvent.click(box('c'));
      expect(onEditsChange).toHaveBeenLastCalledWith({ a: { on: { value: 0, original: 1 } }, c: { on: { value: 1, original: null } } });
      // The editor (a select) shows true / false; the committed value is 1 / 0
      fireEvent.doubleClick(cell('b', 'on'));
      const select = cell('b', 'on').querySelector('select')!;
      expect(select.value).toBe('false');
      fireEvent.change(select, { target: { value: 'true' } });
      fireEvent.keyDown(select, { key: 'Enter' });
      expect(onEditsChange.mock.lastCall![0].b).toEqual({ on: { value: 1, original: 0 } });

      const filter = document.querySelector<HTMLSelectElement>('.kz-grid-floating-filter-row select')!;
      fireEvent.change(filter, { target: { value: 'false' } });
      expect(rowIds()).toEqual(['a']);
    });

    it('keyBindings changes the bindings; onCellKeyDown receives keys first', () => {
      const onCellKeyDown = vi.fn((e: { key: string; preventDefault: () => void }) => {
        if (e.key === 'ArrowDown') e.preventDefault();
      });
      renderGrid({ keyBindings: { moveDown: ['j'], moveUp: false }, onCellKeyDown: onCellKeyDown as never });
      fireEvent.mouseDown(cell('s2', 'name'));
      key('j');
      expect(activeCell()).toBe('s3:name');
      key('ArrowUp');
      expect(activeCell()).toBe('s3:name');
      expect(onCellKeyDown).toHaveBeenLastCalledWith(expect.anything(), { rowId: 's3', columnId: 'name', row: data[2] });
    });

    it('keyboardNavigation: false sets no focus', () => {
      renderGrid({ keyboardNavigation: false });
      fireEvent.mouseDown(cell('s1', 'name'));
      expect(activeCell()).toBeNull();
      expect(viewport().tabIndex).toBe(-1);
    });

    it('row actions: a shortcut runs on the focused row, the menu key opens the menu', () => {
      const onDelete = vi.fn();
      renderGrid({
        rowActions: [
          { id: 'open', label: '開く', onClick: () => {} },
          { id: 'delete', label: '削除', shortcut: 'Mod+Delete', hidden: row => row.id === 's1', onClick: onDelete },
        ],
      });
      fireEvent.mouseDown(cell('s2', 'name'));
      key('Delete', { ctrlKey: true });
      expect(onDelete).toHaveBeenCalledWith(data[1], 's2');
      // Does not run on hidden rows
      fireEvent.mouseDown(cell('s1', 'name'));
      key('Delete', { ctrlKey: true });
      expect(onDelete).toHaveBeenCalledTimes(1);

      key('F10', { shiftKey: true });
      const menu = screen.getByRole('menu');
      expect(
        within(menu)
          .getAllByRole('menuitem')
          .map(b => b.textContent),
      ).toEqual(['開く']);
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      expect(screen.queryByRole('menu')).toBeNull();
    });
  });

  describe('ARIA', () => {
    it('the scroll container is the grid and the table drops its role; row / column indexes count the header rows and the filter row', () => {
      renderGrid({ 'aria-label': '避難所' });
      const grid = screen.getByRole('grid', { name: '避難所' });
      expect(grid).toBe(viewport());
      expect(document.querySelector('table')!.getAttribute('role')).toBe('none');
      // 1 header row + filter row + 4 rows
      expect([grid.getAttribute('aria-rowcount'), grid.getAttribute('aria-colcount')]).toEqual(['6', '5']);
      expect(
        within(grid)
          .getAllByRole('row')
          .map(tr => tr.getAttribute('aria-rowindex')),
      ).toEqual(['1', '2', '3', '4', '5', '6']);
      expect(
        within(grid)
          .getAllByRole('columnheader')
          .map(th => th.getAttribute('aria-colindex')),
      ).toEqual(['1', '2', '3', '4', '5']);
      expect([cell('s1', 'id').getAttribute('role'), cell('s1', 'id').getAttribute('aria-colindex'), cell('s1', 'open').getAttribute('aria-colindex')]).toEqual([
        'gridcell',
        '1',
        '5',
      ]);
      expect(document.querySelector('.kz-grid-floating-filter-row')!.getAttribute('aria-rowindex')).toBe('2');
    });

    it('aria-activedescendant points to the focused cell', () => {
      renderGrid();
      expect(viewport().hasAttribute('aria-activedescendant')).toBe(false);
      fireEvent.mouseDown(cell('s2', 'name'));
      const first = viewport().getAttribute('aria-activedescendant')!;
      expect(document.getElementById(first)).toBe(cell('s2', 'name'));
      key('ArrowDown');
      const second = viewport().getAttribute('aria-activedescendant')!;
      expect(second).not.toBe(first);
      expect(document.getElementById(second)).toBe(cell('s3', 'name'));
      expect(document.querySelectorAll('td[id]')).toHaveLength(1);
    });

    it('sorting uses aria-sort on headers, selection uses aria-selected on rows', () => {
      renderGrid({ rowSelection: 'multiple' });
      expect(viewport().getAttribute('aria-multiselectable')).toBe('true');
      expect(header('name').getAttribute('aria-sort')).toBe('none');
      fireEvent.click(header('name'));
      expect(header('name').getAttribute('aria-sort')).toBe('ascending');
      fireEvent.click(header('name'));
      expect(header('name').getAttribute('aria-sort')).toBe('descending');
      // The selection column shifts the column index by one
      expect(cell('s1', 'id').getAttribute('aria-colindex')).toBe('2');
      fireEvent.click(cell('s2', '__kz_select').querySelector('input')!);
      expect(rowIds().filter(id => document.querySelector(`tr[data-row-id="${id}"]`)!.getAttribute('aria-selected') === 'true')).toEqual(['s2']);
    });

    it('no aria-selected without row selection', () => {
      renderGrid();
      expect(document.querySelector('tr[data-row-id="s1"]')!.hasAttribute('aria-selected')).toBe(false);
      expect(viewport().hasAttribute('aria-multiselectable')).toBe(false);
    });

    it('filter row inputs and buttons are named with the column name (buttons also include the current filter)', () => {
      // The ward column drops its options, so it becomes a button picking from values in the data
      renderGrid({
        columns: columns.map(c => ('accessorKey' in c && c.accessorKey === 'ward' ? { ...c, options: undefined } : c)),
        initialColumnState: { filters: [{ id: 'ward', value: ['渋谷区'] }] },
      });
      expect(screen.getByRole('textbox', { name: '施設名 の絞り込み' })).toBeTruthy();
      expect(screen.getByRole('textbox', { name: '定員 の絞り込み' })).toBeTruthy();
      // The numeric operator button also includes the current operator
      const op = screen.getByRole('button', { name: /^定員 の絞り込み / });
      expect(op.getAttribute('aria-label')).toBe(`定員 の絞り込み ${op.title}`);
      expect(screen.getByRole('combobox', { name: '開設 の絞り込み' })).toBeTruthy();
      const ward = screen.getByRole('button', { name: '区 の絞り込み 渋谷区' });
      expect(ward.getAttribute('aria-expanded')).toBe('false');
      fireEvent.click(ward);
      expect(ward.getAttribute('aria-expanded')).toBe('true');
    });

    it('keyboardNavigation: false keeps the table role (not grid)', () => {
      renderGrid({ keyboardNavigation: false, 'aria-label': '避難所' });
      expect(screen.queryByRole('grid')).toBeNull();
      const table = screen.getByRole('table', { name: '避難所' });
      expect(table.getAttribute('aria-rowcount')).toBe('6');
      expect(cell('s1', 'id').getAttribute('role')).toBe('cell');
      expect(viewport().hasAttribute('role')).toBe(false);
    });

    it('column groups: a group header has the index of its first column', () => {
      renderGrid({
        columns: [columns[0], { id: 'g', header: '施設', columns: [columns[1], columns[2]] }, columns[3]],
      });
      expect(viewport().getAttribute('aria-rowcount')).toBe('7');
      expect([header('g').getAttribute('aria-colindex'), header('ward').getAttribute('aria-colindex'), header('capacity').getAttribute('aria-colindex')]).toEqual(['2', '3', '4']);
      expect(document.querySelector('tr[data-row-id="s1"]')!.getAttribute('aria-rowindex')).toBe('4');
    });
  });

  it('apiRef: focusCell and scrollToRow return false when the row does not exist', () => {
    const apiRef = { current: null as GridApi | null };
    renderGrid({ apiRef });
    let ok = false;
    act(() => {
      ok = apiRef.current!.focusCell('s3', 'ward');
    });
    expect(ok).toBe(true);
    expect(activeCell()).toBe('s3:ward');
    expect(document.activeElement).toBe(viewport());
    expect(apiRef.current!.focusCell('gone')).toBe(false);
    expect(apiRef.current!.scrollToRow('gone')).toBe(false);
  });

  it('apiRef: locateRow on local rows is the same as scrollToRow / focusCell (returns a Promise)', async () => {
    const apiRef = { current: null as GridApi | null };
    renderGrid({ apiRef });
    await act(async () => {
      expect(await apiRef.current!.locateRow('s3', { focus: 'ward' })).toBe(true);
    });
    expect(activeCell()).toBe('s3:ward');
    expect(document.activeElement).toBe(viewport());
    expect(await apiRef.current!.locateRow('s2')).toBe(true);
    expect(activeCell()).toBe('s3:ward');
    expect(await apiRef.current!.locateRow('gone')).toBe(false);
    expect(await apiRef.current!.locateRow('gone', { focus: true })).toBe(false);
  });

  it('can retry when loading the distinct values fails', async () => {
    const loadDistinctValues = vi
      .fn()
      .mockRejectedValueOnce(new Error('failed'))
      .mockResolvedValue([
        { value: '渋谷区', count: 2 },
        { value: '港区', count: 1 },
      ]);
    renderGrid({
      columns: [{ accessorKey: 'ward', header: '区', dataType: 'string' }],
      loadDistinctValues,
    });
    fireEvent.click(document.querySelector<HTMLElement>('.kz-grid-distinct-button')!);
    const m = GRID_LOCALE_JA.messages.distinct;
    await screen.findByText(m.loadFailed);
    fireEvent.click(screen.getByText(m.retry));
    await waitFor(() => expect(document.querySelectorAll('.kz-grid-distinct-item')).toHaveLength(2));
    expect(screen.queryByText(m.loadFailed)).toBeNull();
    expect(loadDistinctValues).toHaveBeenCalledTimes(2);
  });

  it('distinct values list: arrows, Home and End move between checkboxes; up at the top goes back to the search box', async () => {
    renderGrid({
      columns: [{ accessorKey: 'ward', header: '区', dataType: 'string' }],
      loadDistinctValues: () =>
        Promise.resolve([
          { value: '渋谷区', count: 2 },
          { value: '港区', count: 1 },
          { value: '新宿区', count: 1 },
        ]),
    });
    fireEvent.click(document.querySelector<HTMLElement>('.kz-grid-distinct-button')!);
    await waitFor(() => expect(document.querySelectorAll('.kz-grid-distinct-item')).toHaveLength(3));
    const search = document.querySelector<HTMLInputElement>('.kz-grid-distinct input[type="text"]')!;
    const boxes = [...document.querySelectorAll<HTMLInputElement>('.kz-grid-distinct-item input')];
    expect(document.activeElement).toBe(search);
    const press = (k: string) => fireEvent.keyDown(document.activeElement!, { key: k });
    press('ArrowDown');
    expect(document.activeElement).toBe(boxes[0]);
    press('ArrowDown');
    expect(document.activeElement).toBe(boxes[1]);
    press('End');
    expect(document.activeElement).toBe(boxes[2]);
    // Down at the end stays
    press('ArrowDown');
    expect(document.activeElement).toBe(boxes[2]);
    press('Home');
    expect(document.activeElement).toBe(boxes[0]);
    press('ArrowUp');
    expect(document.activeElement).toBe(search);
    // Does not toggle
    expect(boxes.every(b => b.checked)).toBe(true);
  });

  describe('columns loading distinct values: deselect all, select while searching', () => {
    const WARDS = [
      { value: '渋谷区', count: 2 },
      { value: '港区', count: 1 },
      { value: '新宿区', count: 1 },
    ];
    // Returns the list filtered by the search text (the source does the search)
    const loadDistinctValues = ({ search }: { search: string }) => Promise.resolve(WARDS.filter(w => w.value.includes(search)));
    const m = GRID_LOCALE_JA.messages;
    const setup = () => {
      const onQueryChange = vi.fn();
      renderGrid({ columns: [{ accessorKey: 'ward', header: '区', dataType: 'string' }], manualFiltering: true, loadDistinctValues, onQueryChange });
      fireEvent.click(document.querySelector<HTMLElement>('.kz-grid-distinct-button')!);
      return onQueryChange;
    };
    const item = (label: string) => [...document.querySelectorAll<HTMLElement>('.kz-grid-distinct-item')].find(el => el.textContent?.includes(label))!.querySelector('input')!;
    const lastFilters = (fn: ReturnType<typeof vi.fn>) => fn.mock.lastCall?.[0].filters;
    const search = async (text: string, n: number) => {
      fireEvent.change(document.querySelector<HTMLInputElement>('.kz-grid-distinct input[type="text"]')!, { target: { value: text } });
      await waitFor(() => expect(document.querySelectorAll('.kz-grid-distinct-item')).toHaveLength(n));
    };

    it('deselecting one from all gives exclude, reselecting it removes the filter', async () => {
      const onQueryChange = setup();
      await waitFor(() => expect(document.querySelectorAll('.kz-grid-distinct-item')).toHaveLength(3));
      fireEvent.click(item('港区'));
      await waitFor(() => expect(lastFilters(onQueryChange)).toEqual([{ id: 'ward', value: { exclude: ['港区'] } }]));
      expect(document.querySelector('.kz-grid-distinct-button')!.textContent).toContain('1 件を除く');
      fireEvent.click(item('港区'));
      await waitFor(() => expect(lastFilters(onQueryChange)).toEqual([]));
    });

    it('deselect all -> search -> select all matches gives only the matched values (not back to all)', async () => {
      const onQueryChange = setup();
      await waitFor(() => expect(document.querySelectorAll('.kz-grid-distinct-item')).toHaveLength(3));
      fireEvent.click(screen.getByText(m.distinct.deselectAll));
      await search('渋谷', 1);
      fireEvent.click(screen.getByText(m.distinct.selectMatched));
      await waitFor(() => expect(lastFilters(onQueryChange)).toEqual([{ id: 'ward', value: ['渋谷区'] }]));
    });

    it('searching from all and deselecting all matches excludes the matched values', async () => {
      const onQueryChange = setup();
      await search('宿', 1);
      fireEvent.click(screen.getByText(m.distinct.deselectMatched));
      await waitFor(() => expect(lastFilters(onQueryChange)).toEqual([{ id: 'ward', value: { exclude: ['新宿区'] } }]));
      // Searching for an excluded value and selecting it again goes back to all
      fireEvent.click(screen.getByText(m.distinct.selectMatched));
      await waitFor(() => expect(lastFilters(onQueryChange)).toEqual([]));
    });
  });

  it('toolbar: false hides the toolbar; a function replaces it', () => {
    renderGrid({ toolbar: false });
    expect(document.querySelector('.kz-grid-toolbar')).toBeNull();
    cleanup();
    renderGrid({
      toolbar: ctx => (
        <div data-testid="tb">
          {ctx.shownRows}/{ctx.totalRows}
        </div>
      ),
    });
    expect(screen.getByTestId('tb').textContent).toBe('4/4');
  });

  it('footer: hidden by default; true shows the default row count footer; a function replaces it', () => {
    renderGrid({});
    expect(document.querySelector('.kz-grid-footer')).toBeNull();
    cleanup();
    renderGrid({ footer: true });
    expect(document.querySelector('.kz-grid-footer .kz-grid-toolbar-count')!.textContent).toContain('4 / 4 行');
    cleanup();
    renderGrid({
      footer: ctx => (
        <div data-testid="ft">
          {ctx.shownRows}/{ctx.totalRows}
        </div>
      ),
    });
    expect(screen.getByTestId('ft').textContent).toBe('4/4');
  });
  describe('column pinning and reordering', () => {
    const m = GRID_LOCALE_JA.messages;
    const leafIds = () => [...document.querySelectorAll<HTMLElement>('tr[data-row-id="s1"] td')].map(td => td.dataset.columnId);
    const dataTransfer = () => ({ setData: vi.fn(), effectAllowed: '', dropEffect: '' });
    // jsdom has no sizes, so header positions are set (before if clientX is left of the middle, after if right)
    const place = (columnId: string, left: number, width = 100) =>
      vi.spyOn(header(columnId), 'getBoundingClientRect').mockReturnValue({ left, width, right: left + width, top: 0, bottom: 30, height: 30, x: left, y: 0, toJSON: () => ({}) });
    const drag = (from: string, to: string, clientX: number) => {
      fireEvent.dragStart(header(from), { dataTransfer: dataTransfer() });
      // jsdom has no DragEvent, and fireEvent.dragOver does not set clientX
      const over = new MouseEvent('dragover', { bubbles: true, cancelable: true, clientX });
      Object.defineProperty(over, 'dataTransfer', { value: dataTransfer() });
      fireEvent(header(to), over);
    };
    const drop = (to: string) => {
      fireEvent.drop(header(to), { dataTransfer: dataTransfer() });
    };
    const menuItem = (label: string) => within(document.querySelector<HTMLElement>('.kz-grid-menu')!).getByRole('menuitem', { name: label });

    it('header menu: pin right, pin left, unpin (the item for the current state is hidden). Saved to My Defaults', () => {
      const onSaveDefaults = vi.fn();
      renderGrid({ onSaveDefaults });
      fireEvent.contextMenu(header('ward'));
      expect(within(document.querySelector<HTMLElement>('.kz-grid-menu')!).queryByRole('menuitem', { name: m.column.unpin })).toBeNull();
      fireEvent.click(menuItem(m.column.pinRight));
      expect(header('ward').className).toContain('kz-grid-pinned-right');
      expect(leafIds()).toEqual(['id', 'name', 'capacity', 'open', 'ward']);

      fireEvent.click(screen.getByRole('button', { name: m.toolbar.saveDefaults }));
      expect(onSaveDefaults.mock.calls[0][0].pinning).toEqual({ left: [], right: ['ward'] });

      fireEvent.contextMenu(header('ward'));
      expect(within(document.querySelector<HTMLElement>('.kz-grid-menu')!).queryByRole('menuitem', { name: m.column.pinRight })).toBeNull();
      fireEvent.click(menuItem(m.column.pinLeft));
      expect(leafIds()).toEqual(['ward', 'id', 'name', 'capacity', 'open']);

      fireEvent.contextMenu(header('ward'));
      fireEvent.click(menuItem(m.column.unpin));
      expect(header('ward').className).not.toContain('kz-grid-pinned');
    });

    it('header menu: headerMenuActions are listed above the grid items with a separator; clicking closes the menu and passes the column id to onClick', () => {
      const onLabel = vi.fn();
      const onDrop = vi.fn();
      renderGrid({
        headerMenuActions: [
          { id: 'label', label: '表示名を変更', onClick: onLabel, hidden: id => id === 'id' },
          { id: 'drop', label: '列を消す', danger: true, onClick: onDrop, disabled: id => id === 'ward' },
        ],
      });
      fireEvent.contextMenu(header('ward'));
      const menu = document.querySelector<HTMLElement>('.kz-grid-menu')!;
      const labels = within(menu)
        .getAllByRole('menuitem')
        .map(el => el.textContent);
      expect(labels.slice(0, 3)).toEqual(['表示名を変更', '列を消す', m.column.pinLeft]);
      expect(menu.querySelector('.kz-grid-menu-separator')?.previousElementSibling?.textContent).toBe('列を消す');
      expect(menuItem('列を消す')).toHaveProperty('disabled', true);
      expect(menuItem('列を消す').className).toContain('kz-grid-menu-item-danger');

      fireEvent.click(menuItem('表示名を変更'));
      expect(onLabel).toHaveBeenCalledWith('ward');
      expect(document.querySelector('.kz-grid-menu')).toBeNull();

      // Hidden for columns where hidden returns true
      fireEvent.contextMenu(header('id'));
      expect(within(document.querySelector<HTMLElement>('.kz-grid-menu')!).queryByRole('menuitem', { name: '表示名を変更' })).toBeNull();
      fireEvent.click(menuItem('列を消す'));
      expect(onDrop).toHaveBeenCalledWith('id');
    });

    it('header menu: does not overflow the left edge on a narrow screen', () => {
      const width = window.innerWidth;
      window.innerWidth = 150;
      try {
        renderGrid();
        fireEvent.contextMenu(header('ward'), { clientX: 0, clientY: 10 });
        expect(document.querySelector<HTMLElement>('.kz-grid-menu')!.style.left).toBe('8px');
      } finally {
        window.innerWidth = width;
      }
    });

    it('Columns Tool Panel up / down buttons: announce the new position', () => {
      renderGrid();
      fireEvent.click(screen.getByRole('button', { name: m.toolbar.columnsPanel }));
      const item = [...document.querySelectorAll<HTMLElement>('.kz-grid-tool-panel-item')].find(el => el.textContent!.includes('定員'))!;
      const status = document.querySelector<HTMLElement>('.kz-grid-tool-panel [role="status"]')!;
      expect(status.textContent).toBe('');
      fireEvent.click(within(item).getByTitle(m.toolPanel.moveUp));
      expect(status.textContent).toBe('定員 を 3 番目へ移しました');
      fireEvent.click(within(item).getByTitle(m.toolPanel.moveUp));
      expect(status.textContent).toBe('定員 を 2 番目へ移しました');
    });

    it('header menu: no separator without headerMenuActions', () => {
      renderGrid();
      fireEvent.contextMenu(header('ward'));
      expect(document.querySelector('.kz-grid-menu-separator')).toBeNull();
    });

    it('Columns Tool Panel pin button: choose the side from the menu', () => {
      renderGrid();
      fireEvent.click(screen.getByRole('button', { name: m.toolbar.columnsPanel }));
      const item = [...document.querySelectorAll<HTMLElement>('.kz-grid-tool-panel-item')].find(el => el.textContent!.includes('定員'))!;
      fireEvent.click(item.querySelector('.kz-grid-tool-panel-pin')!);
      fireEvent.click(menuItem(m.column.pinRight));
      expect(header('capacity').className).toContain('kz-grid-pinned-right');
      expect(document.querySelector('.kz-grid-menu')).toBeNull();
    });

    it('header drag: moves before / after the target header (the line is shown at the target edge). Saved to My Defaults', () => {
      const onSaveDefaults = vi.fn();
      renderGrid({ onSaveDefaults });
      place('name', 100);
      drag('capacity', 'name', 120);
      expect(header('capacity').className).toContain('kz-grid-th-dragging');
      expect(header('name').className).toContain('kz-grid-th-drop-before');
      drop('name');
      expect(leafIds()).toEqual(['id', 'capacity', 'name', 'ward', 'open']);
      expect(document.querySelector('.kz-grid-th-dragging, [class*="kz-grid-th-drop"]')).toBeNull();

      place('open', 400);
      drag('id', 'open', 480);
      expect(header('open').className).toContain('kz-grid-th-drop-after');
      drop('open');
      expect(leafIds()).toEqual(['capacity', 'name', 'ward', 'open', 'id']);

      fireEvent.click(screen.getByRole('button', { name: m.toolbar.saveDefaults }));
      expect(onSaveDefaults.mock.calls[0][0].order).toEqual(['capacity', 'name', 'ward', 'open', 'id']);
    });

    it('header drag: does not move between pinned and unpinned columns; moving among pinned columns changes the pin order', () => {
      const onSaveDefaults = vi.fn();
      renderGrid({ onSaveDefaults, initialColumnState: { pinning: { left: ['id', 'name'] } } });
      place('id', 0);
      drag('ward', 'id', 10);
      expect(document.querySelector('[class*="kz-grid-th-drop"]')).toBeNull();
      drop('id');
      expect(leafIds()).toEqual(['id', 'name', 'ward', 'capacity', 'open']);

      drag('name', 'id', 10);
      drop('id');
      expect(leafIds()).toEqual(['name', 'id', 'ward', 'capacity', 'open']);
      fireEvent.click(screen.getByRole('button', { name: m.toolbar.saveDefaults }));
      expect(onSaveDefaults.mock.calls[0][0].pinning).toEqual({ left: ['name', 'id'], right: [] });
    });

    it('header drag: columns in a column group move only within the group; a group header moves the whole group', () => {
      const grouped: KazamapColumnDef<Shelter>[] = [columns[0], { id: 'place', header: '場所', columns: [columns[1], columns[2]] }, columns[3], columns[4]];
      renderGrid({ columns: grouped });
      // A column in a group cannot be moved out
      place('capacity', 300);
      drag('name', 'capacity', 380);
      expect(document.querySelector('[class*="kz-grid-th-drop"]')).toBeNull();
      fireEvent.dragEnd(header('name'));

      // Reorder within the group
      place('ward', 200);
      drag('name', 'ward', 280);
      drop('ward');
      expect(leafIds()).toEqual(['id', 'ward', 'name', 'capacity', 'open']);

      // Dropping an outside column on a column in a group targets the group (the line is shown on the group header and the edge column)
      place('place', 100, 200);
      drag('open', 'ward', 110);
      expect(header('place').className).toContain('kz-grid-th-drop-before');
      expect(header('ward').className).toContain('kz-grid-th-drop-before');
      expect(header('name').className).not.toContain('kz-grid-th-drop');
      drop('ward');
      expect(leafIds()).toEqual(['id', 'open', 'ward', 'name', 'capacity']);

      // Move the group header
      place('capacity', 400);
      drag('place', 'capacity', 480);
      drop('capacity');
      expect(leafIds()).toEqual(['id', 'open', 'capacity', 'ward', 'name']);
    });

    it('header drag: does not start from the resize handle, the selection column cannot be moved, enableColumnReorder: false turns it off', () => {
      const { unmount } = renderGrid({ rowSelection: 'multiple' });
      expect(header('name').draggable).toBe(true);
      expect(header('__kz_select').draggable).toBe(false);
      fireEvent.mouseDown(header('name').querySelector('.kz-grid-resize-handle')!);
      // false when preventDefault was called
      expect(fireEvent.dragStart(header('name'), { dataTransfer: dataTransfer() })).toBe(false);
      expect(header('name').className).not.toContain('kz-grid-th-dragging');
      fireEvent.mouseUp(window);
      unmount();

      renderGrid({ enableColumnReorder: false });
      expect(header('name').draggable).toBe(false);
    });

    it('pinned column edge shadow: the attribute is set only on the side with hidden columns', () => {
      renderGrid();
      const el = viewport();
      expect(el.hasAttribute('data-overflow-left')).toBe(false);
      expect(el.hasAttribute('data-overflow-right')).toBe(false);
      Object.defineProperties(el, { clientWidth: { value: 300, configurable: true }, scrollWidth: { value: 800, configurable: true } });
      fireEvent.scroll(el, { target: { scrollLeft: 0 } });
      expect([el.hasAttribute('data-overflow-left'), el.hasAttribute('data-overflow-right')]).toEqual([false, true]);
      fireEvent.scroll(el, { target: { scrollLeft: 200 } });
      expect([el.hasAttribute('data-overflow-left'), el.hasAttribute('data-overflow-right')]).toEqual([true, true]);
      fireEvent.scroll(el, { target: { scrollLeft: 500 } });
      expect([el.hasAttribute('data-overflow-left'), el.hasAttribute('data-overflow-right')]).toEqual([true, false]);
    });
  });
});

describe('column cell and plugin rendering', () => {
  interface Member {
    id: string;
    states: string[] | null;
    admin: boolean;
    ward: string | null;
  }
  const members: Member[] = [
    { id: 'm1', states: ['停止中'], admin: true, ward: '渋谷区' },
    { id: 'm2', states: ['招待中', '期限切れ'], admin: false, ward: '港区' },
    { id: 'm3', states: null, admin: false, ward: null },
  ];
  const memberColumns: KazamapColumnDef<Member>[] = [
    { accessorKey: 'id', header: 'ID', dataType: 'string' },
    { accessorKey: 'states', header: '状態', dataType: 'list', cell: ({ getValue }) => <b className="my-state">{(getValue() as string[]).join('・')}</b> },
    { accessorKey: 'admin', header: '管理者', dataType: 'boolean', cell: ({ getValue }) => (getValue() ? <i className="my-check">✔</i> : '') },
    { accessorKey: 'ward', header: '区', dataType: 'badge', options: ['渋谷区', '港区'], cell: ({ getValue }) => <u className="my-ward">{String(getValue())}</u> },
  ];
  const renderMembers = (cols: KazamapColumnDef<Member>[], props: Partial<KazamapGridProps<Member>> = {}) =>
    render(<KazamapGrid<Member> columns={cols} data={members} getRowId={row => row.id} virtualized={false} locale={GRID_LOCALE_JA} {...(props as object)} />);

  it('a column with a dataType is rendered with cell when cell is given (list, boolean, badge)', () => {
    renderMembers(memberColumns);
    expect(cell('m2', 'states').querySelector('.my-state')!.textContent).toBe('招待中・期限切れ');
    expect(cell('m2', 'states').querySelector('.kz-grid-chip')).toBeNull();
    expect(cell('m1', 'admin').querySelector('.my-check')).not.toBeNull();
    expect(cell('m1', 'admin').querySelector('.kz-grid-boolean-true')).toBeNull();
    expect(cell('m1', 'ward').querySelector('.my-ward')!.textContent).toBe('渋谷区');
    expect(cell('m1', 'ward').querySelector('.kz-grid-chip')).toBeNull();
  });

  it('columns without cell are rendered by the plugin as before', () => {
    renderMembers(memberColumns.map(({ cell: _cell, ...c }) => c as KazamapColumnDef<Member>));
    expect(cell('m2', 'states').querySelectorAll('.kz-grid-chip')).toHaveLength(2);
    expect(cell('m1', 'admin').querySelector('.kz-grid-boolean-true')).not.toBeNull();
    expect(cell('m1', 'ward').querySelector('.kz-grid-chip')).not.toBeNull();
  });

  it('filtering stays with the plugin (list matches rows containing any selected value)', () => {
    const apiRef = { current: null as GridApi | null };
    renderMembers(memberColumns, { apiRef });
    act(() => apiRef.current!.setQuery({ filters: [{ id: 'states', value: ['停止中', '期限切れ'] }] }));
    expect(rowIds()).toEqual(['m1', 'm2']);
    act(() => apiRef.current!.setQuery({ filters: [{ id: 'ward', value: '港区' }] }));
    expect(rowIds()).toEqual(['m2']);
  });

  it('null in a column with cell shows NULL by default; the column renderNull: true passes it to cell', () => {
    const { unmount } = renderMembers(memberColumns);
    expect(cell('m3', 'states').textContent).toBe('NULL');
    expect(cell('m3', 'ward').querySelector('.kz-grid-null')).not.toBeNull();
    unmount();

    renderMembers([
      { accessorKey: 'id', header: 'ID' },
      { accessorKey: 'states', header: '状態', dataType: 'list', renderNull: true, cell: ({ getValue }) => <b className="my-state">{getValue() === null ? 'なし' : '?'}</b> },
    ]);
    expect(cell('m3', 'states').textContent).toBe('なし');
  });

  it('for columns without cell, the column renderNull takes precedence over the plugin renderNull', () => {
    renderMembers(
      [
        { accessorKey: 'id', header: 'ID' },
        { accessorKey: 'ward', header: '区', dataType: 'nullable-ward', renderNull: false },
      ],
      { plugins: [{ name: 'ward', dataTypes: ['nullable-ward'], renderNull: true, renderCell: ({ value }) => <s className="plugin-ward">{String(value)}</s> }] },
    );
    expect(cell('m1', 'ward').querySelector('.plugin-ward')).not.toBeNull();
    expect(cell('m3', 'ward').textContent).toBe('NULL');
  });
});

describe('recreation warnings (development)', () => {
  const warned = (warn: { mock: { calls: unknown[][] } }, name: string) => warn.mock.calls.filter(c => String(c[0]).includes(`\`${name}\``)).length;
  const grid = (props: Partial<KazamapGridProps<Shelter>>) => (
    <KazamapGrid<Shelter> columns={columns} data={data} getRowId={row => row.id} virtualized={false} {...(props as object)} />
  );

  it('warns once when columns are recreated on every parent render', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { rerender } = render(grid({ columns: [...columns] }));
    for (let i = 0; i < 4; i++) rerender(grid({ columns: [...columns] }));
    expect(warned(warn, 'columns')).toBe(0);
    for (let i = 0; i < 5; i++) rerender(grid({ columns: [...columns] }));
    expect(warned(warn, 'columns')).toBe(1);
    warn.mockRestore();
  });

  it('does not warn when a render with the same columns comes in between; re-renders inside the grid are not counted', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { rerender } = render(grid({}));
    let current = columns;
    for (let i = 0; i < 15; i++) {
      // Recreated 4 times; the 5th render passes the same as before
      if (i % 5 !== 4) current = [...columns];
      rerender(grid({ columns: current }));
    }
    // A header click (sorting) re-renders from state inside the grid
    for (let i = 0; i < 6; i++) fireEvent.click(header('name'));
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('warns the same number of times under StrictMode', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const strict = () => <StrictMode>{grid({ columns: [...columns], plugins: [{ name: 'p', dataTypes: ['string'] }] })}</StrictMode>;
    const { rerender } = render(strict());
    for (let i = 0; i < 4; i++) rerender(strict());
    expect(warn).not.toHaveBeenCalled();
    rerender(strict());
    expect(warned(warn, 'columns')).toBe(1);
    expect(warned(warn, 'plugins[0]')).toBe(1);
    warn.mockRestore();
  });
});

describe('date floating filter', () => {
  interface Log {
    id: string;
    at: string | null;
  }
  const logs: Log[] = [
    { id: 'a', at: '2026-10-13T08:30:00+09:00' },
    { id: 'b', at: '2026-10-13T12:00:00+09:00' },
    { id: 'c', at: '2026-10-14T09:00:00+09:00' },
    { id: 'd', at: null },
  ];
  const locale = { ...GRID_LOCALE_JA, timeZone: 'Asia/Tokyo' };
  const renderLogs = (floatingFilter: KazamapColumnDef<Log>['floatingFilter'], initialColumnState?: KazamapGridProps<Log>['initialColumnState']) =>
    render(
      <KazamapGrid<Log>
        columns={[
          { accessorKey: 'id', header: 'ID' },
          { accessorKey: 'at', header: '日時', dataType: 'date', floatingFilter },
        ]}
        data={logs}
        getRowId={row => row.id}
        virtualized={false}
        locale={locale}
        initialColumnState={initialColumnState}
      />,
    );
  const openPopover = () => {
    fireEvent.click(document.querySelector<HTMLElement>('.kz-grid-floating-filter-row .kz-grid-distinct-button')!);
    return [...document.querySelectorAll<HTMLInputElement>('.kz-grid-date-filter .kz-grid-date-filter-field input')];
  };

  it('withTime: the inputs become datetime and filter by minute', () => {
    renderLogs({ withTime: true, debounceMs: 0 });
    const [from, to] = openPopover();
    expect([from.type, to.type]).toEqual(['datetime-local', 'datetime-local']);
    fireEvent.change(from, { target: { value: '2026-10-13T09:00' } });
    fireEvent.keyDown(from, { key: 'Enter' });
    expect(rowIds()).toEqual(['b', 'c']);
    const [, to2] = openPopover();
    fireEvent.change(to2, { target: { value: '2026-10-13T12:00' } });
    fireEvent.keyDown(to2, { key: 'Enter' });
    expect(rowIds()).toEqual(['b']);
    expect(document.querySelector('.kz-grid-floating-filter-row .kz-grid-distinct-button')!.textContent).toContain('2026-10-13 09:00〜2026-10-13 12:00');
  });

  it('a saved date-only value is shown in datetime inputs (from at 0:00, to at 23:59); without withTime the inputs are date', () => {
    const filters = [{ id: 'at', value: { from: '2026-10-13', to: '2026-10-13' } }];
    const { unmount } = renderLogs({ withTime: true }, { filters });
    expect(rowIds()).toEqual(['a', 'b']);
    expect(openPopover().map(i => i.value)).toEqual(['2026-10-13T00:00', '2026-10-13T23:59']);
    unmount();

    renderLogs(true, { filters: [{ id: 'at', value: { from: '2026-10-13T09:00' } }] });
    expect(rowIds()).toEqual(['b', 'c']);
    const [from] = openPopover();
    expect([from.type, from.value]).toEqual(['date', '2026-10-13']);
  });
});

describe('recreated props', () => {
  // Counts refiltering by the number of calls to the column filterFn
  const setup = () => {
    const filterFn = vi.fn((row: { original: Shelter }, _columnId: string, value: string) => row.original.ward === value);
    const counted: KazamapColumnDef<Shelter>[] = [
      { accessorKey: 'id', header: 'ID' },
      { accessorKey: 'ward', header: '区', filterFn },
      { accessorKey: 'capacity', header: '定員', dataType: 'number' },
    ];
    const grid = (props: Partial<KazamapGridProps<Shelter>>) => (
      <KazamapGrid<Shelter>
        columns={counted}
        data={data}
        getRowId={row => row.id}
        virtualized={false}
        initialColumnState={{ filters: [{ id: 'ward', value: '渋谷区' }] }}
        {...(props as object)}
      />
    );
    return { filterFn, grid };
  };
  const plugin: KazamapGridPlugin = { name: 'test', dataTypes: ['string'] };

  it('does not refilter when plugins are passed inline with the same content', () => {
    const { filterFn, grid } = setup();
    const { rerender } = render(grid({ plugins: [plugin] }));
    expect(rowIds()).toEqual(['s1', 's4']);
    const calls = filterFn.mock.calls.length;
    for (let i = 0; i < 3; i++) rerender(grid({ plugins: [plugin] }));
    expect(filterFn.mock.calls.length).toBe(calls);
    expect(rowIds()).toEqual(['s1', 's4']);
  });

  it('does not refilter when locale is passed inline with the same content (even when recreated with createGridLocale)', () => {
    const { filterFn, grid } = setup();
    const { rerender } = render(grid({ locale: { ...GRID_LOCALE_JA, timeZone: 'Asia/Tokyo' } }));
    const calls = filterFn.mock.calls.length;
    for (let i = 0; i < 3; i++) rerender(grid({ locale: { ...GRID_LOCALE_JA, timeZone: 'Asia/Tokyo' } }));
    for (let i = 0; i < 3; i++) rerender(grid({ locale: createGridLocale({ timeZone: 'Asia/Tokyo' }, GRID_LOCALE_JA) }));
    expect(filterFn.mock.calls.length).toBe(calls);
    // The messages are replaced with the new ones
    rerender(grid({ locale: createGridLocale({ timeZone: 'Asia/Tokyo', messages: { filter: { text: 'さがす' } } }, GRID_LOCALE_JA) }));
    expect(within(document.querySelector<HTMLElement>('thead')!).queryAllByPlaceholderText('さがす').length).toBeGreaterThan(0);
  });

  it('refilters when the plugins change', () => {
    const { grid } = setup();
    const all: KazamapGridPlugin = { name: 'all', dataTypes: ['number'], filterFn: () => true };
    const none: KazamapGridPlugin = { name: 'none', dataTypes: ['number'], filterFn: () => false };
    const initialColumnState = { filters: [{ id: 'capacity', value: { operator: '>', value: 0 } }] };
    const { rerender } = render(grid({ plugins: [all], initialColumnState }));
    expect(rowIds()).toEqual(['s1', 's2', 's3', 's4']);
    rerender(grid({ plugins: [none], initialColumnState }));
    expect(rowIds()).toEqual([]);
    rerender(grid({ plugins: [all], initialColumnState }));
    expect(rowIds()).toEqual(['s1', 's2', 's3', 's4']);
  });

  it('refilters dates when the locale time zone changes', () => {
    interface Log {
      id: string;
      at: string;
    }
    // 10/13 in Japan time, 10/12 in UTC
    const logs: Log[] = [
      { id: 'a', at: '2026-10-13T08:30:00+09:00' },
      { id: 'b', at: '2026-10-13T12:00:00+09:00' },
    ];
    const logColumns: KazamapColumnDef<Log>[] = [
      { accessorKey: 'id', header: 'ID' },
      { accessorKey: 'at', header: '日時', dataType: 'date' },
    ];
    const grid = (timeZone: string) => (
      <KazamapGrid<Log>
        columns={logColumns}
        data={logs}
        getRowId={row => row.id}
        virtualized={false}
        locale={{ ...GRID_LOCALE_JA, timeZone }}
        initialColumnState={{ filters: [{ id: 'at', value: { from: '2026-10-13', to: '2026-10-13' } }] }}
      />
    );
    const { rerender } = render(grid('Asia/Tokyo'));
    expect(rowIds()).toEqual(['a', 'b']);
    rerender(grid('UTC'));
    expect(rowIds()).toEqual(['b']);
    rerender(grid('Asia/Tokyo'));
    expect(rowIds()).toEqual(['a', 'b']);
  });
});

describe('row re-rendering', () => {
  // Counts row re-renders by the row ids the column cell is called with
  const setup = () => {
    const drawn: string[] = [];
    const counted: KazamapColumnDef<Shelter>[] = [
      {
        accessorKey: 'id',
        header: 'ID',
        cell: ({ row }) => {
          drawn.push(row.id);
          return row.id;
        },
      },
      { accessorKey: 'name', header: '施設名', dataType: 'string', editable: true },
      { accessorKey: 'ward', header: '区', dataType: 'badge' },
      { accessorKey: 'capacity', header: '定員', dataType: 'number' },
    ];
    let table!: Table<Shelter>;
    const grid = (props: Partial<KazamapGridProps<Shelter>> = {}) => (
      <KazamapGrid<Shelter>
        columns={counted}
        data={data}
        getRowId={row => row.id}
        virtualized={false}
        locale={GRID_LOCALE_JA}
        toolbar={ctx => {
          table = ctx.table;
          return null;
        }}
        {...(props as object)}
      />
    );
    const utils = render(grid());
    // Rows re-rendered since the last count (returned sorted)
    const redrawn = () => drawn.splice(0).sort();
    redrawn();
    return { ...utils, grid, redrawn, table: () => table, counted };
  };
  const ALL = ['s1', 's2', 's3', 's4'];

  it('hover, focus moves, selection and starting an edit re-render only the affected rows', () => {
    const { rerender, grid, redrawn } = setup();
    rerender(grid({ hoveredRowId: 's2' }));
    expect(redrawn()).toEqual(['s2']);
    rerender(grid({ hoveredRowId: 's3' }));
    expect(redrawn()).toEqual(['s2', 's3']);
    // Inline caller functions do not cause re-renders
    rerender(grid({ hoveredRowId: 's3', onRowHover: () => {}, onRowClick: () => {}, getRowClassName: () => '' }));
    expect(redrawn()).toEqual([]);

    fireEvent.mouseDown(cell('s1', 'name'));
    expect(redrawn()).toEqual(['s1']);
    key('ArrowDown');
    expect(redrawn()).toEqual(['s1', 's2']);
    expect(activeCell()).toBe('s2:name');
    key('ArrowRight');
    expect(redrawn()).toEqual(['s2']);

    rerender(grid({ hoveredRowId: 's3', rowSelection: 'single', selectedRowIds: [] }));
    redrawn();
    rerender(grid({ hoveredRowId: 's3', rowSelection: 'single', selectedRowIds: ['s4'] }));
    expect(redrawn()).toEqual(['s4']);
    expect(document.querySelector('tr[data-row-id="s4"]')!.className).toContain('kz-grid-row-selected');

    fireEvent.doubleClick(cell('s1', 'name'));
    expect(redrawn()).toEqual(['s1']);
    expect(cell('s1', 'name').querySelector('input')).not.toBeNull();
  });

  it('re-renders rows whose getRowClassName result or rowActions hidden / disabled changed (even with inline functions)', () => {
    const { rerender, grid, redrawn } = setup();
    const actions = (locked: string) => [{ id: 'delete', label: '削除', disabled: (row: Shelter) => row.id === locked, onClick: () => {} }];
    rerender(grid({ getRowClassName: row => (row.id === 's1' ? 'mark' : ''), rowActions: actions('s2') }));
    redrawn();
    rerender(grid({ getRowClassName: row => (row.id === 's1' ? 'mark' : ''), rowActions: actions('s2') }));
    expect(redrawn()).toEqual([]);
    rerender(grid({ getRowClassName: row => (row.id === 's3' ? 'mark' : ''), rowActions: actions('s2') }));
    expect(redrawn()).toEqual(['s1', 's3']);
    expect(document.querySelector('tr[data-row-id="s3"]')!.className).toContain('mark');
    rerender(grid({ getRowClassName: row => (row.id === 's3' ? 'mark' : ''), rowActions: actions('s4') }));
    expect(redrawn()).toEqual(['s2', 's4']);
    expect(within(cell('s4', '__kz_actions')).getByRole<HTMLButtonElement>('button', { name: '削除' }).disabled).toBe(true);
    expect(within(cell('s2', '__kz_actions')).getByRole<HTMLButtonElement>('button', { name: '削除' }).disabled).toBe(false);
  });

  it('re-renders all rows when column visibility, order, pinning or pinned column width changes; not for unpinned column width', () => {
    const { redrawn, table } = setup();
    act(() => table().setColumnSizing({ name: 240 }));
    expect(redrawn()).toEqual([]);
    expect(document.querySelector<HTMLElement>('col:nth-child(2)')!.style.width).toBe('240px');

    act(() => table().getColumn('ward')!.pin('left'));
    expect(redrawn()).toEqual(ALL);
    act(() => table().getColumn('name')!.pin('left'));
    expect(redrawn()).toEqual(ALL);
    expect(cell('s1', 'name').style.left).toBe('150px');
    // Pinned column width: the position of the adjacent pinned column changes
    act(() => table().setColumnSizing({ ward: 90 }));
    expect(redrawn()).toEqual(ALL);
    expect(cell('s1', 'name').style.left).toBe('90px');

    act(() => table().setColumnOrder(['capacity', 'id', 'name', 'ward']));
    expect(redrawn()).toEqual(ALL);
    act(() => table().getColumn('capacity')!.toggleVisibility(false));
    expect(redrawn()).toEqual(ALL);
    expect(cell('s1', 'capacity')).toBeNull();
  });

  it('re-renders all rows when columns, plugins or locale are replaced', () => {
    const { rerender, grid, redrawn, counted } = setup();
    rerender(grid({ plugins: [{ name: 'test', dataTypes: ['badge'], renderCell: ({ value }) => `[${String(value)}]` }] }));
    expect(redrawn()).toEqual(ALL);
    expect(cell('s1', 'ward').textContent).toBe('[渋谷区]');
    rerender(grid({ locale: createGridLocale({ timeZone: 'UTC' }, GRID_LOCALE_JA) }));
    expect(redrawn()).toEqual(ALL);
    expect(cell('s1', 'ward').textContent).toBe('渋谷区');
    rerender(grid({ locale: createGridLocale({ timeZone: 'UTC' }, GRID_LOCALE_JA), columns: [...counted] }));
    expect(redrawn()).toEqual(ALL);
  });
});

describe('cell range selection (selectionMode) and cell hover', () => {
  const rangeCells = () => [...document.querySelectorAll<HTMLElement>('.kz-grid-cell-range')].map(td => `${td.closest('tr')!.dataset.rowId}:${td.dataset.columnId}`);
  const drag = (from: [string, string], ...to: [string, string][]) => {
    fireEvent.mouseDown(cell(...from));
    for (const t of to) fireEvent.mouseMove(cell(...t));
    fireEvent.mouseUp(window);
  };

  it("'cell': dragging over cells selects a range and reports it with onCellRangeChange; moving back to the pressed cell gives a single cell", () => {
    const onCellRangeChange = vi.fn();
    renderGrid({ selectionMode: 'cell', onCellRangeChange });
    drag(['s1', 'name'], ['s2', 'ward'], ['s3', 'capacity']);
    expect(rangeCells()).toEqual(['s1:name', 's1:ward', 's1:capacity', 's2:name', 's2:ward', 's2:capacity', 's3:name', 's3:ward', 's3:capacity']);
    expect(activeCell()).toBe('s3:capacity');
    // Outline
    expect(cell('s1', 'name').className).toContain('kz-grid-cell-range-top');
    expect(cell('s1', 'name').className).toContain('kz-grid-cell-range-left');
    expect(cell('s3', 'capacity').className).toContain('kz-grid-cell-range-bottom');
    expect(cell('s3', 'capacity').className).toContain('kz-grid-cell-range-right');
    expect(cell('s2', 'ward').className).not.toContain('kz-grid-cell-range-top');
    expect(onCellRangeChange).toHaveBeenLastCalledWith({
      anchor: { rowId: 's1', columnId: 'name' },
      focus: { rowId: 's3', columnId: 'capacity' },
      columnIds: ['name', 'ward', 'capacity'],
      rowIds: ['s1', 's2', 's3'],
    });
    expect(cell('s2', 'ward').getAttribute('aria-selected')).toBe('true');
    expect(cell('s4', 'ward').getAttribute('aria-selected')).toBe('false');

    // Moving back up keeps the anchor at the pressed cell
    drag(['s3', 'name'], ['s1', 'name']);
    expect(rangeCells()).toEqual(['s1:name', 's2:name', 's3:name']);
    drag(['s2', 'id'], ['s3', 'id'], ['s2', 'id']);
    expect(rangeCells()).toEqual([]);
    expect(onCellRangeChange).toHaveBeenLastCalledWith(null);
  });

  it("'row' (default) does not select a range by dragging", () => {
    const onCellRangeChange = vi.fn();
    renderGrid({ onCellRangeChange });
    drag(['s1', 'name'], ['s3', 'capacity']);
    expect(rangeCells()).toEqual([]);
    expect(activeCell()).toBe('s1:name');
    expect(onCellRangeChange).not.toHaveBeenCalled();
  });

  it("'cell': Shift+click and Shift+arrow extend the range; moves and clicks without Shift clear it", () => {
    renderGrid({ selectionMode: 'cell' });
    fireEvent.mouseDown(cell('s1', 'name'));
    fireEvent.mouseDown(cell('s2', 'ward'), { shiftKey: true });
    expect(rangeCells()).toEqual(['s1:name', 's1:ward', 's2:name', 's2:ward']);
    // The anchor stays
    fireEvent.mouseDown(cell('s1', 'id'), { shiftKey: true });
    expect(rangeCells()).toEqual(['s1:id', 's1:name']);
    key('ArrowDown', { shiftKey: true });
    expect(rangeCells()).toEqual(['s1:id', 's1:name', 's2:id', 's2:name']);
    key('ArrowDown', { shiftKey: true, ctrlKey: true });
    expect(activeCell()).toBe('s4:id');
    expect(rangeCells()).toHaveLength(8);
    key('ArrowRight');
    expect(rangeCells()).toEqual([]);
    expect(activeCell()).toBe('s4:name');
    // Shift+arrow starts from the focused cell
    key('ArrowUp', { shiftKey: true });
    key('ArrowRight', { shiftKey: true });
    expect(rangeCells()).toEqual(['s3:name', 's3:ward', 's4:name', 's4:ward']);
    fireEvent.mouseDown(cell('s1', 'id'));
    expect(rangeCells()).toEqual([]);
  });

  it("'row': Shift+arrow does nothing (and does not stop the default action)", () => {
    renderGrid();
    fireEvent.mouseDown(cell('s1', 'name'));
    expect(key('ArrowDown', { shiftKey: true })).toBe(true);
    expect(activeCell()).toBe('s1:name');
  });

  it('\'cell\': Mod+C copies the range as TSV (values with tabs, newlines or " are quoted with "; NULL is an empty string)', () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const rows: Shelter[] = [
      { id: 'a', name: '1行目\n2行目', ward: '渋谷区', capacity: 1, open: null },
      { id: 'b', name: 'タブ\tと "引用"', ward: '港区', capacity: 2, open: true },
    ];
    renderGrid({ selectionMode: 'cell', data: rows });
    drag(['a', 'name'], ['b', 'open']);
    expect(key('c', { ctrlKey: true })).toBe(false);
    expect(writeText).toHaveBeenLastCalledWith('"1行目\n2行目"\t渋谷区\t1\t\n"タブ\tと ""引用"""\t港区\t2\ttrue');
    // A single cell works as before
    fireEvent.mouseDown(cell('a', 'ward'));
    key('c', { ctrlKey: true });
    expect(writeText).toHaveBeenLastCalledWith('渋谷区');
    delete (navigator as { clipboard?: unknown }).clipboard;
  });

  it("'cell': clicking a cell does not select the row (checkbox and Space do). A click after a drag is not an onRowClick", () => {
    const onSelectionChange = vi.fn();
    const onRowClick = vi.fn();
    renderGrid({ selectionMode: 'cell', rowSelection: 'multiple', selectOnRowClick: true, onSelectionChange, onRowClick });
    fireEvent.mouseDown(cell('s1', 'name'));
    fireEvent.click(cell('s1', 'name'));
    expect(onSelectionChange).not.toHaveBeenCalled();
    expect(onRowClick).toHaveBeenCalledTimes(1);
    key(' ');
    expect(onSelectionChange).toHaveBeenLastCalledWith([data[0]], ['s1']);
    fireEvent.click(screen.getAllByLabelText(GRID_LOCALE_JA.messages.selection.selectRow)[1]);
    expect(onSelectionChange).toHaveBeenLastCalledWith([data[0], data[1]], ['s1', 's2']);

    onRowClick.mockClear();
    fireEvent.mouseDown(cell('s3', 'id'));
    fireEvent.mouseMove(cell('s3', 'ward'));
    fireEvent.mouseUp(window);
    fireEvent.click(document.querySelector('tr[data-row-id="s3"]')!);
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it("'cell': double-click starts editing. Right-clicking inside the range keeps the range", () => {
    renderGrid({ selectionMode: 'cell' });
    drag(['s1', 'id'], ['s2', 'name']);
    fireEvent.mouseDown(cell('s1', 'name'), { button: 2 });
    expect(rangeCells()).toHaveLength(4);
    fireEvent.mouseDown(cell('s4', 'name'), { button: 2 });
    expect(rangeCells()).toEqual([]);
    fireEvent.mouseDown(cell('s1', 'name'));
    fireEvent.mouseUp(window);
    fireEvent.doubleClick(cell('s1', 'name'));
    expect(within(cell('s1', 'name')).queryByRole('textbox')).not.toBeNull();
    // Dragging inside the editor does not make a range (it selects text)
    fireEvent.mouseDown(within(cell('s1', 'name')).getByRole('textbox'));
    fireEvent.mouseMove(cell('s2', 'name'));
    fireEvent.mouseUp(window);
    expect(rangeCells()).toEqual([]);
  });

  it("'cell': Delete clears all cells in the range (skips non-editable and non-nullable cells). onCellValueChange is per cell. The range stays", () => {
    const onEditsChange = vi.fn();
    const onCellValueChange = vi.fn();
    renderGrid({ selectionMode: 'cell', onEditsChange, onCellValueChange });
    // name and open are nullable, ward is not editable, capacity is not nullable. s3's open is already NULL
    drag(['s2', 'name'], ['s3', 'open']);
    key('Delete');
    expect(onEditsChange).toHaveBeenCalledTimes(1);
    expect(onEditsChange).toHaveBeenLastCalledWith({
      s2: { name: { value: null, original: '新宿中央公園' }, open: { value: null, original: false } },
      s3: { name: { value: null, original: '芝公園' } },
    });
    expect(onCellValueChange.mock.calls.map(c => `${c[0].rowId}:${c[0].columnId}:${String(c[0].oldValue)}`)).toEqual(['s2:name:新宿中央公園', 's2:open:false', 's3:name:芝公園']);
    expect(rangeCells()).toHaveLength(8);
    expect(cell('s2', 'name').textContent).toBe('NULL');
    // Does nothing on a range with no clearable cells
    drag(['s1', 'id'], ['s4', 'id']);
    key('Delete');
    expect(onEditsChange).toHaveBeenCalledTimes(1);
  });

  it("'cell': Escape clears the range (does not stop the key without a range). Also passed to onCellKeyDown; not cleared if preventDefault was called", () => {
    const onCellKeyDown = vi.fn();
    const { rerender } = renderGrid({ selectionMode: 'cell', onCellKeyDown });
    drag(['s1', 'name'], ['s2', 'ward']);
    expect(key('Escape')).toBe(false);
    expect(rangeCells()).toEqual([]);
    expect(activeCell()).toBe('s2:ward');
    expect(onCellKeyDown).toHaveBeenLastCalledWith(expect.objectContaining({ key: 'Escape' }), expect.objectContaining({ rowId: 's2', columnId: 'ward' }));
    expect(key('Escape')).toBe(true);

    rerender(
      <KazamapGrid<Shelter>
        columns={columns}
        data={data}
        getRowId={row => row.id}
        virtualized={false}
        locale={GRID_LOCALE_JA}
        selectionMode="cell"
        onCellKeyDown={e => e.key === 'Escape' && e.preventDefault()}
      />,
    );
    drag(['s1', 'name'], ['s2', 'ward']);
    key('Escape');
    expect(rangeCells()).toHaveLength(4);
  });

  it("'cell': Escape with an editor open only cancels the edit (does not reach the range handling)", () => {
    const onCellKeyDown = vi.fn();
    renderGrid({ selectionMode: 'cell', onCellKeyDown });
    fireEvent.mouseDown(cell('s1', 'name'));
    fireEvent.mouseUp(window);
    fireEvent.doubleClick(cell('s1', 'name'));
    const input = within(cell('s1', 'name')).getByRole('textbox');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(within(cell('s1', 'name')).queryByRole('textbox')).toBeNull();
    expect(onCellKeyDown).not.toHaveBeenCalled();
  });

  it("'row' (default): Delete affects only the focused cell. Escape is not stopped", () => {
    const onEditsChange = vi.fn();
    renderGrid({ onEditsChange });
    drag(['s1', 'name'], ['s2', 'open']);
    key('Delete');
    expect(onEditsChange).toHaveBeenLastCalledWith({ s1: { name: { value: null, original: '代々木公園' } } });
    expect(key('Escape')).toBe(true);
  });

  const paste = (text: string, target: HTMLElement = viewport()) => fireEvent.paste(target, { clipboardData: { getData: (type: string) => (type === 'text/plain' ? text : '') } });
  const focusOn = (rowId: string, columnId: string) => {
    fireEvent.mouseDown(cell(rowId, columnId));
    fireEvent.mouseUp(window);
  };

  it("'cell': paste starts at the focused cell without a range, sized by the clipboard. Skips non-editable / unparsable cells, reports them once with onPasteError, and makes the pasted area the range", () => {
    const onEditsChange = vi.fn();
    const onCellValueChange = vi.fn();
    const onPasteError = vi.fn();
    renderGrid({ selectionMode: 'cell', onEditsChange, onCellValueChange, onPasteError });
    focusOn('s1', 'name');
    // name, ward (not editable), capacity
    expect(paste('A\t港区\t1,000\r\nB\t港区\tx\r\n')).toBe(false);
    expect(onEditsChange).toHaveBeenCalledTimes(1);
    expect(onEditsChange).toHaveBeenLastCalledWith({
      s1: { name: { value: 'A', original: '代々木公園' }, capacity: { value: 1000, original: 300 } },
      s2: { name: { value: 'B', original: '新宿中央公園' } },
    });
    expect(onCellValueChange).toHaveBeenCalledTimes(3);
    expect(onPasteError).toHaveBeenCalledTimes(1);
    expect(onPasteError).toHaveBeenLastCalledWith([
      { rowId: 's1', columnId: 'ward', text: '港区', reason: 'readonly' },
      { rowId: 's2', columnId: 'ward', text: '港区', reason: 'readonly' },
      { rowId: 's2', columnId: 'capacity', text: 'x', reason: 'invalid', error: 'number' },
    ]);
    expect(rangeCells()).toEqual(['s1:name', 's1:ward', 's1:capacity', 's2:name', 's2:ward', 's2:capacity']);
    expect(activeCell()).toBe('s1:name');
  });

  it("'cell': with a range, a single value goes to every cell in it; multiple values are pasted from the top-left sized by the clipboard (smaller or larger than the range)", () => {
    const onEditsChange = vi.fn();
    const onPasteError = vi.fn();
    renderGrid({ selectionMode: 'cell', onEditsChange, onPasteError });
    drag(['s1', 'name'], ['s3', 'name']);
    paste('X\n');
    expect(onEditsChange).toHaveBeenLastCalledWith({
      s1: { name: { value: 'X', original: '代々木公園' } },
      s2: { name: { value: 'X', original: '新宿中央公園' } },
      s3: { name: { value: 'X', original: '芝公園' } },
    });
    expect(rangeCells()).toEqual(['s1:name', 's2:name', 's3:name']);

    // Smaller than the range: only 2 rows from the top-left. The range shrinks to the pasted area
    drag(['s1', 'capacity'], ['s4', 'open']);
    paste('1\n2');
    expect(onEditsChange.mock.lastCall![0].s1.capacity.value).toBe(1);
    expect(onEditsChange.mock.lastCall![0].s2.capacity.value).toBe(2);
    expect(onEditsChange.mock.lastCall![0].s3?.capacity).toBeUndefined();
    expect(rangeCells()).toEqual(['s1:capacity', 's2:capacity']);
    expect(onPasteError).not.toHaveBeenCalled();
  });

  it("'cell': the part past the right / bottom edge of the table is dropped (not in onPasteError). If rows have different value counts, missing cells are left as is", () => {
    const onEditsChange = vi.fn();
    const onPasteError = vi.fn();
    renderGrid({ selectionMode: 'cell', onEditsChange, onPasteError });
    focusOn('s3', 'capacity');
    paste('7\tfalse\textra\n8\n9\ttrue');
    expect(onEditsChange).toHaveBeenLastCalledWith({
      s3: { capacity: { value: 7, original: 120 }, open: { value: false, original: null } },
      s4: { capacity: { value: 8, original: 80 } },
    });
    expect(onPasteError).not.toHaveBeenCalled();
    expect(rangeCells()).toEqual(['s3:capacity', 's3:open', 's4:capacity', 's4:open']);
    // A single cell does not become a range
    focusOn('s1', 'name');
    paste('Z');
    expect(rangeCells()).toEqual([]);
    expect(activeCell()).toBe('s1:name');
  });

  it("'cell': Mod+V moves focus to a hidden input, receives the paste there and returns focus to the container (the key's default action is not stopped)", () => {
    vi.useFakeTimers();
    try {
      const onEditsChange = vi.fn();
      renderGrid({ selectionMode: 'cell', onEditsChange });
      focusOn('s1', 'name');
      viewport().focus();
      expect(key('v', { ctrlKey: true })).toBe(true);
      const sink = document.querySelector<HTMLTextAreaElement>('.kz-grid-paste-sink')!;
      expect(document.activeElement).toBe(sink);
      expect(paste('A\nB', sink)).toBe(false);
      expect(document.activeElement).toBe(viewport());
      expect(onEditsChange).toHaveBeenLastCalledWith({
        s1: { name: { value: 'A', original: '代々木公園' } },
        s2: { name: { value: 'B', original: '新宿中央公園' } },
      });
      // With nothing to paste and no paste event, focus returns to the container shortly after
      key('v', { ctrlKey: true });
      expect(document.activeElement).toBe(sink);
      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(document.activeElement).toBe(viewport());
      expect(onEditsChange).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("'cell': with an editor open, pasting goes to the editor. 'row' (default) does not handle paste", () => {
    const onEditsChange = vi.fn();
    const { unmount } = renderGrid({ selectionMode: 'cell', onEditsChange });
    focusOn('s1', 'name');
    fireEvent.doubleClick(cell('s1', 'name'));
    const input = within(cell('s1', 'name')).getByRole('textbox');
    expect(paste('X', input)).toBe(true);
    // Even if it reaches the container, it is not handled while an editor is open
    expect(paste('X')).toBe(true);
    expect(onEditsChange).not.toHaveBeenCalled();
    unmount();

    renderGrid({ onEditsChange });
    focusOn('s1', 'name');
    expect(paste('X')).toBe(true);
    expect(onEditsChange).not.toHaveBeenCalled();
    // 'row' has no hidden input (Mod+V does not move focus)
    viewport().focus();
    key('v', { ctrlKey: true });
    expect(document.querySelector('.kz-grid-paste-sink')).toBeNull();
    expect(document.activeElement).toBe(viewport());
  });

  const names = () => data.map(r => cell(r.id, 'name').textContent);
  const capacities = () => data.map(r => cell(r.id, 'capacity').textContent);

  it('Undo: Mod+Z undoes range Delete and paste one step at a time; Mod+Shift+Z and Mod+Y redo. Undo also reports each cell with onCellValueChange and makes the undone area the range', () => {
    const onCellValueChange = vi.fn();
    renderGrid({ selectionMode: 'cell', onCellValueChange });
    drag(['s1', 'name'], ['s2', 'name']);
    key('Delete');
    focusOn('s3', 'capacity');
    paste('1\n2');
    expect(names()).toEqual(['NULL', 'NULL', '芝公園', '区民センター']);
    expect(capacities()).toEqual(['300', '500', '1', '2']);
    onCellValueChange.mockClear();
    focusOn('s4', 'id');

    expect(key('z', { ctrlKey: true })).toBe(false);
    expect(capacities()).toEqual(['300', '500', '120', '80']);
    expect(onCellValueChange.mock.calls.map(c => `${c[0].rowId}:${c[0].columnId}:${c[0].oldValue}→${c[0].newValue}`)).toEqual(['s3:capacity:1→120', 's4:capacity:2→80']);
    expect(rangeCells()).toEqual(['s3:capacity', 's4:capacity']);
    expect(activeCell()).toBe('s3:capacity');

    key('z', { ctrlKey: true });
    expect(names()).toEqual(['代々木公園', '新宿中央公園', '芝公園', '区民センター']);
    expect(rangeCells()).toEqual(['s1:name', 's2:name']);
    // Does nothing when there is nothing to undo
    key('z', { ctrlKey: true });
    expect(onCellValueChange).toHaveBeenCalledTimes(4);

    key('z', { ctrlKey: true, shiftKey: true });
    expect(names()).toEqual(['NULL', 'NULL', '芝公園', '区民センター']);
    key('y', { ctrlKey: true });
    expect(capacities()).toEqual(['300', '500', '1', '2']);
    expect(rangeCells()).toEqual(['s3:capacity', 's4:capacity']);
    key('y', { ctrlKey: true });
    expect(onCellValueChange).toHaveBeenCalledTimes(8);
  });

  it("Undo: 'row' (default) also undoes a single cell commit and moves focus to that cell. Mod+Z with an editor open stays in the editor", () => {
    const onCellValueChange = vi.fn();
    renderGrid({ onCellValueChange });
    focusOn('s2', 'name');
    key('Delete');
    focusOn('s3', 'open');
    key(' ');
    expect(cell('s3', 'open').querySelector('input')?.checked).toBe(true);
    focusOn('s1', 'id');
    key('z', { ctrlKey: true });
    expect(cell('s3', 'open').querySelector('input')?.checked).toBe(false);
    expect(activeCell()).toBe('s3:open');
    expect(rangeCells()).toEqual([]);

    fireEvent.doubleClick(cell('s1', 'name'));
    const input = within(cell('s1', 'name')).getByRole('textbox');
    expect(fireEvent.keyDown(input, { key: 'z', ctrlKey: true })).toBe(true);
    expect(cell('s2', 'name').textContent).toBe('NULL');
    fireEvent.keyDown(input, { key: 'Escape' });
    key('z', { ctrlKey: true });
    expect(cell('s2', 'name').textContent).toBe('新宿中央公園');
    expect(onCellValueChange).toHaveBeenCalledTimes(4);
  });

  // Holds edits; buttons change them from outside (clear after saving, change only some)
  const EditsHarness = ({ apiRef, external, ...props }: Partial<KazamapGridProps<Shelter>> & { external?: EditBuffer }) => {
    const [edits, setEdits] = useState<EditBuffer>({});
    return (
      <>
        <button onClick={() => setEdits({})}>save</button>
        <button onClick={() => setEdits(e => ({ ...e, ...external }))}>external</button>
        <KazamapGrid<Shelter>
          columns={columns}
          data={data}
          getRowId={row => row.id}
          virtualized={false}
          locale={GRID_LOCALE_JA}
          selectionMode="cell"
          edits={edits}
          onEditsChange={setEdits}
          apiRef={apiRef}
          {...(props as object)}
        />
      </>
    );
  };

  it('Undo: skips cells whose value changed after the write (e.g. edits partly changed from outside). A new write clears the redo stack', () => {
    render(<EditsHarness external={{ s2: { capacity: { value: 8, original: 500 } } }} />);
    drag(['s1', 'capacity'], ['s2', 'capacity']);
    paste('7');
    fireEvent.click(screen.getByText('external'));
    expect(capacities()).toEqual(['7', '8', '120', '80']);
    key('z', { ctrlKey: true });
    expect(capacities()).toEqual(['300', '8', '120', '80']);
    expect(rangeCells()).toEqual([]);
    expect(activeCell()).toBe('s1:capacity');
    // Only the undone s1 can be redone
    key('y', { ctrlKey: true });
    expect(capacities()).toEqual(['7', '8', '120', '80']);

    key('z', { ctrlKey: true });
    focusOn('s4', 'capacity');
    paste('5');
    key('y', { ctrlKey: true });
    expect(capacities()).toEqual(['300', '8', '120', '5']);
  });

  it(`Undo: up to 100 steps`, () => {
    renderGrid({ selectionMode: 'cell' });
    focusOn('s1', 'capacity');
    for (let i = 1; i <= 101; i++) paste(String(i));
    for (let i = 0; i < 101; i++) key('z', { ctrlKey: true });
    expect(cell('s1', 'capacity').textContent).toBe('1');
  });

  it('the undo history is cleared when edits are emptied from outside or by clearUndoHistory (not when undo empties it by restoring the original values). undo: false in keyBindings disables it', () => {
    const apiRef = { current: null as GridApi | null };
    const { rerender } = render(<EditsHarness apiRef={apiRef} />);
    focusOn('s1', 'capacity');
    paste('1');
    key('z', { ctrlKey: true });
    // Even if undo empties edits, redo still works
    key('y', { ctrlKey: true });
    expect(cell('s1', 'capacity').textContent).toBe('1');
    // After saving (emptied from outside), nothing can be undone
    fireEvent.click(screen.getByText('save'));
    key('z', { ctrlKey: true });
    expect(cell('s1', 'capacity').textContent).toBe('300');
    focusOn('s1', 'capacity');
    paste('2');
    key('z', { ctrlKey: true });
    expect(cell('s1', 'capacity').textContent).toBe('300');

    paste('3');
    act(() => apiRef.current!.clearUndoHistory());
    key('z', { ctrlKey: true });
    expect(cell('s1', 'capacity').textContent).toBe('3');

    rerender(<EditsHarness apiRef={apiRef} keyBindings={{ undo: false }} />);
    paste('4');
    expect(key('z', { ctrlKey: true })).toBe(true);
    expect(cell('s1', 'capacity').textContent).toBe('4');
  });

  it('onCellHover: reports entering a cell, with no null between adjacent cells; null when leaving the cells or entering the selection column', () => {
    const onCellHover = vi.fn();
    renderGrid({ onCellHover, rowSelection: 'multiple' });
    fireEvent.mouseEnter(cell('s1', 'name'));
    expect(onCellHover).toHaveBeenLastCalledWith({ rowId: 's1', columnId: 'name', row: data[0] });
    // React also fires mouseenter on the cell moved to, from the relatedTarget of mouseout
    fireEvent.mouseLeave(cell('s1', 'name'), { relatedTarget: cell('s2', 'name') });
    expect(onCellHover.mock.calls.map(c => c[0]?.rowId ?? null)).toEqual(['s1', 's2']);
    fireEvent.mouseLeave(cell('s2', 'name'), { relatedTarget: cell('s2', '__kz_select') });
    expect(onCellHover).toHaveBeenLastCalledWith(null);
    fireEvent.mouseEnter(cell('s2', '__kz_select'));
    expect(onCellHover).toHaveBeenCalledTimes(3);
    fireEvent.mouseEnter(cell('s3', 'ward'));
    fireEvent.mouseLeave(cell('s3', 'ward'), { relatedTarget: document.body });
    expect(onCellHover).toHaveBeenLastCalledWith(null);
  });
});
