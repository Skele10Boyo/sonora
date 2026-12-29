"""Bespoke 3D CAD Forge for the 1989 Sony TA-E1000ESD Digital Processing Control Amplifier.

Dimensions: 470 x 150 x 360 mm (426 mm satin-black #16171a ES aluminum fascia + twin 22 mm
bolted high-gloss Honduras rosewood side cheeks).
Features: right-hand gold-ringed stepped Master Volume dial, recessed 4:1 VFD window pocket,
gold 1/4" headphone collar, and hardware-instanced matrices of slim gold-accented tactile
micro-switches with inset 1.5 mm green/amber LED jewels.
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
    warp = _value_noise(uu, vv, 5, 3, 211) * 0.22 + _value_noise(uu, vv, 11, 7, 223) * 0.08
    rings = 0.5 + 0.5 * np.sin((vv * 14.0 + warp * 8.5 + uu * 2.2) * 2.0 * math.pi)
    pores = _value_noise(uu, vv, 128, 16, 227)
    grain = np.power(rings, 0.72) * 0.76 + pores * 0.24
    r = 0.23 + 0.28 * grain
    g = 0.075 + 0.11 * grain
    b = 0.038 + 0.042 * grain
    rough = np.clip(0.11 + 0.10 * (1.0 - pores), 0.07, 0.24)  # high-gloss lacquer
    metal = np.zeros_like(uu)
    ao = 0.88 + 0.12 * pores
    nx, ny = _height_to_normal_rg(grain * 0.5 + pores * 0.5, 1.6)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _bake_ta_e1000_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    # Top half [v in 0..0.5]: 426 x 150 mm satin-black #16171a ES aluminum fascia
    wx = uu * 0.426 - 0.213
    wy = 0.075 - (vv / 0.5) * 0.150

    streak = 0.60 * _value_noise(uu, vv, 10, 512, 307) + 0.40 * _value_noise(uu, vv, 32, 512, 311)
    micro = _value_noise(uu, vv, 128, 128, 313)
    h_metal = streak * 0.85 + micro * 0.15

    # Satin-black ES anodized aluminum (#16171a lifted slightly for clear specular hairline read)
    base_l = 0.125 + (streak - 0.5) * 0.030 + (micro - 0.5) * 0.008
    r = base_l * 0.96
    g = base_l * 1.00
    b = base_l * 1.12
    rough = np.clip(0.27 + (streak - 0.5) * 0.11, 0.17, 0.40)
    metal = np.full_like(uu, 0.93)
    ao = 0.92 + 0.08 * micro

    # Cavity AO around VFD window, Master Volume, headphone jack & switch rows
    d_vfd = _rounded_rect_sdf(wx, wy, -0.044, 0.024, 0.114, 0.032, 0.004)
    ao *= np.where(d_vfd > 0.0, 0.44 + 0.56 * np.clip(d_vfd / 0.012, 0.0, 1.0), 0.34)

    d_vol = np.sqrt((wx - 0.154) ** 2 + (wy - 0.002) ** 2) - 0.029
    ao *= np.where(d_vol > 0.0, 0.42 + 0.58 * np.clip(d_vol / 0.012, 0.0, 1.0), 0.32)

    d_hp = np.sqrt((wx + 0.184) ** 2 + (wy + 0.048) ** 2) - 0.009
    ao *= np.where(d_hp > 0.0, 0.50 + 0.50 * np.clip(d_hp / 0.006, 0.0, 1.0), 0.30)

    for bx in (-0.142, -0.110, -0.078, -0.046, -0.014, 0.018, 0.050):
        for by in (-0.021, -0.048):
            db = _rounded_rect_sdf(wx, wy, bx, by, 0.0125, 0.0062, 0.0012)
            ao *= np.where(db > 0.0, 0.60 + 0.40 * np.clip(db / 0.0045, 0.0, 1.0), 0.46)

    # Outer fascia bevel shadow
    edge_x = np.minimum(uu, 1.0 - uu)
    edge_y = np.minimum(vv / 0.5, 1.0 - vv / 0.5)
    ao *= 0.78 + 0.22 * np.clip(np.minimum(edge_x, edge_y) / 0.028, 0.0, 1.0)

    # Subtle ES gold pin-stripes & volume scale ticks
    gold_top = (np.abs(wy - 0.062) < 0.0008) & (np.abs(wx) < 0.204)
    gold_mid = (np.abs(wy + 0.009) < 0.00055) & (wx > -0.198) & (wx < 0.078)
    gold_bot = (np.abs(wy + 0.065) < 0.0007) & (np.abs(wx) < 0.204)
    gold_mask = (gold_top | gold_mid | gold_bot) & (vv < 0.5)
    r = np.where(gold_mask, 0.85, r)
    g = np.where(gold_mask, 0.72, g)
    b = np.where(gold_mask, 0.46, b)
    rough = np.where(gold_mask, 0.19, rough)
    metal = np.where(gold_mask, 0.96, metal)

    # Stepped ES attenuator tick ring around Master Volume
    vr = np.sqrt((wx - 0.154) ** 2 + (wy - 0.002) ** 2)
    vang = np.arctan2(wy - 0.002, wx - 0.154)
    ring_ticks = (vr > 0.032) & (vr < 0.037) & (np.abs(np.sin(vang * 12.0)) < 0.08) & (wy > -0.026) & (vv < 0.5)
    r = np.where(ring_ticks, 0.82, r)
    g = np.where(ring_ticks, 0.74, g)
    b = np.where(ring_ticks, 0.56, b)
    metal = np.where(ring_ticks, 0.30, metal)
    rough = np.where(ring_ticks, 0.38, rough)

    # Bottom half: dark Nextel / studio slate + isolated trim/LED islands
    bot = vv >= 0.5
    fbm = 0.55 * _value_noise(uu, vv, 24, 24, 331) + 0.30 * _value_noise(uu, vv, 64, 64, 337) + 0.15 * micro
    sl = 0.052 + (fbm - 0.5) * 0.012
    r = np.where(bot, sl * 0.94, r)
    g = np.where(bot, sl * 0.99, g)
    b = np.where(bot, sl * 1.08, b)
    rough = np.where(bot, np.clip(0.88 + (fbm - 0.5) * 0.08, 0.80, 0.96), rough)
    metal = np.where(bot, 0.05, metal)
    ao = np.where(bot, 0.88 + 0.12 * fbm, ao)
    h_all = np.where(bot, fbm * 0.25, h_metal)

    # [0.00..0.12, 0.89..0.96]: Reserved strictly for active tactile button LED jewel (green/cyan tint)
    jewel_isl = (uu < 0.12) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(jewel_isl, 0.22, r)
    g = np.where(jewel_isl, 0.92, g)
    b = np.where(jewel_isl, 0.68, b)
    rough = np.where(jewel_isl, 0.08, rough)
    metal = np.where(jewel_isl, 0.0, metal)
    ao = np.where(jewel_isl, 1.0, ao)

    # [0.14..0.28, 0.89..0.96]: Brushed champagne-gold trim island
    gold_isl = (uu >= 0.14) & (uu < 0.28) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(gold_isl, 0.87 + (streak - 0.5) * 0.04, r)
    g = np.where(gold_isl, 0.74 + (streak - 0.5) * 0.04, g)
    b = np.where(gold_isl, 0.48 + (streak - 0.5) * 0.03, b)
    rough = np.where(gold_isl, 0.18, rough)
    metal = np.where(gold_isl, 0.97, metal)
    ao = np.where(gold_isl, 0.96, ao)

    # [0.30..0.44, 0.89..0.96]: Warm amber-red pointer LED island
    led_isl = (uu >= 0.30) & (uu < 0.44) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(led_isl, 1.0, r)
    g = np.where(led_isl, 0.30, g)
    b = np.where(led_isl, 0.10, b)
    rough = np.where(led_isl, 0.06, rough)
    metal = np.where(led_isl, 0.0, metal)
    ao = np.where(led_isl, 1.0, ao)

    nx, ny = _height_to_normal_rg(h_all, 0.48)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0004) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.08, 0.04, 0.02, 0.905)


def _uv_gold(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.04, 0.16, 0.905)


def _uv_amber_led(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.08, 0.04, 0.33, 0.905)


def _uv_slate(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.50, 0.32, 0.47, 0.52)


def forge_hw_ta_e1000() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_ta_e1000_atlas(1024)
    wood_ar, wood_nm = _bake_rosewood_png(512)
    disp_ar = _utility_png(0.04, 0.06, 0.07, 0.22, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.04, 0.05, 0.24, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_ta_e1000_chassis", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_rosewood_cheeks", wood_ar, wood_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 1.0),
        GlbMaterialSpec("mat_es_gold_trim", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 0.88),
        GlbMaterialSpec("mat_vfd_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.20, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_smoked_glass", glass_ar, glass_nm, (0.03, 0.05, 0.06, 0.24), 0.0, 0.05, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # 426 x 150 x 22 mm satin-black ES fascia (between 22 mm rosewood side cheeks -> 470 mm total)
    fascia = make_chamfered_box(0.426, 0.150, 0.022, top_front_chamfer=0.008, bevel=0.0014, segments=2)
    fascia = offset_scale_uv(remap_planar_uv_xy(fascia, -0.213, 0.213, -0.075, 0.075), 1.0, 0.5, 0.0, 0.0)

    # Recessed VFD pocket & 0.4 mm diamond-cut bezel rim
    vfd_back = _uv_slate(translate_mesh(_slim_box(0.222, 0.058, 0.0012, 0.0002), -0.044, 0.024, 0.0112))
    vfd_bezel = _uv_slate(
        make_recessed_bezel_rim(0.223, 0.0565, rim_w=0.0045, depth=0.0055, cx=-0.044, cy=0.024, cz=0.0132, chamfer=0.0004)
    )

    # Rear chassis (22 + 338 = 360 mm total depth)
    rear_body = _uv_slate(translate_mesh(make_beveled_box(0.422, 0.140, 0.338, 0.0020, segments=2), 0.0, -0.003, -0.180))

    # 4 damped isolator feet (48 smooth segments)
    foot_prof = [(-0.009, 0.0), (-0.009, 0.022), (-0.005, 0.023), (0.005, 0.023), (0.009, 0.020), (0.009, 0.0)]
    foot_b = _uv_slate(rotate_mesh_x(make_lathe_solid(foot_prof, radial_segs=48), math.pi * 0.5))
    feet = [translate_mesh(foot_b, fx, -0.079, fz) for fx in (-0.172, 0.172) for fz in (-0.045, -0.295)]

    # Studio slate plinth
    plinth = _uv_slate(translate_mesh(make_beveled_box(0.820, 0.024, 0.560, 0.0025, segments=2), 0.0, -0.100, -0.165))
    mesh_chassis = merge_meshes([fascia, vfd_back, vfd_bezel, rear_body, plinth, *feet])

    # Bolted 22 mm Honduras rosewood side cheeks (clamped strictly below v=0.850)
    cheek_l = translate_mesh(make_beveled_box(0.022, 0.150, 0.360, 0.0022, segments=2), -0.224, 0.0, -0.169)
    cheek_r = translate_mesh(make_beveled_box(0.022, 0.150, 0.360, 0.0022, segments=2), 0.224, 0.0, -0.169)
    mesh_rosewood = clamp_non_emissive_uv(merge_meshes([cheek_l, cheek_r]), 0.016, 0.984, 0.016, 0.850)

    # Gold trim: ES pin-stripe inlays, 8 rosewood side hex bolts (6-seg hex heads!), 1/4" headphone collar, foot rings
    rule_t = _uv_gold(translate_mesh(_slim_box(0.410, 0.0016, 0.0014, 0.0002), 0.0, 0.062, 0.0114))
    rule_b = _uv_gold(translate_mesh(_slim_box(0.410, 0.0016, 0.0014, 0.0002), 0.0, -0.065, 0.0114))
    hp = _uv_gold(
        translate_mesh(
            make_lathe_solid(
                [(-0.0025, 0.0040), (-0.0025, 0.0078), (0.0012, 0.0078), (0.0024, 0.0074), (0.0028, 0.0069), (0.0028, 0.0033), (-0.0020, 0.0033)],
                radial_segs=48,
            ),
            -0.184,
            -0.048,
            0.0132,
        )
    )
    bolt_base = _uv_gold(rotate_mesh_y(make_lathe_solid([(0.0, 0.0), (0.0, 0.0046), (0.0026, 0.0042), (0.0030, 0.0)], radial_segs=6), math.pi * 0.5))
    bolt_l_base = rotate_mesh_y(bolt_base, math.pi)
    bolts = []
    for by in (-0.040, 0.040):
        for bz in (-0.045, -0.295):
            bolts.append(translate_mesh(bolt_base, 0.235, by, bz))
            bolts.append(translate_mesh(bolt_l_base, -0.235, by, bz))
    ring_prof = [(-0.002, 0.0226), (-0.002, 0.0238), (0.002, 0.0238), (0.002, 0.0226)]
    ring_b = _uv_gold(rotate_mesh_x(make_lathe_solid(ring_prof, radial_segs=48), math.pi * 0.5))
    f_rings = [translate_mesh(ring_b, fx, -0.081, -0.045) for fx in (-0.172, 0.172)]
    mesh_gold = merge_meshes([rule_t, rule_b, hp, *bolts, *f_rings])

    # Stepped Master Volume dial (Ø 52 mm x 28 mm, 60 segs, 0.4 mm diamond-cut chamfer) + amber-red pointer LED
    vol_body = _uv_slate(
        make_lathe_solid(
            [
                (-0.014, 0.0),
                (-0.014, 0.027),
                (-0.011, 0.027),
                (-0.009, 0.0258),
                (0.0136, 0.0256),
                (0.0140, 0.0252),
                (0.0140, 0.0178),
                (0.0135, 0.0),
            ],
            radial_segs=60,
            knurl_amp=0.00038,
            knurl_r_range=(3, 4),
        )
    )
    vol_ring = _uv_gold(make_lathe_solid([(-0.0135, 0.0262), (-0.0135, 0.0276), (-0.0105, 0.0276), (-0.0105, 0.0262)], radial_segs=60))
    vol_led = _uv_amber_led(translate_mesh(_slim_box(0.0028, 0.0092, 0.0022, 0.0003), 0.0, 0.0155, 0.0138))
    mesh_vol = merge_meshes([vol_body, vol_ring, vol_led])

    # Tactile ES micro-switch (instanced 14x) with gold bottom accent strip & 1.5 mm green LED jewel
    sw_body = _uv_slate(make_chamfered_box(0.021, 0.0092, 0.0095, 0.0012, 0.0004, segments=1))
    sw_gold = _uv_gold(translate_mesh(_slim_box(0.020, 0.0012, 0.0012, 0.0002), 0.0, -0.0038, 0.0049))
    sw_jewel = _uv_jewel(translate_mesh(_slim_box(0.0055, 0.0016, 0.0016, 0.0002), 0.0, 0.0024, 0.0049))
    mesh_switch = merge_meshes([sw_body, sw_gold, sw_jewel])

    # Decorative slim input selector micro-switches (lower right row, instanced 6x)
    inp_body = _uv_slate(_slim_box(0.0145, 0.0085, 0.008, 0.0004))
    inp_led = _uv_amber_led(translate_mesh(_slim_box(0.0036, 0.0014, 0.0014, 0.0002), 0.0, 0.0022, 0.0041))
    mesh_inp = merge_meshes([inp_body, inp_led])

    mesh_vfd = make_display_quad(0.216, 0.054, 0.0)
    mesh_glass = remap_glass_safe_uv(_slim_box(0.224, 0.062, 0.0022, 0.0004))

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_rosewood_cheeks", mesh_rosewood, 1),
        GlbMeshSpec("mesh_es_gold_trim", mesh_gold, 2),
        GlbMeshSpec("mesh_master_volume_emitter", mesh_vol, 0),
        GlbMeshSpec("mesh_micro_switch_cap", mesh_switch, 0),
        GlbMeshSpec("mesh_input_switch_cap", mesh_inp, 0),
        GlbMeshSpec("mesh_vfd_display", mesh_vfd, 3),
        GlbMeshSpec("mesh_vfd_glass", mesh_glass, 4),
    ]
    for ms in meshes:
        assert_ccw_outward(ms.mesh, f"hw-ta-e1000/{ms.name}")

    verify_uv_and_tilt_hygiene(
        "hw-ta-e1000",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_rosewood_cheeks", mesh_rosewood, False),
            ("mesh_es_gold_trim", mesh_gold, False),
            ("vol_body", vol_body, False),
            ("vol_ring", vol_ring, False),
            ("vol_led", vol_led, True),
            ("sw_body", sw_body, False),
            ("sw_gold", sw_gold, False),
            ("sw_jewel", sw_jewel, True),
            ("inp_body", inp_body, False),
            ("inp_led", inp_led, True),
            ("mesh_vfd_glass", mesh_glass, False),
        ],
    )

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Wood_Cheeks", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Gold_Trim", 2, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_Volume", 3, (0.154, 0.002, 0.025)),
        GlbNodeSpec("Display_VFD", 6, (-0.044, 0.024, 0.0124)),
        GlbNodeSpec("Glass_VFD_Pane", 7, (-0.044, 0.024, 0.0150)),
    ]

    row1 = [
        ("Button_Hall", -0.142),
        ("Button_Opera", -0.110),
        ("Button_Jazz", -0.078),
        ("Button_Church", -0.046),
        ("Button_Studio", -0.014),
        ("Button_Bypass", 0.018),
        ("Button_Dbfb", 0.050),
    ]
    for name, bx in row1:
        nodes.append(GlbNodeSpec(name, 4, (bx, -0.021, 0.0145)))

    row2 = [
        ("Button_EqUp_0", -0.142),
        ("Button_EqDown_0", -0.110),
        ("Button_EqUp_2", -0.078),
        ("Button_EqDown_2", -0.046),
        ("Button_EqUp_4", -0.014),
        ("Button_EqDown_4", 0.018),
    ]
    for name, bx in row2:
        nodes.append(GlbNodeSpec(name, 4, (bx, -0.048, 0.0145)))

    for i in range(6):
        ix = 0.096 + i * 0.0195
        nodes.append(GlbNodeSpec(f"InputSwitch_{i+1:02d}", 5, (ix, -0.048, 0.0138)))

    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"hw-ta-e1000 instanced triangles {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "hw-ta-e1000.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] hw-ta-e1000.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_hw_ta_e1000()
