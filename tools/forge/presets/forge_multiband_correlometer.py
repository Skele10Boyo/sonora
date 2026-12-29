"""Standalone CAD forge script for 8-Band Crossover Phase Correlometer & Spectral Bridge.

Forges `assets/models/multiband-correlometer.glb` (360 x 150 x 120 mm mastering phase bridge):
- Brushed gunmetal desktop bridge tilted at -23 deg X on a dark-anodized wedge base.
- Recessed 215 x 86 mm (2.5:1) AR glass display (`Display_Correlometer`).
- Lower aluminum apron with 8 illuminated per-band trim/focus touch buttons (`Touch_Eq_0..7`).
- Right bay: `Button_PhaseHold`, `Button_MonoCheck`, and machined `Knob_MasterTrim`.
"""
from __future__ import annotations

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
    merge_meshes,
    offset_scale_uv,
    remap_planar_uv_xy,
    rotate_mesh_x,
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

TILT_RAD = math.radians(-23.0)
PIVOT_Y = 0.008
PANEL_HW = 0.180
PANEL_HH = 0.072
SCR_CX = -0.032
SCR_CY = 0.011
SCR_W = 0.215
SCR_H = 0.086
SCR_CUTOUT = (SCR_CX - SCR_W * 0.5, SCR_CY - SCR_H * 0.5, SCR_CX + SCR_W * 0.5, SCR_CY + SCR_H * 0.5)

BAND_LABELS = ["20-60", "60-150", "150-400", "400-1k", "1k-2.5k", "2.5-6k", "6k-12k", "12-20k"]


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


def _uv_patch(m: MeshData, su: float, sv: float, ou: float, ov: float) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), su, sv, ou, ov)


def _uv_gunmetal(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.42, 0.30, 0.025, 0.54)


def _uv_base_dark(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.42, 0.30, 0.545, 0.54)


def _uv_emerald_led(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.025, 0.905)


def _uv_machined(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.145, 0.905)


def _uv_amber_led(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.330, 0.905)


def _uv_dark_cap(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.495, 0.905)


def _uv_recess(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.615, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.735, 0.905)


def _uv_chrome(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.855, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.00035) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _tilt_pos(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
    c, s = math.cos(TILT_RAD), math.sin(TILT_RAD)
    return (lx, PIVOT_Y + c * ly - s * lz, s * ly + c * lz)


def _quat_x(rad: float) -> tuple[float, float, float, float]:
    return (math.sin(rad * 0.5), 0.0, 0.0, math.cos(rad * 0.5))


def _quat_to_mat3(q: tuple[float, float, float, float] | None) -> np.ndarray:
    if q is None:
        return np.eye(3, dtype=np.float32)
    x, y, z, w = q
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ], dtype=np.float32)


def _assert_no_collider_overlap(meshes: list[GlbMeshSpec], nodes: list[GlbNodeSpec], label: str) -> None:
    prefixes = ("Knob_", "Button_", "Fader_", "Touch_")
    aabbs: list[tuple[str, np.ndarray, np.ndarray]] = []
    for n in nodes:
        if not n.name.startswith(prefixes):
            continue
        rot = _quat_to_mat3(n.rotation)
        pos = (meshes[n.mesh_index].mesh.positions * np.array(n.scale, dtype=np.float32)) @ rot.T
        pos = pos + np.array(n.translation, dtype=np.float32)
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
    cutout: tuple[float, float, float, float],
    min_clearance_m: float = 0.0052,
) -> None:
    def wx_to_px(x_m: float) -> float:
        return (0.016 + ((x_m + PANEL_HW) / (2.0 * PANEL_HW)) * 0.968) * size

    def wy_to_py(y_m: float) -> float:
        return (0.016 + ((PANEL_HH - y_m) / (2.0 * PANEL_HH)) * 0.464) * size

    bb = font.getbbox(text)
    tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
    tw_m = (tw_px / size) * ((2.0 * PANEL_HW) / 0.968)
    th_m = (th_px / size) * ((2.0 * PANEL_HH) / 0.464)
    x0, x1 = cx_m - tw_m * 0.5, cx_m + tw_m * 0.5
    y0, y1 = cy_m - th_m * 0.5, cy_m + th_m * 0.5

    if (
        x0 + PANEL_HW < min_clearance_m
        or PANEL_HW - x1 < min_clearance_m
        or y0 + PANEL_HH < min_clearance_m
        or PANEL_HH - y1 < min_clearance_m
    ):
        raise ValueError(f"multiband-correlometer silkscreen '{text}' too close to bezel edge")

    bx0, by0, bx1, by1 = cutout
    dist = math.hypot(max(bx0 - x1, x0 - bx1, 0.0), max(by0 - y1, y0 - by1, 0.0))
    if dist < min_clearance_m:
        raise ValueError(f"multiband-correlometer silkscreen '{text}' cutout clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm")

    draw.text(
        (wx_to_px(cx_m) - tw_px * 0.5 - bb[0], wy_to_py(cy_m) - th_px * 0.5 - bb[1]),
        text,
        fill=fill,
        font=font,
    )


