"""Standalone CAD forge script for `voxel-horizon-mirror` — Bi-Symmetric Mirrored Horizon Void Slab.

Forges `assets/models/voxel_horizon_mirror.glb` (408 x 148 x 82 mm obsidian slab + tensioner clamps):
- Panoramic obsidian optical slab gripped strictly at the outer left/right flanks (`|x| > 0.172 m`)
  by precision gunmetal carbon-filament tensioner C-clamps, dual tension rods, and knurled barrels.
- Slim stealth chin rail carrying 4 dark-gunmetal `56`-segment diamond-knurled front controls:
  `Knob_Symmetry`, `Knob_LaserGain`, `Knob_Filament`, `Switch_Gradient`.
- Co-planar `Display_Horizon` + `Glass_Horizon` (336 x 102 mm, dot = 1.000000, zero Z-occlusion).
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
    rotate_mesh_y,
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise
from cad_lib.uv_linter import verify_uv_and_tilt_hygiene

SLAB_W = 0.348
TOTAL_W = 0.408
PANEL_H = 0.148
PANEL_HH = PANEL_H * 0.5
BODY_D = 0.082
BODY_Z_FRONT = 0.041
BODY_Z_BACK = BODY_Z_FRONT - BODY_D  # -0.041

SCR_W = 0.336
SCR_H = 0.098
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


def _uv_obsidian(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.03, 0.33, 0.44, 0.82)


def _uv_gunmetal(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.36, 0.64, 0.44, 0.82)


def _uv_knob_gm(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.67, 0.82, 0.44, 0.62)


def _uv_chrome(m: MeshData) -> MeshData:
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


def _bake_horizon_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    micro = _value_noise(uu, vv, 170, 170, 21301)
    bead = 0.6 * _value_noise(uu, vv, 210, 210, 21307) + 0.4 * _value_noise(uu, vv, 90, 90, 21313)
    brush = 0.72 * _value_noise(uu, vv, 5, 320, 21319) + 0.28 * _value_noise(uu, vv, 24, 210, 21329)

    # Obsidian optical slab
    r = np.full_like(uu, 0.044) + (bead - 0.5) * 0.010
    g = np.full_like(uu, 0.046) + (bead - 0.5) * 0.010
    b = np.full_like(uu, 0.052) + (bead - 0.5) * 0.012
    rough = np.clip(0.24 + (bead - 0.5) * 0.05, 0.18, 0.34)
    metal = np.full_like(uu, 0.86)
    ao = 0.94 + 0.06 * micro
    h_field = bead * 0.22 + micro * 0.10

    # Gunmetal carbon-filament tensioner clamps [0.35..0.65] x [0.42..0.84]
    in_gm = (uu >= 0.35) & (uu <= 0.65) & (vv >= 0.42) & (vv <= 0.84)
    r = np.where(in_gm, 0.23 + (brush - 0.5) * 0.036, r)
    g = np.where(in_gm, 0.24 + (brush - 0.5) * 0.036, g)
    b = np.where(in_gm, 0.27 + (brush - 0.5) * 0.040, b)
    rough = np.where(in_gm, np.clip(0.29 + (brush - 0.5) * 0.05, 0.22, 0.38), rough)
    metal = np.where(in_gm, 0.94, metal)
    h_field = np.where(in_gm, brush * 0.10, h_field)

    # Dark-gunmetal rotary knobs [0.66..0.83] x [0.42..0.63]
    in_kg = (uu >= 0.66) & (uu <= 0.83) & (vv >= 0.42) & (vv <= 0.63)
    r = np.where(in_kg, 0.28 + (brush - 0.5) * 0.036, r)
    g = np.where(in_kg, 0.30 + (brush - 0.5) * 0.036, g)
    b = np.where(in_kg, 0.33 + (brush - 0.5) * 0.040, b)
    rough = np.where(in_kg, 0.23, rough)
    metal = np.where(in_kg, 0.96, metal)

    # Stainless tension rods [0.83..0.98] x [0.42..0.63]
    in_ch = (uu > 0.83) & (uu <= 0.98) & (vv >= 0.42) & (vv <= 0.63)
    r = np.where(in_ch, 0.72 + (brush - 0.5) * 0.04, r)
    g = np.where(in_ch, 0.74 + (brush - 0.5) * 0.04, g)
    b = np.where(in_ch, 0.78 + (brush - 0.5) * 0.042, b)
    rough = np.where(in_ch, 0.16, rough)
    metal = np.where(in_ch, 0.98, metal)

    # Elastomer feet [0.66..0.83] x [0.64..0.84]
    in_rub = (uu >= 0.66) & (uu <= 0.83) & (vv >= 0.64) & (vv <= 0.84)
    r = np.where(in_rub, 0.022 + (micro - 0.5) * 0.005, r)
    g = np.where(in_rub, 0.022 + (micro - 0.5) * 0.005, g)
    b = np.where(in_rub, 0.026 + (micro - 0.5) * 0.005, b)
    rough = np.where(in_rub, 0.90, rough)
    metal = np.where(in_rub, 0.02, metal)

    # Ice-cobalt/vermilion index pip [0.83..0.98] x [0.64..0.84]
    in_pip = (uu > 0.83) & (uu <= 0.98) & (vv >= 0.64) & (vv <= 0.84)
    r = np.where(in_pip, 0.96, r)
    g = np.where(in_pip, 0.24, g)
    b = np.where(in_pip, 0.16, b)
    rough = np.where(in_pip, 0.24, rough)
    metal = np.where(in_pip, 0.12, metal)

    # Stealth chin rail legend strip (336 x 28 mm)
    strip_w_m = 0.336
    strip_h_m = 0.028
    iso_w = int(round(0.94 * size))
    iso_h = max(32, int(round((iso_w / strip_w_m) * strip_h_m)))
    leg = Image.new("RGBA", (iso_w, iso_h), (12, 13, 16, 255))
    draw = ImageDraw.Draw(leg)
    f_title = _load_font(12)
    f_lbl = _load_font(9)

    def dtxt(txt: str, wx: float, wy: float, font, fill) -> None:
        bb = font.getbbox(txt)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        px = ((wx + strip_w_m * 0.5) / strip_w_m) * iso_w - tw * 0.5 - bb[0]
        py = ((strip_h_m * 0.5 - (wy - (-0.056))) / strip_h_m) * iso_h - th * 0.5 - bb[1]
        draw.text((px, py), txt, fill=fill, font=font)

    dtxt("HORIZON MIRROR  ·  DUAL LASER DATUM", -0.072, -0.057, f_title, (226, 228, 236, 255))
    for lbl, cx in [("SYM", 0.040), ("LASER", 0.076), ("FILAM", 0.112), ("SPAN", 0.148)]:
        dtxt(lbl, cx, -0.0465, f_lbl, (214, 218, 228, 255))

    leg_np = np.array(leg, dtype=np.float32) / 255.0
    x0_i, y0_i = int(round(0.03 * size)), int(round(0.06 * size))
    x1_i, y1_i = x0_i + leg_np.shape[1], y0_i + leg_np.shape[0]
    r[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 0]
    g[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 1]
    b[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 2]
    metal[y0_i:y1_i, x0_i:x1_i] = 0.25
    rough[y0_i:y1_i, x0_i:x1_i] = 0.42

    # Reserved amber_led patch [0.31..0.42] x [0.90..0.95]
    in_led = (uu >= 0.31) & (uu <= 0.42) & (vv >= 0.90) & (vv <= 0.95)
    r = np.where(in_led, 1.00, r)
    g = np.where(in_led, 0.18, g)
    b = np.where(in_led, 0.10, b)
    metal = np.where(in_led, 0.02, metal)
    rough = np.where(in_led, 0.14, rough)

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    nx, ny = _height_to_normal_rg(h_field, 0.42)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def forge_voxel_horizon_mirror() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_horizon_atlas(1024)
    disp_ar = _utility_png(0.012, 0.012, 0.018, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.90, 0.92, 0.98, 0.06, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_horizon_chassis", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_horizon_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.06, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_horizon_ar_glass", glass_ar, glass_nm, (0.92, 0.93, 0.98, 0.06), 0.0, 0.02, (0.0, 0.0, 0.0), "BLEND"),
    ]

    feet = [
        _uv_rubber(
            translate_mesh(
                make_chamfered_box(0.028, 0.008, 0.028, 0.001, 0.0008, segments=1),
                sx * 0.178, -PANEL_HH - 0.004, fz,
            )
        )
        for sx in (-1.0, 1.0)
        for fz in (-0.022, 0.020)
    ]

    # Panoramic obsidian optical slab
    slab = _uv_obsidian(
        translate_mesh(
            make_beveled_box(SLAB_W, PANEL_H - 0.004, BODY_D, 0.0032, segments=2),
            0.0, 0.0, BODY_Z_FRONT - BODY_D * 0.5,
        )
    )
    # Slim recessed aperture rim framing Display_Horizon
    bezel = _uv_obsidian(
        make_recessed_bezel_rim(
            SCR_W, SCR_H, rim_w=0.0052, depth=0.0068,
            cx=SCR_CX, cy=SCR_CY, cz=BODY_Z_FRONT + 0.0012, chamfer=0.0010,
        )
    )
    # Outer left/right flank gunmetal carbon-filament tensioner C-clamps (strictly |x| > 0.172 m)
    clamps: list[MeshData] = []
    barrel_prof = [(-0.012, 0.0), (-0.012, 0.0072), (-0.006, 0.0072), (-0.005, 0.0086), (0.005, 0.0086), (0.006, 0.0072), (0.012, 0.0072), (0.012, 0.0)]
    rod_prof = [(-0.064, 0.0), (-0.064, 0.0022), (0.064, 0.0022), (0.064, 0.0)]
    for sx in (-1.0, 1.0):
        x_spine = sx * 0.194
        clamps.append(_uv_gunmetal(translate_mesh(make_chamfered_box(0.018, PANEL_H + 0.004, BODY_D + 0.010, 0.0030, 0.0016, segments=2), x_spine, 0.0, 0.0)))
        # Top and bottom clamp jaws gripping slab edge strictly outside |x| >= 0.172 m
        for sy in (-1.0, 1.0):
            clamps.append(_uv_gunmetal(translate_mesh(_slim_box(0.032, 0.010, BODY_D + 0.012, 0.0012), sx * 0.188, sy * (PANEL_HH - 0.004), 0.0)))
        # Vertical stainless tension rod (terminates cleanly inside upper/lower jaws) & center knurled datum barrel
        clamps.append(_uv_chrome(translate_mesh(rotate_mesh_x(make_lathe_solid(rod_prof, radial_segs=16), -math.pi * 0.5), sx * 0.201, 0.0, 0.018)))
        clamps.append(_uv_gunmetal(translate_mesh(rotate_mesh_x(make_lathe_solid(barrel_prof, radial_segs=28, knurl_amp=0.00035, knurl_r_range=(3, 4)), -math.pi * 0.5), sx * 0.201, 0.010, 0.018)))
        # Rear stabilizer gusset
        clamps.append(_uv_chrome(translate_mesh(rotate_mesh_y(make_lathe_solid([(-0.012, 0.0), (-0.012, 0.004), (0.012, 0.004), (0.012, 0.0)], radial_segs=12), math.pi * 0.5), sx * 0.188, 0.010, BODY_Z_BACK - 0.004)))

    # Slim stealth chin rail carrying 4 rotary controls
    chin_rail = _uv_gunmetal(
        translate_mesh(make_chamfered_box(SLAB_W, 0.030, 0.012, 0.0016, 0.0008, segments=2), 0.0, -0.056, BODY_Z_FRONT + 0.0004)
    )
    apron_v_span = (0.94 * 1024 / 0.336) * 0.028 / 1024.0
    apron = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.336, 0.028, 0.0016, 0.00025), 0.0, -0.056, BODY_Z_FRONT + 0.0066),
            -0.168, 0.168, -0.070, -0.042,
        ),
        0.94, apron_v_span, 0.03, 0.06,
    )

    mesh_chassis = merge_meshes([*feet, slab, bezel, *clamps, chin_rail, apron])

    # Co-planar Display_Horizon & Glass_Horizon (dot = 1.000000)
    pre_screen = translate_mesh(make_display_quad(SCR_W, SCR_H, BODY_Z_FRONT + 0.0008), SCR_CX, SCR_CY, 0.0)
    pre_glass = translate_mesh(
        remap_glass_safe_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, BODY_Z_FRONT + 0.0034)),
        SCR_CX, SCR_CY, 0.0,
    )

    # Tiny datum laser power indicator strictly inside reserved amber_led UV patch
    mesh_emitter = _uv_amber_led(
        translate_mesh(_slim_box(0.010, 0.0020, 0.0016, 0.0002), -0.156, -0.058, BODY_Z_FRONT + 0.0078)
    )

    # 4 dark-gunmetal 56-segment diamond-knurled front controls (local_center.xy == (0,0))
    mesh_knob = merge_meshes([
        _uv_knob_gm(make_diamond_cut_knob(radius=0.0080, depth=0.0145, radial_segs=56, chamfer=0.0005, knurl_amp=0.00032)),
        _uv_pip(translate_mesh(_slim_box(0.0014, 0.0042, 0.0011, 0.00014), 0.0, 0.0032, 0.0073)),
    ])
    mesh_switch = merge_meshes([
        _uv_chrome(make_diamond_cut_knob(radius=0.0074, depth=0.0138, radial_segs=56, chamfer=0.0005, knurl_amp=0.00025)),
        _uv_pip(translate_mesh(_slim_box(0.0018, 0.0100, 0.0022, 0.00022), 0.0, 0.0, 0.0072)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("knob", mesh_knob),
        ("switch", mesh_switch),
        ("emitter", mesh_emitter),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"voxel-horizon-mirror/{nm}")

    verify_uv_and_tilt_hygiene(
        "voxel-horizon-mirror",
        [
            ("mesh_horizon_chassis", mesh_chassis, False),
            ("mesh_horizon_knob", mesh_knob, False),
            ("mesh_horizon_switch", mesh_switch, False),
            ("mesh_horizon_emitter", mesh_emitter, True),
            ("mesh_horizon_glass", pre_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_horizon_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_horizon_knob", mesh_knob, 0),
        GlbMeshSpec("mesh_horizon_switch", mesh_switch, 0),
        GlbMeshSpec("mesh_horizon_emitter", mesh_emitter, 0),
        GlbMeshSpec("mesh_horizon_display", pre_screen, 1),
        GlbMeshSpec("mesh_horizon_glass", pre_glass, 2),
    ]

    ctrl_z = BODY_Z_FRONT + 0.0142
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Horizon_Emitter", 3, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Horizon", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Horizon", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_Symmetry", 1, (0.040, -0.0595, ctrl_z)),
        GlbNodeSpec("Knob_LaserGain", 1, (0.076, -0.0595, ctrl_z)),
        GlbNodeSpec("Knob_Filament", 1, (0.112, -0.0595, ctrl_z)),
        GlbNodeSpec("Switch_Gradient", 2, (0.148, -0.0595, ctrl_z)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "voxel-horizon-mirror")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"voxel-horizon-mirror instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "voxel_horizon_mirror.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] voxel_horizon_mirror.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_voxel_horizon_mirror()
