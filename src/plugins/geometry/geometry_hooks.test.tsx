// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Geometry } from 'geojson';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CellEditorProps } from '../../types';

// Maps cannot be created in jsdom, so they are replaced. MapLibreDraw is a dummy that only captures the given value / base
const draw = vi.hoisted(() => ({ props: null as any }));
vi.mock('maplibre-gl', () => ({
  Map: class {
    // Only style.load comes: the plugin must not wait for load (the basemap's tiles)
    on() {}
    once(type: string, fn: () => void) {
      if (type === 'style.load') fn();
    }
    remove() {}
    resize() {}
    addControl() {}
    addSource() {}
    addLayer() {}
  },
  NavigationControl: class {},
}));
vi.mock('@kazamap/react-maplibre-draw', async () => ({
  DRAW_LOCALE_EN: {},
  DRAW_LOCALE_JA: {},
  DrawLocaleContext: (await import('react')).createContext(undefined),
  MapLibreDraw: (props: unknown) => {
    draw.props = props;
    return null;
  },
}));

const { GeometryEditor } = await import('./GeometryEditor');
const { GeometryCell } = await import('./GeometryCell');
const { baseOf, readGeometry } = await import('./map');
const { geometryPlugin } = await import('./index');

afterEach(() => {
  cleanup();
  draw.props = null;
});

const point = (x: number, y: number): Geometry => ({ type: 'Point', coordinates: [x, y] });

// Minimal WKT for the tests (POINT only). The SRID is carried over from original
const parseWkt = (v: unknown): Geometry | null => {
  const m = typeof v === 'string' ? v.match(/^(?:SRID=\d+;)?POINT\(([-\d.]+) ([-\d.]+)\)$/i) : null;
  return m ? point(Number(m[1]), Number(m[2])) : null;
};
const formatWkt = (g: Geometry | null, original: unknown): unknown => {
  if (!g) return null;
  const srid = typeof original === 'string' ? (original.match(/^SRID=\d+;/)?.[0] ?? '') : '';
  const [x, y] = (g as { coordinates: number[] }).coordinates;
  return `${srid}POINT(${x} ${y})`;
};

const editorProps = (value: unknown, onCommit = vi.fn()) =>
  ({
    value,
    rowId: 'r1',
    columnId: 'geom',
    title: 'Location',
    column: { nullable: true },
    onCommit,
    onCancel: vi.fn(),
    gridElement: null,
    getColumnValues: () => [
      { rowId: 'r1', value },
      { rowId: 'r2', value: 'POINT(1 2)' },
      { rowId: 'r3', value: 'unreadable' },
    ],
  }) as unknown as CellEditorProps<unknown>;

const options = (extra = {}) => ({
  mapStyle: 'style.json',
  editorScope: 'grid' as const,
  otherShapes: 'all' as const,
  otherShapesLimit: Infinity,
  initialView: { center: [0, 0] as [number, number], zoom: 1 },
  color: '#000',
  drawTheme: 'light' as const,
  ...extra,
});

describe('readGeometry', () => {
  it('reads only GeoJSON by default; uses parse when given, null for unreadable values and exceptions', () => {
    expect(readGeometry(point(1, 2))).toEqual(point(1, 2));
    expect(readGeometry('POINT(1 2)')).toBeNull();
    expect(readGeometry('POINT(1 2)', parseWkt)).toEqual(point(1, 2));
    expect(readGeometry('x', parseWkt)).toBeNull();
    expect(readGeometry(null, parseWkt)).toBeNull();
    expect(
      readGeometry('x', () => {
        throw new Error('bad');
      }),
    ).toBeNull();
    expect(readGeometry('x', () => ({ type: 'Nope' }) as unknown as Geometry)).toBeNull();
  });
});

