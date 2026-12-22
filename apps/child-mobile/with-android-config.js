const { withAndroidManifest, withGradleProperties } = require('expo/config-plugins');

module.exports = (config) => {
  config = withGradleProperties(config, (result) => {
    // Android 13 supplies the platform Ed25519 provider used to verify offline policies.
    const key = 'android.minSdkVersion';
    result.modResults = result.modResults.filter((entry) => entry.type !== 'property' || entry.key !== key);
    result.modResults.push({ type: 'property', key, value: '33' });
    return result;
  });
  return withAndroidManifest(config, (result) => {
    if (process.env.GUARDLY_LOCAL_HTTP === '1') {
      result.modResults.manifest.application[0].$['android:usesCleartextTraffic'] = 'true';
    }
    return result;
  });
};
