"""Standalone CAD forge script for `voxel-noir-shadowbox` — Precision Noir Deep Shadowbox Console.

Forges `assets/models/voxel_noir_shadowbox.glb` (396 x 152 x 112 mm bead-blasted charcoal CNC):
- Rounded outer fillets framing a 22 mm deep recessed matte-black optical cavity.
- Flush AR sapphire shield (`Display_Box` + `Glass_Box`, 336 x 96 mm, dot = 1.000000).
- Crisp lower-left `PRECISION NOIR` silkscreen and lower-right satin-stainless encoder bank.
- 4 brushed satin-stainless `56`-segment diamond-knurled rotary knobs:
  `Knob_Gain` (`GAIN`), `Knob_Depth` (`DEPTH`), `Knob_Bracket` (`PEAK`), `Knob_Mode` (`MODE`).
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

TOTAL_W = 0.396
PANEL_H = 0.152
PANEL_HH = PANEL_H * 0.5
BODY_D = 0.112
BODY_Z_FRONT = 0.056
BODY_Z_BACK = BODY_Z_FRONT - BODY_D  # -0.056

SCR_W = 0.336
SCR_H = 0.090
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


def _uv_charcoal(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.03, 0.33, 0.44, 0.82)


def _uv_cavity(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.36, 0.64, 0.44, 0.82)


def _uv_stainless(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.67, 0.82, 0.44, 0.62)


def _uv_trim(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.84, 0.97, 0.44, 0.62)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.67, 0.82, 0.65, 0.82)


def _uv_pip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.84, 0.97, 0.65, 0.82)


def _uv_amber_led(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.320, 0.410, 0.907, 0.943)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0004) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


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


def _bake_shadowbox_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    micro = _value_noise(uu, vv, 175, 175, 21201)
    bead = 0.6 * _value_noise(uu, vv, 220, 220, 21209) + 0.4 * _value_noise(uu, vv, 105, 105, 21211)
    brush = 0.72 * _value_noise(uu, vv, 5, 340, 21217) + 0.28 * _value_noise(uu, vv, 26, 210, 21223)

    # Bead-blasted charcoal anodized aluminum
    r = np.full_like(uu, 0.088) + (bead - 0.5) * 0.015
    g = np.full_like(uu, 0.090) + (bead - 0.5) * 0.015
    b = np.full_like(uu, 0.098) + (bead - 0.5) * 0.017
    rough = np.clip(0.34 + (bead - 0.5) * 0.06, 0.25, 0.44)
    metal = np.full_like(uu, 0.85)
    ao = 0.93 + 0.07 * micro
    h_field = bead * 0.28 + micro * 0.12

    # Ultra-matte black optical cavity walls [0.35..0.65] x [0.42..0.84]
    in_cav = (uu >= 0.35) & (uu <= 0.65) & (vv >= 0.42) & (vv <= 0.84)
    r = np.where(in_cav, 0.018 + (micro - 0.5) * 0.005, r)
    g = np.where(in_cav, 0.019 + (micro - 0.5) * 0.005, g)
    b = np.where(in_cav, 0.022 + (micro - 0.5) * 0.006, b)
    rough = np.where(in_cav, 0.82, rough)
    metal = np.where(in_cav, 0.12, metal)

    # Brushed satin-stainless rotary knobs [0.66..0.83] x [0.42..0.63]
    in_ss = (uu >= 0.66) & (uu <= 0.83) & (vv >= 0.42) & (vv <= 0.63)
    r = np.where(in_ss, 0.72 + (brush - 0.5) * 0.045, r)
    g = np.where(in_ss, 0.74 + (brush - 0.5) * 0.045, g)
    b = np.where(in_ss, 0.78 + (brush - 0.5) * 0.048, b)
    rough = np.where(in_ss, np.clip(0.21 + (brush - 0.5) * 0.04, 0.15, 0.29), rough)
    metal = np.where(in_ss, 0.98, metal)
    h_field = np.where(in_ss, brush * 0.08, h_field)

    # Satin gunmetal trim accents [0.83..0.98] x [0.42..0.63]
    in_tr = (uu > 0.83) & (uu <= 0.98) & (vv >= 0.42) & (vv <= 0.63)
    r = np.where(in_tr, 0.24 + (brush - 0.5) * 0.03, r)
    g = np.where(in_tr, 0.25 + (brush - 0.5) * 0.03, g)
    b = np.where(in_tr, 0.27 + (brush - 0.5) * 0.032, b)
    rough = np.where(in_tr, 0.28, rough)
    metal = np.where(in_tr, 0.94, metal)

    # Elastomer feet [0.66..0.83] x [0.64..0.84]
    in_rub = (uu >= 0.66) & (uu <= 0.83) & (vv >= 0.64) & (vv <= 0.84)
    r = np.where(in_rub, 0.025 + (micro - 0.5) * 0.005, r)
    g = np.where(in_rub, 0.025 + (micro - 0.5) * 0.005, g)
    b = np.where(in_rub, 0.029 + (micro - 0.5) * 0.005, b)
    rough = np.where(in_rub, 0.90, rough)
    metal = np.where(in_rub, 0.02, metal)

    # Ruby vermilion engraved knob index pip [0.83..0.98] x [0.64..0.84]
    in_pip = (uu > 0.83) & (uu <= 0.98) & (vv >= 0.64) & (vv <= 0.84)
    r = np.where(in_pip, 0.95, r)
    g = np.where(in_pip, 0.22, g)
    b = np.where(in_pip, 0.14, b)
    rough = np.where(in_pip, 0.25, rough)
    metal = np.where(in_pip, 0.10, metal)

    # Lower fascia silkscreen apron (360 x 35 mm)
    strip_w_m = 0.360
    strip_h_m = 0.035
    iso_w = int(round(0.94 * size))
    iso_h = max(36, int(round((iso_w / strip_w_m) * strip_h_m)))
    leg = Image.new("RGBA", (iso_w, iso_h), (21, 22, 24, 255))
    draw = ImageDraw.Draw(leg)
    f_title = _load_font(14)
    f_sub = _load_font(9)
    f_lbl = _load_font(10)

    def dtxt(txt: str, wx: float, wy: float, font, fill) -> None:
        bb = font.getbbox(txt)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        px = ((wx + strip_w_m * 0.5) / strip_w_m) * iso_w - tw * 0.5 - bb[0]
        py = ((strip_h_m * 0.5 - (wy - (-0.0565))) / strip_h_m) * iso_h - th * 0.5 - bb[1]
        draw.text((px, py), txt, fill=fill, font=font)

    dtxt("PRECISION NOIR", -0.114, -0.052, f_title, (238, 238, 242, 255))
    dtxt("SHADOWBOX  ·  22MM OPTIC CAVITY", -0.102, -0.064, f_sub, (186, 192, 206, 255))
    for lbl, cx in [("GAIN", 0.032), ("DEPTH", 0.072), ("PEAK", 0.112), ("MODE", 0.152)]:
        dtxt(lbl, cx, -0.0466, f_lbl, (234, 236, 242, 255))

    leg_np = np.array(leg, dtype=np.float32) / 255.0
    x0_i, y0_i = int(round(0.03 * size)), int(round(0.06 * size))
    x1_i, y1_i = x0_i + leg_np.shape[1], y0_i + leg_np.shape[0]
    r[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 0]
    g[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 1]
    b[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 2]
    metal[y0_i:y1_i, x0_i:x1_i] = 0.22
    rough[y0_i:y1_i, x0_i:x1_i] = 0.42

    # Reserved amber_led jewel patch [0.31..0.42] x [0.90..0.95]
    in_led = (uu >= 0.31) & (uu <= 0.42) & (vv >= 0.90) & (vv <= 0.95)
    r = np.where(in_led, 1.00, r)
    g = np.where(in_led, 0.24, g)
    b = np.where(in_led, 0.12, b)
    metal = np.where(in_led, 0.02, metal)
    rough = np.where(in_led, 0.14, rough)

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    nx, ny = _height_to_normal_rg(h_field, 0.42)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def forge_voxel_noir_shadowbox() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_shadowbox_atlas(1024)
    disp_ar = _utility_png(0.015, 0.014, 0.020, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.88, 0.92, 0.98, 0.07, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_shadowbox_chassis", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_shadowbox_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.07, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_shadowbox_ar_glass", glass_ar, glass_nm, (0.90, 0.93, 0.98, 0.07), 0.0, 0.02, (0.0, 0.0, 0.0), "BLEND"),
    ]

    feet = [
        _uv_rubber(
            translate_mesh(
                make_chamfered_box(0.036, 0.008, 0.030, 0.001, 0.0008, segments=1),
                sx * 0.156, -PANEL_HH - 0.004, fz,
            )
        )
        for sx in (-1.0, 1.0)
        for fz in (-0.034, 0.030)
    ]

    # Rounded outer-fillet charcoal CNC desktop shadowbox console
    body = _uv_charcoal(
        translate_mesh(
            make_beveled_box(TOTAL_W, PANEL_H, BODY_D, 0.0068, segments=3),
            0.0, 0.0, BODY_Z_FRONT - BODY_D * 0.5,
        )
    )
    # 22 mm deep recessed matte-black optical cavity rim framing Display_Box (protrudes cleanly around border)
    cavity_outer = _uv_charcoal(
        make_recessed_bezel_rim(
            SCR_W + 0.008, SCR_H + 0.008, rim_w=0.008, depth=0.010,
            cx=SCR_CX, cy=SCR_CY, cz=BODY_Z_FRONT + 0.0030, chamfer=0.0016,
        )
    )
    cavity_inner = _uv_cavity(
        make_recessed_bezel_rim(
            SCR_W, SCR_H, rim_w=0.0055, depth=0.022,
            cx=SCR_CX, cy=SCR_CY, cz=BODY_Z_FRONT + 0.0020, chamfer=0.0008,
        )
    )
    # Machined top acoustic vent slots (decorative shallow grooves)
    vents = [
        _uv_trim(
            translate_mesh(_slim_box(0.024, 0.003, 0.056, 0.0004), -0.14 + i * 0.040, PANEL_HH + 0.0005, -0.014)
        )
        for i in range(8)
    ]
    # 8 rear heatsink fins
    heatsinks = [
        _uv_charcoal(
            translate_mesh(_slim_box(0.005, PANEL_H - 0.028, 0.016, 0.0005), -0.140 + i * 0.040, 0.0, BODY_Z_BACK - 0.007)
        )
        for i in range(8)
    ]
    # Lower fascia legend plate flush on front face
    apron_v_span = (0.94 * 1024 / 0.360) * 0.035 / 1024.0
    apron = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.360, 0.035, 0.0020, 0.0003), 0.0, -0.0565, BODY_Z_FRONT + 0.0008),
            -0.180, 0.180, -0.074, -0.039,
        ),
        0.94, apron_v_span, 0.03, 0.06,
    )

    mesh_chassis = merge_meshes([*feet, body, cavity_outer, cavity_inner, *vents, *heatsinks, apron])

    # Co-planar Display_Box & Glass_Box (dot = 1.000000)
    pre_screen = translate_mesh(make_display_quad(SCR_W, SCR_H, BODY_Z_FRONT + 0.0010), SCR_CX, SCR_CY, 0.0)
    pre_glass = translate_mesh(
        remap_glass_safe_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, BODY_Z_FRONT + 0.0040)),
        SCR_CX, SCR_CY, 0.0,
    )

    # Tiny vermilion standby jewel strictly inside reserved amber_led UV patch
    mesh_emitter = _uv_amber_led(
        translate_mesh(_slim_box(0.008, 0.0022, 0.0016, 0.0002), -0.168, -0.055, BODY_Z_FRONT + 0.0024)
    )

    # 4 brushed satin-stainless 56-segment diamond-knurled front rotary knobs (local_center.xy == (0,0))
    mesh_knob = merge_meshes([
        _uv_stainless(make_diamond_cut_knob(radius=0.0092, depth=0.0160, radial_segs=56, chamfer=0.0005, knurl_amp=0.00034)),
        _uv_pip(translate_mesh(_slim_box(0.0016, 0.0048, 0.0012, 0.00015), 0.0, 0.0038, 0.0081)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("knob", mesh_knob),
        ("emitter", mesh_emitter),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"voxel-noir-shadowbox/{nm}")

    verify_uv_and_tilt_hygiene(
        "voxel-noir-shadowbox",
        [
            ("mesh_box_chassis", mesh_chassis, False),
            ("mesh_box_knob", mesh_knob, False),
            ("mesh_box_emitter", mesh_emitter, True),
            ("mesh_box_glass", pre_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_box_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_box_knob", mesh_knob, 0),
        GlbMeshSpec("mesh_box_emitter", mesh_emitter, 0),
        GlbMeshSpec("mesh_box_display", pre_screen, 1),
        GlbMeshSpec("mesh_box_glass", pre_glass, 2),
    ]

    ctrl_z = BODY_Z_FRONT + 0.0098
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Box_Emitter", 2, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Box", 3, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Box", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_Gain", 1, (0.032, -0.0595, ctrl_z)),
        GlbNodeSpec("Knob_Depth", 1, (0.072, -0.0595, ctrl_z)),
        GlbNodeSpec("Knob_Bracket", 1, (0.112, -0.0595, ctrl_z)),
        GlbNodeSpec("Knob_Mode", 1, (0.152, -0.0595, ctrl_z)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "voxel-noir-shadowbox")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"voxel-noir-shadowbox instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "voxel_noir_shadowbox.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] voxel_noir_shadowbox.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_voxel_noir_shadowbox()