describe('baseOf', () => {
  it('shows the other rows through parse (without the row being edited and unreadable rows)', () => {
    const values = [
      { rowId: 'r1', value: 'POINT(0 0)' },
      { rowId: 'r2', value: 'POINT(1 2)' },
      { rowId: 'r3', value: 'x' },
    ];
    expect(baseOf(values, 'r1').base.features).toHaveLength(0);
    expect(baseOf(values, 'r1', parseWkt).base.features.map(f => f.id)).toEqual(['r2']);
  });

  it('up to limit; truncated when there are more shapes after that', () => {
    const values = [
      { rowId: 'r1', value: 'POINT(0 0)' },
      { rowId: 'r2', value: 'POINT(1 2)' },
      { rowId: 'r3', value: 'x' },
      { rowId: 'r4', value: 'POINT(3 4)' },
    ];
    const ids = (r: ReturnType<typeof baseOf>) => [r.base.features.map(f => f.id), r.truncated];
    expect(ids(baseOf(values, 'r1', parseWkt, 1))).toEqual([['r2'], true]);
    // Exactly limit is not truncated (unreadable rows and the row being edited are not counted)
    expect(ids(baseOf(values, 'r1', parseWkt, 2))).toEqual([['r2', 'r4'], false]);
    expect(ids(baseOf(values, 'r4', parseWkt, 2))).toEqual([['r1', 'r2'], false]);
  });
});

describe('GeometryEditor', () => {
  it('can be edited once the style has loaded, without waiting for the tiles', () => {
    render(<GeometryEditor {...editorProps(point(139, 35))} options={options()} />);
    expect(draw.props.map).not.toBeNull();
  });

  it('with parseGeometry, reads WKT as an existing shape and shows no replace warning', () => {
    render(<GeometryEditor {...editorProps('SRID=4326;POINT(139 35)')} options={options({ parseGeometry: parseWkt })} />);
    expect(draw.props.value.geometry).toEqual(point(139, 35));
    expect(draw.props.base.features.map((f: { id: string }) => f.id)).toEqual(['r2']);
    expect(screen.queryByText(/置き換えます|will be replaced/)).toBeNull();
  });

  it('without parseGeometry, WKT is treated as a replacement', () => {
    render(<GeometryEditor {...editorProps('POINT(139 35)')} options={options()} />);
    expect(screen.getByText(/置き換えます|will be replaced/)).toBeTruthy();
    expect(draw.props.value.features).toEqual([]);
  });

  it('a non-null value for which parseGeometry returns null is also treated as a replacement', () => {
    render(<GeometryEditor {...editorProps('unreadable')} options={options({ parseGeometry: parseWkt })} />);
    expect(screen.getByText(/置き換えます|will be replaced/)).toBeTruthy();
  });

  const applyButton = () => screen.getAllByRole('button').find(b => b.classList.contains('kz-geom-btn-primary')) as HTMLButtonElement;
  const draw1 = (g: Geometry) => act(() => draw.props.onChange({ type: 'Feature', properties: {}, geometry: g }));

  it('on commit, formatGeometry converts back to the original format (with SRID); a format difference alone is not a change', () => {
    const onCommit = vi.fn();
    render(<GeometryEditor {...editorProps('SRID=4326;POINT(139 35)', onCommit)} options={options({ parseGeometry: parseWkt, formatGeometry: formatWkt })} />);
    expect(applyButton().disabled).toBe(true);
    // Redrawing the same shape is not a change
    draw1(point(139, 35));
    expect(applyButton().disabled).toBe(true);
    draw1(point(140, 36));
    expect(applyButton().disabled).toBe(false);
    fireEvent.click(applyButton());
    expect(onCommit).toHaveBeenCalledWith('SRID=4326;POINT(140 36)');
  });

  it('without formatGeometry, passes the GeoJSON as is', () => {
    const onCommit = vi.fn();
    render(<GeometryEditor {...editorProps(point(0, 0), onCommit)} options={options()} />);
    draw1(point(1, 1));
    fireEvent.click(applyButton());
    expect(onCommit).toHaveBeenCalledWith(point(1, 1));
  });

  it('a replacement (unreadable value) also goes through formatGeometry; original is the value before editing', () => {
    const onCommit = vi.fn();
    const format = vi.fn(formatWkt);
    render(<GeometryEditor {...editorProps('unreadable', onCommit)} options={options({ parseGeometry: parseWkt, formatGeometry: format })} />);
    draw1(point(2, 3));
    fireEvent.click(applyButton());
    expect(format).toHaveBeenCalledWith(point(2, 3), 'unreadable');
    expect(onCommit).toHaveBeenCalledWith('POINT(2 3)');
  });
});