def _bake_correl_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.65 * _value_noise(uu, vv, 10, 200, 1301) + 0.35 * _value_noise(uu, vv, 48, 120, 1307)
    micro = _value_noise(uu, vv, 128, 128, 1319)

    # Brushed gunmetal fascia
    r = 0.165 + (streak - 0.5) * 0.028
    g = 0.180 + (streak - 0.5) * 0.028
    b = 0.205 + (streak - 0.5) * 0.032
    rough = np.clip(0.30 + (streak - 0.5) * 0.10, 0.18, 0.42)
    metal = np.full_like(uu, 0.90)
    ao = 0.90 + 0.10 * micro

    in_face = vv < 0.495
    u_face = np.clip((uu - 0.016) / 0.968, 0.0, 1.0)
    v_face = np.clip((vv - 0.016) / 0.464, 0.0, 1.0)
    wx = u_face * (2.0 * PANEL_HW) - PANEL_HW
    wy = PANEL_HH - v_face * (2.0 * PANEL_HH)

    # Slightly lighter brushed aluminum lower apron strip holding 8 band buttons
    in_apron = in_face & (wy < -0.042) & (wx > -0.166) & (wx < 0.106)
    r = np.where(in_apron, 0.245 + (streak - 0.5) * 0.024, r)
    g = np.where(in_apron, 0.262 + (streak - 0.5) * 0.024, g)
    b = np.where(in_apron, 0.292 + (streak - 0.5) * 0.026, b)

    in_scr = (
        in_face
        & (wx > SCR_CUTOUT[0] - 0.006)
        & (wx < SCR_CUTOUT[2] + 0.006)
        & (wy > SCR_CUTOUT[1] - 0.006)
        & (wy < SCR_CUTOUT[3] + 0.006)
    )
    ao = np.where(in_scr, 0.46, ao)

    in_dark = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_dark, 0.068 + (micro - 0.5) * 0.012, r)
    g = np.where(in_dark, 0.072 + (micro - 0.5) * 0.012, g)
    b = np.where(in_dark, 0.086 + (micro - 0.5) * 0.014, b)
    rough = np.where(in_dark, 0.38, rough)
    metal = np.where(in_dark, 0.72, metal)

    in_sw = (vv >= 0.89) & (vv <= 0.96)
    swatches = [
        (0.015, 0.115, (0.14, 0.94, 0.74), 0.15, 0.20),  # emerald touch LED (emissive UV zone)
        (0.135, 0.235, (0.68, 0.72, 0.78), 0.95, 0.20),  # machined aluminum
        (0.315, 0.425, (1.00, 0.36, 0.24), 0.15, 0.20),  # mono-cancel crimson/amber LED (emissive)
        (0.485, 0.585, (0.13, 0.15, 0.18), 0.50, 0.36),  # dark button cap
        (0.605, 0.705, (0.03, 0.04, 0.06), 0.20, 0.56),  # inner optical recess
        (0.725, 0.825, (0.045, 0.048, 0.055), 0.04, 0.90),  # elastomer feet
        (0.845, 0.945, (0.76, 0.79, 0.82), 0.96, 0.17),  # chrome rear XLR
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    img = Image.fromarray(_pack_rgba8(r, g, b, rough), mode="RGBA")
    draw = ImageDraw.Draw(img)
    f_hdr = _load_font(11)
    f_sm = _load_font(8)
    white = (232, 240, 248, 255)
    teal = (68, 240, 194, 255)
    coral = (255, 118, 86, 255)

    _draw_silkscreen_checked(draw, size, "8-BAND PHASE CORRELOMETER BRIDGE", -0.032, 0.062, f_hdr, white, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "HOLD", 0.138, 0.059, f_sm, teal, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "MONO", 0.138, 0.033, f_sm, coral, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "TRIM", 0.138, -0.050, f_sm, white, SCR_CUTOUT)

    # Labels directly under the 8 lower aluminum apron buttons (y = -0.054 -> label at -0.063? Wait: bezel bottom -0.072 -> >=5.2mm!)
    for idx, lbl in enumerate(BAND_LABELS):
        bx = -0.147 + idx * 0.033
        _draw_silkscreen_checked(draw, size, lbl, bx, -0.043, f_sm, white, SCR_CUTOUT)

    ar_png = _encode_png_bytes(np.array(img, dtype=np.uint8))
    nx, ny = _height_to_normal_rg(streak * 0.74 + micro * 0.26, 0.85)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_slate_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.56 * _value_noise(uu, vv, 18, 18, 1321) + 0.44 * _value_noise(uu, vv, 64, 64, 1327)
    base = 0.045 + (n - 0.5) * 0.011
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.93, base * 0.97, base * 1.08, np.clip(0.89 + (n - 0.5) * 0.08, 0.8, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.30), np.full_like(uu, 0.03), 0.90 + 0.10 * n)),
    )


