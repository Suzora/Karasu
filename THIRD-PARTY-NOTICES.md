# Third-party notices

Karasu is licensed under AGPL-3.0-or-later (see [LICENSE](LICENSE)). The installers, the AppImage
and the Android APK carry third-party components whose licences travel with
them, and this file is where they travel. It covers what a **shipped build** contains, not what
a development checkout does.

Three of these are here because their licences require it rather than as a
courtesy: the two fonts embedded in the frontend bundle and the translation
engine beside it. Everything else is attribution.

Facts below were read off the dependency graph, not estimated. To reproduce:

```bash
npm ls --all --json
```

```bash
cargo metadata --manifest-path src-tauri/Cargo.toml --format-version 1 --all-features
```

Neither command can see the section on data fetched at runtime, which is why
that section exists: a dataset the app downloads on first run is in no
manifest, so nothing here would have caught its absence.

---

## Fonts

Both are embedded as `woff2` in the frontend bundle, so they are redistributed
with every installer, package and APK, and with every in-app update on Windows,
in the AppImage and on Android. Their full licence texts are
reproduced at the end of this file, which is what OFL-1.1 §2 and Apache-2.0
§4(a) ask for when a font is bundled with software.

| Font | Used for | Licence |
| --- | --- | --- |
| **SN Pro** — `@fontsource/sn-pro`, latin 400 | the whole interface | [OFL-1.1](#sil-open-font-license-11--sn-pro) |
| **Kosugi Maru** — `@fontsource/kosugi-maru`, japanese 400 | `title.native`, wherever a Japanese title is shown | [Apache-2.0](#apache-license-20--kosugi-maru) |

Copyright 2024 The SN Pro Project Authors (https://github.com/supernotes/sn-pro)

Copyright 2010 The Kosugi Maru Project Authors (https://github.com/googlefonts/kosugi-maru)

Neither font is modified. Only the subset Karasu actually renders is shipped —
see the `@font-face` block in `src/app/index.css` and the note above it for why
the subsets are picked by hand.

## SQLite

The local database is SQLite, compiled into the binary through `rusqlite`'s
`bundled` feature. SQLite is **public domain**:

> The author disclaims copyright to this source code. In place of a legal
> notice, here is a blessing: May you do good and not evil.

<https://www.sqlite.org/copyright.html>

## Translation engine

Descriptions are translated on the device by Bergamot, the engine of Firefox
Translations, compiled to WebAssembly. Its two files are not Mozilla's own build but
one made for Karasu, with the Emscripten of Debian 13, from the `inference` folder of
[mozilla/translations](https://github.com/mozilla/translations) at the commit below.
A small patch lets that newer compiler take the source: it changes link settings and
the JavaScript around the engine, and none of its C++. Both files are
[MPL-2.0](https://mozilla.org/MPL/2.0/), and the text of that licence sits beside them
as `bergamot/LICENSE`. The licence asks that recipients be told where the source is.
Mozilla's is linked below. The patch, MPL-2.0 like the files it changes, and the recipe
that builds the same two files again are in
[packaging/bergamot](https://github.com/Suzora/Karasu/tree/main/packaging/bergamot)
of Karasu's own repository. F-Droid runs that recipe itself, with the Debian packages
of the day, so the hashes below may differ in its build.

| File | Version | Source |
| --- | --- | --- |
| `bergamot-translator.wasm` | v0.6.0, SHA-256 `dbe8716c0016b78239e55c956fb033466eafcea2c687f44f12bd7b208d29037d` | [eea6e5a8](https://github.com/mozilla/translations/tree/eea6e5a80aa4ddd86d9cc35ce9a65b79aa3ab96d/inference) |
| `bergamot-translator.js` | `v0.6.0+eea6e5a8`, SHA-256 `06826be149fc69406e1bc2221d08d340d55b1bf74d2636751afc5b158e9b7e81` | [eea6e5a8](https://github.com/mozilla/translations/tree/eea6e5a80aa4ddd86d9cc35ce9a65b79aa3ab96d/inference) |

These parts are compiled into the first, as far as the names and source paths it
still carries and Mozilla's build files at that commit tell. The two files bring no
licence texts for them, so those stand under [Licence texts](#licence-texts), copied
from the sources that commit pins, and for musl and Emscripten from that compiler's:

| Part | Licence |
| --- | --- |
| [Marian](https://github.com/marian-nmt/marian-dev), [intgemm](https://github.com/kpu/intgemm), [yaml-cpp](https://github.com/jbeder/yaml-cpp), [spdlog](https://github.com/gabime/spdlog), [cnpy](https://github.com/rogersce/cnpy), [phf](https://github.com/wahern/phf), [ONNX.js](https://github.com/browsermt/onnxjs), [musl](https://musl.libc.org) | MIT |
| [SentencePiece](https://github.com/google/sentencepiece), with parts of [Abseil](https://github.com/abseil/abseil-cpp) | Apache-2.0 |
| [Protocol Buffers](https://github.com/protocolbuffers/protobuf) (lite), [Darts-clone](https://github.com/s-yata/darts-clone), [CLI11](https://github.com/CLIUtils/CLI11), [umHalf](https://github.com/mozilla/translations/tree/eea6e5a80aa4ddd86d9cc35ce9a65b79aa3ab96d/inference/marian-fork/src/3rd_party/half_float) | BSD, three clauses |
| [Pathie](https://github.com/Quintus/pathie-cpp) | BSD, two clauses |
| The [HTML scanner](https://github.com/mozilla/translations/blob/eea6e5a80aa4ddd86d9cc35ce9a65b79aa3ab96d/inference/src/translator/xh_scanner.h) by Andrew Fedoniouk | Its source says "BSD license" and "(C) Andrew Fedoniouk @ terrainformatica.com", brings no licence text and does not say how many clauses |
| [Eigen](https://gitlab.com/libeigen/eigen) | MPL-2.0 |
| The [Emscripten](https://github.com/emscripten-core/emscripten) runtime, version 3.1.69 | MIT or NCSA |

## Data fetched at runtime

Not shipped in any build — downloaded on first use and cached beside the
database — but incorporated into what the app does, and so listed here for the
same reason the bundled components are. These are also entries the two
commands above structurally cannot report: they appear in no manifest.

| Data | Used for | Licence |
| --- | --- | --- |
| **anime-relations** — [erengy/anime-relations](https://github.com/erengy/anime-relations), `anime-relations.txt` | redirecting an episode number to the AniList entry it really belongs to — a continuously numbered release of a split-cour show, and specials | [CC0-1.0](https://github.com/erengy/anime-relations/blob/master/LICENSE) |
| **Language packs** by Mozilla for [Firefox Translations](https://github.com/mozilla/translations), English to each of the 32 languages in [`packs.json`](https://github.com/Suzora/Karasu/blob/main/packaging/bergamot/packs.json) | translating a description on the device | [MPL-2.0](https://mozilla.org/MPL/2.0/) |

CC0 waives copyright rather than imposing conditions, so nothing is owed for the
first. The row is a courtesy: it is the same dataset Taiga uses, it is what makes episode
25 of a combined release land on the sequel's episode 1, and a user reading
this file should be able to find out where that behaviour comes from. The
fetch itself is in `src-tauri/src/playback/relations.rs`, cached for seven
days.

The language packs come from Mozilla's own public storage, straight to the device:
Karasu ships none and passes none on. They are fetched one at a time, only when a
reader asks for a translation, and stay on the device until they are removed. The
files are the ones Firefox Translations uses, and `src-tauri/src/translation.rs`
holds the address and the SHA-256 of each. Mozilla trains them with the tools in
[mozilla/translations](https://github.com/mozilla/translations), whose README
places the models under MPL-2.0 as well.

## Rust crates

654 crates in the resolved graph, Karasu itself included, `--all-features`
across every target: the superset of what a Windows, a Linux and an Android
build each link, build tools included. The licence spread:

| Licence | Crates |
| --- | --- |
| MIT and/or Apache-2.0 (in some spelling) | 553 |
| Zlib, BSD-2-Clause, BSD-3-Clause, 0BSD, Unlicense, ISC and others, each with MIT or Apache-2.0 as a choice | 56 |
| Unicode-3.0 (the ICU family, via `url`/`idna`) | 18 |
| Several licences at once, all permissive (`aws-lc-rs`, `aws-lc-sys`, `ring`, `brotli`, `encoding_rs`, `unicode-ident`) | 6 |
| MPL-2.0 | 5 |
| BSD-3-Clause alone (`alloc-no-stdlib`, `alloc-stdlib`, `subtle`) | 3 |
| ISC alone (`libloading`, `rustls-webpki`, `untrusted`) | 3 |
| Zlib alone (`foldhash`, two versions) | 2 |
| CDLA-Permissive-2.0 (`webpki-root-certs`, `webpki-roots`) | 2 |
| BSL-1.0 (`clipboard-win`, `error-code`, behind the clipboard plugin on Windows) | 2 |
| Unlicense alone (`ksni`, the tray icon on Linux) | 1 |
| CC0-1.0 alone (`tiny-keccak`) | 1 |
| Apache-2.0 with the LLVM exception (`target-lexicon`, at build time) | 1 |
| AGPL-3.0-or-later (Karasu) | 1 |

**No GPL or LGPL-only dependency.** `r-efi` offers LGPL-2.1-or-later as one of
three options; MIT is taken.

The five MPL-2.0 crates are called out because MPL-2.0 is file-level copyleft
and asks that recipients be told where the source is. None of them is modified
here, and all are published on crates.io:

- `cssparser`, `cssparser-macros`, `selectors`, `dtoa-short`: <https://github.com/servo/rust-cssparser>, <https://github.com/servo/stylo>, <https://github.com/upsuper/dtoa-short>
- `option-ext` — <https://github.com/soc/option-ext>

## npm packages

The frontend bundle is built from the packages in `package.json`. Direct
production dependencies:

| Package | Licence |
| --- | --- |
| react, react-dom, react-router | MIT |
| @tanstack/react-query, @tanstack/react-virtual | MIT |
| zustand, i18next, react-i18next | MIT |
| tailwindcss, @tailwindcss/vite, tailwind-merge, clsx | MIT |
| @base-ui/react, with @base-ui/utils, @floating-ui/react-dom, @floating-ui/dom, @floating-ui/core, @floating-ui/utils and reselect | MIT |
| class-variance-authority | Apache-2.0 |
| d3-array, d3-scale, d3-shape, lucide-react | ISC |
| @tauri-apps/api, @tauri-apps/plugin-opener, @tauri-apps/plugin-deep-link, @tauri-apps/plugin-clipboard-manager, @tauri-apps/plugin-haptics | MIT or Apache-2.0 |
| @choochmeque/tauri-plugin-sharekit-api | MIT |
| @fontsource/sn-pro | OFL-1.1 |
| @fontsource/kosugi-maru | Apache-2.0 |

`package-lock.json` holds 139 packages it marks neither `dev` nor `devOptional`,
every platform's binaries included: MIT (83), Apache-2.0 (23), ISC (13),
MPL-2.0 (12), MIT or Apache-2.0 at choice (5), and one each of OFL-1.1, 0BSD and BSD-3-Clause.

The twelve MPL-2.0 entries are `lightningcss` and its binary for each platform,
which Tailwind v4 uses to minify CSS **at build time**. They are not in the shipped
bundle; their output is, and minified CSS is not a derivative of the minifier.

## Licence texts

Most of the above is MIT or Apache-2.0. Each package carries its own copyright
holder in its own `LICENSE`/`package.json`; the two texts themselves follow. The parts
of the translation engine and what comes under a BSD licence alone are named with their
holders, because no such file travels with them.

### The MIT License

```
Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

The holders of the parts of the translation engine that come under it:

```
Marian: Copyright (c) 2016 Marcin Junczys-Dowmunt, the University of Edinburgh, Adam Mickiewicz University
intgemm: Copyright (c) 2017--2019 University of Edinburgh, Nikolay Bogoychev, Mateusz Chudyk, Kenneth Heafield, and Microsoft Corporation
intgemm: Copyright (c) 2017 Microsoft Corporation
yaml-cpp: Copyright (c) 2008-2015 Jesse Beder.
spdlog: Copyright (c) 2016 Gabi Melman.
cnpy: Copyright (c) Carl Rogers, 2011
phf: Copyright (c) 2014-2015 William Ahern
ONNX.js: Copyright (c) Microsoft Corporation. All rights reserved.
musl: Copyright © 2005-2020 Rich Felker, et al.
Emscripten: Copyright (c) 2010-2014 Emscripten authors, see AUTHORS file.
```

### BSD licences

One text for each part, as its source spells it. The last two are Rust crates in every
build, the others are parts of the translation engine.

#### Protocol Buffers

```
Copyright 2008 Google Inc.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

    * Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.
    * Redistributions in binary form must reproduce the above
copyright notice, this list of conditions and the following disclaimer
in the documentation and/or other materials provided with the
distribution.
    * Neither the name of Google Inc. nor the names of its
contributors may be used to endorse or promote products derived from
this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

Code generated by the Protocol Buffer compiler is owned by the owner
of the input file used when generating it.  This code is not
standalone and requires a support library to be linked with it.  This
support library is itself covered by the above license.
```

#### Darts-clone

```
Copyright (c) 2008-2011, Susumu Yata
All rights reserved.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

- Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer. 
- Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution. 
- Neither the name of the <ORGANIZATION> nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

#### CLI11

```
CLI11 1.6 Copyright (c) 2017-2018 University of Cincinnati, developed by Henry
Schreiner under NSF AWARD 1414736. All rights reserved.

Redistribution and use in source and binary forms of CLI11, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer. 
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.
3. Neither the name of the copyright holder nor the names of its contributors
   may be used to endorse or promote products derived from this software without
   specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON
ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

#### umHalf

```
Copyright (c) 2006-2008,
Chris "Krishty" Maiwald, Alexander "Aramis" Gessler

All rights reserved.

Redistribution and use of this software in source and binary forms,
with or without modification, are permitted provided that the following
conditions are met:

* Redistributions of source code must retain the above
  copyright notice, this list of conditions and the
  following disclaimer.

* Redistributions in binary form must reproduce the above
  copyright notice, this list of conditions and the
  following disclaimer in the documentation and/or other
  materials provided with the distribution.

* Neither the name of the class, nor the names of its
  contributors may be used to endorse or promote products
  derived from this software without specific prior
  written permission of the Development Team.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

#### Pathie

```
Copyright © 2015, 2017 Marvin Gülker

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

1. Redistributions of source code must retain the above copyright
   notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright
   notice, this list of conditions and the following disclaimer in the
   documentation and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
“AS IS” AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

#### alloc-no-stdlib and alloc-stdlib

Both come from one repository. The second names the licence in its `Cargo.toml` and
brings no text of its own, so this is the text of the first.

```
Copyright (c) 2016 Dropbox, Inc.
All rights reserved.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

#### subtle

```
Copyright (c) 2016-2017 Isis Agora Lovecruft, Henry de Valence. All rights reserved.
Copyright (c) 2016-2024 Isis Agora Lovecruft. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

1. Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright
notice, this list of conditions and the following disclaimer in the
documentation and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
contributors may be used to endorse or promote products derived from
this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS
IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED
TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A
PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED
TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE. 
```

### SIL Open Font License 1.1 — SN Pro

```
Copyright 2024 The SN Pro Project Authors (https://github.com/supernotes/sn-pro) SNPro-Italic[wght].ttf: Copyright 2024 The SN Pro Project Authors (https://github.com/supernotes/sn-pro)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```

### Apache License 2.0 — Kosugi Maru

Also the text for every Apache-2.0 crate and package listed above.

```
                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "[]"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright 2010 The Kosugi Maru Project Authors (https://github.com/googlefonts/kosugi-maru)

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
```
