#!/usr/bin/env bash
# Builds the Google Play bundle: the updater compiled out, the install permission dropped, signed by key.properties.
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
android="$repo/src-tauri/gen/android"
manifest="$android/app/src/main/AndroidManifest.xml"
props="$android/app/key.properties"

if [ ! -f "$props" ]; then
    echo "play-bundle: $props is missing; Play refuses a bundle that is not signed with the upload key" >&2
    exit 1
fi
if ! git -C "$repo" diff --quiet -- "$manifest"; then
    echo "play-bundle: the Android manifest has uncommitted changes; commit or drop them first" >&2
    exit 1
fi

# Play allows a store app neither to update itself nor to install packages, so both leave this build alone.
trap 'git -C "$repo" checkout -- "$manifest"' EXIT
sed -i -e '/android.permission.REQUEST_INSTALL_PACKAGES/d' "$manifest"
export KARASU_NO_SELF_UPDATE=1
# The release job's size profile, so a Play install is as small as a GitHub one.
export CARGO_PROFILE_RELEASE_LTO=fat CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1 CARGO_PROFILE_RELEASE_OPT_LEVEL=s

cd "$repo"
npx tauri android build --aab

bundle="$(ls -t "$android"/app/build/outputs/bundle/*/*.aab | head -1)"
if unzip -p "$bundle" base/manifest/AndroidManifest.xml | grep -aq REQUEST_INSTALL_PACKAGES; then
    echo "play-bundle: $bundle still asks for REQUEST_INSTALL_PACKAGES" >&2
    exit 1
fi
# Play refuses an update whose libraries only fit 4 KB pages.
bash "$repo/scripts/release/check-page-size.sh" "$bundle"
echo "play-bundle: $bundle"
