"""Standalone CAD forge script for Tektronix RSA5126B Real-Time DPX RF Spectrum Analyzer.

Forges `assets/models/spec-rtsa-dpx.glb` (445 x 220 x 380 mm benchtop flagship chassis):
- Dark slate-charcoal & silver-blue sculpted RSA5000B instrument bezel with molded rubber bumpers.
- Recessed 10.4" (232 x 92.8 mm, 2.5:1) AR glass display window for persistent DPX rainbow heatmap.
- 4 right-bezel softkeys (`Button_DpxPeak`, `Button_DpxHold`, `Button_DpxPreset`, `Button_DpxFlat`).
- 3 machined rotary encoders (`Knob_Freq`, `Knob_Span`, `Knob_Ampl`) with zero collider overlap.
- Tactile 3x4 numeric keypad cluster, gold-plated N-type RF input (50 OHM · 26.5 GHz), auxiliary BNC.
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

BEZEL_HW = 0.216
BEZEL_HH = 0.102
# Recessed 10.4" display cutout (232 x 92.8 mm, exact 2.5:1 aspect)
SCR_CX = -0.074
SCR_CY = 0.008
SCR_W = 0.232
SCR_H = 0.0928
SCR_CUTOUT = (SCR_CX - SCR_W * 0.5, SCR_CY - SCR_H * 0.5, SCR_CX + SCR_W * 0.5, SCR_CY + SCR_H * 0.5)

SOFTKEYS = [
    ("Button_DpxPeak", 0.068, 0.044),
    ("Button_DpxHold", 0.068, 0.018),
    ("Button_DpxPreset", 0.068, -0.008),
    ("Button_DpxFlat", 0.068, -0.034),
]

ENCODERS = [
    ("Knob_Freq", 0.122, 0.048),
    ("Knob_Span", 0.174, 0.048),
    ("Knob_Ampl", 0.148, 0.004),
]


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


def _uv_chassis_slate(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.42, 0.30, 0.025, 0.54)


def _uv_bumper_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.42, 0.30, 0.545, 0.54)


# Utility swatch strips strictly inside vv in [0.90..0.95] (>= 8px away from 0/1 wrap)
def _uv_silver_blue(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.04, 0.04, 0.452, 0.905)


def _uv_tek_cyan(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.330, 0.905)


def _uv_gold_rf(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.05, 0.04, 0.240, 0.905)


def _uv_ptfe(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.07, 0.04, 0.145, 0.905)


def _uv_machined_alum(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.508, 0.905)


def _uv_keycap(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.625, 0.905)


def _uv_dark_recess(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.745, 0.905)


def _uv_chrome_bnc(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.865, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0004) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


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
        return (0.016 + ((x_m + BEZEL_HW) / (2.0 * BEZEL_HW)) * 0.968) * size

    def wy_to_py(y_m: float) -> float:
        return (0.016 + ((BEZEL_HH - y_m) / (2.0 * BEZEL_HH)) * 0.464) * size

    bb = font.getbbox(text)
    tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
    tw_m = (tw_px / size) * ((2.0 * BEZEL_HW) / 0.968)
    th_m = (th_px / size) * ((2.0 * BEZEL_HH) / 0.464)
    x0, x1 = cx_m - tw_m * 0.5, cx_m + tw_m * 0.5
    y0, y1 = cy_m - th_m * 0.5, cy_m + th_m * 0.5

    if (
        x0 + BEZEL_HW < min_clearance_m
        or BEZEL_HW - x1 < min_clearance_m
        or y0 + BEZEL_HH < min_clearance_m
        or BEZEL_HH - y1 < min_clearance_m
    ):
        raise ValueError(
            f"spec-rtsa-dpx silkscreen '{text}' too close to outer bezel edge: ({x0:.4f},{y0:.4f})-({x1:.4f},{y1:.4f})"
        )

    bx0, by0, bx1, by1 = cutout
    dx = max(bx0 - x1, x0 - bx1, 0.0)
    dy = max(by0 - y1, y0 - by1, 0.0)
    dist = math.hypot(dx, dy)
    if dist < min_clearance_m:
        raise ValueError(
            f"spec-rtsa-dpx silkscreen '{text}' cutout clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm"
        )

    draw.text(
        (wx_to_px(cx_m) - tw_px * 0.5 - bb[0], wy_to_py(cy_m) - th_px * 0.5 - bb[1]),
        text,
        fill=fill,
        font=font,
    )


def _bake_rsa5126b_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    grain = 0.62 * _value_noise(uu, vv, 20, 96, 901) + 0.38 * _value_noise(uu, vv, 72, 72, 907)
    fine = _value_noise(uu, vv, 128, 128, 911)

    # Default: dark slate-charcoal Tektronix powder coat
    r = 0.145 + (grain - 0.5) * 0.025
    g = 0.168 + (grain - 0.5) * 0.026
    b = 0.205 + (grain - 0.5) * 0.030
    rough = np.clip(0.46 + (grain - 0.5) * 0.12, 0.32, 0.62)
    metal = np.full_like(uu, 0.35)
    ao = 0.90 + 0.10 * fine

    # Front bezel top band (vv in [0.016..0.480]): sculpted Tektronix silver-blue accent strip & charcoal face
    in_face = vv < 0.495
    u_face = np.clip((uu - 0.016) / 0.968, 0.0, 1.0)
    v_face = np.clip((vv - 0.016) / 0.464, 0.0, 1.0)
    wx = u_face * (2.0 * BEZEL_HW) - BEZEL_HW
    wy = BEZEL_HH - v_face * (2.0 * BEZEL_HH)

    # Upper silver-blue header plate around Tektronix badge
    in_hdr = in_face & (wy > 0.068) & (wx > -0.204) & (wx < 0.204)
    r = np.where(in_hdr, 0.265 + (grain - 0.5) * 0.028, r)
    g = np.where(in_hdr, 0.320 + (grain - 0.5) * 0.032, g)
    b = np.where(in_hdr, 0.395 + (grain - 0.5) * 0.036, b)
    metal = np.where(in_hdr, 0.62, metal)
    rough = np.where(in_hdr, 0.30, rough)

    # Subtle cyan pinstripe dividing upper badge deck from screen bay
    in_pin = in_face & (np.abs(wy - 0.068) < 0.0014) & (wx > -0.198) & (wx < 0.198)
    r = np.where(in_pin, 0.16, r)
    g = np.where(in_pin, 0.68, g)
    b = np.where(in_pin, 0.86, b)

    # Right control bay recessed slate-blue surround
    in_bay = in_face & (wx > 0.092) & (wx < 0.200) & (wy > -0.068) & (wy < 0.062)
    r = np.where(in_bay, 0.115 + (grain - 0.5) * 0.02, r)
    g = np.where(in_bay, 0.135 + (grain - 0.5) * 0.022, g)
    b = np.where(in_bay, 0.168 + (grain - 0.5) * 0.024, b)

    # Screen pocket AO
    in_scr = (
        in_face
        & (wx > SCR_CUTOUT[0] - 0.008)
        & (wx < SCR_CUTOUT[2] + 0.008)
        & (wy > SCR_CUTOUT[1] - 0.008)
        & (wy < SCR_CUTOUT[3] + 0.008)
    )
    ao = np.where(in_scr, 0.52, ao)

    # Lower patch: slate chassis (left) & rubber corner bumpers (right)
    in_slate = (vv >= 0.52) & (vv < 0.86) & (uu < 0.50)
    r = np.where(in_slate, 0.125 + (fine - 0.5) * 0.018, r)
    g = np.where(in_slate, 0.142 + (fine - 0.5) * 0.020, g)
    b = np.where(in_slate, 0.168 + (fine - 0.5) * 0.022, b)
    rough = np.where(in_slate, 0.56, rough)
    metal = np.where(in_slate, 0.42, metal)

    in_rub = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_rub, 0.065 + (fine - 0.5) * 0.015, r)
    g = np.where(in_rub, 0.072 + (fine - 0.5) * 0.015, g)
    b = np.where(in_rub, 0.084 + (fine - 0.5) * 0.016, b)
    rough = np.where(in_rub, 0.88, rough)
    metal = np.where(in_rub, 0.04, metal)

    # Utility swatch row inside vv in [0.89..0.96]
    in_sw = (vv >= 0.89) & (vv <= 0.96)
    swatches = [
        (0.448, 0.496, (0.34, 0.43, 0.53), 0.72, 0.28),  # silver-blue anodized (non-emissive safe)
        (0.135, 0.225, (0.88, 0.90, 0.92), 0.02, 0.36),  # PTFE dielectric (non-emissive)
        (0.235, 0.288, (0.88, 0.69, 0.24), 0.96, 0.19),  # gold RF connector (<= 0.288 safe)
        (0.315, 0.425, (0.11, 0.72, 0.88), 0.18, 0.24),  # tek cyan accent (emissive UV zone)
        (0.502, 0.595, (0.64, 0.67, 0.72), 0.95, 0.22),  # machined aluminum
        (0.615, 0.715, (0.18, 0.21, 0.25), 0.12, 0.48),  # softkey/keypad cap
        (0.735, 0.835, (0.04, 0.05, 0.07), 0.20, 0.62),  # dark inner recess
        (0.855, 0.955, (0.76, 0.79, 0.82), 0.96, 0.17),  # chrome BNC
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

    f_brand = _load_font(22)
    f_model = _load_font(16)
    f_lbl = _load_font(11)
    f_sm = _load_font(10)

    white = (232, 240, 248, 255)
    cyan = (62, 208, 245, 255)
    gold = (238, 198, 92, 255)
    muted = (176, 194, 214, 255)

    # All legends verified >= 5.2 mm clear of screen cutout & bezel edge
    _draw_silkscreen_checked(draw, size, "TEKTRONIX", -0.145, 0.084, f_brand, white, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "RSA5126B", -0.025, 0.084, f_brand, cyan, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "REAL-TIME DPX RF ANALYZER", 0.118, 0.084, f_model, muted, SCR_CUTOUT)

    _draw_silkscreen_checked(draw, size, "DPX LIVE  ·  10.4\" AR OPTICS", -0.074, -0.056, f_lbl, cyan, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "TRIG IN", -0.116, -0.088, f_sm, muted, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "PEAK", 0.068, 0.056, f_sm, white, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "HOLD", 0.068, 0.030, f_sm, white, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "SPAN", 0.068, 0.004, f_sm, white, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "FLAT", 0.068, -0.022, f_sm, white, SCR_CUTOUT)

    _draw_silkscreen_checked(draw, size, "FREQ", 0.122, 0.028, f_sm, white, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "SPAN", 0.174, 0.028, f_sm, white, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "AMPL", 0.184, 0.004, f_sm, white, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "RF INPUT 50 OHM", 0.112, -0.081, f_sm, gold, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "26.5 GHz", 0.112, -0.091, f_sm, muted, SCR_CUTOUT)

    ar_png = _encode_png_bytes(np.array(img, dtype=np.uint8))
    nx, ny = _height_to_normal_rg(grain * 0.72 + fine * 0.28, 0.90)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_slate_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.55 * _value_noise(uu, vv, 18, 18, 929) + 0.45 * _value_noise(uu, vv, 64, 64, 937)
    base = 0.046 + (n - 0.5) * 0.012
    r, g, b = base * 0.92, base * 0.97, base * 1.08
    rough = np.clip(0.88 + (n - 0.5) * 0.08, 0.78, 0.96)
    metal = np.full_like(uu, 0.03)
    ao = 0.88 + 0.12 * n
    nx, ny = _height_to_normal_rg(n, 0.35)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_spec_rtsa_dpx() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_rsa5126b_atlas(1024)
    bench_ar, bench_nm = _bake_slate_bench(256)
    disp_ar = _utility_png(0.02, 0.04, 0.07, 0.16, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.03, 0.07, 0.12, 0.16, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_rsa5126b_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.05, 1.0),
        GlbMaterialSpec("mat_dpx_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.16, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_ar_glass", glass_ar, glass_nm, (0.03, 0.08, 0.13, 0.16), 0.0, 0.04, (0.0, 0.0, 0.0), "BLEND"),
    ]

    def _bz_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -BEZEL_HW, BEZEL_HW, -BEZEL_HH, BEZEL_HH), 0.968, 0.464, 0.016, 0.016)

    # Studio slate bench plinth sitting beneath the 445x220x380 mm RF analyzer
    plinth = clamp_non_emissive_uv(translate_mesh(make_beveled_box(0.680, 0.020, 0.520, 0.0024, segments=2), 0.0, -0.122, -0.148))

    # Main deep sheet-metal RF flagship chassis
    body = _uv_chassis_slate(translate_mesh(make_beveled_box(0.422, 0.196, 0.346, 0.003, segments=2), 0.0, 0.0, -0.172))
    # Side cooling louver strips
    side_ribs = []
    for side_x in (-0.2125, 0.2125):
        for rz in (-0.250, -0.215, -0.180, -0.145, -0.110):
            side_ribs.append(_uv_silver_blue(translate_mesh(_slim_box(0.006, 0.112, 0.016, 0.0008), side_x, 0.004, rz)))

    # 8 molded dark rubberized corner bumpers (4 front + 4 rear)
    bumpers = []
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            bumpers.append(_uv_bumper_rubber(translate_mesh(
                make_beveled_box(0.032, 0.032, 0.036, 0.004, segments=2),
                sx * 0.2065, sy * 0.094, 0.000,
            )))
            bumpers.append(_uv_bumper_rubber(translate_mesh(
                make_beveled_box(0.032, 0.032, 0.034, 0.004, segments=2),
                sx * 0.2065, sy * 0.094, -0.342,
            )))
    # Front elastomer feet resting cleanly on plinth top (-0.112)
    feet = [
        _uv_bumper_rubber(translate_mesh(make_chamfered_box(0.048, 0.014, 0.036, 0.001, 0.001, segments=1), sx * 0.165, -0.105, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.048, -0.296)
    ]

    # Front sculpted bezel surrounding the exact 232 x 92.8 mm recessed 10.4" display cutout
    bz_back = _bz_uv(translate_mesh(make_chamfered_box(0.432, 0.204, 0.016, top_front_chamfer=0.0022, bevel=0.0008, segments=2), 0.0, 0.0, 0.006))
    bx0, by0, bx1, by1 = SCR_CUTOUT
    f_top = _bz_uv(translate_mesh(_slim_box(0.432, BEZEL_HH - by1, 0.007, 0.0005), 0.0, 0.5 * (BEZEL_HH + by1), 0.0155))
    f_bot = _bz_uv(translate_mesh(_slim_box(0.432, by0 - (-BEZEL_HH), 0.007, 0.0005), 0.0, 0.5 * (by0 - BEZEL_HH), 0.0155))
    f_l = _bz_uv(translate_mesh(_slim_box(bx0 - (-BEZEL_HW), SCR_H, 0.007, 0.0005), 0.5 * (-BEZEL_HW + bx0), SCR_CY, 0.0155))
    f_r = _bz_uv(translate_mesh(_slim_box(BEZEL_HW - bx1, SCR_H, 0.007, 0.0005), 0.5 * (bx1 + BEZEL_HW), SCR_CY, 0.0155))

    # Recessed dark anti-glare inner screen surround frame
    scr_bezel = _uv_dark_recess(
        make_recessed_bezel_rim(SCR_W, SCR_H, rim_w=0.0030, depth=0.0042, cx=SCR_CX, cy=SCR_CY, cz=0.0172, chamfer=0.0004)
    )

    # Top Tektronix silver-blue bevel brow strip
    brow = _uv_silver_blue(translate_mesh(_slim_box(0.416, 0.004, 0.005, 0.0005), 0.0, 0.097, 0.0178))

    # Sculpted 3x4 tactile numeric keypad cluster merged statically on lower-right deck
    keypad = []
    for row in range(4):
        for col in range(3):
            kx = 0.124 + col * 0.024
            ky = -0.030 - row * 0.013
            keypad.append(_uv_keycap(translate_mesh(_slim_box(0.016, 0.009, 0.005, 0.0005), kx, ky, 0.0195)))

    # Gold-plated precision N-type / planar-crown RF input connector (50 OHM · 26.5 GHz)
    rf_x, rf_y, rf_z = 0.184, -0.078, 0.0185
    rf_flange = _uv_machined_alum(translate_mesh(_slim_box(0.026, 0.026, 0.004, 0.0004), rf_x, rf_y, rf_z))
    rf_collar = _uv_gold_rf(translate_mesh(
        make_lathe_solid([(0.0, 0.0102), (0.006, 0.0102), (0.007, 0.0096), (0.016, 0.0096), (0.017, 0.0078), (0.017, 0.0042)], radial_segs=56, knurl_amp=0.00025, knurl_r_range=(0, 3)),
        rf_x, rf_y, rf_z + 0.002,
    ))
    rf_ptfe = _uv_ptfe(translate_mesh(
        make_lathe_solid([(0.011, 0.0044), (0.0165, 0.0044), (0.0165, 0.0016)], radial_segs=18),
        rf_x, rf_y, rf_z + 0.002,
    ))
    rf_pin = _uv_gold_rf(translate_mesh(
        make_lathe_solid([(0.011, 0.0016), (0.0185, 0.0016), (0.0192, 0.0)], radial_segs=16),
        rf_x, rf_y, rf_z + 0.002,
    ))

    # Auxiliary left BNC trigger jack + status power jewel
    bx_j, by_j = -0.156, -0.078
    bnc_hex = _uv_chrome_bnc(translate_mesh(
        make_lathe_solid([(0.0, 0.0076), (0.004, 0.0076), (0.0045, 0.0056), (0.013, 0.0056), (0.013, 0.0022)], radial_segs=18),
        bx_j, by_j, rf_z,
    ))
    bnc_ins = _uv_ptfe(translate_mesh(
        make_lathe_solid([(0.008, 0.0024), (0.0128, 0.0024), (0.0128, 0.0)], radial_segs=12),
        bx_j, by_j, rf_z,
    ))
    pwr_led = _uv_tek_cyan(translate_mesh(_slim_box(0.012, 0.004, 0.003, 0.0003), -0.190, -0.078, 0.0195))

    mesh_chassis = merge_meshes([
        body, *side_ribs, *bumpers, *feet,
        bz_back, f_top, f_bot, f_l, f_r,
        scr_bezel, brow,
        *keypad, rf_flange, rf_collar, rf_ptfe, rf_pin, bnc_hex, bnc_ins,
    ])
    assert_ccw_outward(mesh_chassis, "spec-rtsa-dpx/mesh_chassis")
    assert_ccw_outward(pwr_led, "spec-rtsa-dpx/mesh_accent_emitter")

    # Reusable machined rotary encoder (FREQ / SPAN / AMPL)
    enc_prof = [(-0.004, 0.0128), (0.003, 0.0128), (0.004, 0.0114), (0.014, 0.0108), (0.016, 0.0094), (0.016, 0.0)]
    enc_body = _uv_machined_alum(make_lathe_solid(enc_prof, radial_segs=56, knurl_amp=0.00028, knurl_r_range=(2, 3)))
    enc_cap = _uv_silver_blue(translate_mesh(make_lathe_solid([(0.0155, 0.0076), (0.0170, 0.0076), (0.0170, 0.0)], radial_segs=56), 0.0, 0.0, 0.0))
    enc_pip = _uv_tek_cyan(translate_mesh(_slim_box(0.0022, 0.0056, 0.0018, 0.0002), 0.0, 0.0058, 0.0172))
    mesh_encoder = merge_meshes([enc_body, enc_cap, enc_pip])
    assert_ccw_outward(mesh_encoder, "spec-rtsa-dpx/mesh_encoder")

    # Right-bezel softkey button with cyan accent strip
    sk_body = _uv_keycap(_slim_box(0.019, 0.0095, 0.0055, 0.0006))
    sk_led = _uv_tek_cyan(translate_mesh(_slim_box(0.012, 0.0016, 0.0010, 0.00015), 0.0, 0.0026, 0.0028))
    mesh_softkey = merge_meshes([sk_body, sk_led])
    assert_ccw_outward(mesh_softkey, "spec-rtsa-dpx/mesh_softkey")

    # Recessed 10.4" display quad + beveled AR glass pane
    mesh_display = offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0), 0.984, 0.968, 0.008, 0.016)
    mesh_glass = remap_glass_safe_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0))
    assert_ccw_outward(plinth, "spec-rtsa-dpx/plinth")
    assert_ccw_outward(mesh_display, "spec-rtsa-dpx/mesh_display")
    assert_ccw_outward(mesh_glass, "spec-rtsa-dpx/mesh_glass")

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_plinth", plinth, 1),
        GlbMeshSpec("mesh_encoder_cap", mesh_encoder, 0),
        GlbMeshSpec("mesh_softkey_cap", mesh_softkey, 0),
        GlbMeshSpec("mesh_dpx_display", mesh_display, 2),
        GlbMeshSpec("mesh_ar_glass", mesh_glass, 3),
        GlbMeshSpec("mesh_accent_emitter", pwr_led, 0),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Accent_Emitter", 6, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_DPX", 4, (SCR_CX, SCR_CY, 0.0145)),
        GlbNodeSpec("Glass_AR_Screen", 5, (SCR_CX, SCR_CY, 0.0178)),
        *[GlbNodeSpec(name, 2, (ex, ey, 0.0225)) for name, ex, ey in ENCODERS],
        *[GlbNodeSpec(name, 3, (sx, sy, 0.0202)) for name, sx, sy in SOFTKEYS],
    ]

    verify_uv_and_tilt_hygiene(
        "spec-rtsa-dpx",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_plinth", plinth, False),
            ("mesh_accent_emitter", pwr_led, True),
            ("enc_body", enc_body, False),
            ("enc_cap", enc_cap, False),
            ("enc_pip", enc_pip, True),
            ("sk_body", sk_body, False),
            ("sk_led", sk_led, True),
            ("mesh_ar_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_display, SCR_CX, SCR_CY, 0.0145),
        pre_tilt_glass=translate_mesh(mesh_glass, SCR_CX, SCR_CY, 0.0178),
    )
    _assert_no_collider_overlap(meshes, nodes, "spec-rtsa-dpx")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"spec-rtsa-dpx instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "spec-rtsa-dpx.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] spec-rtsa-dpx.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_spec_rtsa_dpx()