describe('GeometryEditor keyboard', () => {
  const escape = (el: Element) => fireEvent.keyDown(el, { key: 'Escape' });
  const dialog = () => screen.getByRole('dialog');

  it('Esc: closes when there are no changes', () => {
    const props = editorProps(point(0, 0));
    render(<GeometryEditor {...props} options={options()} />);
    escape(dialog());
    expect(props.onCancel).toHaveBeenCalledTimes(1);
  });

  it('Esc: with changes, shows a confirmation; Esc on the confirmation closes only the confirmation', () => {
    const props = editorProps(point(0, 0));
    render(<GeometryEditor {...props} options={options()} />);
    act(() => draw.props.onChange({ type: 'Feature', properties: {}, geometry: point(1, 1) }));
    escape(dialog());
    const confirm = screen.getByRole('alertdialog');
    escape(within(confirm).getAllByRole('button')[0]);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(props.onCancel).not.toHaveBeenCalled();
  });

  it('Esc: Esc inside the map (drawing) does not close', () => {
    const props = editorProps(point(0, 0));
    render(<GeometryEditor {...props} options={options()} />);
    escape(document.querySelector('.kz-geom-editor-map')!);
    expect(props.onCancel).not.toHaveBeenCalled();
  });

  it('aria-modal and Tab cycling only in viewport mode', () => {
    render(<GeometryEditor {...editorProps(point(0, 0))} options={options({ editorScope: 'viewport' })} />);
    expect(dialog().getAttribute('aria-modal')).toBe('true');
    const buttons = within(dialog())
      .getAllByRole('button')
      .filter(b => !(b as HTMLButtonElement).disabled);
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
    // Switching to in-grid stops the cycling
    fireEvent.click(within(dialog()).getByRole('button', { name: /In grid|グリッド内/ }));
    expect(dialog().getAttribute('aria-modal')).toBeNull();
    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(last);
  });
});

describe('GeometryCell', () => {
  const open = async (value: unknown, parseGeometry?: (v: unknown) => Geometry | null) => {
    render(<GeometryCell value={value} editable={false} startEdit={() => {}} focusGeometry={undefined} options={options({ parseGeometry })} />);
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(document.querySelector('.kz-geom-popup')).toBeTruthy());
  };

  it('shows values readable by parseGeometry on the map (no warning)', async () => {
    await open('POINT(1 2)', parseWkt);
    expect(document.querySelector('.kz-geom-popup-empty')).toBeNull();
  });

  it('without parseGeometry, shows a warning for WKT as an unreadable value', async () => {
    await open('POINT(1 2)');
    expect(document.querySelector('.kz-geom-popup-empty')).toBeTruthy();
  });
});

describe('geometryPlugin', () => {
  it('parseGeometry and formatGeometry are optional', () => {
    expect(geometryPlugin().name).toBe('geometry');
    expect(geometryPlugin({ parseGeometry: parseWkt, formatGeometry: formatWkt }).name).toBe('geometry');
  });
});

describe('useSpatialGridSync focusGeometry', () => {
  const run = async (parseGeometry?: (v: unknown) => Geometry | null) => {
    const { renderHook } = await import('@testing-library/react');
    const { useSpatialGridSync } = await import('./sync');
    const map = {
      cameraForBounds: vi.fn(() => ({ center: [0, 0], zoom: 5 })),
      getMaxZoom: () => 20,
      flyTo: vi.fn(),
      getSource: () => undefined,
      getCanvas: () => document.createElement('canvas'),
      on: vi.fn(),
      off: vi.fn(),
    };
    const { result } = renderHook(() => useSpatialGridSync<{ id: string }>({ map: map as any, sourceId: 's', featureIdKey: 'id', parseGeometry }));
    result.current.focusGeometry('POINT(1 2)');
    return map;
  };

  it('with parseGeometry, moves to the extent of WKT too', async () => {
    const map = await run(parseWkt);
    expect(map.flyTo).toHaveBeenCalledTimes(1);
  });

  it('without it, does nothing', async () => {
    const map = await run();
    expect(map.flyTo).not.toHaveBeenCalled();
  });
});
