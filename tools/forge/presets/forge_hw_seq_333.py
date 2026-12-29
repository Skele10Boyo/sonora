"""Bespoke 3D CAD Forge for the 1989 Sony SEQ-333ES Dual 10+10-Band Reference RTA/Equalizer.

Dimensions: 470 x 115 x 330 mm (426 mm satin-black #16171a brushed ES aluminum fascia +
twin 22 mm bolted high-gloss Honduras rosewood side cheeks).
Features: gold SONY / ES silkscreen emblems, panoramic recessed 1280x256 dual-chamber stereo
VFD window, 8 gold side hex bolts, gold 1/4" headphone collar, and right-hand computerized
cursor & memory keypad matrix (FREQ </>, LEVEL ^/v, L/R/L+R, REVERSE, FLAT, BYPASS, MEMORY 1-4).
UV mip-padding: front fascia inset inside [0.008..0.992, 0.012..0.488]; auxiliary islands
strictly inside v in [0.90..0.95] (>= 46px matte slate gutter before v=1.0).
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


def _load_font(px: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for path in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ):
        if Path(path).exists():
            return ImageFont.truetype(path, px)
    return ImageFont.load_default()


def _bake_rosewood(size: int = 512) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    warp = _value_noise(uu, vv, 5, 3, 503) * 0.22 + _value_noise(uu, vv, 12, 6, 509) * 0.08
    rings = 0.5 + 0.5 * np.sin((vv * 15.0 + warp * 9.0 + uu * 2.0) * 2.0 * math.pi)
    pores = _value_noise(uu, vv, 128, 16, 521)
    grain = np.power(rings, 0.72) * 0.76 + pores * 0.24
    r = 0.23 + 0.28 * grain
    g = 0.07 + 0.11 * grain
    b = 0.036 + 0.042 * grain
    rough = np.clip(0.11 + 0.09 * (1.0 - pores), 0.07, 0.24)
    metal = np.zeros_like(uu)
    ao = 0.88 + 0.12 * pores
    nx, ny = _height_to_normal_rg(grain * 0.5 + pores * 0.5, 1.6)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _bake_seq333_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    # Top half [v in 0..0.5]: 426 x 115 mm satin-black #16171a ES aluminum fascia
    wx = uu * 0.426 - 0.213
    wy = 0.0575 - (vv / 0.5) * 0.115

    streak = 0.60 * _value_noise(uu, vv, 10, 512, 601) + 0.40 * _value_noise(uu, vv, 32, 512, 607)
    micro = _value_noise(uu, vv, 128, 128, 613)
    h_metal = streak * 0.85 + micro * 0.15

    base_l = 0.118 + (streak - 0.5) * 0.028 + (micro - 0.5) * 0.008
    r = base_l * 0.96
    g = base_l * 1.00
    b = base_l * 1.12
    rough = np.clip(0.28 + (streak - 0.5) * 0.11, 0.17, 0.42)
    metal = np.full_like(uu, 0.93)
    ao = 0.92 + 0.08 * micro

    # Cavity AO around recessed 1280x256 VFD pocket
    d_vfd = _rounded_rect_sdf(wx, wy, -0.062, 0.008, 0.125, 0.026, 0.003)
    ao *= np.where(d_vfd > 0.0, 0.44 + 0.56 * np.clip(d_vfd / 0.011, 0.0, 1.0), 0.34)

    # Cavity AO under keypad matrix keys
    key_xs = (0.090, 0.118, 0.146, 0.174)
    key_ys = (0.026, 0.008, -0.010, -0.028)
    for kx in key_xs:
        for ky in key_ys:
            dk = _rounded_rect_sdf(wx, wy, kx, ky, 0.0065, 0.0034, 0.001)
            ao *= np.where(dk > 0.0, 0.58 + 0.42 * np.clip(dk / 0.004, 0.0, 1.0), 0.44)

    # ES gold inlaid pin-stripes
    gold_top = (np.abs(wy - 0.047) < 0.0008) & (np.abs(wx) < 0.204) & (vv < 0.5)
    gold_bot = (np.abs(wy + 0.046) < 0.0007) & (np.abs(wx) < 0.204) & (vv < 0.5)
    r = np.where(gold_top | gold_bot, 0.86, r)
    g = np.where(gold_top | gold_bot, 0.73, g)
    b = np.where(gold_top | gold_bot, 0.47, b)
    rough = np.where(gold_top | gold_bot, 0.19, rough)
    metal = np.where(gold_top | gold_bot, 0.96, metal)

    # Outer edge bevel shading
    edge_x = np.minimum(uu, 1.0 - uu)
    edge_y = np.minimum(vv / 0.5, 1.0 - vv / 0.5)
    ao *= 0.80 + 0.20 * np.clip(np.minimum(edge_x, edge_y) / 0.025, 0.0, 1.0)

    # Bottom half: dark matte Nextel/slate with >= 46px gutter above v=1.0
    bot = vv >= 0.5
    fbm = 0.55 * _value_noise(uu, vv, 24, 24, 617) + 0.30 * _value_noise(uu, vv, 64, 64, 619) + 0.15 * micro
    sl = 0.052 + (fbm - 0.5) * 0.012
    r = np.where(bot, sl * 0.94, r)
    g = np.where(bot, sl * 0.99, g)
    b = np.where(bot, sl * 1.08, b)
    rough = np.where(bot, np.clip(0.88 + (fbm - 0.5) * 0.08, 0.80, 0.96), rough)
    metal = np.where(bot, 0.05, metal)
    ao = np.where(bot, 0.88 + 0.12 * fbm, ao)
    h_all = np.where(bot, fbm * 0.25, h_metal)

    # Padded auxiliary UV islands strictly in vv in [0.89..0.96]
    jewel_isl = (uu >= 0.01) & (uu < 0.11) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(jewel_isl, 0.22, r)
    g = np.where(jewel_isl, 0.94, g)
    b = np.where(jewel_isl, 0.72, b)
    rough = np.where(jewel_isl, 0.08, rough)
    metal = np.where(jewel_isl, 0.0, metal)
    ao = np.where(jewel_isl, 1.0, ao)

    gold_isl = (uu >= 0.15) & (uu < 0.27) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(gold_isl, 0.88 + (streak - 0.5) * 0.04, r)
    g = np.where(gold_isl, 0.75 + (streak - 0.5) * 0.04, g)
    b = np.where(gold_isl, 0.48 + (streak - 0.5) * 0.03, b)
    rough = np.where(gold_isl, 0.18, rough)
    metal = np.where(gold_isl, 0.97, metal)
    ao = np.where(gold_isl, 0.96, ao)

    led_isl = (uu >= 0.31) & (uu < 0.43) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(led_isl, 1.0, r)
    g = np.where(led_isl, 0.28, g)
    b = np.where(led_isl, 0.10, b)
    rough = np.where(led_isl, 0.06, rough)
    metal = np.where(led_isl, 0.0, metal)
    ao = np.where(led_isl, 1.0, ao)

    ar_arr = _pack_rgba8(r, g, b, rough)
    # Crisp PIL silkscreen emblems in gold on top half of fascia
    img = Image.fromarray(ar_arr, mode="RGBA")
    draw = ImageDraw.Draw(img)
    f_brand = _load_font(22)
    f_sm = _load_font(12)
    f_tiny = _load_font(10)

    def wx_to_px(x_m: float) -> int:
        return int(round(((x_m + 0.213) / 0.426) * size))

    def wy_to_py(y_m: float) -> int:
        return int(round(((0.0575 - y_m) / 0.115) * (size * 0.5)))

    gold_ink = (224, 194, 128, 80)
    silver_ink = (202, 208, 218, 95)
    draw.text((wx_to_px(-0.186), wy_to_py(0.054)), "SONY", fill=gold_ink, font=f_brand)
    draw.text((wx_to_px(-0.118), wy_to_py(0.052)), "COMPUTERIZED GRAPHIC EQUALIZER  SEQ-333ES", fill=silver_ink, font=f_sm)
    draw.text((wx_to_px(0.156), wy_to_py(0.054)), "ES", fill=gold_ink, font=f_brand)
    draw.text((wx_to_px(-0.172), wy_to_py(-0.025)), "DUAL 10+10 REAL-TIME ANALYZER  ·  31.5Hz – 16kHz", fill=gold_ink, font=f_tiny)

    labels = [
        (0.090, 0.036, "FREQ <"), (0.118, 0.036, "FREQ >"), (0.146, 0.036, "LVL ^"), (0.174, 0.036, "LVL v"),
        (0.090, 0.018, "CH L"), (0.118, 0.018, "CH R"), (0.146, 0.018, "L+R"), (0.174, 0.018, "REV"),
        (0.090, 0.000, "FLAT"), (0.118, 0.000, "BYP"), (0.146, 0.000, "MEM 1"), (0.174, 0.000, "MEM 2"),
        (0.146, -0.018, "MEM 3"), (0.174, -0.018, "MEM 4"),
    ]
    for lx, ly, txt in labels:
        draw.text((wx_to_px(lx) - 16, wy_to_py(ly)), txt, fill=silver_ink, font=f_tiny)

    buf = io.BytesIO()
    img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.48)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0005) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.08, 0.05, 0.02, 0.90)


def _uv_gold(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.05, 0.16, 0.90)


def _uv_amber_led(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.05, 0.32, 0.90)


def _uv_slate(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.46, 0.30, 0.48, 0.54)


def forge_hw_seq_333() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_seq333_atlas(1024)
    wood_ar, wood_nm = _bake_rosewood(512)
    disp_ar = _utility_png(0.04, 0.06, 0.07, 0.22, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.04, 0.05, 0.24, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_seq333_chassis", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_rosewood_cheeks", wood_ar, wood_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 1.0),
        GlbMaterialSpec("mat_es_gold_trim", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 0.88),
        GlbMaterialSpec("mat_vfd_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.20, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_smoked_glass", glass_ar, glass_nm, (0.03, 0.05, 0.06, 0.24), 0.0, 0.05, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # 426 x 115 x 20 mm satin-black ES fascia (between 22 mm rosewood cheeks -> 470 mm total width)
    fascia = make_chamfered_box(0.426, 0.115, 0.020, top_front_chamfer=0.007, bevel=0.0014, segments=2)
    fascia = remap_planar_uv_xy(fascia, -0.213, 0.213, -0.0575, 0.0575)
    # Inset front fascia UV strictly inside [0.008..0.992, 0.012..0.488] to prevent wrap bleed
    fascia = offset_scale_uv(fascia, 0.984, 0.476, 0.008, 0.012)

    # Recessed 1280x256 dual-chamber VFD pocket with 0.4 mm diamond-cut specular chamfer rim
    vfd_back = _uv_slate(translate_mesh(_slim_box(0.246, 0.050, 0.0012, 0.0002), -0.062, 0.008, 0.0102))
    vfd_rim = _uv_slate(
        make_recessed_bezel_rim(0.247, 0.048, rim_w=0.0042, depth=0.0052, cx=-0.062, cy=0.008, cz=0.0120, chamfer=0.0004)
    )

    # Rear enclosure (20 + 310 = 330 mm total depth)
    rear_body = _uv_slate(translate_mesh(make_beveled_box(0.422, 0.107, 0.310, 0.0020, segments=2), 0.0, -0.002, -0.165))

    foot_prof = [(-0.008, 0.0), (-0.008, 0.021), (-0.004, 0.022), (0.004, 0.022), (0.008, 0.019), (0.008, 0.0)]
    foot_b = _uv_slate(rotate_mesh_x(make_lathe_solid(foot_prof, radial_segs=48), math.pi * 0.5))
    feet = [translate_mesh(foot_b, fx, -0.0615, fz) for fx in (-0.172, 0.172) for fz in (-0.042, -0.268)]

    plinth = _uv_slate(translate_mesh(make_beveled_box(0.800, 0.024, 0.540, 0.0025, segments=2), 0.0, -0.0815, -0.155))
    mesh_chassis = merge_meshes([fascia, vfd_back, vfd_rim, rear_body, plinth, *feet])

    # Bolted 22 mm high-gloss Honduras rosewood side cheeks (exact 470 x 115 x 330 mm envelope, UVs clamped below v=0.850)
    cheek_l = translate_mesh(make_beveled_box(0.022, 0.115, 0.330, 0.0020, segments=2), -0.224, 0.0, -0.155)
    cheek_r = translate_mesh(make_beveled_box(0.022, 0.115, 0.330, 0.0020, segments=2), 0.224, 0.0, -0.155)
    mesh_rosewood = clamp_non_emissive_uv(merge_meshes([cheek_l, cheek_r]), 0.016, 0.984, 0.016, 0.850)

    # Gold ES trim: pin-stripe inlays, 8 hex side bolts (6-seg), gold 1/4" headphone collar (48-seg), front foot rings (48-seg)
    rule_t = _uv_gold(translate_mesh(_slim_box(0.408, 0.0014, 0.0014, 0.0002), 0.0, 0.047, 0.0104))
    rule_b = _uv_gold(translate_mesh(_slim_box(0.408, 0.0014, 0.0014, 0.0002), 0.0, -0.046, 0.0104))
    hp = _uv_gold(
        translate_mesh(
            make_lathe_solid([(-0.002, 0.0038), (-0.002, 0.0072), (0.0015, 0.0072), (0.0026, 0.0064), (0.0026, 0.0032)], radial_segs=48),
            -0.184, -0.036, 0.0124,
        )
    )
    bolt_r = _uv_gold(rotate_mesh_y(make_lathe_solid([(0.0, 0.0), (0.0, 0.0044), (0.0024, 0.0040), (0.0028, 0.0)], radial_segs=6), math.pi * 0.5))
    bolt_l = rotate_mesh_y(bolt_r, math.pi)
    bolts = [translate_mesh(bolt_r, 0.235, by, bz) for by in (-0.028, 0.028) for bz in (-0.042, -0.268)]
    bolts += [translate_mesh(bolt_l, -0.235, by, bz) for by in (-0.028, 0.028) for bz in (-0.042, -0.268)]
    ring_b = _uv_gold(rotate_mesh_x(make_lathe_solid([(-0.0018, 0.0216), (-0.0018, 0.0228), (0.0018, 0.0228), (0.0018, 0.0216)], radial_segs=48), math.pi * 0.5))
    f_rings = [translate_mesh(ring_b, fx, -0.063, -0.042) for fx in (-0.172, 0.172)]
    mesh_gold = merge_meshes([rule_t, rule_b, hp, *bolts, *f_rings])

    # Computerized keypad tactile switch (instanced 14x, non-overlapping pitch >= 28mm X / 18mm Y)
    key_body = _uv_slate(make_chamfered_box(0.013, 0.0055, 0.0082, 0.0008, 0.0004, segments=1))
    key_gold = _uv_gold(translate_mesh(_slim_box(0.012, 0.0010, 0.0010, 0.0001), 0.0, -0.0022, 0.0043))
    key_jewel = _uv_jewel(translate_mesh(_slim_box(0.0042, 0.0012, 0.0012, 0.0001), 0.0, 0.0016, 0.0043))
    mesh_key = merge_meshes([key_body, key_gold, key_jewel])

    # Decorative power / indicator badge left edge
    pwr_body = _uv_slate(_slim_box(0.016, 0.010, 0.007, 0.0004))
    pwr_led = _uv_amber_led(translate_mesh(_slim_box(0.004, 0.0015, 0.0012, 0.0001), 0.0, 0.0028, 0.0036))
    mesh_pwr = merge_meshes([pwr_body, pwr_led])

    mesh_vfd = make_display_quad(0.240, 0.046, 0.0)
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.248, 0.052, 0.0))

    verify_uv_and_tilt_hygiene(
        "hw-seq-333",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_rosewood_cheeks", mesh_rosewood, False),
            ("mesh_es_gold_trim", mesh_gold, False),
            ("key_body", merge_meshes([key_body, key_gold]), False),
            ("key_jewel", key_jewel, True),
            ("pwr_body", pwr_body, False),
            ("pwr_led", pwr_led, True),
            ("mesh_vfd_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_vfd, -0.062, 0.008, 0.0114),
        pre_tilt_glass=translate_mesh(mesh_glass, -0.062, 0.008, 0.0138),
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_rosewood_cheeks", mesh_rosewood, 1),
        GlbMeshSpec("mesh_es_gold_trim", mesh_gold, 2),
        GlbMeshSpec("mesh_keypad_btn_cap", mesh_key, 0),
        GlbMeshSpec("mesh_power_btn_cap", mesh_pwr, 0),
        GlbMeshSpec("mesh_vfd_display", mesh_vfd, 3),
        GlbMeshSpec("mesh_vfd_glass", mesh_glass, 4),
    ]
    for ms in meshes:
        assert_ccw_outward(ms.mesh, f"hw-seq-333/{ms.name}")

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Wood_Cheeks", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Gold_Trim", 2, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Power_Switch", 4, (-0.194, -0.002, 0.0125)),
        GlbNodeSpec("Display_VFD", 5, (-0.062, 0.008, 0.0114)),
        GlbNodeSpec("Glass_VFD_Pane", 6, (-0.062, 0.008, 0.0138)),
    ]

    keypad = [
        ("Button_FreqPrev", 0.090, 0.026),
        ("Button_FreqNext", 0.118, 0.026),
        ("Button_LevelUp", 0.146, 0.026),
        ("Button_LevelDown", 0.174, 0.026),
        ("Button_ChanL", 0.090, 0.008),
        ("Button_ChanR", 0.118, 0.008),
        ("Button_ChanLR", 0.146, 0.008),
        ("Button_Reverse", 0.174, 0.008),
        ("Button_Flat", 0.090, -0.010),
        ("Button_Bypass", 0.118, -0.010),
        ("Button_Memory_1", 0.146, -0.010),
        ("Button_Memory_2", 0.174, -0.010),
        ("Button_Memory_3", 0.146, -0.028),
        ("Button_Memory_4", 0.174, -0.028),
    ]
    for name, kx, ky in keypad:
        nodes.append(GlbNodeSpec(name, 3, (kx, ky, 0.0134)))

    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"hw-seq-333 instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "hw-seq-333.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] hw-seq-333.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_hw_seq_333()
