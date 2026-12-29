"""Bespoke 3D CAD Forge for the 1991 Sony SEQ-711 Electronic 7-Band VFD Spectrum Equalizer.

Dimensions: 430 x 95 x 265 mm slim 2U satin-black Sony component equalizer.
Features: centered recessed 1024x256 VFD window with 7 dedicated vertical up/down sculpted
rocker key pairs aligned directly beneath the 7 VFD columns (63Hz..16kHz), flanked by
BYPASS, FLAT, VOCAL, PRESENCE, and MEMORY 1-4 pads.
UV mip-padding: front fascia inset inside [0.008..0.992, 0.012..0.488]; auxiliary islands
strictly inside v in [0.89..0.96] (>= 40px matte slate gutter before v=1.0).
"""
from __future__ import annotations

import io
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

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


def _load_font(px: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for path in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ):
        if Path(path).exists():
            return ImageFont.truetype(path, px)
    return ImageFont.load_default()


def _bake_seq711_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    # 430 x 95 mm slim 2U satin-black fascia
    wx = uu * 0.430 - 0.215
    wy = 0.0475 - (vv / 0.5) * 0.095

    streak = 0.58 * _value_noise(uu, vv, 10, 512, 701) + 0.42 * _value_noise(uu, vv, 36, 512, 709)
    micro = _value_noise(uu, vv, 128, 128, 719)
    h_metal = streak * 0.85 + micro * 0.15

    base_l = 0.128 + (streak - 0.5) * 0.030 + (micro - 0.5) * 0.008
    r = base_l * 0.96
    g = base_l * 1.00
    b = base_l * 1.12
    rough = np.clip(0.28 + (streak - 0.5) * 0.11, 0.18, 0.42)
    metal = np.full_like(uu, 0.92)
    ao = 0.92 + 0.08 * micro

    d_vfd = _rounded_rect_sdf(wx, wy, 0.0, 0.017, 0.106, 0.022, 0.003)
    ao *= np.where(d_vfd > 0.0, 0.45 + 0.55 * np.clip(d_vfd / 0.010, 0.0, 1.0), 0.34)

    for i in range(7):
        bx = -0.084 + i * 0.028
        for by in (-0.016, -0.033):
            db = _rounded_rect_sdf(wx, wy, bx, by, 0.0062, 0.0030, 0.0008)
            ao *= np.where(db > 0.0, 0.60 + 0.40 * np.clip(db / 0.0038, 0.0, 1.0), 0.44)

    silver_top = (np.abs(wy - 0.0458) < 0.0005) & (np.abs(wx) < 0.206) & (vv < 0.5)
    r = np.where(silver_top, 0.72, r)
    g = np.where(silver_top, 0.75, g)
    b = np.where(silver_top, 0.80, b)
    rough = np.where(silver_top, 0.28, rough)

    edge_x = np.minimum(uu, 1.0 - uu)
    edge_y = np.minimum(vv / 0.5, 1.0 - vv / 0.5)
    ao *= 0.80 + 0.20 * np.clip(np.minimum(edge_x, edge_y) / 0.024, 0.0, 1.0)

    bot = vv >= 0.5
    fbm = 0.55 * _value_noise(uu, vv, 24, 24, 727) + 0.30 * _value_noise(uu, vv, 64, 64, 733) + 0.15 * micro
    sl = 0.052 + (fbm - 0.5) * 0.012
    r = np.where(bot, sl * 0.94, r)
    g = np.where(bot, sl * 0.99, g)
    b = np.where(bot, sl * 1.08, b)
    rough = np.where(bot, np.clip(0.88 + (fbm - 0.5) * 0.08, 0.80, 0.96), rough)
    metal = np.where(bot, 0.05, metal)
    ao = np.where(bot, 0.88 + 0.12 * fbm, ao)
    h_all = np.where(bot, fbm * 0.25, h_metal)

    # Mip-padded auxiliary UV islands in vv in [0.89..0.96]
    jewel_isl = (uu >= 0.01) & (uu < 0.11) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(jewel_isl, 0.22, r)
    g = np.where(jewel_isl, 0.94, g)
    b = np.where(jewel_isl, 0.72, b)
    rough = np.where(jewel_isl, 0.08, rough)
    metal = np.where(jewel_isl, 0.0, metal)
    ao = np.where(jewel_isl, 1.0, ao)

    silver_isl = (uu >= 0.15) & (uu < 0.27) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(silver_isl, 0.78 + (streak - 0.5) * 0.04, r)
    g = np.where(silver_isl, 0.80 + (streak - 0.5) * 0.04, g)
    b = np.where(silver_isl, 0.84 + (streak - 0.5) * 0.04, b)
    rough = np.where(silver_isl, 0.22, rough)
    metal = np.where(silver_isl, 0.96, metal)
    ao = np.where(silver_isl, 0.96, ao)

    coral_isl = (uu >= 0.31) & (uu < 0.43) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(coral_isl, 1.0, r)
    g = np.where(coral_isl, 0.32, g)
    b = np.where(coral_isl, 0.14, b)
    rough = np.where(coral_isl, 0.06, rough)
    metal = np.where(coral_isl, 0.0, metal)
    ao = np.where(coral_isl, 1.0, ao)

    ar_arr = _pack_rgba8(r, g, b, rough)
    img = Image.fromarray(ar_arr, mode="RGBA")
    draw = ImageDraw.Draw(img)
    f_brand = _load_font(20)
    f_sm = _load_font(12)
    f_tiny = _load_font(11)

    def wx_to_px(x_m: float) -> int:
        return int(round(((x_m + 0.215) / 0.430) * size))

    def wy_to_py(y_m: float) -> int:
        return int(round(((0.0475 - y_m) / 0.095) * (size * 0.5)))

    silver = (224, 228, 236, 95)
    coral = (242, 118, 72, 100)
    draw.text((wx_to_px(-0.200), wy_to_py(0.039)), "SONY", fill=silver, font=f_brand)
    draw.text((wx_to_px(0.122), wy_to_py(0.039)), "SEQ-711", fill=silver, font=f_brand)
    draw.text((wx_to_px(-0.200), wy_to_py(0.020)), "7-BAND GRAPHIC EQUALIZER", fill=coral, font=f_sm)

    freqs = ("63", "160", "400", "1k", "2.5k", "6.3k", "16k")
    for i, lbl in enumerate(freqs):
        bx = -0.084 + i * 0.028
        draw.text((wx_to_px(bx) - 10, wy_to_py(-0.006)), lbl, fill=silver, font=f_tiny)

    for lx, ly, txt in [
        (-0.184, -0.006, "BYP"), (-0.148, -0.006, "FLAT"),
        (-0.184, -0.023, "VOCAL"), (-0.148, -0.023, "PRES"),
        (0.148, -0.006, "M1"), (0.184, -0.006, "M2"),
        (0.148, -0.023, "M3"), (0.184, -0.023, "M4"),
    ]:
        draw.text((wx_to_px(lx) - 14, wy_to_py(ly)), txt, fill=silver, font=f_tiny)

    buf = io.BytesIO()
    img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.45)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0004) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.08, 0.05, 0.02, 0.90)


