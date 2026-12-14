import { describe, expect, it } from 'vitest';
import { passes } from '../test/fake_row';
import { BLANK_OPTION } from './distinct';
import { countVertices, geometryText, geometryTypeFilter, geometryTypeOf } from './spatial';

const polygon = {
  type: 'Polygon',
  coordinates: [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ],
  ],
};

describe('geometryTypeOf', () => {
  it('uses type for GeoJSON and the first word for WKT (also with SRID)', () => {
    expect(geometryTypeOf(polygon)).toBe('Polygon');
    expect(geometryTypeOf('POINT(139.7 35.6)')).toBe('Point');
    expect(geometryTypeOf('SRID=4326;MULTIPOLYGON(((0 0,1 0,1 1,0 0)))')).toBe('MultiPolygon');
    expect(geometryTypeOf(null)).toBeUndefined();
    expect(geometryTypeOf('')).toBeUndefined();
  });
});

describe('countVertices / geometryText', () => {
  it('counts positions; for a summary ({ type, pts }), uses pts', () => {
    expect(countVertices(polygon)).toBe(4);
    expect(countVertices({ type: 'Point', coordinates: [139.7, 35.6] })).toBe(1);
    expect(countVertices({ type: 'Polygon', pts: 120 })).toBe(120);
    expect(countVertices({ type: 'GeometryCollection', geometries: [polygon, { type: 'Point', coordinates: [0, 0] }] })).toBe(5);
    expect(countVertices('POINT(0 0)')).toBeUndefined();
  });

  it('formats as text (for auto-size and copy)', () => {
    expect(geometryText(polygon)).toBe('Polygon (4v)');
    expect(geometryText('POINT(0 0)')).toBe('Point');
    expect(geometryText(null)).toBe('');
  });
});

describe('geometryTypeFilter', () => {
  it('Point also matches MultiPoint; BLANK_OPTION matches rows without a geometry', () => {
    expect(passes(geometryTypeFilter, { type: 'MultiPoint', coordinates: [] }, 'Point')).toBe(true);
    expect(passes(geometryTypeFilter, polygon, 'Point')).toBe(false);
    expect(passes(geometryTypeFilter, null, BLANK_OPTION)).toBe(true);
    expect(passes(geometryTypeFilter, polygon, BLANK_OPTION)).toBe(false);
    expect(passes(geometryTypeFilter, polygon, '')).toBe(true);
  });
});
