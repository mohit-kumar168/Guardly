#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
source_dir=tests/managed-android
sdk_tools="$ANDROID_HOME/build-tools/37.0.0"
sdk_jar="$ANDROID_HOME/platforms/android-37.0/android.jar"
fixture_dir=$(mktemp -d)
trap 'rm -r -- "$fixture_dir"' EXIT

mkdir -p "$fixture_dir/classes" "$fixture_dir/dex" android/app/src/androidTest/java/com/guardly/child
cp "$source_dir/ManagedBlockingInstrumentation.java" android/app/src/androidTest/java/com/guardly/child/
# This generated Gradle project exists only for the emulator run.
if ! grep -q 'com.guardly.child.ManagedBlockingInstrumentation' android/app/build.gradle; then
  cat >> android/app/build.gradle <<'GRADLE'
android {
  defaultConfig {
    testInstrumentationRunner "com.guardly.child.ManagedBlockingInstrumentation"
  }
}
GRADLE
fi

echo "Build the test fixture APK"
javac --release 8 -cp "$sdk_jar" -d "$fixture_dir/classes" "$source_dir/FixtureActivity.java"
"$sdk_tools/d8" --min-api 33 --lib "$sdk_jar" --output "$fixture_dir/dex" \
  "$fixture_dir/classes/com/guardly/testfixture/FixtureActivity.class"
# AAPT requires the manifest basename to be AndroidManifest.xml.
cp "$source_dir/fixture-manifest.xml" "$fixture_dir/AndroidManifest.xml"
"$sdk_tools/aapt" package -f -M "$fixture_dir/AndroidManifest.xml" -I "$sdk_jar" -F "$fixture_dir/fixture-unsigned.apk"
zip -q -j "$fixture_dir/fixture-unsigned.apk" "$fixture_dir/dex/classes.dex"
"$sdk_tools/zipalign" -f 4 "$fixture_dir/fixture-unsigned.apk" "$fixture_dir/fixture-aligned.apk"
"$sdk_tools/apksigner" sign --ks android/app/debug.keystore --ks-pass pass:android \
  --key-pass pass:android --out "$fixture_dir/fixture.apk" "$fixture_dir/fixture-aligned.apk"

echo "Build Guardly and its instrumentation APK"
(cd android && ./gradlew :app:assembleDebug :app:assembleDebugAndroidTest \
  -PreactNativeArchitectures=x86_64 --max-workers=2 --console=plain)

adb install android/app/build/outputs/apk/debug/app-debug.apk
adb install android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb install "$fixture_dir/fixture.apk"

echo "Enroll Guardly on the fresh emulator"
adb shell dpm set-device-owner com.guardly.child/com.guardly.protection.GuardlyDeviceAdminReceiver

verify_policy() {
  local result adb_status=0
  # Android's pretty output hides the result code when the runner supplies a stream.
  result=$(adb shell am instrument -w -r -e operation "$1" \
    com.guardly.child.test/com.guardly.child.ManagedBlockingInstrumentation) || adb_status=$?
  printf '%s\n' "$result"
  if (( adb_status != 0 )) ||
    ! grep -Fxq "INSTRUMENTATION_RESULT: stream=$2" <<< "${result//$'\r'/}" ||
    ! grep -Fxq 'INSTRUMENTATION_CODE: -1' <<< "${result//$'\r'/}"; then
    printf 'Instrumentation failed during %s (adb exit status %s).\n' "$1" "$adb_status" >&2
    return 1
  fi
}

verify_policy block GUARDLY_BLOCK_OK
echo "Check that Android does not open the suspended app"
adb shell am start -W -n com.guardly.testfixture/.FixtureActivity || true
adb shell dumpsys activity activities | awk '
  /topResumedActivity.*com\.guardly\.testfixture\/\.FixtureActivity/ { found = 1 }
  END { exit found }
'
adb shell input keyevent HOME
verify_policy unblock GUARDLY_UNBLOCK_OK
adb shell am start -W -n com.guardly.testfixture/.FixtureActivity
adb shell dumpsys activity activities | awk '
  /topResumedActivity.*com\.guardly\.testfixture\/\.FixtureActivity/ { found = 1 }
  END { exit !found }
'
printf '%s\n' "Managed blocking and restoration passed on the Android emulator."
