# AUR submission

What is here, and what the maintainer does by hand. Nothing is on the AUR yet.
The AUR holds no programs, only build files: each package is a small git
repository with a `PKGBUILD` and its `.SRCINFO`, and the user's machine does
the rest.

| Package | Takes | Updates inside Karasu |
| --- | --- | --- |
| `karasu-bin` | the `.deb` of the newest Stable, repacked | announced, never installed |
| `karasu` | the source of the newest Stable | compiled out |
| `karasu-git` | the source on `main`, which is what a Nightly is made of | compiled out |

The suffixes are the AUR's own rule: none for a build from a released source,
`-bin` for a prebuilt program, `-git` for a build of the latest commit. The
three conflict with each other, so pacman offers to swap one for another.

The source builds set `KARASU_NO_SELF_UPDATE`: the app neither checks for
updates nor offers one, Settings hides the Updates card, and About says that
updates come from elsewhere. `karasu-bin` is the released program unchanged,
which looks for a new version and says so, but installs one only as an
AppImage.

## The script

`scripts/release/arch-packages.sh` needs Docker and nothing else; everything
runs in a fresh Arch container.

- `check` compares each `.SRCINFO` with its `PKGBUILD` and downloads the
  sources against their checksums. A pull request that touches this folder
  runs it.
- `fill v1.86.0` points `karasu` and `karasu-bin` at that Stable: version,
  checksums and `.SRCINFO`.
- `build karasu-bin` builds one package, installs it, starts it and fails when
  it does not stay up. The result lands in `packaging/aur/out/`.
- `repack` is the release job's step. It turns the `.deb` the job has just
  built into the `Karasu_<version>_x86_64.pkg.tar.zst` every release carries.

## The one-time submission

On 2026-12-22 the AUR had closed its registration for new accounts, with no
date for opening it again. Until then the README points paru at this folder,
which it reads as a repository of its own.

1. Create an account on <https://aur.archlinux.org> and add an SSH key to it.
2. For each package, clone its empty repository, which creates it:
   `git clone ssh://aur@aur.archlinux.org/karasu-bin.git`
3. Copy that package's `PKGBUILD` and `.SRCINFO` in, and add a `LICENSE` file
   with the 0BSD text, which the AUR recommends for the build files themselves.
4. Commit the three files and push to `master`.
5. Name the AUR in the README's Arch Linux part and on the website, which both
   say today that the packages are built from this repository.

## Every Stable after that

1. The release starts the `Arch packages` workflow with its tag. Download the
   `karasu` and `karasu-bin` artifacts of that run: each holds the filled
   `PKGBUILD`, its `.SRCINFO` and the package that was built and started.
2. Copy the two files into the package's AUR repository, commit and push.
3. Bring this folder along: `scripts/release/arch-packages.sh fill v1.86.0`,
   then a commit on `main`. It builds no Nightly, and it is what offers the new
   version to everyone whose paru reads this folder.

`karasu-git` needs a push only when the build itself changes, because
`pkgver()` reads the version from the source. A helper rebuilds it on its own
only when asked to look at development packages (`paru -Syu --devel`).

## Moving over from the AppImage

The packages read the same data folder and the same sign-in, so nothing has to
be moved. Delete the AppImage and the menu entry made for it, because an entry
in the home folder hides the package's. Someone on the Nightly takes
`karasu-git`: the other two would take them back to the last Stable, and a
database that a newer version has migrated is not meant for an older one (both
were on format 22 on 2026-12-22).
