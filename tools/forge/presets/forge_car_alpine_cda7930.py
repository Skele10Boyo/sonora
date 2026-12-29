"""Standalone CAD forge script for Alpine CDA-7930 Competition CD Tuner & 7-Band VFD Spectrum Monitor.

Independent 1-DIN architecture:
- Mid-1990s Alpine SQ competition matte dark-slate aluminum chassis seated in a sculpted
  pebble-leather 1-DIN console pod on the studio slate bench.
- Left-side angled rotary/push volume & tone cluster.
- 6 signature translucent emerald-green (#1ee878) soft-touch Chiclet buttons along the lower rail.
- Top CD loading slot with glowing emerald edge guide light and wide central VFD window.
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
    remap_planar_uv_xy,
    translate_mesh,
)
from cad_lib import (
    clamp_non_emissive_uv,
    make_recessed_bezel_rim,
    remap_glass_safe_uv,
    verify_uv_and_tilt_hygiene,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise

# Raised VFD bezel outer rectangle (meters in DIN fascia frame)
VFD_BEZEL_RECT = (-0.0292, -0.0072, 0.0612, 0.0116)
DIN_HALF_W = 0.090
DIN_HALF_H = 0.025
CHICLET_XS = [-0.0200, -0.0035, 0.0130, 0.0295, 0.0460, 0.0625]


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
    return offset_scale_uv(_normalize_uv(m), 0.43, 0.31, 0.025, 0.53)


def _uv_slate(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.43, 0.31, 0.535, 0.53)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.075, 0.04, 0.02, 0.905)


def _uv_emerald_led(m: MeshData) -> MeshData:
    # Constant self-lit swatch u in [0.30, 0.44), v in (0.88, 0.97) painted emerald #1ee878
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.325, 0.905)


def _uv_matte_metal(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.505, 0.905)


def _uv_amber_pip(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.665, 0.905)


def _uv_dark_recess(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.04, 0.825, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.00022) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _make_soft_chiclet(w: float, h: float, d: float, nx: int = 8, ny: int = 6, dimple_depth: float = 0.00038) -> MeshData:
    hw, hh, hd = w * 0.5, h * 0.5, d * 0.5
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
    rim_drop = np.clip((np.maximum(np.abs(sx), np.abs(sy)) - 0.72) / 0.28, 0.0, 1.0) ** 2 * 0.00044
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
        pos = (
            meshes[n.mesh_index].mesh.positions * np.array(n.scale, dtype=np.float32)
            + np.array(n.translation, dtype=np.float32)
        )
        aabbs.append((n.name, pos.min(axis=0) - 0.004, pos.max(axis=0) + 0.004))
    for i in range(len(aabbs)):
        na, mina, maxa = aabbs[i]
        for j in range(i + 1, len(aabbs)):
            nb, minb, maxb = aabbs[j]
            if np.all(mina < maxb) and np.all(maxa > minb):
                raise ValueError(f"{label}: 3D collider AABB overlap between {na} and {nb}")


def _draw_silkscreen_checked(
    draw: ImageDraw.ImageDraw,
    size: int,
    text: str,
    cx_m: float,
    cy_m: float,
    font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    fill: tuple[int, int, int, int],
    bezel_rect: tuple[float, float, float, float],
    min_clearance_m: float = 0.0051,
) -> None:
    def wx_to_px(x_m: float) -> float:
        return (0.012 + ((x_m + 0.090) / 0.180) * 0.976) * size

    def wy_to_py(y_m: float) -> float:
        return (0.012 + ((0.025 - y_m) / 0.050) * 0.464) * size

    bb = font.getbbox(text)
    tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
    tw_m = (tw_px / size) * (0.180 / 0.976)
    th_m = (th_px / size) * (0.050 / 0.464)
    x0, x1 = cx_m - tw_m * 0.5, cx_m + tw_m * 0.5
    y0, y1 = cy_m - th_m * 0.5, cy_m + th_m * 0.5

    if (
        x0 + DIN_HALF_W < min_clearance_m
        or DIN_HALF_W - x1 < min_clearance_m
        or y0 + DIN_HALF_H < min_clearance_m
        or DIN_HALF_H - y1 < min_clearance_m
    ):
        raise ValueError(f"cda7930 silkscreen '{text}' too close to DIN edge: ({x0:.4f},{y0:.4f})-({x1:.4f},{y1:.4f})")

    bx0, by0, bx1, by1 = bezel_rect
    dx = max(bx0 - x1, x0 - bx1, 0.0)
    dy = max(by0 - y1, y0 - by1, 0.0)
    dist = math.hypot(dx, dy)
    if dist < min_clearance_m:
        raise ValueError(f"cda7930 silkscreen '{text}' clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm")

    draw.text(
        (wx_to_px(cx_m) - tw_px * 0.5 - bb[0], wy_to_py(cy_m) - th_px * 0.5 - bb[1]),
        text,
        fill=fill,
        font=font,
    )


def _bake_emerald_chiclet_tex(size: int = 128) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    r_d = np.sqrt((uu - 0.5) ** 2 + (vv - 0.5) ** 2)
    core = np.clip(1.0 - r_d * 1.55, 0.0, 1.0)
    # Translucent Alpine emerald-green (#1ee878) soft-touch Chiclet
    r = 0.08 + 0.08 * core
    g = 0.68 + 0.28 * core
    b = 0.34 + 0.22 * core
    rough = np.clip(0.30 - 0.08 * core, 0.20, 0.38)
    metal = np.full_like(uu, 0.04)
    ao = 0.86 + 0.14 * core
    h = np.exp(-r_d * r_d * 7.5) * -0.42
    nx, ny = _height_to_normal_rg(h, 0.85)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _bake_cda7930_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    u_din = (uu - 0.012) / 0.976
    v_din = (vv - 0.012) / 0.464
    wx = u_din * 0.180 - 0.090
    wy = 0.025 - v_din * 0.050

    extrude = 0.56 * _value_noise(uu, vv, 10, 512, 7930) + 0.44 * _value_noise(uu, vv, 36, 512, 7937)
    micro = _value_noise(uu, vv, 160, 160, 7949)

    # Matte dark-slate aluminum Alpine competition fascia
    base_l = 0.094 + (extrude - 0.5) * 0.024 + (micro - 0.5) * 0.008
    r = base_l * 0.93
    g = base_l * 0.99
    b = base_l * 1.06
    rough = np.clip(0.40 + (extrude - 0.5) * 0.08, 0.30, 0.52)
    metal = np.full_like(uu, 0.84)
    ao = 0.92 + 0.08 * micro

    # VFD window and CD slot dark cavities
    in_vfd = (wx > -0.0292) & (wx < 0.0612) & (wy > -0.0072) & (wy < 0.0116) & (vv < 0.49)
    in_cd = (wx > -0.026) & (wx < 0.066) & (np.abs(wy - 0.0196) < 0.0020) & (vv < 0.49)
    r = np.where(in_vfd | in_cd, 0.008, r)
    g = np.where(in_vfd | in_cd, 0.014, g)
    b = np.where(in_vfd | in_cd, 0.012, b)
    ao = np.where(in_vfd | in_cd, 0.20, ao)

    # Bottom-left island: dark pebble-leather console pod
    is_leather = (uu >= 0.012) & (uu <= 0.475) & (vv >= 0.515) & (vv <= 0.865)
    pebble = 0.52 * _value_noise(uu, vv, 96, 96, 7951) + 0.30 * _value_noise(uu, vv, 192, 192, 7963) + 0.18 * micro
    lv = 0.044 + (pebble - 0.5) * 0.016
    r = np.where(is_leather, lv * 0.96, r)
    g = np.where(is_leather, lv * 0.98, g)
    b = np.where(is_leather, lv * 1.03, b)
    rough = np.where(is_leather, np.clip(0.74 + (pebble - 0.5) * 0.14, 0.58, 0.88), rough)
    metal = np.where(is_leather, 0.04, metal)
    ao = np.where(is_leather, 0.84 + 0.16 * pebble, ao)

    # Bottom-right island: dark studio slate bench
    is_slate = (uu >= 0.515) & (uu <= 0.985) & (vv >= 0.515) & (vv <= 0.865)
    slate_fbm = 0.55 * _value_noise(uu, vv, 24, 24, 7993) + 0.30 * _value_noise(uu, vv, 64, 64, 7999) + 0.15 * micro
    sv = 0.054 + (slate_fbm - 0.5) * 0.014
    r = np.where(is_slate, sv * 0.94, r)
    g = np.where(is_slate, sv * 0.99, g)
    b = np.where(is_slate, sv * 1.08, b)
    rough = np.where(is_slate, np.clip(0.86 + (slate_fbm - 0.5) * 0.08, 0.78, 0.96), rough)
    metal = np.where(is_slate, 0.05, metal)
    ao = np.where(is_slate, 0.88 + 0.12 * slate_fbm, ao)

    # Auxiliary swatches strictly inside vv in [0.890..0.960]
    is_aux = (vv >= 0.890) & (vv <= 0.960)
    r = np.where(is_aux, 0.12, r)
    g = np.where(is_aux, 0.13, g)
    b = np.where(is_aux, 0.15, b)
    rough = np.where(is_aux, 0.30, rough)
    metal = np.where(is_aux, 0.86, metal)
    ao = np.where(is_aux, 1.0, ao)

    # Dynamic toggle jewel swatch u in [0.012..0.115]
    in_jwl = is_aux & (uu >= 0.012) & (uu < 0.115)
    r = np.where(in_jwl, 0.118, r)
    g = np.where(in_jwl, 0.910, g)
    b = np.where(in_jwl, 0.471, b)
    rough = np.where(in_jwl, 0.08, rough)
    metal = np.where(in_jwl, 0.04, metal)

    # Constant self-lit Alpine emerald (#1ee878) swatch u in [0.305..0.435]
    in_em = is_aux & (uu >= 0.305) & (uu < 0.435)
    r = np.where(in_em, 0.118, r)
    g = np.where(in_em, 0.910, g)
    b = np.where(in_em, 0.471, b)
    rough = np.where(in_em, 0.08, rough)
    metal = np.where(in_em, 0.04, metal)

    # Matte anodized key/knob body swatch u in [0.490..0.610]
    in_mt = is_aux & (uu >= 0.490) & (uu < 0.610)
    r = np.where(in_mt, 0.16 + (extrude - 0.5) * 0.04, r)
    g = np.where(in_mt, 0.17 + (extrude - 0.5) * 0.04, g)
    b = np.where(in_mt, 0.20 + (extrude - 0.5) * 0.04, b)
    rough = np.where(in_mt, 0.34, rough)
    metal = np.where(in_mt, 0.88, metal)

    # Amber indicator pip swatch u in [0.650..0.770]
    in_amb = is_aux & (uu >= 0.650) & (uu < 0.770)
    r = np.where(in_amb, 1.00, r)
    g = np.where(in_amb, 0.58, g)
    b = np.where(in_amb, 0.10, b)
    rough = np.where(in_amb, 0.10, rough)
    metal = np.where(in_amb, 0.05, metal)

    # Dark cavity swatch u in [0.810..0.955]
    in_dk = is_aux & (uu >= 0.810) & (uu <= 0.955)
    r = np.where(in_dk, 0.013, r)
    g = np.where(in_dk, 0.016, g)
    b = np.where(in_dk, 0.018, b)
    rough = np.where(in_dk, 0.84, rough)
    metal = np.where(in_dk, 0.10, metal)

    h_all = np.where(is_leather, pebble * 0.80, np.where(is_slate, slate_fbm * 0.28, extrude * 0.68 + micro * 0.32))

    ar_img = Image.fromarray(_pack_rgba8(r, g, b, rough), mode="RGBA")
    draw = ImageDraw.Draw(ar_img)
    f_brand = _load_font(10)
    f_model = _load_font(9)
    silver_ink = (224, 234, 236, 120)
    emerald_ink = (42, 236, 134, 120)

    # Silkscreen strictly >= 5.1 mm clear of DIN edges and raised VFD bezel
    _draw_silkscreen_checked(draw, size, "ALPINE", -0.068, 0.0180, f_brand, emerald_ink, VFD_BEZEL_RECT)
    _draw_silkscreen_checked(draw, size, "CDA-7930", 0.0755, 0.0166, f_model, silver_ink, VFD_BEZEL_RECT)

    buf = io.BytesIO()
    ar_img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.44)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_car_alpine_cda7930() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_cda7930_atlas(1024)
    chic_ar, chic_nm = _bake_emerald_chiclet_tex(128)
    disp_ar = _utility_png(0.010, 0.032, 0.022, 0.16, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.05, 0.03, 0.20, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_cda7930_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_alpine_emerald_chiclet", chic_ar, chic_nm, (1.0, 1.0, 1.0, 1.0), 0.04, 0.26, (0.10, 0.91, 0.45)),
        GlbMaterialSpec("mat_display_vfd", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.16, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_smoked_glass", glass_ar, glass_nm, (0.02, 0.06, 0.04, 0.20), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    bench = _uv_slate(translate_mesh(make_chamfered_box(0.336, 0.014, 0.244, top_front_chamfer=0.0028, bevel=0.0014, segments=2), 0.0, -0.050, -0.042))
    pod_main = _uv_leather(translate_mesh(make_chamfered_box(0.250, 0.084, 0.146, top_front_chamfer=0.012, bevel=0.003, segments=2), 0.0, -0.002, -0.072))
    pod_brow = _uv_leather(translate_mesh(make_chamfered_box(0.250, 0.011, 0.038, top_front_chamfer=0.0045, bevel=0.002, segments=2), 0.0, 0.0355, 0.002))
    pod_lip = _uv_leather(translate_mesh(make_chamfered_box(0.250, 0.014, 0.032, top_front_chamfer=0.003, bevel=0.0015, segments=2), 0.0, -0.036, 0.002))
    pod_cheek_l = _uv_leather(translate_mesh(make_battered_slab(0.034, 0.030, 0.078, 0.036, x_batter_top=-0.002, bevel=0.002, segments=2), -0.108, -0.002, 0.001))
    pod_cheek_r = _uv_leather(translate_mesh(make_battered_slab(0.034, 0.030, 0.078, 0.036, x_batter_top=0.002, bevel=0.002, segments=2), 0.108, -0.002, 0.001))
    pod_collar = _uv_dark_recess(translate_mesh(_slim_box(0.186, 0.056, 0.008, 0.0008), 0.0, 0.0, 0.0055))

    def _din_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -0.090, 0.090, -0.025, 0.025), 0.976, 0.464, 0.012, 0.012)

    fascia_back = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.050, 0.010, top_front_chamfer=0.0012, bevel=0.0005, segments=2), 0.0, 0.0, 0.0052))
    f_top = _din_uv(translate_mesh(_slim_box(0.180, 0.0144, 0.0042, 0.00018), 0.0, 0.0178, 0.0123))
    f_bot = _din_uv(translate_mesh(_slim_box(0.180, 0.0188, 0.0044, 0.00018), 0.0, -0.0156, 0.0124))
    f_left = _din_uv(translate_mesh(_slim_box(0.062, 0.0172, 0.0042, 0.00015), -0.059, 0.0022, 0.0123))
    f_right = _din_uv(translate_mesh(_slim_box(0.030, 0.0172, 0.0042, 0.00015), 0.075, 0.0022, 0.0123))

    # Top CD loading slot lip + emerald edge guide light
    cd_lip_t = _uv_matte_metal(translate_mesh(_slim_box(0.094, 0.0014, 0.0020, 0.0002), 0.021, 0.0218, 0.0147))
    cd_lip_b = _uv_matte_metal(translate_mesh(_slim_box(0.094, 0.0014, 0.0020, 0.0002), 0.021, 0.0174, 0.0147))
    cd_guide = _uv_emerald_led(translate_mesh(_slim_box(0.088, 0.0009, 0.0010, 0.0001), 0.021, 0.0196, 0.0142))

    # Raised dark-slate VFD bezel surrounding (+0.016, +0.0022) -> x[-0.0292..+0.0612], y[-0.0072..+0.0116]
    vfd_bezel = _uv_matte_metal(
        make_recessed_bezel_rim(0.0880, 0.0172, rim_w=0.0012, depth=0.0018, cx=0.016, cy=0.0022, cz=0.0147, chamfer=0.0004)
    )

    # Angled left-side rotary bezel collar with translucent emerald ring
    col_prof = [(-0.0018, 0.0102), (0.0022, 0.0102), (0.0026, 0.0090), (0.0026, 0.0082), (-0.0018, 0.0082)]
    rot_collar = _uv_matte_metal(translate_mesh(make_lathe_solid(col_prof, radial_segs=56), -0.068, 0.0032, 0.0146))
    halo_prof = [(-0.0010, 0.0090), (0.0025, 0.0090), (0.0025, 0.0079), (-0.0010, 0.0079)]
    rot_halo = _uv_emerald_led(translate_mesh(make_lathe_solid(halo_prof, radial_segs=56), -0.068, 0.0032, 0.0149))

    mesh_chassis = merge_meshes([
        bench, pod_main, pod_brow, pod_lip, pod_cheek_l, pod_cheek_r, pod_collar,
        fascia_back, f_top, f_bot, f_left, f_right,
        cd_lip_t, cd_lip_b,
        vfd_bezel,
        rot_collar,
    ])
    mesh_accent_emitter = merge_meshes([cd_guide, rot_halo])
    assert_ccw_outward(mesh_accent_emitter, "car-alpine-cda7930/mesh_accent_emitter")
    assert_ccw_outward(mesh_chassis, "car-alpine-cda7930/mesh_chassis")

    # Signature Alpine translucent emerald-green (#1ee878) soft-touch Chiclet button (UV v <= 0.87)
    mesh_chiclet = offset_scale_uv(_normalize_uv(_make_soft_chiclet(0.0070, 0.0036, 0.0032)), 0.72, 0.72, 0.13, 0.13)
    assert_ccw_outward(mesh_chiclet, "car-alpine-cda7930/mesh_chiclet")

    # Left-side rotary/push volume & tone cylinder
    kv_prof = [(-0.0040, 0.0072), (0.0050, 0.0072), (0.0054, 0.0068), (0.0058, 0.0046), (0.0052, 0.0016), (0.0054, 0.0)]
    kv_body = _uv_matte_metal(make_lathe_solid(kv_prof, radial_segs=56, knurl_amp=0.00018, knurl_r_range=(0, 1)))
    kv_pip = _uv_emerald_led(translate_mesh(_slim_box(0.0012, 0.0024, 0.0009, 0.0001), 0.0, 0.0038, 0.0056))
    mesh_knob_vol = merge_meshes([kv_body, kv_pip])
    assert_ccw_outward(mesh_knob_vol, "car-alpine-cda7930/mesh_knob_vol")

    # Matte function buttons (SOURCE / BBE / SFC / FLAT)
    fb_body = _uv_matte_metal(_slim_box(0.0054, 0.0032, 0.0028, 0.00038))
    fb_pip = _uv_amber_pip(translate_mesh(_slim_box(0.0024, 0.0007, 0.0008, 0.0001), 0.0, 0.0008, 0.0015))
    fb_jwl = _uv_jewel(translate_mesh(_slim_box(0.0016, 0.0006, 0.0008, 0.0001), 0.0, -0.0007, 0.0015))
    mesh_fn_btn = merge_meshes([fb_body, fb_pip, fb_jwl])
    assert_ccw_outward(mesh_fn_btn, "car-alpine-cda7930/mesh_fn_btn")

    mesh_vfd = offset_scale_uv(make_display_quad(0.088, 0.0172, 0.0), 0.984, 0.968, 0.008, 0.016)
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.0892, 0.0178, 0.0))
    assert_ccw_outward(mesh_vfd, "car-alpine-cda7930/mesh_vfd")
    assert_ccw_outward(mesh_glass, "car-alpine-cda7930/mesh_glass")

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_chiclet", mesh_chiclet, 1),
        GlbMeshSpec("mesh_knob_vol_cap", mesh_knob_vol, 0),
        GlbMeshSpec("mesh_fn_btn_cap", mesh_fn_btn, 0),
        GlbMeshSpec("mesh_vfd_display", mesh_vfd, 2),
        GlbMeshSpec("mesh_smoked_glass", mesh_glass, 3),
        GlbMeshSpec("mesh_accent_emitter", mesh_accent_emitter, 0),
    ]

    # Button_Source (ToggleBypass) FIRST; single ToggleDbfb (BBE) & single ToggleSurround (SFC)
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Accent_Emitter", 6, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_VFD", 4, (0.016, 0.0022, 0.0114)),
        GlbNodeSpec("Glass_VFD_Pane", 5, (0.016, 0.0022, 0.0142)),
        GlbNodeSpec("Button_Source", 3, (-0.068, -0.0184, 0.0158)),
        GlbNodeSpec("Knob_Volume", 2, (-0.068, 0.0032, 0.0184)),
        GlbNodeSpec("Button_Bbe", 3, (-0.044, -0.0184, 0.0158)),
        *[GlbNodeSpec(f"Button_Chiclet_{i + 1}", 1, (cx, -0.0184, 0.0162)) for i, cx in enumerate(CHICLET_XS)],
        GlbNodeSpec("Button_Sfc", 3, (0.0785, -0.0184, 0.0158)),
        GlbNodeSpec("Button_Flat", 3, (0.0765, 0.0022, 0.0158)),
    ]

    verify_uv_and_tilt_hygiene(
        "car-alpine-cda7930",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_chiclet", mesh_chiclet, False),
            ("mesh_accent_emitter", mesh_accent_emitter, True),
            ("kv_body", kv_body, False),
            ("kv_pip", kv_pip, True),
            ("fb_body", fb_body, False),
            ("fb_pip", fb_pip, False),
            ("fb_jwl", fb_jwl, True),
            ("mesh_smoked_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_vfd, 0.016, 0.0022, 0.0114),
        pre_tilt_glass=translate_mesh(mesh_glass, 0.016, 0.0022, 0.0142),
    )
    _assert_no_collider_overlap(meshes, nodes, "car-alpine-cda7930")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"car-alpine-cda7930 instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "car-alpine-cda7930.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] car-alpine-cda7930.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_car_alpine_cda7930()
