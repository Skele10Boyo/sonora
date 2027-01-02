use std::sync::Arc;

use super::{
    alpine_cda_9887, faceplate_alpine_3331, faceplate_alpine_7909, faceplate_kenwood_kdc,
    faceplate_mhc_99es,
    faceplate_pcb_enig, faceplate_pcb_kapton, faceplate_pioneer_carrozzeria,
    faceplate_pioneer_p8600, faceplate_seq_333,
    faceplate_seq_411, faceplate_sony_blackpanel, faceplate_sony_rolly, faceplate_sony_xe744, faceplate_sony_xe90mk2,
    faceplate_sony_xrc900, faceplate_str_av850, faceplate_str_d1011s, faceplate_str_d2020,
    faceplate_ta_e1000, faceplate_ta_e9000, faceplate_technics_ge90, faceplate_up897, klark_dn60,
    pioneer_p99rs, sansui_se_9, sony_seq_711, sony_ta_e2000, sony_ta_n77es, technics_sh_8066,
    BespokeFaceplate, BrandDecalCache, OpticalMaterialPack,
};

/// Returns `true` when `preset_id` has a registered bespoke photorealistic 2.5D faceplate.
#[inline]
pub fn has_bespoke_faceplate_2d(preset_id: &str) -> bool {
    is_registered_bespoke_faceplate(preset_id)
}

/// Returns `true` when `create_bespoke_faceplate` constructs a bespoke faceplate for `preset_id`.
#[inline]
pub fn is_registered_bespoke_faceplate(preset_id: &str) -> bool {
    matches!(
        preset_id,
        "sony-up897-thermal"
            | "sony-rolly-kinetic"
            | "pcb-enig-bus-rta"
            | "pcb-kapton-flex-asic"
            | "hw-sony-str-d1011s"
            | "hw-sony-mhc-99es"
            | "hw-str-av850"
            | "hw-str-d2020"
            | "hw-ta-e1000"
            | "hw-ta-e2000"
            | "hw-ta-n77"
            | "hw-ta-e9000"
            | "hw-seq-333"
            | "hw-seq-411"
            | "hw-seq-711"
            | "technics-vfd"
            | "technics-sh8066-touch"
            | "sansui-se9-servo"
            | "klark-dn60-rt60"
            | "car-sony-xe744"
            | "car-sony-xe90mk2"
            | "car-alpine-3331"
            | "car-alpine-7909"
            | "car-pioneer-carrozzeria"
            | "car-pioneer-oel"
            | "car-pioneer-p99rs"
            | "car-sony-blackpanel"
            | "car-sony-xr-c900"
            | "car-alpine-cda9887"
            | "car-kenwood-kdc"
    )
}

