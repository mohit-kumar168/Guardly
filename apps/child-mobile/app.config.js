module.exports = {
  expo: {
    name: 'Guardly Child',
    slug: 'guardly-child',
    platforms: ['android'],
    version: '1.0.0',
    android: { package: 'com.guardly.child', allowBackup: false },
    plugins: ['expo-secure-store', 'expo-background-task', './with-android-config'],
  },
};
