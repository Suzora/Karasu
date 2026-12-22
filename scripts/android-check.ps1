# Cargo-checks the tree for every Android ABI a release ships, with the NDK toolchain exported.
$ErrorActionPreference = "Stop"

$jdk = Get-ChildItem "C:\Program Files\Eclipse Adoptium" -Directory |
  Where-Object { $_.Name -like "jdk-17*" } | Select-Object -First 1
if (-not $jdk) { throw "JDK 17 not found under Eclipse Adoptium" }
$env:JAVA_HOME = $jdk.FullName

$env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA "Android\Sdk"
$ndk = Get-ChildItem (Join-Path $env:ANDROID_HOME "ndk") -Directory |
  Sort-Object Name -Descending | Select-Object -First 1
if (-not $ndk) { throw "No NDK under $env:ANDROID_HOME\ndk" }
$env:NDK_HOME = $ndk.FullName

$bin = Join-Path $env:NDK_HOME "toolchains\llvm\prebuilt\windows-x86_64\bin"
# The Rust target and the prefix of its NDK compiler, which differ for 32-bit ARM alone.
$abis = [ordered]@{
  "aarch64-linux-android"   = "aarch64-linux-android"
  "armv7-linux-androideabi" = "armv7a-linux-androideabi"
  "i686-linux-android"      = "i686-linux-android"
  "x86_64-linux-android"    = "x86_64-linux-android"
}
foreach ($target in $abis.Keys) {
  # API 24 matches the generated project's minSdk.
  $clang = Join-Path $bin "$($abis[$target])24-clang"
  $name = $target -replace "-", "_"
  Set-Item "env:CC_$name" "$clang.cmd"
  Set-Item "env:CXX_$name" "$clang++.cmd"
  Set-Item "env:AR_$name" (Join-Path $bin "llvm-ar.exe")
  Set-Item "env:RANLIB_$name" (Join-Path $bin "llvm-ranlib.exe")
  Set-Item "env:CARGO_TARGET_$($name.ToUpperInvariant())_LINKER" "$clang.cmd"
}

# Its own target dir, so cross-target churn does not dirty the desktop build or trip Defender's first-execute race on it.
$env:CARGO_TARGET_DIR = Join-Path $PSScriptRoot "../src-tauri/target/android-check"

Set-Location (Join-Path $PSScriptRoot "..\src-tauri")
# cargo reports progress on stderr, which a Stop preference turns into a terminating error at the first "Compiling" line.
$ErrorActionPreference = "Continue"
# rust-toolchain.toml brings the phone's target alone; this is offline once all four are there.
rustup --quiet target add @($abis.Keys)
# One at a time: a plugin's build script writes into the shared registry folder, so two targets at once collide.
foreach ($target in $abis.Keys) {
  cargo check --target $target @args
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
exit 0
