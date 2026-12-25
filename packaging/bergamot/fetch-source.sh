#!/bin/bash
# Fetches Mozilla's source at one commit, with the submodules the wasm build compiles: fetch-source.sh <commit> <folder>
set -euo pipefail
commit=$1 dir=$(realpath -m "$2") third=inference/marian-fork/src/3rd_party
git init -q "$dir"; cd "$dir"
git remote add origin https://github.com/mozilla/translations.git
git fetch -q --depth 1 origin "$commit"; git checkout -q FETCH_HEAD
[ "$(git rev-parse HEAD)" = "$commit" ]
git config core.abbrev 8 # The version text carries the short commit, whose length git picks by the size of the history.
# Only these are active, so CMake's own "submodule update --recursive" finds all it asks for and needs no network.
for m in sentencepiece intgemm onnxjs; do git config --add submodule.active "$third/$m"; done
git submodule update --init --depth 1
cd "$third/onnxjs"; git config --add submodule.active deps/eigen; git submodule update --init --depth 1
cd "$dir"; git submodule update --init --checkout --recursive; git submodule status --recursive | grep -v '^-'