def forge_multiband_correlometer() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_correl_atlas(1024)
    bench_ar, bench_nm = _bake_slate_bench(256)
    disp_ar = _utility_png(0.02, 0.04, 0.05, 0.16, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.06, 0.09, 0.14, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_correlometer_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.05, 1.0),
        GlbMaterialSpec("mat_correlometer_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.15, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_ar_glass", glass_ar, glass_nm, (0.02, 0.06, 0.10, 0.14), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    def _bz_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -PANEL_HW, PANEL_HW, -PANEL_HH, PANEL_HH), 0.968, 0.464, 0.016, 0.016)

    plinth = clamp_non_emissive_uv(translate_mesh(make_beveled_box(0.560, 0.020, 0.310, 0.0022, segments=2), 0.0, -0.072, -0.044))

    wedge = _uv_base_dark(translate_mesh(make_chamfered_box(0.348, 0.076, 0.120, 0.022, 0.003, segments=2), 0.0, -0.016, -0.058))
    cheek_l = _uv_base_dark(translate_mesh(make_chamfered_box(0.014, 0.124, 0.118, 0.018, 0.002, segments=2), -0.178, -0.002, -0.048))
    cheek_r = _uv_base_dark(translate_mesh(make_chamfered_box(0.014, 0.124, 0.118, 0.018, 0.002, segments=2), 0.178, -0.002, -0.048))
    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.036, 0.010, 0.028, 0.001, 0.001, segments=1), sx * 0.148, -0.057, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.018, -0.098)
    ]
    xlr_l = _uv_chrome(translate_mesh(
        rotate_mesh_x(make_lathe_solid([(0.0, 0.009), (0.008, 0.009), (0.008, 0.0)], radial_segs=14), math.pi),
        -0.072, -0.010, -0.118,
    ))
    xlr_r = _uv_chrome(translate_mesh(
        rotate_mesh_x(make_lathe_solid([(0.0, 0.009), (0.008, 0.009), (0.008, 0.0)], radial_segs=14), math.pi),
        0.072, -0.010, -0.118,
    ))

    bx0, by0, bx1, by1 = SCR_CUTOUT
    panel_parts = [
        _bz_uv(translate_mesh(make_chamfered_box(0.360, 0.144, 0.028, top_front_chamfer=0.004, bevel=0.0015, segments=2), 0.0, 0.0, -0.007)),
        _bz_uv(translate_mesh(_slim_box(0.360, PANEL_HH - by1, 0.007, 0.0005), 0.0, 0.5 * (PANEL_HH + by1), 0.0095)),
        _bz_uv(translate_mesh(_slim_box(0.360, by0 - (-PANEL_HH), 0.007, 0.0005), 0.0, 0.5 * (by0 - PANEL_HH), 0.0095)),
        _bz_uv(translate_mesh(_slim_box(bx0 - (-PANEL_HW), SCR_H, 0.007, 0.0005), 0.5 * (-PANEL_HW + bx0), SCR_CY, 0.0095)),
        _bz_uv(translate_mesh(_slim_box(PANEL_HW - bx1, SCR_H, 0.007, 0.0005), 0.5 * (bx1 + PANEL_HW), SCR_CY, 0.0095)),
        _uv_recess(translate_mesh(_slim_box(SCR_W + 0.005, 0.0028, 0.004, 0.00025), SCR_CX, by1 + 0.001, 0.011)),
        _uv_recess(translate_mesh(_slim_box(SCR_W + 0.005, 0.0028, 0.004, 0.00025), SCR_CX, by0 - 0.001, 0.011)),
        _uv_recess(translate_mesh(_slim_box(0.0028, SCR_H + 0.005, 0.004, 0.00025), bx0 - 0.001, SCR_CY, 0.011)),
        _uv_recess(translate_mesh(_slim_box(0.0028, SCR_H + 0.005, 0.004, 0.00025), bx1 + 0.001, SCR_CY, 0.011)),
    ]
    tilted = translate_mesh(rotate_mesh_x(merge_meshes(panel_parts), TILT_RAD), 0.0, PIVOT_Y, 0.0)
    mesh_chassis = merge_meshes([wedge, cheek_l, cheek_r, *feet, xlr_l, xlr_r, tilted])
    assert_ccw_outward(mesh_chassis, "multiband-correlometer/mesh_chassis")

    # Reusable per-band illuminated trim/focus touch button (`Touch_Eq_0..7`)
    mesh_touch = merge_meshes([
        _uv_dark_cap(_slim_box(0.017, 0.0085, 0.0048, 0.0005)),
        _uv_emerald_led(translate_mesh(_slim_box(0.011, 0.0018, 0.0012, 0.00015), 0.0, 0.0018, 0.0025)),
    ])
    mesh_btn_mono = merge_meshes([
        _uv_dark_cap(_slim_box(0.028, 0.009, 0.0052, 0.0005)),
        _uv_amber_led(translate_mesh(_slim_box(0.018, 0.0018, 0.0012, 0.00015), 0.0, 0.0020, 0.0027)),
    ])
    mesh_btn_hold = merge_meshes([
        _uv_dark_cap(_slim_box(0.028, 0.009, 0.0052, 0.0005)),
        _uv_emerald_led(translate_mesh(_slim_box(0.018, 0.0018, 0.0012, 0.00015), 0.0, 0.0020, 0.0027)),
    ])
    k_prof = [(-0.003, 0.0182), (0.004, 0.0182), (0.006, 0.0162), (0.016, 0.0156), (0.019, 0.0138), (0.019, 0.0)]
    mesh_knob = merge_meshes([
        _uv_dark_cap(make_lathe_solid(k_prof, radial_segs=56, knurl_amp=0.00030, knurl_r_range=(2, 3))),
        _uv_machined(translate_mesh(make_lathe_solid([(0.0185, 0.0124), (0.0200, 0.0124), (0.0200, 0.0)], radial_segs=56), 0.0, 0.0, 0.0)),
        _uv_emerald_led(translate_mesh(_slim_box(0.0022, 0.0060, 0.0015, 0.00018), 0.0, 0.0080, 0.0204)),
    ])

    mesh_screen = translate_mesh(
        rotate_mesh_x(
            translate_mesh(offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0085), 0.984, 0.968, 0.008, 0.016), SCR_CX, SCR_CY, 0.0),
            TILT_RAD,
        ),
        0.0, PIVOT_Y, 0.0,
    )
    pre_tilt_screen = translate_mesh(offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0085), 0.984, 0.968, 0.008, 0.016), SCR_CX, SCR_CY, 0.0)
    pre_tilt_glass = translate_mesh(remap_glass_safe_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0115)), SCR_CX, SCR_CY, 0.0)
    mesh_glass = translate_mesh(rotate_mesh_x(pre_tilt_glass, TILT_RAD), 0.0, PIVOT_Y, 0.0)
    for nm, m in [("plinth", plinth), ("touch", mesh_touch), ("mono", mesh_btn_mono), ("hold", mesh_btn_hold), ("knob", mesh_knob), ("screen", mesh_screen), ("glass", mesh_glass)]:
        assert_ccw_outward(m, f"multiband-correlometer/{nm}")

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_plinth", plinth, 1),
        GlbMeshSpec("mesh_touch_band_cap", mesh_touch, 0),
        GlbMeshSpec("mesh_btn_mono_cap", mesh_btn_mono, 0),
        GlbMeshSpec("mesh_btn_hold_cap", mesh_btn_hold, 0),
        GlbMeshSpec("mesh_knob_trim_cap", mesh_knob, 0),
        GlbMeshSpec("mesh_correl_display", mesh_screen, 2),
        GlbMeshSpec("mesh_ar_glass", mesh_glass, 3),
    ]

    tq = _quat_x(TILT_RAD)
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Correlometer", 6, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_AR_Screen", 7, (0.0, 0.0, 0.0)),
        *[GlbNodeSpec(f"Touch_Eq_{b}", 2, _tilt_pos(-0.147 + b * 0.033, -0.056, 0.0150), rotation=tq) for b in range(8)],
        GlbNodeSpec("Button_PhaseHold", 4, _tilt_pos(0.138, 0.046, 0.0152), rotation=tq),
        GlbNodeSpec("Button_MonoCheck", 3, _tilt_pos(0.138, 0.020, 0.0152), rotation=tq),
        GlbNodeSpec("Knob_MasterTrim", 5, _tilt_pos(0.138, -0.022, 0.0160), rotation=tq),
    ]

    verify_uv_and_tilt_hygiene(
        "multiband-correlometer",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_plinth", plinth, False),
            ("mesh_ar_glass", mesh_glass, False),
        ],
        pre_tilt_screen=pre_tilt_screen,
        pre_tilt_glass=pre_tilt_glass,
    )
    _assert_no_collider_overlap(meshes, nodes, "multiband-correlometer")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"multiband-correlometer instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "multiband-correlometer.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] multiband-correlometer.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_multiband_correlometer()
