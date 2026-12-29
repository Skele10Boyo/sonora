"""Standalone CAD forge script for `caustic-granite-river`.

Forges `assets/models/caustic_granite_river.glb` (408 x 158 mm raked -18 deg studio frame):
- Brushed dark-gunmetal stainless-steel open-bed architectural frame with chamfered cheek walls
  and mitered corners.
- Upper clamped water-lens assembly strictly above the projection bed (zero Z-occlusion):
  full-width horizontal clear cylindrical quartz water-lens barrel (`mat_quartz_barrel`, OPAQUE)
  with internal specular meniscus rod, 2 machined dark-titanium U-strap clamp brackets with top
  countersunk hex socket screws, and a recessed warm-copper indirect reflector cove lip + 2700K
  emitter strip tucked beneath the cylinder.
- Co-planar tilted `Display_River` + flush `Glass_River` (`dot = 1.000000`, `axis_dot = 1.000000`).
- 4 `56`-segment diamond-knurled dark-titanium rotary knobs along the lower front lip:
  `Knob_Drive`, `Knob_Refraction`, `Knob_CopperCove`, `Knob_Dispersion`.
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

TILT_RAD = math.radians(-18.0)
PIVOT_Y = 0.006
TOTAL_W = 0.408
PANEL_H = 0.158
PANEL_HW = TOTAL_W * 0.5
PANEL_HH = PANEL_H * 0.5

SCR_W = 0.336
SCR_H = 0.082
SCR_CX = 0.0
SCR_CY = -0.006  # ly in [-0.047 .. +0.035]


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


# Strictly non-emissive UV regions (v <= 0.82)
def _uv_gunmetal(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.03, 0.31, 0.42, 0.80)


def _uv_recess(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.34, 0.60, 0.42, 0.80)


def _uv_titanium(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.63, 0.79, 0.42, 0.60)


def _uv_copper(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.82, 0.97, 0.42, 0.60)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.63, 0.79, 0.63, 0.80)


def _uv_pip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.82, 0.97, 0.63, 0.80)


def _uv_amber_led(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.320, 0.410, 0.907, 0.943)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0004) -> MeshData:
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
    prefixes = ("Knob_", "Switch_", "Dial_", "Button_", "Fader_", "Touch_")
    aabbs: list[tuple[str, np.ndarray, np.ndarray]] = []
    for n in nodes:
        if not n.name.startswith(prefixes):
            continue
        rot = _quat_to_mat3(n.rotation)
        pos = (meshes[n.mesh_index].mesh.positions * np.array(n.scale, dtype=np.float32)) @ rot.T
        pos = pos + np.array(n.translation, dtype=np.float32)
        aabbs.append((n.name, pos.min(axis=0) - 0.0042, pos.max(axis=0) + 0.0042))
    for i in range(len(aabbs)):
        na, mina, maxa = aabbs[i]
        for j in range(i + 1, len(aabbs)):
            nb, minb, maxb = aabbs[j]
            if np.all(mina < maxb) and np.all(maxa > minb):
                raise ValueError(f"{label}: 3D collider AABB overlap (4.2mm pad) between {na} and {nb}")


def _bake_river_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    micro = _value_noise(uu, vv, 180, 180, 22101)
    bead = 0.6 * _value_noise(uu, vv, 200, 200, 22109) + 0.4 * _value_noise(uu, vv, 90, 90, 22111)
    brush = 0.72 * _value_noise(uu, vv, 5, 340, 22117) + 0.28 * _value_noise(uu, vv, 28, 220, 22123)

    # Brushed dark-gunmetal stainless steel
    r = np.full_like(uu, 0.135) + (brush - 0.5) * 0.024
    g = np.full_like(uu, 0.142) + (brush - 0.5) * 0.024
    b = np.full_like(uu, 0.156) + (brush - 0.5) * 0.028
    rough = np.clip(0.28 + (brush - 0.5) * 0.06, 0.20, 0.36)
    metal = np.full_like(uu, 0.92)
    ao = 0.93 + 0.07 * micro
    h_field = brush * 0.22 + micro * 0.10

    # Deep anodized cove recess [0.33..0.61] x [0.40..0.82]
    in_rec = (uu >= 0.33) & (uu <= 0.61) & (vv >= 0.40) & (vv <= 0.82)
    r = np.where(in_rec, 0.032 + (bead - 0.5) * 0.008, r)
    g = np.where(in_rec, 0.034 + (bead - 0.5) * 0.008, g)
    b = np.where(in_rec, 0.040 + (bead - 0.5) * 0.009, b)
    rough = np.where(in_rec, 0.58, rough)
    metal = np.where(in_rec, 0.42, metal)

    # Machined dark-titanium clamps & knobs [0.62..0.80] x [0.40..0.61]
    in_ti = (uu >= 0.62) & (uu <= 0.80) & (vv >= 0.40) & (vv <= 0.61)
    r = np.where(in_ti, 0.29 + (brush - 0.5) * 0.04, r)
    g = np.where(in_ti, 0.30 + (brush - 0.5) * 0.04, g)
    b = np.where(in_ti, 0.33 + (brush - 0.5) * 0.045, b)
    rough = np.where(in_ti, 0.23, rough)
    metal = np.where(in_ti, 0.96, metal)

    # Warm brushed copper reflector cove lip [0.81..0.98] x [0.40..0.61]
    in_cu = (uu >= 0.81) & (uu <= 0.98) & (vv >= 0.40) & (vv <= 0.61)
    r = np.where(in_cu, 0.90 + (brush - 0.5) * 0.05, r)
    g = np.where(in_cu, 0.50 + (brush - 0.5) * 0.04, g)
    b = np.where(in_cu, 0.24 + (brush - 0.5) * 0.025, b)
    rough = np.where(in_cu, 0.19, rough)
    metal = np.where(in_cu, 0.98, metal)

    # Elastomer feet [0.62..0.80] x [0.62..0.82]
    in_rub = (uu >= 0.62) & (uu <= 0.80) & (vv >= 0.62) & (vv <= 0.82)
    r = np.where(in_rub, 0.024 + (micro - 0.5) * 0.005, r)
    g = np.where(in_rub, 0.024 + (micro - 0.5) * 0.005, g)
    b = np.where(in_rub, 0.028 + (micro - 0.5) * 0.005, b)
    rough = np.where(in_rub, 0.90, rough)
    metal = np.where(in_rub, 0.02, metal)

    # Warm moonlight-silver / copper indicator pip [0.81..0.98] x [0.62..0.82]
    in_pip = (uu >= 0.81) & (uu <= 0.98) & (vv >= 0.62) & (vv <= 0.82)
    r = np.where(in_pip, 0.98, r)
    g = np.where(in_pip, 0.72, g)
    b = np.where(in_pip, 0.44, b)
    rough = np.where(in_pip, 0.20, rough)
    metal = np.where(in_pip, 0.18, metal)

    # Lower front lip silkscreen apron (374 x 28 mm mapped around ly = -0.063)
    strip_w_m = 0.374
    strip_h_m = 0.028
    iso_w = int(round(0.94 * size))
    iso_h = max(36, int(round((iso_w / strip_w_m) * strip_h_m)))
    leg = Image.new("RGBA", (iso_w, iso_h), (31, 33, 37, 255))
    draw = ImageDraw.Draw(leg)
    f_title = _load_font(12)
    f_sub = _load_font(8)
    f_lbl = _load_font(9)

    def dtxt(txt: str, wx: float, wy: float, font, fill) -> None:
        bb = font.getbbox(txt)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        px = ((wx + strip_w_m * 0.5) / strip_w_m) * iso_w - tw * 0.5 - bb[0]
        py = ((strip_h_m * 0.5 - (wy - (-0.063))) / strip_h_m) * iso_h - th * 0.5 - bb[1]
        draw.text((px, py), txt, fill=fill, font=font)

    dtxt("PRECISION NOIR", -0.122, -0.0585, f_title, (238, 240, 246, 255))
    dtxt("WATER-LENS CAUSTIC RIVER", -0.106, -0.069, f_sub, (226, 162, 108, 255))
    for lbl, cx in [("DRIVE", 0.028), ("ETA", 0.072), ("COVE", 0.116), ("DISP", 0.160)]:
        dtxt(lbl, cx, -0.0532, f_lbl, (224, 234, 248, 255))

    leg_np = np.array(leg, dtype=np.float32) / 255.0
    x0_i, y0_i = int(round(0.03 * size)), int(round(0.06 * size))
    x1_i, y1_i = x0_i + leg_np.shape[1], y0_i + leg_np.shape[0]
    r[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 0]
    g[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 1]
    b[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 2]
    metal[y0_i:y1_i, x0_i:x1_i] = 0.42
    rough[y0_i:y1_i, x0_i:x1_i] = 0.36

    # Reserved warm 2700K copper cove emitter patch [0.31..0.42] x [0.90..0.95]
    in_led = (uu >= 0.31) & (uu <= 0.42) & (vv >= 0.90) & (vv <= 0.95)
    r = np.where(in_led, 1.00, r)
    g = np.where(in_led, 0.62, g)
    b = np.where(in_led, 0.28, b)
    metal = np.where(in_led, 0.02, metal)
    rough = np.where(in_led, 0.14, rough)

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    nx, ny = _height_to_normal_rg(h_field, 0.42)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_quartz_barrel_tex(size: int = 256) -> tuple[bytes, bytes]:
    """Opaque refractive-look quartz cylinder texture (NO 'glass' / BLEND collision)."""
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    # Longitudinal meniscus highlight + subtle cool moonlight caustic ripple + lower warm copper bounce
    wave = 0.5 + 0.5 * np.sin(uu * 46.0 + np.sin(vv * 16.0) * 1.4)
    meniscus = np.exp(-np.power((uu - 0.38) / 0.06, 2.0)) * 0.65 + np.exp(-np.power((uu - 0.64) / 0.04, 2.0)) * 0.42
    copper_bounce = np.exp(-np.power((uu - 0.78) / 0.11, 2.0)) * 0.58
    r = np.clip(0.30 + 0.54 * meniscus + 0.58 * copper_bounce + 0.10 * wave, 0.0, 1.0)
    g = np.clip(0.39 + 0.54 * meniscus + 0.29 * copper_bounce + 0.12 * wave, 0.0, 1.0)
    b = np.clip(0.49 + 0.49 * meniscus + 0.10 * copper_bounce + 0.16 * wave, 0.0, 1.0)
    rough = np.clip(0.055 + 0.045 * (1.0 - meniscus), 0.04, 0.12)
    metal = np.full_like(uu, 0.30)
    ao = np.full_like(uu, 0.96)
    h_field = wave * 0.04
    nx, ny = _height_to_normal_rg(h_field, 0.22)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_caustic_granite_river() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_river_atlas(1024)
    quartz_ar, quartz_nm = _bake_quartz_barrel_tex(256)
    disp_ar = _utility_png(0.012, 0.014, 0.018, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.88, 0.93, 0.99, 0.06, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    # Reserve "glass" / "BLEND" strictly for Glass_River cover!
    materials = [
        GlbMaterialSpec("mat_river_chassis", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_quartz_barrel", quartz_ar, quartz_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_river_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.06, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_river_ar_glass", glass_ar, glass_nm, (0.90, 0.94, 0.99, 0.06), 0.0, 0.02, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # Elastomer feet seated cleanly beneath rear cradle & tilted front lip (no baked bench slab)
    feet = [
        _uv_rubber(
            translate_mesh(
                make_chamfered_box(0.036, 0.008, 0.028, 0.001, 0.0008, segments=1),
                sx * 0.160, -0.072, fz,
            )
        )
        for sx in (-1.0, 1.0)
        for fz in (-0.056, 0.006)
    ]
    # Weighted rear architectural support cradle (keeps total depth < 0.145 m)
    cradle = _uv_gunmetal(
        translate_mesh(
            make_chamfered_box(0.376, 0.046, 0.090, 0.012, 0.0022, segments=2),
            0.0, -0.045, -0.032,
        )
    )
    rear_fins = [
        _uv_recess(
            translate_mesh(_slim_box(0.005, 0.088, 0.018, 0.0005), -0.140 + i * 0.040, 0.004, -0.068)
        )
        for i in range(8)
    ]

    # Tilted open-bed stainless frame (local coords before TILT_RAD)
    frame_back = _uv_recess(
        translate_mesh(make_beveled_box(TOTAL_W - 0.010, PANEL_H - 0.006, 0.022, 0.0024, segments=2), 0.0, 0.0, -0.003)
    )
    # Side chamfered cheek walls with mitered bevels
    cheeks = [
        _uv_gunmetal(
            translate_mesh(
                make_chamfered_box(0.028, PANEL_H, 0.040, 0.005, 0.0024, segments=2),
                sx * (PANEL_HW - 0.014), 0.0, 0.006,
            )
        )
        for sx in (-1.0, 1.0)
    ]
    # Upper lens header beam (ly in [+0.042 .. +0.079])
    top_beam = _uv_gunmetal(
        translate_mesh(make_chamfered_box(TOTAL_W, 0.036, 0.036, 0.006, 0.002, segments=2), 0.0, 0.061, 0.003)
    )
    # Lower control beam (ly in [-0.079 .. -0.048])
    bot_beam = _uv_gunmetal(
        translate_mesh(make_chamfered_box(TOTAL_W, 0.032, 0.038, 0.004, 0.002, segments=2), 0.0, -0.063, 0.005)
    )
    # Thin recessed gunmetal miter bezel around projection bed (zero overlap with Display_River)
    bezel_rim = _uv_recess(
        make_recessed_bezel_rim(
            SCR_W, SCR_H, rim_w=0.0045, depth=0.008,
            cx=SCR_CX, cy=SCR_CY, cz=0.0105, chamfer=0.0010,
        )
    )
    # Warm-copper indirect reflector cove lip tucked right beneath the quartz cylinder (ly = +0.043)
    copper_cove = _uv_copper(
        translate_mesh(make_chamfered_box(0.340, 0.0036, 0.016, 0.0008, 0.0006, segments=1), 0.0, 0.0425, 0.014)
    )
    # 2 machined dark-titanium U-strap clamp brackets gripping the water-lens cylinder symmetrically
    clamps: list[MeshData] = []
    for cx in (-0.104, 0.104):
        # Upper arch collar wrapping barrel centered at ly=0.056, lz=0.017
        strap = translate_mesh(_slim_box(0.020, 0.023, 0.022, 0.0012), cx, 0.0565, 0.0175)
        foot_top = translate_mesh(_slim_box(0.028, 0.005, 0.024, 0.0008), cx, 0.0695, 0.016)
        # Countersunk hex socket screw on top of each clamp
        hex_bolt = make_lathe_solid(
            [(0.0, 0.0), (0.0, 0.0032), (0.0024, 0.0032), (0.0028, 0.0024), (0.0028, 0.0)],
            radial_segs=6,
        )
        bolt_top = translate_mesh(rotate_mesh_x(hex_bolt, -math.pi * 0.5), cx, 0.0715, 0.018)
        clamps.append(_uv_titanium(merge_meshes([strap, foot_top, bolt_top])))

    # Lower silkscreened apron strip (374 x 28 mm at ly = -0.063)
    apron_v_span = (0.94 * 1024 / 0.374) * 0.028 / 1024.0
    apron = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.374, 0.028, 0.0020, 0.0003), 0.0, -0.063, 0.0236),
            -0.187, 0.187, -0.077, -0.049,
        ),
        0.94, apron_v_span, 0.03, 0.06,
    )

    tilted_chassis = translate_mesh(
        rotate_mesh_x(
            merge_meshes([frame_back, *cheeks, top_beam, bot_beam, bezel_rim, copper_cove, *clamps, apron]),
            TILT_RAD,
        ),
        0.0, PIVOT_Y, 0.0,
    )
    mesh_chassis = merge_meshes([*feet, cradle, *rear_fins, tilted_chassis])

    # Horizontal cylindrical quartz water-lens barrel (0.324 m wide, ly = +0.056, strictly above SCR_CY+SCR_H/2 = +0.035)
    barrel_prof = [
        (-0.162, 0.0),
        (-0.162, 0.0092),
        (-0.156, 0.0102),
        (-0.118, 0.0102),
        (-0.114, 0.0094),
        (-0.094, 0.0094),
        (-0.090, 0.0102),
        (0.090, 0.0102),
        (0.094, 0.0094),
        (0.114, 0.0094),
        (0.118, 0.0102),
        (0.156, 0.0102),
        (0.162, 0.0092),
        (0.162, 0.0),
    ]
    barrel_local = rotate_mesh_y(make_lathe_solid(barrel_prof, radial_segs=32), math.pi * 0.5)
    barrel_local = translate_mesh(barrel_local, 0.0, 0.0565, 0.0175)
    # Internal polished meniscus rod nestled slightly forward/lower for double-refraction silhouette
    rod_local = rotate_mesh_y(
        make_lathe_solid([(-0.152, 0.0), (-0.152, 0.0030), (0.152, 0.0030), (0.152, 0.0)], radial_segs=16),
        math.pi * 0.5,
    )
    rod_local = translate_mesh(rod_local, 0.0, 0.0545, 0.0258)
    barrel_merged = merge_meshes([barrel_local, rod_local])
    # Map UVs safely into [0.05..0.95] x [0.05..0.80]
    barrel_merged = _uv_patch(barrel_merged, 0.05, 0.95, 0.05, 0.80)
    mesh_quartz = translate_mesh(rotate_mesh_x(barrel_merged, TILT_RAD), 0.0, PIVOT_Y, 0.0)

    # Recessed 2700K copper indirect emitter strip tucked right beneath water cylinder
    emitter_local = _uv_amber_led(translate_mesh(_slim_box(0.320, 0.0022, 0.0040, 0.0002), 0.0, 0.0445, 0.0165))
    mesh_emitter = translate_mesh(rotate_mesh_x(emitter_local, TILT_RAD), 0.0, PIVOT_Y, 0.0)

    # Co-planar tilted Display_River + Glass_River (dot = 1.000000, axis_dot = 1.000000)
    pre_screen = translate_mesh(make_display_quad(SCR_W, SCR_H, 0.0090), SCR_CX, SCR_CY, 0.0)
    pre_glass = translate_mesh(
        remap_glass_safe_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0122)),
        SCR_CX, SCR_CY, 0.0,
    )
    mesh_screen = translate_mesh(rotate_mesh_x(pre_screen, TILT_RAD), 0.0, PIVOT_Y, 0.0)
    mesh_glass = translate_mesh(rotate_mesh_x(pre_glass, TILT_RAD), 0.0, PIVOT_Y, 0.0)

    # 4 x 56-segment diamond-knurled dark-titanium rotary knobs centered at local XY == (0,0)
    mesh_knob = merge_meshes([
        _uv_titanium(make_diamond_cut_knob(radius=0.0086, depth=0.0148, radial_segs=56, chamfer=0.0005, knurl_amp=0.00032)),
        _uv_pip(translate_mesh(_slim_box(0.0015, 0.0042, 0.0011, 0.00014), 0.0, 0.0035, 0.0076)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("quartz", mesh_quartz),
        ("knob", mesh_knob),
        ("emitter", mesh_emitter),
        ("screen", mesh_screen),
        ("glass", mesh_glass),
    ]:
        assert_ccw_outward(m, f"caustic-granite-river/{nm}")

    verify_uv_and_tilt_hygiene(
        "caustic-granite-river",
        [
            ("mesh_river_chassis", mesh_chassis, False),
            ("mesh_river_quartz_barrel", mesh_quartz, False),
            ("mesh_river_knob", mesh_knob, False),
            ("mesh_river_emitter", mesh_emitter, True),
            ("mesh_river_glass", mesh_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_river_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_river_quartz_barrel", mesh_quartz, 1),
        GlbMeshSpec("mesh_river_knob", mesh_knob, 0),
        GlbMeshSpec("mesh_river_emitter", mesh_emitter, 0),
        GlbMeshSpec("mesh_river_display", mesh_screen, 2),
        GlbMeshSpec("mesh_river_glass", mesh_glass, 3),
    ]

    tq = _quat_x(TILT_RAD)
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Quartz_WaterLens", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("River_Emitter", 3, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_River", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_River", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_Drive", 2, _tilt_pos(0.028, -0.0662, 0.0315), rotation=tq),
        GlbNodeSpec("Knob_Refraction", 2, _tilt_pos(0.072, -0.0662, 0.0315), rotation=tq),
        GlbNodeSpec("Knob_CopperCove", 2, _tilt_pos(0.116, -0.0662, 0.0315), rotation=tq),
        GlbNodeSpec("Knob_Dispersion", 2, _tilt_pos(0.160, -0.0662, 0.0315), rotation=tq),
    ]

    _assert_no_collider_overlap(meshes, nodes, "caustic-granite-river")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"caustic-granite-river instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "caustic_granite_river.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] caustic_granite_river.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_caustic_granite_river()
