"""Procedural CAD forge for `blueprint` — Backlit Cyanotype Drafting Light-Table & Articulated 3D T-Square.

Envelope: 420 x 200 x 80 mm clear-anodized satin aluminum tilted architectural light-box with corner
Vernier brackets, cool-white 5600K perimeter spill, rotary CURSOR FREQ & GRID SCALE knobs, and an
articulated physical 3D brushed-steel vertical cursor straightedge (`Cursor_Rule`).
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tools" / "forge"))

from cad_lib import verify_uv_and_tilt_hygiene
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
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise

TILT_RAD = math.radians(-20.0)
PIVOT_Y = 0.012
PANEL_HW = 0.210   # 420 mm width
PANEL_HH = 0.100   # 200 mm tilted deck height
SCR_CX = 0.0
SCR_CY = 0.016
SCR_W = 0.360
SCR_H = 0.120
SCR_CUTOUT = (SCR_CX - SCR_W * 0.5, SCR_CY - SCR_H * 0.5, SCR_CX + SCR_W * 0.5, SCR_CY + SCR_H * 0.5)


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
    umin, umax = float(uv[:, 0].min()), float(uv[:, 0].max())
    vmin, vmax = float(uv[:, 1].min()), float(uv[:, 1].max())
    uv[:, 0] = (uv[:, 0] - umin) / max(umax - umin, 1e-6)
    uv[:, 1] = (uv[:, 1] - vmin) / max(vmax - vmin, 1e-6)
    return MeshData(m.positions.copy(), m.normals.copy(), m.tangents.copy(), uv, m.indices.copy())


def _uv_patch(m: MeshData, su: float, sv: float, ou: float, ov: float) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), su, sv, ou, ov)


def _uv_alum_frame(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


def _uv_dark_wedge(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


# Safe non-emissive auxiliary swatches inside v in [0.905..0.945]
def _uv_steel_rule(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.15, 0.905)


def _uv_cyan_pip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.48, 0.905)


def _uv_dark_cap(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.60, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.72, 0.905)


def _uv_vernier(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.84, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0003) -> MeshData:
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
    prefixes = ("Knob_", "Button_", "Fader_", "Touch_", "Cursor_Rule")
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
    min_clearance_m: float = 0.0055,
) -> None:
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
        raise ValueError(f"blueprint silkscreen '{text}' violates {min_clearance_m*1000:.1f} mm bezel clearance")
    bx0, by0, bx1, by1 = cutout
    dist = math.hypot(max(bx0 - x1, x0 - bx1, 0.0), max(by0 - y1, y0 - by1, 0.0))
    if dist < min_clearance_m:
        raise ValueError(f"blueprint silkscreen '{text}' cutout clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm")
    px = (0.016 + ((cx_m + PANEL_HW) / (2.0 * PANEL_HW)) * 0.968) * size
    py = (0.016 + ((PANEL_HH - cy_m) / (2.0 * PANEL_HH)) * 0.464) * size
    draw.text((px - tw_px * 0.5 - bb[0], py - th_px * 0.5 - bb[1]), text, fill=fill, font=font)


def _bake_blueprint_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.60 * _value_noise(uu, vv, 10, 280, 3201) + 0.40 * _value_noise(uu, vv, 48, 180, 3203)
    micro = _value_noise(uu, vv, 128, 128, 3209)

    # Top half [v in 0..0.48]: clear-anodized satin aluminum drafting faceplate
    r = 0.66 + (streak - 0.5) * 0.055
    g = 0.70 + (streak - 0.5) * 0.055
    b = 0.74 + (streak - 0.5) * 0.060
    rough = np.clip(0.24 + (streak - 0.5) * 0.08, 0.16, 0.34)
    metal = np.full_like(uu, 0.94)
    ao = 0.90 + 0.10 * micro

    # Middle left: slate-anodized rear tilt wedge housing
    in_wedge = (vv >= 0.52) & (vv < 0.86) & (uu < 0.48)
    r = np.where(in_wedge, 0.115 + (micro - 0.5) * 0.018, r)
    g = np.where(in_wedge, 0.128 + (micro - 0.5) * 0.018, g)
    b = np.where(in_wedge, 0.152 + (micro - 0.5) * 0.020, b)
    rough = np.where(in_wedge, np.clip(0.42 + (micro - 0.5) * 0.08, 0.32, 0.54), rough)
    metal = np.where(in_wedge, 0.62, metal)

    # Middle right: bright satin aluminum bezel frame
    in_fr = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_fr, 0.72 + (streak - 0.5) * 0.05, r)
    g = np.where(in_fr, 0.75 + (streak - 0.5) * 0.05, g)
    b = np.where(in_fr, 0.79 + (streak - 0.5) * 0.055, b)
    rough = np.where(in_fr, np.clip(0.21 + (streak - 0.5) * 0.07, 0.14, 0.30), rough)
    metal = np.where(in_fr, 0.96, metal)

    # Safe auxiliary swatch band [0.895..0.955]
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    swatches = [
        (0.14, 0.25, (0.79, 0.83, 0.88), 0.97, 0.16),  # brushed steel T-square Cursor_Rule
        (0.47, 0.58, (0.08, 0.42, 0.74), 0.20, 0.26),  # cyanotype drafting indicator paint
        (0.59, 0.70, (0.14, 0.17, 0.21), 0.62, 0.32),  # dark anodized cap
        (0.71, 0.82, (0.035, 0.040, 0.050), 0.04, 0.90),  # elastomer feet
        (0.83, 0.94, (0.34, 0.38, 0.44), 0.94, 0.24),  # corner Vernier brackets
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
    f_hdr = _load_font(12)
    f_sm = _load_font(9)
    ink = (18, 38, 68, 255)
    muted = (38, 68, 108, 255)

    _draw_silkscreen_checked(draw, size, "BLUEPRINT  ·  CYANOTYPE ACOUSTIC PLAT", 0.0, 0.088, f_hdr, ink, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "CURSOR FREQ", -0.128, -0.090, f_sm, muted, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "GRID SCALE", -0.040, -0.090, f_sm, muted, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "HOLD", 0.064, -0.090, f_sm, ink, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "AUTO", 0.132, -0.090, f_sm, ink, SCR_CUTOUT)

    ar_png = _encode_png_bytes(np.array(img, dtype=np.uint8))
    nx, ny = _height_to_normal_rg(streak * 0.6 + micro * 0.4, 0.56)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.56 * _value_noise(uu, vv, 16, 16, 3217) + 0.44 * _value_noise(uu, vv, 64, 64, 3221)
    base = 0.042 + (n - 0.5) * 0.010
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.90, base * 0.97, base * 1.12, np.clip(0.88 + (n - 0.5) * 0.08, 0.78, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.25), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def forge_blueprint() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_blueprint_atlas(1024)
    bench_ar, bench_nm = _bake_studio_bench(256)
    disp_ar = _utility_png(0.04, 0.15, 0.28, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    perim_ar = _utility_png(0.88, 0.95, 1.00, 0.20, 16)
    perim_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.04, 0.08, 0.14, 0.10, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_blueprint_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.04, 1.0),
        GlbMaterialSpec("mat_blueprint_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.12, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_backlit_perimeter", perim_ar, perim_nm, (0.90, 0.96, 1.00, 1.0), 0.0, 0.18, (0.72, 0.88, 1.05)),
        GlbMaterialSpec("mat_ar_glass", glass_ar, glass_nm, (0.04, 0.08, 0.14, 0.10), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    def _bz_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -PANEL_HW, PANEL_HW, -PANEL_HH, PANEL_HH), 0.968, 0.464, 0.016, 0.016)

    desk = offset_scale_uv(
        translate_mesh(make_beveled_box(0.600, 0.020, 0.360, 0.0022, segments=2), 0.0, -0.095, -0.018),
        0.78, 0.78, 0.05, 0.05,
    )

    # Rear tilt wedge base (420 mm wide, 80 mm rear height)
    rear_wedge = _uv_dark_wedge(translate_mesh(make_chamfered_box(PANEL_HW * 2.0, 0.080, 0.120, 0.024, 0.002, segments=2), 0.0, -0.045, -0.038))
    feet = [
        _uv_rubber(translate_mesh(make_beveled_box(0.038, 0.006, 0.028, 0.001, segments=1), sx * 0.172, -0.083, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.072, -0.004)
    ]

    bx0, by0, bx1, by1 = SCR_CUTOUT
    panel_parts = [
        _bz_uv(translate_mesh(make_chamfered_box(PANEL_HW * 2.0, PANEL_HH * 2.0, 0.018, 0.0022, 0.0014, segments=2), 0.0, 0.0, -0.004)),
        _bz_uv(translate_mesh(_slim_box(PANEL_HW * 2.0, PANEL_HH - by1, 0.006, 0.0004), 0.0, 0.5 * (PANEL_HH + by1), 0.008)),
        _bz_uv(translate_mesh(_slim_box(PANEL_HW * 2.0, by0 - (-PANEL_HH), 0.006, 0.0004), 0.0, 0.5 * (by0 - PANEL_HH), 0.008)),
        _bz_uv(translate_mesh(_slim_box(bx0 - (-PANEL_HW), SCR_H, 0.006, 0.0004), 0.5 * (-PANEL_HW + bx0), SCR_CY, 0.008)),
        _bz_uv(translate_mesh(_slim_box(PANEL_HW - bx1, SCR_H, 0.006, 0.0004), 0.5 * (bx1 + PANEL_HW), SCR_CY, 0.008)),
        # Top & bottom brushed stainless T-square guide rails
        _uv_vernier(translate_mesh(_slim_box(SCR_W + 0.016, 0.0050, 0.0040, 0.00035), 0.0, by1 + 0.0038, 0.0112)),
        _uv_vernier(translate_mesh(_slim_box(SCR_W + 0.016, 0.0050, 0.0040, 0.00035), 0.0, by0 - 0.0038, 0.0112)),
    ]
    # 4 corner Vernier L-brackets
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            cx = sx * (SCR_W * 0.5 + 0.006)
            cy = SCR_CY + sy * (SCR_H * 0.5 + 0.006)
            panel_parts.append(_uv_vernier(translate_mesh(_slim_box(0.018, 0.005, 0.0045, 0.0003), cx - sx * 0.006, cy, 0.0114)))
            panel_parts.append(_uv_vernier(translate_mesh(_slim_box(0.005, 0.018, 0.0045, 0.0003), cx, cy - sy * 0.006, 0.0114)))

    tilted = translate_mesh(rotate_mesh_x(merge_meshes(panel_parts), TILT_RAD), 0.0, PIVOT_Y, 0.0)
    mesh_chassis = merge_meshes([rear_wedge, *feet, tilted])

    # Cool-white 5600K perimeter light-spill gasket inside drafting window
    perim_parts = [
        translate_mesh(_slim_box(SCR_W + 0.004, 0.0020, 0.0018, 0.00015), 0.0, by1 + 0.0008, 0.0094),
        translate_mesh(_slim_box(SCR_W + 0.004, 0.0020, 0.0018, 0.00015), 0.0, by0 - 0.0008, 0.0094),
        translate_mesh(_slim_box(0.0020, SCR_H + 0.004, 0.0018, 0.00015), bx0 - 0.0008, SCR_CY, 0.0094),
        translate_mesh(_slim_box(0.0020, SCR_H + 0.004, 0.0018, 0.00015), bx1 + 0.0008, SCR_CY, 0.0094),
    ]
    mesh_perimeter = offset_scale_uv(
        translate_mesh(rotate_mesh_x(merge_meshes(perim_parts), TILT_RAD), 0.0, PIVOT_Y, 0.0),
        0.78, 0.78, 0.05, 0.05,
    )

    # Articulated physical 3D brushed-steel vertical cursor straightedge (`Cursor_Rule`)
    # Spans local y [-0.048 .. +0.080] (128 mm) well above the control apron at y=-0.075
    rule_parts = [
        _uv_steel_rule(translate_mesh(_slim_box(0.0042, 0.128, 0.0022, 0.0002), 0.0, 0.016, 0.0)),
        _uv_vernier(translate_mesh(_slim_box(0.014, 0.0085, 0.0052, 0.00035), 0.0, 0.078, 0.0008)),
        _uv_vernier(translate_mesh(_slim_box(0.014, 0.0085, 0.0052, 0.00035), 0.0, -0.046, 0.0008)),
        _uv_cyan_pip(translate_mesh(_slim_box(0.0012, 0.118, 0.0010, 0.0001), 0.0, 0.016, 0.0012)),
    ]
    mesh_cursor_rule = merge_meshes(rule_parts)

    # Rotary knobs & switches along bottom drafting rail
    k_prof = [(-0.002, 0.0112), (0.003, 0.0112), (0.004, 0.0098), (0.010, 0.0096), (0.0115, 0.0084), (0.0115, 0.0)]
    mesh_knob = merge_meshes([
        _uv_dark_cap(make_lathe_solid(k_prof, radial_segs=32, knurl_amp=0.00026, knurl_r_range=(2, 3))),
        _uv_cyan_pip(translate_mesh(_slim_box(0.0016, 0.0044, 0.0012, 0.00012), 0.0, 0.0038, 0.0116)),
    ])
    mesh_btn = merge_meshes([
        _uv_dark_cap(_slim_box(0.028, 0.0086, 0.0042, 0.0004)),
        _uv_cyan_pip(translate_mesh(_slim_box(0.012, 0.0013, 0.0010, 0.00012), 0.0, 0.0018, 0.0022)),
    ])

    pre_screen = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0076), 0.984, 0.968, 0.008, 0.016),
        SCR_CX, SCR_CY, 0.0,
    )
    pre_glass = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0104), 0.78, 0.78, 0.05, 0.05),
        SCR_CX, SCR_CY, 0.0,
    )
    mesh_screen = translate_mesh(rotate_mesh_x(pre_screen, TILT_RAD), 0.0, PIVOT_Y, 0.0)
    mesh_glass = translate_mesh(rotate_mesh_x(pre_glass, TILT_RAD), 0.0, PIVOT_Y, 0.0)

    for nm, m in [
        ("chassis", mesh_chassis), ("desk", desk), ("perim", mesh_perimeter),
        ("cursor_rule", mesh_cursor_rule), ("knob", mesh_knob), ("btn", mesh_btn),
        ("screen", mesh_screen), ("glass", mesh_glass),
    ]:
        assert_ccw_outward(m, f"blueprint/{nm}")

    verify_uv_and_tilt_hygiene(
        "blueprint",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_stage_desk", desk, False),
            ("mesh_backlit_perimeter", mesh_perimeter, False),
            ("mesh_cursor_rule", mesh_cursor_rule, False),
            ("mesh_knob_bp", mesh_knob, False),
            ("mesh_btn_bp", mesh_btn, False),
            ("mesh_ar_glass", mesh_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_stage_desk", desk, 1),
        GlbMeshSpec("mesh_blueprint_display", mesh_screen, 2),
        GlbMeshSpec("mesh_backlit_perimeter", mesh_perimeter, 3),
        GlbMeshSpec("mesh_cursor_rule", mesh_cursor_rule, 0),
        GlbMeshSpec("mesh_knob_bp", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_bp", mesh_btn, 0),
        GlbMeshSpec("mesh_ar_glass", mesh_glass, 4),
    ]

    tq = _quat_x(TILT_RAD)
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Blueprint", 2, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Perimeter_Backlight", 3, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_AR_Screen", 7, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Cursor_Rule", 4, _tilt_pos(0.0, 0.0, 0.0138), rotation=tq),
        GlbNodeSpec("Knob_CursorFreq", 5, _tilt_pos(-0.128, -0.072, 0.0128), rotation=tq),
        GlbNodeSpec("Knob_GridScale", 5, _tilt_pos(-0.040, -0.072, 0.0128), rotation=tq),
        GlbNodeSpec("Button_BlueprintHold", 6, _tilt_pos(0.064, -0.072, 0.0128), rotation=tq),
        GlbNodeSpec("Button_BlueprintAuto", 6, _tilt_pos(0.132, -0.072, 0.0128), rotation=tq),
    ]

    _assert_no_collider_overlap(meshes, nodes, "blueprint")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"blueprint instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "blueprint.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] blueprint.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_blueprint()
