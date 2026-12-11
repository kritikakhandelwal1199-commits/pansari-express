/** Design tokens (same palette as the web app); brand colours come from brand.json. */
const brand = require('./brand.json');
module.exports = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        bg: brand.colors.background,
        surface: '#ffffff',
        'surface-2': '#f6eee2',
        ink: '#23140b',
        muted: '#7a6352',
        line: '#eadbc6',
        kum: brand.colors.primary,
        haldi: brand.colors.accent,
        leaf: '#2f7a35',
        danger: '#b3261e',
        warn: '#9a6400',
      },
    },
  },
  plugins: [],
};
