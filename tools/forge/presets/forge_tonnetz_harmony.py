"""Standalone CAD forge script for Smoked-Crystal & Brushed-Brass Euler Tonnetz Desk Tablet.

Forges `assets/models/tonnetz-harmony.glb` (350 x 175 x 130 mm architectural glass & brass tablet):
- Beveled dark smoked-crystal drafting tablet tilted at -26 deg X on a gunmetal desk cradle.
- Sculpted brushed champagne-brass side rails & hairline display framing trim.
- Recessed 230 x 92 mm (2.5:1) optical crystal display (`Display_Tonnetz`).
- Lower harmonic apron: champagne-brass knurled `Knob_HarmonicDecay`, `Button_TriadLock`,
  `Button_FifthsGrid`, and `Knob_TonnetzSens`.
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
    clamp_non_emissive_uv,
    make_beveled_box,
    make_chamfered_box,
    make_display_quad,
    make_lathe_solid,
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

TILT_RAD = math.radians(-26.0)
PIVOT_Y = 0.008
PANEL_HW = 0.175
PANEL_HH = 0.076
SCR_CX = 0.0
SCR_CY = 0.015
SCR_W = 0.230
SCR_H = 0.092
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
    u_min, u_max = float(uv[:, 0].min()), float(uv[:, 0].max())
    v_min, v_max = float(uv[:, 1].min()), float(uv[:, 1].max())
    uv[:, 0] = (uv[:, 0] - u_min) / max(u_max - u_min, 1e-6)
    uv[:, 1] = (uv[:, 1] - v_min) / max(v_max - v_min, 1e-6)
    return MeshData(m.positions.copy(), m.normals.copy(), m.tangents.copy(), uv, m.indices.copy())


def _uv_patch(m: MeshData, su: float, sv: float, ou: float, ov: float) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), su, sv, ou, ov)


def _uv_crystal_dark(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.42, 0.30, 0.025, 0.54)


def _uv_brass_rail(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.42, 0.30, 0.545, 0.54)


def _uv_sapphire_led(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.025, 0.905)


def _uv_champagne_brass(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.145, 0.905)


def _uv_gold_led(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.330, 0.905)


def _uv_dark_cap(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.495, 0.905)


def _uv_recess(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.615, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.735, 0.905)


def _uv_gunmetal(m: MeshData) -> MeshData:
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
        raise ValueError(f"tonnetz-harmony silkscreen '{text}' too close to bezel edge")

    bx0, by0, bx1, by1 = cutout
    dist = math.hypot(max(bx0 - x1, x0 - bx1, 0.0), max(by0 - y1, y0 - by1, 0.0))
    if dist < min_clearance_m:
        raise ValueError(f"tonnetz-harmony silkscreen '{text}' cutout clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm")

    draw.text(
        (wx_to_px(cx_m) - tw_px * 0.5 - bb[0], wy_to_py(cy_m) - th_px * 0.5 - bb[1]),
        text,
        fill=fill,
        font=font,
    )


def _bake_tonnetz_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.65 * _value_noise(uu, vv, 10, 220, 1409) + 0.35 * _value_noise(uu, vv, 40, 140, 1423)
    micro = _value_noise(uu, vv, 128, 128, 1427)

    # Dark smoked-crystal architectural glass fascia
    r = 0.055 + (micro - 0.5) * 0.012
    g = 0.068 + (micro - 0.5) * 0.014
    b = 0.095 + (micro - 0.5) * 0.018
    rough = np.clip(0.14 + (micro - 0.5) * 0.05, 0.08, 0.22)
    metal = np.full_like(uu, 0.32)
    ao = 0.92 + 0.08 * micro

    in_face = vv < 0.495
    u_face = np.clip((uu - 0.016) / 0.968, 0.0, 1.0)
    v_face = np.clip((vv - 0.016) / 0.464, 0.0, 1.0)
    wx = u_face * (2.0 * PANEL_HW) - PANEL_HW
    wy = PANEL_HH - v_face * (2.0 * PANEL_HH)

    # Thin gold hairline pinstripe separating display and control apron
    in_pin = in_face & (np.abs(wy + 0.036) < 0.0008) & (np.abs(wx) < 0.144)
    r = np.where(in_pin, 0.78, r)
    g = np.where(in_pin, 0.66, g)
    b = np.where(in_pin, 0.42, b)
    metal = np.where(in_pin, 0.92, metal)

    in_scr = (
        in_face
        & (wx > SCR_CUTOUT[0] - 0.006)
        & (wx < SCR_CUTOUT[2] + 0.006)
        & (wy > SCR_CUTOUT[1] - 0.006)
        & (wy < SCR_CUTOUT[3] + 0.006)
    )
    ao = np.where(in_scr, 0.46, ao)

    # Brushed champagne-brass side rail patch (right half of middle band)
    in_brass = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_brass, 0.76 + (streak - 0.5) * 0.06, r)
    g = np.where(in_brass, 0.66 + (streak - 0.5) * 0.05, g)
    b = np.where(in_brass, 0.46 + (streak - 0.5) * 0.04, b)
    rough = np.where(in_brass, np.clip(0.24 + (streak - 0.5) * 0.07, 0.16, 0.34), rough)
    metal = np.where(in_brass, 0.96, metal)

    in_sw = (vv >= 0.89) & (vv <= 0.96)
    swatches = [
        (0.015, 0.115, (0.24, 0.66, 1.00), 0.16, 0.20),  # sapphire jewel (emissive UV zone)
        (0.135, 0.235, (0.78, 0.67, 0.46), 0.96, 0.20),  # champagne brass (< 0.30, non-emissive)
        (0.315, 0.425, (1.00, 0.82, 0.36), 0.20, 0.18),  # champagne-gold LED (emissive UV zone)
        (0.485, 0.585, (0.10, 0.12, 0.15), 0.52, 0.34),  # dark smoked cap
        (0.605, 0.705, (0.025, 0.032, 0.048), 0.20, 0.52),  # inner optical recess
        (0.725, 0.825, (0.045, 0.048, 0.055), 0.04, 0.90),  # elastomer feet
        (0.845, 0.945, (0.20, 0.22, 0.26), 0.88, 0.34),  # dark gunmetal cradle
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
    brass_ink = (232, 206, 148, 255)
    sapphire_ink = (118, 198, 255, 255)
    white = (232, 240, 248, 255)

    _draw_silkscreen_checked(draw, size, "EULER TONNETZ  ·  HARMONIC LATTICE", 0.0, 0.068, f_hdr, brass_ink, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "DECAY", -0.104, -0.069, f_sm, brass_ink, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "TRIAD", -0.036, -0.069, f_sm, white, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "FIFTHS", 0.036, -0.069, f_sm, sapphire_ink, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "SENS", 0.104, -0.069, f_sm, brass_ink, SCR_CUTOUT)

    ar_png = _encode_png_bytes(np.array(img, dtype=np.uint8))
    nx, ny = _height_to_normal_rg(streak * 0.55 + micro * 0.45, 0.68)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_slate_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.56 * _value_noise(uu, vv, 18, 18, 1429) + 0.44 * _value_noise(uu, vv, 64, 64, 1433)
    base = 0.044 + (n - 0.5) * 0.011
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.93, base * 0.97, base * 1.08, np.clip(0.89 + (n - 0.5) * 0.08, 0.8, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.30), np.full_like(uu, 0.03), 0.90 + 0.10 * n)),
    )


def forge_tonnetz_harmony() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_tonnetz_atlas(1024)
    bench_ar, bench_nm = _bake_slate_bench(256)
    disp_ar = _utility_png(0.01, 0.02, 0.05, 0.16, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.05, 0.12, 0.14, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_tonnetz_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.05, 1.0),
        GlbMaterialSpec("mat_tonnetz_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.15, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_ar_glass", glass_ar, glass_nm, (0.02, 0.05, 0.11, 0.13), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    def _bz_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -PANEL_HW, PANEL_HW, -PANEL_HH, PANEL_HH), 0.968, 0.464, 0.016, 0.016)

    plinth = clamp_non_emissive_uv(translate_mesh(make_beveled_box(0.550, 0.020, 0.340, 0.0022, segments=2), 0.0, -0.076, -0.044))

    # Dark gunmetal sculptural tablet desk cradle
    cradle = _uv_gunmetal(translate_mesh(make_chamfered_box(0.300, 0.078, 0.128, 0.024, 0.003, segments=2), 0.0, -0.019, -0.060))
    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.036, 0.009, 0.030, 0.001, 0.001, segments=1), sx * 0.128, -0.0615, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.016, -0.104)
    ]

    bx0, by0, bx1, by1 = SCR_CUTOUT
    panel_parts = [
        # Smoked-crystal slab core
        _bz_uv(translate_mesh(make_chamfered_box(0.306, 0.152, 0.022, top_front_chamfer=0.0035, bevel=0.0015, segments=2), 0.0, 0.0, -0.005)),
        _bz_uv(translate_mesh(_slim_box(0.306, PANEL_HH - by1, 0.006, 0.00045), 0.0, 0.5 * (PANEL_HH + by1), 0.0085)),
        _bz_uv(translate_mesh(_slim_box(0.306, by0 - (-PANEL_HH), 0.006, 0.00045), 0.0, 0.5 * (by0 - PANEL_HH), 0.0085)),
        _bz_uv(translate_mesh(_slim_box(bx0 - (-0.153), SCR_H, 0.006, 0.00045), 0.5 * (-0.153 + bx0), SCR_CY, 0.0085)),
        _bz_uv(translate_mesh(_slim_box(0.153 - bx1, SCR_H, 0.006, 0.00045), 0.5 * (bx1 + 0.153), SCR_CY, 0.0085)),
        # Hairline brushed champagne-brass inner screen bezel frame
        _uv_champagne_brass(translate_mesh(_slim_box(SCR_W + 0.006, 0.0026, 0.0036, 0.00025), SCR_CX, by1 + 0.0011, 0.0102)),
        _uv_champagne_brass(translate_mesh(_slim_box(SCR_W + 0.006, 0.0026, 0.0036, 0.00025), SCR_CX, by0 - 0.0011, 0.0102)),
        _uv_champagne_brass(translate_mesh(_slim_box(0.0026, SCR_H + 0.006, 0.0036, 0.00025), bx0 - 0.0011, SCR_CY, 0.0102)),
        _uv_champagne_brass(translate_mesh(_slim_box(0.0026, SCR_H + 0.006, 0.0036, 0.00025), bx1 + 0.0011, SCR_CY, 0.0102)),
        # Sculpted brushed champagne-brass side rails (22 mm wide flanking crystal slab -> 350 mm total width)
        _uv_brass_rail(translate_mesh(make_chamfered_box(0.022, 0.156, 0.028, 0.003, 0.0018, segments=2), -0.164, 0.0, -0.001)),
        _uv_brass_rail(translate_mesh(make_chamfered_box(0.022, 0.156, 0.028, 0.003, 0.0018, segments=2), 0.164, 0.0, -0.001)),
    ]
    tilted = translate_mesh(rotate_mesh_x(merge_meshes(panel_parts), TILT_RAD), 0.0, PIVOT_Y, 0.0)
    mesh_chassis = merge_meshes([cradle, *feet, tilted])
    assert_ccw_outward(mesh_chassis, "tonnetz-harmony/mesh_chassis")

    # Champagne-brass knurled rotary encoders
    k_prof = [(-0.003, 0.0138), (0.004, 0.0138), (0.005, 0.0120), (0.014, 0.0115), (0.016, 0.0098), (0.016, 0.0)]
    mesh_knob = merge_meshes([
        _uv_dark_cap(make_lathe_solid(k_prof, radial_segs=56, knurl_amp=0.00028, knurl_r_range=(2, 3))),
        _uv_champagne_brass(translate_mesh(make_lathe_solid([(0.0155, 0.0084), (0.0170, 0.0084), (0.0170, 0.0)], radial_segs=56), 0.0, 0.0, 0.0)),
        _uv_gold_led(translate_mesh(_slim_box(0.0020, 0.0054, 0.0014, 0.00015), 0.0, 0.0052, 0.0173)),
    ])
    btn_triad = merge_meshes([
        _uv_dark_cap(_slim_box(0.030, 0.010, 0.0052, 0.0005)),
        _uv_gold_led(translate_mesh(_slim_box(0.018, 0.0018, 0.0012, 0.00015), 0.0, 0.0022, 0.0027)),
    ])
    btn_fifths = merge_meshes([
        _uv_dark_cap(_slim_box(0.030, 0.010, 0.0052, 0.0005)),
        _uv_sapphire_led(translate_mesh(_slim_box(0.018, 0.0018, 0.0012, 0.00015), 0.0, 0.0022, 0.0027)),
    ])

    pre_tilt_screen = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0076), 0.984, 0.968, 0.008, 0.016),
        SCR_CX, SCR_CY, 0.0,
    )
    mesh_screen = translate_mesh(rotate_mesh_x(pre_tilt_screen, TILT_RAD), 0.0, PIVOT_Y, 0.0)
    pre_tilt_glass = translate_mesh(
        remap_glass_safe_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0106)),
        SCR_CX, SCR_CY, 0.0,
    )
    mesh_glass = translate_mesh(rotate_mesh_x(pre_tilt_glass, TILT_RAD), 0.0, PIVOT_Y, 0.0)
    for nm, m in [("plinth", plinth), ("knob", mesh_knob), ("triad", btn_triad), ("fifths", btn_fifths), ("screen", mesh_screen), ("glass", mesh_glass)]:
        assert_ccw_outward(m, f"tonnetz-harmony/{nm}")

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_plinth", plinth, 1),
        GlbMeshSpec("mesh_knob_brass_cap", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_triad_cap", btn_triad, 0),
        GlbMeshSpec("mesh_btn_fifths_cap", btn_fifths, 0),
        GlbMeshSpec("mesh_tonnetz_display", mesh_screen, 2),
        GlbMeshSpec("mesh_ar_glass", mesh_glass, 3),
    ]

    tq = _quat_x(TILT_RAD)
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Tonnetz", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_AR_Screen", 6, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_HarmonicDecay", 2, _tilt_pos(-0.104, -0.052, 0.0148), rotation=tq),
        GlbNodeSpec("Button_TriadLock", 3, _tilt_pos(-0.036, -0.052, 0.0142), rotation=tq),
        GlbNodeSpec("Button_FifthsGrid", 4, _tilt_pos(0.036, -0.052, 0.0142), rotation=tq),
        GlbNodeSpec("Knob_TonnetzSens", 2, _tilt_pos(0.104, -0.052, 0.0148), rotation=tq),
    ]

    verify_uv_and_tilt_hygiene(
        "tonnetz-harmony",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_plinth", plinth, False),
            ("mesh_ar_glass", mesh_glass, False),
        ],
        pre_tilt_screen=pre_tilt_screen,
        pre_tilt_glass=pre_tilt_glass,
    )
    _assert_no_collider_overlap(meshes, nodes, "tonnetz-harmony")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"tonnetz-harmony instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "tonnetz-harmony.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] tonnetz-harmony.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_tonnetz_harmony()
