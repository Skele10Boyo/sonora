"""CAD Forge Archetype 3: MiniMeters Quad CNC Desktop Mastering Meter Bridge.

Forges `assets/models/minimeters-quad.glb` (<= 9,000 tris, 5 meshes / scene DC, < 14 MB VRAM).
Physical dimensions: 360 x 95 x 65 mm brushed-obsidian CNC aluminum desktop bridge tilted back
at 22 degrees on molded elastomer feet over a dark studio desk slab, with recessed anti-reflective
beveled glass over the 1536x384 Rgba16Float 4-module mastering analyzer surface.
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tools" / "forge"))

from cad_lib.bevel_mesh import (
    assert_ccw_outward,
    make_beveled_box,
    make_chamfered_box,
    make_display_quad,
    make_lathe_solid,
    merge_meshes,
    offset_scale_uv,
    remap_planar_uv_xy,
    rotate_mesh_x,
    rotate_mesh_y,
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise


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
    return np.sqrt(np.maximum(qx, 0.0) ** 2 + np.maximum(qy, 0.0) ** 2) + np.minimum(np.maximum(qx, qy), 0.0) - r


def _bake_obsidian_cnc(size: int = 512) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    wx = uu * 0.360 - 0.180
    wy = 0.0475 - vv * 0.095

    streak = 0.60 * _value_noise(uu, vv, 8, 256, 307) + 0.40 * _value_noise(uu, vv, 24, 256, 311)
    micro = _value_noise(uu, vv, 96, 96, 313)
    base = 0.13 + (streak - 0.5) * 0.032
    r, g, b = base * 0.90, base * 1.00, base * 1.18
    rough = np.clip(0.26 + (streak - 0.5) * 0.10, 0.16, 0.38)
    metal = np.full_like(uu, 0.94)

    # Recessed 4:1 analyzer screen pocket AO
    d_scr = _rounded_rect_sdf(wx, wy, 0.0, 0.0, 0.168, 0.043, 0.004)
    ao = np.where(d_scr > 0.0, 0.46 + 0.54 * np.clip(d_scr / 0.008, 0.0, 1.0), 0.34)
    ao *= 0.90 + 0.10 * micro
    nx, ny = _height_to_normal_rg(streak * 0.8 + micro * 0.2, 0.65)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _bake_desk_elastomer(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    fbm = 0.58 * _value_noise(uu, vv, 24, 24, 331) + 0.42 * _value_noise(uu, vv, 64, 64, 337)
    base = 0.048 + (fbm - 0.5) * 0.012
    r, g, b = base * 0.94, base * 0.98, base * 1.08
    rough = np.clip(0.90 + (fbm - 0.5) * 0.08, 0.82, 0.97)
    metal = np.full_like(uu, 0.02)
    ao = 0.88 + 0.12 * fbm
    nx, ny = _height_to_normal_rg(fbm, 0.30)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _bake_titanium_bezel(size: int = 128) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = _value_noise(uu, vv, 8, 128, 347)
    r = 0.62 + (streak - 0.5) * 0.06
    g = 0.64 + (streak - 0.5) * 0.06
    b = 0.68 + (streak - 0.5) * 0.06
    rough = np.clip(0.20 + (streak - 0.5) * 0.08, 0.12, 0.30)
    metal = np.full_like(uu, 0.96)
    ao = np.full_like(uu, 0.94)
    nx, ny = _height_to_normal_rg(streak, 1.2)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_minimeters_quad() -> tuple[int, int]:
    cnc_ar, cnc_nm = _bake_obsidian_cnc(512)
    desk_ar, desk_nm = _bake_desk_elastomer(256)
    bez_ar, bez_nm = _bake_titanium_bezel(128)
    disp_ar = _utility_png(0.04, 0.05, 0.07, 0.18, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    ar_glass = _utility_png(0.02, 0.05, 0.09, 0.20, 16)
    ar_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_obsidian_cnc", cnc_ar, cnc_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_titanium_bezel", bez_ar, bez_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 0.95),
        GlbMaterialSpec("mat_desk_elastomer", desk_ar, desk_nm, (1.0, 1.0, 1.0, 1.0), 0.05, 1.0),
        GlbMaterialSpec("mat_minimeters_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.18, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_ar_glass", ar_glass, ar_nm, (0.02, 0.06, 0.11, 0.18), 0.0, 0.04, (0.0, 0.0, 0.0), "BLEND"),
    ]

    tilt = math.radians(-22.0)  # tilts front display face upward +22 degrees toward listener
    bridge_y = 0.008

    # Mesh 0: 360 x 95 x 65 mm brushed-obsidian CNC unibody + rear cooling fins + desk slab
    unibody = make_chamfered_box(0.360, 0.095, 0.065, top_front_chamfer=0.006, bevel=0.0020, segments=2)
    unibody = remap_planar_uv_xy(unibody, -0.180, 0.180, -0.0475, 0.0475)
    # Recessed dark backing plate
    backing = translate_mesh(make_chamfered_box(0.336, 0.086, 0.0012, 0.0002, 0.0002, segments=1), 0.0, 0.0, 0.0328)
    # 6 rear anodized heat-dissipation fins
    fins = [
        translate_mesh(make_chamfered_box(0.280, 0.004, 0.010, 0.001, 0.0005, segments=1), 0.0, -0.025 + i * 0.010, -0.036)
        for i in range(6)
    ]
    mesh_body = translate_mesh(rotate_mesh_x(merge_meshes([unibody, backing, *fins]), tilt), 0.0, bridge_y, 0.0)

    # Mesh 1: Diamond-cut titanium bezel framing the 4:1 screen + right-side dim/trim wheel
    bt = translate_mesh(make_chamfered_box(0.344, 0.0048, 0.0060, 0.0012, 0.0006, segments=1), 0.0, 0.0439, 0.0345)
    bb = translate_mesh(make_chamfered_box(0.344, 0.0048, 0.0060, 0.0012, 0.0006, segments=1), 0.0, -0.0439, 0.0345)
    bl = translate_mesh(make_chamfered_box(0.0048, 0.092, 0.0060, 0.0012, 0.0006, segments=1), -0.1695, 0.0, 0.0345)
    br = translate_mesh(make_chamfered_box(0.0048, 0.092, 0.0060, 0.0012, 0.0006, segments=1), 0.1695, 0.0, 0.0345)
    wheel = translate_mesh(
        rotate_mesh_y(
            make_lathe_solid(
                [(-0.006, 0.0), (-0.006, 0.013), (-0.003, 0.0135), (0.003, 0.0135), (0.006, 0.0125), (0.006, 0.0)],
                radial_segs=28,
                knurl_amp=0.00045,
                knurl_r_range=(2, 3),
            ),
            math.pi * 0.5,
        ),
        0.184,
        -0.010,
        -0.002,
    )
    mesh_bezel = translate_mesh(rotate_mesh_x(merge_meshes([bt, bb, bl, br, wheel]), tilt), 0.0, bridge_y, 0.0)

    # Mesh 2: Elastomer desk cradle wedges + dark studio desk slab (desk top at y = -0.052)
    foot_l = translate_mesh(make_beveled_box(0.046, 0.028, 0.088, 0.0030, segments=2), -0.132, -0.038, -0.006)
    foot_r = translate_mesh(make_beveled_box(0.046, 0.028, 0.088, 0.0030, segments=2), 0.132, -0.038, -0.006)
    desk = offset_scale_uv(
        translate_mesh(make_beveled_box(0.680, 0.020, 0.400, 0.0025, segments=2), 0.0, -0.062, -0.020),
        1.0,
        1.0,
        0.0,
        0.0,
    )
    mesh_feet_and_desk = merge_meshes([foot_l, foot_r, desk])

    # Mesh 3: Exact 4:1 MiniMeters Quad display plane (0.332 x 0.083 m) tilted -22°
    mesh_screen = translate_mesh(rotate_mesh_x(make_display_quad(0.332, 0.083, 0.0338), tilt), 0.0, bridge_y, 0.0)

    # Mesh 4: Beveled anti-reflective glass screen pane tilted -22°
    mesh_glass = translate_mesh(rotate_mesh_x(translate_mesh(make_chamfered_box(0.338, 0.087, 0.0020, 0.0005, 0.0004, segments=1), 0.0, 0.0, 0.0360), tilt), 0.0, bridge_y, 0.0)

    meshes = [
        GlbMeshSpec("Bridge_Body", mesh_body, 0),
        GlbMeshSpec("Bridge_Bezel_And_Wheel", mesh_bezel, 1),
        GlbMeshSpec("Elastomer_Feet", mesh_feet_and_desk, 2),
        GlbMeshSpec("Display_MiniMeters", mesh_screen, 3),
        GlbMeshSpec("Glass_AR_Screen", mesh_glass, 4),
    ]
    for ms in meshes:
        assert_ccw_outward(ms.mesh, f"minimeters-quad/{ms.name}")

    nodes = [
        GlbNodeSpec("Bridge_Body", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Bridge_Bezel_And_Wheel", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Elastomer_Feet", 2, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_MiniMeters", 3, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_AR_Screen", 4, (0.0, 0.0, 0.0)),
    ]

    total_tris = sum(ms.mesh.triangle_count for ms in meshes)
    if total_tris > 9_000:
        raise ValueError(f"minimeters-quad tris {total_tris} > 9,000")

    out_path = ROOT / "assets" / "models" / "minimeters-quad.glb"
    _t, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] minimeters-quad.glb: tris={total_tris} (<=9000), dc={len(meshes)} (<=6), size={file_bytes/1024:.1f}KB")
    return total_tris, file_bytes


if __name__ == "__main__":
    forge_minimeters_quad()
