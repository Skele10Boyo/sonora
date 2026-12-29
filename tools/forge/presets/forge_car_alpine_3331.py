"""Standalone 3D CAD forge script for the Alpine 3331 11-Band Emerald Chiclet Graphic EQ & RTA.

Dimensions: 180 x 50 mm late-1980s extruded matte-black aluminum 1-DIN faceplate seated in a
bespoke angular dark leather-grain dashboard console pod on the studio slate bench.
Features Alpine's signature row of 6 translucent soft-touch concave Chiclet buttons glowing
internally in Alpine emerald green (#1ee878), left power/defeat rockers, and a wide recessed
11-band spectrum window (1024x256).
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


def _uv_titanium(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.05, 0.16, 0.90)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.00035) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _make_concave_chiclet(w: float, h: float, d: float, dimple_depth: float = 0.0009) -> MeshData:
    """Closed CCW-outward soft-touch Alpine Chiclet cushion with a 3D concave elliptical thumb dimple."""
    hw, hh, hd = w * 0.5, h * 0.5, d * 0.5
    nx, ny = 8, 6
    positions_all: list[np.ndarray] = []
    uvs_all: list[np.ndarray] = []
    indices_all: list[np.ndarray] = []
    base = 0

    def add_grid(p_grid: np.ndarray, uv_grid: np.ndarray, flip: bool = False) -> None:
        nonlocal base
        nv, nu, _ = p_grid.shape
        positions_all.append(p_grid.reshape(-1, 3))
        uvs_all.append(uv_grid.reshape(-1, 2))
        tris = []
        for iy in range(nv - 1):
            for ix in range(nu - 1):
                i0 = base + iy * nu + ix
                i1 = i0 + 1
                i2 = i0 + nu
                i3 = i2 + 1
                if not flip:
                    tris.extend([i0, i1, i3, i0, i3, i2])
                else:
                    tris.extend([i0, i3, i1, i0, i2, i3])
        indices_all.append(np.array(tris, dtype=np.uint32))
        base += nv * nu

    us = np.linspace(0.0, 1.0, nx + 1, dtype=np.float32)
    vs = np.linspace(0.0, 1.0, ny + 1, dtype=np.float32)
    uu, vv = np.meshgrid(us, vs)
    sx = (uu * 2.0 - 1.0)
    sy = (vv * 2.0 - 1.0)
    # Rounded cushion rim drop + smooth elliptical concave thumb dimple in center
    r2 = sx * sx * 0.90 + sy * sy * 1.05
    rim_drop = np.clip((np.maximum(np.abs(sx), np.abs(sy)) - 0.72) / 0.28, 0.0, 1.0) ** 2 * 0.00055
    dimple = dimple_depth * np.exp(-r2 * 2.8)
    z_front = hd - rim_drop - dimple

    # Front (+Z) face
    pf = np.stack([sx * hw, sy * hh, z_front], axis=-1)
    add_grid(pf, np.stack([uu, 1.0 - vv], axis=-1), flip=False)

    # Back (-Z) flat cap
    pb = np.stack([sx * hw, sy * hh, np.full_like(z_front, -hd)], axis=-1)
    add_grid(pb, np.stack([uu, 1.0 - vv], axis=-1), flip=True)

    # Side walls connecting front rim z_front to back -hd
    def add_strip(x_arr: np.ndarray, y_arr: np.ndarray, zf_arr: np.ndarray, out_dir: np.ndarray) -> None:
        n = len(x_arr)
        p_grid = np.zeros((2, n, 3), dtype=np.float32)
        uv_grid = np.zeros((2, n, 2), dtype=np.float32)
        t = np.linspace(0.0, 1.0, n, dtype=np.float32)
        p_grid[0, :, 0] = x_arr
        p_grid[0, :, 1] = y_arr
        p_grid[0, :, 2] = -hd
        p_grid[1, :, 0] = x_arr
        p_grid[1, :, 1] = y_arr
        p_grid[1, :, 2] = zf_arr
        uv_grid[0, :, 0] = t
        uv_grid[0, :, 1] = 0.0
        uv_grid[1, :, 0] = t
        uv_grid[1, :, 1] = 1.0
        e0 = p_grid[0, 1] - p_grid[0, 0]
        e1 = p_grid[1, 0] - p_grid[0, 0]
        flip = float(np.dot(np.cross(e0, e1), out_dir)) < 0.0
        add_grid(p_grid, uv_grid, flip=flip)

    add_strip(pf[0, :, 0], pf[0, :, 1], pf[0, :, 2], np.array([0.0, -1.0, 0.0], dtype=np.float32))  # bottom -Y
    add_strip(pf[-1, :, 0], pf[-1, :, 1], pf[-1, :, 2], np.array([0.0, 1.0, 0.0], dtype=np.float32))  # top +Y
    add_strip(pf[:, 0, 0], pf[:, 0, 1], pf[:, 0, 2], np.array([-1.0, 0.0, 0.0], dtype=np.float32))  # left -X
    add_strip(pf[:, -1, 0], pf[:, -1, 1], pf[:, -1, 2], np.array([1.0, 0.0, 0.0], dtype=np.float32))  # right +X

    pos = np.concatenate(positions_all, axis=0).astype(np.float32)
    uv = np.concatenate(uvs_all, axis=0).astype(np.float32)
    idx = np.concatenate(indices_all, axis=0).astype(np.uint32)
    nrm, tan = compute_weighted_normals_and_tangents(pos, uv, idx)
    return MeshData(pos, nrm, tan, uv, idx)


def _bake_emerald_chiclet_tex(size: int = 128) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    dx = (uu - 0.5) * 2.0
    dy = (vv - 0.5) * 2.0
    dist = np.sqrt(dx * dx * 0.85 + dy * dy * 1.15)
    core_glow = np.exp(-dist * dist * 2.4)
    edge_dark = np.clip((dist - 0.78) / 0.30, 0.0, 1.0)
    # Translucent Alpine emerald #1ee878 with rich green saturation & deeper skirt contrast
    r = (0.04 + 0.09 * core_glow) * (1.0 - 0.62 * edge_dark)
    g = (0.90 + 0.10 * core_glow) * (1.0 - 0.52 * edge_dark)
    b = (0.20 + 0.08 * core_glow) * (1.0 - 0.65 * edge_dark)
    rough = np.clip(0.24 + 0.22 * core_glow, 0.18, 0.50)
    h = -0.55 * core_glow
    nx, ny = _height_to_normal_rg(h, 0.40)
    metal = np.full_like(uu, 0.05)
    ao = 0.84 + 0.16 * (1.0 - edge_dark)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


CHICLET_XS = (-0.0375, -0.0155, 0.0065, 0.0285, 0.0505, 0.0725)


def _bake_alpine_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    u_din = (uu - 0.008) / 0.984
    v_din = (vv - 0.012) / 0.476
    wx = u_din * 0.180 - 0.090
    wy = 0.025 - v_din * 0.050

    extrude = 0.60 * _value_noise(uu, vv, 8, 512, 1511) + 0.40 * _value_noise(uu, vv, 28, 512, 1523)
    micro = _value_noise(uu, vv, 160, 160, 1531)
    h_metal = extrude * 0.72 + micro * 0.28

    # Matte black extruded aluminum (slightly higher roughness than glossy Sony anodized)
    base_l = 0.068 + (extrude - 0.5) * 0.016 + (micro - 0.5) * 0.008
    r = base_l * 0.96
    g = base_l * 1.00
    b = base_l * 1.04
    rough = np.clip(0.46 + (extrude - 0.5) * 0.10, 0.38, 0.58)
    metal = np.full_like(uu, 0.78)
    ao = 0.92 + 0.08 * micro

    # Wide 11-band spectrum window pocket x in [-0.046, +0.083], y in [-0.0035, +0.0190]
    d_vfd = _rounded_rect_sdf(wx, wy, 0.0185, 0.00775, 0.0645, 0.01125, 0.0014)
    in_vfd = (d_vfd <= 0.0) & (vv < 0.5)
    r = np.where(in_vfd, 0.012, r)
    g = np.where(in_vfd, 0.016, g)
    b = np.where(in_vfd, 0.014, b)
    ao *= np.where(d_vfd > 0.0, 0.48 + 0.52 * np.clip(d_vfd / 0.0040, 0.0, 1.0), 0.28)

    # Dark cavity shadows around the 6 emerald Chiclet slots
    for cx in CHICLET_XS:
        dc = _rounded_rect_sdf(wx, wy, cx, -0.0155, 0.0066, 0.0042, 0.0010)
        ao *= np.where(dc > 0.0, 0.56 + 0.44 * np.clip(dc / 0.0032, 0.0, 1.0), 0.28)

    # Subtle Alpine emerald pin-stripe divider below spectrum window
    pin = (np.abs(wy - (-0.0065)) < 0.00038) & (wx > -0.045) & (wx < 0.082) & (vv < 0.5)
    r = np.where(pin, 0.10, r)
    g = np.where(pin, 0.72, g)
    b = np.where(pin, 0.36, b)
    metal = np.where(pin, 0.10, metal)

    ex = np.minimum(u_din, 1.0 - u_din)
    ey = np.minimum(v_din, 1.0 - v_din)
    ao *= 0.80 + 0.20 * np.clip(np.minimum(ex, ey) / 0.04, 0.0, 1.0)

    # Bottom-left: Dark angular leather-grain dashboard console pod
    is_leather = (uu < 0.48) & (vv >= 0.50) & (vv < 0.87)
    pebble = 0.50 * _value_noise(uu, vv, 92, 92, 1543) + 0.32 * _value_noise(uu, vv, 184, 184, 1549) + 0.18 * micro
    l_val = 0.044 + (pebble - 0.5) * 0.022
    r = np.where(is_leather, l_val * 0.96, r)
    g = np.where(is_leather, l_val * 1.00, g)
    b = np.where(is_leather, l_val * 1.02, b)
    rough = np.where(is_leather, np.clip(0.74 + (pebble - 0.5) * 0.14, 0.58, 0.88), rough)
    metal = np.where(is_leather, 0.04, metal)
    ao = np.where(is_leather, 0.84 + 0.16 * pebble, ao)

    # Bottom-right: Studio slate bench
    is_slate = (uu >= 0.48) & (vv >= 0.50) & (vv < 0.87)
    slate_fbm = 0.55 * _value_noise(uu, vv, 24, 24, 1553) + 0.30 * _value_noise(uu, vv, 64, 64, 1559) + 0.15 * micro
    s_val = 0.056 + (slate_fbm - 0.5) * 0.015
    r = np.where(is_slate, s_val * 0.94, r)
    g = np.where(is_slate, s_val * 0.99, g)
    b = np.where(is_slate, s_val * 1.08, b)
    rough = np.where(is_slate, np.clip(0.86 + (slate_fbm - 0.5) * 0.08, 0.78, 0.96), rough)
    metal = np.where(is_slate, 0.05, metal)
    ao = np.where(is_slate, 0.88 + 0.12 * slate_fbm, ao)

    h_all = np.where(is_leather, pebble * 0.80, np.where(is_slate, slate_fbm * 0.28, h_metal))

    is_aux_bg = vv >= 0.87
    r = np.where(is_aux_bg, 0.05, r)
    g = np.where(is_aux_bg, 0.05, g)
    b = np.where(is_aux_bg, 0.05, b)
    rough = np.where(is_aux_bg, 0.55, rough)
    metal = np.where(is_aux_bg, 0.08, metal)
    ao = np.where(is_aux_bg, 1.0, ao)

    # Mip-padded auxiliary islands strictly inside vv in [0.89..0.96]
    jewel_isl = (uu >= 0.01) & (uu < 0.11) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(jewel_isl, 0.12, r)
    g = np.where(jewel_isl, 0.91, g)
    b = np.where(jewel_isl, 0.47, b)
    rough = np.where(jewel_isl, 0.08, rough)
    metal = np.where(jewel_isl, 0.0, metal)
    ao = np.where(jewel_isl, 1.0, ao)

    tit_isl = (uu >= 0.15) & (uu < 0.27) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(tit_isl, 0.36 + (extrude - 0.5) * 0.05, r)
    g = np.where(tit_isl, 0.38 + (extrude - 0.5) * 0.05, g)
    b = np.where(tit_isl, 0.40 + (extrude - 0.5) * 0.05, b)
    rough = np.where(tit_isl, 0.34, rough)
    metal = np.where(tit_isl, 0.90, metal)
    ao = np.where(tit_isl, 0.95, ao)

    ar_arr = _pack_rgba8(r, g, b, rough)
    img = Image.fromarray(ar_arr, mode="RGBA")
    draw = ImageDraw.Draw(img)

    def wx_to_px(x_m: float) -> float:
        return (0.008 + ((x_m + 0.090) / 0.180) * 0.984) * size

    def wy_to_py(y_m: float) -> float:
        return (0.012 + ((0.025 - y_m) / 0.050) * 0.476) * size

    def draw_centered(text: str, cx_m: float, cy_m: float, font: ImageFont.ImageFont, fill: tuple[int, int, int, int]) -> None:
        bb = font.getbbox(text)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        draw.text((wx_to_px(cx_m) - tw * 0.5 - bb[0], wy_to_py(cy_m) - th * 0.5 - bb[1]), text, fill=fill, font=font)

    f_brand = _load_font(18)
    f_model = _load_font(14)
    f_tiny = _load_font(10)
    white_ink = (224, 232, 226, 98)
    emerald_ink = (56, 236, 134, 100)

    # Top-left Alpine wordmark strictly inside x in [-0.083..-0.053], y in [+0.010..+0.019]
    draw_centered("ALPINE", -0.068, 0.0168, f_brand, white_ink)
    draw_centered("3331", -0.068, 0.0112, f_model, emerald_ink)
    # Left rocker legends >= 5.5 mm clear of DIN bottom (-0.025) & rockers (-0.0086)
    draw_centered("PWR", -0.077, -0.0165, f_tiny, white_ink)
    draw_centered("DFT", -0.061, -0.0165, f_tiny, emerald_ink)

    buf = io.BytesIO()
    img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.50)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_car_alpine_3331() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_alpine_atlas(1024)
    chic_ar, chic_nm = _bake_emerald_chiclet_tex(128)
    disp_ar = _utility_png(0.02, 0.06, 0.04, 0.22, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.04, 0.03, 0.24, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_alpine_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_alpine_rocker", atlas_ar, atlas_nm, (0.86, 0.88, 0.90, 1.0), 0.72, 0.42),
        GlbMaterialSpec(
            "mat_alpine_emerald_chiclet",
            chic_ar,
            chic_nm,
            (1.0, 1.0, 1.0, 1.0),
            0.04,
            0.30,
            (0.03, 0.90, 0.16),
        ),
        GlbMaterialSpec("mat_display_vfd", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.2, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_vfd_glass", glass_ar, glass_nm, (0.04, 0.10, 0.07, 0.22), 0.0, 0.04, (0.0, 0.0, 0.0), "BLEND"),
    ]

    bench = _uv_slate(translate_mesh(make_chamfered_box(0.334, 0.014, 0.244, top_front_chamfer=0.0028, bevel=0.0014, segments=2), 0.0, -0.050, -0.042))

    # Sculpted angular late-1980s dashboard pod (flush silhouette)
    pod_main = _uv_leather(translate_mesh(make_chamfered_box(0.256, 0.086, 0.150, top_front_chamfer=0.014, bevel=0.0025, segments=2), 0.0, -0.002, -0.073))
    pod_brow = _uv_leather(translate_mesh(make_chamfered_box(0.256, 0.011, 0.038, top_front_chamfer=0.004, bevel=0.0018, segments=2), 0.0, 0.036, 0.002))
    pod_lip = _uv_leather(translate_mesh(make_chamfered_box(0.256, 0.014, 0.032, top_front_chamfer=0.0028, bevel=0.0015, segments=2), 0.0, -0.036, 0.002))
    pod_cheek_l = _uv_leather(translate_mesh(make_battered_slab(0.037, 0.033, 0.080, 0.036, x_batter_top=-0.002, bevel=0.002, segments=2), -0.1095, -0.002, 0.001))
    pod_cheek_r = _uv_leather(translate_mesh(make_battered_slab(0.037, 0.033, 0.080, 0.036, x_batter_top=0.002, bevel=0.002, segments=2), 0.1095, -0.002, 0.001))
    pod_collar = _uv_slate(translate_mesh(_slim_box(0.186, 0.056, 0.008, 0.0008), 0.0, 0.0, 0.0055))

    def _din_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -0.090, 0.090, -0.025, 0.025), 0.984, 0.476, 0.008, 0.012)

    fascia_back = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.050, 0.010, top_front_chamfer=0.0012, bevel=0.0006, segments=2), 0.0, 0.0, 0.0052))
    # Left panel & recessed pocket framing x in [-0.046, +0.083], y in [-0.0035, +0.0190]
    fascia_left = _din_uv(translate_mesh(make_chamfered_box(0.044, 0.050, 0.0044, top_front_chamfer=0.0008, bevel=0.00015, segments=1), -0.068, 0.0, 0.0124))
    fascia_top = _din_uv(translate_mesh(make_chamfered_box(0.136, 0.0060, 0.0044, top_front_chamfer=0.0008, bevel=0.00015, segments=1), 0.022, 0.0220, 0.0124))
    fascia_bot = _din_uv(translate_mesh(make_chamfered_box(0.136, 0.0215, 0.0044, top_front_chamfer=0.0002, bevel=0.00015, segments=1), 0.022, -0.01425, 0.0124))
    fascia_right = _din_uv(translate_mesh(_slim_box(0.0070, 0.0225, 0.0044, 0.00012), 0.0865, 0.00775, 0.0124))

    # Crisp inner VFD bezel rails with 0.4 mm chamfer + dark recessed collar skirts framing each of the 6 emerald Chiclets
    vfd_rim = _uv_titanium(
        make_recessed_bezel_rim(0.1278, 0.0213, rim_w=0.0012, depth=0.0016, cx=0.0185, cy=0.00775, cz=0.0147, chamfer=0.0004)
    )

    chiclet_skirts = []
    for cx in CHICLET_XS:
        chiclet_skirts.append(_uv_titanium(translate_mesh(_slim_box(0.0128, 0.0080, 0.0014, 0.0003), cx, -0.0155, 0.0147)))

    mesh_chassis = merge_meshes([
        bench, pod_main, pod_brow, pod_lip, pod_cheek_l, pod_cheek_r, pod_collar,
        fascia_back, fascia_left, fascia_top, fascia_bot, fascia_right,
        vfd_rim, *chiclet_skirts,
    ])
    assert_ccw_outward(mesh_chassis, "car-alpine-3331/mesh_chassis")

    # Left tactile rockers (POWER / DEFEAT) with emerald indicator jewel
    rocker_body = _uv_titanium(_slim_box(0.0056, 0.0052, 0.0030, 0.0004))
    rocker_pip = _uv_jewel(translate_mesh(_slim_box(0.0022, 0.0010, 0.0008, 0.0001), 0.0, 0.0012, 0.0016))
    mesh_rocker = merge_meshes([rocker_body, rocker_pip])
    assert_ccw_outward(mesh_rocker, "car-alpine-3331/mesh_rocker_cap")

    # Signature translucent soft-touch concave emerald Chiclet button
    mesh_chiclet = _make_concave_chiclet(0.0108, 0.0062, 0.0038, dimple_depth=0.00115)
    assert_ccw_outward(mesh_chiclet, "car-alpine-3331/mesh_emerald_chiclet_cap")

    mesh_vfd = make_display_quad(0.123, 0.0185, 0.0)
    assert_ccw_outward(mesh_vfd, "car-alpine-3331/mesh_vfd")
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.126, 0.0205, 0.0))
    assert_ccw_outward(mesh_glass, "car-alpine-3331/mesh_glass")

    verify_uv_and_tilt_hygiene(
        "car-alpine-3331",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("rocker_body", rocker_body, False),
            ("rocker_pip", rocker_pip, True),
            ("mesh_vfd_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_vfd, 0.0185, 0.00775, 0.0114),
        pre_tilt_glass=translate_mesh(mesh_glass, 0.0185, 0.00775, 0.0142),
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_rocker_cap", mesh_rocker, 1),
        GlbMeshSpec("mesh_emerald_chiclet_cap", mesh_chiclet, 2),
        GlbMeshSpec("mesh_vfd_display", mesh_vfd, 3),
        GlbMeshSpec("mesh_vfd_glass", mesh_glass, 4),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_VFD", 3, (0.0185, 0.00775, 0.0114)),
        GlbNodeSpec("Glass_VFD_Pane", 4, (0.0185, 0.00775, 0.0142)),
        GlbNodeSpec("Button_Bypass", 1, (-0.077, -0.006, 0.0156)),
        GlbNodeSpec("Button_Flat", 1, (-0.061, -0.006, 0.0156)),
    ]
    for i, cx in enumerate(CHICLET_XS):
        nodes.append(GlbNodeSpec(f"Button_Chiclet_{i + 1}", 2, (cx, -0.0155, 0.0166)))

    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"car-alpine-3331 instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "car-alpine-3331.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] car-alpine-3331.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_car_alpine_3331()
