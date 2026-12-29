"""Forges `assets/models/car-sony-xr-c900.glb` — Sony Mobile ES XR-C900 + XDP-4000X Twin-DIN Stack.

180 x 100 mm stacked dual-1-DIN Mobile ES competition cockpit stack inside a sculpted 2-DIN
leather console pod resting on a studio slate plinth:
  - Upper bay (XR-C900): satin-black anodized ES aluminum, warm gold crest, gold-ringed rotary
    Master Volume encoder, amber-green LCD strip (UV v in [0.01..0.24]), and ES buttons.
  - Lower bay (XDP-4000X): matching satin-black & gold DSP/RTA processor featuring a panoramic
    amber-emerald VFD (UV v in [0.26..0.99]), right gold-ringed DSP rotary, and DSP keys.
"""
from __future__ import annotations

import io
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tools" / "forge"))

from cad_lib.bevel_mesh import (
    MeshData,
    assert_ccw_outward,
    make_battered_slab,
    make_chamfered_box,
    make_display_quad,
    make_lathe_solid,
    merge_meshes,
    offset_scale_uv,
    remap_glass_safe_uv,
    remap_planar_uv_xy,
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


def _load_font(px: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for path in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ):
        if Path(path).exists():
            return ImageFont.truetype(path, px)
    return ImageFont.load_default()


def _normalize_uv(m: MeshData) -> MeshData:
    uv = m.uvs.copy()
    u_min, u_max = float(uv[:, 0].min()), float(uv[:, 0].max())
    v_min, v_max = float(uv[:, 1].min()), float(uv[:, 1].max())
    uv[:, 0] = (uv[:, 0] - u_min) / max(u_max - u_min, 1e-6)
    uv[:, 1] = (uv[:, 1] - v_min) / max(v_max - v_min, 1e-6)
    return MeshData(m.positions.copy(), m.normals.copy(), m.tangents.copy(), uv, m.indices.copy())


def _uv_leather(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.44, 0.30, 0.02, 0.53)


def _uv_slate(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.44, 0.30, 0.54, 0.53)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.08, 0.05, 0.02, 0.90)


def _uv_gold(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.16, 0.90)


def _uv_amber_led(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.32, 0.90)


