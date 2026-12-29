"""Standalone 3D CAD forge script for the Pioneer Carrozzeria FH-P999MDR 2-DIN Spectrum Deck.

Dimensions: 180 x 100 mm JDM Double-DIN showcase housed inside a bespoke satin-carbon &
pebbled dark leather dashboard console pod resting on the studio slate bench.
Features a brushed champagne-silver outer bezel, chrome accent bevels, top MiniDisc slot &
bottom CD slot trims, symmetrical left/right spun-metal rotary volume/jog cylinders,
a gently curved smoked-acrylic glass lens over a panoramic 1024x384 dot-matrix VFD theater,
and 5 lower chrome DSP pills.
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
    compute_weighted_normals_and_tangents,
    make_battered_slab,
    make_chamfered_box,
    make_display_quad,
    make_lathe_solid,
    make_recessed_bezel_rim,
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


def _normalize_uv(m: MeshData) -> MeshData:
    uv = m.uvs.copy()
    u_min, u_max = float(uv[:, 0].min()), float(uv[:, 0].max())
    v_min, v_max = float(uv[:, 1].min()), float(uv[:, 1].max())
    uv[:, 0] = (uv[:, 0] - u_min) / max(u_max - u_min, 1e-6)
    uv[:, 1] = (uv[:, 1] - v_min) / max(v_max - v_min, 1e-6)
    return MeshData(m.positions.copy(), m.normals.copy(), m.tangents.copy(), uv, m.indices.copy())


def _uv_leather(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.40, 0.27, 0.04, 0.55)


def _uv_slate(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.42, 0.27, 0.52, 0.55)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.08, 0.05, 0.02, 0.90)


def _uv_chrome(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.05, 0.16, 0.90)


def _uv_amber_led(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.05, 0.32, 0.90)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.00035) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _make_curved_smoked_glass(w: float, h: float, camber_z: float = 0.0024, segs_x: int = 16) -> MeshData:
    """Gently curved cylindrical smoked-acrylic front lens facing +Z with outward CCW normals."""
    hw, hh = w * 0.5, h * 0.5
    half = max(1, segs_x // 2)
    if segs_x % 2 == 1 and half >= 2:
        nx_1d = np.concatenate([
            np.linspace(-1.0, -0.14, half + 1, dtype=np.float32),
            np.linspace(0.14, 1.0, half + 1, dtype=np.float32),
        ])
        us = (nx_1d + 1.0) * 0.5
    else:
        us = np.linspace(0.0, 1.0, segs_x + 1, dtype=np.float32)
    vs = np.array([0.0, 1.0], dtype=np.float32)
    uu, vv = np.meshgrid(us, vs)
    nx = uu * 2.0 - 1.0
    z = camber_z * (1.0 - nx * nx)
    x = nx * hw
    y = (vv * 2.0 - 1.0) * hh
    pos = np.stack([x, y, z], axis=-1).reshape(-1, 3)
    uv = np.stack([uu, 1.0 - vv], axis=-1).reshape(-1, 2)
    tris = []
    stride = segs_x + 1
    for ix in range(segs_x):
        i0 = ix
        i1 = ix + 1
        i2 = stride + ix
        i3 = stride + ix + 1
        tris.extend([i0, i1, i3, i0, i3, i2])
    idx = np.array(tris, dtype=np.uint32)
    nrm, tan = compute_weighted_normals_and_tangents(pos, uv, idx)
    return MeshData(pos, nrm, tan, uv, idx)


PILL_XS = (-0.044, -0.022, 0.0, 0.022, 0.044)
PILL_LABELS = ("DBFB", "SFC", "M1", "M2", "FLAT")


def _bake_carrozzeria_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    u_din = (uu - 0.008) / 0.984
    v_din = (vv - 0.012) / 0.476
    wx = u_din * 0.180 - 0.090
    wy = 0.050 - v_din * 0.100

    streak = 0.56 * _value_noise(uu, vv, 10, 512, 1601) + 0.44 * _value_noise(uu, vv, 36, 512, 1607)
    micro = _value_noise(uu, vv, 160, 160, 1609)
    h_metal = streak * 0.80 + micro * 0.20

    # Champagne-silver brushed aluminum JDM outer bezel
    base_l = 0.58 + (streak - 0.5) * 0.065 + (micro - 0.5) * 0.016
    r = base_l * 1.02
    g = base_l * 0.97
    b = base_l * 0.88
    rough = np.clip(0.24 + (streak - 0.5) * 0.09, 0.15, 0.36)
    metal = np.full_like(uu, 0.94)
    ao = 0.92 + 0.08 * micro

    # Subtle dark inner theater frame surround (x in [-0.055..+0.055], y in [-0.022..+0.024])
    d_vfd_outer = _rounded_rect_sdf(wx, wy, 0.0, 0.001, 0.054, 0.022, 0.0030)
    in_dark_frame = (d_vfd_outer <= 0.0) & (vv < 0.5)
    r = np.where(in_dark_frame, 0.032, r)
    g = np.where(in_dark_frame, 0.036, g)
    b = np.where(in_dark_frame, 0.044, b)
    rough = np.where(in_dark_frame, 0.22, rough)
    metal = np.where(in_dark_frame, 0.30, metal)
    ao *= np.where(d_vfd_outer > 0.0, 0.58 + 0.42 * np.clip(d_vfd_outer / 0.006, 0.0, 1.0), 0.42)

    # Top MiniDisc slot recess (0.074 x 0.0050 m at y = +0.0410)
    d_md = _rounded_rect_sdf(wx, wy, 0.0, 0.0410, 0.037, 0.0025, 0.0008)
    in_md = (d_md <= 0.0) & (vv < 0.5)
    r = np.where(in_md, 0.012, r)
    g = np.where(in_md, 0.012, g)
    b = np.where(in_md, 0.016, b)
    rough = np.where(in_md, 0.92, rough)
    metal = np.where(in_md, 0.0, metal)
    ao *= np.where(d_md > 0.0, 0.65 + 0.35 * np.clip(d_md / 0.003, 0.0, 1.0), 0.22)

    # Bottom CD slot recess (0.124 x 0.0042 m at y = -0.0425)
    d_cd = _rounded_rect_sdf(wx, wy, 0.0, -0.0425, 0.062, 0.0021, 0.0007)
    in_cd = (d_cd <= 0.0) & (vv < 0.5)
    r = np.where(in_cd, 0.012, r)
    g = np.where(in_cd, 0.012, g)
    b = np.where(in_cd, 0.016, b)
    rough = np.where(in_cd, 0.92, rough)
    metal = np.where(in_cd, 0.0, metal)
    ao *= np.where(d_cd > 0.0, 0.65 + 0.35 * np.clip(d_cd / 0.003, 0.0, 1.0), 0.22)

    # Symmetrical spun-metal dial pocket AO
    for kx in (-0.0715, 0.0715):
        dr = np.sqrt((wx - kx) ** 2 + (wy - 0.001) ** 2) - 0.0115
        ao *= np.where(dr > 0.0, 0.58 + 0.42 * np.clip(dr / 0.006, 0.0, 1.0), 0.38)

    ex = np.minimum(u_din, 1.0 - u_din)
    ey = np.minimum(v_din, 1.0 - v_din)
    ao *= 0.80 + 0.20 * np.clip(np.minimum(ex, ey) / 0.04, 0.0, 1.0)

    # Bottom-left island: Dark leather-grain console pod
    is_leather = (uu < 0.48) & (vv >= 0.50) & (vv < 0.87)
    pebble = 0.52 * _value_noise(uu, vv, 96, 96, 1613) + 0.30 * _value_noise(uu, vv, 192, 192, 1619) + 0.18 * micro
    l_val = 0.046 + (pebble - 0.5) * 0.022
    r = np.where(is_leather, l_val * 0.98, r)
    g = np.where(is_leather, l_val * 0.97, g)
    b = np.where(is_leather, l_val * 1.04, b)
    rough = np.where(is_leather, np.clip(0.72 + (pebble - 0.5) * 0.14, 0.58, 0.88), rough)
    metal = np.where(is_leather, 0.04, metal)
    ao = np.where(is_leather, 0.84 + 0.16 * pebble, ao)

    # Bottom-right island: Dark studio slate bench
    is_slate = (uu >= 0.48) & (vv >= 0.50) & (vv < 0.87)
    slate_fbm = 0.55 * _value_noise(uu, vv, 24, 24, 1621) + 0.30 * _value_noise(uu, vv, 64, 64, 1627) + 0.15 * micro
    s_val = 0.056 + (slate_fbm - 0.5) * 0.015
    r = np.where(is_slate, s_val * 0.94, r)
    g = np.where(is_slate, s_val * 0.99, g)
    b = np.where(is_slate, s_val * 1.08, b)
    rough = np.where(is_slate, np.clip(0.86 + (slate_fbm - 0.5) * 0.08, 0.78, 0.96), rough)
    metal = np.where(is_slate, 0.05, metal)
    ao = np.where(is_slate, 0.88 + 0.12 * slate_fbm, ao)

    h_all = np.where(is_leather, pebble * 0.82, np.where(is_slate, slate_fbm * 0.28, h_metal))

    is_aux_bg = vv >= 0.87
    r = np.where(is_aux_bg, 0.06, r)
    g = np.where(is_aux_bg, 0.06, g)
    b = np.where(is_aux_bg, 0.07, b)
    rough = np.where(is_aux_bg, 0.50, rough)
    metal = np.where(is_aux_bg, 0.10, metal)
    ao = np.where(is_aux_bg, 1.0, ao)

    # Mip-padded auxiliary islands strictly inside vv in [0.89..0.96]
    jewel_isl = (uu >= 0.01) & (uu < 0.11) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(jewel_isl, 0.26, r)
    g = np.where(jewel_isl, 0.94, g)
    b = np.where(jewel_isl, 1.00, b)
    rough = np.where(jewel_isl, 0.06, rough)
    metal = np.where(jewel_isl, 0.0, metal)
    ao = np.where(jewel_isl, 1.0, ao)

    # High-gloss machined chrome accent island for trims, slot lips & spun-metal rotary cylinders
    chrome_isl = (uu >= 0.15) & (uu < 0.27) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(chrome_isl, 0.86 + (streak - 0.5) * 0.05, r)
    g = np.where(chrome_isl, 0.85 + (streak - 0.5) * 0.05, g)
    b = np.where(chrome_isl, 0.84 + (streak - 0.5) * 0.05, b)
    rough = np.where(chrome_isl, 0.14, rough)
    metal = np.where(chrome_isl, 0.99, metal)
    ao = np.where(chrome_isl, 0.98, ao)

    amber_isl = (uu >= 0.31) & (uu < 0.43) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(amber_isl, 1.00, r)
    g = np.where(amber_isl, 0.62, g)
    b = np.where(amber_isl, 0.16, b)
    rough = np.where(amber_isl, 0.06, rough)
    metal = np.where(amber_isl, 0.0, metal)
    ao = np.where(amber_isl, 1.0, ao)

    ar_arr = _pack_rgba8(r, g, b, rough)
    img = Image.fromarray(ar_arr, mode="RGBA")
    draw = ImageDraw.Draw(img)

    def wx_to_px(x_m: float) -> float:
        return (0.008 + ((x_m + 0.090) / 0.180) * 0.984) * size

    def wy_to_py(y_m: float) -> float:
        return (0.012 + ((0.050 - y_m) / 0.100) * 0.476) * size

    def draw_centered(text: str, cx_m: float, cy_m: float, font: ImageFont.ImageFont, fill: tuple[int, int, int, int]) -> None:
        bb = font.getbbox(text)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        draw.text((wx_to_px(cx_m) - tw * 0.5 - bb[0], wy_to_py(cy_m) - th * 0.5 - bb[1]), text, fill=fill, font=font)

    f_brand = _load_font(16)
    f_pill = _load_font(10)
    dark_ink = (28, 30, 36, 115)
    blue_ink = (22, 68, 128, 120)

    # Silkscreen strictly between MD slot (+0.0385) and VFD chrome bezel (+0.0220): y = +0.0305 (>= 6 mm clear!)
    draw_centered("carrozzeria   FH-P999MDR", 0.0, 0.0305, f_brand, dark_ink)

    # Lower DSP pill legends centered neatly below each pill at y = -0.0355? No, check CD bezel top (-0.0404).
    # Put legends neatly centered ABOVE pills at y = -0.0242? Wait VFD bezel bottom is -0.019.
    # Let's check: pill center is -0.0295, pill top is -0.0279, pill bottom is -0.0311.
    # Putting crisp tiny legend at y = -0.0356 keeps 4.5 mm below pill bottom and 4.8 mm above CD bezel.
    # Wait: keep >= 5.2 mm clear of CD bezel (-0.0404) & VFD bezel (-0.019) by placing at x=-0.0715/+0.0715?
    # Better: place pill labels cleanly at y = -0.0350 with tiny 8px font (0.8mm tall) -> ~5.0mm from CD bezel -0.0404!
    # Or even cleaner: put left/right dial legends at y = +0.0235? Let's place "VOL" & "DSP" cleanly at y = +0.0240 (12.5mm above knob top +0.0115!)
    draw_centered("VOL", -0.0715, 0.0240, f_pill, dark_ink)
    draw_centered("DSP", 0.0715, 0.0240, f_pill, blue_ink)

    for px, lbl in zip(PILL_XS, PILL_LABELS):
        draw_centered(lbl, px, -0.0352, _load_font(8), dark_ink)

    buf = io.BytesIO()
    img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.46)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_car_pioneer_carrozzeria() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_carrozzeria_atlas(1024)
    disp_ar = _utility_png(0.02, 0.05, 0.09, 0.22, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.04, 0.07, 0.24, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_carrozzeria_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_carrozzeria_chrome", atlas_ar, atlas_nm, (0.98, 0.97, 0.95, 1.0), 0.98, 0.16),
        GlbMaterialSpec("mat_display_vfd", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.2, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_vfd_glass", glass_ar, glass_nm, (0.04, 0.08, 0.12, 0.20), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # Studio slate bench plinth for 2-DIN pod (top surface y = -0.066 m)
    bench = _uv_slate(translate_mesh(make_chamfered_box(0.350, 0.016, 0.260, top_front_chamfer=0.0032, bevel=0.0016, segments=2), 0.0, -0.074, -0.046))

    # Sculpted JDM 2-DIN dark leather-grain dashboard console pod (~168 mm deep, flush silhouette)
    pod_main = _uv_leather(translate_mesh(make_chamfered_box(0.262, 0.136, 0.156, top_front_chamfer=0.015, bevel=0.0035, segments=2), 0.0, 0.0, -0.077))
    pod_brow = _uv_leather(translate_mesh(make_chamfered_box(0.262, 0.014, 0.042, top_front_chamfer=0.0055, bevel=0.0022, segments=2), 0.0, 0.061, 0.002))
    pod_lip = _uv_leather(translate_mesh(make_chamfered_box(0.262, 0.016, 0.036, top_front_chamfer=0.0035, bevel=0.0018, segments=2), 0.0, -0.058, 0.002))
    pod_cheek_l = _uv_leather(translate_mesh(make_battered_slab(0.040, 0.036, 0.126, 0.038, x_batter_top=-0.002, bevel=0.0022, segments=2), -0.111, 0.0, 0.001))
    pod_cheek_r = _uv_leather(translate_mesh(make_battered_slab(0.040, 0.036, 0.126, 0.038, x_batter_top=0.002, bevel=0.0022, segments=2), 0.111, 0.0, 0.001))
    pod_collar = _uv_slate(translate_mesh(_slim_box(0.186, 0.106, 0.008, 0.0010), 0.0, 0.0, 0.0055))

    def _din_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -0.090, 0.090, -0.050, 0.050), 0.984, 0.476, 0.008, 0.012)

    # 180 x 100 mm champagne-silver outer bezel with recessed central VFD theater cavity
    fascia_back = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.100, 0.010, top_front_chamfer=0.0018, bevel=0.0008, segments=2), 0.0, 0.0, 0.0052))
    fascia_top = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.0290, 0.0046, top_front_chamfer=0.0010, bevel=0.00015, segments=1), 0.0, 0.0355, 0.0125))
    fascia_bot = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.0310, 0.0046, top_front_chamfer=0.0002, bevel=0.00015, segments=1), 0.0, -0.0345, 0.0125))
    fascia_l = _din_uv(translate_mesh(_slim_box(0.0380, 0.0400, 0.0046, 0.00012), -0.0710, 0.001, 0.0125))
    fascia_r = _din_uv(translate_mesh(_slim_box(0.0380, 0.0400, 0.0046, 0.00012), 0.0710, 0.001, 0.0125))

    # Chrome accent bevels around VFD theater (0.4 mm diamond-cut chamfer), MiniDisc slot, CD slot, and outer rotary dial collars
    vfd_rim = _uv_chrome(
        make_recessed_bezel_rim(0.1024, 0.0384, rim_w=0.0016, depth=0.0022, cx=0.0, cy=0.001, cz=0.0150, chamfer=0.0004)
    )

    md_trim = _uv_chrome(translate_mesh(_slim_box(0.078, 0.0011, 0.0016, 0.0002), 0.0, 0.0439, 0.0150))
    md_trim_b = _uv_chrome(translate_mesh(_slim_box(0.078, 0.0011, 0.0016, 0.0002), 0.0, 0.0381, 0.0150))
    cd_trim = _uv_chrome(translate_mesh(_slim_box(0.128, 0.0011, 0.0016, 0.0002), 0.0, -0.0401, 0.0150))
    cd_trim_b = _uv_chrome(translate_mesh(_slim_box(0.128, 0.0011, 0.0016, 0.0002), 0.0, -0.0449, 0.0150))

    # Concentric spun chrome collars flanking the two rotary jog/volume cylinders (56-seg)
    collar_prof = [(-0.0015, 0.0128), (0.0015, 0.0128), (0.0022, 0.0114), (0.0022, 0.0102), (-0.0015, 0.0102)]
    collar_l = _uv_chrome(translate_mesh(make_lathe_solid(collar_prof, radial_segs=56), -0.0715, 0.001, 0.0148))
    collar_r = _uv_chrome(translate_mesh(make_lathe_solid(collar_prof, radial_segs=56), 0.0715, 0.001, 0.0148))

    mesh_chassis = merge_meshes([
        bench, pod_main, pod_brow, pod_lip, pod_cheek_l, pod_cheek_r, pod_collar,
        fascia_back, fascia_top, fascia_bot, fascia_l, fascia_r,
        vfd_rim,
        md_trim, md_trim_b, cd_trim, cd_trim_b, collar_l, collar_r,
    ])
    assert_ccw_outward(mesh_chassis, "car-pioneer-carrozzeria/mesh_chassis")

    # Spun-metal rotary jog/volume cylinder (56-seg + 0.4 mm crown chamfer) with recessed amber index pip
    cyl_prof = [
        (-0.0048, 0.0105),
        (0.0025, 0.0105),
        (0.0042, 0.0101),
        (0.0046, 0.0097),
        (0.0046, 0.0080),
        (0.0041, 0.0028),
        (0.0043, 0.0),
    ]
    knob_body = _uv_chrome(make_lathe_solid(cyl_prof, radial_segs=56, knurl_amp=0.00018, knurl_r_range=(0, 1)))
    knob_pip = _uv_amber_led(translate_mesh(_slim_box(0.0012, 0.0030, 0.0010, 0.0001), 0.0, 0.0062, 0.0045))
    mesh_spun_knob = merge_meshes([knob_body, knob_pip])
    assert_ccw_outward(mesh_spun_knob, "car-pioneer-carrozzeria/mesh_spun_knob_cap")

    # Lower chrome DSP tactile pill with pinpoint jewel
    pill_body = _uv_chrome(_slim_box(0.0060, 0.0032, 0.0030, 0.0004))
    pill_jewel = _uv_jewel(translate_mesh(_slim_box(0.0022, 0.0009, 0.0008, 0.0001), 0.0, 0.0008, 0.0016))
    mesh_pill = merge_meshes([pill_body, pill_jewel])
    assert_ccw_outward(mesh_pill, "car-pioneer-carrozzeria/mesh_dsp_pill_cap")

    # Panoramic VFD display quad & gently curved smoked-acrylic glass lens (odd segs_x=17 aligns center normal to +Z!)
    mesh_vfd = make_display_quad(0.098, 0.036, 0.0)
    assert_ccw_outward(mesh_vfd, "car-pioneer-carrozzeria/mesh_vfd")
    mesh_glass = remap_glass_safe_uv(_make_curved_smoked_glass(0.104, 0.040, camber_z=0.0024, segs_x=17))
    assert_ccw_outward(mesh_glass, "car-pioneer-carrozzeria/mesh_glass")

    verify_uv_and_tilt_hygiene(
        "car-pioneer-carrozzeria",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("knob_body", knob_body, False),
            ("knob_pip", knob_pip, True),
            ("pill_body", pill_body, False),
            ("pill_jewel", pill_jewel, True),
            ("mesh_curved_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_vfd, 0.0, 0.001, 0.0114),
        pre_tilt_glass=translate_mesh(mesh_glass, 0.0, 0.001, 0.0144),
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_spun_knob_cap", mesh_spun_knob, 1),
        GlbMeshSpec("mesh_dsp_pill_cap", mesh_pill, 1),
        GlbMeshSpec("mesh_vfd_display", mesh_vfd, 2),
        GlbMeshSpec("mesh_curved_glass", mesh_glass, 3),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_VFD", 3, (0.0, 0.001, 0.0114)),
        GlbNodeSpec("Glass_VFD_Pane", 4, (0.0, 0.001, 0.0144)),
        GlbNodeSpec("Knob_Volume", 1, (-0.0715, 0.001, 0.0180)),
        GlbNodeSpec("Knob_Jog", 1, (0.0715, 0.001, 0.0180)),
        GlbNodeSpec("Button_Dbfb", 2, (PILL_XS[0], -0.0295, 0.0158)),
        GlbNodeSpec("Button_Surround", 2, (PILL_XS[1], -0.0295, 0.0158)),
        GlbNodeSpec("Button_Memory_1", 2, (PILL_XS[2], -0.0295, 0.0158)),
        GlbNodeSpec("Button_Memory_2", 2, (PILL_XS[3], -0.0295, 0.0158)),
        GlbNodeSpec("Button_Flat", 2, (PILL_XS[4], -0.0295, 0.0158)),
    ]

    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"car-pioneer-carrozzeria instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "car-pioneer-carrozzeria.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] car-pioneer-carrozzeria.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_car_pioneer_carrozzeria()