/// Instantiates the polymorphic bespoke faceplate for `preset_id`, lazily pulling brand decals
/// through `decal_cache` and binding shared seamless optical material tiles from `materials`.
pub fn create_bespoke_faceplate(
    preset_id: &str,
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    decal_cache: &mut BrandDecalCache,
    materials: &Arc<OpticalMaterialPack>,
) -> Option<Box<dyn BespokeFaceplate>> {
    match preset_id {
        "pcb-kapton-flex-asic" => Some(Box::new(
            faceplate_pcb_kapton::PcbKaptonFaceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "pcb-enig-bus-rta" => Some(Box::new(
            faceplate_pcb_enig::PcbEnigFaceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "sony-up897-thermal" => Some(Box::new(
            faceplate_up897::SonyUp897Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "sony-rolly-kinetic" => Some(Box::new(
            faceplate_sony_rolly::SonyRollyFaceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "hw-sony-mhc-99es" => Some(Box::new(
            faceplate_mhc_99es::SonyMhc99EsFaceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "hw-sony-str-d1011s" => Some(Box::new(
            faceplate_str_d1011s::SonyStrD1011SFaceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "hw-str-av850" => Some(Box::new(
            faceplate_str_av850::SonyStrAv850Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "hw-str-d2020" => Some(Box::new(
            faceplate_str_d2020::SonyStrD2020Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "hw-ta-e1000" => Some(Box::new(
            faceplate_ta_e1000::SonyTaE1000Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "hw-ta-e2000" => Some(Box::new(sony_ta_e2000::SonyTaE2000Faceplate::new_with_cache(
            device,
            queue,
            decal_cache,
            materials,
        ))),
        "hw-ta-n77" => Some(Box::new(sony_ta_n77es::SonyTaN77EsFaceplate::new_with_cache(
            device,
            queue,
            decal_cache,
            materials,
        ))),
        "hw-ta-e9000" => Some(Box::new(
            faceplate_ta_e9000::SonyTaE9000Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "hw-seq-333" => Some(Box::new(faceplate_seq_333::SonySeq333Faceplate::new_with_cache(
            device,
            queue,
            decal_cache,
            materials,
        ))),
        "hw-seq-411" => Some(Box::new(faceplate_seq_411::SonySeq411Faceplate::new_with_cache(
            device,
            queue,
            decal_cache,
            materials,
        ))),
        "hw-seq-711" => Some(Box::new(sony_seq_711::SonySeq711Faceplate::new_with_cache(
            device,
            queue,
            decal_cache,
            materials,
        ))),
        "technics-vfd" => Some(Box::new(
            faceplate_technics_ge90::TechnicsGe90Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "technics-sh8066-touch" => Some(Box::new(
            technics_sh_8066::TechnicsSh8066Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "sansui-se9-servo" => Some(Box::new(sansui_se_9::SansuiSe9Faceplate::new_with_cache(
            device,
            queue,
            decal_cache,
            materials,
        ))),
        "klark-dn60-rt60" => Some(Box::new(klark_dn60::KlarkDn60Faceplate::new_with_cache(
            device,
            queue,
            decal_cache,
            materials,
        ))),
        "car-sony-xe744" => Some(Box::new(
            faceplate_sony_xe744::SonyXe744Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "car-sony-xe90mk2" => Some(Box::new(
            faceplate_sony_xe90mk2::SonyXe90Mk2Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "car-alpine-3331" => Some(Box::new(
            faceplate_alpine_3331::Alpine3331Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "car-alpine-7909" => Some(Box::new(
            faceplate_alpine_7909::Alpine7909Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "car-pioneer-carrozzeria" => Some(Box::new(
            faceplate_pioneer_carrozzeria::CarrozzeriaFhp999Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "car-pioneer-oel" => Some(Box::new(
            faceplate_pioneer_p8600::PioneerP8600Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "car-pioneer-p99rs" => Some(Box::new(
            pioneer_p99rs::PioneerP99RsFaceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "car-sony-blackpanel" => Some(Box::new(
            faceplate_sony_blackpanel::SonyBlackPanelFaceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "car-sony-xr-c900" => Some(Box::new(
            faceplate_sony_xrc900::SonyXrC900Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "car-alpine-cda9887" => Some(Box::new(
            alpine_cda_9887::AlpineCda9887Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "car-kenwood-kdc" => Some(Box::new(
            faceplate_kenwood_kdc::KenwoodKdcFaceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_covers_all_thirty_bespoke_units() {
        for id in [
            "sony-up897-thermal",
            "sony-rolly-kinetic",
            "pcb-enig-bus-rta",
            "pcb-kapton-flex-asic",
            "hw-sony-mhc-99es",
            "hw-sony-str-d1011s",
            "hw-str-av850",
            "hw-str-d2020",
            "hw-ta-e1000",
            "hw-ta-e2000",
            "hw-ta-n77",
            "hw-ta-e9000",
            "hw-seq-333",
            "hw-seq-411",
            "hw-seq-711",
            "technics-vfd",
            "technics-sh8066-touch",
            "sansui-se9-servo",
            "klark-dn60-rt60",
            "car-sony-xe744",
            "car-sony-xe90mk2",
            "car-alpine-3331",
            "car-alpine-7909",
            "car-pioneer-carrozzeria",
            "car-pioneer-oel",
            "car-pioneer-p99rs",
            "car-sony-blackpanel",
            "car-sony-xr-c900",
            "car-alpine-cda9887",
            "car-kenwood-kdc",
        ] {
            assert!(is_registered_bespoke_faceplate(id), "missing {id}");
            assert!(has_bespoke_faceplate_2d(id), "missing legacy alias {id}");
        }
    }
}
