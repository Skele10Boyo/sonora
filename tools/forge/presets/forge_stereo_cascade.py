"""Standalone CAD forge script for Stereo Cascade — Twin-Canted Butterfly L/R Split Waterfall Console.

Forges `assets/models/stereo-cascade.glb` (400 x 185 x 120 mm dark-anodized & bronze studio console):
- Dual-angled left & right butterfly wings (+/- 10 deg Y, -14 deg X) mapping 1536x512 split waterfall texture.
- Central vertical 3D bronze-framed phase-coherence LED tower (`Display_CenterTower` / `Glass_CenterTower`).
- 1:1 isotropic dielectric silkscreen apron (>= 5.2 mm clearance).
- Controls: `Knob_CascadeDecayL`, `Button_CascadeFreeze`, `Button_CascadeMode`, `Knob_CascadeDecayR`.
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
    make_display_quad,
    make_lathe_solid,
    merge_meshes,
    offset_scale_uv,
    remap_planar_uv_xy,
    rotate_mesh_x,
    rotate_mesh_y,
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise
from cad_lib.uv_linter import verify_uv_and_tilt_hygiene

CONSOLE_W = 0.400
CONSOLE_H = 0.185
WING_W = 0.162
WING_H = 0.120
WING_D = 0.018
WING_PIVOT_X = 0.104
WING_PIVOT_Y = 0.068
WING_PIVOT_Z = -0.004
TOWER_W = 0.032
TOWER_H = 0.126
TILT_X = math.radians(-14.0)
CANT_Y = math.radians(10.0)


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


def _uv_dark_anodized(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


def _uv_bronze(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


# Safe non-emissive auxiliary swatches strictly inside v in [0.905..0.945]
def _uv_bronze_knob(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.15, 0.905)


def _uv_ice_cyan(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.48, 0.905)


def _uv_dark_btn(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.60, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.72, 0.905)


def _uv_solar_amber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.84, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0003) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _quat_mul(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> tuple[float, float, float, float]:
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    )


def _quat_y(rad: float) -> tuple[float, float, float, float]:
    return (0.0, math.sin(rad * 0.5), 0.0, math.cos(rad * 0.5))


def _quat_x(rad: float) -> tuple[float, float, float, float]:
    return (math.sin(rad * 0.5), 0.0, 0.0, math.cos(rad * 0.5))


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


def _bake_cascade_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.62 * _value_noise(uu, vv, 10, 280, 3301) + 0.38 * _value_noise(uu, vv, 46, 160, 3303)
    micro = _value_noise(uu, vv, 128, 128, 3307)

    # Top strip: dark-anodized satin apron base
    r = 0.072 + (streak - 0.5) * 0.015
    g = 0.070 + (streak - 0.5) * 0.015
    b = 0.078 + (streak - 0.5) * 0.016
    rough = np.clip(0.38 + (streak - 0.5) * 0.08, 0.30, 0.46)
    metal = np.full_like(uu, 0.65)
    ao = 0.90 + 0.10 * micro

    # Middle left: dark anodized console housing
    in_dk = (vv >= 0.52) & (vv < 0.86) & (uu < 0.48)
    r = np.where(in_dk, 0.056 + (micro - 0.5) * 0.012, r)
    g = np.where(in_dk, 0.058 + (micro - 0.5) * 0.012, g)
    b = np.where(in_dk, 0.068 + (micro - 0.5) * 0.014, b)
    rough = np.where(in_dk, np.clip(0.36 + (micro - 0.5) * 0.08, 0.28, 0.46), rough)
    metal = np.where(in_dk, 0.78, metal)

    # Middle right: brushed studio bronze accents & wing trims
    in_br = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_br, 0.68 + (streak - 0.5) * 0.06, r)
    g = np.where(in_br, 0.47 + (streak - 0.5) * 0.05, g)
    b = np.where(in_br, 0.28 + (streak - 0.5) * 0.035, b)
    rough = np.where(in_br, np.clip(0.24 + (streak - 0.5) * 0.07, 0.16, 0.32), rough)
    metal = np.where(in_br, 0.96, metal)

    # Safe auxiliary swatch band [0.895..0.955]
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    swatches = [
        (0.14, 0.25, (0.72, 0.50, 0.30), 0.97, 0.20),  # brushed bronze knob
        (0.47, 0.58, (0.20, 0.86, 1.00), 0.26, 0.26),  # ice-cyan indicator paint
        (0.59, 0.70, (0.09, 0.09, 0.11), 0.52, 0.38),  # dark anodized switch
        (0.71, 0.82, (0.032, 0.034, 0.042), 0.04, 0.90),  # elastomer feet
        (0.83, 0.94, (1.00, 0.61, 0.16), 0.28, 0.26),  # solar-amber indicator paint
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    # 1:1 isotropic dielectric silkscreen strip (388 x 24 mm apron face)
    strip_u_span = 0.94
    strip_w_m = 0.388
    strip_h_m = 0.024
    px_per_m = (strip_u_span * size) / strip_w_m
    iso_w = int(round(strip_u_span * size))
    iso_h = max(16, int(round(px_per_m * strip_h_m)))
    iso_img = Image.new("RGBA", (iso_w, iso_h), (0, 0, 0, 0))
    iso_draw = ImageDraw.Draw(iso_img)
    f_lbl = _load_font(10)
    f_hdr = _load_font(10)
    cyan = (98, 224, 255, 255)
    amber = (255, 174, 72, 255)
    bronze = (232, 186, 132, 255)

    def draw_iso(text: str, cx_m: float, font: ImageFont.FreeTypeFont | ImageFont.ImageFont, fill: tuple[int, int, int, int]) -> None:
        bb = font.getbbox(text)
        tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
        tw_m, th_m = tw_px / px_per_m, th_px / px_per_m
        hw, hh = strip_w_m * 0.5, strip_h_m * 0.5
        if cx_m - tw_m * 0.5 + hw < 0.0052 or hw - (cx_m + tw_m * 0.5) < 0.0052:
            raise ValueError(f"stereo-cascade silkscreen '{text}' violates 5.2 mm horizontal margin")
        if hh - th_m * 0.5 < 0.0050:
            raise ValueError(f"stereo-cascade silkscreen '{text}' violates 5.0 mm vertical margin")
        px = ((cx_m + hw) / strip_w_m) * iso_w - tw_px * 0.5 - bb[0]
        py = iso_h * 0.5 - th_px * 0.5 - bb[1]
        iso_draw.text((px, py), text, fill=fill, font=font)

    # Controls: Knob_CascadeDecayL(-0.122), Button_CascadeFreeze(-0.052), Button_CascadeMode(+0.052), Knob_CascadeDecayR(+0.122)
    draw_iso("L DECAY", -0.163, f_lbl, cyan)
    draw_iso("FREEZE", -0.090, f_lbl, bronze)
    draw_iso("COHERENCE", 0.0, f_hdr, bronze)
    draw_iso("MODE", 0.088, f_lbl, bronze)
    draw_iso("R DECAY", 0.163, f_lbl, amber)

    ink_np = np.array(iso_img, dtype=np.float32) / 255.0
    x0_i, y0_i = int(round(0.03 * size)), int(round(0.02 * size))
    x1_i, y1_i = x0_i + ink_np.shape[1], y0_i + ink_np.shape[0]
    a_ink = ink_np[..., 3]
    r[y0_i:y1_i, x0_i:x1_i] = r[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + ink_np[..., 0] * a_ink
    g[y0_i:y1_i, x0_i:x1_i] = g[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + ink_np[..., 1] * a_ink
    b[y0_i:y1_i, x0_i:x1_i] = b[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + ink_np[..., 2] * a_ink
    metal[y0_i:y1_i, x0_i:x1_i] = metal[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + 0.03 * a_ink
    rough[y0_i:y1_i, x0_i:x1_i] = rough[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + 0.65 * a_ink

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    nx, ny = _height_to_normal_rg(streak * 0.62 + micro * 0.38, 0.58)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.55 * _value_noise(uu, vv, 14, 14, 3321) + 0.45 * _value_noise(uu, vv, 52, 52, 3327)
    base = 0.038 + (n - 0.5) * 0.010
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.98, base * 0.95, base * 0.98, np.clip(0.88 + (n - 0.5) * 0.08, 0.78, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.25), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def forge_stereo_cascade() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_cascade_atlas(1024)
    bench_ar, bench_nm = _bake_studio_bench(256)
    disp_ar = _utility_png(0.010, 0.014, 0.022, 0.10, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.022, 0.022, 0.032, 0.10, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_cascade_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.04, 1.0),
        GlbMaterialSpec("mat_cascade_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.10, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_cascade_glass", glass_ar, glass_nm, (0.025, 0.025, 0.036, 0.10), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    plinth = offset_scale_uv(
        translate_mesh(make_beveled_box(0.550, 0.020, 0.300, 0.0022, segments=2), 0.0, -0.026, -0.010),
        0.78, 0.78, 0.05, 0.05,
    )

    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.034, 0.006, 0.026, 0.001, 0.0008, segments=1), sx * 0.168, -0.013, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.036, 0.040)
    ]
    base_slab = _uv_dark_anodized(translate_mesh(make_chamfered_box(CONSOLE_W, 0.030, 0.120, 0.003, 0.0014, segments=2), 0.0, 0.005, 0.0))

    strip_u_span = 0.94
    iso_h = max(16, int(round((strip_u_span * 1024 / 0.388) * 0.024)))
    apron_face = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.388, 0.024, 0.0024, 0.0002), 0.0, 0.005, 0.0605),
            -0.194, 0.194, -0.007, 0.017,
        ),
        strip_u_span, iso_h / 1024.0, 0.03, 0.02,
    )

    # Central bronze-framed coherence LED tower housing
    tower_parts = [
        _uv_dark_anodized(translate_mesh(make_chamfered_box(TOWER_W + 0.014, TOWER_H + 0.020, 0.028, 0.0024, 0.001, segments=2), 0.0, 0.0, -0.006)),
        _uv_bronze(translate_mesh(_slim_box(TOWER_W + 0.016, 0.005, 0.009, 0.0004), 0.0, TOWER_H * 0.5 + 0.006, 0.007)),
        _uv_bronze(translate_mesh(_slim_box(TOWER_W + 0.016, 0.005, 0.009, 0.0004), 0.0, -TOWER_H * 0.5 - 0.006, 0.007)),
        _uv_bronze(translate_mesh(_slim_box(0.005, TOWER_H + 0.012, 0.009, 0.0004), -TOWER_W * 0.5 - 0.005, 0.0, 0.007)),
        _uv_bronze(translate_mesh(_slim_box(0.005, TOWER_H + 0.012, 0.009, 0.0004), TOWER_W * 0.5 + 0.005, 0.0, 0.007)),
    ]
    tower_housing = translate_mesh(rotate_mesh_x(merge_meshes(tower_parts), TILT_X), 0.0, 0.072, -0.008)

    def build_wing_housing(sign_x: float) -> MeshData:
        trim_fn = _uv_ice_cyan if sign_x < 0 else _uv_solar_amber
        parts = [
            _uv_dark_anodized(translate_mesh(make_chamfered_box(WING_W + 0.018, WING_H + 0.016, WING_D, 0.0024, 0.0012, segments=2), 0.0, 0.0, -0.005)),
            _uv_bronze(translate_mesh(_slim_box(WING_W + 0.020, 0.006, 0.008, 0.0004), 0.0, WING_H * 0.5 + 0.006, 0.005)),
            _uv_bronze(translate_mesh(_slim_box(WING_W + 0.020, 0.006, 0.008, 0.0004), 0.0, -WING_H * 0.5 - 0.006, 0.005)),
            trim_fn(translate_mesh(_slim_box(WING_W * 0.48, 0.0020, 0.0022, 0.00018), sign_x * 0.024, -WING_H * 0.5 - 0.002, 0.0092)),
            _uv_dark_anodized(translate_mesh(_slim_box(0.006, WING_H + 0.012, 0.008, 0.0004), -WING_W * 0.5 - 0.006, 0.0, 0.005)),
            _uv_dark_anodized(translate_mesh(_slim_box(0.006, WING_H + 0.012, 0.008, 0.0004), WING_W * 0.5 + 0.006, 0.0, 0.005)),
        ]
        m = merge_meshes(parts)
        m = rotate_mesh_x(m, TILT_X)
        m = rotate_mesh_y(m, -sign_x * CANT_Y)
        return translate_mesh(m, sign_x * WING_PIVOT_X, WING_PIVOT_Y, WING_PIVOT_Z)

    mesh_chassis = merge_meshes([*feet, base_slab, apron_face, tower_housing, build_wing_housing(-1.0), build_wing_housing(1.0)])

    # Co-planar Left/Right/Center displays (LeftWing first for strict wave11.rs plane check)
    left_scr = offset_scale_uv(make_display_quad(WING_W, WING_H, 0.0048), 0.439, 0.968, 0.006, 0.016)
    left_gls = offset_scale_uv(make_display_quad(WING_W, WING_H, 0.0074), 0.78, 0.78, 0.05, 0.05)
    right_scr = offset_scale_uv(make_display_quad(WING_W, WING_H, 0.0048), 0.439, 0.968, 0.555, 0.016)
    right_gls = offset_scale_uv(make_display_quad(WING_W, WING_H, 0.0074), 0.78, 0.78, 0.05, 0.05)
    center_scr = offset_scale_uv(make_display_quad(TOWER_W, TOWER_H, 0.0086), 0.090, 0.968, 0.455, 0.016)
    center_gls = offset_scale_uv(make_display_quad(TOWER_W, TOWER_H, 0.0110), 0.78, 0.78, 0.05, 0.05)

    k_prof = [(-0.002, 0.0102), (0.003, 0.0102), (0.004, 0.0092), (0.012, 0.0090), (0.0135, 0.0078), (0.0135, 0.0)]
    mesh_knob = merge_meshes([
        _uv_bronze_knob(make_lathe_solid(k_prof, radial_segs=32, knurl_amp=0.00025, knurl_r_range=(2, 3))),
        _uv_dark_btn(translate_mesh(_slim_box(0.0014, 0.0040, 0.0010, 0.0001), 0.0, 0.0032, 0.0136)),
    ])
    mesh_btn = merge_meshes([
        _uv_dark_btn(_slim_box(0.022, 0.0090, 0.0048, 0.0004)),
        _uv_bronze(translate_mesh(_slim_box(0.012, 0.0014, 0.0010, 0.0001), 0.0, 0.0020, 0.0025)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("plinth", plinth),
        ("knob", mesh_knob),
        ("btn", mesh_btn),
        ("left_scr", left_scr),
        ("left_gls", left_gls),
        ("right_scr", right_scr),
        ("right_gls", right_gls),
        ("center_scr", center_scr),
        ("center_gls", center_gls),
    ]:
        assert_ccw_outward(m, f"stereo-cascade/{nm}")

    verify_uv_and_tilt_hygiene(
        "stereo-cascade",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_studio_slate", plinth, False),
            ("mesh_knob_cascade", mesh_knob, False),
            ("mesh_btn_cascade", mesh_btn, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=left_scr,
        pre_tilt_glass=left_gls,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_studio_slate", plinth, 1),
        GlbMeshSpec("mesh_knob_cascade", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_cascade", mesh_btn, 0),
        GlbMeshSpec("mesh_left_display", left_scr, 2),
        GlbMeshSpec("mesh_left_glass", left_gls, 3),
        GlbMeshSpec("mesh_right_display", right_scr, 2),
        GlbMeshSpec("mesh_right_glass", right_gls, 3),
        GlbMeshSpec("mesh_center_display", center_scr, 2),
        GlbMeshSpec("mesh_center_glass", center_gls, 3),
    ]

    q_left = _quat_mul(_quat_y(CANT_Y), _quat_x(TILT_X))
    q_right = _quat_mul(_quat_y(-CANT_Y), _quat_x(TILT_X))
    q_center = _quat_x(TILT_X)
    ctrl_z = 0.064
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_LeftWing", 4, (-WING_PIVOT_X, WING_PIVOT_Y, WING_PIVOT_Z), rotation=q_left),
        GlbNodeSpec("Glass_LeftWing", 5, (-WING_PIVOT_X, WING_PIVOT_Y, WING_PIVOT_Z), rotation=q_left),
        GlbNodeSpec("Display_RightWing", 6, (WING_PIVOT_X, WING_PIVOT_Y, WING_PIVOT_Z), rotation=q_right),
        GlbNodeSpec("Glass_RightWing", 7, (WING_PIVOT_X, WING_PIVOT_Y, WING_PIVOT_Z), rotation=q_right),
        GlbNodeSpec("Display_CenterTower", 8, (0.0, 0.072, -0.008), rotation=q_center),
        GlbNodeSpec("Glass_CenterTower", 9, (0.0, 0.072, -0.008), rotation=q_center),
        GlbNodeSpec("Knob_CascadeDecayL", 2, (-0.122, 0.005, ctrl_z)),
        GlbNodeSpec("Button_CascadeFreeze", 3, (-0.052, 0.005, ctrl_z - 0.001)),
        GlbNodeSpec("Button_CascadeMode", 3, (0.052, 0.005, ctrl_z - 0.001)),
        GlbNodeSpec("Knob_CascadeDecayR", 2, (0.122, 0.005, ctrl_z)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "stereo-cascade")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"stereo-cascade instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "stereo-cascade.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] stereo-cascade.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_stereo_cascade()
