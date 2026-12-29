"""Standalone 3D CAD forge script for the 1989 Alpine 7909J + 3347 Twin-DIN Competition Stack.

Dimensions: 180 x 100 mm stacked dual-1-DIN pod on studio slate bench:
  - Upper bay (7909J Pull-Out Reference CD Tuner): fold-down brushed matte-black pull-out
    theft-deterrent U-bar carry handle framing the fascia, 6 translucent emerald-green (#1ee878)
    concave Alpine Chiclet preset buttons, left rotary volume/balance encoder, top CD slot,
    and crisp emerald numerical track/frequency window (UV v in [0.02..0.23]).
  - Lower bay (Alpine 3347 11-Band Spectrum Analyzer / Sound Field Controller): matching dark-
    anodized chassis, wide panoramic smoked-glass 11-band RTA + Sound Field curve window
    (UV v in [0.27..0.97]), flanked on the right by emerald-backlit BBE, S.F.C., and MEMORY/FLAT
    Chiclet keys wired to DspCommandHandle.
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
    merge_meshes,
    offset_scale_uv,
    remap_glass_safe_uv,
    remap_planar_uv_xy,
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise
from cad_lib.uv_linter import verify_uv_and_tilt_hygiene

CHICLET_XS = [-0.0365, -0.0160, 0.0045, 0.0250, 0.0455, 0.0660]
LOWER_FN_KEYS = [
    ("Button_Bbe", -0.0105),
    ("Button_Sfc", -0.0255),
    ("Button_Flat", -0.0405),
]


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
    return offset_scale_uv(_normalize_uv(m), 0.44, 0.31, 0.02, 0.53)


def _uv_slate(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.44, 0.31, 0.53, 0.53)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.08, 0.05, 0.02, 0.90)


def _uv_handle(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.50, 0.90)


def _uv_anodized_trim(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.66, 0.90)


def _uv_slot_dark(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.82, 0.90)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.00025) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _make_concave_chiclet(w: float, h: float, d: float, dimple_depth: float = 0.00095) -> MeshData:
    """Closed CCW-outward soft-touch Alpine Chiclet cushion with a concave elliptical thumb dimple."""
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
    sx = uu * 2.0 - 1.0
    sy = vv * 2.0 - 1.0
    r2 = sx * sx * 0.90 + sy * sy * 1.05
    rim_drop = np.clip((np.maximum(np.abs(sx), np.abs(sy)) - 0.72) / 0.28, 0.0, 1.0) ** 2 * 0.00048
    dimple = dimple_depth * np.exp(-r2 * 2.8)
    z_front = hd - rim_drop - dimple

    pf = np.stack([sx * hw, sy * hh, z_front], axis=-1)
    add_grid(pf, np.stack([uu, 1.0 - vv], axis=-1), flip=False)

    pb = np.stack([sx * hw, sy * hh, np.full_like(z_front, -hd)], axis=-1)
    add_grid(pb, np.stack([uu, 1.0 - vv], axis=-1), flip=True)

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

    add_strip(pf[0, :, 0], pf[0, :, 1], pf[0, :, 2], np.array([0.0, -1.0, 0.0], dtype=np.float32))
    add_strip(pf[-1, :, 0], pf[-1, :, 1], pf[-1, :, 2], np.array([0.0, 1.0, 0.0], dtype=np.float32))
    add_strip(pf[:, 0, 0], pf[:, 0, 1], pf[:, 0, 2], np.array([-1.0, 0.0, 0.0], dtype=np.float32))
    add_strip(pf[:, -1, 0], pf[:, -1, 1], pf[:, -1, 2], np.array([1.0, 0.0, 0.0], dtype=np.float32))

    pos = np.concatenate(positions_all, axis=0).astype(np.float32)
    uv = np.concatenate(uvs_all, axis=0).astype(np.float32)
    idx = np.concatenate(indices_all, axis=0).astype(np.uint32)
    nrm, tan = compute_weighted_normals_and_tangents(pos, uv, idx)
    return MeshData(pos, nrm, tan, uv, idx)


def _assert_no_collider_overlap(meshes: list[GlbMeshSpec], nodes: list[GlbNodeSpec], label: str) -> None:
    prefixes = ("Knob_", "Button_", "Fader_", "Touch_")
    aabbs: list[tuple[str, np.ndarray, np.ndarray]] = []
    for n in nodes:
        if not n.name.startswith(prefixes):
            continue
        pos = meshes[n.mesh_index].mesh.positions * np.array(n.scale, dtype=np.float32) + np.array(n.translation, dtype=np.float32)
        aabbs.append((n.name, pos.min(axis=0) - 0.004, pos.max(axis=0) + 0.004))
    for i in range(len(aabbs)):
        na, mina, maxa = aabbs[i]
        for j in range(i + 1, len(aabbs)):
            nb, minb, maxb = aabbs[j]
            if np.all(mina < maxb) and np.all(maxa > minb):
                raise ValueError(f"{label}: 3D collider AABB overlap between {na} and {nb}")


def _bake_emerald_chiclet_tex(size: int = 128) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    r_d = np.sqrt((uu - 0.5) ** 2 + (vv - 0.5) ** 2)
    core = np.clip(1.0 - r_d * 1.65, 0.0, 1.0)
    r = 0.06 + 0.14 * core
    g = 0.62 + 0.36 * core
    b = 0.24 + 0.28 * core
    rough = np.clip(0.32 - 0.08 * core, 0.20, 0.40)
    metal = np.full_like(uu, 0.04)
    ao = 0.86 + 0.14 * core
    h = np.exp(-r_d * r_d * 8.0) * -0.45
    nx, ny = _height_to_normal_rg(h, 0.9)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _bake_7909_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    u_din = (uu - 0.012) / 0.976
    v_din = (vv - 0.012) / 0.464
    wx = u_din * 0.180 - 0.090
    wy = 0.050 - v_din * 0.100

    extrude = 0.58 * _value_noise(uu, vv, 8, 512, 7909) + 0.42 * _value_noise(uu, vv, 28, 512, 7919)
    micro = _value_noise(uu, vv, 160, 160, 7927)
    base_l = 0.072 + (extrude - 0.5) * 0.022 + (micro - 0.5) * 0.008
    r = base_l * 0.97
    g = base_l * 1.00
    b = base_l * 1.04
    rough = np.clip(0.42 + (extrude - 0.5) * 0.08, 0.32, 0.54)
    metal = np.full_like(uu, 0.82)
    ao = 0.92 + 0.08 * micro

    # Center bay seam AO shadow between 7909J & 3347
    in_seam = (np.abs(wy) < 0.0022) & (vv < 0.49)
    r = np.where(in_seam, 0.012, r)
    g = np.where(in_seam, 0.014, g)
    b = np.where(in_seam, 0.015, b)
    ao = np.where(in_seam, 0.24, ao)

    # Display window cavity darkening
    in_up = (wx > -0.030) & (wx < 0.046) & (wy > 0.0195) & (wy < 0.0335) & (vv < 0.49)
    in_lo = (wx > -0.073) & (wx < 0.041) & (wy > -0.0375) & (wy < -0.0125) & (vv < 0.49)
    in_cd = (np.abs(wx - 0.018) < 0.060) & (np.abs(wy - 0.0425) < 0.0022) & (vv < 0.49)
    r = np.where(in_up | in_lo | in_cd, 0.010, r)
    g = np.where(in_up | in_lo | in_cd, 0.014, g)
    b = np.where(in_up | in_lo | in_cd, 0.012, b)
    ao = np.where(in_up | in_lo | in_cd, 0.22, ao)

    # Chiclet socket recesses
    for cx in CHICLET_XS:
        sk = _rounded_rect_sdf(wx, wy, cx, 0.0108, 0.0044, 0.0031, 0.0008) < 0.0
        ao = np.where(sk & (vv < 0.49), 0.36, ao)
    for _, ky in LOWER_FN_KEYS:
        sk = _rounded_rect_sdf(wx, wy, 0.068, ky, 0.0044, 0.0030, 0.0008) < 0.0
        ao = np.where(sk & (vv < 0.49), 0.36, ao)

    # Bottom-left island: dark textured 2-DIN leatherette console pod
    is_leather = (uu >= 0.012) & (uu <= 0.475) & (vv >= 0.515) & (vv <= 0.865)
    pebble = 0.52 * _value_noise(uu, vv, 96, 96, 7933) + 0.30 * _value_noise(uu, vv, 192, 192, 7937) + 0.18 * micro
    lv = 0.046 + (pebble - 0.5) * 0.020
    r = np.where(is_leather, lv * 0.96, r)
    g = np.where(is_leather, lv * 0.98, g)
    b = np.where(is_leather, lv * 1.04, b)
    rough = np.where(is_leather, np.clip(0.74 + (pebble - 0.5) * 0.14, 0.58, 0.90), rough)
    metal = np.where(is_leather, 0.04, metal)
    ao = np.where(is_leather, 0.84 + 0.16 * pebble, ao)

    # Bottom-right island: dark studio slate bench
    is_slate = (uu >= 0.515) & (uu <= 0.985) & (vv >= 0.515) & (vv <= 0.865)
    slate_fbm = 0.55 * _value_noise(uu, vv, 24, 24, 7949) + 0.30 * _value_noise(uu, vv, 64, 64, 7951) + 0.15 * micro
    sv = 0.056 + (slate_fbm - 0.5) * 0.015
    r = np.where(is_slate, sv * 0.94, r)
    g = np.where(is_slate, sv * 0.99, g)
    b = np.where(is_slate, sv * 1.07, b)
    rough = np.where(is_slate, np.clip(0.86 + (slate_fbm - 0.5) * 0.08, 0.78, 0.96), rough)
    metal = np.where(is_slate, 0.05, metal)
    ao = np.where(is_slate, 0.88 + 0.12 * slate_fbm, ao)

    # Auxiliary swatch strip vv in [0.89..0.96] (>= 8px away from 1.0 wrap edge)
    is_aux = (vv >= 0.89) & (vv <= 0.965)
    r = np.where(is_aux, 0.08, r)
    g = np.where(is_aux, 0.085, g)
    b = np.where(is_aux, 0.09, b)
    rough = np.where(is_aux, 0.36, rough)
    metal = np.where(is_aux, 0.84, metal)
    ao = np.where(is_aux, 1.0, ao)

    # Emerald active LED jewel swatch u in [0.012..0.115]
    in_jwl = is_aux & (uu >= 0.012) & (uu < 0.115)
    r = np.where(in_jwl, 0.12, r)
    g = np.where(in_jwl, 0.94, g)
    b = np.where(in_jwl, 0.48, b)
    rough = np.where(in_jwl, 0.10, rough)
    metal = np.where(in_jwl, 0.05, metal)

    # Brushed matte-black pull-out carry handle swatch u in [0.48..0.62]
    in_hdl = is_aux & (uu >= 0.48) & (uu < 0.62)
    r = np.where(in_hdl, 0.14 + (extrude - 0.5) * 0.03, r)
    g = np.where(in_hdl, 0.145 + (extrude - 0.5) * 0.03, g)
    b = np.where(in_hdl, 0.155 + (extrude - 0.5) * 0.03, b)
    rough = np.where(in_hdl, 0.34, rough)
    metal = np.where(in_hdl, 0.88, metal)

    # Anodized gunmetal bezel trim swatch u in [0.64..0.78]
    in_trm = is_aux & (uu >= 0.64) & (uu < 0.78)
    r = np.where(in_trm, 0.28 + (extrude - 0.5) * 0.04, r)
    g = np.where(in_trm, 0.30 + (extrude - 0.5) * 0.04, g)
    b = np.where(in_trm, 0.32 + (extrude - 0.5) * 0.04, b)
    rough = np.where(in_trm, 0.30, rough)
    metal = np.where(in_trm, 0.92, metal)

    # Deep matte CD slot cavity swatch u in [0.80..0.96]
    in_slt = is_aux & (uu >= 0.80) & (uu <= 0.96)
    r = np.where(in_slt, 0.015, r)
    g = np.where(in_slt, 0.016, g)
    b = np.where(in_slt, 0.018, b)
    rough = np.where(in_slt, 0.88, rough)
    metal = np.where(in_slt, 0.10, metal)

    h_all = np.where(is_leather, pebble * 0.82, np.where(is_slate, slate_fbm * 0.28, extrude * 0.65 + micro * 0.35))

    ar_img = Image.fromarray(_pack_rgba8(r, g, b, rough), mode="RGBA")
    draw = ImageDraw.Draw(ar_img)

    def wx_to_px(x_m: float) -> float:
        return (0.012 + ((x_m + 0.090) / 0.180) * 0.976) * size

    def wy_to_py(y_m: float) -> float:
        return (0.012 + ((0.050 - y_m) / 0.100) * 0.464) * size

    def draw_centered(text: str, cx_m: float, cy_m: float, font: ImageFont.ImageFont, fill: tuple[int, int, int, int]) -> None:
        bb = font.getbbox(text)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        draw.text((wx_to_px(cx_m) - tw * 0.5 - bb[0], wy_to_py(cy_m) - th * 0.5 - bb[1]), text, fill=fill, font=font)

    f_brand = _load_font(17)
    f_sub = _load_font(13)
    f_tiny = _load_font(11)
    white_ink = (228, 236, 232, 110)
    emerald_ink = (46, 238, 134, 115)

    # Upper 7909J branding (>= 9 mm clear of right DIN edge, >= 7 mm clear of display bezel & Chiclets)
    draw_centered("ALPINE", 0.0675, 0.0305, f_brand, white_ink)
    draw_centered("7909J", 0.0675, 0.0238, f_sub, emerald_ink)
    # Lower 3347 header (>= 6 mm clear of bay seam & panoramic VFD bezel)
    draw_centered("ALPINE  3347  11-BAND SPECTRUM ANALYZER", -0.016, -0.0070, f_tiny, white_ink)
    # Lower right function legends (>= 10 mm clear of display & keys)
    draw_centered("BBE", 0.0535, -0.0105, f_tiny, emerald_ink)
    draw_centered("S.F.C.", 0.0535, -0.0255, f_tiny, emerald_ink)
    draw_centered("MEM", 0.0535, -0.0405, f_tiny, white_ink)

    buf = io.BytesIO()
    ar_img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.46)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_car_alpine_7909() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_7909_atlas(1024)
    chic_ar, chic_nm = _bake_emerald_chiclet_tex(128)
    disp_ar = _utility_png(0.015, 0.045, 0.028, 0.20, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.05, 0.03, 0.24, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_alpine_7909_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec(
            "mat_alpine_emerald_chiclet",
            chic_ar,
            chic_nm,
            (1.0, 1.0, 1.0, 1.0),
            0.04,
            0.28,
            (0.04, 0.90, 0.22),
        ),
        GlbMaterialSpec("mat_display_vfd", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.18, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_smoked_glass", glass_ar, glass_nm, (0.03, 0.09, 0.06, 0.24), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # Studio slate bench & stacked dual-1-DIN leather console pod
    bench = _uv_slate(translate_mesh(make_chamfered_box(0.350, 0.014, 0.260, top_front_chamfer=0.0028, bevel=0.0014, segments=2), 0.0, -0.074, -0.046))
    pod_main = _uv_leather(translate_mesh(make_chamfered_box(0.266, 0.134, 0.156, top_front_chamfer=0.012, bevel=0.003, segments=2), 0.0, 0.0, -0.076))
    pod_brow = _uv_leather(translate_mesh(make_chamfered_box(0.266, 0.014, 0.040, top_front_chamfer=0.0045, bevel=0.002, segments=2), 0.0, 0.061, 0.002))
    pod_lip = _uv_leather(translate_mesh(make_chamfered_box(0.266, 0.016, 0.034, top_front_chamfer=0.003, bevel=0.0016, segments=2), 0.0, -0.060, 0.002))
    pod_cheek_l = _uv_leather(translate_mesh(make_battered_slab(0.040, 0.036, 0.126, 0.038, x_batter_top=-0.002, bevel=0.0022, segments=2), -0.111, 0.0, 0.001))
    pod_cheek_r = _uv_leather(translate_mesh(make_battered_slab(0.040, 0.036, 0.126, 0.038, x_batter_top=0.002, bevel=0.0022, segments=2), 0.111, 0.0, 0.001))
    pod_collar = _uv_slate(translate_mesh(_slim_box(0.188, 0.106, 0.008, 0.0010), 0.0, 0.0, 0.0055))

    def _din_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -0.090, 0.090, -0.050, 0.050), 0.976, 0.464, 0.012, 0.012)

    # Stacked dual-1-DIN bays separated by recessed shadow seam at y=0
    bay_up = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.0488, 0.010, top_front_chamfer=0.0012, bevel=0.0005, segments=2), 0.0, 0.0256, 0.0052))
    bay_lo = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.0488, 0.010, top_front_chamfer=0.0012, bevel=0.0005, segments=2), 0.0, -0.0256, 0.0052))

    # Raised faceplate surrounds leaving open recessed cavities for upper/lower displays
    up_t = _din_uv(translate_mesh(_slim_box(0.180, 0.0170, 0.0042, 0.00018), 0.0, 0.0415, 0.0123))
    up_b = _din_uv(translate_mesh(_slim_box(0.180, 0.0188, 0.0042, 0.00018), 0.0, 0.0106, 0.0123))
    up_l = _din_uv(translate_mesh(_slim_box(0.061, 0.0130, 0.0042, 0.00015), -0.0595, 0.0265, 0.0123))
    up_r = _din_uv(translate_mesh(_slim_box(0.045, 0.0130, 0.0042, 0.00015), 0.0675, 0.0265, 0.0123))

    lo_t = _din_uv(translate_mesh(_slim_box(0.180, 0.0118, 0.0042, 0.00018), 0.0, -0.0071, 0.0123))
    lo_b = _din_uv(translate_mesh(_slim_box(0.180, 0.0130, 0.0042, 0.00018), 0.0, -0.0435, 0.0123))
    lo_l = _din_uv(translate_mesh(_slim_box(0.018, 0.0240, 0.0042, 0.00015), -0.081, -0.0250, 0.0123))
    lo_r = _din_uv(translate_mesh(_slim_box(0.050, 0.0240, 0.0042, 0.00015), 0.065, -0.0250, 0.0123))

    # Top CD loading slot frame & dark recess on 7909J
    cd_lip = _uv_anodized_trim(translate_mesh(_slim_box(0.122, 0.0048, 0.0014, 0.0002), 0.018, 0.0425, 0.0143))
    cd_slot = _uv_slot_dark(translate_mesh(_slim_box(0.118, 0.0026, 0.0018, 0.00015), 0.018, 0.0425, 0.0145))

    # Signature fold-down brushed matte-black pull-out theft-deterrent U-bar carry handle
    hdl_bar = _uv_handle(translate_mesh(make_chamfered_box(0.181, 0.0028, 0.0038, top_front_chamfer=0.0006, bevel=0.00045, segments=2), 0.0, 0.0018, 0.0185))
    hdl_arm_l = _uv_handle(translate_mesh(make_chamfered_box(0.0034, 0.0168, 0.0046, top_front_chamfer=0.0005, bevel=0.0004, segments=1), -0.0888, 0.0088, 0.0182))
    hdl_arm_r = _uv_handle(translate_mesh(make_chamfered_box(0.0034, 0.0168, 0.0046, top_front_chamfer=0.0005, bevel=0.0004, segments=1), 0.0888, 0.0088, 0.0182))
    hdl_piv_l = _uv_anodized_trim(translate_mesh(_slim_box(0.0048, 0.0068, 0.0074, 0.0004), -0.0885, 0.0160, 0.0156))
    hdl_piv_r = _uv_anodized_trim(translate_mesh(_slim_box(0.0048, 0.0068, 0.0074, 0.0004), 0.0885, 0.0160, 0.0156))
    hdl_grip = _uv_anodized_trim(translate_mesh(_slim_box(0.056, 0.0032, 0.0016, 0.0003), 0.0, 0.0018, 0.0206))

    # Crisp inner anodized display bezels
    up_bz_t = _uv_anodized_trim(translate_mesh(_slim_box(0.077, 0.0011, 0.0015, 0.00018), 0.008, 0.0332, 0.0146))
    up_bz_b = _uv_anodized_trim(translate_mesh(_slim_box(0.077, 0.0011, 0.0015, 0.00018), 0.008, 0.0198, 0.0146))
    lo_bz_t = _uv_anodized_trim(translate_mesh(_slim_box(0.115, 0.0012, 0.0016, 0.00018), -0.016, -0.0128, 0.0146))
    lo_bz_b = _uv_anodized_trim(translate_mesh(_slim_box(0.115, 0.0012, 0.0016, 0.00018), -0.016, -0.0372, 0.0146))
    lo_bz_l = _uv_anodized_trim(translate_mesh(_slim_box(0.0012, 0.0256, 0.0016, 0.00018), -0.0725, -0.0250, 0.0146))
    lo_bz_r = _uv_anodized_trim(translate_mesh(_slim_box(0.0012, 0.0256, 0.0016, 0.00018), 0.0405, -0.0250, 0.0146))

    # Stepped balance ring collar behind left rotary encoder (56-seg)
    bal_prof = [(-0.0016, 0.0102), (0.0016, 0.0102), (0.0021, 0.0091), (0.0021, 0.0080), (-0.0016, 0.0080)]
    bal_collar = _uv_anodized_trim(translate_mesh(make_lathe_solid(bal_prof, radial_segs=56), -0.069, 0.026, 0.0148))

    # Dark collar skirts around all 6 upper and 3 lower emerald Chiclets
    skirts = []
    for cx in CHICLET_XS:
        skirts.append(_uv_anodized_trim(translate_mesh(_slim_box(0.0084, 0.0058, 0.0012, 0.0002), cx, 0.0108, 0.0146)))
    for _, ky in LOWER_FN_KEYS:
        skirts.append(_uv_anodized_trim(translate_mesh(_slim_box(0.0084, 0.0056, 0.0012, 0.0002), 0.068, ky, 0.0146)))

    mesh_chassis = merge_meshes([
        bench, pod_main, pod_brow, pod_lip, pod_cheek_l, pod_cheek_r, pod_collar,
        bay_up, bay_lo, up_t, up_b, up_l, up_r, lo_t, lo_b, lo_l, lo_r,
        cd_lip, cd_slot, hdl_bar, hdl_arm_l, hdl_arm_r, hdl_piv_l, hdl_piv_r, hdl_grip,
        up_bz_t, up_bz_b, lo_bz_t, lo_bz_b, lo_bz_l, lo_bz_r, bal_collar, *skirts,
    ])
    assert_ccw_outward(mesh_chassis, "car-alpine-7909/mesh_chassis")

    # Left knurled rotary volume/balance knob (56-seg + 0.4 mm crown chamfer) with emerald pointer pip
    kv_prof = [(-0.0040, 0.0076), (0.0036, 0.0076), (0.0046, 0.0072), (0.0050, 0.0068), (0.0050, 0.0052), (0.0045, 0.0018), (0.0047, 0.0)]
    kv_body = _uv_handle(make_lathe_solid(kv_prof, radial_segs=56, knurl_amp=0.00018, knurl_r_range=(0, 1)))
    kv_pip = _uv_jewel(translate_mesh(_slim_box(0.0012, 0.0024, 0.0010, 0.0001), 0.0, 0.0040, 0.0050))
    mesh_knob_vol = merge_meshes([kv_body, kv_pip])
    assert_ccw_outward(mesh_knob_vol, "car-alpine-7909/mesh_knob_vol_cap")

    # Concave translucent emerald-green Alpine Chiclet buttons
    mesh_chiclet = _make_concave_chiclet(0.0068, 0.0044, 0.0036, dimple_depth=0.00095)
    assert_ccw_outward(mesh_chiclet, "car-alpine-7909/mesh_emerald_chiclet_cap")

    # Dual display quads padded away from U/V wrap boundaries (share 1024x384 compute texture)
    mesh_up_disp = offset_scale_uv(make_display_quad(0.074, 0.013, 0.0), 0.976, 0.21, 0.012, 0.02)
    mesh_lo_disp = offset_scale_uv(make_display_quad(0.112, 0.024, 0.0), 0.976, 0.70, 0.012, 0.27)
    assert_ccw_outward(mesh_up_disp, "car-alpine-7909/mesh_up_disp")
    assert_ccw_outward(mesh_lo_disp, "car-alpine-7909/mesh_lo_disp")

    mesh_glass_up = remap_glass_safe_uv(make_display_quad(0.075, 0.0134, 0.0))
    mesh_glass_lo = remap_glass_safe_uv(make_display_quad(0.113, 0.0244, 0.0))
    assert_ccw_outward(mesh_glass_up, "car-alpine-7909/mesh_upper_glass")
    assert_ccw_outward(mesh_glass_lo, "car-alpine-7909/mesh_lower_glass")

    verify_uv_and_tilt_hygiene(
        "car-alpine-7909-upper",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("kv_body", kv_body, False),
            ("kv_pip", kv_pip, True),
            ("mesh_upper_glass", mesh_glass_up, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_up_disp, 0.008, 0.0265, 0.0116),
        pre_tilt_glass=translate_mesh(mesh_glass_up, 0.008, 0.0265, 0.0144),
    )
    verify_uv_and_tilt_hygiene(
        "car-alpine-7909-lower",
        [("mesh_lower_glass", mesh_glass_lo, False)],
        pre_tilt_screen=translate_mesh(mesh_lo_disp, -0.016, -0.0250, 0.0116),
        pre_tilt_glass=translate_mesh(mesh_glass_lo, -0.016, -0.0250, 0.0144),
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_knob_vol_cap", mesh_knob_vol, 0),
        GlbMeshSpec("mesh_emerald_chiclet_cap", mesh_chiclet, 1),
        GlbMeshSpec("mesh_upper_7909", mesh_up_disp, 2),
        GlbMeshSpec("mesh_lower_3347", mesh_lo_disp, 2),
        GlbMeshSpec("mesh_upper_glass", mesh_glass_up, 3),
        GlbMeshSpec("mesh_lower_glass", mesh_glass_lo, 3),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Upper_7909", 3, (0.008, 0.0265, 0.0116)),
        GlbNodeSpec("Display_Lower_3347", 4, (-0.016, -0.0250, 0.0116)),
        GlbNodeSpec("Glass_Upper_Pane", 5, (0.008, 0.0265, 0.0144)),
        GlbNodeSpec("Glass_Lower_Pane", 6, (-0.016, -0.0250, 0.0144)),
        GlbNodeSpec("Knob_Volume", 1, (-0.069, 0.0260, 0.0185)),
    ]
    for i, cx in enumerate(CHICLET_XS):
        nodes.append(GlbNodeSpec(f"Button_Chiclet_{i + 1}", 2, (cx, 0.0108, 0.0166)))
    for name, ky in LOWER_FN_KEYS:
        nodes.append(GlbNodeSpec(name, 2, (0.068, ky, 0.0166)))

    _assert_no_collider_overlap(meshes, nodes, "car-alpine-7909")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"car-alpine-7909 instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "car-alpine-7909.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] car-alpine-7909.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_car_alpine_7909()
