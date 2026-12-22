#!/usr/bin/env bash
# Cargo-checks the tree for every Android ABI a release ships, from Linux with the NDK toolchain exported.
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
sdk="${ANDROID_HOME:-/opt/android-sdk}"
ndk="${NDK_HOME:-$(ls -d "$sdk"/ndk/* 2> /dev/null | sort -V | tail -1)}"
if [ -z "$ndk" ] || [ ! -d "$ndk" ]; then
    echo "android-check: no NDK under $sdk/ndk; set NDK_HOME or install one with sdkmanager" >&2
    exit 1
fi

bin="$ndk/toolchains/llvm/prebuilt/linux-x86_64/bin"
# The Rust target and the prefix of its NDK compiler, which differ for 32-bit ARM alone.
targets=()
for pair in aarch64-linux-android armv7-linux-androideabi:armv7a-linux-androideabi i686-linux-android x86_64-linux-android; do
    target="${pair%%:*}"
    # API 24 matches the generated project's minSdk.
    clang="$bin/${pair##*:}24-clang"
    name="${target//-/_}"
    export "CC_$name=$clang" "CXX_$name=$clang++" "AR_$name=$bin/llvm-ar" "RANLIB_$name=$bin/llvm-ranlib"
    export "CARGO_TARGET_$(tr '[:lower:]' '[:upper:]' <<< "$name")_LINKER=$clang"
    targets+=("$target")
done
# Its own target dir, so the cross-check does not evict the desktop build's artifacts.
export CARGO_TARGET_DIR="$repo/src-tauri/target/android-check"

cd "$repo/src-tauri"
# rust-toolchain.toml brings the phone's target alone; this is silent and offline once all four are there.
rustup --quiet target add "${targets[@]}"
# One at a time: a plugin's build script writes into the shared registry folder, so two targets at once collide.
for target in "${targets[@]}"; do
    cargo check --target "$target" "$@"
done
