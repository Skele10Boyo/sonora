"""Standalone CAD forge script for Logarithmic Mastering Rolling Spectrogram Console.

Forges `assets/models/spectrogram.glb` (380 x 155 x 125 mm panoramic mastering bridge):
- Wide low-profile brushed titanium-black display bridge tilted back at -24 deg X.
- Sculpted obsidian side cheeks, elastomer feet, and rear AES/XLR bulkheads.
- Recessed 246 x 82 mm (3:1) beveled optical glass display (`Display_Spectrogram`).
- Left wing: knurled `Knob_FreqZoom` encoder + tactile `Button_SpecPalette` key.
- Right wing: knurled `Knob_FloorThresh` encoder + tactile `Button_SpecHold` key.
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

TILT_RAD = math.radians(-24.0)
PIVOT_Y = 0.008
PANEL_HW = 0.190
PANEL_HH = 0.068
SCR_CX = 0.0
SCR_CY = 0.002
SCR_W = 0.246
SCR_H = 0.082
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


def _uv_ti_black(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.42, 0.30, 0.025, 0.54)


def _uv_obsidian(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.42, 0.30, 0.545, 0.54)


def _uv_coral_led(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.330, 0.905)


def _uv_machined_ti(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.145, 0.905)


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
        raise ValueError(f"spectrogram silkscreen '{text}' too close to bezel edge")

    bx0, by0, bx1, by1 = cutout
    dist = math.hypot(max(bx0 - x1, x0 - bx1, 0.0), max(by0 - y1, y0 - by1, 0.0))
    if dist < min_clearance_m:
        raise ValueError(f"spectrogram silkscreen '{text}' cutout clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm")

    draw.text(
        (wx_to_px(cx_m) - tw_px * 0.5 - bb[0], wy_to_py(cy_m) - th_px * 0.5 - bb[1]),
        text,
        fill=fill,
        font=font,
    )


def _bake_spec_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.68 * _value_noise(uu, vv, 8, 220, 1103) + 0.32 * _value_noise(uu, vv, 36, 160, 1109)
    micro = _value_noise(uu, vv, 128, 128, 1117)

    # Brushed titanium-black fascia
    base = 0.115 + (streak - 0.5) * 0.026
    r, g, b = base * 0.96, base * 0.97, base * 1.06
    rough = np.clip(0.28 + (streak - 0.5) * 0.09, 0.18, 0.40)
    metal = np.full_like(uu, 0.90)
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

    # Magma-inspired subtle hairline pinstripes framing the display
    in_line = in_face & ((np.abs(wy - 0.050) < 0.0009) | (np.abs(wy + 0.047) < 0.0009)) & (np.abs(wx) < 0.130)
    r = np.where(in_line, 0.72, r)
    g = np.where(in_line, 0.28, g)
    b = np.where(in_line, 0.34, b)

    in_obs = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_obs, 0.052 + (micro - 0.5) * 0.010, r)
    g = np.where(in_obs, 0.054 + (micro - 0.5) * 0.010, g)
    b = np.where(in_obs, 0.066 + (micro - 0.5) * 0.012, b)
    rough = np.where(in_obs, 0.24, rough)
    metal = np.where(in_obs, 0.36, metal)

    in_sw = (vv >= 0.89) & (vv <= 0.96)
    swatches = [
        (0.135, 0.235, (0.68, 0.71, 0.76), 0.95, 0.20),  # machined titanium
        (0.315, 0.425, (1.00, 0.46, 0.26), 0.15, 0.20),  # magma coral LED accent (emissive UV zone)
        (0.485, 0.585, (0.12, 0.13, 0.16), 0.52, 0.36),  # dark knurled cap
        (0.605, 0.705, (0.03, 0.04, 0.06), 0.20, 0.56),  # inner optical recess
        (0.725, 0.825, (0.045, 0.048, 0.055), 0.04, 0.90),  # elastomer feet
        (0.845, 0.945, (0.76, 0.78, 0.82), 0.96, 0.17),  # chrome rear XLR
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
    white = (232, 238, 246, 255)
    coral = (255, 138, 86, 255)
    cream = (252, 244, 198, 255)

    _draw_silkscreen_checked(draw, size, "MASTERING LOG SPECTROGRAM  ·  20 Hz–20 kHz", 0.0, 0.056, f_hdr, white, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "90 dB MAGMA LUT  ·  64-BAND ALIGNED RTA", 0.0, -0.053, f_sm, coral, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "ZOOM", -0.156, 0.046, f_sm, white, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "LUT", -0.156, -0.004, f_sm, coral, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "FLOOR", 0.156, 0.046, f_sm, white, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "HOLD", 0.156, -0.004, f_sm, cream, SCR_CUTOUT)

    ar_png = _encode_png_bytes(np.array(img, dtype=np.uint8))
    nx, ny = _height_to_normal_rg(streak * 0.74 + micro * 0.26, 0.85)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_slate_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.56 * _value_noise(uu, vv, 18, 18, 1123) + 0.44 * _value_noise(uu, vv, 64, 64, 1129)
    base = 0.044 + (n - 0.5) * 0.011
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.93, base * 0.97, base * 1.08, np.clip(0.89 + (n - 0.5) * 0.08, 0.8, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.30), np.full_like(uu, 0.03), 0.90 + 0.10 * n)),
    )


def forge_spectrogram() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_spec_atlas(1024)
    bench_ar, bench_nm = _bake_slate_bench(256)
    disp_ar = _utility_png(0.02, 0.02, 0.04, 0.16, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.03, 0.04, 0.07, 0.14, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_spectrogram_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.05, 1.0),
        GlbMaterialSpec("mat_spectrogram_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.15, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_ar_glass", glass_ar, glass_nm, (0.03, 0.04, 0.08, 0.14), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    def _bz_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -PANEL_HW, PANEL_HW, -PANEL_HH, PANEL_HH), 0.968, 0.464, 0.016, 0.016)

    plinth = clamp_non_emissive_uv(translate_mesh(make_beveled_box(0.580, 0.020, 0.320, 0.0022, segments=2), 0.0, -0.070, -0.046))

    # Low-profile obsidian cradle & sculpted side cheeks behind tilted panoramic bridge
    cradle = _uv_obsidian(translate_mesh(make_chamfered_box(0.360, 0.072, 0.118, 0.022, 0.003, segments=2), 0.0, -0.016, -0.058))
    cheek_l = _uv_obsidian(translate_mesh(make_chamfered_box(0.018, 0.116, 0.126, 0.018, 0.002, segments=2), -0.188, -0.002, -0.044))
    cheek_r = _uv_obsidian(translate_mesh(make_chamfered_box(0.018, 0.116, 0.126, 0.018, 0.002, segments=2), 0.188, -0.002, -0.044))
    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.038, 0.010, 0.030, 0.001, 0.001, segments=1), sx * 0.156, -0.055, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.018, -0.098)
    ]
    # Rear balanced XLR bulkhead pair
    xlr_l = _uv_chrome(translate_mesh(
        rotate_mesh_x(make_lathe_solid([(0.0, 0.010), (0.009, 0.010), (0.009, 0.0)], radial_segs=16), math.pi),
        -0.088, -0.012, -0.116,
    ))
    xlr_r = _uv_chrome(translate_mesh(
        rotate_mesh_x(make_lathe_solid([(0.0, 0.010), (0.009, 0.010), (0.009, 0.0)], radial_segs=16), math.pi),
        0.088, -0.012, -0.116,
    ))

    bx0, by0, bx1, by1 = SCR_CUTOUT
    panel_parts = [
        _bz_uv(translate_mesh(make_chamfered_box(0.380, 0.136, 0.028, top_front_chamfer=0.004, bevel=0.0016, segments=2), 0.0, 0.0, -0.007)),
        _bz_uv(translate_mesh(_slim_box(0.380, PANEL_HH - by1, 0.007, 0.0005), 0.0, 0.5 * (PANEL_HH + by1), 0.0095)),
        _bz_uv(translate_mesh(_slim_box(0.380, by0 - (-PANEL_HH), 0.007, 0.0005), 0.0, 0.5 * (by0 - PANEL_HH), 0.0095)),
        _bz_uv(translate_mesh(_slim_box(bx0 - (-PANEL_HW), SCR_H, 0.007, 0.0005), 0.5 * (-PANEL_HW + bx0), SCR_CY, 0.0095)),
        _bz_uv(translate_mesh(_slim_box(PANEL_HW - bx1, SCR_H, 0.007, 0.0005), 0.5 * (bx1 + PANEL_HW), SCR_CY, 0.0095)),
        _uv_recess(make_recessed_bezel_rim(SCR_W, SCR_H, rim_w=0.0026, depth=0.004, cx=SCR_CX, cy=SCR_CY, cz=0.011, chamfer=0.0004)),
    ]
    tilted = translate_mesh(rotate_mesh_x(merge_meshes(panel_parts), TILT_RAD), 0.0, PIVOT_Y, 0.0)
    mesh_chassis = merge_meshes([cradle, cheek_l, cheek_r, *feet, xlr_l, xlr_r, tilted])
    assert_ccw_outward(mesh_chassis, "spectrogram/mesh_chassis")

    k_prof = [(-0.003, 0.0152), (0.004, 0.0152), (0.006, 0.0132), (0.016, 0.0128), (0.018, 0.0110), (0.018, 0.0)]
    mesh_knob = merge_meshes([
        _uv_dark_cap(make_lathe_solid(k_prof, radial_segs=56, knurl_amp=0.00030, knurl_r_range=(2, 3))),
        _uv_machined_ti(translate_mesh(make_lathe_solid([(0.0174, 0.0094), (0.0190, 0.0094), (0.0190, 0.0)], radial_segs=56), 0.0, 0.0, 0.0)),
        _uv_coral_led(translate_mesh(_slim_box(0.0022, 0.0056, 0.0015, 0.00018), 0.0, 0.0056, 0.0194)),
    ])
    mesh_btn = merge_meshes([
        _uv_dark_cap(_slim_box(0.026, 0.011, 0.0056, 0.0006)),
        _uv_coral_led(translate_mesh(_slim_box(0.016, 0.0018, 0.0012, 0.00015), 0.0, 0.0026, 0.0029)),
    ])
    assert_ccw_outward(mesh_knob, "spectrogram/mesh_knob")
    assert_ccw_outward(mesh_btn, "spectrogram/mesh_btn")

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
    assert_ccw_outward(plinth, "spectrogram/plinth")
    assert_ccw_outward(mesh_screen, "spectrogram/mesh_screen")
    assert_ccw_outward(mesh_glass, "spectrogram/mesh_glass")

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_plinth", plinth, 1),
        GlbMeshSpec("mesh_knob_spec_cap", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_spec_cap", mesh_btn, 0),
        GlbMeshSpec("mesh_spectrogram_display", mesh_screen, 2),
        GlbMeshSpec("mesh_ar_glass", mesh_glass, 3),
    ]

    tq = _quat_x(TILT_RAD)
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Spectrogram", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_AR_Screen", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_FreqZoom", 2, _tilt_pos(-0.156, 0.020, 0.0160), rotation=tq),
        GlbNodeSpec("Button_SpecPalette", 3, _tilt_pos(-0.156, -0.026, 0.0154), rotation=tq),
        GlbNodeSpec("Knob_FloorThresh", 2, _tilt_pos(0.156, 0.020, 0.0160), rotation=tq),
        GlbNodeSpec("Button_SpecHold", 3, _tilt_pos(0.156, -0.026, 0.0154), rotation=tq),
    ]

    verify_uv_and_tilt_hygiene(
        "spectrogram",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_plinth", plinth, False),
            ("mesh_ar_glass", mesh_glass, False),
        ],
        pre_tilt_screen=pre_tilt_screen,
        pre_tilt_glass=pre_tilt_glass,
    )
    _assert_no_collider_overlap(meshes, nodes, "spectrogram")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"spectrogram instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "spectrogram.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] spectrogram.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_spectrogram()
