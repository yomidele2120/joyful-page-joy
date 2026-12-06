import { describe, expect, it } from 'vitest';
import { EMPTY_PAYLOAD, IE_DEFAULTS, isFresh, orderShelves, sanitizePayload } from './intelligenceCore';

describe('sanitizePayload', () => {
  it('returns the defaults for rubbish', () => {
    for (const bad of [null, undefined, 5, 'x', [], {}]) expect(sanitizePayload(bad).config).toEqual(IE_DEFAULTS);
  });
  it('keeps values of the right type and drops the rest', () => {
    const p = sanitizePayload({ v: 3, config: { 'ads.max_sponsored_per_page': 2, 'home.featured_category': 7, 'home.shelf_order': ['deals', 5], unknown: 1 }, flags: { a: true, b: 'yes' }, offer: 'coupon:WELCOME5', experiments: [{ key: 'e', variant: 'b' }, { key: 1 }] });
    expect(p.v).toBe(3);
    expect(p.config['ads.max_sponsored_per_page']).toBe(2);
    expect(p.config['home.featured_category']).toBe('');
    expect(p.config['home.shelf_order']).toEqual(IE_DEFAULTS['home.shelf_order']);
    expect(p.config.unknown).toBeUndefined();
    expect(p.flags).toEqual({ a: true });
    expect(p.offer).toBe('coupon:WELCOME5');
    expect(p.experiments).toEqual([{ key: 'e', variant: 'b' }]);
  });
  it('rejects a script-looking offer', () => { expect(sanitizePayload({ offer: '<script>' }).offer).toBeNull(); });
  it('empty payload is the defaults', () => { expect(EMPTY_PAYLOAD.config).toEqual(IE_DEFAULTS); });
});

describe('orderShelves', () => {
  it('uses the given order, drops unknown and duplicate names, appends missing', () => {
    expect(orderShelves(['new_arrivals', 'best_sellers', 'new_arrivals', 'featured'])).toEqual(['new_arrivals', 'featured', 'deals']);
    expect(orderShelves(undefined)).toEqual(['featured', 'deals', 'new_arrivals']);
  });
});

describe('isFresh', () => {
  it('is fresh for under 5 minutes and never for a future timestamp', () => {
    const now = 1_000_000;
    expect(isFresh(now - 60_000, now)).toBe(true);
    expect(isFresh(now - 301_000, now)).toBe(false);
    expect(isFresh(now + 5_000, now)).toBe(false);
  });
});
