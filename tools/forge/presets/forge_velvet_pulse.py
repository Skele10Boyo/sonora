"""Procedural CAD forge for `velvet-pulse` — Honduras Rosewood & Smoked-Bronze Boutique Lounge RTA.

Envelope: 395 x 165 x 135 mm featuring twin 22 mm high-gloss clear-coated figured Honduras rosewood
side cheeks framing a satin champagne-brass faceplate, heavy lathe-turned HARMONIC BODY & EMBER BLOOM
brass knobs, and warm bronze-tinted AR glass.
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
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise

# Overall width: 351 mm brass chassis + 2 x 22 mm rosewood side cheeks = 395 mm
PANEL_W = 0.351
PANEL_H = 0.158
PANEL_HW = PANEL_W * 0.5
PANEL_HH = PANEL_H * 0.5
CHEEK_T = 0.022
CAB_D = 0.135
SCR_W = 0.304
SCR_H = 0.098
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


def _uv_bronze(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


def _uv_brass_face(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


# Safe auxiliary swatch band inside v in [0.905..0.945]
def _uv_brass_knob(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.15, 0.905)


def _uv_rose_pip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.48, 0.905)


def _uv_dark_bronze(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.60, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.72, 0.905)


def _uv_bolt(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.84, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.00035) -> MeshData:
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
        raise ValueError(f"velvet-pulse silkscreen '{text}' violates {min_clearance_m*1000:.1f} mm bezel clearance")
    bx0, by0, bx1, by1 = cutout
    dist = math.hypot(max(bx0 - x1, x0 - bx1, 0.0), max(by0 - y1, y0 - by1, 0.0))
    if dist < min_clearance_m:
        raise ValueError(f"velvet-pulse silkscreen '{text}' cutout clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm")
    px = (0.016 + ((cx_m + PANEL_HW) / PANEL_W) * 0.968) * size
    py = (0.016 + ((PANEL_HH - cy_m) / PANEL_H) * 0.464) * size
    draw.text((px - tw_px * 0.5 - bb[0], py - th_px * 0.5 - bb[1]), text, fill=fill, font=font)


def _bake_rosewood(size: int = 512) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    warp = _value_noise(uu, vv, 5, 3, 2211) * 0.24 + _value_noise(uu, vv, 11, 7, 2213) * 0.09
    rings = 0.5 + 0.5 * np.sin((vv * 15.0 + warp * 9.0 + uu * 2.4) * 2.0 * math.pi)
    pores = _value_noise(uu, vv, 128, 16, 2217)
    grain = np.power(rings, 0.72) * 0.75 + pores * 0.25
    r = 0.26 + 0.30 * grain
    g = 0.08 + 0.115 * grain
    b = 0.042 + 0.048 * grain
    rough = np.clip(0.10 + 0.09 * (1.0 - pores), 0.06, 0.22)
    metal = np.zeros_like(uu)
    ao = 0.88 + 0.12 * pores
    nx, ny = _height_to_normal_rg(grain * 0.5 + pores * 0.5, 1.55)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _bake_velvet_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.62 * _value_noise(uu, vv, 12, 320, 2201) + 0.38 * _value_noise(uu, vv, 48, 160, 2203)
    micro = _value_noise(uu, vv, 128, 128, 2207)

    # Top strip [v in 0..0.48]: satin champagne-brass faceplate
    r = 0.58 + (streak - 0.5) * 0.06
    g = 0.49 + (streak - 0.5) * 0.055
    b = 0.34 + (streak - 0.5) * 0.045
    rough = np.clip(0.28 + (streak - 0.5) * 0.09, 0.18, 0.40)
    metal = np.full_like(uu, 0.94)
    ao = 0.90 + 0.10 * micro

    # Middle left: smoked-bronze rear cabinet
    in_br = (vv >= 0.52) & (vv < 0.86) & (uu < 0.48)
    r = np.where(in_br, 0.145 + (micro - 0.5) * 0.025, r)
    g = np.where(in_br, 0.108 + (micro - 0.5) * 0.020, g)
    b = np.where(in_br, 0.088 + (micro - 0.5) * 0.018, b)
    rough = np.where(in_br, np.clip(0.38 + (micro - 0.5) * 0.08, 0.28, 0.50), rough)
    metal = np.where(in_br, 0.82, metal)

    # Middle right: satin brass trim
    in_bs = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_bs, 0.64 + (streak - 0.5) * 0.06, r)
    g = np.where(in_bs, 0.54 + (streak - 0.5) * 0.055, g)
    b = np.where(in_bs, 0.37 + (streak - 0.5) * 0.045, b)
    rough = np.where(in_bs, np.clip(0.24 + (streak - 0.5) * 0.08, 0.16, 0.34), rough)
    metal = np.where(in_bs, 0.96, metal)

    # Safe auxiliary swatch band [0.895..0.955]
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    swatches = [
        (0.14, 0.25, (0.76, 0.63, 0.41), 0.97, 0.19),  # lathe-turned brass knob
        (0.47, 0.58, (0.88, 0.30, 0.45), 0.25, 0.28),  # velvet rose indicator paint (non-emissive)
        (0.59, 0.70, (0.12, 0.09, 0.08), 0.75, 0.34),  # dark smoked-bronze cap
        (0.71, 0.82, (0.035, 0.030, 0.030), 0.04, 0.90),  # elastomer feet
        (0.83, 0.94, (0.80, 0.68, 0.46), 0.96, 0.18),  # brass bolts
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
    f_sm = _load_font(9)
    ink = (42, 24, 18, 255)
    muted = (68, 42, 30, 255)

    _draw_silkscreen_checked(draw, size, "VELVET PULSE  ·  HPSS HARMONIC RTA", 0.0, 0.0705, f_hdr, ink, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "HARMONIC BODY", -0.108, -0.0705, f_sm, muted, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "HOLD", -0.022, -0.0705, f_sm, ink, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "LOUNGE", 0.036, -0.0705, f_sm, ink, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "EMBER BLOOM", 0.114, -0.0705, f_sm, muted, SCR_CUTOUT)

    ar_png = _encode_png_bytes(np.array(img, dtype=np.uint8))
    nx, ny = _height_to_normal_rg(streak * 0.6 + micro * 0.4, 0.56)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.56 * _value_noise(uu, vv, 16, 16, 2221) + 0.44 * _value_noise(uu, vv, 64, 64, 2223)
    base = 0.042 + (n - 0.5) * 0.011
    return (
        _encode_png_bytes(_pack_rgba8(base * 1.04, base * 0.96, base * 0.92, np.clip(0.86 + (n - 0.5) * 0.08, 0.76, 0.95))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.25), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def forge_velvet_pulse() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_velvet_atlas(1024)
    wood_ar, wood_nm = _bake_rosewood(512)
    bench_ar, bench_nm = _bake_studio_bench(256)
    disp_ar = _utility_png(0.025, 0.010, 0.016, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.09, 0.055, 0.032, 0.14, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_velvet_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_rosewood_clearcoat", wood_ar, wood_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.04, 1.0),
        GlbMaterialSpec("mat_velvet_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.12, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_bronze_glass", glass_ar, glass_nm, (0.10, 0.06, 0.035, 0.16), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    def _bz_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -PANEL_HW, PANEL_HW, -PANEL_HH, PANEL_HH), 0.968, 0.464, 0.016, 0.016)

    plinth = offset_scale_uv(
        translate_mesh(make_beveled_box(0.560, 0.020, 0.320, 0.0022, segments=2), 0.0, -0.095, -0.018),
        0.78, 0.78, 0.05, 0.05,
    )

    # Smoked-bronze rear cabinet + champagne-brass faceplate with recessed bezel
    bx0, by0, bx1, by1 = SCR_CUTOUT
    cab = _uv_bronze(translate_mesh(make_beveled_box(PANEL_W, PANEL_H, CAB_D - 0.018, 0.0026, segments=2), 0.0, 0.0, -0.014))
    feet = [
        _uv_rubber(translate_mesh(make_beveled_box(0.034, 0.008, 0.030, 0.0014, segments=1), sx * 0.145, -0.082, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.055, 0.030)
    ]
    face_parts = [
        _bz_uv(translate_mesh(make_chamfered_box(PANEL_W, PANEL_H, 0.018, 0.0025, 0.0014, segments=2), 0.0, 0.0, 0.044)),
        _bz_uv(translate_mesh(_slim_box(PANEL_W, PANEL_HH - by1, 0.006, 0.00045), 0.0, 0.5 * (PANEL_HH + by1), 0.055)),
        _bz_uv(translate_mesh(_slim_box(PANEL_W, by0 - (-PANEL_HH), 0.006, 0.00045), 0.0, 0.5 * (by0 - PANEL_HH), 0.055)),
        _bz_uv(translate_mesh(_slim_box(bx0 - (-PANEL_HW), SCR_H, 0.006, 0.00045), 0.5 * (-PANEL_HW + bx0), SCR_CY, 0.055)),
        _bz_uv(translate_mesh(_slim_box(PANEL_HW - bx1, SCR_H, 0.006, 0.00045), 0.5 * (bx1 + PANEL_HW), SCR_CY, 0.055)),
        _uv_dark_bronze(translate_mesh(_slim_box(SCR_W + 0.005, 0.0030, 0.0036, 0.00025), 0.0, by1 + 0.0012, 0.0568)),
        _uv_dark_bronze(translate_mesh(_slim_box(SCR_W + 0.005, 0.0030, 0.0036, 0.00025), 0.0, by0 - 0.0012, 0.0568)),
        _uv_dark_bronze(translate_mesh(_slim_box(0.0030, SCR_H + 0.005, 0.0036, 0.00025), bx0 - 0.0012, SCR_CY, 0.0568)),
        _uv_dark_bronze(translate_mesh(_slim_box(0.0030, SCR_H + 0.005, 0.0036, 0.00025), bx1 + 0.0012, SCR_CY, 0.0568)),
    ]
    # Champagne brass hex bolts flanking the rosewood cheeks
    bolts = [
        _uv_bolt(translate_mesh(_slim_box(0.004, 0.006, 0.006, 0.0005), sx * (PANEL_HW + CHEEK_T + 0.001), by, bz))
        for sx in (-1.0, 1.0)
        for by in (-0.052, 0.052)
        for bz in (-0.050, 0.025)
    ]
    mesh_chassis = merge_meshes([cab, *feet, *face_parts, *bolts])

    # High-gloss clear-coated figured Honduras rosewood side cheeks (exact 395 x 165 x 135 mm envelope)
    cheeks = []
    for sx in (-1.0, 1.0):
        ck = make_beveled_box(CHEEK_T, 0.165, CAB_D, 0.0028, segments=2)
        cheeks.append(offset_scale_uv(translate_mesh(ck, sx * (PANEL_HW + CHEEK_T * 0.5), 0.0, -0.010), 0.80, 0.80, 0.05, 0.05))
    mesh_rosewood = merge_meshes(cheeks)

    # Heavy lathe-turned diamond-knurled champagne-brass knobs (trimmed depth for unoccluded labels)
    k_prof = [(-0.003, 0.0124), (0.0025, 0.0124), (0.0035, 0.0110), (0.0125, 0.0106), (0.0145, 0.0088), (0.0145, 0.0)]
    mesh_knob = merge_meshes([
        _uv_brass_knob(make_lathe_solid(k_prof, radial_segs=32, knurl_amp=0.00030, knurl_r_range=(2, 3))),
        _uv_rose_pip(translate_mesh(_slim_box(0.0016, 0.0048, 0.0013, 0.00014), 0.0, 0.0042, 0.0146)),
    ])
    mesh_btn = merge_meshes([
        _uv_dark_bronze(_slim_box(0.028, 0.0092, 0.0048, 0.00045)),
        _uv_rose_pip(translate_mesh(_slim_box(0.012, 0.0015, 0.0011, 0.00012), 0.0, 0.0019, 0.0025)),
    ])

    pre_screen = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0536), 0.984, 0.968, 0.008, 0.016),
        0.0, SCR_CY, 0.0,
    )
    pre_glass = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0564), 0.78, 0.78, 0.05, 0.05),
        0.0, SCR_CY, 0.0,
    )

    for nm, m in [("chassis", mesh_chassis), ("rosewood", mesh_rosewood), ("plinth", plinth), ("knob", mesh_knob), ("btn", mesh_btn), ("screen", pre_screen), ("glass", pre_glass)]:
        assert_ccw_outward(m, f"velvet-pulse/{nm}")

    verify_uv_and_tilt_hygiene(
        "velvet-pulse",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_rosewood_cheeks", mesh_rosewood, False),
            ("mesh_stage_desk", plinth, False),
            ("mesh_knob_brass", mesh_knob, False),
            ("mesh_btn_velvet", mesh_btn, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_rosewood_cheeks", mesh_rosewood, 1),
        GlbMeshSpec("mesh_stage_desk", plinth, 2),
        GlbMeshSpec("mesh_knob_brass", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_velvet", mesh_btn, 0),
        GlbMeshSpec("mesh_velvet_display", pre_screen, 3),
        GlbMeshSpec("mesh_bronze_glass", pre_glass, 4),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Cheeks_Rosewood", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 2, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_VelvetPulse", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Bronze_AR", 6, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_HarmonicBody", 3, (-0.108, -0.0485, 0.059)),
        GlbNodeSpec("Button_VelvetHold", 4, (-0.022, -0.0495, 0.0585)),
        GlbNodeSpec("Button_VelvetMode", 4, (0.036, -0.0495, 0.0585)),
        GlbNodeSpec("Knob_EmberBloom", 3, (0.114, -0.0485, 0.059)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "velvet-pulse")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"velvet-pulse instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "velvet-pulse.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] velvet-pulse.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_velvet_pulse()
