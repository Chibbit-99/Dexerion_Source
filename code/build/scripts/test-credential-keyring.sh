#!/usr/bin/env bash
# Test-only real Linux Secret Service. Use a throwaway HOME for the keyring
# daemon as well as the throwaway browser profile created by Playwright.
set -euo pipefail
root="$(mktemp -d)"
trap 'rm -rf -- "$root"' EXIT
mkdir -p "$root/run" "$root/data" "$root/config"
chmod 0700 "$root/run"
export HOME="$root" XDG_RUNTIME_DIR="$root/run" XDG_DATA_HOME="$root/data" XDG_CONFIG_HOME="$root/config"
export DEX_E2E_REQUIRE_OS_VAULT=1
dbus-run-session -- bash -euc '
  printf "%s" "throwaway-ci-keyring" | gnome-keyring-daemon --unlock --components=secrets
  xvfb-run -a ./node_modules/.bin/playwright test e2e/credential-profile.spec.js
'
