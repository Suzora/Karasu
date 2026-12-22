#!/usr/bin/env bash
# Installs the built .deb and .rpm on the distributions they are for and fails when the app does not stay up there.
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
bundle="$repo/src-tauri/target/release/bundle"
seconds="${SMOKE_SECONDS:-25}"
# Ubuntu 22.04 is the oldest supported base, so it also proves that the binary asks for no newer glibc.
images=(
    public.ecr.aws/docker/library/ubuntu:22.04
    public.ecr.aws/docker/library/ubuntu:26.04
    registry.fedoraproject.org/fedora:44
)

# Exit 100 is a mirror or the setup failing; anything else that is not 0 is the package's own fault.
payload=$(cat <<'EOF'
set -u
try() { for n in 1 2 3; do timeout 240 "$@" > /tmp/step.log 2>&1 && return 0; sleep 10; done; tail -20 /tmp/step.log; return 1; }
if command -v apt-get > /dev/null; then
  export DEBIAN_FRONTEND=noninteractive
  pkg=$(ls -t /bundle/deb/*.deb | head -n 1)
  try apt-get update -q || exit 100
  # Resolved before anything else is installed, so a dependency this release does not have is the package's fault.
  apt-get install -s --no-install-recommends "$pkg" > /tmp/step.log 2>&1 || { tail -20 /tmp/step.log; echo "SMOKE FAIL: the .deb does not resolve"; exit 1; }
  try apt-get install -y --no-install-recommends --download-only "$pkg" || exit 100
  apt-get install -y --no-install-recommends "$pkg" > /tmp/step.log 2>&1 || { tail -20 /tmp/step.log; echo "SMOKE FAIL: the .deb does not install"; exit 1; }
  need=$(ldd /usr/bin/karasu | grep 'not found') && { echo "SMOKE FAIL: $need"; exit 1; }
  try apt-get install -y --no-install-recommends xvfb dbus procps ca-certificates libegl1 libgl1 libegl-mesa0 libgl1-mesa-dri || exit 100
else
  pkg=$(ls -t /bundle/rpm/*.rpm | head -n 1)
  dnf="dnf -y --disablerepo=fedora-cisco-openh264 --setopt=install_weak_deps=False install"
  try $dnf --downloadonly "$pkg" || { grep -q -i 'nothing provides\|conflicts with' /tmp/step.log && { echo "SMOKE FAIL: the .rpm does not resolve"; exit 1; }; exit 100; }
  $dnf "$pkg" > /tmp/step.log 2>&1 || { tail -20 /tmp/step.log; echo "SMOKE FAIL: the .rpm does not install"; exit 1; }
  need=$(ldd /usr/bin/karasu | grep 'not found') && { echo "SMOKE FAIL: $need"; exit 1; }
  try $dnf xorg-x11-server-Xvfb mesa-dri-drivers mesa-libEGL mesa-libGL dbus-daemon procps-ng shadow-utils util-linux || exit 100
fi
useradd -m smoke && mkdir -p -m 700 /tmp/xdg && chown smoke /tmp/xdg || exit 100
Xvfb :99 -screen 0 1600x1000x24 > /tmp/xvfb.log 2>&1 &
sleep 2
cat > /tmp/probe.sh <<'PROBE'
/usr/bin/karasu > /tmp/app.log 2>&1 &
pid=$!
for s in $(seq "$SMOKE_SECONDS"); do sleep 1; kill -0 "$pid" 2> /dev/null || break; done
if kill -0 "$pid" 2> /dev/null; then echo "main=alive"; else wait "$pid"; echo "main=exited rc=$?"; fi
echo "webprocess=$(pgrep -c '^WebKitWebProc')"
PROBE
runuser -u smoke -- env XDG_RUNTIME_DIR=/tmp/xdg HOME=/home/smoke DISPLAY=:99 SMOKE_SECONDS="$SMOKE_SECONDS" \
  dbus-run-session -- bash /tmp/probe.sh > /tmp/probe.log 2> /dev/null
cat /tmp/probe.log
if grep -q '^main=alive$' /tmp/probe.log && ! grep -q '^webprocess=0$' /tmp/probe.log \
  && ! grep -E -q 'cannot open shared object|undefined symbol|panicked' /tmp/app.log; then
  echo "SMOKE OK"; exit 0
fi
echo "SMOKE FAIL"; tail -n 40 /tmp/app.log; exit 1
EOF
)

failed=()
tested=0
for image in "${images[@]}"; do
    echo "== $image"
    if ! docker image inspect "$image" > /dev/null 2>&1 && ! timeout 150 docker pull -q "$image" && ! timeout 150 docker pull -q "$image"; then
        echo "::warning::could not pull $image; the packages were not tested there"
        continue
    fi
    code=0
    docker run --rm --init --volume "$bundle:/bundle:ro" --env "SMOKE_SECONDS=$seconds" "$image" bash -c "$payload" || code=$?
    case $code in
        0) tested=$((tested + 1)) ;;
        100) echo "::warning::the setup did not finish on $image; the packages were not tested there" ;;
        *) failed+=("$image") ;;
    esac
done

if [ ${#failed[@]} -gt 0 ]; then
    echo "::error::the package did not install or stay up on: ${failed[*]}"
    exit 1
fi
echo "installed and started on $tested of ${#images[@]} image(s)"
