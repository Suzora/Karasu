# Code signing policy

How Karasu's Windows installer gets its code signature, and who answers for
it.

## Status

**No Karasu installer is code-signed yet.** The project is applying for a
certificate from the SignPath Foundation. Until a release says otherwise in
its notes, the installer is unsigned and Windows SmartScreen may warn about
it. The rest of this page is the policy that applies from the first signed
release on:

> Free code signing provided by [SignPath.io](https://about.signpath.io),
> certificate by [SignPath Foundation](https://signpath.org).

## What gets signed

- Only files built from this repository's source by its
  [release workflow](.github/workflows/release.yml), on runners hosted by
  GitHub.
- Only Stable releases for Windows. Nightly builds stay unsigned, because
  every signature is approved by hand.
- Nothing that belongs to another project is signed as a file of its own.

Linux and Android files do not use this certificate. Every release lists the
SHA-256 checksums of its files in `SHA256SUMS.txt`, and the built-in updater
checks what it downloads by its own means.

## Team roles

| Role | Who | What they do |
| --- | --- | --- |
| Author | [Kyusetzu](https://github.com/Kyusetzu) | Changes the source |
| Reviewer | [Kyusetzu](https://github.com/Kyusetzu) | Reviews every contribution from outside the project before it is merged |
| Approver | [Kyusetzu](https://github.com/Kyusetzu) | Approves each signing request by hand |

Dependency updates that Dependabot proposes are the one exception to the
review: they merge by themselves once the automated checks pass.

## Privacy

What Karasu sends, and to whom, is in the [privacy policy](PRIVACY.md). The
Windows installer shows it before it installs anything; an update
from inside the app skips the installer's pages, this one included.

## Reporting a problem

If a signed file looks wrong, or you think a signature was misused, report it
privately as described in [SECURITY.md](SECURITY.md).
