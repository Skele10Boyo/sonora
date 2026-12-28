#!/usr/bin/env python3
"""Builds Sonora Native shared HDR, 2-texture packed PBR sets, and beveled .glb hardware models."""
from __future__ import annotations

import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools" / "forge"))

from cad_lib.bevel_mesh import make_beveled_box, make_beveled_knob, make_display_quad, merge_meshes, translate_mesh
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import SHARED_MATERIAL_NAMES, bake_material_set, bake_studio_softbox_hdr

ASSETS_DIR = ROOT / "assets"
HDR_DIR = ASSETS_DIR / "hdr"
MAT_DIR = ASSETS_DIR / "materials"
MODEL_DIR = ASSETS_DIR / "models"


def _build_sony_es_deck(mats: dict[str, tuple[bytes, bytes]]) -> tuple[int, int]:
    champ_ar, champ_nm = mats["champagne_es_aluminum"]
    wood_ar, wood_nm = mats["honduras_rosewood"]
    dark_ar, dark_nm = mats["dark_nextel_enamel"]
    blk_ar, blk_nm = mats["satin_black_hairline_aluminum"]

    materials = [
        GlbMaterialSpec("mat_champagne_metal", champ_ar, champ_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_rosewood_clearcoat", wood_ar, wood_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 1.0),
        GlbMaterialSpec("mat_vfd_display", blk_ar, blk_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.25, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_smoked_glass", dark_ar, dark_nm, (0.04, 0.06, 0.07, 0.28), 0.0, 0.06, (0.0, 0.0, 0.0), "BLEND"),
        GlbMaterialSpec("mat_enamel_body", dark_ar, dark_nm, (1.0, 1.0, 1.0, 1.0), 0.1, 1.0),
    ]

    # Beveled ES faceplate + recessed chassis body
    face = make_beveled_box(0.430, 0.148, 0.018, 0.0014, segments=3)
    rear_body = translate_mesh(make_beveled_box(0.418, 0.136, 0.260, 0.0015, segments=2), 0.0, -0.002, -0.138)
    wood_l = translate_mesh(make_beveled_box(0.022, 0.146, 0.278, 0.0015, segments=3), -0.226, -0.001, -0.129)
    wood_r = translate_mesh(make_beveled_box(0.022, 0.146, 0.278, 0.0015, segments=3), 0.226, -0.001, -0.129)

    vfd_quad = make_display_quad(0.268, 0.062, 0.0)
    glass_quad = make_display_quad(0.276, 0.070, 0.0)
    knob_lg = make_beveled_knob(0.024, 0.028, radial_segs=40)
    knob_sm = make_beveled_knob(0.012, 0.020, radial_segs=28)
    btn_mesh = make_beveled_box(0.032, 0.011, 0.012, 0.0009, segments=2)
    fader_mesh = make_beveled_box(0.008, 0.016, 0.012, 0.0008, segments=2)

    meshes = [
        GlbMeshSpec("mesh_chassis_face", face, 0),
        GlbMeshSpec("mesh_chassis_body", rear_body, 4),
        GlbMeshSpec("mesh_wood_cheeks", merge_meshes([wood_l, wood_r]), 1),
        GlbMeshSpec("mesh_vfd_screen", vfd_quad, 2),
        GlbMeshSpec("mesh_glass_bezel", glass_quad, 3),
        GlbMeshSpec("mesh_knob_large", knob_lg, 0),
        GlbMeshSpec("mesh_knob_small", knob_sm, 0),
        GlbMeshSpec("mesh_button", btn_mesh, 4),
        GlbMeshSpec("mesh_fader", fader_mesh, 0),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Chassis_Enclosure", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Wood_Cheeks", 2, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_VFD", 3, (-0.042, 0.026, 0.0102)),
        GlbNodeSpec("Glass_Bezel", 4, (-0.042, 0.026, 0.0122)),
        GlbNodeSpec("Knob_Volume", 5, (0.162, 0.008, 0.018)),
        GlbNodeSpec("Knob_Bass", 6, (0.106, -0.040, 0.015)),
        GlbNodeSpec("Knob_Treble", 6, (0.146, -0.040, 0.015)),
        GlbNodeSpec("Button_Bypass", 7, (-0.162, -0.046, 0.013)),
        GlbNodeSpec("Button_Hall", 7, (-0.122, -0.046, 0.013)),
        GlbNodeSpec("Button_Opera", 7, (-0.082, -0.046, 0.013)),
        GlbNodeSpec("Button_Jazz", 7, (-0.042, -0.046, 0.013)),
        GlbNodeSpec("Button_Church", 7, (-0.002, -0.046, 0.013)),
        GlbNodeSpec("Button_Dbfb", 7, (0.042, -0.046, 0.013)),
    ]
    for i in range(10):
        x = -0.150 + i * 0.024
        nodes.append(GlbNodeSpec(f"Fader_Eq_{i:02d}", 8, (x, -0.022, 0.014)))

    return write_glb(MODEL_DIR / "sony_es_reference_deck.glb", materials, meshes, nodes)


def _build_car_oel_headunit(mats: dict[str, tuple[bytes, bytes]]) -> tuple[int, int]:
    blk_ar, blk_nm = mats["satin_black_hairline_aluminum"]
    champ_ar, champ_nm = mats["champagne_es_aluminum"]
    dark_ar, dark_nm = mats["dark_nextel_enamel"]

    materials = [
        GlbMaterialSpec("mat_black_metal", blk_ar, blk_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_trim_metal", champ_ar, champ_nm, (0.95, 0.96, 1.0, 1.0), 1.0, 0.85),
        GlbMaterialSpec("mat_oel_display", blk_ar, blk_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.22, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_smoked_glass", dark_ar, dark_nm, (0.02, 0.05, 0.08, 0.24), 0.0, 0.05, (0.0, 0.0, 0.0), "BLEND"),
    ]

    face = make_beveled_box(0.188, 0.058, 0.016, 0.0012, segments=4)
    cage = translate_mesh(make_beveled_box(0.178, 0.050, 0.160, 0.0012, segments=3), 0.0, 0.0, -0.086)
    oel = make_display_quad(0.104, 0.028, 0.0)
    glass = make_display_quad(0.110, 0.034, 0.0)
    knob = make_beveled_knob(0.016, 0.018, radial_segs=56)
    btn = make_beveled_box(0.016, 0.007, 0.009, 0.0008, segments=3)
    trim_top = translate_mesh(make_beveled_box(0.118, 0.003, 0.005, 0.0007, segments=2), 0.008, 0.022, 0.009)
    trim_bot = translate_mesh(make_beveled_box(0.118, 0.003, 0.005, 0.0007, segments=2), 0.008, -0.012, 0.009)
    cage_with_trim = merge_meshes([cage, trim_top, trim_bot])

    meshes = [
        GlbMeshSpec("mesh_oel_face", face, 0),
        GlbMeshSpec("mesh_oel_cage", cage_with_trim, 0),
        GlbMeshSpec("mesh_oel_display", oel, 2),
        GlbMeshSpec("mesh_oel_glass", glass, 3),
        GlbMeshSpec("mesh_oel_knob", knob, 1),
        GlbMeshSpec("mesh_oel_btn", btn, 1),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Chassis_Cage", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_OEL", 2, (0.008, 0.005, 0.0092)),
        GlbNodeSpec("Glass_Bezel", 3, (0.008, 0.005, 0.0108)),
        GlbNodeSpec("Knob_Volume", 4, (-0.068, 0.0, 0.015)),
        GlbNodeSpec("Button_Bypass", 5, (-0.032, -0.019, 0.011)),
        GlbNodeSpec("Button_Hall", 5, (-0.010, -0.019, 0.011)),
        GlbNodeSpec("Button_Jazz", 5, (0.012, -0.019, 0.011)),
        GlbNodeSpec("Button_Dbfb", 5, (0.034, -0.019, 0.011)),
    ]
    return write_glb(MODEL_DIR / "car_oel_headunit.glb", materials, meshes, nodes)


def _build_f3_diagnostic_showcase(mats: dict[str, tuple[bytes, bytes]]) -> tuple[int, int]:
    champ_ar, champ_nm = mats["champagne_es_aluminum"]
    wood_ar, wood_nm = mats["honduras_rosewood"]
    dark_ar, dark_nm = mats["dark_nextel_enamel"]
    blk_ar, blk_nm = mats["satin_black_hairline_aluminum"]
    conc_ar, conc_nm = mats["board_formed_concrete"]

    materials = [
        GlbMaterialSpec("mat_champagne_metal", champ_ar, champ_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_rosewood_clearcoat", wood_ar, wood_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 1.0),
        GlbMaterialSpec("mat_vfd_display", blk_ar, blk_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.25, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_smoked_glass", dark_ar, dark_nm, (0.03, 0.05, 0.07, 0.26), 0.0, 0.06, (0.0, 0.0, 0.0), "BLEND"),
        GlbMaterialSpec("mat_concrete_plinth", conc_ar, conc_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 1.0),
    ]

    face = make_beveled_box(0.440, 0.152, 0.020, 0.0014, segments=3)
    body = translate_mesh(make_beveled_box(0.424, 0.138, 0.250, 0.0015, segments=2), 0.0, -0.002, -0.134)
    wood_l = translate_mesh(make_beveled_box(0.024, 0.150, 0.270, 0.0015, segments=3), -0.232, -0.001, -0.125)
    wood_r = translate_mesh(make_beveled_box(0.024, 0.150, 0.270, 0.0015, segments=3), 0.232, -0.001, -0.125)
    plinth = make_beveled_box(0.680, 0.020, 0.420, 0.0015, segments=2)

    vfd = make_display_quad(0.276, 0.068, 0.0)
    glass = make_display_quad(0.284, 0.076, 0.0)
    knob_lg = make_beveled_knob(0.026, 0.030, radial_segs=40)
    knob_sm = make_beveled_knob(0.013, 0.020, radial_segs=28)
    btn = make_beveled_box(0.034, 0.012, 0.014, 0.0009, segments=2)

    meshes = [
        GlbMeshSpec("mesh_chassis_face", face, 0),
        GlbMeshSpec("mesh_chassis_body", body, 0),
        GlbMeshSpec("mesh_wood_cheeks", merge_meshes([wood_l, wood_r]), 1),
        GlbMeshSpec("mesh_plinth", plinth, 4),
        GlbMeshSpec("mesh_vfd_screen", vfd, 2),
        GlbMeshSpec("mesh_glass_bezel", glass, 3),
        GlbMeshSpec("mesh_knob_large", knob_lg, 0),
        GlbMeshSpec("mesh_knob_small", knob_sm, 0),
        GlbMeshSpec("mesh_button", btn, 0),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Chassis_Body", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Wood_Cheeks", 2, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 3, (0.0, -0.088, -0.105)),
        GlbNodeSpec("Display_VFD", 4, (-0.046, 0.024, 0.0112)),
        GlbNodeSpec("Glass_Bezel", 5, (-0.046, 0.024, 0.0132)),
        GlbNodeSpec("Knob_Volume", 6, (0.164, 0.010, 0.020)),
        GlbNodeSpec("Knob_Bass", 7, (0.108, -0.040, 0.016)),
        GlbNodeSpec("Knob_Treble", 7, (0.148, -0.040, 0.016)),
        GlbNodeSpec("Button_Bypass", 8, (-0.164, -0.048, 0.014)),
        GlbNodeSpec("Button_Hall", 8, (-0.120, -0.048, 0.014)),
        GlbNodeSpec("Button_Opera", 8, (-0.076, -0.048, 0.014)),
        GlbNodeSpec("Button_Jazz", 8, (-0.032, -0.048, 0.014)),
        GlbNodeSpec("Button_Dbfb", 8, (0.012, -0.048, 0.014)),
    ]
    return write_glb(MODEL_DIR / "f3_diagnostic_showcase.glb", materials, meshes, nodes)


def main() -> int:
    blender_bin = shutil.which("blender")
    print(f"[FORGE] backend={'blender+' if blender_bin else ''}numpy-cad-forge (blender={blender_bin or 'not-installed'})")

    hdr_bytes = bake_studio_softbox_hdr(HDR_DIR / "studio_softbox_1k.hdr", 1024, 512)
    print(f"[FORGE] wrote assets/hdr/studio_softbox_1k.hdr ({hdr_bytes / 1024:.1f} KB)")

    mats: dict[str, tuple[bytes, bytes]] = {}
    for name in SHARED_MATERIAL_NAMES:
        ar, nm = bake_material_set(name, size=512)
        d = MAT_DIR / name
        d.mkdir(parents=True, exist_ok=True)
        (d / "albedo_rough.png").write_bytes(ar)
        (d / "normal_metal_ao.png").write_bytes(nm)
        mats[name] = (ar, nm)
        print(f"[FORGE] material {name}: albedo_rough={len(ar)/1024:.1f}KB normal_metal_ao={len(nm)/1024:.1f}KB")

    for label, builder in [
        ("sony_es_reference_deck.glb", _build_sony_es_deck),
        ("car_oel_headunit.glb", _build_car_oel_headunit),
        ("f3_diagnostic_showcase.glb", _build_f3_diagnostic_showcase),
    ]:
        tris, size_b = builder(mats)
        print(f"[FORGE] model {label}: tris={tris} size={size_b/1024:.1f}KB")
        if not (6_000 <= tris <= 22_000):
            print(f"[FAIL] {label} triangle count {tris} outside [6000, 22000]", file=sys.stderr)
            return 1

    shared_bytes = sum(
        p.stat().st_size
        for p in ASSETS_DIR.rglob("*")
        if p.is_file() and MODEL_DIR not in p.parents
    )
    shared_mb = shared_bytes / (1024.0 * 1024.0)
    print(f"[FORGE] shared base assets/ (excl. models/) size: {shared_mb:.2f} MB (limit 40.00 MB)")
    if shared_mb >= 40.0:
        print(f"[FAIL] shared base assets/ exceeded 40 MB budget ({shared_mb:.2f} MB)", file=sys.stderr)
        return 1
    for glb in sorted(MODEL_DIR.glob("*.glb")):
        glb_mb = glb.stat().st_size / (1024.0 * 1024.0)
        if glb_mb > 6.0:
            print(f"[FAIL] {glb.name} size {glb_mb:.2f} MB exceeds 6.00 MB ceiling", file=sys.stderr)
            return 1
    print("[PASS] Shared PBR & GLB assets baked cleanly")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
