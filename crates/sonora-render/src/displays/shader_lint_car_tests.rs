const RESERVED_CAR_WGSL_IDS: &[&str] = &[
    "active", "meta", "target", "filter", "mod", "sample", "ref", "type", "move", "self", "super",
    "box", "final", "macro", "match", "override", "priv", "typeof", "unsized", "virtual", "yield",
    "abstract",
];

fn assert_car_shaders_clean(shaders: &[(&str, &str)]) {
    for &(name, src) in shaders {
        let loc = src.lines().count();
        assert!(loc < 550, "{name} has {loc} LOC (must stay < 550)");
        for (li, line) in src.lines().enumerate() {
            let code = line.split("//").next().unwrap_or("");
            for tok in code.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_')) {
                assert!(
                    !RESERVED_CAR_WGSL_IDS.contains(&tok),
                    "{name}:{}: disallowed WGSL identifier `{tok}` in `{code}`",
                    li + 1
                );
            }
        }
    }
}

const PASS_J1_PIONEER_P8600_SHADERS: [(&str, &str); 2] = [
    ("oel_pioneer_p8600.wgsl", include_str!("../shaders/oel_pioneer_p8600.wgsl")),
    ("faceplate_pioneer_p8600.wgsl", include_str!("../shaders/faceplate_pioneer_p8600.wgsl")),
];

const PASS_J2_SONY_BLACKPANEL_SHADERS: [(&str, &str); 2] = [
    ("vfd_car_sony_blackpanel.wgsl", include_str!("../shaders/vfd_car_sony_blackpanel.wgsl")),
    ("faceplate_sony_blackpanel.wgsl", include_str!("../shaders/faceplate_sony_blackpanel.wgsl")),
];

const PASS_J3_ALPINE_7909_SHADERS: [(&str, &str); 2] = [
    ("vfd_alpine_7909_stack.wgsl", include_str!("../shaders/vfd_alpine_7909_stack.wgsl")),
    ("faceplate_alpine_7909.wgsl", include_str!("../shaders/faceplate_alpine_7909.wgsl")),
];

#[test]
fn pass_j1_pioneer_p8600_wgsl_clean_and_under_loc_limit() {
    assert_car_shaders_clean(&PASS_J1_PIONEER_P8600_SHADERS);
}

#[test]
fn pass_j2_sony_blackpanel_wgsl_clean_and_under_loc_limit() {
    assert_car_shaders_clean(&PASS_J2_SONY_BLACKPANEL_SHADERS);
}

#[test]
fn pass_j3_alpine_7909_wgsl_clean_and_under_loc_limit() {
    assert_car_shaders_clean(&PASS_J3_ALPINE_7909_SHADERS);
}
