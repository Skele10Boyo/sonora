"""Standalone CAD forge script for Classic Hi-Fi: 1990s Reference 24-Band Split-Anode VFD Deck.

Forges `assets/models/classic-hifi.glb` (430 x 102 x 285 mm reference component chassis):
- Satin-black hairline aluminum faceplate on 4 gold-ringed isolator feet with 45-deg diamond-cut top chamfer.
- Gold `24-BAND REAL TIME SPECTRUM ANALYZER` badge over panoramic smoked-acrylic VFD window.
- Right-hand machined `ATTENUATOR` knob (`Knob_HifiAttenuator`), `Button_HifiPeakHold`, `Button_HifiDecay`,
  `Button_HifiCal`, plus rear gold-plated stereo RCA jacks.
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

DECK_W = 0.430
DECK_H = 0.102
DECK_D = 0.285
PANEL_HW = DECK_W * 0.5
PANEL_HH = DECK_H * 0.5
SCR_CX = -0.044
SCR_CY = -0.002
SCR_W = 0.292
SCR_H = 0.068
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


def _uv_cover(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


# Safe non-emissive auxiliary swatches (zero vertices in [0..0.12) or [0.30..0.44))
def _uv_gold_ring(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.09, 0.04, 0.16, 0.905)


def _uv_dark_alum(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.49, 0.905)


def _uv_recess(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.61, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.73, 0.905)


def _uv_vfd_trim(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.85, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.00035) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _assert_no_collider_overlap(meshes: list[GlbMeshSpec], nodes: list[GlbNodeSpec], label: str) -> None:
    prefixes = ("Knob_", "Button_", "Fader_", "Touch_")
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
        raise ValueError(f"classic-hifi silkscreen '{text}' too close to bezel edge")
    bx0, by0, bx1, by1 = cutout
    dist = math.hypot(max(bx0 - x1, x0 - bx1, 0.0), max(by0 - y1, y0 - by1, 0.0))
    if dist < min_clearance_m:
        raise ValueError(f"classic-hifi silkscreen '{text}' cutout clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm")
    draw.text(
        (wx_to_px(cx_m) - tw_px * 0.5 - bb[0], wy_to_py(cy_m) - th_px * 0.5 - bb[1]),
        text,
        fill=fill,
        font=font,
    )


def _bake_hifi_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.65 * _value_noise(uu, vv, 10, 260, 1601) + 0.35 * _value_noise(uu, vv, 36, 160, 1609)
    micro = _value_noise(uu, vv, 128, 128, 1613)

    # Satin-black hairline anodized 1990s aluminum faceplate
    base = 0.088 + (streak - 0.5) * 0.022
    r, g, b = base * 0.98, base * 1.00, base * 1.06
    rough = np.clip(0.28 + (streak - 0.5) * 0.10, 0.16, 0.42)
    metal = np.full_like(uu, 0.92)
    ao = 0.90 + 0.10 * micro

    in_cover = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_cover, 0.068 + (micro - 0.5) * 0.015, r)
    g = np.where(in_cover, 0.070 + (micro - 0.5) * 0.015, g)
    b = np.where(in_cover, 0.076 + (micro - 0.5) * 0.016, b)
    rough = np.where(in_cover, np.full_like(uu, 0.54), rough)
    metal = np.where(in_cover, 0.42, metal)

    in_sw = (vv >= 0.89) & (vv <= 0.96)
    swatches = [
        (0.14, 0.28, (0.86, 0.68, 0.28), 0.97, 0.18),  # gold isolator rings & RCA jacks
        (0.47, 0.59, (0.14, 0.15, 0.17), 0.90, 0.26),  # dark anodized knob/buttons
        (0.59, 0.71, (0.02, 0.03, 0.035), 0.20, 0.56),  # inner smoked recess
        (0.71, 0.83, (0.042, 0.044, 0.048), 0.04, 0.90),  # elastomer isolator pad
        (0.83, 0.96, (0.26, 0.76, 0.64), 0.40, 0.28),  # teal-gold accent trim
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
    f_hdr = _load_font(10)
    f_sm = _load_font(8)
    gold_ink = (232, 194, 102, 255)
    ivory = (230, 234, 238, 255)

    _draw_silkscreen_checked(draw, size, "24-BAND REAL TIME SPECTRUM ANALYZER", -0.044, 0.042, f_hdr, gold_ink, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "ATTENUATOR", 0.154, 0.040, f_sm, gold_ink, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "PEAK", 0.122, -0.041, f_sm, ivory, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "DECAY", 0.156, -0.041, f_sm, ivory, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "CAL", 0.190, -0.041, f_sm, gold_ink, SCR_CUTOUT)

    ar_png = _encode_png_bytes(np.array(img, dtype=np.uint8))
    nx, ny = _height_to_normal_rg(streak * 0.72 + micro * 0.28, 0.85)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.56 * _value_noise(uu, vv, 16, 16, 1621) + 0.44 * _value_noise(uu, vv, 64, 64, 1627)
    base = 0.042 + (n - 0.5) * 0.011
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.96, base * 0.98, base * 1.04, np.clip(0.86 + (n - 0.5) * 0.08, 0.76, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.30), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def forge_classic_hifi() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_hifi_atlas(1024)
    bench_ar, bench_nm = _bake_studio_bench(256)
    disp_ar = _utility_png(0.01, 0.03, 0.025, 0.14, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.035, 0.035, 0.22, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_hifi_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.04, 1.0),
        GlbMaterialSpec("mat_hifi_vfd_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.14, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_smoked_acrylic_glass", glass_ar, glass_nm, (0.02, 0.038, 0.035, 0.14), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    def _bz_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -PANEL_HW, PANEL_HW, -PANEL_HH, PANEL_HH), 0.968, 0.464, 0.016, 0.016)

    desk = offset_scale_uv(
        translate_mesh(make_beveled_box(0.620, 0.020, 0.420, 0.0024, segments=2), 0.0, -0.072, -0.080),
        0.78, 0.78, 0.05, 0.05,
    )

    # Full-width 1990s component top cover + 45-deg diamond-cut top-front chamfer faceplate
    cover = _uv_cover(translate_mesh(make_beveled_box(DECK_W - 0.006, DECK_H - 0.004, DECK_D - 0.016, 0.0024, segments=2), 0.0, 0.0, -0.095))
    bx0, by0, bx1, by1 = SCR_CUTOUT
    face_core = _bz_uv(translate_mesh(make_chamfered_box(DECK_W, DECK_H, 0.018, top_front_chamfer=0.008, bevel=0.0014, segments=2), 0.0, 0.0, 0.044))
    bz_top = _bz_uv(translate_mesh(_slim_box(DECK_W, PANEL_HH - by1, 0.007, 0.0005), 0.0, 0.5 * (PANEL_HH + by1), 0.059))
    bz_bot = _bz_uv(translate_mesh(_slim_box(DECK_W, by0 - (-PANEL_HH), 0.007, 0.0005), 0.0, 0.5 * (by0 - PANEL_HH), 0.059))
    bz_l = _bz_uv(translate_mesh(_slim_box(bx0 - (-PANEL_HW), SCR_H, 0.007, 0.0005), 0.5 * (-PANEL_HW + bx0), SCR_CY, 0.059))
    bz_r = _bz_uv(translate_mesh(_slim_box(PANEL_HW - bx1, SCR_H, 0.007, 0.0005), 0.5 * (bx1 + PANEL_HW), SCR_CY, 0.059))
    inner_trim = merge_meshes([
        _uv_recess(translate_mesh(_slim_box(SCR_W + 0.005, 0.0024, 0.0036, 0.0002), SCR_CX, by1 + 0.001, 0.0605)),
        _uv_recess(translate_mesh(_slim_box(SCR_W + 0.005, 0.0024, 0.0036, 0.0002), SCR_CX, by0 - 0.001, 0.0605)),
        _uv_recess(translate_mesh(_slim_box(0.0024, SCR_H + 0.005, 0.0036, 0.0002), bx0 - 0.001, SCR_CY, 0.0605)),
        _uv_recess(translate_mesh(_slim_box(0.0024, SCR_H + 0.005, 0.0036, 0.0002), bx1 + 0.001, SCR_CY, 0.0605)),
    ])
    # Gold badge strip below top chamfer
    badge = _uv_gold_ring(translate_mesh(_slim_box(0.036, 0.0030, 0.0018, 0.0002), -0.172, 0.038, 0.0628))

    # 4 lathe-turned gold-ringed isolator feet (resting on desk y = -0.062)
    feet_parts = []
    for sx in (-1.0, 1.0):
        for fz in (0.012, -0.195):
            fx = sx * 0.178
            body = _uv_rubber(translate_mesh(rotate_mesh_x(make_lathe_solid([(0.0, 0.022), (0.012, 0.022), (0.013, 0.019)], radial_segs=20), -math.pi * 0.5), fx, -0.062, fz))
            ring = _uv_gold_ring(translate_mesh(rotate_mesh_x(make_lathe_solid([(0.004, 0.023), (0.009, 0.023)], radial_segs=20), -math.pi * 0.5), fx, -0.062, fz))
            feet_parts.extend([body, ring])

    # Rear gold RCA jacks (visible on askew/rear orbit)
    rca_parts = [
        _uv_gold_ring(translate_mesh(rotate_mesh_x(make_lathe_solid([(0.0, 0.0048), (0.008, 0.0048), (0.008, 0.0)], radial_segs=14), math.pi), rx, -0.012, -0.236))
        for rx in (-0.120, -0.102, -0.072, -0.054)
    ]

    mesh_chassis = merge_meshes([cover, face_core, bz_top, bz_bot, bz_l, bz_r, inner_trim, badge, *feet_parts, *rca_parts])

    # Right-hand machined ATTENUATOR rotary knob with gold collar ring
    k_prof = [(-0.003, 0.0210), (0.005, 0.0210), (0.006, 0.0185), (0.018, 0.0178), (0.020, 0.0156), (0.020, 0.0)]
    mesh_knob = merge_meshes([
        _uv_dark_alum(make_lathe_solid(k_prof, radial_segs=36, knurl_amp=0.00032, knurl_r_range=(2, 3))),
        _uv_gold_ring(translate_mesh(make_lathe_solid([(0.002, 0.0216), (0.0045, 0.0216)], radial_segs=32), 0.0, 0.0, 0.0)),
        _uv_gold_ring(translate_mesh(_slim_box(0.0022, 0.0062, 0.0014, 0.00015), 0.0, 0.0085, 0.0204)),
    ])
    mesh_btn = merge_meshes([
        _uv_dark_alum(_slim_box(0.024, 0.0096, 0.0054, 0.0005)),
        _uv_vfd_trim(translate_mesh(_slim_box(0.014, 0.0015, 0.0010, 0.00012), 0.0, 0.0020, 0.0028)),
    ])

    pre_screen = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0582), 0.984, 0.968, 0.008, 0.016),
        SCR_CX, SCR_CY, 0.0,
    )
    pre_glass = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0616), 0.78, 0.78, 0.05, 0.05),
        SCR_CX, SCR_CY, 0.0,
    )

    for nm, m in [("chassis", mesh_chassis), ("desk", desk), ("knob", mesh_knob), ("btn", mesh_btn), ("screen", pre_screen), ("glass", pre_glass)]:
        assert_ccw_outward(m, f"classic-hifi/{nm}")

    verify_uv_and_tilt_hygiene(
        "classic-hifi",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_stage_desk", desk, False),
            ("mesh_knob_attenuator", mesh_knob, False),
            ("mesh_btn_hifi", mesh_btn, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_stage_desk", desk, 1),
        GlbMeshSpec("mesh_knob_attenuator", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_hifi", mesh_btn, 0),
        GlbMeshSpec("mesh_hifi_vfd_display", pre_screen, 2),
        GlbMeshSpec("mesh_smoked_acrylic_glass", pre_glass, 3),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_ClassicHifiVfd", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Smoked_Vfd", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_HifiAttenuator", 2, (0.154, 0.008, 0.065)),
        GlbNodeSpec("Button_HifiPeakHold", 3, (0.122, -0.029, 0.064)),
        GlbNodeSpec("Button_HifiDecay", 3, (0.156, -0.029, 0.064)),
        GlbNodeSpec("Button_HifiCal", 3, (0.190, -0.029, 0.064)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "classic-hifi")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"classic-hifi instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "classic-hifi.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] classic-hifi.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_classic_hifi()
