module.exports = {
  expo: {
    name: 'Guardly Child',
    slug: 'guardly-child',
    platforms: ['android', 'ios'],
    version: '1.0.0',
    icon: './assets/GuardlyChildAppIcon.png',
    android: { package: 'com.guardly.child', allowBackup: false },
    ios: { bundleIdentifier: 'com.guardly.child', entitlements: {
      'com.apple.developer.family-controls': true,
      'com.apple.security.application-groups': ['group.com.guardly.child'],
    } },
    plugins: ['expo-secure-store', 'expo-background-task', './with-android-config'],
  },
};
