#!/usr/bin/env bash
# Checks, retargets and builds the packages in packaging/aur in a fresh Arch container, so all it needs is Docker.
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# Arch's own image in three registries, since each of them turns a busy runner away now and then.
images=(
    ghcr.io/archlinux/archlinux:base-devel
    public.ecr.aws/docker/library/archlinux:base-devel
    docker.io/library/archlinux:base-devel
)
packages=(karasu karasu-bin karasu-git)

usage() {
    echo "usage: arch-packages.sh check | fill <Stable tag> | build <package> | repack" >&2
    echo "  check   every PKGBUILD matches its .SRCINFO and its sources match their checksums" >&2
    echo "  fill    point karasu and karasu-bin at that Stable" >&2
    echo "  build   build one package, install it and start it; the result lands in packaging/aur/out" >&2
    echo "  repack  the same for the .deb a release build just wrote; the result lands beside it" >&2
    exit 2
}

# Exit 100 is a mirror failing; anything else that is not 0 is the package's own fault.
pacman_sync() {
    for _ in 1 2 3; do
        timeout 300 pacman -Syu --noconfirm --needed "$@" > /tmp/pacman.log 2>&1 && return 0
        sleep 10
    done
    tail -20 /tmp/pacman.log
    return 100
}

as_builder() { runuser -u builder -- env HOME=/home/builder "$@"; }

# Installs a built package and holds it to what a user sees: it resolves, links, and stays up without a panic.
try_package() {
    pacman_sync namcap xorg-server-xvfb || return 100
    pacman -U --noconfirm "$1" > /tmp/pacman.log 2>&1 || { tail -20 /tmp/pacman.log; echo "FAIL: it does not install"; return 1; }
    namcap "$1" || true
    if ldd /usr/bin/karasu | grep 'not found'; then echo "FAIL: a library is missing"; return 1; fi
    local code=0
    as_builder dbus-run-session -- timeout 20 xvfb-run -a karasu > /tmp/app.log 2>&1 || code=$?
    if [ "$code" != 124 ] || grep -E 'panicked|cannot open shared object|undefined symbol' /tmp/app.log; then
        tail -40 /tmp/app.log
        echo "FAIL: it did not stay up (exit $code)"
        return 1
    fi
    echo "OK: installed, and running until it was stopped"
}

in_container() {
    useradd -m builder
    echo 'builder ALL=(ALL) NOPASSWD: ALL' > /etc/sudoers.d/builder
    cp -r /aur /home/builder/aur
    chown -R builder: /home/builder/aur
    cd /home/builder/aur

    case "$1" in
        check)
            pacman_sync git namcap
            local failed=0
            for name in "${packages[@]}"; do
                echo "== $name"
                (
                    cd "$name"
                    as_builder makepkg --printsrcinfo | diff -u .SRCINFO - || { echo "FAIL: .SRCINFO is stale; run makepkg --printsrcinfo > .SRCINFO"; exit 1; }
                    namcap PKGBUILD | tee /tmp/namcap.log
                    ! grep -q ' E: ' /tmp/namcap.log || exit 1
                    as_builder makepkg --verifysource --nodeps
                ) || failed=1
            done
            return "$failed"
            ;;
        fill)
            pacman_sync pacman-contrib
            local full
            full=$(curl -fsSL "https://github.com/Suzora/Karasu/releases/download/$2/SHA256SUMS.txt" | tr -d '\r' | sed -n 's/^.*  Karasu_\([0-9.]*\)_amd64\.deb$/\1/p')
            [ -n "$full" ] || { echo "release $2 lists no .deb"; return 1; }
            for name in karasu karasu-bin; do
                sed -i -e "s/^pkgver=.*/pkgver=$full/" -e 's/^pkgrel=.*/pkgrel=1/' "$name/PKGBUILD"
                [ "$(vercmp "$full" 1.86)" -lt 0 ] || sed -i -e '/^depends+=/d' -e '/^# The tray up to 1\.85\.0/d' "$name/PKGBUILD"
                (cd "$name" && as_builder updpkgsums && as_builder makepkg --printsrcinfo > .SRCINFO)
                cp "$name/PKGBUILD" "$name/.SRCINFO" "/aur/$name/"
            done
            echo "karasu and karasu-bin are at $full"
            ;;
        build)
            pacman_sync git
            cd "$2"
            as_builder makepkg --syncdeps --noconfirm
            as_builder makepkg --printsrcinfo > .SRCINFO
            try_package "$(ls "$PWD/$2"-*.pkg.tar.zst)"
            mkdir -p "/out/$2"
            cp PKGBUILD .SRCINFO "$2"-*.pkg.tar.zst "/out/$2/"
            ;;
        repack)
            cd karasu-bin
            cp /deb/*.deb "Karasu_$2_amd64.deb"
            sed -i -e "s/^pkgver=.*/pkgver=$2/" -e '/^depends+=/d' PKGBUILD
            as_builder makepkg --nodeps --skipinteg
            local built code=0
            built=$(ls "$PWD"/karasu-bin-*.pkg.tar.zst)
            try_package "$built" || code=$?
            # A mirror that is down leaves the package untested, not unbuilt; a package that fails is not handed on.
            if [ "$code" = 100 ]; then echo "::warning::could not set up the Arch test; the package was not tried"; elif [ "$code" != 0 ]; then return "$code"; fi
            cp "$built" "/out/Karasu_$2_x86_64.pkg.tar.zst"
            ;;
    esac
}

mode="${1:-}"
if [ -n "${KARASU_ARCH_CONTAINER:-}" ]; then
    # Root in here writes to both; the caller has to be able to remove the files again.
    trap 'chown -R "$HOST_OWNER" /out /aur 2> /dev/null || true' EXIT
    # Called bare: behind an || the shell would ignore every failing command inside it.
    in_container "$@"
    exit
fi

out="$repo/packaging/aur/out"
aur=ro
mounts=()
case "$mode" in
    check) set -- check ;;
    fill) [[ "${2:-}" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || usage; aur=rw ;;
    build) [[ " ${packages[*]} " == *" ${2:-?} "* ]] || usage ;;
    repack)
        bundle="$repo/src-tauri/target/release/bundle"
        out="$bundle/arch"
        full=$(sed -n 's/^pub const FULL_VERSION: &str = "\(.*\)";$/\1/p' "$repo/src-tauri/src/commands/update.rs")
        # An older bundle can lie beside the fresh one on a machine that builds more than once.
        deb="$(mktemp -d)"
        trap 'rm -rf "$deb"' EXIT
        cp "$(ls -t "$bundle"/deb/*.deb | head -n 1)" "$deb/"
        mounts=(--volume "$deb:/deb:ro")
        set -- repack "$full"
        ;;
    *) usage ;;
esac

image=
for _ in 1 2; do
    for candidate in "${images[@]}"; do
        if timeout 240 docker pull -q "$candidate"; then image="$candidate"; break 2; fi
    done
    sleep 15
done
[ -n "$image" ] || { echo "::error::no registry handed out the Arch image"; exit 1; }

mkdir -p "$out"
docker run --rm --init --env KARASU_ARCH_CONTAINER=1 --env "HOST_OWNER=$(id -u):$(id -g)" \
    --volume "$repo/scripts/release/arch-packages.sh:/arch-packages.sh:ro" \
    --volume "$repo/packaging/aur:/aur:$aur" --volume "$out:/out" ${mounts[@]+"${mounts[@]}"} \
    "$image" bash /arch-packages.sh "$@"
