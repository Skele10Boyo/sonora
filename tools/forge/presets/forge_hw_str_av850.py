"""Bespoke 3D CAD Forge for the 1987 Sony STR-AV850 Legato Linear VFD Spectrum Receiver.

Dimensions: 430 x 135 x 345 mm. Iconic 1987 Sony architectural-grid industrial design:
flat matte-charcoal aluminum fascia partitioned by crisp 1 mm cool-grey (#8a9099) architectural
rule lines into flush rectangular feather-touch metal switch tiles, each set with a 2 mm green
or red rectangular LED jewel (no rotary knobs). Features wide 4:1 smoked VFD pane, right-hand
VOLUME UP/DOWN rocker tiles, lower BASS/TREBLE/SURROUND/BYPASS tiles, and direct input tiles.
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


def _bake_str_av850_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    # Top half [v in 0..0.5]: 430 x 135 mm flat matte-charcoal architectural-grid fascia
    wx = uu * 0.430 - 0.215
    wy = 0.0675 - (vv / 0.5) * 0.135

    grain = 0.55 * _value_noise(uu, vv, 20, 512, 601) + 0.45 * _value_noise(uu, vv, 64, 256, 607)
    micro = _value_noise(uu, vv, 128, 128, 613)
    h_metal = grain * 0.7 + micro * 0.3

    base_l = 0.132 + (grain - 0.5) * 0.020 + (micro - 0.5) * 0.010
    r = base_l * 0.96
    g = base_l * 0.99
    b = base_l * 1.06
    rough = np.clip(0.42 + (micro - 0.5) * 0.12, 0.30, 0.54)
    metal = np.full_like(uu, 0.72)
    ao = 0.94 + 0.06 * micro

    # Crisp 1 mm cool-grey (#8a9099) architectural rule grid partitioning fascia zones
    in_top = vv < 0.5
    h_rules = (
        (np.abs(wy - 0.056) < 0.0007)
        | (np.abs(wy + 0.022) < 0.0007)
        | (np.abs(wy + 0.058) < 0.0007)
        | ((np.abs(wy - 0.014) < 0.0006) & (wx > 0.042) & (wx < 0.198))
    )
    v_rules = (
        (np.abs(wx - 0.042) < 0.0007)
        | (np.abs(wx - 0.114) < 0.0007)
        | ((np.abs(wx + 0.146) < 0.0006) & (wy < -0.022) & (wy > -0.058))
        | ((np.abs(wx + 0.058) < 0.0006) & (wy < -0.022) & (wy > -0.058))
        | ((np.abs(wx - 0.002) < 0.0006) & (wy < -0.022) & (wy > -0.058))
    )
    grid = (h_rules | v_rules) & in_top & (np.abs(wx) < 0.208) & (np.abs(wy) < 0.062)
    r = np.where(grid, 0.54, r)
    g = np.where(grid, 0.565, g)
    b = np.where(grid, 0.60, b)
    metal = np.where(grid, 0.45, metal)
    rough = np.where(grid, 0.32, rough)

    # Subtle cavity AO around VFD & recessed feather-touch tiles
    d_vfd = _rounded_rect_sdf(wx, wy, -0.072, 0.018, 0.110, 0.030, 0.0025)
    ao *= np.where(d_vfd > 0.0, 0.48 + 0.52 * np.clip(d_vfd / 0.010, 0.0, 1.0), 0.36)

    for bx in (-0.172, -0.124, -0.076, -0.028, 0.026, 0.078):
        db = _rounded_rect_sdf(wx, wy, bx, -0.041, 0.019, 0.009, 0.001)
        ao *= np.where(db > 0.0, 0.62 + 0.38 * np.clip(db / 0.0035, 0.0, 1.0), 0.50)

    for by in (0.034, -0.006):
        db = _rounded_rect_sdf(wx, wy, 0.156, by, 0.032, 0.012, 0.001)
        ao *= np.where(db > 0.0, 0.60 + 0.40 * np.clip(db / 0.004, 0.0, 1.0), 0.48)

    edge_x = np.minimum(uu, 1.0 - uu)
    edge_y = np.minimum(vv / 0.5, 1.0 - vv / 0.5)
    ao *= 0.80 + 0.20 * np.clip(np.minimum(edge_x, edge_y) / 0.024, 0.0, 1.0)

    # Bottom half: dark matte rear hood / slate + dedicated LED & cool-grey tile rule islands
    bot = vv >= 0.5
    fbm = 0.55 * _value_noise(uu, vv, 24, 24, 617) + 0.30 * _value_noise(uu, vv, 64, 64, 619) + 0.15 * micro
    sl = 0.056 + (fbm - 0.5) * 0.012
    r = np.where(bot, sl * 0.96, r)
    g = np.where(bot, sl * 0.99, g)
    b = np.where(bot, sl * 1.06, b)
    rough = np.where(bot, np.clip(0.86 + (fbm - 0.5) * 0.08, 0.78, 0.96), rough)
    metal = np.where(bot, 0.06, metal)
    ao = np.where(bot, 0.88 + 0.12 * fbm, ao)
    h_all = np.where(bot, fbm * 0.22, h_metal)

    # [0.00..0.12, 0.89..0.96]: Reserved strictly for active green LED rectangular jewel
    jewel_isl = (uu >= 0.01) & (uu < 0.11) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(jewel_isl, 0.18, r)
    g = np.where(jewel_isl, 0.95, g)
    b = np.where(jewel_isl, 0.72, b)
    rough = np.where(jewel_isl, 0.08, rough)
    metal = np.where(jewel_isl, 0.0, metal)
    ao = np.where(jewel_isl, 1.0, ao)

    # [0.30..0.44, 0.89..0.96]: Red 2 mm rectangular LED jewel island (AMBER_UV)
    red_isl = (uu >= 0.31) & (uu < 0.43) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(red_isl, 1.0, r)
    g = np.where(red_isl, 0.22, g)
    b = np.where(red_isl, 0.10, b)
    rough = np.where(red_isl, 0.08, rough)
    metal = np.where(red_isl, 0.0, metal)
    ao = np.where(red_isl, 1.0, ao)

    # [0.48..0.62, 0.89..0.96]: Non-emissive cool-grey #8a9099 architectural rule strip island
    grey_isl = (uu >= 0.48) & (uu < 0.62) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(grey_isl, 0.54, r)
    g = np.where(grey_isl, 0.565, g)
    b = np.where(grey_isl, 0.60, b)
    rough = np.where(grey_isl, 0.30, rough)
    metal = np.where(grey_isl, 0.58, metal)
    ao = np.where(grey_isl, 0.96, ao)

    nx, ny = _height_to_normal_rg(h_all, 0.42)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0004) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.08, 0.05, 0.02, 0.90)


def _uv_red_led(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.05, 0.32, 0.90)


def _uv_grey(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.05, 0.50, 0.90)


def _uv_slate(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.32, 0.30, 0.65, 0.54)


def forge_hw_str_av850() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_str_av850_atlas(1024)
    disp_ar = _utility_png(0.04, 0.06, 0.07, 0.22, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.03, 0.05, 0.24, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_str_av850_grid", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 0.88, 1.0),
        GlbMaterialSpec("mat_vfd_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.20, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_smoked_glass", glass_ar, glass_nm, (0.03, 0.05, 0.06, 0.24), 0.0, 0.05, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # Exact 430 x 135 x 345 mm flat 1987 architectural-grid fascia
    fascia = make_beveled_box(0.430, 0.135, 0.018, bevel=0.0010, segments=2)
    fascia = offset_scale_uv(remap_planar_uv_xy(fascia, -0.215, 0.215, -0.0675, 0.0675), 0.984, 0.476, 0.008, 0.012)

    # Flush VFD pocket bezel with 0.4 mm diamond-cut specular chamfer rim
    vfd_back = _uv_slate(translate_mesh(_slim_box(0.216, 0.057, 0.0012, 0.0002), -0.072, 0.018, 0.0092))
    vfd_rim = _uv_slate(
        make_recessed_bezel_rim(0.216, 0.056, rim_w=0.0040, depth=0.0040, cx=-0.072, cy=0.018, cz=0.0108, chamfer=0.0004)
    )

    # Rear enclosure (18 + 327 = 345 mm total depth)
    rear_body = _uv_slate(translate_mesh(make_beveled_box(0.422, 0.128, 0.327, 0.0016, segments=2), 0.0, -0.002, -0.1725))

    foot_prof = [(-0.009, 0.0), (-0.009, 0.020), (-0.005, 0.021), (0.005, 0.021), (0.009, 0.018), (0.009, 0.0)]
    foot_b = _uv_slate(rotate_mesh_x(make_lathe_solid(foot_prof, radial_segs=48), math.pi * 0.5))
    feet = [translate_mesh(foot_b, fx, -0.072, fz) for fx in (-0.170, 0.170) for fz in (-0.042, -0.282)]
    plinth = _uv_slate(translate_mesh(make_beveled_box(0.760, 0.024, 0.545, 0.0025, segments=2), 0.0, -0.093, -0.158))
    mesh_chassis = merge_meshes([fascia, vfd_back, vfd_rim, rear_body, plinth, *feet])

    # Crisp physical 1 mm raised cool-grey (#8a9099) architectural rule strips
    r_top = _uv_grey(translate_mesh(_slim_box(0.412, 0.0012, 0.0012, 0.0001), 0.0, 0.056, 0.0095))
    r_mid = _uv_grey(translate_mesh(_slim_box(0.412, 0.0012, 0.0012, 0.0001), 0.0, -0.022, 0.0095))
    r_bot = _uv_grey(translate_mesh(_slim_box(0.412, 0.0012, 0.0012, 0.0001), 0.0, -0.058, 0.0095))
    r_v1 = _uv_grey(translate_mesh(_slim_box(0.0012, 0.114, 0.0012, 0.0001), 0.042, -0.001, 0.0095))
    r_v2 = _uv_grey(translate_mesh(_slim_box(0.0012, 0.114, 0.0012, 0.0001), 0.114, -0.001, 0.0095))
    mesh_rules = merge_meshes([r_top, r_mid, r_bot, r_v1, r_v2])

    # Large right-hand flush feather-touch VOLUME rocker tile (58 x 22 mm) with 2 mm green LED jewel
    vol_tile_body = _uv_slate(_slim_box(0.058, 0.022, 0.006, 0.0004))
    vol_tile_rim = _uv_grey(translate_mesh(_slim_box(0.060, 0.0012, 0.0062, 0.0001), 0.0, 0.0112, 0.0))
    vol_tile_jewel = _uv_jewel(translate_mesh(_slim_box(0.008, 0.0022, 0.0016, 0.0002), -0.018, 0.0, 0.0033))
    mesh_vol_tile = merge_meshes([vol_tile_body, vol_tile_rim, vol_tile_jewel])

    # Lower-rail flush feather-touch control tiles (36 x 16 mm) with 2 mm green LED jewel
    ctrl_body = _uv_slate(_slim_box(0.036, 0.016, 0.006, 0.0004))
    ctrl_rim = _uv_grey(translate_mesh(_slim_box(0.038, 0.0012, 0.0062, 0.0001), 0.0, 0.0082, 0.0))
    ctrl_jewel = _uv_jewel(translate_mesh(_slim_box(0.006, 0.0022, 0.0016, 0.0002), 0.0, 0.0040, 0.0033))
    mesh_ctrl_tile = merge_meshes([ctrl_body, ctrl_rim, ctrl_jewel])

    # Decorative input synthesizer feather-touch tiles with 2 mm red rectangular LED jewel
    inp_body = _uv_slate(_slim_box(0.026, 0.012, 0.0055, 0.0004))
    inp_led = _uv_red_led(translate_mesh(_slim_box(0.0055, 0.0020, 0.0014, 0.0002), 0.0, 0.0028, 0.0030))
    mesh_inp_tile = merge_meshes([inp_body, inp_led])

    mesh_vfd = make_display_quad(0.212, 0.053, 0.0)
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.218, 0.058, 0.0))

    verify_uv_and_tilt_hygiene(
        "hw-str-av850",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_arch_rules", mesh_rules, False),
            ("vol_tile_body", merge_meshes([vol_tile_body, vol_tile_rim]), False),
            ("vol_tile_jewel", vol_tile_jewel, True),
            ("ctrl_body", merge_meshes([ctrl_body, ctrl_rim]), False),
            ("ctrl_jewel", ctrl_jewel, True),
            ("inp_body", inp_body, False),
            ("inp_led", inp_led, True),
            ("mesh_vfd_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_vfd, -0.072, 0.018, 0.0102),
        pre_tilt_glass=translate_mesh(mesh_glass, -0.072, 0.018, 0.0124),
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_arch_rules", mesh_rules, 0),
        GlbMeshSpec("mesh_vol_tile_cap", mesh_vol_tile, 0),
        GlbMeshSpec("mesh_ctrl_tile_cap", mesh_ctrl_tile, 0),
        GlbMeshSpec("mesh_inp_tile_cap", mesh_inp_tile, 0),
        GlbMeshSpec("mesh_vfd_display", mesh_vfd, 1),
        GlbMeshSpec("mesh_vfd_glass", mesh_glass, 2),
    ]
    for ms in meshes:
        assert_ccw_outward(ms.mesh, f"hw-str-av850/{ms.name}")

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Arch_Rules", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Button_VolumeUp", 2, (0.158, 0.034, 0.0112)),
        GlbNodeSpec("Button_VolumeDown", 2, (0.158, -0.006, 0.0112)),
        GlbNodeSpec("Button_BassDown", 3, (-0.172, -0.041, 0.0112)),
        GlbNodeSpec("Button_BassUp", 3, (-0.124, -0.041, 0.0112)),
        GlbNodeSpec("Button_TrebleDown", 3, (-0.076, -0.041, 0.0112)),
        GlbNodeSpec("Button_TrebleUp", 3, (-0.028, -0.041, 0.0112)),
        GlbNodeSpec("Button_Surround", 3, (0.026, -0.041, 0.0112)),
        GlbNodeSpec("Button_Bypass", 3, (0.078, -0.041, 0.0112)),
        GlbNodeSpec("Display_VFD", 5, (-0.072, 0.018, 0.0102)),
        GlbNodeSpec("Glass_VFD_Pane", 6, (-0.072, 0.018, 0.0124)),
    ]

    for row_i, ry in enumerate((0.036, 0.014, -0.006)):
        for col_i, cx in enumerate((0.062, 0.094)):
            idx = row_i * 2 + col_i + 1
            nodes.append(GlbNodeSpec(f"InputTile_{idx:02d}", 4, (cx, ry, 0.0110)))

    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"hw-str-av850 instanced triangles {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "hw-str-av850.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] hw-str-av850.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_hw_str_av850()
