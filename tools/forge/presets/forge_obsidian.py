"""Standalone CAD forge script for Obsidian: Cantilevered Pure-Black Optical Glass Mastering Spline Monolith.

Forges `assets/models/obsidian.glb` (410 x 170 x 26 mm stealth billet monolith):
- Diamond-chamfered jet-black anodized billet aluminum slab tilted at -18 deg X on a cantilevered gunmetal stand.
- Pure #030406 anti-reflective optical glass (`Glass_AR_Screen`) aligned identically to `Display_Obsidian`.
- Two knurled titanium rotary pucks (`Knob_ObsidianTilt`, `Knob_ObsidianLeq`) + flush keys (`Button_ObsidianHold`, `Button_ObsidianMode`).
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

TILT_RAD = math.radians(-18.0)
PIVOT_Y = 0.012
PANEL_HW = 0.205
PANEL_HH = 0.085
SCR_CX = 0.0
SCR_CY = 0.010
SCR_W = 0.348
SCR_H = 0.116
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


def _uv_stand(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


def _uv_titanium(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.09, 0.04, 0.16, 0.905)


def _uv_dark_cap(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.49, 0.905)


def _uv_recess(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.61, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.73, 0.905)


def _uv_silver_pip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.85, 0.905)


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
        raise ValueError(f"obsidian silkscreen '{text}' too close to bezel edge")
    bx0, by0, bx1, by1 = cutout
    dist = math.hypot(max(bx0 - x1, x0 - bx1, 0.0), max(by0 - y1, y0 - by1, 0.0))
    if dist < min_clearance_m:
        raise ValueError(f"obsidian silkscreen '{text}' cutout clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm")
    draw.text(
        (wx_to_px(cx_m) - tw_px * 0.5 - bb[0], wy_to_py(cy_m) - th_px * 0.5 - bb[1]),
        text,
        fill=fill,
        font=font,
    )


def _bake_obsidian_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.65 * _value_noise(uu, vv, 10, 220, 1301) + 0.35 * _value_noise(uu, vv, 48, 128, 1303)
    micro = _value_noise(uu, vv, 128, 128, 1307)

    # Jet-black anodized stealth billet aluminum
    r = 0.042 + (streak - 0.5) * 0.010
    g = 0.046 + (streak - 0.5) * 0.010
    b = 0.056 + (streak - 0.5) * 0.012
    rough = np.clip(0.24 + (streak - 0.5) * 0.08, 0.14, 0.34)
    metal = np.full_like(uu, 0.94)
    ao = 0.92 + 0.08 * micro

    in_stand = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_stand, 0.14 + (streak - 0.5) * 0.022, r)
    g = np.where(in_stand, 0.15 + (streak - 0.5) * 0.022, g)
    b = np.where(in_stand, 0.175 + (streak - 0.5) * 0.024, b)
    rough = np.where(in_stand, np.clip(0.32 + (micro - 0.5) * 0.08, 0.22, 0.44), rough)

    in_sw = (vv >= 0.89) & (vv <= 0.96)
    swatches = [
        (0.14, 0.28, (0.64, 0.67, 0.72), 0.96, 0.20),  # brushed titanium puck
        (0.47, 0.59, (0.06, 0.07, 0.09), 0.62, 0.32),  # matte black cap
        (0.59, 0.71, (0.015, 0.018, 0.024), 0.18, 0.54),  # deep recess
        (0.71, 0.83, (0.038, 0.040, 0.046), 0.04, 0.90),  # elastomer feet
        (0.83, 0.96, (0.86, 0.90, 0.96), 0.92, 0.18),  # silver index pip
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
    silver = (220, 228, 238, 255)
    muted = (156, 168, 184, 255)

    _draw_silkscreen_checked(draw, size, "OBSIDIAN  ·  MASTERING SPLINE MONOLITH", 0.0, 0.076, f_hdr, silver, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "PINK TILT", -0.132, -0.0792, f_sm, muted, SCR_CUTOUT, min_clearance_m=0.0035)
    _draw_silkscreen_checked(draw, size, "HOLD", -0.038, -0.0782, f_sm, silver, SCR_CUTOUT, min_clearance_m=0.0035)
    _draw_silkscreen_checked(draw, size, "MODE", 0.038, -0.0782, f_sm, silver, SCR_CUTOUT, min_clearance_m=0.0035)
    _draw_silkscreen_checked(draw, size, "LEQ WINDOW", 0.132, -0.0792, f_sm, muted, SCR_CUTOUT, min_clearance_m=0.0035)

    ar_png = _encode_png_bytes(np.array(img, dtype=np.uint8))
    nx, ny = _height_to_normal_rg(streak * 0.6 + micro * 0.4, 0.62)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.56 * _value_noise(uu, vv, 16, 16, 1319) + 0.44 * _value_noise(uu, vv, 64, 64, 1321)
    base = 0.042 + (n - 0.5) * 0.011
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.94, base * 0.97, base * 1.08, np.clip(0.88 + (n - 0.5) * 0.08, 0.78, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.28), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def forge_obsidian() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_obsidian_atlas(1024)
    bench_ar, bench_nm = _bake_studio_bench(256)
    disp_ar = _utility_png(0.012, 0.016, 0.024, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.012, 0.016, 0.024, 0.14, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_obsidian_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.04, 1.0),
        GlbMaterialSpec("mat_obsidian_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.12, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_ar_glass", glass_ar, glass_nm, (0.012, 0.016, 0.024, 0.13), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    def _bz_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -PANEL_HW, PANEL_HW, -PANEL_HH, PANEL_HH), 0.968, 0.464, 0.016, 0.016)

    plinth = offset_scale_uv(
        translate_mesh(make_beveled_box(0.580, 0.020, 0.340, 0.0022, segments=2), 0.0, -0.088, -0.044),
        0.78, 0.78, 0.05, 0.05,
    )

    # Cantilevered gunmetal desk stand behind the stealth billet slab
    stand_base = _uv_stand(translate_mesh(make_beveled_box(0.280, 0.016, 0.126, 0.0022, segments=2), 0.0, -0.068, -0.064))
    cant_arm = _uv_stand(translate_mesh(make_chamfered_box(0.180, 0.082, 0.044, 0.016, 0.002, segments=2), 0.0, -0.024, -0.048))
    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.036, 0.006, 0.028, 0.001, 0.001, segments=1), sx * 0.114, -0.075, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.018, -0.106)
    ]

    bx0, by0, bx1, by1 = SCR_CUTOUT
    panel_parts = [
        _bz_uv(translate_mesh(make_chamfered_box(PANEL_HW * 2.0, PANEL_HH * 2.0, 0.020, top_front_chamfer=0.0038, bevel=0.0016, segments=2), 0.0, 0.0, -0.003)),
        _bz_uv(translate_mesh(_slim_box(PANEL_HW * 2.0, PANEL_HH - by1, 0.006, 0.00045), 0.0, 0.5 * (PANEL_HH + by1), 0.010)),
        _bz_uv(translate_mesh(_slim_box(PANEL_HW * 2.0, by0 - (-PANEL_HH), 0.006, 0.00045), 0.0, 0.5 * (by0 - PANEL_HH), 0.010)),
        _bz_uv(translate_mesh(_slim_box(bx0 - (-PANEL_HW), SCR_H, 0.006, 0.00045), 0.5 * (-PANEL_HW + bx0), SCR_CY, 0.010)),
        _bz_uv(translate_mesh(_slim_box(PANEL_HW - bx1, SCR_H, 0.006, 0.00045), 0.5 * (bx1 + PANEL_HW), SCR_CY, 0.010)),
        _uv_recess(translate_mesh(_slim_box(SCR_W + 0.004, 0.0024, 0.0034, 0.0002), SCR_CX, by1 + 0.001, 0.0115)),
        _uv_recess(translate_mesh(_slim_box(SCR_W + 0.004, 0.0024, 0.0034, 0.0002), SCR_CX, by0 - 0.001, 0.0115)),
        _uv_recess(translate_mesh(_slim_box(0.0024, SCR_H + 0.004, 0.0034, 0.0002), bx0 - 0.001, SCR_CY, 0.0115)),
        _uv_recess(translate_mesh(_slim_box(0.0024, SCR_H + 0.004, 0.0034, 0.0002), bx1 + 0.001, SCR_CY, 0.0115)),
    ]
    tilted = translate_mesh(rotate_mesh_x(merge_meshes(panel_parts), TILT_RAD), 0.0, PIVOT_Y, 0.0)
    mesh_chassis = merge_meshes([stand_base, cant_arm, *feet, tilted])

    # Knurled titanium rotary pucks + flush tactile switches
    k_prof = [(-0.003, 0.0132), (0.003, 0.0132), (0.004, 0.0116), (0.011, 0.0112), (0.013, 0.0098), (0.013, 0.0)]
    mesh_knob = merge_meshes([
        _uv_titanium(make_lathe_solid(k_prof, radial_segs=32, knurl_amp=0.00028, knurl_r_range=(2, 3))),
        _uv_silver_pip(translate_mesh(_slim_box(0.0018, 0.0048, 0.0012, 0.00015), 0.0, 0.0044, 0.0132)),
    ])
    mesh_btn = merge_meshes([
        _uv_dark_cap(_slim_box(0.032, 0.0095, 0.0048, 0.00045)),
        _uv_silver_pip(translate_mesh(_slim_box(0.016, 0.0014, 0.0010, 0.00012), 0.0, 0.0020, 0.0025)),
    ])

    pre_screen = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0086), 0.984, 0.968, 0.008, 0.016),
        SCR_CX, SCR_CY, 0.0,
    )
    pre_glass = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0116), 0.78, 0.78, 0.05, 0.05),
        SCR_CX, SCR_CY, 0.0,
    )
    mesh_screen = translate_mesh(rotate_mesh_x(pre_screen, TILT_RAD), 0.0, PIVOT_Y, 0.0)
    mesh_glass = translate_mesh(rotate_mesh_x(pre_glass, TILT_RAD), 0.0, PIVOT_Y, 0.0)

    for nm, m in [("chassis", mesh_chassis), ("plinth", plinth), ("knob", mesh_knob), ("btn", mesh_btn), ("screen", mesh_screen), ("glass", mesh_glass)]:
        assert_ccw_outward(m, f"obsidian/{nm}")

    verify_uv_and_tilt_hygiene(
        "obsidian",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_stage_desk", plinth, False),
            ("mesh_knob_titanium", mesh_knob, False),
            ("mesh_btn_flush", mesh_btn, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_stage_desk", plinth, 1),
        GlbMeshSpec("mesh_knob_titanium", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_flush", mesh_btn, 0),
        GlbMeshSpec("mesh_obsidian_display", mesh_screen, 2),
        GlbMeshSpec("mesh_ar_glass", mesh_glass, 3),
    ]

    tq = _quat_x(TILT_RAD)
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Obsidian", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_AR_Screen", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_ObsidianTilt", 2, _tilt_pos(-0.132, -0.062, 0.0155), rotation=tq),
        GlbNodeSpec("Button_ObsidianHold", 3, _tilt_pos(-0.038, -0.062, 0.0148), rotation=tq),
        GlbNodeSpec("Button_ObsidianMode", 3, _tilt_pos(0.038, -0.062, 0.0148), rotation=tq),
        GlbNodeSpec("Knob_ObsidianLeq", 2, _tilt_pos(0.132, -0.062, 0.0155), rotation=tq),
    ]

    _assert_no_collider_overlap(meshes, nodes, "obsidian")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"obsidian instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "obsidian.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] obsidian.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_obsidian()
