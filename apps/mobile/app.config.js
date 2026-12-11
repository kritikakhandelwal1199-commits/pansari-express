// Two apps from one codebase (Android + iOS): the demo build installs next to the live one.
// Name, package, scheme, colours and icons come from brand.json (scripts/apply-brand.mjs writes it).
// Push on Android needs google-services.json (Firebase → Android app); the build workflow writes it
// from the GOOGLE_SERVICES_JSON secret. Without it the app works, minus push.
const fs = require('fs');
const path = require('path');
const brand = require('./brand.json');
module.exports = ({ config }) => {
  const live = process.env.EXPO_PUBLIC_DATA_MODE === 'firebase';
  const gs = path.join(__dirname, 'google-services.json');
  const pkg = brand.app.androidPackage, bundle = brand.app.iosBundleId;
  const plugins = (config.plugins || []).map((p) =>
    Array.isArray(p) && p[0] === 'expo-notifications' ? [p[0], { ...p[1], color: brand.colors.primary }] :
    Array.isArray(p) ? [p[0], Object.fromEntries(Object.entries(p[1] || {}).map(([k, v]) => [k, typeof v === 'string' ? v.replace(/\bPansari\b/g, brand.shortName) : v]))] : p);
  return {
    ...config,
    name: live ? brand.name : `${brand.shortName} Demo`,
    slug: config.slug,
    scheme: brand.app.scheme,
    version: brand.app.version,
    icon: './assets/icon.png',
    splash: { image: './assets/splash-icon.png', resizeMode: 'contain', backgroundColor: brand.colors.background },
    plugins,
    android: {
      ...config.android,
      versionCode: brand.app.build,
      adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: brand.colors.primary },
      package: live ? pkg : `${pkg}.demo`,
      ...(live && fs.existsSync(gs) ? { googleServicesFile: './google-services.json' } : {}),
    },
    ios: { ...config.ios, buildNumber: String(brand.app.build), bundleIdentifier: live ? bundle : `${bundle}.demo` },
  };
};
