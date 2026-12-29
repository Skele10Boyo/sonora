"""Bespoke 3D CAD Forge for the 1992 Sony TA-E2000ESD Digital Processing Control Amplifier.

Dimensions: 470 x 150 x 355 mm (426 mm warm champagne-gold #d9ccb6 brushed ES fascia with
45-degree diamond-cut top chamfer + twin 22 mm high-gloss Honduras rosewood side cheeks).
Features: lower concealment door relief seam, wide central 5:1 smoked-acrylic graphic VFD window,
large lathe-turned champagne Master Volume cylinder with bored red LED pointer, gold 1/4" headphone
collar, exposed Soundfield venue buttons, and 3-band Parametric EQ lathe knobs.
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tools" / "forge"))

from cad_lib.bevel_mesh import (
    MeshData,
    assert_ccw_outward,
    clamp_non_emissive_uv,
    make_beveled_box,
    make_chamfered_box,
    make_display_quad,
    make_lathe_solid,
    make_recessed_bezel_rim,
    merge_meshes,
    offset_scale_uv,
    remap_glass_safe_uv,
    remap_planar_uv_xy,
    rotate_mesh_x,
    rotate_mesh_y,
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise
from cad_lib.uv_linter import verify_uv_and_tilt_hygiene


def _utility_png(r: float, g: float, b: float, a: float, size: int = 16) -> bytes:
    arr = np.zeros((size, size, 4), dtype=np.uint8)
    arr[..., 0] = int(round(r * 255))
    arr[..., 1] = int(round(g * 255))
    arr[..., 2] = int(round(b * 255))
    arr[..., 3] = int(round(a * 255))
    return _encode_png_bytes(arr)


def _rounded_rect_sdf(x: np.ndarray, y: np.ndarray, cx: float, cy: float, hw: float, hh: float, r: float) -> np.ndarray:
    qx = np.abs(x - cx) - (hw - r)
    qy = np.abs(y - cy) - (hh - r)
    outside = np.sqrt(np.maximum(qx, 0.0) ** 2 + np.maximum(qy, 0.0) ** 2)
    inside = np.minimum(np.maximum(qx, qy), 0.0)
    return outside + inside - r


def _bake_rosewood_png(size: int = 512) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    warp = _value_noise(uu, vv, 6, 4, 401) * 0.20 + _value_noise(uu, vv, 14, 7, 409) * 0.07
    rings = 0.5 + 0.5 * np.sin((vv * 15.0 + warp * 9.0 + uu * 1.8) * 2.0 * math.pi)
    pores = _value_noise(uu, vv, 128, 16, 419)
    grain = np.power(rings, 0.70) * 0.77 + pores * 0.23
    r = 0.24 + 0.29 * grain
    g = 0.08 + 0.115 * grain
    b = 0.04 + 0.045 * grain
    rough = np.clip(0.10 + 0.11 * (1.0 - pores), 0.07, 0.25)
    metal = np.zeros_like(uu)
    ao = 0.87 + 0.13 * pores
    nx, ny = _height_to_normal_rg(grain * 0.55 + pores * 0.45, 1.7)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _bake_ta_e2000_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    # Top half [v in 0..0.5]: 426 x 150 mm warm champagne-gold (#d9ccb6) brushed ES fascia
    wx = uu * 0.426 - 0.213
    wy = 0.075 - (vv / 0.5) * 0.150

    streak = 0.62 * _value_noise(uu, vv, 10, 512, 431) + 0.38 * _value_noise(uu, vv, 30, 512, 433)
    micro = _value_noise(uu, vv, 128, 128, 439)
    h_metal = streak * 0.85 + micro * 0.15

    # Warm champagne-gold #d9ccb6 (sRGB ~ 0.851, 0.800, 0.714)
    mod = (streak - 0.5) * 0.085 + (micro - 0.5) * 0.022
    r = np.clip(0.84 + mod, 0.60, 0.96)
    g = np.clip(0.79 + mod * 0.96, 0.55, 0.93)
    b = np.clip(0.69 + mod * 0.88, 0.48, 0.86)
    rough = np.clip(0.24 + (streak - 0.5) * 0.11, 0.15, 0.38)
    metal = np.full_like(uu, 0.94)
    ao = 0.94 + 0.06 * micro

    # Machined lower concealment door seam groove (y = -0.026 across front)
    door_seam = (np.abs(wy + 0.026) < 0.0012) & (wx > -0.205) & (wx < 0.116) & (vv < 0.5)
    ao = np.where(door_seam, ao * 0.28, ao)
    h_metal = np.where(door_seam, h_metal - 0.6, h_metal)
    door_sides = ((np.abs(wx + 0.205) < 0.0012) | (np.abs(wx - 0.116) < 0.0012)) & (wy < -0.026) & (wy > -0.070) & (vv < 0.5)
    ao = np.where(door_sides, ao * 0.35, ao)

    # Cavity AO around wide 5:1 graphic VFD bezel, Master Volume, headphone collar & controls
    d_vfd = _rounded_rect_sdf(wx, wy, -0.036, 0.026, 0.140, 0.032, 0.004)
    ao *= np.where(d_vfd > 0.0, 0.48 + 0.52 * np.clip(d_vfd / 0.012, 0.0, 1.0), 0.38)

    d_vol = np.sqrt((wx - 0.158) ** 2 + (wy - 0.004) ** 2) - 0.031
    ao *= np.where(d_vol > 0.0, 0.44 + 0.56 * np.clip(d_vol / 0.012, 0.0, 1.0), 0.34)

    d_hp = np.sqrt((wx + 0.186) ** 2 + (wy + 0.049) ** 2) - 0.009
    ao *= np.where(d_hp > 0.0, 0.52 + 0.48 * np.clip(d_hp / 0.006, 0.0, 1.0), 0.34)

    for bx in (-0.148, -0.112, -0.076, -0.040, -0.004, 0.032, 0.068):
        db = _rounded_rect_sdf(wx, wy, bx, -0.014, 0.014, 0.0058, 0.0012)
        ao *= np.where(db > 0.0, 0.65 + 0.35 * np.clip(db / 0.004, 0.0, 1.0), 0.52)

    for kx in (-0.106, -0.046, 0.014):
        dk = np.sqrt((wx - kx) ** 2 + (wy + 0.049) ** 2) - 0.013
        ao *= np.where(dk > 0.0, 0.58 + 0.42 * np.clip(dk / 0.006, 0.0, 1.0), 0.46)
        dr = np.sqrt((wx - kx) ** 2 + (wy + 0.049) ** 2)
        arc = (np.abs(dr - 0.0155) < 0.00055) & (wy > -0.056) & (vv < 0.5)
        r = np.where(arc, 0.24, r)
        g = np.where(arc, 0.20, g)
        b = np.where(arc, 0.16, b)
        metal = np.where(arc, 0.10, metal)

    edge_x = np.minimum(uu, 1.0 - uu)
    edge_y = np.minimum(vv / 0.5, 1.0 - vv / 0.5)
    ao *= 0.80 + 0.20 * np.clip(np.minimum(edge_x, edge_y) / 0.026, 0.0, 1.0)

    # Bottom half: dark Nextel rear hood / slate plinth + dedicated islands
    bot = vv >= 0.5
    fbm = 0.55 * _value_noise(uu, vv, 24, 24, 443) + 0.30 * _value_noise(uu, vv, 64, 64, 449) + 0.15 * micro
    sl = 0.058 + (fbm - 0.5) * 0.012
    r = np.where(bot, sl * 0.96, r)
    g = np.where(bot, sl * 0.98, g)
    b = np.where(bot, sl * 1.04, b)
    rough = np.where(bot, np.clip(0.86 + (fbm - 0.5) * 0.08, 0.78, 0.96), rough)
    metal = np.where(bot, 0.05, metal)
    ao = np.where(bot, 0.88 + 0.12 * fbm, ao)
    h_all = np.where(bot, fbm * 0.25, h_metal)

    # [0.00..0.12, 0.89..0.96]: Reserved strictly for active tactile button LED jewel
    jewel_isl = (uu < 0.12) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(jewel_isl, 0.22, r)
    g = np.where(jewel_isl, 0.95, g)
    b = np.where(jewel_isl, 0.74, b)
    rough = np.where(jewel_isl, 0.08, rough)
    metal = np.where(jewel_isl, 0.0, metal)
    ao = np.where(jewel_isl, 1.0, ao)

    # [0.14..0.28, 0.89..0.96]: Warm machined champagne aluminum knob/trim island
    champ_isl = (uu >= 0.14) & (uu < 0.28) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(champ_isl, 0.86 + (streak - 0.5) * 0.05, r)
    g = np.where(champ_isl, 0.80 + (streak - 0.5) * 0.05, g)
    b = np.where(champ_isl, 0.69 + (streak - 0.5) * 0.04, b)
    rough = np.where(champ_isl, 0.20, rough)
    metal = np.where(champ_isl, 0.96, metal)
    ao = np.where(champ_isl, 0.96, ao)

    # [0.30..0.44, 0.89..0.96]: Bored red LED volume pointer island
    led_isl = (uu >= 0.30) & (uu < 0.44) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(led_isl, 1.0, r)
    g = np.where(led_isl, 0.14, g)
    b = np.where(led_isl, 0.08, b)
    rough = np.where(led_isl, 0.06, rough)
    metal = np.where(led_isl, 0.0, metal)
    ao = np.where(led_isl, 1.0, ao)

    nx, ny = _height_to_normal_rg(h_all, 0.44)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0004) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.08, 0.04, 0.02, 0.905)


def _uv_champ(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.04, 0.16, 0.905)


def _uv_red_led(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.08, 0.04, 0.33, 0.905)


def _uv_slate(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.50, 0.32, 0.47, 0.52)


def forge_hw_ta_e2000() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_ta_e2000_atlas(1024)
    wood_ar, wood_nm = _bake_rosewood_png(512)
    disp_ar = _utility_png(0.05, 0.06, 0.08, 0.20, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.03, 0.05, 0.24, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_ta_e2000_champagne", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_rosewood_cheeks", wood_ar, wood_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 1.0),
        GlbMaterialSpec("mat_vfd_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.20, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_smoked_glass", glass_ar, glass_nm, (0.03, 0.05, 0.06, 0.22), 0.0, 0.05, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # 426 x 150 x 24 mm warm champagne ES fascia with 45-deg diamond-cut top chamfer
    fascia = make_chamfered_box(0.426, 0.150, 0.024, top_front_chamfer=0.011, bevel=0.0014, segments=2)
    fascia = offset_scale_uv(remap_planar_uv_xy(fascia, -0.213, 0.213, -0.075, 0.075), 1.0, 0.5, 0.0, 0.0)

    # Lower concealment hinged door relief lip
    door = _uv_champ(translate_mesh(_slim_box(0.318, 0.042, 0.0028, 0.0004), -0.044, -0.048, 0.0124))

    # Wide central 5:1 graphic VFD bezel frame with 0.4 mm diamond-cut chamfer rim
    vfd_back = _uv_slate(translate_mesh(_slim_box(0.274, 0.058, 0.0012, 0.0002), -0.036, 0.026, 0.0122))
    vfd_bezel = _uv_slate(
        make_recessed_bezel_rim(0.275, 0.0565, rim_w=0.0045, depth=0.0055, cx=-0.036, cy=0.026, cz=0.0142, chamfer=0.0004)
    )

    # Rear body (24 + 331 = 355 mm total depth)
    rear_body = _uv_slate(translate_mesh(make_beveled_box(0.422, 0.140, 0.331, 0.0020, segments=2), 0.0, -0.003, -0.1775))

    foot_prof = [(-0.009, 0.0), (-0.009, 0.022), (-0.005, 0.023), (0.005, 0.023), (0.009, 0.020), (0.009, 0.0)]
    foot_b = _uv_slate(rotate_mesh_x(make_lathe_solid(foot_prof, radial_segs=48), math.pi * 0.5))
    feet = [translate_mesh(foot_b, fx, -0.079, fz) for fx in (-0.172, 0.172) for fz in (-0.044, -0.290)]

    plinth = _uv_slate(translate_mesh(make_beveled_box(0.820, 0.024, 0.555, 0.0025, segments=2), 0.0, -0.100, -0.162))
    mesh_chassis = merge_meshes([fascia, door, vfd_back, vfd_bezel, rear_body, plinth, *feet])

    # Twin 22 mm high-gloss Honduras rosewood side cheeks (clamped strictly below v=0.850)
    cheek_l = translate_mesh(make_beveled_box(0.022, 0.150, 0.355, 0.0022, segments=2), -0.224, 0.0, -0.1655)
    cheek_r = translate_mesh(make_beveled_box(0.022, 0.150, 0.355, 0.0022, segments=2), 0.224, 0.0, -0.1655)
    mesh_rosewood = clamp_non_emissive_uv(merge_meshes([cheek_l, cheek_r]), 0.016, 0.984, 0.016, 0.850)

    # Gold/champagne trim: 1/4" headphone collar (48 segs) + rosewood side hex bolts (6-seg hex heads!)
    hp = _uv_champ(
        translate_mesh(
            make_lathe_solid(
                [(-0.0025, 0.0040), (-0.0025, 0.0079), (0.0012, 0.0079), (0.0024, 0.0075), (0.0028, 0.0070), (0.0028, 0.0033), (-0.0020, 0.0033)],
                radial_segs=48,
            ),
            -0.186,
            -0.049,
            0.0150,
        )
    )
    bolt_b = _uv_champ(rotate_mesh_y(make_lathe_solid([(0.0, 0.0), (0.0, 0.0046), (0.0026, 0.0042), (0.0030, 0.0)], radial_segs=6), math.pi * 0.5))
    bolt_l = rotate_mesh_y(bolt_b, math.pi)
    bolts = []
    for by in (-0.040, 0.040):
        for bz in (-0.045, -0.290):
            bolts.append(translate_mesh(bolt_b, 0.235, by, bz))
            bolts.append(translate_mesh(bolt_l, -0.235, by, bz))
    mesh_trim = merge_meshes([hp, *bolts])

    # Large lathe-turned champagne Master Volume cylinder (Ø 56 mm x 30 mm, 60 segs, 0.4 mm diamond-cut chamfer)
    vol_body = _uv_champ(
        make_lathe_solid(
            [
                (-0.015, 0.0),
                (-0.015, 0.0290),
                (-0.012, 0.0290),
                (-0.010, 0.0278),
                (0.0146, 0.0276),
                (0.0150, 0.0272),
                (0.0150, 0.0190),
                (0.0145, 0.0),
            ],
            radial_segs=60,
            knurl_amp=0.00040,
            knurl_r_range=(3, 4),
        )
    )
    vol_red = _uv_red_led(translate_mesh(_slim_box(0.0030, 0.0102, 0.0024, 0.0003), 0.0, 0.0165, 0.0146))
    mesh_vol = merge_meshes([vol_body, vol_red])

    # 3-band Parametric EQ lathe-turned champagne rotary knobs (48 segs, 0.4 mm chamfer)
    peq_body = _uv_champ(
        make_lathe_solid(
            [
                (-0.0095, 0.0),
                (-0.0095, 0.0118),
                (-0.006, 0.0114),
                (0.0091, 0.0110),
                (0.0095, 0.0106),
                (0.0095, 0.0082),
                (0.0092, 0.0),
            ],
            radial_segs=48,
            knurl_amp=0.00025,
            knurl_r_range=(2, 3),
        )
    )
    peq_pip = _uv_red_led(translate_mesh(_slim_box(0.0016, 0.0052, 0.0014, 0.0002), 0.0, 0.0046, 0.0094))
    mesh_peq_knob = merge_meshes([peq_body, peq_pip])

    # Exposed Soundfield buttons with 1.5 mm active LED jewel
    btn_body = _uv_champ(make_chamfered_box(0.025, 0.0095, 0.0095, 0.0014, 0.0004, segments=1))
    btn_jewel = _uv_jewel(translate_mesh(_slim_box(0.0062, 0.0018, 0.0018, 0.0002), 0.0, 0.0026, 0.0049))
    mesh_btn = merge_meshes([btn_body, btn_jewel])

    mesh_vfd = make_display_quad(0.268, 0.0536, 0.0)
    mesh_glass = remap_glass_safe_uv(_slim_box(0.278, 0.062, 0.0022, 0.0004))

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_rosewood_cheeks", mesh_rosewood, 1),
        GlbMeshSpec("mesh_champagne_trim", mesh_trim, 0),
        GlbMeshSpec("mesh_master_volume_emitter", mesh_vol, 0),
        GlbMeshSpec("mesh_peq_knob_cap", mesh_peq_knob, 0),
        GlbMeshSpec("mesh_soundfield_btn_cap", mesh_btn, 0),
        GlbMeshSpec("mesh_vfd_display", mesh_vfd, 2),
        GlbMeshSpec("mesh_vfd_glass", mesh_glass, 3),
    ]
    for ms in meshes:
        assert_ccw_outward(ms.mesh, f"hw-ta-e2000/{ms.name}")

    verify_uv_and_tilt_hygiene(
        "hw-ta-e2000",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_rosewood_cheeks", mesh_rosewood, False),
            ("mesh_champagne_trim", mesh_trim, False),
            ("vol_body", vol_body, False),
            ("vol_red", vol_red, True),
            ("peq_body", peq_body, False),
            ("peq_pip", peq_pip, True),
            ("btn_body", btn_body, False),
            ("btn_jewel", btn_jewel, True),
            ("mesh_vfd_glass", mesh_glass, False),
        ],
    )

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Wood_Cheeks", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Champagne_Trim", 2, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_Volume", 3, (0.158, 0.004, 0.027)),
        GlbNodeSpec("Knob_Eq_0", 4, (-0.106, -0.049, 0.0225)),
        GlbNodeSpec("Knob_Eq_2", 4, (-0.046, -0.049, 0.0225)),
        GlbNodeSpec("Knob_Eq_4", 4, (0.014, -0.049, 0.0225)),
        GlbNodeSpec("Display_VFD", 6, (-0.036, 0.026, 0.0134)),
        GlbNodeSpec("Glass_VFD_Pane", 7, (-0.036, 0.026, 0.0160)),
    ]

    for name, bx in [
        ("Button_Hall", -0.148),
        ("Button_Opera", -0.112),
        ("Button_Jazz", -0.076),
        ("Button_Church", -0.040),
        ("Button_Stadium", -0.004),
        ("Button_Bypass", 0.032),
        ("Button_Dbfb", 0.068),
    ]:
        nodes.append(GlbNodeSpec(name, 5, (bx, -0.014, 0.016)))

    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"hw-ta-e2000 instanced triangles {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "hw-ta-e2000.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] hw-ta-e2000.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_hw_ta_e2000()
