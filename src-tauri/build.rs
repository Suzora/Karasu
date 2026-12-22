fn main() {
    // Since 2.8 this puts the app manifest into the test binaries too, so a second one here fails the Windows link.
    tauri_build::build();
    // Android phones with 16 KB pages need it and NDK r27 links for 4 KB; set here, RUSTFLAGS from outside cannot undo it.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("android") {
        println!("cargo::rustc-link-arg-cdylib=-Wl,-z,max-page-size=16384");
        println!("cargo::rustc-link-arg-cdylib=-Wl,-z,common-page-size=16384");
    }
}
