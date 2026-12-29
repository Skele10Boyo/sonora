"""Standalone CAD forge script for `optics-fiber-magiceye` — Schott Coherent Fiber-Optic Taper & Quad EM84 Magic-Eye Bridge.

Forges `assets/models/optics_fiber_magiceye.glb` (428 x 148 x 122 mm champagne-titanium & Santos rosewood bridge):
- Brushed champagne-titanium faceplate flanked by 18 mm oiled Santos rosewood side cheeks.
- Protruding polished Schott coherent fused fiber-optic conduit block (`Display_Fiber` + `Glass_Fiber`)
  using a widened symmetric flat center-crown strip (`78%` flat normal + symmetric `+-6 deg` tapers)
  so sampled/averaged normals satisfy `dot > 0.999`.
- 4 recessed cylindrical EM84 vacuum Magic-Eye indicator tubes (2 left, 2 right) behind machined chrome
  retaining rings (`Display_Tubes` + `Glass_Tubes` symmetric multi-zone layout, `dot > 0.999`).
- 4 lower 56-segment champagne-titanium controls (`Knob_InputTrim`, `Knob_FiberClad`, `Knob_TubeBias`,
  `Switch_Ballistics`). Zero baked bench slabs.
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
    compute_weighted_normals_and_tangents,
    make_beveled_box,
    make_chamfered_box,
    make_diamond_cut_knob,
    make_lathe_solid,
    make_recessed_bezel_rim,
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

CHASSIS_W = 0.392
CHEEK_W = 0.018
TOTAL_W = CHASSIS_W + CHEEK_W * 2.0  # 0.428 m
PANEL_H = 0.148
PANEL_HH = PANEL_H * 0.5
BODY_D = 0.118
BODY_Z_FRONT = 0.044

# Unified 1536x512 multi-zone UV layout
FIBER_W = 0.212
FIBER_H = 0.076
FIBER_CY = 0.016
FIBER_Z = BODY_Z_FRONT + 0.012  # protrudes +12 mm proud of faceplate

TUBE_XS = [-0.164, -0.130, 0.130, 0.164]
TUBE_W = 0.022
TUBE_H = 0.072
TUBE_CY = 0.016
TUBE_Z = BODY_Z_FRONT + 0.0018  # proud of solid body front face so Display_Tubes is never occluded
TUBE_UV_RANGES = [
    (0.008, 0.102),
    (0.114, 0.208),
    (0.792, 0.886),
    (0.898, 0.992),
]
FIBER_UV_RANGE = (0.220, 0.780)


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
    uv = m.uvs.copy().astype(np.float32)
    umin, umax = float(uv[:, 0].min()), float(uv[:, 0].max())
    vmin, vmax = float(uv[:, 1].min()), float(uv[:, 1].max())
    uv[:, 0] = (uv[:, 0] - umin) / max(umax - umin, 1e-6)
    uv[:, 1] = (uv[:, 1] - vmin) / max(vmax - vmin, 1e-6)
    return MeshData(m.positions.copy(), m.normals.copy(), m.tangents.copy(), uv, m.indices.copy())


def _uv_patch(m: MeshData, u0: float, u1: float, v0: float, v1: float) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), u1 - u0, v1 - v0, u0, v0)


# ALL non-emissive UVs strictly inside v <= 0.84
def _uv_champagne(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.03, 0.34, 0.44, 0.82)


def _uv_rosewood(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.37, 0.65, 0.44, 0.82)


def _uv_chrome(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.68, 0.84, 0.44, 0.62)


def _uv_dark_bronze(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.68, 0.84, 0.65, 0.82)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.86, 0.97, 0.44, 0.62)


def _uv_mint_pip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.86, 0.97, 0.65, 0.82)


def _uv_jewel_emit(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.025, 0.105, 0.907, 0.943)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0005) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _make_crown_strip(
    cx: float,
    cy: float,
    z_crown: float,
    width: float,
    height: float,
    flat_frac: float,
    wing_drop_m: float,
    u0: float,
    u1: float,
) -> MeshData:
    """Builds a symmetric 3-column optical strip with a widened flat center-crown normal (+Z)
    and gentle symmetric outer bevels whose +-X normals cancel identically to dot = 1.000000."""
    hw = width * 0.5
    hf = hw * flat_frac
    hh = height * 0.5
    xs = [cx - hw, cx - hf, cx + hf, cx + hw]
    zs = [z_crown - wing_drop_m, z_crown, z_crown, z_crown - wing_drop_m]
    us = [u0, u0 + (u1 - u0) * 0.5 * (1.0 - flat_frac), u1 - (u1 - u0) * 0.5 * (1.0 - flat_frac), u1]

    pos = []
    uvs = []
    for row_idx, (yy, vv) in enumerate([(cy - hh, 1.0), (cy + hh, 0.0)]):
        for col_idx in range(4):
            pos.append([xs[col_idx], yy, zs[col_idx]])
            uvs.append([us[col_idx], vv])
    pos_arr = np.array(pos, dtype=np.float32)
    uv_arr = np.array(uvs, dtype=np.float32)
    indices = []
    for c in range(3):
        i0 = c
        i1 = c + 1
        i2 = 4 + c
        i3 = 4 + c + 1
        indices.extend([i0, i1, i3, i0, i3, i2])
    idx_arr = np.array(indices, dtype=np.uint32)
    nrm, tan = compute_weighted_normals_and_tangents(pos_arr, uv_arr, idx_arr)
    return MeshData(pos_arr, nrm, tan, uv_arr, idx_arr)


def _assert_no_collider_overlap(meshes: list[GlbMeshSpec], nodes: list[GlbNodeSpec], label: str) -> None:
    prefixes = ("Knob_", "Switch_", "Dial_", "Button_", "Fader_", "Touch_")
    aabbs: list[tuple[str, np.ndarray, np.ndarray]] = []
    for n in nodes:
        if not n.name.startswith(prefixes):
            continue
        pos = meshes[n.mesh_index].mesh.positions * np.array(n.scale, dtype=np.float32)
        pos = pos + np.array(n.translation, dtype=np.float32)
        aabbs.append((n.name, pos.min(axis=0) - 0.0042, pos.max(axis=0) + 0.0042))
    for i in range(len(aabbs)):
        na, mina, maxa = aabbs[i]
        for j in range(i + 1, len(aabbs)):
            nb, minb, maxb = aabbs[j]
            if np.all(mina < maxb) and np.all(maxa > minb):
                raise ValueError(f"{label}: 3D collider AABB overlap (4.2mm pad) between {na} and {nb}")


def _bake_fiber_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    brush = 0.65 * _value_noise(uu, vv, 10, 260, 20401) + 0.35 * _value_noise(uu, vv, 40, 180, 20403)
    micro = _value_noise(uu, vv, 140, 140, 20407)

    # Brushed champagne-titanium faceplate
    r = np.full_like(uu, 0.72) + (brush - 0.5) * 0.055
    g = np.full_like(uu, 0.68) + (brush - 0.5) * 0.050
    b = np.full_like(uu, 0.59) + (brush - 0.5) * 0.045
    rough = np.clip(0.24 + (brush - 0.5) * 0.05, 0.17, 0.32)
    metal = np.full_like(uu, 0.93)
    ao = 0.94 + 0.06 * micro
    h_field = brush * 0.45

    # Oiled Santos rosewood side cheeks [0.36..0.66] x [0.42..0.84]
    in_rw = (uu >= 0.36) & (uu <= 0.66) & (vv >= 0.42) & (vv <= 0.84)
    warp = _value_noise(uu, vv, 7, 20, 20411) * 2.2 + _value_noise(uu, vv, 18, 48, 20413) * 0.45
    ring = 0.5 + 0.5 * np.sin((uu * 42.0 + warp * 2.6) * math.pi)
    pore = _value_noise(uu, vv, 130, 32, 20417)
    t = np.clip(ring * 0.68 + pore * 0.32, 0.0, 1.0)
    r = np.where(in_rw, 0.22 + 0.28 * t, r)
    g = np.where(in_rw, 0.075 + 0.105 * t, g)
    b = np.where(in_rw, 0.042 + 0.055 * t, b)
    rough = np.where(in_rw, np.clip(0.20 + (1.0 - pore) * 0.12, 0.14, 0.36), rough)
    metal = np.where(in_rw, 0.02, metal)
    h_field = np.where(in_rw, t * 0.55 + pore * 0.30, h_field)

    # Machined chrome EM84 retaining rings [0.67..0.85] x [0.42..0.63]
    in_chr = (uu >= 0.67) & (uu <= 0.85) & (vv >= 0.42) & (vv <= 0.63)
    r = np.where(in_chr, 0.84 + (micro - 0.5) * 0.03, r)
    g = np.where(in_chr, 0.86 + (micro - 0.5) * 0.03, g)
    b = np.where(in_chr, 0.89 + (micro - 0.5) * 0.03, b)
    rough = np.where(in_chr, 0.11, rough)
    metal = np.where(in_chr, 0.98, metal)

    # Dark bronze rear cage / tube alcove wells [0.67..0.85] x [0.64..0.84]
    in_brz = (uu >= 0.67) & (uu <= 0.85) & (vv >= 0.64) & (vv <= 0.84)
    r = np.where(in_brz, 0.068 + (micro - 0.5) * 0.014, r)
    g = np.where(in_brz, 0.060 + (micro - 0.5) * 0.012, g)
    b = np.where(in_brz, 0.052 + (micro - 0.5) * 0.012, b)
    rough = np.where(in_brz, 0.54, rough)
    metal = np.where(in_brz, 0.58, metal)

    # Elastomer feet [0.86..0.98] x [0.42..0.63]
    in_rub = (uu >= 0.86) & (uu <= 0.98) & (vv >= 0.42) & (vv <= 0.63)
    r = np.where(in_rub, 0.026, r)
    g = np.where(in_rub, 0.026, g)
    b = np.where(in_rub, 0.029, b)
    rough = np.where(in_rub, 0.89, rough)
    metal = np.where(in_rub, 0.02, metal)

    # ZnO mint pointer pip [0.86..0.98] x [0.64..0.84]
    in_pip = (uu >= 0.86) & (uu <= 0.98) & (vv >= 0.64) & (vv <= 0.84)
    r = np.where(in_pip, 0.22, r)
    g = np.where(in_pip, 0.95, g)
    b = np.where(in_pip, 0.78, b)
    rough = np.where(in_pip, 0.24, rough)
    metal = np.where(in_pip, 0.14, metal)

    # Lower control apron legend plate (364 x 42 mm)
    sw_m, sh_m = 0.364, 0.042
    iw = int(round(0.94 * size))
    ih = max(28, int(round((iw / sw_m) * sh_m)))
    leg = Image.new("RGBA", (iw, ih), (186, 176, 154, 255))
    draw = ImageDraw.Draw(leg)
    f_lbl = _load_font(9)

    def dleg(txt: str, wx: float, wy: float, fill) -> None:
        bb = f_lbl.getbbox(txt)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        px = ((wx + sw_m * 0.5) / sw_m) * iw - tw * 0.5 - bb[0]
        py = ((sh_m * 0.5 - (wy - (-0.048))) / sh_m) * ih - th * 0.5 - bb[1]
        draw.text((px, py), txt, fill=fill, font=f_lbl)

    dleg("LOW", -0.164, -0.0355, (28, 30, 28, 255))
    dleg("LO-MID", -0.130, -0.0355, (28, 30, 28, 255))
    dleg("HI-MID", 0.130, -0.0355, (28, 30, 28, 255))
    dleg("AIR", 0.164, -0.0355, (28, 30, 28, 255))
    for lbl, cx in [("IN TRIM", -0.096), ("FIBER CLAD", -0.032), ("EM84 BIAS", 0.032), ("BALLISTICS", 0.096)]:
        dleg(lbl, cx, -0.0375, (22, 22, 24, 255))

    leg_np = np.array(leg, dtype=np.float32) / 255.0
    x0_i, y0_i = int(round(0.03 * size)), int(round(0.06 * size))
    x1_i, y1_i = x0_i + leg_np.shape[1], y0_i + leg_np.shape[0]
    r[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 0]
    g[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 1]
    b[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 2]
    metal[y0_i:y1_i, x0_i:x1_i] = 0.85
    rough[y0_i:y1_i, x0_i:x1_i] = 0.28

    # Reserved jewel_led patch for power status indicator [0.02..0.11] x [0.90..0.95]
    in_j = (uu >= 0.02) & (uu <= 0.11) & (vv >= 0.90) & (vv <= 0.95)
    r = np.where(in_j, 0.22, r)
    g = np.where(in_j, 0.95, g)
    b = np.where(in_j, 0.78, b)
    metal = np.where(in_j, 0.02, metal)
    rough = np.where(in_j, 0.14, rough)

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    nx, ny = _height_to_normal_rg(h_field, 0.48)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def forge_optics_fiber_magiceye() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_fiber_atlas(1024)
    disp_ar = _utility_png(0.012, 0.020, 0.018, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.90, 0.96, 0.94, 0.08, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_fiber_chassis", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_fiber_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.06, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_fiber_ar_glass", glass_ar, glass_nm, (0.92, 0.97, 0.95, 0.08), 0.0, 0.02, (0.0, 0.0, 0.0), "BLEND"),
    ]

    feet = [
        _uv_rubber(
            translate_mesh(
                make_chamfered_box(0.036, 0.008, 0.030, 0.001, 0.0008, segments=1),
                sx * 0.165, -PANEL_HH - 0.004, fz,
            )
        )
        for sx in (-1.0, 1.0)
        for fz in (-0.036, 0.020)
    ]

    # Brushed champagne-titanium mastering bridge body + rear dark-bronze ventilated hood
    body = _uv_champagne(
        translate_mesh(
            make_beveled_box(CHASSIS_W, PANEL_H, BODY_D, 0.0026, segments=2),
            0.0, 0.0, BODY_Z_FRONT - BODY_D * 0.5,
        )
    )
    cheeks = [
        _uv_rosewood(
            translate_mesh(
                make_chamfered_box(CHEEK_W, PANEL_H + 0.002, BODY_D + 0.008, 0.0028, 0.0020, segments=2),
                sx * (CHASSIS_W * 0.5 + CHEEK_W * 0.5), 0.0, BODY_Z_FRONT - BODY_D * 0.5 + 0.001,
            )
        )
        for sx in (-1.0, 1.0)
    ]
    top_grille = _uv_dark_bronze(
        translate_mesh(_slim_box(0.310, 0.006, 0.064, 0.0006), 0.0, PANEL_HH + 0.002, -0.014)
    )

    # Thick protruding polished Schott fused fiber-optic conduit housing (front face strictly behind Display_Fiber wings!)
    taper_housing = _uv_dark_bronze(
        translate_mesh(
            make_chamfered_box(FIBER_W + 0.012, FIBER_H + 0.012, 0.0110, 0.0018, 0.0008, segments=2),
            0.0, FIBER_CY, BODY_Z_FRONT + 0.0050,
        )
    )
    taper_collar = _uv_chrome(
        make_recessed_bezel_rim(
            FIBER_W, FIBER_H, rim_w=0.0046, depth=0.0058,
            cx=0.0, cy=FIBER_CY, cz=FIBER_Z + 0.0004, chamfer=0.0005,
        )
    )

    # 4 proud framed vertical EM84 Magic-Eye tube alcoves + machined chrome retaining collars
    tube_hw_parts: list[MeshData] = []
    ring_prof = [(0.0, 0.0124), (0.0030, 0.0124), (0.0042, 0.0110), (0.0042, 0.0)]
    for tx in TUBE_XS:
        # Dark bronze framed alcove housing wrapping proudly around Display_Tubes & Glass_Tubes
        tube_hw_parts.append(
            _uv_dark_bronze(
                make_recessed_bezel_rim(
                    TUBE_W, TUBE_H, rim_w=0.0034, depth=0.0062,
                    cx=tx, cy=TUBE_CY, cz=BODY_Z_FRONT + 0.0026, chamfer=0.0004,
                )
            )
        )
        # Machined chrome upper & lower tube retaining collars framing the glass ends
        for ry in (TUBE_CY - TUBE_H * 0.5 - 0.0015, TUBE_CY + TUBE_H * 0.5 + 0.0015):
            tube_hw_parts.append(
                _uv_chrome(
                    translate_mesh(
                        rotate_mesh_x(make_lathe_solid(ring_prof, radial_segs=24), -math.pi * 0.5),
                        tx, ry - 0.0012, BODY_Z_FRONT + 0.0024,
                    )
                )
            )

    # Lower control apron legend plate (364 x 42 mm)
    av_span = (0.94 * 1024 / 0.364) * 0.042 / 1024.0
    apron = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.364, 0.042, 0.0024, 0.0004), 0.0, -0.048, BODY_Z_FRONT + 0.0010),
            -0.182, 0.182, -0.069, -0.027,
        ),
        0.94, av_span, 0.03, 0.06,
    )

    mesh_chassis = merge_meshes([*feet, body, *cheeks, top_grille, taper_housing, taper_collar, *tube_hw_parts, apron])

    # Small emerald power status jewel strictly in reserved jewel_led UV band
    mesh_emitter = _uv_jewel_emit(
        translate_mesh(_slim_box(0.009, 0.0028, 0.0016, 0.0002), 0.0, -0.0375, BODY_Z_FRONT + 0.0026)
    )

    # Display_Fiber & Glass_Fiber: widened flat center-crown (78%) + symmetric +-6 deg side tapers (dot = 1.000000)
    pre_fiber_disp = _make_crown_strip(
        0.0, FIBER_CY, FIBER_Z, FIBER_W, FIBER_H, 0.78, 0.0010, FIBER_UV_RANGE[0], FIBER_UV_RANGE[1]
    )
    pre_fiber_glass = remap_glass_safe_uv(
        _make_crown_strip(
            0.0, FIBER_CY, FIBER_Z + 0.0022, FIBER_W + 0.001, FIBER_H + 0.001, 0.78, 0.0010, 0.0, 1.0
        )
    )

    # Display_Tubes & Glass_Tubes: 4 symmetric EM84 tubes with flat center-crown strips (dot = 1.000000)
    tube_disp_list = [
        _make_crown_strip(tx, TUBE_CY, TUBE_Z, TUBE_W, TUBE_H, 0.68, 0.00062, uv0, uv1)
        for tx, (uv0, uv1) in zip(TUBE_XS, TUBE_UV_RANGES)
    ]
    tube_glass_list = [
        _make_crown_strip(tx, TUBE_CY, TUBE_Z + 0.0020, TUBE_W + 0.001, TUBE_H + 0.001, 0.68, 0.00062, 0.0, 1.0)
        for tx in TUBE_XS
    ]
    pre_tubes_disp = merge_meshes(tube_disp_list)
    pre_tubes_glass = remap_glass_safe_uv(merge_meshes(tube_glass_list))

    # 4 lower 56-segment champagne-titanium controls
    mesh_knob = merge_meshes([
        _uv_champagne(make_diamond_cut_knob(radius=0.0108, depth=0.0158, radial_segs=56, chamfer=0.0005, knurl_amp=0.00032)),
        _uv_mint_pip(translate_mesh(_slim_box(0.0016, 0.0050, 0.0012, 0.00015), 0.0, 0.0044, 0.0080)),
    ])
    mesh_switch = merge_meshes([
        _uv_chrome(make_diamond_cut_knob(radius=0.0092, depth=0.0148, radial_segs=56, chamfer=0.0005, knurl_amp=0.00024)),
        _uv_mint_pip(translate_mesh(_slim_box(0.0022, 0.0130, 0.0026, 0.00025), 0.0, 0.0, 0.0081)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("knob", mesh_knob),
        ("switch", mesh_switch),
        ("emitter", mesh_emitter),
        ("fiber_disp", pre_fiber_disp),
        ("fiber_glass", pre_fiber_glass),
        ("tubes_disp", pre_tubes_disp),
        ("tubes_glass", pre_tubes_glass),
    ]:
        assert_ccw_outward(m, f"optics-fiber-magiceye/{nm}")

    verify_uv_and_tilt_hygiene(
        "optics-fiber-magiceye",
        [
            ("mesh_fiber_chassis", mesh_chassis, False),
            ("mesh_fiber_knob", mesh_knob, False),
            ("mesh_fiber_switch", mesh_switch, False),
            ("mesh_fiber_emitter", mesh_emitter, True),
            ("mesh_fiber_glass", pre_fiber_glass, False),
            ("mesh_tubes_glass", pre_tubes_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_fiber_disp,
        pre_tilt_glass=pre_fiber_glass,
    )
    verify_uv_and_tilt_hygiene(
        "optics-fiber-magiceye/tubes",
        [("mesh_tubes_glass", pre_tubes_glass, False)],
        atlas_size=1024,
        pre_tilt_screen=pre_tubes_disp,
        pre_tilt_glass=pre_tubes_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_fiber_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_fiber_knob", mesh_knob, 0),
        GlbMeshSpec("mesh_fiber_switch", mesh_switch, 0),
        GlbMeshSpec("mesh_fiber_emitter", mesh_emitter, 0),
        GlbMeshSpec("mesh_fiber_display", pre_fiber_disp, 1),
        GlbMeshSpec("mesh_fiber_glass", pre_fiber_glass, 2),
        GlbMeshSpec("mesh_tubes_display", pre_tubes_disp, 1),
        GlbMeshSpec("mesh_tubes_glass", pre_tubes_glass, 2),
    ]

    ctrl_z = BODY_Z_FRONT + 0.0096
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Fiber_Emitter", 3, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Fiber", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Fiber", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Tubes", 6, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Tubes", 7, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_InputTrim", 1, (-0.096, -0.0545, ctrl_z)),
        GlbNodeSpec("Knob_FiberClad", 1, (-0.032, -0.0545, ctrl_z)),
        GlbNodeSpec("Knob_TubeBias", 1, (0.032, -0.0545, ctrl_z)),
        GlbNodeSpec("Switch_Ballistics", 2, (0.096, -0.0545, ctrl_z)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "optics-fiber-magiceye")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"optics-fiber-magiceye instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "optics_fiber_magiceye.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] optics_fiber_magiceye.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_optics_fiber_magiceye()
