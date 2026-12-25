#!/bin/bash
# Builds the engine from a source folder without network: build-engine.sh <source> <output> <patch>; JOBS is the cores.
set -euo pipefail
# Mozilla's sources name themselves in error messages, so another build folder would give another file.
src=$1 out=$2 patch=$3 root=/builds/worker/checkouts
mkdir -p "$root" "$out"; (shopt -s dotglob; cp -a "$src"/* "$root/")
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0='*'
# A copy of the compiler's library cache, since this user may not write to the installed one.
export HOME=/tmp EM_CACHE=/tmp/em-cache; cp -r /usr/share/emscripten/cache "$EM_CACHE"; chmod -R u+w "$EM_CACHE"
git -C "$root" apply "$patch"
cd "$root/inference/scripts"
# Mozilla's own build steps; only the download of submodules and of its compiler before them is left out.
touch /tmp/no-emsdk.sh
python3 - <<'P'
import argparse, importlib.util, os, sys
sys.path.insert(0, os.getcwd())
spec = importlib.util.spec_from_file_location("build_wasm", "build-wasm.py")
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)
build.EMSDK_ENV_PATH = "/tmp/no-emsdk.sh"
build.build_bergamot(argparse.Namespace(clobber=False, fast=False, debug=False, j=int(os.environ.get("JOBS", "0")) or None))
P
cp "$root"/inference/build-wasm/bergamot-translator.{wasm,js} "$out/"
