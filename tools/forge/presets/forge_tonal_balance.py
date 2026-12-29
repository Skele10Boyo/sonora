"""Standalone CAD forge script for Mastering Tonal Balance Target Reference Console.

Forges `assets/models/tonal-balance.glb` (360 x 150 x 120 mm dark-titanium & obsidian wedge):
- Sleek brushed titanium & obsidian mastering wedge tilted back at 25 deg on elastomer feet.
- Recessed 245 x 98 mm (2.5:1) AR glass display for target corridors + 1/3-octave spline.
- Top-bezel tactile target-profile buttons (`Button_Modern`, `Button_Acoustic`, `Button_Club`).
- Right-side precision machined titanium rotary trim encoder (`Knob_MasterTrim`).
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

TILT_RAD = math.radians(-25.0)
PIVOT_Y = 0.008
PANEL_HW = 0.180
PANEL_HH = 0.070
SCR_CX = -0.028
SCR_CY = -0.008
SCR_W = 0.245
SCR_H = 0.098
SCR_CUTOUT = (SCR_CX - SCR_W * 0.5, SCR_CY - SCR_H * 0.5, SCR_CX + SCR_W * 0.5, SCR_CY + SCR_H * 0.5)

PROFILE_BTNS = [
    ("Button_Modern", -0.094, 0.052),
    ("Button_Acoustic", -0.028, 0.052),
    ("Button_Club", 0.038, 0.052),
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


def _uv_titanium(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.42, 0.30, 0.025, 0.54)


def _uv_obsidian(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.42, 0.30, 0.545, 0.54)


def _uv_emerald_led(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.025, 0.905)


def _uv_btn_cap(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.145, 0.905)


def _uv_machined_ti(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.625, 0.905)


def _uv_recess(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.745, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.505, 0.905)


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
        raise ValueError(f"tonal-balance silkscreen '{text}' too close to bezel edge")

    bx0, by0, bx1, by1 = cutout
    dist = math.hypot(max(bx0 - x1, x0 - bx1, 0.0), max(by0 - y1, y0 - by1, 0.0))
    if dist < min_clearance_m:
        raise ValueError(f"tonal-balance silkscreen '{text}' cutout clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm")

    draw.text(
        (wx_to_px(cx_m) - tw_px * 0.5 - bb[0], wy_to_py(cy_m) - th_px * 0.5 - bb[1]),
        text,
        fill=fill,
        font=font,
    )


def _bake_tonal_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.64 * _value_noise(uu, vv, 8, 224, 503) + 0.36 * _value_noise(uu, vv, 28, 160, 509)
    micro = _value_noise(uu, vv, 96, 96, 521)

    # Dark titanium front face
    r = 0.145 + (streak - 0.5) * 0.025
    g = 0.155 + (streak - 0.5) * 0.026
    b = 0.178 + (streak - 0.5) * 0.028
    rough = np.clip(0.24 + (streak - 0.5) * 0.08, 0.16, 0.36)
    metal = np.full_like(uu, 0.94)
    ao = 0.90 + 0.10 * micro

    in_face = vv < 0.495
    u_face = np.clip((uu - 0.016) / 0.968, 0.0, 1.0)
    v_face = np.clip((vv - 0.016) / 0.464, 0.0, 1.0)
    wx = u_face * (2.0 * PANEL_HW) - PANEL_HW
    wy = PANEL_HH - v_face * (2.0 * PANEL_HH)

    in_scr = (
        in_face
        & (wx > SCR_CUTOUT[0] - 0.006)
        & (wx < SCR_CUTOUT[2] + 0.006)
        & (wy > SCR_CUTOUT[1] - 0.006)
        & (wy < SCR_CUTOUT[3] + 0.006)
    )
    ao = np.where(in_scr, 0.46, ao)

    # Obsidian rear wedge patch
    in_obs = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_obs, 0.052 + (micro - 0.5) * 0.010, r)
    g = np.where(in_obs, 0.058 + (micro - 0.5) * 0.012, g)
    b = np.where(in_obs, 0.068 + (micro - 0.5) * 0.014, b)
    rough = np.where(in_obs, 0.14, rough)
    metal = np.where(in_obs, 0.25, metal)

    in_sw = (vv >= 0.89) & (vv <= 0.96)
    swatches = [
        (0.015, 0.115, (0.14, 0.92, 0.68), 0.15, 0.20),  # emerald-teal target LED
        (0.135, 0.235, (0.12, 0.13, 0.16), 0.55, 0.34),  # button cap
        (0.615, 0.715, (0.58, 0.61, 0.67), 0.96, 0.18),  # machined titanium trim knob (safe)
        (0.735, 0.835, (0.03, 0.04, 0.055), 0.22, 0.56),  # dark inner recess (safe)
        (0.495, 0.595, (0.044, 0.048, 0.056), 0.04, 0.90),  # elastomer feet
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
    f_lbl = _load_font(10)
    white = (232, 240, 248, 255)
    teal = (54, 232, 184, 255)

    # Clear of top bezel edge & top screen cutout edge (+0.041)
    _draw_silkscreen_checked(draw, size, "MODERN", -0.094, 0.062, f_lbl, teal, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "ACOUSTIC", -0.028, 0.062, f_lbl, white, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "CLUB", 0.038, 0.062, f_lbl, white, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "MASTER", 0.134, -0.040, f_lbl, white, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "TRIM", 0.134, -0.052, f_lbl, teal, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "TONAL", 0.134, 0.055, f_lbl, white, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "REF", 0.134, 0.044, f_lbl, teal, SCR_CUTOUT)

    ar_png = _encode_png_bytes(np.array(img, dtype=np.uint8))
    nx, ny = _height_to_normal_rg(streak * 0.72 + micro * 0.28, 0.85)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_slate_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.56 * _value_noise(uu, vv, 18, 18, 541) + 0.44 * _value_noise(uu, vv, 64, 64, 547)
    base = 0.045 + (n - 0.5) * 0.011
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.93, base * 0.97, base * 1.08, np.clip(0.89 + (n - 0.5) * 0.08, 0.8, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.30), np.full_like(uu, 0.03), 0.90 + 0.10 * n)),
    )


def forge_tonal_balance() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_tonal_atlas(1024)
    bench_ar, bench_nm = _bake_slate_bench(256)
    disp_ar = _utility_png(0.02, 0.04, 0.06, 0.16, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.06, 0.10, 0.15, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_obsidian_titanium_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.05, 1.0),
        GlbMaterialSpec("mat_tonal_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.15, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_ar_glass", glass_ar, glass_nm, (0.02, 0.06, 0.11, 0.15), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    def _bz_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -PANEL_HW, PANEL_HW, -PANEL_HH, PANEL_HH), 0.968, 0.464, 0.016, 0.016)

    plinth = clamp_non_emissive_uv(translate_mesh(make_beveled_box(0.560, 0.020, 0.320, 0.0022, segments=2), 0.0, -0.072, -0.032))

    # Obsidian rear support cradle wedge resting cleanly on plinth top (-0.062)
    cradle = _uv_obsidian(translate_mesh(make_chamfered_box(0.352, 0.078, 0.132, 0.024, 0.003, segments=2), 0.0, -0.017, -0.052))
    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.038, 0.010, 0.030, 0.001, 0.001, segments=1), sx * 0.145, -0.057, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.004, -0.098)
    ]

    # Tilted dark-titanium mastering front fascia (-25 deg X)
    bx0, by0, bx1, by1 = SCR_CUTOUT
    panel_parts = [
        _bz_uv(translate_mesh(make_chamfered_box(0.360, 0.140, 0.026, top_front_chamfer=0.004, bevel=0.0015, segments=2), 0.0, 0.0, -0.006)),
        _bz_uv(translate_mesh(_slim_box(0.360, PANEL_HH - by1, 0.007, 0.0005), 0.0, 0.5 * (PANEL_HH + by1), 0.0095)),
        _bz_uv(translate_mesh(_slim_box(0.360, by0 - (-PANEL_HH), 0.007, 0.0005), 0.0, 0.5 * (by0 - PANEL_HH), 0.0095)),
        _bz_uv(translate_mesh(_slim_box(bx0 - (-PANEL_HW), SCR_H, 0.007, 0.0005), 0.5 * (-PANEL_HW + bx0), SCR_CY, 0.0095)),
        _bz_uv(translate_mesh(_slim_box(PANEL_HW - bx1, SCR_H, 0.007, 0.0005), 0.5 * (bx1 + PANEL_HW), SCR_CY, 0.0095)),
        _uv_recess(make_recessed_bezel_rim(SCR_W, SCR_H, rim_w=0.0026, depth=0.004, cx=SCR_CX, cy=SCR_CY, cz=0.0110, chamfer=0.0004)),
    ]
    knob_halo = _uv_emerald_led(translate_mesh(make_lathe_solid([(0.0, 0.0235), (0.0022, 0.0235), (0.0022, 0.0215), (0.0, 0.0215)], radial_segs=56), 0.134, -0.006, 0.0124))
    mesh_accent_emitter = translate_mesh(rotate_mesh_x(knob_halo, TILT_RAD), 0.0, PIVOT_Y, 0.0)
    assert_ccw_outward(mesh_accent_emitter, "tonal-balance/mesh_accent_emitter")
    tilted = translate_mesh(rotate_mesh_x(merge_meshes(panel_parts), TILT_RAD), 0.0, PIVOT_Y, 0.0)
    mesh_chassis = merge_meshes([cradle, *feet, tilted])
    assert_ccw_outward(mesh_chassis, "tonal-balance/mesh_chassis")

    # Reusable tactile top-bezel profile button (`MODERN` / `ACOUSTIC` / `CLUB`)
    mesh_btn = merge_meshes([
        _uv_btn_cap(_slim_box(0.038, 0.0082, 0.0052, 0.0006)),
        _uv_emerald_led(translate_mesh(_slim_box(0.026, 0.0018, 0.0012, 0.00015), 0.0, 0.0020, 0.0027)),
    ])
    assert_ccw_outward(mesh_btn, "tonal-balance/mesh_btn")

    # Precision machined titanium master trim encoder
    k_prof = [(-0.004, 0.0215), (0.005, 0.0215), (0.007, 0.0195), (0.018, 0.0190), (0.021, 0.0170), (0.021, 0.0)]
    mesh_knob = merge_meshes([
        _uv_btn_cap(make_lathe_solid(k_prof, radial_segs=56, knurl_amp=0.00032, knurl_r_range=(2, 3))),
        _uv_machined_ti(translate_mesh(make_lathe_solid([(0.0205, 0.0156), (0.0222, 0.0156), (0.0222, 0.0)], radial_segs=56), 0.0, 0.0, 0.0)),
        _uv_emerald_led(translate_mesh(_slim_box(0.0024, 0.0072, 0.0016, 0.0002), 0.0, 0.0102, 0.0226)),
    ])
    assert_ccw_outward(mesh_knob, "tonal-balance/mesh_knob")

    mesh_screen = translate_mesh(
        rotate_mesh_x(translate_mesh(offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0085), 0.984, 0.968, 0.008, 0.016), SCR_CX, SCR_CY, 0.0), TILT_RAD),
        0.0, PIVOT_Y, 0.0,
    )
    pre_tilt_screen = translate_mesh(offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0085), 0.984, 0.968, 0.008, 0.016), SCR_CX, SCR_CY, 0.0)
    pre_tilt_glass = translate_mesh(remap_glass_safe_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0115)), SCR_CX, SCR_CY, 0.0)
    mesh_glass = translate_mesh(rotate_mesh_x(pre_tilt_glass, TILT_RAD), 0.0, PIVOT_Y, 0.0)
    assert_ccw_outward(plinth, "tonal-balance/plinth")
    assert_ccw_outward(mesh_screen, "tonal-balance/mesh_screen")
    assert_ccw_outward(mesh_glass, "tonal-balance/mesh_glass")

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_plinth", plinth, 1),
        GlbMeshSpec("mesh_btn_profile_cap", mesh_btn, 0),
        GlbMeshSpec("mesh_knob_trim_cap", mesh_knob, 0),
        GlbMeshSpec("mesh_tonal_display", mesh_screen, 2),
        GlbMeshSpec("mesh_ar_glass", mesh_glass, 3),
        GlbMeshSpec("mesh_accent_emitter", mesh_accent_emitter, 0),
    ]

    tq = _quat_x(TILT_RAD)
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Accent_Emitter", 6, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_TonalBalance", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_AR_Screen", 5, (0.0, 0.0, 0.0)),
        *[GlbNodeSpec(name, 2, _tilt_pos(bx, by, 0.0148), rotation=tq) for name, bx, by in PROFILE_BTNS],
        GlbNodeSpec("Knob_MasterTrim", 3, _tilt_pos(0.134, -0.006, 0.0168), rotation=tq),
    ]

    verify_uv_and_tilt_hygiene(
        "tonal-balance",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_plinth", plinth, False),
            ("mesh_accent_emitter", mesh_accent_emitter, True),
            ("mesh_ar_glass", mesh_glass, False),
        ],
        pre_tilt_screen=pre_tilt_screen,
        pre_tilt_glass=pre_tilt_glass,
    )
    _assert_no_collider_overlap(meshes, nodes, "tonal-balance")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"tonal-balance instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "tonal-balance.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] tonal-balance.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_tonal_balance()
