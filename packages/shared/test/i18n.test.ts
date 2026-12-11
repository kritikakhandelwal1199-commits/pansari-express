import { describe, expect, it } from 'vitest';
import { HI, translate } from '../src/index.js';

describe('Hindi UI text', () => {
  it('translates known text, keeps spaces, leaves unknown text and English mode alone', () => {
    expect(translate('hi', 'Place order')).toBe('ऑर्डर करें');
    expect(translate('hi', '  Cart ')).toBe('  कार्ट ');
    expect(translate('hi', 'Only 3 left')).toBe('सिर्फ़ 3 बचे');
    expect(translate('hi', 'Add ₹120 for free delivery')).toBe('मुफ़्त डिलीवरी के लिए ₹120 का और सामान जोड़ें');
    expect(translate('hi', 'Kaju W320 500 g')).toBe('Kaju W320 500 g');
    expect(translate('hi', '₹540')).toBe('₹540');
    expect(translate('en', 'Place order')).toBe('Place order');
    expect(translate('hi', 'Store:')).toBe('दुकान:');
  });
  it('every entry has Hindi text', () => {
    for (const [k, v] of Object.entries(HI)) {
      expect(v.trim().length, k).toBeGreaterThan(0);
    }
  });
});
