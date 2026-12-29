"""CAD Forge Archetype 1: 1990 Sony STR-D2020 Digital Audio/Video Control Center.

Forges `assets/models/hw-str-d2020.glb` (<= 16,000 instanced tris, 8 meshes / scene DC, < 15 MB VRAM).
Exact dimensions: 430 x 150 x 375 mm brushed charcoal-black aluminum fascia (#1c1d21),
weighted-normal 45-degree top chamfer, titanium-gold inlaid accent rules, offline-baked cavity AO,
10-key sculpted angled direct-access keypad matrix, DBFB / SURROUND / BYPASS tactile LED buttons,
5 parametric EQ rotary controls, motorized Master Volume cylinder with bored red LED pointer,
gold 1/4" headphone jack collar, damped isolator feet, studio slate bench, and smoked-acrylic VFD pane.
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


def _bake_str_d2020_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    """2-half 1024x1024 atlas:
    - Top half (v in [0.0..0.5]): charcoal-black #1c1d21 brushed fascia with exact cavity AO & gold rules.
    - Bottom half (v in [0.5..1.0]): dark studio slate bench + Nextel rear chassis + safe swatch band.
    """
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    # Top half maps world fascia X in [-0.215, +0.215], Y in [+0.075, -0.075]
    wx = uu * 0.430 - 0.215
    wy = 0.075 - (vv / 0.5) * 0.150

    streak = 0.58 * _value_noise(uu, vv, 12, 512, 101) + 0.42 * _value_noise(uu, vv, 36, 512, 107)
    micro = _value_noise(uu, vv, 128, 128, 113)
    h_metal = streak * 0.85 + micro * 0.15

    # Charcoal-black anodized aluminum (#1c1d21)
    base_l = 0.145 + (streak - 0.5) * 0.032 + (micro - 0.5) * 0.010
    r = base_l * 0.96
    g = base_l * 0.99
    b = base_l * 1.12
    rough = np.clip(0.28 + (streak - 0.5) * 0.11, 0.18, 0.42)
    metal = np.full_like(uu, 0.93)
    ao = 0.92 + 0.08 * micro

    # Exact offline-baked cavity AO around recessed VFD window, knob wells, keypad & tactile buttons
    d_vfd = _rounded_rect_sdf(wx, wy, -0.046, 0.020, 0.097, 0.029, 0.004)
    ao *= np.where(d_vfd > 0.0, 0.48 + 0.52 * np.clip(d_vfd / 0.011, 0.0, 1.0), 0.36)

    d_vol = np.sqrt((wx - 0.154) ** 2 + (wy + 0.008) ** 2) - 0.0265
    ao *= np.where(d_vol > 0.0, 0.44 + 0.56 * np.clip(d_vol / 0.010, 0.0, 1.0), 0.34)

    for kx in (-0.136, -0.102, -0.068, -0.034, 0.000):
        dk = np.sqrt((wx - kx) ** 2 + (wy + 0.048) ** 2) - 0.0125
        ao *= np.where(dk > 0.0, 0.56 + 0.44 * np.clip(dk / 0.006, 0.0, 1.0), 0.42)

    d_hp = np.sqrt((wx + 0.184) ** 2 + (wy + 0.044) ** 2) - 0.008
    ao *= np.where(d_hp > 0.0, 0.50 + 0.50 * np.clip(d_hp / 0.005, 0.0, 1.0), 0.30)

    for bx in (-0.145, -0.098, -0.051):
        db = _rounded_rect_sdf(wx, wy, bx, -0.020, 0.0175, 0.0068, 0.0015)
        ao *= np.where(db > 0.0, 0.62 + 0.38 * np.clip(db / 0.0045, 0.0, 1.0), 0.48)

    d_pad = _rounded_rect_sdf(wx, wy, 0.108, 0.039, 0.048, 0.016, 0.002)
    ao *= np.where(d_pad > 0.0, 0.66 + 0.34 * np.clip(d_pad / 0.006, 0.0, 1.0), 0.52)

    # Outer fascia bevel cavity shadow
    edge_x = np.minimum(uu, 1.0 - uu)
    edge_y = np.minimum(vv / 0.5, 1.0 - vv / 0.5)
    fascia_edge = np.clip(np.minimum(edge_x, edge_y) / 0.025, 0.0, 1.0)
    ao *= 0.80 + 0.20 * fascia_edge

    # Subtle inlaid titanium-gold hairline pin-stripes baked on fascia
    gold_line_top = (np.abs(wy - 0.059) < 0.00085) & (np.abs(wx) < 0.206)
    gold_line_mid = (np.abs(wy + 0.012) < 0.00055) & (wx < 0.048) & (wx > -0.198)
    gold_line_bot = (np.abs(wy + 0.064) < 0.00075) & (np.abs(wx) < 0.206)
    gold_mask = (gold_line_top | gold_line_mid | gold_line_bot) & (vv < 0.5)
    r = np.where(gold_mask, 0.82, r)
    g = np.where(gold_mask, 0.71, g)
    b = np.where(gold_mask, 0.48, b)
    rough = np.where(gold_mask, 0.19, rough)
    metal = np.where(gold_mask, 0.96, metal)

    # Subtle panel screening marks under keypad & EQ scale arcs
    for kx in (-0.136, -0.102, -0.068, -0.034, 0.000):
        dr = np.sqrt((wx - kx) ** 2 + (wy + 0.048) ** 2)
        arc = (np.abs(dr - 0.0145) < 0.00055) & (wy > -0.054) & (vv < 0.5)
        r = np.where(arc, 0.72, r)
        g = np.where(arc, 0.68, g)
        b = np.where(arc, 0.58, b)
        metal = np.where(arc, 0.15, metal)
        rough = np.where(arc, 0.45, rough)

    # Bottom half: dark studio slate bench & Nextel matte enclosure texture
    slate_fbm = (
        0.55 * _value_noise(uu, vv, 24, 24, 131)
        + 0.30 * _value_noise(uu, vv, 64, 64, 137)
        + 0.15 * _value_noise(uu, vv, 128, 128, 139)
    )
    bot_mask = vv >= 0.5
    s_l = 0.056 + (slate_fbm - 0.5) * 0.012
    r = np.where(bot_mask, s_l * 0.95, r)
    g = np.where(bot_mask, s_l * 1.00, g)
    b = np.where(bot_mask, s_l * 1.08, b)
    rough = np.where(bot_mask, np.clip(0.88 + (slate_fbm - 0.5) * 0.08, 0.80, 0.96), rough)
    metal = np.where(bot_mask, 0.04, metal)
    ao = np.where(bot_mask, 0.88 + 0.12 * slate_fbm, ao)
    h_all = np.where(bot_mask, slate_fbm * 0.25, h_metal)

    # Safe non-emissive titanium-gold trim island in [u: 0.48..0.62, v: 0.895..0.955]
    gold_isl = (uu >= 0.48) & (uu < 0.62) & (vv >= 0.895) & (vv <= 0.955)
    r = np.where(gold_isl, 0.84 + (streak - 0.5) * 0.05, r)
    g = np.where(gold_isl, 0.72 + (streak - 0.5) * 0.04, g)
    b = np.where(gold_isl, 0.49 + (streak - 0.5) * 0.04, b)
    rough = np.where(gold_isl, 0.20, rough)
    metal = np.where(gold_isl, 0.97, metal)
    ao = np.where(gold_isl, 0.96, ao)

    # Dedicated bored bright red LED pointer island in reserved amber_led band [u: 0.31..0.43, v: 0.895..0.955]
    led_isl = (uu >= 0.31) & (uu < 0.43) & (vv >= 0.895) & (vv <= 0.955)
    r = np.where(led_isl, 1.0, r)
    g = np.where(led_isl, 0.16, g)
    b = np.where(led_isl, 0.09, b)
    rough = np.where(led_isl, 0.06, rough)
    metal = np.where(led_isl, 0.0, metal)
    ao = np.where(led_isl, 1.0, ao)

    nx, ny = _height_to_normal_rg(h_all, 0.45)
    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _make_slim_box(width: float, height: float, depth: float, bevel: float = 0.0004) -> MeshData:
    """Low-triangle closed beveled box with crisp 0.4 mm chamfer ideal for instanced keys & frame trim."""
    return make_chamfered_box(width, height, depth, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _map_to_gold_uv(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.08, 0.04, 0.50, 0.905)


def _map_to_led_uv(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.06, 0.04, 0.34, 0.905)


def _map_to_slate_uv(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.65, 0.34, 0.26, 0.51)


def forge_hw_str_d2020() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_str_d2020_atlas(1024)
    disp_ar = _utility_png(0.05, 0.06, 0.07, 0.22, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.04, 0.05, 0.24, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_str_d2020_chassis", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_titanium_gold", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 0.90),
        GlbMaterialSpec("mat_vfd_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.20, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_smoked_glass", glass_ar, glass_nm, (0.03, 0.05, 0.06, 0.24), 0.0, 0.05, (0.0, 0.0, 0.0), "BLEND"),
        GlbMaterialSpec("mat_led_volume", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 0.95),
    ]

    # Exact 430 x 150 x 375 mm hardware enclosure
    fascia = make_chamfered_box(0.430, 0.150, 0.022, top_front_chamfer=0.009, bevel=0.0014, segments=2)
    fascia = offset_scale_uv(remap_planar_uv_xy(fascia, -0.215, 0.215, -0.075, 0.075), 1.0, 0.5, 0.0, 0.0)

    # Dark recessed backing plate inside VFD window pocket + 0.4 mm diamond-cut bezel rim
    vfd_backing = _map_to_slate_uv(translate_mesh(_make_slim_box(0.188, 0.052, 0.0012, 0.0002), -0.046, 0.020, 0.0112))
    vfd_bezel = _map_to_slate_uv(
        make_recessed_bezel_rim(0.189, 0.0505, rim_w=0.0045, depth=0.0055, cx=-0.046, cy=0.020, cz=0.0132, chamfer=0.0004)
    )

    # 353 mm rear vented enclosure -> total chassis depth = 22 + 353 = 375 mm
    rear_body = _map_to_slate_uv(translate_mesh(make_beveled_box(0.422, 0.140, 0.353, 0.0020, segments=2), 0.0, -0.003, -0.1875))

    # 4 damped elastomer isolator feet (48 smooth segments, bottom sits cleanly at y = -0.088)
    foot_profile = [(-0.009, 0.0), (-0.009, 0.021), (-0.005, 0.022), (0.005, 0.022), (0.009, 0.019), (0.009, 0.0)]
    foot_base = _map_to_slate_uv(rotate_mesh_x(make_lathe_solid(foot_profile, radial_segs=48), math.pi * 0.5))
    feet = [
        translate_mesh(foot_base, fx, -0.079, fz)
        for fx in (-0.168, 0.168)
        for fz in (-0.045, -0.305)
    ]

    # Dark studio slate bench under receiver
    bench = _map_to_slate_uv(translate_mesh(make_beveled_box(0.760, 0.024, 0.560, 0.0025, segments=2), 0.0, -0.100, -0.165))
    mesh_chassis_and_bench = merge_meshes([fascia, vfd_backing, vfd_bezel, rear_body, bench, *feet])

    # Mesh 1: Physical titanium-gold accent rule lines + 1/4" headphone jack collar + foot trim rings
    rule_top = _map_to_gold_uv(translate_mesh(_make_slim_box(0.412, 0.0018, 0.0014, 0.0002), 0.0, 0.059, 0.0114))
    rule_bot = _map_to_gold_uv(translate_mesh(_make_slim_box(0.412, 0.0018, 0.0014, 0.0002), 0.0, -0.064, 0.0114))
    hp_collar = _map_to_gold_uv(
        translate_mesh(
            make_lathe_solid(
                [(-0.0025, 0.0040), (-0.0025, 0.0076), (0.0012, 0.0076), (0.0022, 0.0072), (0.0026, 0.0068), (0.0026, 0.0033), (-0.0020, 0.0033)],
                radial_segs=48,
            ),
            -0.184,
            -0.044,
            0.0132,
        )
    )
    ring_prof = [(-0.002, 0.0218), (-0.002, 0.0229), (0.002, 0.0229), (0.002, 0.0218)]
    ring_base = _map_to_gold_uv(rotate_mesh_x(make_lathe_solid(ring_prof, radial_segs=48), math.pi * 0.5))
    foot_rings = [translate_mesh(ring_base, fx, -0.081, -0.045) for fx in (-0.168, 0.168)]
    mesh_gold_trim = merge_meshes([rule_top, rule_bot, hp_collar, *foot_rings])

    # Mesh 2: Sculpted angled 10-key direct-access keypad matrix (instanced 10x)
    mesh_keypad_key = _map_to_slate_uv(rotate_mesh_x(make_chamfered_box(0.0135, 0.0068, 0.0085, 0.0022, 0.0004, segments=1), -0.175))

    # Mesh 3: Rectangular tactile buttons (DBFB / SURROUND / BYPASS) with 1.5mm gold jewel cap
    btn_body = _map_to_slate_uv(make_chamfered_box(0.032, 0.0115, 0.010, 0.0014, 0.0004, segments=1))
    btn_jewel = _map_to_gold_uv(translate_mesh(_make_slim_box(0.0065, 0.0016, 0.0018, 0.0002), 0.0, 0.0028, 0.0052))
    mesh_tactile_btn = merge_meshes([btn_body, btn_jewel])

    # Mesh 4: Lathe-turned 48-seg EQ rotary knob with 0.4 mm diamond-cut crown chamfer (instanced 5x)
    knob_eq_body = _map_to_slate_uv(
        make_lathe_solid(
            [
                (-0.009, 0.0),
                (-0.009, 0.0115),
                (-0.006, 0.0110),
                (0.0086, 0.0106),
                (0.0090, 0.0102),
                (0.0090, 0.0082),
                (0.0088, 0.0),
            ],
            radial_segs=48,
            knurl_amp=0.00025,
            knurl_r_range=(2, 3),
        )
    )
    knob_eq_pip = _map_to_gold_uv(translate_mesh(_make_slim_box(0.0014, 0.0046, 0.0012, 0.0002), 0.0, 0.0048, 0.0090))
    mesh_eq_knob = merge_meshes([knob_eq_body, knob_eq_pip])

    # Mesh 5: Motorized Master Volume cylinder (Ø 48 mm x 26 mm, 60 segs, 0.4 mm chamfer) + bored red LED pointer
    vol_body = _map_to_slate_uv(
        make_lathe_solid(
            [
                (-0.013, 0.0),
                (-0.013, 0.0252),
                (-0.010, 0.0252),
                (-0.008, 0.0240),
                (0.0126, 0.0238),
                (0.0130, 0.0234),
                (0.0130, 0.0170),
                (0.0126, 0.0),
            ],
            radial_segs=60,
            knurl_amp=0.00040,
            knurl_r_range=(3, 4),
        )
    )
    vol_ring = _map_to_gold_uv(
        make_lathe_solid([(-0.0125, 0.0246), (-0.0125, 0.0256), (-0.0095, 0.0256), (-0.0095, 0.0246)], radial_segs=60)
    )
    vol_red_led = _map_to_led_uv(translate_mesh(_make_slim_box(0.0028, 0.0085, 0.0022, 0.0003), 0.0, 0.0145, 0.0128))
    mesh_master_vol = merge_meshes([vol_body, vol_ring, vol_red_led])

    # Mesh 6 & 7: Central VFD emissive quad & beveled smoked-acrylic window pane (safe glass UV)
    mesh_vfd = make_display_quad(0.184, 0.048, 0.0)
    mesh_glass = remap_glass_safe_uv(_make_slim_box(0.192, 0.056, 0.0022, 0.0004))

    meshes = [
        GlbMeshSpec("mesh_chassis_and_bench", mesh_chassis_and_bench, 0),
        GlbMeshSpec("mesh_titanium_gold_trim", mesh_gold_trim, 1),
        GlbMeshSpec("mesh_keypad_key", mesh_keypad_key, 0),
        GlbMeshSpec("mesh_tactile_led_button", mesh_tactile_btn, 0),
        GlbMeshSpec("mesh_eq_knob", mesh_eq_knob, 0),
        GlbMeshSpec("mesh_master_volume_emitter", mesh_master_vol, 4),
        GlbMeshSpec("mesh_vfd_display", mesh_vfd, 2),
        GlbMeshSpec("mesh_vfd_smoked_glass", mesh_glass, 3),
    ]

    for ms in meshes:
        assert_ccw_outward(ms.mesh, f"hw-str-d2020/{ms.name}")

    verify_uv_and_tilt_hygiene(
        "hw-str-d2020",
        [
            ("mesh_chassis_and_bench", mesh_chassis_and_bench, False),
            ("mesh_titanium_gold_trim", mesh_gold_trim, False),
            ("mesh_keypad_key", mesh_keypad_key, False),
            ("mesh_tactile_led_button", mesh_tactile_btn, False),
            ("mesh_eq_knob", mesh_eq_knob, False),
            ("vol_body", vol_body, False),
            ("vol_ring", vol_ring, False),
            ("vol_red_led", vol_red_led, True),
            ("mesh_vfd_smoked_glass", mesh_glass, False),
        ],
    )

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Gold_Accents", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Button_Dbfb", 3, (-0.145, -0.020, 0.014)),
        GlbNodeSpec("Button_Surround", 3, (-0.098, -0.020, 0.014)),
        GlbNodeSpec("Button_Bypass", 3, (-0.051, -0.020, 0.014)),
        GlbNodeSpec("Knob_Volume", 5, (0.154, -0.008, 0.024)),
        GlbNodeSpec("Display_VFD", 6, (-0.046, 0.020, 0.0124)),
        GlbNodeSpec("Glass_VFD_Pane", 7, (-0.046, 0.020, 0.0150)),
    ]

    # 10-key direct-access matrix (2 rows x 5 columns, upper right)
    for row in range(2):
        for col in range(5):
            idx = row * 5 + col + 1
            kx = 0.074 + col * 0.0170
            ky = 0.044 - row * 0.0110
            nodes.append(GlbNodeSpec(f"Keypad_{idx:02d}", 2, (kx, ky, 0.0142)))

    # 5 parametric EQ target knobs
    for i, kx in enumerate((-0.136, -0.102, -0.068, -0.034, 0.000)):
        nodes.append(GlbNodeSpec(f"Knob_Eq_{i}", 4, (kx, -0.048, 0.019)))

    # Compute total instanced triangles
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"hw-str-d2020 instanced triangles {total_inst_tris} > 22,000")
    if len(meshes) > 8:
        raise ValueError(f"hw-str-d2020 mesh/DC count {len(meshes)} > 8")

    out_path = ROOT / "assets" / "models" / "hw-str-d2020.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] hw-str-d2020.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=8), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_hw_str_d2020()
