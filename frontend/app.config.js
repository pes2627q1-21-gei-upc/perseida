module.exports = ({ config }) => {
  if (process.env.EXPO_PUBLIC_E2E_BUILD !== 'true') return config;
  const android = { ...config.android };
  delete android.googleServicesFile;
  return { ...config, android };
};