def _uv_silver(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.05, 0.16, 0.90)


def _uv_coral(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.05, 0.32, 0.90)


def _uv_slate(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.46, 0.30, 0.48, 0.54)


def forge_hw_seq_711() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_seq711_atlas(1024)
    disp_ar = _utility_png(0.04, 0.06, 0.07, 0.22, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.04, 0.05, 0.24, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_seq711_chassis", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_seq711_trim", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 0.85),
        GlbMaterialSpec("mat_vfd_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.20, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_smoked_glass", glass_ar, glass_nm, (0.03, 0.05, 0.06, 0.24), 0.0, 0.05, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # Slim 2U 430 x 95 x 18 mm fascia
    fascia = make_chamfered_box(0.430, 0.095, 0.018, top_front_chamfer=0.0022, bevel=0.0010, segments=2)
    fascia = offset_scale_uv(remap_planar_uv_xy(fascia, -0.215, 0.215, -0.0475, 0.0475), 0.984, 0.476, 0.008, 0.012)

    vfd_back = _uv_slate(translate_mesh(_slim_box(0.212, 0.044, 0.0012, 0.0002), 0.0, 0.017, 0.0092))
    vfd_rim = _uv_slate(
        make_recessed_bezel_rim(0.212, 0.042, rim_w=0.0040, depth=0.0050, cx=0.0, cy=0.017, cz=0.0110, chamfer=0.0004)
    )

    # Rear enclosure (18 + 247 = 265 mm total depth)
    rear_body = _uv_slate(translate_mesh(make_beveled_box(0.424, 0.089, 0.247, 0.0018, segments=2), 0.0, -0.002, -0.132))
    foot_b = _uv_slate(rotate_mesh_x(make_lathe_solid([(-0.006, 0.0), (-0.006, 0.018), (0.006, 0.018), (0.006, 0.0)], radial_segs=48), math.pi * 0.5))
    feet = [translate_mesh(foot_b, fx, -0.050, fz) for fx in (-0.172, 0.172) for fz in (-0.036, -0.220)]
    plinth = _uv_slate(translate_mesh(make_beveled_box(0.760, 0.022, 0.480, 0.0025, segments=2), 0.0, -0.067, -0.125))
    mesh_chassis = merge_meshes([fascia, vfd_back, vfd_rim, rear_body, plinth, *feet])

    rule_t = _uv_silver(translate_mesh(_slim_box(0.412, 0.0011, 0.0011, 0.0002), 0.0, 0.0446, 0.0092))
    rule_b = _uv_silver(translate_mesh(_slim_box(0.412, 0.0012, 0.0012, 0.0002), 0.0, -0.043, 0.0094))
    mesh_trim = merge_meshes([rule_t, rule_b])

    # Sculpted vertical rocker key (instanced 14x for 7 up/down pairs)
    rocker_body = _uv_slate(make_chamfered_box(0.012, 0.0052, 0.0078, 0.0009, 0.0004, segments=1))
    rocker_pip = _uv_coral(translate_mesh(_slim_box(0.006, 0.0012, 0.0012, 0.0001), 0.0, 0.000, 0.0040))
    mesh_rocker = merge_meshes([rocker_body, rocker_pip])

    # Flanking function & memory pads (instanced 8x)
    pad_body = _uv_slate(make_chamfered_box(0.016, 0.0055, 0.0078, 0.0008, 0.0004, segments=1))
    pad_jewel = _uv_jewel(translate_mesh(_slim_box(0.0045, 0.0012, 0.0012, 0.0001), 0.0, 0.0016, 0.0040))
    mesh_pad = merge_meshes([pad_body, pad_jewel])

    mesh_vfd = make_display_quad(0.206, 0.040, 0.0)
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.214, 0.046, 0.0))

    verify_uv_and_tilt_hygiene(
        "hw-seq-711",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_trim", mesh_trim, False),
            ("rocker_body", rocker_body, False),
            ("rocker_pip", rocker_pip, True),
            ("pad_body", pad_body, False),
            ("pad_jewel", pad_jewel, True),
            ("mesh_vfd_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_vfd, 0.0, 0.017, 0.0104),
        pre_tilt_glass=translate_mesh(mesh_glass, 0.0, 0.017, 0.0126),
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_trim", mesh_trim, 1),
        GlbMeshSpec("mesh_rocker_key_cap", mesh_rocker, 0),
        GlbMeshSpec("mesh_function_pad_cap", mesh_pad, 0),
        GlbMeshSpec("mesh_vfd_display", mesh_vfd, 2),
        GlbMeshSpec("mesh_vfd_glass", mesh_glass, 3),
    ]
    for ms in meshes:
        assert_ccw_outward(ms.mesh, f"hw-seq-711/{ms.name}")

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Silver_Trim", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_VFD", 4, (0.0, 0.017, 0.0104)),
        GlbNodeSpec("Glass_VFD_Pane", 5, (0.0, 0.017, 0.0126)),
    ]

    # 7 vertical up/down rocker key pairs aligned directly below the 7 VFD columns
    for i in range(7):
        bx = -0.084 + i * 0.028
        nodes.append(GlbNodeSpec(f"Button_GraphicUp_{i}", 2, (bx, -0.016, 0.0122)))
        nodes.append(GlbNodeSpec(f"Button_GraphicDown_{i}", 2, (bx, -0.033, 0.0122)))

    # Flanking left function pads & right memory pads (pitch >= 36mm X / 17mm Y)
    flanks = [
        ("Button_Bypass", -0.184, -0.016),
        ("Button_Flat", -0.148, -0.016),
        ("Button_Vocal", -0.184, -0.033),
        ("Button_Presence", -0.148, -0.033),
        ("Button_Memory_1", 0.148, -0.016),
        ("Button_Memory_2", 0.184, -0.016),
        ("Button_Memory_3", 0.148, -0.033),
        ("Button_Memory_4", 0.184, -0.033),
    ]
    for name, px, py in flanks:
        nodes.append(GlbNodeSpec(name, 3, (px, py, 0.0122)))

    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"hw-seq-711 instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "hw-seq-711.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] hw-seq-711.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_hw_seq_711()
