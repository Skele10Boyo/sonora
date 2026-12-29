"""Standalone CAD forge script for `voxel-crystal-strata` — Smoked-Crystal Monolith & Z-Cascade Strata.

Forges `assets/models/voxel_crystal_strata.glb` (384 x 154 x 104 mm smoked borosilicate crystal + gunmetal cradle):
- Heavy 45-degree diamond-chamfered smoked-borosilicate solid optical crystal monolith body
  (`mat_crystal_obsidian`, clearcoat glossy bevel perimeter without colliding with AR `Glass_Crystal`).
- Co-planar `Display_Crystal` + chamfered-crown `Glass_Crystal` (324 x 96 mm, dot = 1.000000,
  z_glass_min > z_display_max + 0.0010 m).
- Weighted dark-gunmetal base cradle housing 4 flush-recessed `56`-segment titanium rotary dials:
  `Knob_Cascade`, `Knob_LaserFrame`, `Knob_AmberCore`, `Switch_Reticle`.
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
    make_display_quad,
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

TOTAL_W = 0.384
PANEL_H = 0.154
PANEL_HH = PANEL_H * 0.5
BODY_D = 0.104
BODY_Z_FRONT = 0.052
BODY_Z_BACK = BODY_Z_FRONT - BODY_D  # -0.052

SCR_W = 0.324
SCR_H = 0.096
SCR_CX = 0.0
SCR_CY = 0.018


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


def _uv_crystal_body(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.03, 0.33, 0.44, 0.82)


def _uv_cradle(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.36, 0.64, 0.44, 0.82)


def _uv_titanium(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.67, 0.82, 0.44, 0.62)


def _uv_gold_brass(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.84, 0.97, 0.44, 0.62)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.67, 0.82, 0.65, 0.82)


def _uv_amber_pip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.84, 0.97, 0.65, 0.82)


def _uv_amber_led(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.320, 0.410, 0.907, 0.943)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0004) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _make_crystal_crown_sheet(w: float, h: float, z_back: float, z_front: float, bevel: float = 0.0014) -> MeshData:
    """Outward CCW front-facing optical crystal sheet with symmetric 1.4 mm 45-deg crown bevel.

    Guarantees z_min == z_back > z_display + 0.0010 m and primary front plane dot == 1.000000.
    """
    hw, hh = w * 0.5, h * 0.5
    iw, ih = hw - bevel, hh - bevel
    # Flat primary front quad + 4 outward-CCW 45-deg bevel skirts
    pos = np.array([
        # Front face (0..3)
        [-iw, -ih, z_front], [iw, -ih, z_front], [iw, ih, z_front], [-iw, ih, z_front],
        # Top skirt (4..7)
        [-iw, ih, z_front], [iw, ih, z_front], [hw, hh, z_back], [-hw, hh, z_back],
        # Bottom skirt (8..11)
        [-hw, -hh, z_back], [hw, -hh, z_back], [iw, -ih, z_front], [-iw, -ih, z_front],
        # Right skirt (12..15)
        [iw, -ih, z_front], [hw, -hh, z_back], [hw, hh, z_back], [iw, ih, z_front],
        # Left skirt (16..19)
        [-hw, -hh, z_back], [-iw, -ih, z_front], [-iw, ih, z_front], [-hw, hh, z_back],
    ], dtype=np.float32)
    uv = np.stack([
        np.clip((pos[:, 0] + hw) / max(w, 1e-6), 0.0, 1.0),
        np.clip(1.0 - (pos[:, 1] + hh) / max(h, 1e-6), 0.0, 1.0),
    ], axis=-1).astype(np.float32)
    idx_list = []
    for q in range(5):
        b = q * 4
        idx_list.extend([b, b + 1, b + 2, b, b + 2, b + 3])
    idx = np.array(idx_list, dtype=np.uint32)
    nrm, tan = compute_weighted_normals_and_tangents(pos, uv, idx)
    return MeshData(pos, nrm, tan, uv, idx)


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


def _bake_crystal_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    micro = _value_noise(uu, vv, 170, 170, 21401)
    bead = 0.6 * _value_noise(uu, vv, 200, 200, 21407) + 0.4 * _value_noise(uu, vv, 95, 95, 21419)
    brush = 0.72 * _value_noise(uu, vv, 5, 320, 21433) + 0.28 * _value_noise(uu, vv, 24, 210, 21467)

    # Smoked borosilicate obsidian crystal body (deep tinted blue-charcoal, high gloss)
    r = np.full_like(uu, 0.032) + (micro - 0.5) * 0.006
    g = np.full_like(uu, 0.036) + (micro - 0.5) * 0.006
    b = np.full_like(uu, 0.048) + (micro - 0.5) * 0.008
    rough = np.clip(0.09 + (micro - 0.5) * 0.02, 0.06, 0.14)
    metal = np.full_like(uu, 0.18)
    ao = 0.96 + 0.04 * micro
    h_field = micro * 0.06

    # Weighted dark-gunmetal base cradle [0.35..0.65] x [0.42..0.84]
    in_cr = (uu >= 0.35) & (uu <= 0.65) & (vv >= 0.42) & (vv <= 0.84)
    r = np.where(in_cr, 0.145 + (bead - 0.5) * 0.020, r)
    g = np.where(in_cr, 0.150 + (bead - 0.5) * 0.020, g)
    b = np.where(in_cr, 0.168 + (bead - 0.5) * 0.022, b)
    rough = np.where(in_cr, np.clip(0.32 + (bead - 0.5) * 0.06, 0.24, 0.42), rough)
    metal = np.where(in_cr, 0.91, metal)
    h_field = np.where(in_cr, bead * 0.24, h_field)

    # Brushed titanium dials [0.66..0.83] x [0.42..0.63]
    in_ti = (uu >= 0.66) & (uu <= 0.83) & (vv >= 0.42) & (vv <= 0.63)
    r = np.where(in_ti, 0.42 + (brush - 0.5) * 0.040, r)
    g = np.where(in_ti, 0.43 + (brush - 0.5) * 0.040, g)
    b = np.where(in_ti, 0.46 + (brush - 0.5) * 0.042, b)
    rough = np.where(in_ti, 0.24, rough)
    metal = np.where(in_ti, 0.96, metal)

    # Warm brass accent trim ring [0.83..0.98] x [0.42..0.63]
    in_br = (uu > 0.83) & (uu <= 0.98) & (vv >= 0.42) & (vv <= 0.63)
    r = np.where(in_br, 0.78 + (brush - 0.5) * 0.03, r)
    g = np.where(in_br, 0.56 + (brush - 0.5) * 0.025, g)
    b = np.where(in_br, 0.24 + (brush - 0.5) * 0.02, b)
    rough = np.where(in_br, 0.22, rough)
    metal = np.where(in_br, 0.96, metal)

    # Elastomer feet [0.66..0.83] x [0.64..0.84]
    in_rub = (uu >= 0.66) & (uu <= 0.83) & (vv >= 0.64) & (vv <= 0.84)
    r = np.where(in_rub, 0.022 + (micro - 0.5) * 0.005, r)
    g = np.where(in_rub, 0.022 + (micro - 0.5) * 0.005, g)
    b = np.where(in_rub, 0.026 + (micro - 0.5) * 0.005, b)
    rough = np.where(in_rub, 0.90, rough)
    metal = np.where(in_rub, 0.02, metal)

    # Amber-gold indicator pip [0.83..0.98] x [0.64..0.84]
    in_pip = (uu > 0.83) & (uu <= 0.98) & (vv >= 0.64) & (vv <= 0.84)
    r = np.where(in_pip, 1.00, r)
    g = np.where(in_pip, 0.68, g)
    b = np.where(in_pip, 0.22, b)
    rough = np.where(in_pip, 0.22, rough)
    metal = np.where(in_pip, 0.14, metal)

    # Cradle front silkscreen strip (364 x 30 mm)
    strip_w_m = 0.364
    strip_h_m = 0.030
    iso_w = int(round(0.94 * size))
    iso_h = max(34, int(round((iso_w / strip_w_m) * strip_h_m)))
    leg = Image.new("RGBA", (iso_w, iso_h), (24, 25, 29, 255))
    draw = ImageDraw.Draw(leg)
    f_title = _load_font(12)
    f_lbl = _load_font(9)

    def dtxt(txt: str, wx: float, wy: float, font, fill) -> None:
        bb = font.getbbox(txt)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        px = ((wx + strip_w_m * 0.5) / strip_w_m) * iso_w - tw * 0.5 - bb[0]
        py = ((strip_h_m * 0.5 - (wy - (-0.058))) / strip_h_m) * iso_h - th * 0.5 - bb[1]
        draw.text((px, py), txt, fill=fill, font=font)

    dtxt("CRYSTAL STRATA  ·  BOROSILICATE Z-CASCADE", -0.088, -0.058, f_title, (242, 208, 152, 255))
    for lbl, cx in [("CASCADE", 0.044), ("FRAME", 0.082), ("AMBER", 0.120), ("RETICLE", 0.156)]:
        dtxt(lbl, cx, -0.0475, f_lbl, (226, 226, 232, 255))

    leg_np = np.array(leg, dtype=np.float32) / 255.0
    x0_i, y0_i = int(round(0.03 * size)), int(round(0.06 * size))
    x1_i, y1_i = x0_i + leg_np.shape[1], y0_i + leg_np.shape[0]
    r[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 0]
    g[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 1]
    b[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 2]
    metal[y0_i:y1_i, x0_i:x1_i] = 0.25
    rough[y0_i:y1_i, x0_i:x1_i] = 0.42

    # Reserved amber_led jewel [0.31..0.42] x [0.90..0.95]
    in_led = (uu >= 0.31) & (uu <= 0.42) & (vv >= 0.90) & (vv <= 0.95)
    r = np.where(in_led, 1.00, r)
    g = np.where(in_led, 0.58, g)
    b = np.where(in_led, 0.14, b)
    metal = np.where(in_led, 0.02, metal)
    rough = np.where(in_led, 0.14, rough)

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    nx, ny = _height_to_normal_rg(h_field, 0.38)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def forge_voxel_crystal_strata() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_crystal_atlas(1024)
    disp_ar = _utility_png(0.015, 0.014, 0.022, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.86, 0.90, 0.98, 0.08, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    # Note: NEVER include "glass" or "BLEND" on opaque crystal rim material!
    materials = [
        GlbMaterialSpec("mat_voxel_crystal_obsidian", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_voxel_crystal_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.06, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_voxel_crystal_ar_glass", glass_ar, glass_nm, (0.88, 0.92, 0.98, 0.08), 0.0, 0.018, (0.0, 0.0, 0.0), "BLEND"),
    ]

    feet = [
        _uv_rubber(
            translate_mesh(
                make_chamfered_box(0.036, 0.008, 0.030, 0.001, 0.0008, segments=1),
                sx * 0.152, -PANEL_HH - 0.004, fz,
            )
        )
        for sx in (-1.0, 1.0)
        for fz in (-0.032, 0.028)
    ]

    # Heavy 45-degree diamond-chamfered smoked-borosilicate solid optical crystal monolith block
    crystal_block = _uv_crystal_body(
        translate_mesh(
            make_chamfered_box(0.354, 0.122, BODY_D - 0.014, top_front_chamfer=0.014, bevel=0.008, segments=2),
            0.0, 0.016, BODY_Z_FRONT - (BODY_D - 0.014) * 0.5 - 0.002,
        )
    )
    # Side diamond-chamfered crystal cheek ribs
    bevel_cheeks = [
        _uv_crystal_body(
            translate_mesh(
                make_chamfered_box(0.014, 0.114, BODY_D - 0.020, top_front_chamfer=0.010, bevel=0.004, segments=2),
                sx * 0.178, 0.016, BODY_Z_FRONT - (BODY_D - 0.020) * 0.5 - 0.004,
            )
        )
        for sx in (-1.0, 1.0)
    ]
    # Thin brass-anodized datum trim collar separating crystal monolith from base cradle
    collar = _uv_gold_brass(
        translate_mesh(_slim_box(0.376, 0.0032, BODY_D + 0.002, 0.0005), 0.0, -0.042, 0.0)
    )
    # Weighted dark-gunmetal base cradle seating the crystal monolith
    cradle = _uv_cradle(
        translate_mesh(
            make_beveled_box(TOTAL_W, 0.034, BODY_D + 0.008, 0.0028, segments=2),
            0.0, -0.060, 0.0,
        )
    )
    # Deep recessed aperture frame on crystal front face
    bezel = _uv_crystal_body(
        make_recessed_bezel_rim(
            SCR_W, SCR_H, rim_w=0.0068, depth=0.0090,
            cx=SCR_CX, cy=SCR_CY, cz=BODY_Z_FRONT - 0.0010, chamfer=0.0022,
        )
    )
    # Rear dark-gunmetal thermal spine
    rear_spine = [
        _uv_cradle(
            translate_mesh(_slim_box(0.006, 0.106, 0.014, 0.0006), -0.120 + i * 0.040, 0.014, BODY_Z_BACK + 0.002)
        )
        for i in range(7)
    ]
    apron_v_span = (0.94 * 1024 / 0.364) * 0.030 / 1024.0
    apron = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.364, 0.030, 0.0018, 0.0003), 0.0, -0.058, BODY_Z_FRONT + 0.0042),
            -0.182, 0.182, -0.073, -0.043,
        ),
        0.94, apron_v_span, 0.03, 0.06,
    )

    mesh_chassis = merge_meshes([*feet, crystal_block, *bevel_cheeks, collar, cradle, bezel, *rear_spine, apron])

    # Co-planar Display_Crystal & 1.4 mm 45-deg diamond-crown Glass_Crystal (dot = 1.000000, z_glass_min = disp_z + 0.0014)
    disp_z = BODY_Z_FRONT - 0.0008
    pre_screen = translate_mesh(make_display_quad(SCR_W, SCR_H, disp_z), SCR_CX, SCR_CY, 0.0)
    pre_glass = translate_mesh(
        remap_glass_safe_uv(_make_crystal_crown_sheet(SCR_W + 0.002, SCR_H + 0.002, disp_z + 0.0014, disp_z + 0.0038, bevel=0.0014)),
        SCR_CX, SCR_CY, 0.0,
    )

    # Warm amber power jewel strictly inside reserved amber_led band
    mesh_emitter = _uv_amber_led(
        translate_mesh(_slim_box(0.010, 0.0022, 0.0016, 0.0002), -0.172, -0.058, BODY_Z_FRONT + 0.0056)
    )

    # 4 flush-recessed 56-segment titanium front rotary dials (local_center.xy == (0,0))
    mesh_knob = merge_meshes([
        _uv_titanium(make_diamond_cut_knob(radius=0.0096, depth=0.0145, radial_segs=56, chamfer=0.0005, knurl_amp=0.00032)),
        _uv_amber_pip(translate_mesh(_slim_box(0.0015, 0.0044, 0.0011, 0.00014), 0.0, 0.0038, 0.0074)),
    ])
    mesh_switch = merge_meshes([
        _uv_gold_brass(make_diamond_cut_knob(radius=0.0086, depth=0.0138, radial_segs=56, chamfer=0.0005, knurl_amp=0.00024)),
        _uv_amber_pip(translate_mesh(_slim_box(0.0019, 0.0114, 0.0022, 0.00022), 0.0, 0.0, 0.0072)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("knob", mesh_knob),
        ("switch", mesh_switch),
        ("emitter", mesh_emitter),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"voxel-crystal-strata/{nm}")

    verify_uv_and_tilt_hygiene(
        "voxel-crystal-strata",
        [
            ("mesh_crystal_chassis", mesh_chassis, False),
            ("mesh_crystal_knob", mesh_knob, False),
            ("mesh_crystal_switch", mesh_switch, False),
            ("mesh_crystal_emitter", mesh_emitter, True),
            ("mesh_crystal_glass", pre_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_crystal_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_crystal_knob", mesh_knob, 0),
        GlbMeshSpec("mesh_crystal_switch", mesh_switch, 0),
        GlbMeshSpec("mesh_crystal_emitter", mesh_emitter, 0),
        GlbMeshSpec("mesh_crystal_display", pre_screen, 1),
        GlbMeshSpec("mesh_crystal_glass", pre_glass, 2),
    ]

    ctrl_z = BODY_Z_FRONT + 0.0118
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Crystal_Emitter", 3, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Crystal", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Crystal", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_Cascade", 1, (0.044, -0.058, ctrl_z)),
        GlbNodeSpec("Knob_LaserFrame", 1, (0.082, -0.058, ctrl_z)),
        GlbNodeSpec("Knob_AmberCore", 1, (0.120, -0.058, ctrl_z)),
        GlbNodeSpec("Switch_Reticle", 2, (0.156, -0.058, ctrl_z)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "voxel-crystal-strata")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"voxel-crystal-strata instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "voxel_crystal_strata.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] voxel_crystal_strata.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_voxel_crystal_strata()
