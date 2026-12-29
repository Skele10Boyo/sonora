"""Standalone CAD forge script for `voxel-pulse-void` — Dark-Void 3D Voxel Point-Cloud Monolith.

Forges `assets/models/voxel_pulse_void.glb` (388 x 154 x 76 mm stealth obsidian titanium):
- Ultra-minimalist stealth architectural monolith (`95%` open pitch-black optical aperture).
- 4.5 mm chamfered matte-obsidian titanium knife-edge frame over a recessed lower stealth ledge.
- Rear horizontal cooling ribs and 4 inset elastomer isolation feet (no baked slab).
- Flush AR optical window (`Display_Void` + `Glass_Void`, 366 x 114 mm, dot = 1.000000).
- 4 `56`-segment diamond-knurled black-titanium front controls (`Knob_Pitch`, `Knob_RailPulse`,
  `Knob_Halo`, `Switch_Chroma`).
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

TOTAL_W = 0.388
PANEL_H = 0.154
PANEL_HH = PANEL_H * 0.5
BODY_D = 0.076
BODY_Z_FRONT = 0.038
BODY_Z_BACK = BODY_Z_FRONT - BODY_D  # -0.038

SCR_W = 0.366
SCR_H = 0.110
SCR_CX = 0.0
SCR_CY = 0.017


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


# Strict non-emissive UV regions (all v <= 0.84)
def _uv_obsidian_ti(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.03, 0.33, 0.44, 0.82)


def _uv_stealth_ledge(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.36, 0.64, 0.44, 0.82)


def _uv_knob_ti(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.67, 0.82, 0.44, 0.62)


def _uv_chamfer_metal(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.84, 0.97, 0.44, 0.62)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.67, 0.82, 0.65, 0.82)


def _uv_crimson_pip(m: MeshData) -> MeshData:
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


def _bake_void_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    micro = _value_noise(uu, vv, 160, 160, 21101)
    bead = 0.65 * _value_noise(uu, vv, 210, 210, 21107) + 0.35 * _value_noise(uu, vv, 95, 95, 21113)
    brush = 0.72 * _value_noise(uu, vv, 6, 320, 21119) + 0.28 * _value_noise(uu, vv, 24, 200, 21121)

    # Default: matte obsidian bead-blasted titanium
    r = np.full_like(uu, 0.046) + (bead - 0.5) * 0.010
    g = np.full_like(uu, 0.048) + (bead - 0.5) * 0.010
    b = np.full_like(uu, 0.054) + (bead - 0.5) * 0.012
    rough = np.clip(0.32 + (bead - 0.5) * 0.06, 0.24, 0.42)
    metal = np.full_like(uu, 0.88)
    ao = 0.94 + 0.06 * micro
    h_field = bead * 0.24 + micro * 0.10

    # Stealth recessed ledge [0.35..0.65] x [0.42..0.84]
    in_ledge = (uu >= 0.35) & (uu <= 0.65) & (vv >= 0.42) & (vv <= 0.84)
    r = np.where(in_ledge, 0.028 + (micro - 0.5) * 0.008, r)
    g = np.where(in_ledge, 0.030 + (micro - 0.5) * 0.008, g)
    b = np.where(in_ledge, 0.034 + (micro - 0.5) * 0.009, b)
    rough = np.where(in_ledge, 0.48, rough)
    metal = np.where(in_ledge, 0.72, metal)

    # Black-titanium brushed rotary knobs [0.66..0.83] x [0.42..0.63]
    in_kti = (uu >= 0.66) & (uu <= 0.83) & (vv >= 0.42) & (vv <= 0.63)
    r = np.where(in_kti, 0.165 + (brush - 0.5) * 0.028, r)
    g = np.where(in_kti, 0.170 + (brush - 0.5) * 0.028, g)
    b = np.where(in_kti, 0.184 + (brush - 0.5) * 0.030, b)
    rough = np.where(in_kti, np.clip(0.24 + (brush - 0.5) * 0.04, 0.18, 0.32), rough)
    metal = np.where(in_kti, 0.95, metal)
    h_field = np.where(in_kti, brush * 0.09, h_field)

    # Diamond-cut gunmetal chamfer metal [0.83..0.98] x [0.42..0.63]
    in_ch = (uu > 0.83) & (uu <= 0.98) & (vv >= 0.42) & (vv <= 0.63)
    r = np.where(in_ch, 0.36 + (brush - 0.5) * 0.032, r)
    g = np.where(in_ch, 0.38 + (brush - 0.5) * 0.032, g)
    b = np.where(in_ch, 0.41 + (brush - 0.5) * 0.034, b)
    rough = np.where(in_ch, 0.18, rough)
    metal = np.where(in_ch, 0.97, metal)

    # Elastomer feet [0.66..0.83] x [0.64..0.84]
    in_rub = (uu >= 0.66) & (uu <= 0.83) & (vv >= 0.64) & (vv <= 0.84)
    r = np.where(in_rub, 0.022 + (micro - 0.5) * 0.005, r)
    g = np.where(in_rub, 0.022 + (micro - 0.5) * 0.005, g)
    b = np.where(in_rub, 0.026 + (micro - 0.5) * 0.005, b)
    rough = np.where(in_rub, 0.90, rough)
    metal = np.where(in_rub, 0.02, metal)

    # Dragon crimson engraved indicator pip [0.83..0.98] x [0.64..0.84]
    in_pip = (uu > 0.83) & (uu <= 0.98) & (vv >= 0.64) & (vv <= 0.84)
    r = np.where(in_pip, 0.96, r)
    g = np.where(in_pip, 0.16, g)
    b = np.where(in_pip, 0.12, b)
    rough = np.where(in_pip, 0.24, rough)
    metal = np.where(in_pip, 0.12, metal)

    # Lower stealth ledge silkscreen [0.03..0.97] x [0.06..0.18]
    strip_w_m = 0.368
    strip_h_m = 0.028
    iso_w = int(round(0.94 * size))
    iso_h = max(32, int(round((iso_w / strip_w_m) * strip_h_m)))
    leg = Image.new("RGBA", (iso_w, iso_h), (11, 12, 14, 255))
    draw = ImageDraw.Draw(leg)
    f_title = _load_font(12)
    f_lbl = _load_font(10)

    def dtxt(txt: str, wx: float, wy: float, font, fill) -> None:
        bb = font.getbbox(txt)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        px = ((wx + strip_w_m * 0.5) / strip_w_m) * iso_w - tw * 0.5 - bb[0]
        py = ((strip_h_m * 0.5 - (wy - (-0.059))) / strip_h_m) * iso_h - th * 0.5 - bb[1]
        draw.text((px, py), txt, fill=fill, font=font)

    dtxt("VOXEL PULSE VOID  ·  3D LATTICE", -0.095, -0.060, f_title, (226, 224, 228, 255))
    for lbl, cx in [("DENSITY", 0.044), ("RAILS", 0.082), ("HALO", 0.120), ("CHROMA", 0.156)]:
        dtxt(lbl, cx, -0.0485, f_lbl, (206, 208, 218, 255))

    leg_np = np.array(leg, dtype=np.float32) / 255.0
    x0_i, y0_i = int(round(0.03 * size)), int(round(0.06 * size))
    x1_i, y1_i = x0_i + leg_np.shape[1], y0_i + leg_np.shape[0]
    r[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 0]
    g[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 1]
    b[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 2]
    metal[y0_i:y1_i, x0_i:x1_i] = 0.28
    rough[y0_i:y1_i, x0_i:x1_i] = 0.44

    # Reserved amber/crimson status jewel [0.31..0.42] x [0.90..0.95] (ONLY mesh_void_emitter)
    in_led = (uu >= 0.31) & (uu <= 0.42) & (vv >= 0.90) & (vv <= 0.95)
    r = np.where(in_led, 1.00, r)
    g = np.where(in_led, 0.14, g)
    b = np.where(in_led, 0.08, b)
    metal = np.where(in_led, 0.02, metal)
    rough = np.where(in_led, 0.14, rough)

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    nx, ny = _height_to_normal_rg(h_field, 0.40)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def forge_voxel_pulse_void() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_void_atlas(1024)
    disp_ar = _utility_png(0.015, 0.010, 0.012, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.90, 0.90, 0.95, 0.06, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_voxel_void_chassis", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_voxel_void_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.06, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_voxel_void_ar_glass", glass_ar, glass_nm, (0.94, 0.92, 0.96, 0.06), 0.0, 0.02, (0.0, 0.0, 0.0), "BLEND"),
    ]

    feet = [
        _uv_rubber(
            translate_mesh(
                make_chamfered_box(0.032, 0.007, 0.024, 0.0009, 0.0007, segments=1),
                sx * 0.148, -PANEL_HH - 0.0035, fz,
            )
        )
        for sx in (-1.0, 1.0)
        for fz in (-0.022, 0.016)
    ]

    # Ultra-slim stealth monolith housing with 4.5 mm knife-edge perimeter chamfers
    body = _uv_obsidian_ti(
        translate_mesh(
            make_beveled_box(TOTAL_W, PANEL_H, BODY_D, 0.0045, segments=2),
            0.0, 0.0, BODY_Z_FRONT - BODY_D * 0.5,
        )
    )
    # Recessed lower stealth ledge housing the 4 encoders
    ledge = _uv_stealth_ledge(
        translate_mesh(
            make_chamfered_box(0.378, 0.030, 0.010, 0.0018, 0.0010, segments=2),
            0.0, -0.059, BODY_Z_FRONT - 0.0020,
        )
    )
    # Rear cooling ribs (horizontal architectural monolith spines)
    rear_ribs = [
        _uv_obsidian_ti(
            translate_mesh(
                _slim_box(0.340, 0.0045, 0.014, 0.0006),
                0.0, -0.048 + i * 0.016, BODY_Z_BACK - 0.006,
            )
        )
        for i in range(7)
    ]
    # 4.5 mm knife-edge titanium optical bezel framing the 95%-open dark aperture
    bezel = _uv_chamfer_metal(
        make_recessed_bezel_rim(
            SCR_W, SCR_H, rim_w=0.0045, depth=0.0072,
            cx=SCR_CX, cy=SCR_CY, cz=BODY_Z_FRONT + 0.0014, chamfer=0.0016,
        )
    )
    # Micro fasteners along outer rear edge (4 countersunk cap screws)
    screw_prof = [(0.0, 0.0024), (0.0018, 0.0024), (0.0024, 0.0016), (0.0024, 0.0)]
    screws = [
        _uv_chamfer_metal(
            translate_mesh(
                rotate_mesh_x(make_lathe_solid(screw_prof, radial_segs=6), math.pi),
                sx * 0.172, sy * 0.062, BODY_Z_BACK - 0.0005,
            )
        )
        for sx in (-1.0, 1.0)
        for sy in (-1.0, 1.0)
    ]
    # Lower silkscreen legend strip flush on stealth ledge
    apron_v_span = (0.94 * 1024 / 0.368) * 0.028 / 1024.0
    apron = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.368, 0.028, 0.0016, 0.00025), 0.0, -0.059, BODY_Z_FRONT + 0.0032),
            -0.184, 0.184, -0.073, -0.045,
        ),
        0.94, apron_v_span, 0.03, 0.06,
    )

    mesh_chassis = merge_meshes([*feet, body, ledge, *rear_ribs, bezel, *screws, apron])

    # Co-planar Display_Void & Glass_Void (exact matching XY center, dot = 1.000000)
    pre_screen = translate_mesh(make_display_quad(SCR_W, SCR_H, BODY_Z_FRONT + 0.0008), SCR_CX, SCR_CY, 0.0)
    pre_glass = translate_mesh(
        remap_glass_safe_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, BODY_Z_FRONT + 0.0034)),
        SCR_CX, SCR_CY, 0.0,
    )

    # Subtle crimson status indicator slit strictly inside reserved amber_led UV patch
    mesh_emitter = _uv_amber_led(
        translate_mesh(_slim_box(0.011, 0.0020, 0.0016, 0.0002), -0.172, -0.060, BODY_Z_FRONT + 0.0044)
    )

    # 4 `56`-segment diamond-knurled black-titanium front rotary encoders (local_center.xy == (0, 0))
    mesh_knob = merge_meshes([
        _uv_knob_ti(make_diamond_cut_knob(radius=0.0082, depth=0.0145, radial_segs=56, chamfer=0.0005, knurl_amp=0.00032)),
        _uv_crimson_pip(translate_mesh(_slim_box(0.0015, 0.0044, 0.0011, 0.00014), 0.0, 0.0032, 0.0074)),
    ])
    mesh_switch = merge_meshes([
        _uv_chamfer_metal(make_diamond_cut_knob(radius=0.0076, depth=0.0138, radial_segs=56, chamfer=0.0005, knurl_amp=0.00026)),
        _uv_crimson_pip(translate_mesh(_slim_box(0.0020, 0.0104, 0.0022, 0.00022), 0.0, 0.0, 0.0073)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("knob", mesh_knob),
        ("switch", mesh_switch),
        ("emitter", mesh_emitter),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"voxel-pulse-void/{nm}")

    verify_uv_and_tilt_hygiene(
        "voxel-pulse-void",
        [
            ("mesh_void_chassis", mesh_chassis, False),
            ("mesh_void_knob", mesh_knob, False),
            ("mesh_void_switch", mesh_switch, False),
            ("mesh_void_emitter", mesh_emitter, True),
            ("mesh_void_glass", pre_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_void_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_void_knob", mesh_knob, 0),
        GlbMeshSpec("mesh_void_switch", mesh_switch, 0),
        GlbMeshSpec("mesh_void_emitter", mesh_emitter, 0),
        GlbMeshSpec("mesh_void_display", pre_screen, 1),
        GlbMeshSpec("mesh_void_glass", pre_glass, 2),
    ]

    ctrl_z = BODY_Z_FRONT + 0.0108
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Void_Emitter", 3, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Void", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Void", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_Pitch", 1, (0.044, -0.0620, ctrl_z)),
        GlbNodeSpec("Knob_RailPulse", 1, (0.082, -0.0620, ctrl_z)),
        GlbNodeSpec("Knob_Halo", 1, (0.120, -0.0620, ctrl_z)),
        GlbNodeSpec("Switch_Chroma", 2, (0.156, -0.0620, ctrl_z)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "voxel-pulse-void")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"voxel-pulse-void instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "voxel_pulse_void.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] voxel_pulse_void.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_voxel_pulse_void()
