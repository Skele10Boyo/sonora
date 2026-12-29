fn main() {
    println!("cargo:rerun-if-changed=../../assets/icon/sonora.ico");

    let target_os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    if target_os != "windows" {
        return;
    }

    let mut res = winresource::WindowsResource::new();
    res.set_icon_with_id("../../assets/icon/sonora.ico", "1");
    res.set("ProductName", "Sonora");
    res.set("FileDescription", "Sonora Precision Audio Visualizer & Mastering Studio");

    let target_env = std::env::var("CARGO_CFG_TARGET_ENV").unwrap_or_default();
    if !cfg!(windows) && target_env == "gnu" {
        res.set_windres_path("x86_64-w64-mingw32-windres");
        res.set_ar_path("x86_64-w64-mingw32-ar");
    }

    res.compile().expect("failed to compile Windows icon resource");
}
