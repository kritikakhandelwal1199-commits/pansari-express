// Two apps from one codebase (Android + iOS): the demo build installs next to the live one.
// Push on Android needs google-services.json (Firebase → Android app in.pansari.express); the build
// workflow writes it from the GOOGLE_SERVICES_JSON secret. Without it the app works, minus push.
const fs = require('fs');
const path = require('path');
module.exports = ({ config }) => {
  const live = process.env.EXPO_PUBLIC_DATA_MODE === 'firebase';
  const gs = path.join(__dirname, 'google-services.json');
  return {
    ...config,
    name: live ? config.name : 'Pansari Demo',
    android: { ...config.android, package: live ? config.android.package : `${config.android.package}.demo`, ...(live && fs.existsSync(gs) ? { googleServicesFile: './google-services.json' } : {}) },
    ios: { ...config.ios, bundleIdentifier: live ? config.ios.bundleIdentifier : `${config.ios.bundleIdentifier}.demo` },
  };
};
