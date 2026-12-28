"""Procedural CAD forge for `ridge-horizon` — Copper-Obsidian Shadowbox & 28-Slice Isometric Relief.

Envelope: 390 x 195 x 100 mm deep-recessed matte-obsidian & brushed-copper gallery shadowbox bezel
with angled inner copper calibration ticks and front SLICE SPEED & ELEVATION encoders.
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

PANEL_W = 0.390
PANEL_H = 0.195
PANEL_HW = PANEL_W * 0.5
PANEL_HH = PANEL_H * 0.5
CAB_D = 0.100
SCR_W = 0.324
SCR_H = 0.130
SCR_CY = 0.014
SCR_CUTOUT = (-SCR_W * 0.5, SCR_CY - SCR_H * 0.5, SCR_W * 0.5, SCR_CY + SCR_H * 0.5)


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


def _uv_obsidian(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


def _uv_copper(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


# Safe auxiliary swatch band inside v in [0.905..0.945]
def _uv_copper_knob(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.15, 0.905)


def _uv_cyan_pip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.48, 0.905)


def _uv_dark_cap(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.60, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.72, 0.905)


def _uv_tick_cu(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.84, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0003) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _assert_no_collider_overlap(meshes: list[GlbMeshSpec], nodes: list[GlbNodeSpec], label: str) -> None:
    prefixes = ("Knob_", "Button_", "Fader_", "Touch_", "Cursor_Rule")
    aabbs: list[tuple[str, np.ndarray, np.ndarray]] = []
    for n in nodes:
        if not n.name.startswith(prefixes):
            continue
        pos = meshes[n.mesh_index].mesh.positions * np.array(n.scale, dtype=np.float32)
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
    tw_m = (tw_px / size) * (PANEL_W / 0.968)
    th_m = (th_px / size) * (PANEL_H / 0.464)
    x0, x1 = cx_m - tw_m * 0.5, cx_m + tw_m * 0.5
    y0, y1 = cy_m - th_m * 0.5, cy_m + th_m * 0.5
    if (
        x0 + PANEL_HW < min_clearance_m
        or PANEL_HW - x1 < min_clearance_m
        or y0 + PANEL_HH < min_clearance_m
        or PANEL_HH - y1 < min_clearance_m
    ):
        raise ValueError(f"ridge-horizon silkscreen '{text}' violates {min_clearance_m*1000:.1f} mm bezel clearance")
    bx0, by0, bx1, by1 = cutout
    dist = math.hypot(max(bx0 - x1, x0 - bx1, 0.0), max(by0 - y1, y0 - by1, 0.0))
    if dist < min_clearance_m:
        raise ValueError(f"ridge-horizon silkscreen '{text}' cutout clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm")
    px = (0.016 + ((cx_m + PANEL_HW) / PANEL_W) * 0.968) * size
    py = (0.016 + ((PANEL_HH - cy_m) / PANEL_H) * 0.464) * size
    draw.text((px - tw_px * 0.5 - bb[0], py - th_px * 0.5 - bb[1]), text, fill=fill, font=font)


def _bake_ridge_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.62 * _value_noise(uu, vv, 12, 300, 5201) + 0.38 * _value_noise(uu, vv, 48, 160, 5203)
    micro = _value_noise(uu, vv, 128, 128, 5207)

    # Top strip: matte-obsidian anodized shadowbox faceplate
    r = 0.056 + (micro - 0.5) * 0.012
    g = 0.060 + (micro - 0.5) * 0.012
    b = 0.072 + (micro - 0.5) * 0.015
    rough = np.clip(0.56 + (micro - 0.5) * 0.08, 0.44, 0.68)
    metal = np.full_like(uu, 0.38)
    ao = 0.90 + 0.10 * micro

    # Middle left: deep matte-obsidian cabinet body
    in_ob = (vv >= 0.52) & (vv < 0.86) & (uu < 0.48)
    r = np.where(in_ob, 0.045 + (micro - 0.5) * 0.010, r)
    g = np.where(in_ob, 0.048 + (micro - 0.5) * 0.010, g)
    b = np.where(in_ob, 0.058 + (micro - 0.5) * 0.012, b)
    rough = np.where(in_ob, np.clip(0.62 + (micro - 0.5) * 0.08, 0.50, 0.74), rough)
    metal = np.where(in_ob, 0.32, metal)

    # Middle right: warm brushed copper inner shadowbox splay & rail
    in_cu = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_cu, 0.74 + (streak - 0.5) * 0.07, r)
    g = np.where(in_cu, 0.42 + (streak - 0.5) * 0.05, g)
    b = np.where(in_cu, 0.24 + (streak - 0.5) * 0.035, b)
    rough = np.where(in_cu, np.clip(0.24 + (streak - 0.5) * 0.08, 0.16, 0.34), rough)
    metal = np.where(in_cu, 0.97, metal)

    # Safe auxiliary swatch band [0.895..0.955]
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    swatches = [
        (0.14, 0.25, (0.78, 0.45, 0.26), 0.97, 0.20),  # brushed copper encoder knob
        (0.47, 0.58, (0.24, 0.90, 0.86), 0.30, 0.22),  # cyan indicator pip (non-emissive)
        (0.59, 0.70, (0.08, 0.085, 0.10), 0.48, 0.42),  # matte obsidian button cap
        (0.71, 0.82, (0.030, 0.032, 0.040), 0.04, 0.90),  # elastomer feet
        (0.83, 0.94, (0.86, 0.52, 0.30), 0.98, 0.18),  # inlaid copper calibration ticks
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
    copper = (242, 152, 92, 255)
    cyan = (110, 232, 224, 255)

    _draw_silkscreen_checked(draw, size, "RIDGE HORIZON  ·  28-SLICE ISOMETRIC", 0.0, 0.089, f_hdr, copper, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "SLICE SPEED", -0.118, -0.084, f_sm, copper, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "FREEZE", -0.030, -0.084, f_sm, cyan, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "DEPTH", 0.036, -0.084, f_sm, cyan, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "ELEVATION", 0.120, -0.084, f_sm, copper, SCR_CUTOUT)

    ar_png = _encode_png_bytes(np.array(img, dtype=np.uint8))
    nx, ny = _height_to_normal_rg(streak * 0.6 + micro * 0.4, 0.56)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.55 * _value_noise(uu, vv, 14, 14, 5211) + 0.45 * _value_noise(uu, vv, 52, 52, 5217)
    base = 0.038 + (n - 0.5) * 0.010
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.96, base * 0.94, base * 1.02, np.clip(0.88 + (n - 0.5) * 0.08, 0.78, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.25), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def forge_ridge_horizon() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_ridge_atlas(1024)
    bench_ar, bench_nm = _bake_studio_bench(256)
    disp_ar = _utility_png(0.012, 0.015, 0.025, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.025, 0.020, 0.022, 0.12, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_ridge_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.04, 1.0),
        GlbMaterialSpec("mat_ridge_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.12, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_shadowbox_glass", glass_ar, glass_nm, (0.025, 0.022, 0.028, 0.11), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    def _bz_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -PANEL_HW, PANEL_HW, -PANEL_HH, PANEL_HH), 0.968, 0.464, 0.016, 0.016)

    plinth = offset_scale_uv(
        translate_mesh(make_beveled_box(0.560, 0.020, 0.300, 0.0022, segments=2), 0.0, -0.106, -0.010),
        0.78, 0.78, 0.05, 0.05,
    )

    bx0, by0, bx1, by1 = SCR_CUTOUT
    # Deep gallery shadowbox cabinet (390 x 195 x 100 mm)
    cab = _uv_obsidian(translate_mesh(make_beveled_box(PANEL_W, PANEL_H, CAB_D - 0.022, 0.0028, segments=2), 0.0, 0.0, -0.018))
    feet = [
        _uv_rubber(translate_mesh(make_beveled_box(0.036, 0.006, 0.028, 0.001, segments=1), sx * 0.155, -0.095, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.045, 0.020)
    ]

    # Deep 20 mm front shadowbox rim around recessed display cavity
    rim_parts = [
        _bz_uv(translate_mesh(_slim_box(PANEL_W, PANEL_HH - by1, 0.022, 0.0006), 0.0, 0.5 * (PANEL_HH + by1), 0.038)),
        _bz_uv(translate_mesh(_slim_box(PANEL_W, by0 - (-PANEL_HH), 0.022, 0.0006), 0.0, 0.5 * (by0 - PANEL_HH), 0.038)),
        _bz_uv(translate_mesh(_slim_box(bx0 - (-PANEL_HW), SCR_H, 0.022, 0.0006), 0.5 * (-PANEL_HW + bx0), SCR_CY, 0.038)),
        _bz_uv(translate_mesh(_slim_box(PANEL_HW - bx1, SCR_H, 0.022, 0.0006), 0.5 * (bx1 + PANEL_HW), SCR_CY, 0.038)),
    ]

    # Warm brushed-copper angled inner shadowbox bezel liner + calibration tick inlays
    cu_parts = [
        _uv_copper(translate_mesh(_slim_box(SCR_W + 0.006, 0.0032, 0.018, 0.0003), 0.0, by1 + 0.0012, 0.041)),
        _uv_copper(translate_mesh(_slim_box(SCR_W + 0.006, 0.0032, 0.018, 0.0003), 0.0, by0 - 0.0012, 0.041)),
        _uv_copper(translate_mesh(_slim_box(0.0032, SCR_H + 0.006, 0.018, 0.0003), bx0 - 0.0012, SCR_CY, 0.041)),
        _uv_copper(translate_mesh(_slim_box(0.0032, SCR_H + 0.006, 0.018, 0.0003), bx1 + 0.0012, SCR_CY, 0.041)),
        # Outer thin copper pinstripe bezel accent
        _uv_tick_cu(translate_mesh(_slim_box(PANEL_W - 0.008, 0.0020, 0.0020, 0.0002), 0.0, PANEL_HH - 0.003, 0.0492)),
        _uv_tick_cu(translate_mesh(_slim_box(PANEL_W - 0.008, 0.0020, 0.0020, 0.0002), 0.0, -PANEL_HH + 0.003, 0.0492)),
    ]
    # 13 inlaid copper calibration ticks along bottom inner shadowbox bevel
    for tx in np.linspace(-0.144, 0.144, 13):
        cu_parts.append(_uv_tick_cu(translate_mesh(_slim_box(0.0018, 0.0024, 0.009, 0.00015), float(tx), by0 + 0.0008, 0.042)))
    # 7 inlaid copper elevation ticks along left & right inner bevels
    for sx in (-1.0, 1.0):
        for ty in np.linspace(by0 + 0.014, by1 - 0.014, 7):
            cu_parts.append(_uv_tick_cu(translate_mesh(_slim_box(0.0024, 0.0018, 0.009, 0.00015), sx * (SCR_W * 0.5 - 0.0008), float(ty), 0.042)))

    mesh_chassis = merge_meshes([cab, *feet, *rim_parts, *cu_parts])

    # Lathe-turned brushed-copper encoders + obsidian tactile switches
    k_prof = [(-0.002, 0.0108), (0.0025, 0.0108), (0.0035, 0.0096), (0.0085, 0.0092), (0.0098, 0.0080), (0.0098, 0.0)]
    mesh_knob = merge_meshes([
        _uv_copper_knob(make_lathe_solid(k_prof, radial_segs=32, knurl_amp=0.00026, knurl_r_range=(2, 3))),
        _uv_cyan_pip(translate_mesh(_slim_box(0.0014, 0.0038, 0.0011, 0.00012), 0.0, 0.0034, 0.0099)),
    ])
    mesh_btn = merge_meshes([
        _uv_dark_cap(_slim_box(0.028, 0.0088, 0.0046, 0.0004)),
        _uv_cyan_pip(translate_mesh(_slim_box(0.012, 0.0014, 0.0010, 0.00012), 0.0, 0.0019, 0.0024)),
    ])

    pre_screen = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0320), 0.984, 0.968, 0.008, 0.016),
        0.0, SCR_CY, 0.0,
    )
    pre_glass = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0348), 0.78, 0.78, 0.05, 0.05),
        0.0, SCR_CY, 0.0,
    )

    for nm, m in [("chassis", mesh_chassis), ("plinth", plinth), ("knob", mesh_knob), ("btn", mesh_btn), ("screen", pre_screen), ("glass", pre_glass)]:
        assert_ccw_outward(m, f"ridge-horizon/{nm}")

    verify_uv_and_tilt_hygiene(
        "ridge-horizon",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_stage_desk", plinth, False),
            ("mesh_knob_copper", mesh_knob, False),
            ("mesh_btn_ridge", mesh_btn, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_stage_desk", plinth, 1),
        GlbMeshSpec("mesh_knob_copper", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_ridge", mesh_btn, 0),
        GlbMeshSpec("mesh_ridge_display", pre_screen, 2),
        GlbMeshSpec("mesh_shadowbox_glass", pre_glass, 3),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_RidgeHorizon", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Shadowbox_AR", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_SliceSpeed", 2, (-0.118, -0.065, 0.051)),
        GlbNodeSpec("Button_RidgeHold", 3, (-0.030, -0.065, 0.051)),
        GlbNodeSpec("Button_RidgeMode", 3, (0.036, -0.065, 0.051)),
        GlbNodeSpec("Knob_RidgeElevation", 2, (0.120, -0.065, 0.051)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "ridge-horizon")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"ridge-horizon instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "ridge-horizon.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] ridge-horizon.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_ridge_horizon()
