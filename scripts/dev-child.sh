#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

if ! command -v adb >/dev/null; then
  echo "Install Android platform-tools (adb) before starting Guardly Child." >&2
  exit 1
fi

metro_port=8082
reuse_metro=false
if ( : > "/dev/tcp/127.0.0.1/$metro_port" ) 2>/dev/null; then
  # Metro's status endpoint is shared by Expo projects. Check the listener's
  # working directory too so we never attach the phone to a different project.
  while read -r listener; do
    if [[ "$(readlink "/proc/${listener#pid=}/cwd" 2>/dev/null)" == "$PWD/apps/child-mobile" ]] &&
        [[ "$(curl -fsS --max-time 2 "http://127.0.0.1:$metro_port/status" 2>/dev/null)" == "packager-status:running" ]]; then
      reuse_metro=true
      break
    fi
  done < <(ss -H -lptn "sport = :$metro_port" 2>/dev/null | grep -oE 'pid=[0-9]+')
  if [[ "$reuse_metro" == false ]]; then
    echo "Port $metro_port is in use by a process that could not be verified as Guardly Child. Free the port and retry." >&2
    exit 1
  fi
fi

api_port=${GUARDLY_API_PORT:-8001}
adb_target=(-d)
if [[ -n "${ANDROID_SERIAL:-}" ]]; then
  adb_target=(-s "$ANDROID_SERIAL")
fi

maintain_forwarding() {
  local mappings port waiting=false ready launched=false
  local launch_url="exp+guardly-child://?__expo_url=http%3A%2F%2F127.0.0.1%3A$metro_port"
  while true; do
    if mappings=$(adb "${adb_target[@]}" reverse --list 2>/dev/null); then
      waiting=false
      ready=true
      for port in "$api_port" "$metro_port"; do
        if ! awk -v port="tcp:$port" '$2 == port && $3 == port { found=1 } END { exit !found }' <<< "$mappings"; then
          if adb "${adb_target[@]}" reverse "tcp:$port" "tcp:$port" >/dev/null 2>&1; then
            echo "Phone USB forwarding ready on port $port."
          else
            ready=false
          fi
        fi
      done
      if [[ "$ready" == true && "$launched" == false ]] &&
          [[ "$(curl -fsS --max-time 2 "http://127.0.0.1:$metro_port/status" 2>/dev/null)" == "packager-status:running" ]] &&
          adb "${adb_target[@]}" shell am start -W -a android.intent.action.VIEW -d "$launch_url" -p com.guardly.child 2>/dev/null | grep -q 'Status: ok'; then
        echo "Opened Guardly Child on the phone."
        launched=true
      fi
    elif [[ "$waiting" == false ]]; then
      echo "Waiting for a USB debugging phone. Connect and unlock it, then accept the USB debugging prompt."
      waiting=true
    fi
    sleep 2
  done
}

maintain_forwarding &
forwarding_pid=$!
trap 'kill "$forwarding_pid" 2>/dev/null || true' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

echo "Connect and unlock your USB debugging phone. The installed Guardly Child app will open when Metro is ready."
echo "If the development launcher asks for a server, enter http://127.0.0.1:$metro_port."
if [[ "$reuse_metro" == true ]]; then
  echo "Using the existing Guardly Child Metro server on port $metro_port."
  wait "$forwarding_pid"
  exit
fi

cd apps/child-mobile
EXPO_PUBLIC_API_URL="http://127.0.0.1:$api_port/api/v1" bun run start --localhost --port "$metro_port"
