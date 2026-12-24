# Guardly Child for Android

The child app pairs with an existing Guardly child profile. Use an Android 13 or newer test phone and a local Expo development build. Android 13 supplies the Ed25519 provider used to verify policies. [Android signature algorithms](https://developer.android.com/reference/java/security/Signature)

## Install and run on Nobara

1. Install the Android tools and JDK. Download the Linux **Command line tools only** zip and extract it so that `sdkmanager` is at `$HOME/Android/Sdk/cmdline-tools/latest/bin/sdkmanager`. [Android command-line tools](https://developer.android.com/studio#command-line-tools-only)

   ```bash
   sudo dnf install java-17-openjdk-devel android-tools unzip
   export JAVA_HOME=/usr/lib/jvm/java-17-openjdk
   "$JAVA_HOME/bin/javac" -version
   export ANDROID_HOME="$HOME/Android/Sdk"
   export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH"
   sdkmanager --licenses
   sdkmanager "platform-tools" "platforms;android-37.0" "build-tools;37.0.0" "build-tools;36.0.0" "ndk;27.1.12297006" "cmake;3.22.1"
   ```

   The SDK versions come from the installed React Native 0.88.1 build configuration.

   If Nobara installs `temurin-17-jdk`, set `JAVA_HOME` to its installed JDK directory instead. Use `rpm -ql temurin-17-jdk | awk '/\/bin\/javac$/ { print; exit }'` to find the compiler. The directory before `/bin/javac` is the JDK directory. The shell exports apply to the current terminal. To let Gradle find the SDK from a new terminal, put `sdk.dir=/home/<your-user>/Android/Sdk` in the generated `android/local.properties` file after prebuild. A clean prebuild can remove that file.

2. From the repo root, start the existing API and dashboard. The defaults are API port 8001 and dashboard port 3000.

   ```bash
   bun install --frozen-lockfile
   docker compose up -d --build api dashboard
   ```

   Configure a persistent Ed25519 private key using the API's existing `POLICY_SIGNING_PRIVATE_KEY` and `POLICY_SIGNING_KID` environment settings before the first pairing. The app pins the public key it gets at pairing. With the API's ephemeral development key, an API restart invalidates the pin and requires revoking and pairing the phone again. Generate a local key with `openssl genpkey -algorithm ED25519 -out /path/outside/repo/guardly-policy.pem` and configure the PEM using escaped newlines in your local API environment. Keep the private key outside version control. Docker Compose also accepts these settings in the optional, git-ignored `apps/api/.env.policy-signing.local` file. Entries in the main API environment file take precedence. Run `docker compose up -d api` after changing the key configuration, then re-pair any device enrolled with the old key.

3. Enable **Developer options → USB debugging** on the phone, connect it via USB, and approve its authorization prompt. The serial should display as `device`.

   ```bash
   adb devices
   adb reverse tcp:8001 tcp:8001
   adb reverse tcp:8081 tcp:8081
   cd apps/child-mobile
   cp .env.example .env.local
   GUARDLY_LOCAL_HTTP=1 bunx expo prebuild --platform android
   bun run android --device
   ```

   If you run the API directly on port 8000, change `.env.local` to `http://127.0.0.1:8000/api/v1` and use `adb reverse tcp:8000 tcp:8000`. The HTTP toggle is for local native builds and the JS client accepts HTTP only for loopback in development. Use HTTPS for other environments. To restart Metro for an installed development build, run `bun run start --localhost`. See the [Expo development build guide](https://docs.expo.dev/develop/development-builds/create-a-build/).

## Everyday USB testing

After installing the Android development build once, start Docker as usual, then start the phone development session from the repo root:

```bash
docker compose up -d api dashboard
bun run dev:child
```

The first command starts the backend and dashboard. The second runs the child app's Metro server on port 8082 and restores USB port forwarding whenever the phone reconnects. Keep the terminal open. The command opens the installed Guardly Child app once Metro and USB forwarding are ready. If the launcher asks for the development server, enter `http://127.0.0.1:8082`. If Guardly Child Metro is already running on 8082, the command reuses it. If multiple devices are connected, set `ANDROID_SERIAL` to the serial shown by `adb devices`.

Press Ctrl+C to stop the forwarding watcher and any Metro instance this command started. Docker and a reused Metro session stay running. Use the native build steps above when installing for the first time or after changing Kotlin, native dependencies, or native configuration.

## Physical-device checklist

| Test | Steps and expected result |
| --- | --- |
| Pair | In the dashboard create or select a child, then generate an Android pairing code. In Guardly Child enter the code. Confirm the same device appears under the child on the web. |
| Permissions | Open Protection setup. Grant usage access, grant display over apps, then start screen-time protection. Start website protection and approve Android's VPN prompt. Confirm both services appear active. APK installation and Metro use USB debugging. If you want to simulate an API failure while staying connected to Metro, run `adb reverse --remove tcp:8001` and restore the mapping afterward. |
| App restriction | Pick an installed app in the dashboard using its exact Android package name. Add a block, tap **Sync now** on the phone, then open the target app. Look for Guardly's overlay. Return home, reopen the target app, then remove it from Recents and reopen it again. The overlay should return each time. Confirm the dashboard receives a blocked attempt, then remove the rule and verify access after another sync. |
| Website restriction | Use an ordinary test domain such as `example.org`. For this test use the system DNS resolver and a fresh browser connection. Confirm the domain initially resolves, add a rule in the dashboard, sync, and confirm a fresh lookup fails while an unrelated domain works. Remove the rule, sync, and repeat with a fresh lookup after any cached DNS response expires. |
| Limits and schedules | Set a one-minute limit on a test app and launch it until the overlay appears. Repeat with a daily limit, then with a schedule covering the current time. Use a temporary extension or schedule lift and confirm the new access after sync. |
| Activity | Open an ordinary app for at least one minute, switch apps, then sync. Check the child's dashboard activity for the app and earlier blocked attempts. |
| Offline and restart | Unplug USB to interrupt API access. Confirm cached restrictions still apply, close and reopen the child UI, then reconnect USB and sync. Check pairing, policy version and queued events. Android force-stop or reboot may require opening Guardly and restarting protection. |
| Permission loss | Revoke usage access or display permission in Android Settings, then reopen Guardly and sync. Check the changed phone and dashboard status. Disconnect the VPN and repeat for website protection. |
| Revocation | Revoke the device from the parent dashboard. Tap **Sync now** on the phone. Confirm the pairing screen returns, protection services stop and the previous session cannot sync. |

In Standard mode, Android users can remove permissions and stop services. App restrictions rely on foreground usage events and an overlay, with system settings, launcher and essential apps exempt. DNS protection covers ordinary queries using the VPN resolver. Encrypted browser resolvers, strict Private DNS, direct IP connections, already cached addresses, another VPN, and network configurations requiring TCP DNS can prevent filtering. Restart website protection from setup if changing networks stops the VPN. Scope includes package-level usage and blocked attempts. The app sends neither allowed browsing history nor page contents. Background sync runs on the Android scheduler and can be delayed. Use **Sync now** during a demonstration.

## Checks

```bash
cd apps/child-mobile
bun run typecheck
bun run lint
bunx expo prebuild --platform android --no-install
bunx expo export --platform android --output-dir /tmp/guardly-child-export
cd android
./gradlew :guardly-protection:testDebugUnitTest :app:assembleDebug
```

## Android managed app-blocking pilot

Use an authorized spare phone or emulator. The existing Android Standard mode remains available for a normal install. The managed pilot requires Guardly itself to be enrolled as Android Device Owner and a fresh Android pairing code after enrollment.

1. Build and install the Android development APK. Use a test device that meets Android's ADB Device Owner prerequisites, including no configured accounts, secondary users, or work profile. If Android refuses provisioning, check its error before considering a reset. [Android Enterprise testing guide](https://developer.android.com/work/guide#provision_a_fully_managed_device)
2. On that test device, enroll Guardly using `adb shell dpm set-device-owner com.guardly.child/com.guardly.protection.GuardlyDeviceAdminReceiver`. Skip this command on your everyday phone. Keep ADB enabled during the pilot.
3. Pair to the dashboard with a fresh Android code and check that the device reports the `DEVICE_OWNER` tier. Add a basic **Block** rule for a regular installed app, such as Telegram. Sync and check that Android blocks the app even without Usage Access or overlay permission.
4. Try opening the target app after a reboot and while offline. Verify that ordinary Settings cannot unsuspend it. Then remove the rule, sync, and confirm the app opens again. Delete the device pairing only after confirming that the phone can reach the server and release the blocks.

This pilot applies explicit, unscheduled app blocks to eligible apps. System apps, launchers, the default dialer and keyboard, and parent-exempt packages stay outside the suspension set. Managed per-app limits, schedules, device-wide time limits, unattended re-enrollment, production QR provisioning, and managed exit need separate validation. Policy revocation can release Guardly's app suspensions on sync. It does not unenroll the phone as Device Owner.

### Cloud test for the managed pilot

Pushing the test files to `feat/android-managed-mode` starts **Test Android managed blocking** in GitHub Actions. The job uses a fresh Android 13 emulator and a disposable app. It enrolls Guardly, invokes its native blocking code from test instrumentation, checks Android's suspension state and launch behavior, then restores access. The cloud test uses no Azure credentials or personal phone. Dashboard delivery and Android Go compatibility are separate tests.
