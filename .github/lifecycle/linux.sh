#!/usr/bin/env bash
set -euo pipefail

# Ubuntu runner or Debian container only. No user profile is touched.
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_OS:-}" == Linux ]]
[[ $# == 3 ]]
preview="$(realpath -e "$1")"
candidate="$(realpath -e "$2")"
version="$3"

if (( EUID == 0 )); then elevate=(); else elevate=(sudo); fi
apt=("${elevate[@]}" apt-get -y --no-install-recommends)

preview_package="$(dpkg-deb -f "$preview" Package)"
candidate_package="$(dpkg-deb -f "$candidate" Package)"
[[ "$preview_package" == dexerion && "$candidate_package" == "$preview_package" ]]
[[ "$(dpkg-deb -f "$preview" Architecture)" == amd64 && "$(dpkg-deb -f "$candidate" Architecture)" == amd64 ]]
preview_version="$(dpkg-deb -f "$preview" Version)"
candidate_version="$(dpkg-deb -f "$candidate" Version)"
echo "Package metadata: $preview_package amd64 $preview_version -> $candidate_version"
dpkg --compare-versions "$preview_version" lt "$candidate_version"

# This only compares package ordering. Never force a downgrade or change
# the released package/version here.
if dpkg --compare-versions "$preview_version" gt '1.0.0'; then
  same_base="same-base 1.0.0 sorts older than the published .deb"
elif dpkg --compare-versions "$preview_version" eq '1.0.0'; then
  same_base="same-base 1.0.0 has the same ordering as the published .deb"
else
  same_base="same-base 1.0.0 sorts newer than the published .deb"
fi
printf 'APT ordering: %s -> %s is a genuine upgrade; %s.\n' "$preview_version" "$candidate_version" "$same_base" | tee -a "$GITHUB_STEP_SUMMARY"

if dpkg-query -W -f='${db:Status-Status}' dexerion 2>/dev/null | grep -q '^installed$'; then
  echo 'Lifecycle test requires a fresh runner without Dexerion preinstalled.' >&2
  exit 1
fi

run_home="$(mktemp -d)"
trap 'rm -rf -- "$run_home"' EXIT
export HOME="$run_home/home"
export XDG_CONFIG_HOME="$HOME/.config" XDG_CACHE_HOME="$HOME/.cache"
export DEX_LIFECYCLE_APPDATA="$XDG_CONFIG_HOME" DEX_LIFECYCLE_PROFILE="$XDG_CONFIG_HOME/Dexerion"
mkdir -p "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME"

check_installed() {
  [[ "$(dpkg-query -W -f='${Status} ${Version}' dexerion)" == "install ok installed $1" ]] || return 1
  command -v dexerion
}
run_stage() {
  local executable
  executable="$(check_installed "$2")"
  DEX_LIFECYCLE_STAGE="$1" DEX_LIFECYCLE_VERSION="$3" DEX_LIFECYCLE_EXECUTABLE="$executable" \
    xvfb-run -a npx --no-install playwright test e2e/installer-lifecycle.spec.js
}

"${apt[@]}" install "$preview"
run_stage preview "$preview_version" 1.0.0-preview.1
"${apt[@]}" install "$candidate"
run_stage upgraded "$candidate_version" "$version"

"${apt[@]}" remove dexerion
if command -v dexerion; then
  echo 'Uninstall did not remove the installed launcher.' >&2
  exit 1
fi
test -s "$DEX_LIFECYCLE_PROFILE/settings.json"
"${apt[@]}" install "$candidate"
run_stage reinstalled "$candidate_version" "$version"
