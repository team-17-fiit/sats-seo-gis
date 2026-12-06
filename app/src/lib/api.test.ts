import { describe, expect, it } from 'vitest';
import { filterUrl } from './api';

describe('filterUrl (T4-17)', () => {
  it('pošle len zvolené filtre', () => {
    expect(filterUrl({ category: 'castle' }, 'http://api')).toBe('http://api/api/v1/pois?limit=100&category=castle');
    expect(filterUrl({ category: 'castle', region: 'SK-BL' }, 'http://api')).toBe(
      'http://api/api/v1/pois?limit=100&category=castle&region=SK-BL',
    );
    expect(filterUrl({}, 'http://api')).toBe('http://api/api/v1/pois?limit=100');
  });
});
