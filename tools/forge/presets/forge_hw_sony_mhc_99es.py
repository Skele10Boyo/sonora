"""Bespoke 3D CAD Forge for the Sony MHC-99ES Bi-Amped Component Spectrum Mini-Stack.

Dimensions: 280 x 315 x 340 mm twin-chassis stacked brushed titanium-champagne ES mini-system.
Features:
- Upper digital Soundfield/EQ preamp unit: panoramic 1024x384 VFD window, chrome-ringed rotary
  SPECTRUM/JOG shuttle (`Knob_Jog`), motorized VOLUME cylinder with warm amber ring accent
  (`Knob_Volume`), and DBFB / GROOVE / SURROUND / HALL / BYPASS keys.
- Lower optical CD / bi-amp unit: matching titanium fascia, recessed optical disc tray window,
  status LED jewels, gold 1/4" headphone collar, and preset/flat keys.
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


def _bake_mhc99es_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    # Top half maps combined twin-stack front fascia: X in [-0.140, +0.140], Y in [-0.158, +0.158]
    wx = uu * 0.280 - 0.140
    wy = 0.158 - (vv / 0.5) * 0.316

    streak = 0.62 * _value_noise(uu, vv, 10, 512, 907) + 0.38 * _value_noise(uu, vv, 32, 512, 911)
    micro = _value_noise(uu, vv, 128, 128, 919)
    h_metal = streak * 0.85 + micro * 0.15

    # Brushed titanium-champagne (#cfc6b8 ≈ sRGB 0.81, 0.77, 0.72)
    mod = (streak - 0.5) * 0.075 + (micro - 0.5) * 0.020
    r = np.clip(0.79 + mod, 0.58, 0.94)
    g = np.clip(0.76 + mod * 0.97, 0.55, 0.91)
    b = np.clip(0.71 + mod * 0.92, 0.50, 0.86)
    rough = np.clip(0.24 + (streak - 0.5) * 0.10, 0.15, 0.38)
    metal = np.full_like(uu, 0.94)
    ao = 0.94 + 0.06 * micro

    # Upper tier VFD pocket AO
    d_vfd = _rounded_rect_sdf(wx, wy, -0.040, 0.098, 0.074, 0.031, 0.004)
    ao *= np.where(d_vfd > 0.0, 0.45 + 0.55 * np.clip(d_vfd / 0.011, 0.0, 1.0), 0.34)

    # Upper tier JOG and VOLUME knob wells
    d_jog = np.sqrt((wx - 0.086) ** 2 + (wy - 0.108) ** 2) - 0.018
    ao *= np.where(d_jog > 0.0, 0.48 + 0.52 * np.clip(d_jog / 0.008, 0.0, 1.0), 0.36)
    d_vol = np.sqrt((wx - 0.086) ** 2 + (wy - 0.048) ** 2) - 0.023
    ao *= np.where(d_vol > 0.0, 0.44 + 0.56 * np.clip(d_vol / 0.010, 0.0, 1.0), 0.34)

    # Lower tier optical CD tray recess & smoked disc window
    d_cd = _rounded_rect_sdf(wx, wy, -0.018, -0.040, 0.088, 0.017, 0.003)
    in_cd = (d_cd <= 0.0) & (vv < 0.5)
    r = np.where(in_cd, 0.06, r)
    g = np.where(in_cd, 0.07, g)
    b = np.where(in_cd, 0.09, b)
    rough = np.where(in_cd, 0.18, rough)
    metal = np.where(in_cd, 0.25, metal)
    ao *= np.where(d_cd > 0.0, 0.48 + 0.52 * np.clip(d_cd / 0.010, 0.0, 1.0), 0.32)

    edge_x = np.minimum(uu, 1.0 - uu)
    edge_y = np.minimum(vv / 0.5, 1.0 - vv / 0.5)
    ao *= 0.80 + 0.20 * np.clip(np.minimum(edge_x, edge_y) / 0.026, 0.0, 1.0)

    # Bottom half: dark Nextel chassis / matte slate plinth + padded islands
    bot = vv >= 0.5
    fbm = 0.55 * _value_noise(uu, vv, 24, 24, 929) + 0.30 * _value_noise(uu, vv, 64, 64, 937) + 0.15 * micro
    sl = 0.056 + (fbm - 0.5) * 0.012
    r = np.where(bot, sl * 0.96, r)
    g = np.where(bot, sl * 0.98, g)
    b = np.where(bot, sl * 1.04, b)
    rough = np.where(bot, np.clip(0.86 + (fbm - 0.5) * 0.08, 0.78, 0.96), rough)
    metal = np.where(bot, 0.05, metal)
    ao = np.where(bot, 0.88 + 0.12 * fbm, ao)
    h_all = np.where(bot, fbm * 0.25, h_metal)

    # Mip-padded auxiliary islands strictly inside vv in [0.89..0.96]
    jewel_isl = (uu >= 0.01) & (uu < 0.11) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(jewel_isl, 0.20, r)
    g = np.where(jewel_isl, 0.96, g)
    b = np.where(jewel_isl, 0.74, b)
    rough = np.where(jewel_isl, 0.08, rough)
    metal = np.where(jewel_isl, 0.0, metal)
    ao = np.where(jewel_isl, 1.0, ao)

    chrome_isl = (uu >= 0.15) & (uu < 0.27) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(chrome_isl, 0.88 + (streak - 0.5) * 0.04, r)
    g = np.where(chrome_isl, 0.87 + (streak - 0.5) * 0.04, g)
    b = np.where(chrome_isl, 0.85 + (streak - 0.5) * 0.04, b)
    rough = np.where(chrome_isl, 0.14, rough)
    metal = np.where(chrome_isl, 0.98, metal)
    ao = np.where(chrome_isl, 0.98, ao)

    amber_isl = (uu >= 0.31) & (uu < 0.43) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(amber_isl, 1.0, r)
    g = np.where(amber_isl, 0.58, g)
    b = np.where(amber_isl, 0.12, b)
    rough = np.where(amber_isl, 0.06, rough)
    metal = np.where(amber_isl, 0.0, metal)
    ao = np.where(amber_isl, 1.0, ao)

    ar_arr = _pack_rgba8(r, g, b, rough)
    img = Image.fromarray(ar_arr, mode="RGBA")
    draw = ImageDraw.Draw(img)
    f_brand = _load_font(20)
    f_sm = _load_font(12)
    f_tiny = _load_font(10)

    def wx_to_px(x_m: float) -> int:
        return int(round(((x_m + 0.140) / 0.280) * size))

    def wy_to_py(y_m: float) -> int:
        return int(round(((0.158 - y_m) / 0.316) * (size * 0.5)))

    dark_ink = (42, 38, 34, 110)
    amber_ink = (210, 128, 32, 95)
    draw.text((wx_to_px(-0.126), wy_to_py(0.148)), "SONY", fill=dark_ink, font=f_brand)
    draw.text((wx_to_px(0.036), wy_to_py(0.145)), "MHC-99ES", fill=dark_ink, font=f_sm)
    draw.text((wx_to_px(0.062), wy_to_py(0.130)), "JOG", fill=dark_ink, font=f_tiny)
    draw.text((wx_to_px(0.056), wy_to_py(0.075)), "VOLUME", fill=dark_ink, font=f_tiny)
    draw.text((wx_to_px(-0.126), wy_to_py(-0.012)), "OPTICAL CD / BI-AMP", fill=dark_ink, font=f_sm)
    draw.text((wx_to_px(-0.118), wy_to_py(-0.078)), "COMPACT DISC PLAYER  ·  24-BIT DAC", fill=amber_ink, font=f_tiny)

    buf = io.BytesIO()
    img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.44)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0005) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.08, 0.05, 0.02, 0.90)


def _uv_chrome(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.05, 0.16, 0.90)


def _uv_amber(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.05, 0.32, 0.90)


def _uv_slate(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.46, 0.30, 0.48, 0.54)


def forge_hw_sony_mhc_99es() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_mhc99es_atlas(1024)
    disp_ar = _utility_png(0.04, 0.06, 0.07, 0.22, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.04, 0.05, 0.24, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_mhc99es_chassis", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_mhc99es_chrome", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 0.72),
        GlbMaterialSpec("mat_vfd_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.20, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_smoked_glass", glass_ar, glass_nm, (0.03, 0.05, 0.06, 0.24), 0.0, 0.05, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # Upper tier: 280 x 154 x 20 mm titanium fascia + 315 mm rear body (centered at y = +0.079)
    up_fascia = translate_mesh(
        make_chamfered_box(0.280, 0.154, 0.020, top_front_chamfer=0.007, bevel=0.0014, segments=2),
        0.0, 0.079, 0.0,
    )
    up_fascia = offset_scale_uv(remap_planar_uv_xy(up_fascia, -0.140, 0.140, -0.158, 0.158), 0.984, 0.476, 0.008, 0.012)
    up_rear = _uv_slate(translate_mesh(make_beveled_box(0.272, 0.148, 0.315, 0.0020, segments=2), 0.0, 0.079, -0.167))

    # Lower tier: 280 x 154 x 20 mm titanium fascia + 320 mm rear body (centered at y = -0.079, 4mm shadow gap)
    lo_fascia = translate_mesh(
        make_chamfered_box(0.280, 0.154, 0.020, top_front_chamfer=0.004, bevel=0.0014, segments=2),
        0.0, -0.079, 0.0,
    )
    lo_fascia = offset_scale_uv(remap_planar_uv_xy(lo_fascia, -0.140, 0.140, -0.158, 0.158), 0.984, 0.476, 0.008, 0.012)
    lo_rear = _uv_slate(translate_mesh(make_beveled_box(0.272, 0.148, 0.320, 0.0020, segments=2), 0.0, -0.079, -0.170))

    # Recessed 1024x384 panoramic VFD window pocket with 0.4 mm diamond-cut specular chamfer rim
    vfd_back = _uv_slate(translate_mesh(_slim_box(0.146, 0.060, 0.0012, 0.0002), -0.040, 0.098, 0.0102))
    vfd_rim = _uv_slate(
        make_recessed_bezel_rim(0.148, 0.058, rim_w=0.0040, depth=0.0052, cx=-0.040, cy=0.098, cz=0.0120, chamfer=0.0004)
    )

    # Lower CD tray drawer & isolator feet (48-seg) + plinth
    cd_tray = _uv_slate(translate_mesh(_slim_box(0.168, 0.026, 0.006, 0.0004), -0.018, -0.040, 0.0110))
    foot_b = _uv_slate(rotate_mesh_x(make_lathe_solid([(-0.007, 0.0), (-0.007, 0.020), (0.007, 0.020), (0.007, 0.0)], radial_segs=48), math.pi * 0.5))
    feet = [translate_mesh(foot_b, fx, -0.161, fz) for fx in (-0.112, 0.112) for fz in (-0.042, -0.280)]
    plinth = _uv_slate(translate_mesh(make_beveled_box(0.680, 0.022, 0.520, 0.0025, segments=2), 0.0, -0.178, -0.155))
    mesh_chassis = merge_meshes([up_fascia, up_rear, lo_fascia, lo_rear, vfd_back, vfd_rim, cd_tray, plinth, *feet])

    # Non-emissive chrome rings, lower CD trim strip, 1/4" headphone collar (48-seg)
    jog_ring = _uv_chrome(translate_mesh(make_lathe_solid([(-0.002, 0.0175), (-0.002, 0.0195), (0.0025, 0.0195), (0.0025, 0.0175)], radial_segs=48), 0.086, 0.108, 0.012))
    cd_trim = _uv_chrome(translate_mesh(_slim_box(0.166, 0.0018, 0.0018, 0.0002), -0.018, -0.055, 0.0115))
    hp = _uv_chrome(translate_mesh(make_lathe_solid([(-0.002, 0.0038), (-0.002, 0.0072), (0.0015, 0.0072), (0.0026, 0.0064), (0.0026, 0.0032)], radial_segs=48), 0.098, -0.098, 0.0122))
    mesh_trim = merge_meshes([jog_ring, cd_trim, hp])

    # Separate amber emitter mesh (56-seg halo ring + CD LED) so mesh_trim has 0 AMBER_UV vertices
    vol_ring = _uv_amber(translate_mesh(make_lathe_solid([(-0.002, 0.0225), (-0.002, 0.0252), (0.0028, 0.0252), (0.0028, 0.0225)], radial_segs=56), 0.086, 0.048, 0.012))
    cd_led = _uv_amber(translate_mesh(_slim_box(0.012, 0.0028, 0.0020, 0.0002), 0.096, -0.040, 0.0118))
    mesh_amber_emitter = merge_meshes([vol_ring, cd_led])

    # Chrome-ringed SPECTRUM / JOG rotary shuttle (Ø 34 mm, 52-seg + 0.4 mm crown chamfer)
    jog_body = _uv_chrome(make_lathe_solid([(-0.010, 0.0), (-0.010, 0.0165), (0.008, 0.0165), (0.0096, 0.0161), (0.010, 0.0157), (0.010, 0.0)], radial_segs=52, knurl_amp=0.00035, knurl_r_range=(1, 2)))
    jog_pip = _uv_amber(translate_mesh(_slim_box(0.0024, 0.006, 0.0018, 0.0002), 0.0, 0.009, 0.0102))
    mesh_jog = merge_meshes([jog_body, jog_pip])

    # Motorized VOLUME cylinder (Ø 44 mm, 60-seg + 0.4 mm crown chamfer) with warm amber pointer LED
    vol_body = _uv_chrome(make_lathe_solid([(-0.013, 0.0), (-0.013, 0.022), (0.010, 0.0218), (0.0126, 0.0214), (0.013, 0.0210), (0.013, 0.0)], radial_segs=60))
    vol_led = _uv_amber(translate_mesh(_slim_box(0.0028, 0.0085, 0.0020, 0.0002), 0.0, 0.0125, 0.0132))
    mesh_vol = merge_meshes([vol_body, vol_led])

    # Sculpted ES micro-switches (instanced 9x across upper + lower tiers)
    key_body = _uv_slate(make_chamfered_box(0.018, 0.0080, 0.0082, 0.0010, 0.0004, segments=1))
    key_jewel = _uv_jewel(translate_mesh(_slim_box(0.005, 0.0016, 0.0014, 0.0002), 0.0, 0.0022, 0.0042))
    mesh_key = merge_meshes([key_body, key_jewel])

    mesh_vfd = make_display_quad(0.144, 0.056, 0.0)
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.150, 0.062, 0.0))

    verify_uv_and_tilt_hygiene(
        "hw-sony-mhc-99es",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_trim", mesh_trim, False),
            ("mesh_amber_emitter", mesh_amber_emitter, True),
            ("jog_body", jog_body, False),
            ("jog_pip", jog_pip, True),
            ("vol_body", vol_body, False),
            ("vol_led", vol_led, True),
            ("key_body", key_body, False),
            ("key_jewel", key_jewel, True),
            ("mesh_vfd_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_vfd, -0.040, 0.098, 0.0114),
        pre_tilt_glass=translate_mesh(mesh_glass, -0.040, 0.098, 0.0138),
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_trim", mesh_trim, 1),
        GlbMeshSpec("mesh_amber_emitter", mesh_amber_emitter, 1),
        GlbMeshSpec("mesh_jog_cap", mesh_jog, 1),
        GlbMeshSpec("mesh_volume_emitter", mesh_vol, 1),
        GlbMeshSpec("mesh_key_cap", mesh_key, 0),
        GlbMeshSpec("mesh_vfd_display", mesh_vfd, 2),
        GlbMeshSpec("mesh_vfd_glass", mesh_glass, 3),
    ]
    for ms in meshes:
        assert_ccw_outward(ms.mesh, f"hw-sony-mhc-99es/{ms.name}")

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Chrome_Trim", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Amber_Ring_Emitter", 2, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_Jog", 3, (0.086, 0.108, 0.019)),
        GlbNodeSpec("Knob_Volume", 4, (0.086, 0.048, 0.022)),
        GlbNodeSpec("Display_VFD", 6, (-0.040, 0.098, 0.0114)),
        GlbNodeSpec("Glass_VFD_Pane", 7, (-0.040, 0.098, 0.0138)),
    ]

    # Upper tier buttons (pitch 34mm X > 18 + 11mm)
    up_btns = [
        ("Button_Dbfb", -0.108),
        ("Button_Groove", -0.074),
        ("Button_Surround", -0.040),
        ("Button_Hall", -0.006),
        ("Button_Bypass", 0.028),
    ]
    for name, bx in up_btns:
        nodes.append(GlbNodeSpec(name, 5, (bx, 0.032, 0.0132)))

    # Lower tier buttons (pitch 42mm X)
    lo_btns = [
        ("Button_Memory_1", -0.092),
        ("Button_Memory_2", -0.050),
        ("Button_Flat", -0.008),
        ("Button_Vocal", 0.034),
    ]
    for name, bx in lo_btns:
        nodes.append(GlbNodeSpec(name, 5, (bx, -0.098, 0.0132)))

    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"hw-sony-mhc-99es instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "hw-sony-mhc-99es.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] hw-sony-mhc-99es.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_hw_sony_mhc_99es()
