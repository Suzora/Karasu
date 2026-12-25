#!/bin/bash
# Builds the translation engine's two files from Mozilla's source and checks their hashes: build.sh <empty work folder>
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd) work=$(mkdir -p "$1" && cd "$1" && pwd) image=karasu-engine
commit=eea6e5a80aa4ddd86d9cc35ce9a65b79aa3ab96d
safe=(--rm --cap-drop ALL --security-opt no-new-privileges --user "$(id -u):$(id -g)" -e HOME=/tmp)
docker build -q -t "$image" "$here"
# The containers see the work folder and nothing else of this machine.
mkdir -p "$work/out" "$work/tools"; cp "$here"/{fetch-source.sh,build-engine.sh,debian-emscripten.patch} "$work/tools/"
[ -d "$work/src" ] || docker run "${safe[@]}" -v "$work:/work" "$image" bash /work/tools/fetch-source.sh "$commit" /work/src
docker run "${safe[@]}" --network none -e JOBS="${JOBS:-4}" -v "$work/src:/work/src:ro" -v "$work/tools:/work/tools:ro" -v "$work/out:/work/out" "$image" \
  bash /work/tools/build-engine.sh /work/src /work/out /work/tools/debian-emscripten.patch
cd "$work/out" && sha256sum -c "$here/SHA256SUMS"
