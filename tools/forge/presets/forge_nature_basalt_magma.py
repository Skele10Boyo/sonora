"""Standalone CAD forge script for `nature-basalt-magma`.

Forges `assets/models/nature_basalt_magma.glb` (412 x 160 mm, raked -10 deg backward):
- Rugged CNC matte dark-gunmetal exo-cradle with rear angled support struts, 4 heavy corner
  exo-clamp jaws with countersunk hex fasteners, and a recessed lower titanium control bar.
- Gripped inside the exo-clamps: thick, naturally cleaved perimeter collar of rough porous
  charcoal-black volcanic basalt rock strictly framing `Display_Basalt` + ultra-low-reflectance
  `Glass_Basalt` (`dot = 1.000000`, `axis_dot = 1.000000`, zero Z-occlusion).
- 4 `56`-segment diamond-knurled dark-titanium rotary knobs along the lower bar:
  `Knob_MagmaTemp`, `Knob_FissureDepth`, `Knob_CrustRake`, `Knob_EmberHold`.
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

TILT_RAD = math.radians(-10.0)
PIVOT_Y = 0.004
TOTAL_W = 0.412
PANEL_H = 0.160

SCR_W = 0.330
SCR_H = 0.086
SCR_CX = 0.0
SCR_CY = 0.010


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


def _uv_gunmetal(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.03, 0.30, 0.42, 0.80)


def _uv_basalt(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.33, 0.62, 0.42, 0.80)


def _uv_titanium(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.65, 0.80, 0.42, 0.60)


def _uv_ember_trim(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.83, 0.97, 0.42, 0.60)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.65, 0.80, 0.63, 0.80)


def _uv_pip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.83, 0.97, 0.63, 0.80)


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


def _make_cleaved_basalt_rail(w: float, h: float, d: float, seed: float) -> MeshData:
    """Closed outward-CCW subdivided box with angular cleaved basalt relief displacement."""
    base = make_beveled_box(w, h, d, bevel=min(0.003, h * 0.2, w * 0.2), segments=2)
    p = base.positions.copy()
    # Deterministic tectonic facet cleavage strictly preserving outer envelope clearance
    n_f = (
        np.sin(p[:, 0] * 135.0 + seed) * np.cos(p[:, 1] * 175.0 - seed * 0.7) * 0.0020
        + np.sin(p[:, 0] * 310.0 - p[:, 1] * 240.0 + seed * 1.9) * 0.0010
        + np.cos(p[:, 2] * 260.0 + seed * 0.4) * 0.0008
    )
    # Taper displacement toward back so basalt seats flush against the exo-cradle
    front_w = np.clip((p[:, 2] + d * 0.5) / max(d, 1e-6), 0.0, 1.0)
    disp = n_f * (0.25 + 0.75 * front_w)
    # Keep inner corners cleanly clamped along Z outward only for safe CCW winding
    p[:, 2] += disp * np.sign(base.normals[:, 2] + 1e-4) * np.abs(base.normals[:, 2])
    nrm, tan = compute_weighted_normals_and_tangents(p, base.uvs, base.indices)
    return MeshData(p.astype(np.float32), nrm, tan, base.uvs.copy(), base.indices.copy())


def _bake_basalt_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    micro = _value_noise(uu, vv, 200, 200, 22301)
    ves = _value_noise(uu, vv, 128, 128, 22307)
    crag = 0.6 * _value_noise(uu, vv, 40, 40, 22319) + 0.4 * _value_noise(uu, vv, 95, 95, 22327)
    brush = 0.72 * _value_noise(uu, vv, 5, 320, 22343) + 0.28 * _value_noise(uu, vv, 26, 200, 22349)

    # CNC matte dark-gunmetal exo-cradle
    r = np.full_like(uu, 0.095) + (brush - 0.5) * 0.018
    g = np.full_like(uu, 0.098) + (brush - 0.5) * 0.018
    b = np.full_like(uu, 0.106) + (brush - 0.5) * 0.020
    rough = np.clip(0.38 + (brush - 0.5) * 0.06, 0.28, 0.48)
    metal = np.full_like(uu, 0.88)
    ao = 0.92 + 0.08 * micro
    h_field = brush * 0.18 + micro * 0.08

    # Porous charcoal-black volcanic basalt rock [0.32..0.63] x [0.40..0.82]
    in_rock = (uu >= 0.32) & (uu <= 0.63) & (vv >= 0.40) & (vv <= 0.82)
    pores = np.clip((0.36 - ves) * 4.5, 0.0, 1.0)
    olivine = np.clip((micro - 0.82) * 5.0, 0.0, 1.0)
    rock_v = (0.064 + 0.036 * crag) * (1.0 - 0.62 * pores) + 0.08 * olivine
    r = np.where(in_rock, rock_v * 1.03, r)
    g = np.where(in_rock, rock_v * 1.00, g)
    b = np.where(in_rock, rock_v * 1.04, b)
    rough = np.where(in_rock, np.clip(0.84 + 0.10 * pores - 0.24 * olivine, 0.48, 0.96), rough)
    metal = np.where(in_rock, 0.04 + 0.14 * olivine, metal)
    ao = np.where(in_rock, 0.92 - 0.42 * pores, ao)
    h_field = np.where(in_rock, crag * 0.65 - pores * 0.52, h_field)

    # Dark-titanium knobs & clamp jaws [0.64..0.81] x [0.40..0.61]
    in_ti = (uu >= 0.64) & (uu <= 0.81) & (vv >= 0.40) & (vv <= 0.61)
    r = np.where(in_ti, 0.28 + (brush - 0.5) * 0.04, r)
    g = np.where(in_ti, 0.28 + (brush - 0.5) * 0.04, g)
    b = np.where(in_ti, 0.30 + (brush - 0.5) * 0.04, b)
    rough = np.where(in_ti, 0.26, rough)
    metal = np.where(in_ti, 0.95, metal)

    # Burnt ember-bronze accent fasteners [0.82..0.98] x [0.40..0.61]
    in_br = (uu >= 0.82) & (uu <= 0.98) & (vv >= 0.40) & (vv <= 0.61)
    r = np.where(in_br, 0.64 + (brush - 0.5) * 0.04, r)
    g = np.where(in_br, 0.24 + (brush - 0.5) * 0.025, g)
    b = np.where(in_br, 0.14 + (brush - 0.5) * 0.015, b)
    rough = np.where(in_br, 0.28, rough)
    metal = np.where(in_br, 0.90, metal)

    # Elastomer feet [0.64..0.81] x [0.62..0.82]
    in_rub = (uu >= 0.64) & (uu <= 0.81) & (vv >= 0.62) & (vv <= 0.82)
    r = np.where(in_rub, 0.024 + (micro - 0.5) * 0.005, r)
    g = np.where(in_rub, 0.024 + (micro - 0.5) * 0.005, g)
    b = np.where(in_rub, 0.028 + (micro - 0.5) * 0.005, b)
    rough = np.where(in_rub, 0.90, rough)
    metal = np.where(in_rub, 0.02, metal)

    # Molten-orange indicator pip [0.82..0.98] x [0.62..0.82]
    in_pip = (uu >= 0.82) & (uu <= 0.98) & (vv >= 0.62) & (vv <= 0.82)
    r = np.where(in_pip, 1.00, r)
    g = np.where(in_pip, 0.42, g)
    b = np.where(in_pip, 0.16, b)
    rough = np.where(in_pip, 0.22, rough)
    metal = np.where(in_pip, 0.14, metal)

    # Lower titanium control bar legend strip (376 x 30 mm at ly = -0.063)
    strip_w_m = 0.376
    strip_h_m = 0.030
    iso_w = int(round(0.94 * size))
    iso_h = max(36, int(round((iso_w / strip_w_m) * strip_h_m)))
    leg = Image.new("RGBA", (iso_w, iso_h), (24, 24, 27, 255))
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

    dtxt("PRECISION NOIR", -0.122, -0.058, f_title, (238, 236, 238, 255))
    dtxt("TECTONIC BASALT  ·  28 FAULTS", -0.104, -0.069, f_sub, (244, 126, 72, 255))
    for lbl, cx in [("TEMP", 0.018), ("DEPTH", 0.062), ("RAKE", 0.106), ("EMBER", 0.150)]:
        dtxt(lbl, cx, -0.0522, f_lbl, (232, 224, 220, 255))

    leg_np = np.array(leg, dtype=np.float32) / 255.0
    x0_i, y0_i = int(round(0.03 * size)), int(round(0.06 * size))
    r[y0_i:y0_i + iso_h, x0_i:x0_i + iso_w] = leg_np[..., 0]
    g[y0_i:y0_i + iso_h, x0_i:x0_i + iso_w] = leg_np[..., 1]
    b[y0_i:y0_i + iso_h, x0_i:x0_i + iso_w] = leg_np[..., 2]
    metal[y0_i:y0_i + iso_h, x0_i:x0_i + iso_w] = 0.36
    rough[y0_i:y0_i + iso_h, x0_i:x0_i + iso_w] = 0.44

    # Reserved volcanic ember jewel [0.31..0.42] x [0.90..0.95]
    in_led = (uu >= 0.31) & (uu <= 0.42) & (vv >= 0.90) & (vv <= 0.95)
    r = np.where(in_led, 1.00, r)
    g = np.where(in_led, 0.34, g)
    b = np.where(in_led, 0.10, b)
    metal = np.where(in_led, 0.02, metal)
    rough = np.where(in_led, 0.16, rough)

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    nx, ny = _height_to_normal_rg(h_field, 0.72)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def forge_nature_basalt_magma() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_basalt_atlas(1024)
    disp_ar = _utility_png(0.015, 0.012, 0.012, 0.14, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.84, 0.80, 0.80, 0.05, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_basalt_chassis", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_basalt_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.09, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_basalt_ar_glass", glass_ar, glass_nm, (0.86, 0.82, 0.82, 0.05), 0.0, 0.02, (0.0, 0.0, 0.0), "BLEND"),
    ]

    feet = [
        _uv_rubber(
            translate_mesh(
                make_chamfered_box(0.038, 0.009, 0.030, 0.001, 0.0008, segments=1),
                sx * 0.164, -0.078, fz,
            )
        )
        for sx in (-1.0, 1.0)
        for fz in (-0.048, 0.014)
    ]
    # Rugged rear exo-cradle support struts (keeps total depth <= 0.14 m)
    struts = [
        _uv_gunmetal(
            translate_mesh(
                rotate_mesh_x(make_chamfered_box(0.024, 0.118, 0.024, 0.002, 0.0015, segments=1), math.radians(22.0)),
                sx * 0.156, -0.018, -0.046,
            )
        )
        for sx in (-1.0, 1.0)
    ]
    base_rail = _uv_gunmetal(
        translate_mesh(make_chamfered_box(0.378, 0.018, 0.088, 0.002, 0.0015, segments=2), 0.0, -0.068, -0.020)
    )

    # Tilted CNC gunmetal exo-cradle backing & corner clamp jaws
    back_plate = _uv_gunmetal(
        translate_mesh(make_beveled_box(TOTAL_W - 0.008, PANEL_H - 0.006, 0.024, 0.003, segments=2), 0.0, 0.0, -0.006)
    )
    # 4 heavy corner exo-clamp jaws gripping the basalt rock collar
    hex_prof = [(0.0, 0.0), (0.0, 0.0032), (0.0026, 0.0032), (0.0030, 0.0022), (0.0030, 0.0)]
    clamps: list[MeshData] = []
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            if sy < 0.0:
                cy = -0.0355
                jaw_h = 0.023
                bolt_y = cy - 0.003
            else:
                cy = 0.066
                jaw_h = 0.030
                bolt_y = cy + 0.006
            cx = sx * 0.186
            jaw = _uv_titanium(translate_mesh(_slim_box(0.040, jaw_h, 0.034, 0.0016), cx, cy, 0.007))
            bolt = _uv_ember_trim(translate_mesh(make_lathe_solid(hex_prof, radial_segs=6), cx + sx * 0.009, bolt_y, 0.0242))
            clamps.extend([jaw, bolt])

    # Cleaved rough porous charcoal-black volcanic basalt perimeter collar strictly framing Display_Basalt
    # Inner aperture: x in [-0.165 .. +0.165], y in [-0.033 .. +0.053]
    basalt_top = _uv_basalt(translate_mesh(_make_cleaved_basalt_rail(0.376, 0.022, 0.026, 1.3), 0.0, 0.0645, 0.009))
    basalt_bot = _uv_basalt(translate_mesh(_make_cleaved_basalt_rail(0.376, 0.012, 0.026, 2.7), 0.0, -0.0395, 0.009))
    basalt_l = _uv_basalt(translate_mesh(_make_cleaved_basalt_rail(0.025, 0.090, 0.026, 4.1), -0.178, 0.010, 0.009))
    basalt_r = _uv_basalt(translate_mesh(_make_cleaved_basalt_rail(0.025, 0.090, 0.026, 5.9), 0.178, 0.010, 0.009))

    # Recessed lower titanium control bar (ly = -0.063)
    ctrl_bar = _uv_gunmetal(
        translate_mesh(make_chamfered_box(0.388, 0.032, 0.028, 0.003, 0.0018, segments=2), 0.0, -0.063, 0.004)
    )
    apron_v_span = (0.94 * 1024 / 0.376) * 0.030 / 1024.0
    apron = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.376, 0.030, 0.0018, 0.0003), 0.0, -0.063, 0.0185),
            -0.188, 0.188, -0.078, -0.048,
        ),
        0.94, apron_v_span, 0.03, 0.06,
    )

    tilted_chassis = translate_mesh(
        rotate_mesh_x(
            merge_meshes([back_plate, *clamps, basalt_top, basalt_bot, basalt_l, basalt_r, ctrl_bar, apron]),
            TILT_RAD,
        ),
        0.0, PIVOT_Y, 0.0,
    )
    mesh_chassis = merge_meshes([*feet, *struts, base_rail, tilted_chassis])

    # Co-planar tilted Display_Basalt + Glass_Basalt (dot = 1.000000, axis_dot = 1.000000)
    pre_screen = translate_mesh(make_display_quad(SCR_W, SCR_H, 0.0120), SCR_CX, SCR_CY, 0.0)
    pre_glass = translate_mesh(
        remap_glass_safe_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0152)),
        SCR_CX, SCR_CY, 0.0,
    )
    mesh_screen = translate_mesh(rotate_mesh_x(pre_screen, TILT_RAD), 0.0, PIVOT_Y, 0.0)
    mesh_glass = translate_mesh(rotate_mesh_x(pre_glass, TILT_RAD), 0.0, PIVOT_Y, 0.0)

    # Subtle glowing ember power jewel on lower left control bar
    emitter_local = _uv_amber_led(translate_mesh(_slim_box(0.010, 0.0022, 0.0016, 0.0002), -0.174, -0.063, 0.0198))
    mesh_emitter = translate_mesh(rotate_mesh_x(emitter_local, TILT_RAD), 0.0, PIVOT_Y, 0.0)

    # 4 x 56-segment diamond-knurled dark-titanium rotary knobs (local_center.xy == (0,0))
    mesh_knob = merge_meshes([
        _uv_titanium(make_diamond_cut_knob(radius=0.0086, depth=0.0152, radial_segs=56, chamfer=0.0005, knurl_amp=0.00034)),
        _uv_pip(translate_mesh(_slim_box(0.0015, 0.0042, 0.0012, 0.00014), 0.0, 0.0035, 0.0078)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("knob", mesh_knob),
        ("emitter", mesh_emitter),
        ("screen", mesh_screen),
        ("glass", mesh_glass),
    ]:
        assert_ccw_outward(m, f"nature-basalt-magma/{nm}")

    verify_uv_and_tilt_hygiene(
        "nature-basalt-magma",
        [
            ("mesh_basalt_chassis", mesh_chassis, False),
            ("mesh_basalt_knob", mesh_knob, False),
            ("mesh_basalt_emitter", mesh_emitter, True),
            ("mesh_basalt_glass", mesh_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_basalt_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_basalt_knob", mesh_knob, 0),
        GlbMeshSpec("mesh_basalt_emitter", mesh_emitter, 0),
        GlbMeshSpec("mesh_basalt_display", mesh_screen, 1),
        GlbMeshSpec("mesh_basalt_glass", mesh_glass, 2),
    ]

    tq = _quat_x(TILT_RAD)
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Basalt_Emitter", 2, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Basalt", 3, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Basalt", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_MagmaTemp", 1, _tilt_pos(0.018, -0.0660, 0.0266), rotation=tq),
        GlbNodeSpec("Knob_FissureDepth", 1, _tilt_pos(0.062, -0.0660, 0.0266), rotation=tq),
        GlbNodeSpec("Knob_CrustRake", 1, _tilt_pos(0.106, -0.0660, 0.0266), rotation=tq),
        GlbNodeSpec("Knob_EmberHold", 1, _tilt_pos(0.150, -0.0660, 0.0266), rotation=tq),
    ]

    _assert_no_collider_overlap(meshes, nodes, "nature-basalt-magma")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"nature-basalt-magma instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "nature_basalt_magma.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] nature_basalt_magma.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_nature_basalt_magma()
