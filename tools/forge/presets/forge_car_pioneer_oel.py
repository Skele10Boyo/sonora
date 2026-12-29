"""Forges `assets/models/car-pioneer-oel.glb` — Pioneer Premier DEH-P8600MP Dual-Color OEL Receiver.

180 x 50 mm 1-DIN gloss gunmetal-silver & dark-chrome motorized-face chassis in a sculpted
dark leather-grain console pod on a studio slate bench plinth. Features a left pop-out rotary
multi-control cylinder ringed in cool cyan illumination, a right sculpted 4-way cross-rocker
pad, a lower curved 6-preset chrome trim strip, and a central 96 x 24 mm (4:1) recessed optical
black OEL glass window.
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
    return offset_scale_uv(_normalize_uv(m), 0.44, 0.30, 0.02, 0.53)


def _uv_slate(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.44, 0.30, 0.54, 0.53)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.08, 0.05, 0.02, 0.90)


def _uv_chrome(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.16, 0.90)


def _uv_cyan_ring(m: MeshData) -> MeshData:
    # Placed inside pbr.wgsl always-lit accent LED UV zone: u in [0.30..0.44], v in [0.88..0.97]
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.32, 0.90)


def _uv_dark_chrome(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.52, 0.90)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0003) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _make_curved_smoked_glass(w: float, h: float, camber_z: float = 0.0018, segs_x: int = 16) -> MeshData:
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


PRESET_XS = (-0.0375, -0.0225, -0.0075, 0.0075, 0.0225, 0.0375)


def _bake_p8600_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    # Front fascia island padded >= 10px away from wrap edges: u in [0.010..0.990], v in [0.012..0.476]
    u_din = (uu - 0.010) / 0.980
    v_din = (vv - 0.012) / 0.464
    wx = u_din * 0.180 - 0.090
    wy = 0.025 - v_din * 0.050

    streak = 0.56 * _value_noise(uu, vv, 10, 512, 2401) + 0.44 * _value_noise(uu, vv, 36, 512, 2407)
    micro = _value_noise(uu, vv, 160, 160, 2411)
    h_metal = streak * 0.78 + micro * 0.22

    # Gloss gunmetal-silver metallic Pioneer Premier DEH-P8600MP fascia
    base_l = 0.28 + (streak - 0.5) * 0.055 + (micro - 0.5) * 0.014
    r = base_l * 0.96
    g = base_l * 1.00
    b = base_l * 1.07
    rough = np.clip(0.18 + (streak - 0.5) * 0.06, 0.11, 0.28)
    metal = np.full_like(uu, 0.92)
    ao = 0.92 + 0.08 * micro

    # Subtle lower sculpted dark-chrome arc strip behind the 6 preset keys
    d_strip = _rounded_rect_sdf(wx, wy, 0.0, -0.0198, 0.048, 0.0040, 0.0018)
    in_strip = (d_strip <= 0.0) & (vv < 0.5)
    r = np.where(in_strip, 0.08, r)
    g = np.where(in_strip, 0.09, g)
    b = np.where(in_strip, 0.11, b)
    rough = np.where(in_strip, 0.16, rough)
    metal = np.where(in_strip, 0.96, metal)

    # Recessed optical black OEL glass surround (x in [-0.050..+0.050], y in [-0.0150..+0.0120])
    d_oel = _rounded_rect_sdf(wx, wy, 0.0, -0.0015, 0.050, 0.0135, 0.0018)
    in_oel = (d_oel <= 0.0) & (vv < 0.5)
    r = np.where(in_oel, 0.012, r)
    g = np.where(in_oel, 0.014, g)
    b = np.where(in_oel, 0.020, b)
    rough = np.where(in_oel, 0.10, rough)
    metal = np.where(in_oel, 0.10, metal)
    ao *= np.where(d_oel > 0.0, 0.62 + 0.38 * np.clip(d_oel / 0.005, 0.0, 1.0), 0.35)

    # Rotary knob well AO
    dr = np.sqrt((wx + 0.0725) ** 2 + (wy - 0.0025) ** 2) - 0.0105
    ao *= np.where(dr > 0.0, 0.60 + 0.40 * np.clip(dr / 0.006, 0.0, 1.0), 0.40)

    # Right 4-way cross-rocker pad dark recess
    d_pad = np.sqrt((wx - 0.0765) ** 2 + (wy + 0.0015) ** 2) - 0.0085
    ao *= np.where(d_pad > 0.0, 0.66 + 0.34 * np.clip(d_pad / 0.005, 0.0, 1.0), 0.45)

    # Bottom-left island: Dark leather-grain console pod
    is_leather = (uu < 0.48) & (vv >= 0.50) & (vv < 0.87)
    pebble = 0.52 * _value_noise(uu, vv, 96, 96, 2417) + 0.30 * _value_noise(uu, vv, 192, 192, 2423) + 0.18 * micro
    l_val = 0.044 + (pebble - 0.5) * 0.020
    r = np.where(is_leather, l_val * 0.96, r)
    g = np.where(is_leather, l_val * 0.98, g)
    b = np.where(is_leather, l_val * 1.05, b)
    rough = np.where(is_leather, np.clip(0.72 + (pebble - 0.5) * 0.14, 0.58, 0.88), rough)
    metal = np.where(is_leather, 0.04, metal)
    ao = np.where(is_leather, 0.84 + 0.16 * pebble, ao)

    # Bottom-right island: Dark studio slate bench
    is_slate = (uu >= 0.48) & (vv >= 0.50) & (vv < 0.87)
    slate_fbm = 0.55 * _value_noise(uu, vv, 24, 24, 2437) + 0.30 * _value_noise(uu, vv, 64, 64, 2441) + 0.15 * micro
    s_val = 0.056 + (slate_fbm - 0.5) * 0.015
    r = np.where(is_slate, s_val * 0.94, r)
    g = np.where(is_slate, s_val * 0.99, g)
    b = np.where(is_slate, s_val * 1.08, b)
    rough = np.where(is_slate, np.clip(0.86 + (slate_fbm - 0.5) * 0.08, 0.78, 0.96), rough)
    metal = np.where(is_slate, 0.05, metal)
    ao = np.where(is_slate, 0.88 + 0.12 * slate_fbm, ao)

    h_all = np.where(is_leather, pebble * 0.82, np.where(is_slate, slate_fbm * 0.28, h_metal))

    # Auxiliary swatch strip vv in [0.87..1.00]
    is_aux = vv >= 0.87
    r = np.where(is_aux, 0.14, r)
    g = np.where(is_aux, 0.16, g)
    b = np.where(is_aux, 0.19, b)
    rough = np.where(is_aux, 0.20, rough)
    metal = np.where(is_aux, 0.94, metal)
    ao = np.where(is_aux, 1.0, ao)

    # Chrome swatch u in [0.14..0.28]
    in_chr = is_aux & (uu >= 0.14) & (uu < 0.28)
    r = np.where(in_chr, 0.86, r)
    g = np.where(in_chr, 0.89, g)
    b = np.where(in_chr, 0.93, b)
    rough = np.where(in_chr, 0.14, rough)
    metal = np.where(in_chr, 0.98, metal)

    # Cool Pioneer cyan illumination ring swatch u in [0.30..0.44], v in [0.88..0.97]
    in_cyan = is_aux & (uu >= 0.30) & (uu < 0.44)
    r = np.where(in_cyan, 0.12, r)
    g = np.where(in_cyan, 0.92, g)
    b = np.where(in_cyan, 1.00, b)
    rough = np.where(in_cyan, 0.12, rough)
    metal = np.where(in_cyan, 0.05, metal)

    # Dark chrome swatch u in [0.49..0.65]
    in_dchr = is_aux & (uu >= 0.49) & (uu < 0.65)
    r = np.where(in_dchr, 0.20, r)
    g = np.where(in_dchr, 0.22, g)
    b = np.where(in_dchr, 0.26, b)
    rough = np.where(in_dchr, 0.16, rough)
    metal = np.where(in_dchr, 0.96, metal)

    # Emerald jewel swatch u in [0.00..0.12]
    in_jwl = is_aux & (uu < 0.12)
    r = np.where(in_jwl, 0.18, r)
    g = np.where(in_jwl, 0.96, g)
    b = np.where(in_jwl, 0.88, b)
    rough = np.where(in_jwl, 0.10, rough)
    metal = np.where(in_jwl, 0.05, metal)

    rgb = np.stack([r, g, b], axis=-1)
    rgba = np.concatenate([np.clip(rgb, 0.0, 1.0), np.clip(rough[..., None], 0.05, 0.98)], axis=-1)
    img = Image.fromarray((rgba * 255.0).astype(np.uint8), mode="RGBA")
    draw = ImageDraw.Draw(img)

    def wx_to_px(x_m: float) -> float:
        return (0.010 + ((x_m + 0.090) / 0.180) * 0.980) * size

    def wy_to_py(y_m: float) -> float:
        return (0.012 + ((0.025 - y_m) / 0.050) * 0.464) * size

    def draw_centered(text: str, cx_m: float, cy_m: float, font: ImageFont.ImageFont, fill: tuple[int, int, int, int]) -> None:
        bbox = font.getbbox(text)
        tw = bbox[2] - bbox[0]
        th = bbox[3] - bbox[1]
        draw.text((wx_to_px(cx_m) - tw * 0.5 - bbox[0], wy_to_py(cy_m) - th * 0.5 - bbox[1]), text, fill=fill, font=font)

    silver = (228, 236, 246, 48)
    f_hdr = _load_font(16)

    # Silkscreen strictly at y = +0.0178 (>= 7.0 mm clear of top edge +0.0250 and OEL bezel +0.0105)
    draw_centered("PIONEER   PREMIER   DEH-P8600MP", 0.0, 0.0178, f_hdr, silver)

    buf = io.BytesIO()
    img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.46)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_car_pioneer_oel() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_p8600_atlas(1024)
    disp_ar = _utility_png(0.01, 0.02, 0.03, 0.16, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.04, 0.06, 0.22, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_p8600_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_p8600_chrome", atlas_ar, atlas_nm, (0.94, 0.96, 1.00, 1.0), 0.96, 0.18),
        GlbMaterialSpec("mat_display_oel", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.18, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_smoked_glass", glass_ar, glass_nm, (0.04, 0.08, 0.11, 0.18), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # Studio slate bench plinth & sculpted 1-DIN leather-grain console pod
    bench = _uv_slate(translate_mesh(make_chamfered_box(0.330, 0.014, 0.240, top_front_chamfer=0.0028, bevel=0.0014, segments=2), 0.0, -0.050, -0.042))
    pod_main = _uv_leather(translate_mesh(make_chamfered_box(0.248, 0.084, 0.146, top_front_chamfer=0.012, bevel=0.003, segments=2), 0.0, -0.002, -0.072))
    pod_brow = _uv_leather(translate_mesh(make_chamfered_box(0.248, 0.011, 0.038, top_front_chamfer=0.0045, bevel=0.002, segments=2), 0.0, 0.0355, 0.002))
    pod_lip = _uv_leather(translate_mesh(make_chamfered_box(0.248, 0.014, 0.032, top_front_chamfer=0.003, bevel=0.0015, segments=2), 0.0, -0.036, 0.002))
    pod_cheek_l = _uv_leather(translate_mesh(make_battered_slab(0.033, 0.030, 0.078, 0.036, x_batter_top=-0.002, bevel=0.002, segments=2), -0.1075, -0.002, 0.001))
    pod_cheek_r = _uv_leather(translate_mesh(make_battered_slab(0.033, 0.030, 0.078, 0.036, x_batter_top=0.002, bevel=0.002, segments=2), 0.1075, -0.002, 0.001))
    pod_collar = _uv_slate(translate_mesh(_slim_box(0.186, 0.056, 0.008, 0.0008), 0.0, 0.0, 0.0055))

    def _din_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -0.090, 0.090, -0.025, 0.025), 0.980, 0.464, 0.010, 0.012)

    # 180 x 50 mm motorized-face gunmetal fascia framing recessed 96 x 24 mm (4:1) OEL cavity
    fascia_back = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.050, 0.010, top_front_chamfer=0.0014, bevel=0.0006, segments=2), 0.0, 0.0, 0.0052))
    fascia_top = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.0145, 0.0044, top_front_chamfer=0.0008, bevel=0.00015, segments=1), 0.0, 0.01775, 0.0124))
    fascia_bot = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.0115, 0.0044, top_front_chamfer=0.0002, bevel=0.00015, segments=1), 0.0, -0.01925, 0.0124))
    fascia_l = _din_uv(translate_mesh(_slim_box(0.042, 0.024, 0.0044, 0.00012), -0.069, -0.0015, 0.0124))
    fascia_r = _din_uv(translate_mesh(_slim_box(0.042, 0.024, 0.0044, 0.00012), 0.069, -0.0015, 0.0124))

    # Dark-chrome OEL inner bezel rails with 0.4 mm diamond-cut chamfer
    oel_rim = _uv_dark_chrome(
        make_recessed_bezel_rim(0.0962, 0.0232, rim_w=0.0014, depth=0.0020, cx=0.0, cy=-0.0015, cz=0.0148, chamfer=0.0004)
    )

    # Cool-cyan illuminated collar split into its own emitter mesh (56-seg) so mesh_chassis stays non-emissive
    cyan_ring_prof = [(-0.0010, 0.0105), (0.0014, 0.0105), (0.0018, 0.0094), (0.0018, 0.0086), (-0.0010, 0.0086)]
    cyan_collar = _uv_cyan_ring(translate_mesh(make_lathe_solid(cyan_ring_prof, radial_segs=56), -0.0725, 0.0025, 0.0150))

    # Sculpted right-side 4-way cross-rocker chrome pad (compact, non-interactive sculptural accent)
    rocker_h = _uv_chrome(translate_mesh(_slim_box(0.0115, 0.0036, 0.0026, 0.0004), 0.0765, -0.0015, 0.0154))
    rocker_v = _uv_chrome(translate_mesh(_slim_box(0.0036, 0.0115, 0.0026, 0.0004), 0.0765, -0.0015, 0.0154))
    # Lower curved 6-preset chrome trim rail
    trim_rail = _uv_chrome(translate_mesh(_slim_box(0.092, 0.0014, 0.0018, 0.0002), 0.0, -0.0168, 0.0150))
    trim_rail_b = _uv_chrome(translate_mesh(_slim_box(0.092, 0.0012, 0.0018, 0.0002), 0.0, -0.0226, 0.0150))

    mesh_chassis = merge_meshes([
        bench, pod_main, pod_brow, pod_lip, pod_cheek_l, pod_cheek_r, pod_collar,
        fascia_back, fascia_top, fascia_bot, fascia_l, fascia_r,
        oel_rim, rocker_h, rocker_v, trim_rail, trim_rail_b,
    ])
    assert_ccw_outward(mesh_chassis, "car-pioneer-oel/mesh_chassis")
    assert_ccw_outward(cyan_collar, "car-pioneer-oel/mesh_halo_emitter")

    # Left pop-out rotary multi-control cylinder (r = 8.4 mm, 56-seg + 0.4 mm crown chamfer)
    cyl_prof = [
        (-0.0040, 0.0084),
        (0.0042, 0.0084),
        (0.0054, 0.0080),
        (0.0058, 0.0076),
        (0.0058, 0.0058),
        (0.0052, 0.0022),
        (0.0054, 0.0),
    ]
    knob_body = _uv_chrome(make_lathe_solid(cyl_prof, radial_segs=56, knurl_amp=0.00016, knurl_r_range=(0, 1)))
    knob_pip = _uv_cyan_ring(translate_mesh(_slim_box(0.0012, 0.0026, 0.0010, 0.0001), 0.0, 0.0046, 0.0056))
    mesh_knob = merge_meshes([knob_body, knob_pip])
    assert_ccw_outward(mesh_knob, "car-pioneer-oel/mesh_knob_cap")

    # Preset chiclet key (4.6 x 2.6 mm) & right DSP key (4.6 x 2.8 mm)
    p_body = _uv_chrome(_slim_box(0.0046, 0.0026, 0.0028, 0.0004))
    p_jwl = _uv_jewel(translate_mesh(_slim_box(0.0020, 0.0008, 0.0008, 0.0001), 0.0, 0.0006, 0.0015))
    mesh_preset = merge_meshes([p_body, p_jwl])
    assert_ccw_outward(mesh_preset, "car-pioneer-oel/mesh_preset_key_cap")

    d_body = _uv_chrome(_slim_box(0.0046, 0.0028, 0.0028, 0.0004))
    d_jwl = _uv_jewel(translate_mesh(_slim_box(0.0020, 0.0009, 0.0008, 0.0001), 0.0, 0.0007, 0.0015))
    mesh_dsp_key = merge_meshes([d_body, d_jwl])
    assert_ccw_outward(mesh_dsp_key, "car-pioneer-oel/mesh_dsp_key_cap")

    # Exact 4:1 (96 x 24 mm) OEL display quad & gently cambered anti-reflective smoked glass (odd segs_x=17!)
    mesh_oel = make_display_quad(0.096, 0.024, 0.0)
    assert_ccw_outward(mesh_oel, "car-pioneer-oel/mesh_oel")
    mesh_glass = remap_glass_safe_uv(_make_curved_smoked_glass(0.098, 0.025, camber_z=0.0014, segs_x=17))
    assert_ccw_outward(mesh_glass, "car-pioneer-oel/mesh_glass")

    verify_uv_and_tilt_hygiene(
        "car-pioneer-oel",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_halo_emitter", cyan_collar, True),
            ("knob_body", knob_body, False),
            ("knob_pip", knob_pip, True),
            ("p_body", p_body, False),
            ("p_jwl", p_jwl, True),
            ("d_body", d_body, False),
            ("d_jwl", d_jwl, True),
            ("mesh_smoked_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_oel, 0.0, -0.0015, 0.0114),
        pre_tilt_glass=translate_mesh(mesh_glass, 0.0, -0.0015, 0.0144),
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_halo_emitter", cyan_collar, 1),
        GlbMeshSpec("mesh_knob_cap", mesh_knob, 1),
        GlbMeshSpec("mesh_preset_key_cap", mesh_preset, 1),
        GlbMeshSpec("mesh_dsp_key_cap", mesh_dsp_key, 1),
        GlbMeshSpec("mesh_oel_display", mesh_oel, 2),
        GlbMeshSpec("mesh_smoked_glass", mesh_glass, 3),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Halo_Ring_Emitter", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_OEL", 5, (0.0, -0.0015, 0.0114)),
        GlbNodeSpec("Glass_Front_Pane", 6, (0.0, -0.0015, 0.0144)),
        GlbNodeSpec("Knob_Volume", 2, (-0.0725, 0.0025, 0.0182)),
        GlbNodeSpec("Button_Dbfb", 4, (0.0600, 0.0075, 0.0158)),
        GlbNodeSpec("Button_Surround", 4, (0.0600, -0.0095, 0.0158)),
        *[GlbNodeSpec(f"Button_Memory_{i + 1}", 3, (px, -0.0198, 0.0158)) for i, px in enumerate(PRESET_XS)],
    ]

    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"car-pioneer-oel instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "car-pioneer-oel.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] car-pioneer-oel.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_car_pioneer_oel()
