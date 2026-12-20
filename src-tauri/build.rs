fn main() {
    // Since 2.8 this puts the app manifest into the test binaries too, so a second one here fails the Windows link.
    tauri_build::build();
}
