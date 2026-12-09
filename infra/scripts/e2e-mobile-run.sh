#!/usr/bin/env bash
# TG-361: runs the Maestro flows against the E2E API from a disposable Android emulator.
#
# It is called from the `script:` of android-emulator-runner, which runs every line of that input
# as a separate command, so anything with a loop or a function lives here instead.
# Needs: a booted emulator, the isolated API on the host (docker-compose.e2e.yml, port 8000),
# `maestro` on the PATH and the release APK built with EXPO_PUBLIC_E2E_BUILD=true.
set -euo pipefail

APK="${E2E_APK:-frontend/android/app/build/outputs/apk/release/app-release.apk}"
OUT="${RUNNER_TEMP:-/tmp}/e2e-mobile"
COMPOSE="infra/docker-compose.e2e.yml"
FLOWS="events chat quiz-apod"
mkdir -p "$OUT"

# Registered first, so even a failure of the setup below leaves its logs for the artifacts.
record_pid=''
flow=''
stop_recording() {
  if [ -n "$record_pid" ]; then
    adb shell pkill -INT screenrecord || true
    wait "$record_pid" || true
    adb pull /sdcard/perseida-e2e.mp4 "$OUT/$flow.mp4" || true
    record_pid=''
  fi
}
cleanup() {
  # A flow that fails while airplane mode is on must not leave it on.
  adb shell settings put global airplane_mode_on 0 || true
  adb shell am broadcast -a android.intent.action.AIRPLANE_MODE --ez state false || true
  stop_recording
  # Kept for the failure artifacts: what the app and the system logged during the run.
  adb logcat -d -t 5000 > "$OUT/logcat.txt" || true
}
trap cleanup EXIT

adb root
adb wait-for-device

# The flows were written for a 320x640 dp screen (the Agenda list is short and the tab bar hides
# its last row, so they scroll by percentages of the screen).
adb shell wm size 320x640
adb shell wm density 160

# The disposable emulator may reach only itself and the host gateway (the E2E API).
adb shell iptables -N PERSEIDA_E2E
adb shell iptables -A PERSEIDA_E2E -o lo -j ACCEPT
adb shell iptables -A PERSEIDA_E2E -d 10.0.2.2 -j ACCEPT
adb shell iptables -A PERSEIDA_E2E -j REJECT
adb shell iptables -I OUTPUT 1 -j PERSEIDA_E2E
adb shell ip6tables -N PERSEIDA_E2E
adb shell ip6tables -A PERSEIDA_E2E -o lo -j ACCEPT
adb shell ip6tables -A PERSEIDA_E2E -j REJECT
adb shell ip6tables -I OUTPUT 1 -j PERSEIDA_E2E

# Prove the isolation before trusting any result: the API answers, the Internet does not.
# Right after `adb root` the emulator network may need a few seconds, so the first check retries.
api_reachable=false
for _ in $(seq 1 20); do
  if adb shell "echo | toybox nc -w 5 10.0.2.2 8000" >/dev/null 2>&1; then
    api_reachable=true
    break
  fi
  sleep 3
done
if [ "$api_reachable" != true ]; then
  echo "::error::The emulator cannot reach the E2E API at 10.0.2.2:8000"
  exit 1
fi
if adb shell "echo | toybox nc -w 5 1.1.1.1 443" >/dev/null 2>&1; then
  echo "::error::The emulator reached 1.1.1.1:443: the network isolation is not working"
  exit 1
fi
echo "Network isolation verified: API reachable, Internet blocked"

adb install "$APK"

for flow in $FLOWS; do
  # Each flow starts from the same data.
  docker compose -f "$COMPOSE" run --rm --no-deps seed
  adb shell rm -f /sdcard/perseida-e2e.mp4
  adb shell screenrecord /sdcard/perseida-e2e.mp4 &
  record_pid=$!
  maestro test "frontend/.maestro/$flow.yaml"
  # The chat history is checked only after its flow passed: a failed flow leaves no history to read.
  if [ "$flow" = chat ]; then
    python3 frontend/.maestro/check_chat_history.py
  fi
  stop_recording
done