def _uv_black_es(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.52, 0.90)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0003) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _bake_xrc900_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    u_din = (uu - 0.010) / 0.980
    v_din = (vv - 0.012) / 0.464
    wx = u_din * 0.180 - 0.090
    wy = 0.050 - v_din * 0.100

    streak = 0.56 * _value_noise(uu, vv, 10, 512, 5209) + 0.44 * _value_noise(uu, vv, 38, 512, 5227)
    micro = _value_noise(uu, vv, 160, 160, 5231)

    # Satin-black hairline anodized Mobile ES aluminum
    base_l = 0.068 + (streak - 0.5) * 0.022 + (micro - 0.5) * 0.008
    r = base_l * 0.97
    g = base_l * 0.98
    b = base_l * 1.02
    rough = np.clip(0.30 + (streak - 0.5) * 0.09, 0.20, 0.42)
    metal = np.full_like(uu, 0.90)
    ao = 0.92 + 0.08 * micro

    # Horizontal recessed shadow seam between XR-C900 upper bay & XDP-4000X lower bay
    in_seam = (np.abs(wy) < 0.0020) & (vv < 0.5)
    r = np.where(in_seam, 0.010, r)
    g = np.where(in_seam, 0.010, g)
    b = np.where(in_seam, 0.012, b)
    ao = np.where(in_seam, 0.22, ao)

    # Upper LCD recess & lower VFD recess AO
    in_lcd = (wx > -0.043) & (wx < 0.051) & (wy > 0.0165) & (wy < 0.0335) & (vv < 0.5)
    in_vfd = (wx > -0.070) & (wx < 0.042) & (wy > -0.0415) & (wy < -0.0155) & (vv < 0.5)
    r = np.where(in_lcd | in_vfd, 0.010, r)
    g = np.where(in_lcd | in_vfd, 0.012, g)
    b = np.where(in_lcd | in_vfd, 0.014, b)

    # Bottom-left island: Dark leather-grain 2-DIN console pod
    is_leather = (uu < 0.48) & (vv >= 0.50) & (vv < 0.87)
    pebble = 0.52 * _value_noise(uu, vv, 96, 96, 5233) + 0.30 * _value_noise(uu, vv, 192, 192, 5237) + 0.18 * micro
    l_val = 0.044 + (pebble - 0.5) * 0.020
    r = np.where(is_leather, l_val * 0.96, r)
    g = np.where(is_leather, l_val * 0.97, g)
    b = np.where(is_leather, l_val * 1.04, b)
    rough = np.where(is_leather, np.clip(0.72 + (pebble - 0.5) * 0.14, 0.58, 0.88), rough)
    metal = np.where(is_leather, 0.04, metal)
    ao = np.where(is_leather, 0.84 + 0.16 * pebble, ao)

    # Bottom-right island: Dark studio slate bench
    is_slate = (uu >= 0.48) & (vv >= 0.50) & (vv < 0.87)
    slate_fbm = 0.55 * _value_noise(uu, vv, 24, 24, 5261) + 0.30 * _value_noise(uu, vv, 64, 64, 5273) + 0.15 * micro
    s_val = 0.056 + (slate_fbm - 0.5) * 0.015
    r = np.where(is_slate, s_val * 0.94, r)
    g = np.where(is_slate, s_val * 0.99, g)
    b = np.where(is_slate, s_val * 1.08, b)
    rough = np.where(is_slate, np.clip(0.86 + (slate_fbm - 0.5) * 0.08, 0.78, 0.96), rough)
    metal = np.where(is_slate, 0.05, metal)
    ao = np.where(is_slate, 0.88 + 0.12 * slate_fbm, ao)

    # Auxiliary swatch strip vv >= 0.87
    is_aux = vv >= 0.87
    r = np.where(is_aux, 0.07, r)
    g = np.where(is_aux, 0.07, g)
    b = np.where(is_aux, 0.08, b)
    rough = np.where(is_aux, 0.24, rough)
    metal = np.where(is_aux, 0.90, metal)
    ao = np.where(is_aux, 1.0, ao)

    # Emerald jewel swatch u in [0.00..0.12]
    in_jwl = is_aux & (uu < 0.12)
    r = np.where(in_jwl, 0.22, r)
    g = np.where(in_jwl, 1.00, g)
    b = np.where(in_jwl, 0.80, b)
    rough = np.where(in_jwl, 0.10, rough)
    metal = np.where(in_jwl, 0.05, metal)

    # Warm 24k Mobile ES gold swatch u in [0.14..0.28]
    in_gold = is_aux & (uu >= 0.14) & (uu < 0.28)
    r = np.where(in_gold, 0.92, r)
    g = np.where(in_gold, 0.72, g)
    b = np.where(in_gold, 0.28, b)
    rough = np.where(in_gold, 0.18, rough)
    metal = np.where(in_gold, 0.98, metal)

    # Amber LED pip swatch u in [0.30..0.44]
    in_amb = is_aux & (uu >= 0.30) & (uu < 0.44)
    r = np.where(in_amb, 1.00, r)
    g = np.where(in_amb, 0.70, g)
    b = np.where(in_amb, 0.18, b)
    rough = np.where(in_amb, 0.10, rough)
    metal = np.where(in_amb, 0.05, metal)

    h_all = np.where(is_leather, pebble * 0.82, np.where(is_slate, slate_fbm * 0.28, streak * 0.72 + micro * 0.28))

    rgb = np.stack([r, g, b], axis=-1)
    rgba = np.concatenate([np.clip(rgb, 0.0, 1.0), np.clip(rough[..., None], 0.05, 0.98)], axis=-1)
    img = Image.fromarray((rgba * 255.0).astype(np.uint8), mode="RGBA")
    draw = ImageDraw.Draw(img)

    def wx_to_px(x_m: float) -> float:
        return (0.010 + ((x_m + 0.090) / 0.180) * 0.980) * size

    def wy_to_py(y_m: float) -> float:
        return (0.012 + ((0.050 - y_m) / 0.100) * 0.464) * size

    def draw_centered(text: str, cx_m: float, cy_m: float, font: ImageFont.ImageFont, fill: tuple[int, int, int, int]) -> None:
        bbox = font.getbbox(text)
        tw = bbox[2] - bbox[0]
        th = bbox[3] - bbox[1]
        draw.text((wx_to_px(cx_m) - tw * 0.5 - bbox[0], wy_to_py(cy_m) - th * 0.5 - bbox[1]), text, fill=fill, font=font)

    gold_ink = (232, 186, 86, 62)
    f_hdr = _load_font(12)
    f_sub = _load_font(10)

    # Upper bay silkscreen strictly at y = +0.0422 (>= 5.6 mm clear of +0.0500 top edge & +0.0345 LCD bezel)
    draw_centered("SONY   Mobile ES   XR-C900", 0.0, 0.0422, f_hdr, gold_ink)
    # Lower bay silkscreen strictly at y = -0.0086 (>= 5.3 mm clear of -0.0012 seam & -0.0157 VFD bezel)
    draw_centered("MOBILE ES   XDP-4000X   48kHz OPTICAL DSP", -0.004, -0.0086, f_sub, gold_ink)

    buf = io.BytesIO()
    img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.44)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_car_sony_xr_c900() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_xrc900_atlas(1024)
    disp_ar = _utility_png(0.01, 0.02, 0.02, 0.16, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.04, 0.05, 0.22, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_xrc900_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_xrc900_gold", atlas_ar, atlas_nm, (0.98, 0.90, 0.72, 1.0), 0.98, 0.18),
        GlbMaterialSpec("mat_display_vfd", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.18, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_smoked_glass", glass_ar, glass_nm, (0.03, 0.06, 0.07, 0.20), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # Studio slate bench plinth & sculpted 2-DIN dark leather console pod
    bench = _uv_slate(translate_mesh(make_chamfered_box(0.350, 0.016, 0.260, top_front_chamfer=0.0032, bevel=0.0016, segments=2), 0.0, -0.074, -0.046))
    pod_main = _uv_leather(translate_mesh(make_chamfered_box(0.262, 0.136, 0.156, top_front_chamfer=0.015, bevel=0.0035, segments=2), 0.0, 0.0, -0.077))
    pod_brow = _uv_leather(translate_mesh(make_chamfered_box(0.262, 0.014, 0.042, top_front_chamfer=0.0055, bevel=0.0022, segments=2), 0.0, 0.061, 0.002))
    pod_lip = _uv_leather(translate_mesh(make_chamfered_box(0.262, 0.016, 0.036, top_front_chamfer=0.0035, bevel=0.0018, segments=2), 0.0, -0.058, 0.002))
    pod_cheek_l = _uv_leather(translate_mesh(make_battered_slab(0.040, 0.036, 0.126, 0.038, x_batter_top=-0.002, bevel=0.0022, segments=2), -0.111, 0.0, 0.001))
    pod_cheek_r = _uv_leather(translate_mesh(make_battered_slab(0.040, 0.036, 0.126, 0.038, x_batter_top=0.002, bevel=0.0022, segments=2), 0.111, 0.0, 0.001))
    pod_collar = _uv_slate(translate_mesh(_slim_box(0.186, 0.106, 0.008, 0.0010), 0.0, 0.0, 0.0055))

    def _din_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -0.090, 0.090, -0.050, 0.050), 0.980, 0.464, 0.010, 0.012)

    # Stacked dual-1-DIN bays separated by a 2.4 mm recessed horizontal shadow seam
    bay_up = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.0488, 0.010, top_front_chamfer=0.0014, bevel=0.0005, segments=2), 0.0, 0.0256, 0.0052))
    bay_lo = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.0488, 0.010, top_front_chamfer=0.0012, bevel=0.0005, segments=2), 0.0, -0.0256, 0.0052))

    # Raised fascia surrounds around Upper LCD (90x15 mm at x=+0.004, y=+0.025) and Lower VFD (108x24 mm at x=-0.014, y=-0.0285)
    up_t = _din_uv(translate_mesh(_slim_box(0.180, 0.0175, 0.0042, 0.00018), 0.0, 0.04125, 0.0123))
    up_b = _din_uv(translate_mesh(_slim_box(0.180, 0.0163, 0.0042, 0.00018), 0.0, 0.00935, 0.0123))
    up_l = _din_uv(translate_mesh(_slim_box(0.049, 0.0150, 0.0042, 0.00015), -0.0655, 0.0250, 0.0123))
    up_r = _din_uv(translate_mesh(_slim_box(0.041, 0.0150, 0.0042, 0.00015), 0.0695, 0.0250, 0.0123))

    lo_t = _din_uv(translate_mesh(_slim_box(0.180, 0.0153, 0.0042, 0.00018), 0.0, -0.00885, 0.0123))
    lo_b = _din_uv(translate_mesh(_slim_box(0.180, 0.0095, 0.0042, 0.00018), 0.0, -0.04525, 0.0123))
    lo_l = _din_uv(translate_mesh(_slim_box(0.022, 0.0240, 0.0042, 0.00015), -0.079, -0.0285, 0.0123))
    lo_r = _din_uv(translate_mesh(_slim_box(0.050, 0.0240, 0.0042, 0.00015), 0.065, -0.0285, 0.0123))

    mesh_chassis = merge_meshes([
        bench, pod_main, pod_brow, pod_lip, pod_cheek_l, pod_cheek_r, pod_collar,
        bay_up, bay_lo, up_t, up_b, up_l, up_r, lo_t, lo_b, lo_l, lo_r,
    ])
    assert_ccw_outward(mesh_chassis, "car-sony-xr-c900/mesh_chassis")

    # Signature Sony Mobile ES warm-gold side chamfer rails, bay crest trims, display bezels & rotary collars
    g_up_l = _uv_gold(translate_mesh(_slim_box(0.0020, 0.0480, 0.0048, 0.0003), -0.0890, 0.0256, 0.0124))
    g_up_r = _uv_gold(translate_mesh(_slim_box(0.0020, 0.0480, 0.0048, 0.0003), 0.0890, 0.0256, 0.0124))
    g_lo_l = _uv_gold(translate_mesh(_slim_box(0.0020, 0.0480, 0.0048, 0.0003), -0.0890, -0.0256, 0.0124))
    g_lo_r = _uv_gold(translate_mesh(_slim_box(0.0020, 0.0480, 0.0048, 0.0003), 0.0890, -0.0256, 0.0124))
    g_mid = _uv_gold(translate_mesh(_slim_box(0.174, 0.0012, 0.0018, 0.0002), 0.0, 0.0018, 0.0148))
    g_lo_hdr = _uv_gold(translate_mesh(_slim_box(0.174, 0.0012, 0.0018, 0.0002), 0.0, -0.0018, 0.0148))

    # Upper LCD & lower VFD thin gold accent frames
    lcd_bz_t = _uv_gold(translate_mesh(_slim_box(0.092, 0.0011, 0.0018, 0.0002), 0.004, 0.0329, 0.0148))
    lcd_bz_b = _uv_gold(translate_mesh(_slim_box(0.092, 0.0011, 0.0018, 0.0002), 0.004, 0.0171, 0.0148))
    vfd_bz_t = _uv_gold(translate_mesh(_slim_box(0.110, 0.0011, 0.0018, 0.0002), -0.014, -0.0161, 0.0148))
    vfd_bz_b = _uv_gold(translate_mesh(_slim_box(0.110, 0.0011, 0.0018, 0.0002), -0.014, -0.0409, 0.0148))

    # Gold collars around upper Master Volume & lower DSP Jog encoders (56-seg)
    col_u_prof = [(-0.0014, 0.0108), (0.0016, 0.0108), (0.0020, 0.0095), (0.0020, 0.0086), (-0.0014, 0.0086)]
    col_u = _uv_gold(translate_mesh(make_lathe_solid(col_u_prof, radial_segs=56), -0.068, 0.024, 0.0148))
    col_l_prof = [(-0.0014, 0.0098), (0.0016, 0.0098), (0.0020, 0.0086), (0.0020, 0.0078), (-0.0014, 0.0078)]
    col_l = _uv_gold(translate_mesh(make_lathe_solid(col_l_prof, radial_segs=56), 0.068, -0.019, 0.0148))

    mesh_gold = merge_meshes([
        g_up_l, g_up_r, g_lo_l, g_lo_r, g_mid, g_lo_hdr,
        lcd_bz_t, lcd_bz_b, vfd_bz_t, vfd_bz_b, col_u, col_l,
    ])
    assert_ccw_outward(mesh_gold, "car-sony-xr-c900/mesh_gold")

    # Upper rotary Master Volume encoder (r = 8.4 mm, 56-seg + 0.4 mm crown chamfer) & lower DSP encoder (r = 7.6 mm, 56-seg)
    v_prof = [(-0.0040, 0.0084), (0.0038, 0.0084), (0.0050, 0.0080), (0.0054, 0.0076), (0.0054, 0.0058), (0.0049, 0.0022), (0.0051, 0.0)]
    kv_body = _uv_black_es(make_lathe_solid(v_prof, radial_segs=56, knurl_amp=0.00016, knurl_r_range=(0, 1)))
    kv_pip = _uv_amber_led(translate_mesh(_slim_box(0.0012, 0.0026, 0.0010, 0.0001), 0.0, 0.0046, 0.0053))
    mesh_knob_vol = merge_meshes([kv_body, kv_pip])
    assert_ccw_outward(mesh_knob_vol, "car-sony-xr-c900/mesh_knob_vol_cap")

    j_prof = [(-0.0038, 0.0076), (0.0034, 0.0076), (0.0044, 0.0072), (0.0048, 0.0068), (0.0048, 0.0050), (0.0044, 0.0020), (0.0046, 0.0)]
    kj_body = _uv_black_es(make_lathe_solid(j_prof, radial_segs=56, knurl_amp=0.00015, knurl_r_range=(0, 1)))
    kj_pip = _uv_jewel(translate_mesh(_slim_box(0.0011, 0.0024, 0.0010, 0.0001), 0.0, 0.0042, 0.0048))
    mesh_knob_jog = merge_meshes([kj_body, kj_pip])
    assert_ccw_outward(mesh_knob_jog, "car-sony-xr-c900/mesh_knob_jog_cap")

    # Mobile ES satin-black button with emerald jewel
    b_body = _uv_black_es(_slim_box(0.0044, 0.0026, 0.0026, 0.0004))
    b_jwl = _uv_jewel(translate_mesh(_slim_box(0.0020, 0.0007, 0.0008, 0.0001), 0.0, 0.0006, 0.0014))
    mesh_btn = merge_meshes([b_body, b_jwl])
    assert_ccw_outward(mesh_btn, "car-sony-xr-c900/mesh_es_btn_cap")

    # Dual display quads sharing the 1024x384 compute texture via non-overlapping V slices
    mesh_lcd = offset_scale_uv(make_display_quad(0.090, 0.015, 0.0), 1.0, 0.23, 0.0, 0.01)
    assert_ccw_outward(mesh_lcd, "car-sony-xr-c900/mesh_lcd")
    mesh_vfd = offset_scale_uv(make_display_quad(0.108, 0.024, 0.0), 1.0, 0.73, 0.0, 0.26)
    assert_ccw_outward(mesh_vfd, "car-sony-xr-c900/mesh_vfd")

    mesh_glass_up = remap_glass_safe_uv(make_display_quad(0.092, 0.016, 0.0))
    mesh_glass_lo = remap_glass_safe_uv(make_display_quad(0.110, 0.025, 0.0))
    assert_ccw_outward(mesh_glass_up, "car-sony-xr-c900/mesh_upper_glass")
    assert_ccw_outward(mesh_glass_lo, "car-sony-xr-c900/mesh_lower_glass")

    verify_uv_and_tilt_hygiene(
        "car-sony-xr-c900-upper",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_gold_trim", mesh_gold, False),
            ("kv_body", kv_body, False),
            ("kv_pip", kv_pip, True),
            ("kj_body", kj_body, False),
            ("kj_pip", kj_pip, True),
            ("b_body", b_body, False),
            ("b_jwl", b_jwl, True),
            ("mesh_upper_glass", mesh_glass_up, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_lcd, 0.004, 0.025, 0.0114),
        pre_tilt_glass=translate_mesh(mesh_glass_up, 0.004, 0.025, 0.0143),
    )
    verify_uv_and_tilt_hygiene(
        "car-sony-xr-c900-lower",
        [("mesh_lower_glass", mesh_glass_lo, False)],
        pre_tilt_screen=translate_mesh(mesh_vfd, -0.014, -0.0285, 0.0114),
        pre_tilt_glass=translate_mesh(mesh_glass_lo, -0.014, -0.0285, 0.0143),
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_gold_trim", mesh_gold, 1),
        GlbMeshSpec("mesh_knob_vol_cap", mesh_knob_vol, 0),
        GlbMeshSpec("mesh_knob_jog_cap", mesh_knob_jog, 0),
        GlbMeshSpec("mesh_es_btn_cap", mesh_btn, 0),
        GlbMeshSpec("mesh_upper_lcd", mesh_lcd, 2),
        GlbMeshSpec("mesh_lower_vfd", mesh_vfd, 2),
        GlbMeshSpec("mesh_upper_glass", mesh_glass_up, 3),
        GlbMeshSpec("mesh_lower_glass", mesh_glass_lo, 3),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Trim_Gold", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Upper_LCD", 5, (0.004, 0.025, 0.0114)),
        GlbNodeSpec("Display_Lower_VFD", 6, (-0.014, -0.0285, 0.0114)),
        GlbNodeSpec("Glass_Upper_Pane", 7, (0.004, 0.025, 0.0143)),
        GlbNodeSpec("Glass_Lower_Pane", 8, (-0.014, -0.0285, 0.0143)),
        GlbNodeSpec("Knob_Volume", 2, (-0.068, 0.024, 0.0182)),
        GlbNodeSpec("Knob_Jog", 3, (0.068, -0.019, 0.0180)),
        GlbNodeSpec("Button_Bypass", 4, (0.073, 0.033, 0.0158)),
        GlbNodeSpec("Button_Surround", 4, (0.073, 0.014, 0.0158)),
        GlbNodeSpec("Button_Memory_1", 4, (-0.032, 0.0078, 0.0158)),
        GlbNodeSpec("Button_Memory_2", 4, (-0.004, 0.0078, 0.0158)),
        GlbNodeSpec("Button_Memory_3", 4, (0.024, 0.0078, 0.0158)),
        GlbNodeSpec("Button_Flat", 4, (0.060, -0.040, 0.0158)),
        GlbNodeSpec("Button_Dbfb", 4, (0.077, -0.040, 0.0158)),
    ]

    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"car-sony-xr-c900 instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "car-sony-xr-c900.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] car-sony-xr-c900.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_car_sony_xr_c900()
