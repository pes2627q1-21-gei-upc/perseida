/* eslint-disable @typescript-eslint/no-require-imports */
const { withAndroidManifest } = require('expo/config-plugins');

const allowCleartext = (manifest) => {
  manifest.manifest.application[0].$['android:usesCleartextTraffic'] = 'true';
  return manifest;
};

module.exports = ({ config }) => {
  if (process.env.EXPO_PUBLIC_E2E_BUILD !== 'true') return config;
  const android = { ...config.android };
  delete android.googleServicesFile;
  return withAndroidManifest({ ...config, android }, (c) => {
    c.modResults = allowCleartext(c.modResults);
    return c;
  });
};
module.exports.allowCleartext = allowCleartext;
