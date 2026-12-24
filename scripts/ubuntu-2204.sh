#!/usr/bin/env bash
# Runs one command from the repo root inside Ubuntu 22.04, whose glibc 2.35 is the oldest a Linux build supports.
set -euo pipefail

if [ $# -eq 0 ]; then
    echo "usage: scripts/ubuntu-2204.sh <command> [args...]" >&2
    exit 2
fi

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Pinned by digest, since the release's signing key passes through it; apt still installs today's packages.
case "${KARASU_UBUNTU:-2204}" in
    2204) ubuntu="ubuntu:22.04@sha256:f8094bc50f643efc04935a4bc01e4050c7e117cfaefc6653c8215aa876f7762f" ;;
    2404) ubuntu="ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09" ;;
    *) echo "KARASU_UBUNTU is 2204 or 2404, not '$KARASU_UBUNTU'" >&2; exit 2 ;;
esac
image="karasu-ubuntu-${KARASU_UBUNTU:-2204}"

# Two registries for one digest: either turns a shared runner away now and then ("429 Too Many Requests").
base=""
for wait in 5 20 0; do
    for registry in public.ecr.aws/docker/library docker.io/library; do
        if docker image inspect "$registry/$ubuntu" > /dev/null 2>&1 || docker pull --quiet "$registry/$ubuntu" > /dev/null; then
            base="$registry/$ubuntu"
            break 2
        fi
    done
    sleep "$wait"
done
[ -n "$base" ] || { echo "no registry handed out $ubuntu" >&2; exit 1; }

# The build and test packages, plus the tools a runner has and a bare image lacks; 24.04 brings a user of its own.
docker build --quiet --tag "$image" --build-arg "BASE=$base" --build-arg "UID=$(id -u)" - > /dev/null <<'EOF'
ARG BASE
FROM $BASE
ARG UID
RUN export DEBIAN_FRONTEND=noninteractive \
 && apt-get -o Acquire::Retries=5 update -qq \
 && apt-get -o Acquire::Retries=5 install -y -qq --no-install-recommends \
    build-essential ca-certificates curl desktop-file-utils file git patchelf pkg-config rpm wget xdg-utils \
    libdbus-1-dev libglib2.0-dev libgtk-3-dev librsvg2-dev libssl-dev libwebkit2gtk-4.1-dev \
 && (userdel --remove ubuntu 2> /dev/null || true) \
 && useradd --create-home --uid "$UID" builder
EOF

# Rust and Node come from the host, already pinned there, and are mounted at their own paths.
sysroot="$(cd "$repo/src-tauri" && rustc --print sysroot)"
node="$(dirname "$(dirname "$(readlink -f "$(command -v node)")")")"
cargo_home="${CARGO_HOME:-$HOME/.cargo}"
mkdir -p "$cargo_home/registry" "$cargo_home/git"

# Passed on by name, so a value never reaches the command line; an unset one stays unset.
env_flags=()
for name in $(compgen -e | grep -E '^(CI|GITHUB_ACTIONS|NO_STRIP|CARGO_(INCREMENTAL|TERM_COLOR|PROFILE_.*)|TAURI_SIGNING_.*)$'); do
    env_flags+=(--env "$name")
done

exec docker run --rm --init --user "$(id -u)" \
    --volume "$repo:$repo" --workdir "$repo" \
    --volume "$sysroot:$sysroot:ro" --volume "$node:$node:ro" \
    --volume "$cargo_home/registry:$cargo_home/registry" --volume "$cargo_home/git:$cargo_home/git" \
    --env "CARGO_HOME=$cargo_home" --env "PATH=$sysroot/bin:$node/bin:/usr/local/bin:/usr/bin:/bin" \
    "${env_flags[@]}" \
    "$image" "$@"
