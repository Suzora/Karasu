#!/usr/bin/env bash
# Fails when a 64-bit library in the APKs or bundles named is not aligned for Android's 16 KB pages.
set -euo pipefail

if [ $# -eq 0 ]; then
    echo "check-page-size: name at least one .apk or .aab" >&2
    exit 1
fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
failed=0
for archive in "$@"; do
    # An APK keeps its libraries under lib/, a bundle under base/lib/; a 32-bit ABI only ever meets 4 KB pages.
    unzip -Z1 "$archive" > "$tmp/names"
    libs="$(grep -E '(^|/)lib/(arm64-v8a|x86_64)/[^/]+\.so$' "$tmp/names" || true)"
    if [ -z "$libs" ]; then
        echo "check-page-size: $archive holds no 64-bit library, nothing to check"
        continue
    fi
    while IFS= read -r lib; do
        unzip -p "$archive" "$lib" > "$tmp/lib.so"
        aligns="$(readelf -lW "$tmp/lib.so" | awk '$1 == "LOAD" { print $NF }')"
        if [ -z "$aligns" ]; then
            echo "check-page-size: $archive: $lib has no LOAD segment to read" >&2
            failed=1
        fi
        for align in $aligns; do
            if (( align < 0x4000 )); then
                echo "check-page-size: $archive: $lib is aligned to $align, Android's 16 KB pages need 0x4000" >&2
                failed=1
                break
            fi
        done
    done <<< "$libs"
done
[ "$failed" -eq 0 ] && echo "check-page-size: every 64-bit library is aligned for 16 KB pages"
exit "$failed"
