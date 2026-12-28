"""Standalone CAD forge script for Ember Glow — Blackened-Brass & Smoked-Bronze Overtone Spark Console.

Forges `assets/models/ember-glow.glb` (380 x 170 x 120 mm blackened-brass console with dark walnut end-blocks):
- Warm blackened-brass faceplate (336 x 170 mm) framed by twin 22 mm dark American walnut end-blocks (380 mm total).
- Open-aperture viewport (296 x 102 mm) with antique-brass trim & smoked-bronze AR glass (`mesh_ember_glow_glass`).
- Smooth satin lower control apron (micro <= 0.03, roughness ~ 0.62, metallic ~ 0.24) with 1:1 isotropic
  dielectric silkscreen strip (`>= 5.2 mm` clearance), knurled brass `DRIVE`/`DRAFT` knobs, and tactile switches.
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
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise
from cad_lib.uv_linter import verify_uv_and_tilt_hygiene

PANEL_W = 0.336
PANEL_H = 0.170
PANEL_HW = PANEL_W * 0.5
PANEL_HH = PANEL_H * 0.5
CHEEK_T = 0.022  # 336 + 2 * 22 = 380 mm total width
CAB_D = 0.120
SCR_W = 0.296
SCR_H = 0.102
SCR_CY = 0.018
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


def _uv_blackened_brass(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


def _uv_antique_brass(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


# Safe non-emissive auxiliary swatches strictly inside v in [0.905..0.945]
def _uv_brass_knob(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.15, 0.905)


def _uv_ember_ink(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.48, 0.905)


def _uv_dark_btn(m: MeshData) -> MeshData:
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


def _bake_walnut(size: int = 512) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    warp = _value_noise(uu, vv, 5, 3, 8411) * 0.22 + _value_noise(uu, vv, 11, 7, 8413) * 0.08
    rings = 0.5 + 0.5 * np.sin((vv * 14.0 + warp * 8.0 + uu * 2.0) * 2.0 * math.pi)
    pores = _value_noise(uu, vv, 128, 16, 8417)
    grain = np.power(rings, 0.78) * 0.72 + pores * 0.28
    r = 0.145 + 0.165 * grain
    g = 0.085 + 0.095 * grain
    b = 0.048 + 0.046 * grain
    rough = np.clip(0.32 + 0.14 * (1.0 - pores), 0.22, 0.50)
    metal = np.zeros_like(uu)
    ao = 0.88 + 0.12 * pores
    nx, ny = _height_to_normal_rg(grain * 0.5 + pores * 0.5, 1.35)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _bake_ember_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.62 * _value_noise(uu, vv, 10, 280, 8401) + 0.38 * _value_noise(uu, vv, 46, 160, 8403)
    micro = _value_noise(uu, vv, 128, 128, 8407)

    # Top strip [vv < 0.48]: smooth satin blackened-brass control apron (no specular mottling)
    r = 0.092 + (micro - 0.5) * 0.010
    g = 0.074 + (micro - 0.5) * 0.009
    b = 0.056 + (micro - 0.5) * 0.008
    rough = np.clip(0.62 + (micro - 0.5) * 0.03, 0.58, 0.66)
    metal = np.full_like(uu, 0.28)
    ao = 0.92 + 0.08 * micro

    # Middle left: warm blackened-brass enclosure body
    in_bb = (vv >= 0.52) & (vv < 0.86) & (uu < 0.48)
    r = np.where(in_bb, 0.105 + (micro - 0.5) * 0.016, r)
    g = np.where(in_bb, 0.082 + (micro - 0.5) * 0.012, g)
    b = np.where(in_bb, 0.060 + (micro - 0.5) * 0.010, b)
    rough = np.where(in_bb, np.clip(0.38 + (micro - 0.5) * 0.06, 0.30, 0.46), rough)
    metal = np.where(in_bb, 0.80, metal)

    # Middle right: brushed antique brass viewport trim
    in_br = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_br, 0.72 + (streak - 0.5) * 0.06, r)
    g = np.where(in_br, 0.52 + (streak - 0.5) * 0.05, g)
    b = np.where(in_br, 0.24 + (streak - 0.5) * 0.03, b)
    rough = np.where(in_br, np.clip(0.24 + (streak - 0.5) * 0.06, 0.16, 0.32), rough)
    metal = np.where(in_br, 0.96, metal)

    # Safe auxiliary swatch band [0.895..0.955]
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    swatches = [
        (0.14, 0.25, (0.80, 0.59, 0.26), 0.97, 0.19),  # knurled brass knob
        (0.47, 0.58, (1.00, 0.58, 0.14), 0.20, 0.28),  # molten amber marker paint
        (0.59, 0.70, (0.09, 0.07, 0.06), 0.52, 0.36),  # blackened bronze tactile switch
        (0.71, 0.82, (0.032, 0.028, 0.026), 0.04, 0.90),  # elastomer feet
        (0.83, 0.94, (0.82, 0.64, 0.32), 0.96, 0.18),  # brass cheek bolts
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    # 1:1 isotropic dielectric silkscreen strip for lower apron (316 x 40 mm)
    strip_u_span = 0.94
    strip_w_m = 0.316
    strip_h_m = 0.040
    px_per_m = (strip_u_span * size) / strip_w_m
    iso_w = int(round(strip_u_span * size))
    iso_h = max(16, int(round(px_per_m * strip_h_m)))
    iso_img = Image.new("RGBA", (iso_w, iso_h), (0, 0, 0, 0))
    iso_draw = ImageDraw.Draw(iso_img)
    f_hdr = _load_font(12)
    f_lbl = _load_font(10)
    gold = (255, 206, 108, 255)
    cream = (255, 240, 214, 255)
    ember = (255, 132, 62, 255)

    def draw_iso(text: str, cx_m: float, cy_m: float, font: ImageFont.FreeTypeFont | ImageFont.ImageFont, fill: tuple[int, int, int, int]) -> None:
        bb = font.getbbox(text)
        tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
        tw_m, th_m = tw_px / px_per_m, th_px / px_per_m
        hw, hh = strip_w_m * 0.5, strip_h_m * 0.5
        if cx_m - tw_m * 0.5 + hw < 0.0052 or hw - (cx_m + tw_m * 0.5) < 0.0052:
            raise ValueError(f"ember-glow silkscreen '{text}' violates 5.2 mm horizontal margin")
        if cy_m - th_m * 0.5 + hh < 0.0052 or hh - (cy_m + th_m * 0.5) < 0.0052:
            raise ValueError(f"ember-glow silkscreen '{text}' violates 5.2 mm vertical margin")
        px = ((cx_m + hw) / strip_w_m) * iso_w - tw_px * 0.5 - bb[0]
        py = ((hh - cy_m) / strip_h_m) * iso_h - th_px * 0.5 - bb[1]
        iso_draw.text((px, py), text, fill=fill, font=font)

    draw_iso("EMBER GLOW  ·  OVERTONE SPARK CONSOLE", 0.0, 0.0125, f_hdr, gold)
    draw_iso("DRIVE", -0.116, 0.0036, f_lbl, cream)
    draw_iso("HOLD", -0.040, 0.0036, f_lbl, ember)
    draw_iso("SPARK", 0.040, 0.0036, f_lbl, gold)
    draw_iso("DRAFT", 0.116, 0.0036, f_lbl, cream)

    ink_np = np.array(iso_img, dtype=np.float32) / 255.0
    x0_i, y0_i = int(round(0.03 * size)), int(round(0.02 * size))
    x1_i, y1_i = x0_i + ink_np.shape[1], y0_i + ink_np.shape[0]
    a_ink = ink_np[..., 3]
    a_ink_full = np.zeros_like(uu)
    a_ink_full[y0_i:y1_i, x0_i:x1_i] = a_ink

    r[y0_i:y1_i, x0_i:x1_i] = r[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + ink_np[..., 0] * a_ink
    g[y0_i:y1_i, x0_i:x1_i] = g[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + ink_np[..., 1] * a_ink
    b[y0_i:y1_i, x0_i:x1_i] = b[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + ink_np[..., 2] * a_ink
    metal[y0_i:y1_i, x0_i:x1_i] = metal[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + 0.03 * a_ink
    rough[y0_i:y1_i, x0_i:x1_i] = rough[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + 0.65 * a_ink

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    h_field = np.where(vv < 0.48, micro * 0.03 * (1.0 - a_ink_full), streak * 0.62 + micro * 0.38)
    nx, ny = _height_to_normal_rg(h_field, 0.50)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.55 * _value_noise(uu, vv, 14, 14, 8421) + 0.45 * _value_noise(uu, vv, 52, 52, 8427)
    base = 0.036 + (n - 0.5) * 0.010
    return (
        _encode_png_bytes(_pack_rgba8(base * 1.04, base * 0.96, base * 0.90, np.clip(0.88 + (n - 0.5) * 0.08, 0.78, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.25), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def forge_ember_glow() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_ember_atlas(1024)
    walnut_ar, walnut_nm = _bake_walnut(512)
    bench_ar, bench_nm = _bake_studio_bench(256)
    disp_ar = _utility_png(0.024, 0.008, 0.004, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.075, 0.042, 0.022, 0.12, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_ember_glow_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_walnut_endblock", walnut_ar, walnut_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.04, 1.0),
        GlbMaterialSpec("mat_ember_glow_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.12, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_smoked_bronze_glass", glass_ar, glass_nm, (0.082, 0.048, 0.024, 0.13), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    plinth = offset_scale_uv(
        translate_mesh(make_beveled_box(0.520, 0.020, 0.300, 0.0022, segments=2), 0.0, -0.103, -0.010),
        0.78, 0.78, 0.05, 0.05,
    )

    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.034, 0.008, 0.028, 0.001, 0.0008, segments=1), sx * 0.145, -0.089, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.044, 0.030)
    ]

    bx0, by0, bx1, by1 = SCR_CUTOUT
    cab = _uv_blackened_brass(translate_mesh(make_beveled_box(PANEL_W, PANEL_H, CAB_D - 0.018, 0.0032, segments=2), 0.0, 0.0, -0.012))
    front_rails = [
        _uv_blackened_brass(translate_mesh(make_chamfered_box(PANEL_W, PANEL_HH - by1, 0.018, 0.0022, 0.0012, segments=2), 0.0, 0.5 * (PANEL_HH + by1), 0.040)),
        _uv_blackened_brass(translate_mesh(make_chamfered_box(PANEL_W, by0 - (-PANEL_HH), 0.018, 0.0022, 0.0012, segments=2), 0.0, 0.5 * (by0 - PANEL_HH), 0.040)),
        _uv_blackened_brass(translate_mesh(make_chamfered_box(bx0 - (-PANEL_HW), SCR_H, 0.018, 0.0020, 0.0012, segments=1), 0.5 * (-PANEL_HW + bx0), SCR_CY, 0.040)),
        _uv_blackened_brass(translate_mesh(make_chamfered_box(PANEL_HW - bx1, SCR_H, 0.018, 0.0020, 0.0012, segments=1), 0.5 * (bx1 + PANEL_HW), SCR_CY, 0.040)),
        _uv_antique_brass(translate_mesh(_slim_box(SCR_W + 0.008, 0.0038, 0.0046, 0.0003), 0.0, by1 + 0.0018, 0.0502)),
        _uv_antique_brass(translate_mesh(_slim_box(SCR_W + 0.008, 0.0038, 0.0046, 0.0003), 0.0, by0 - 0.0018, 0.0502)),
        _uv_antique_brass(translate_mesh(_slim_box(0.0038, SCR_H + 0.0076, 0.0046, 0.0003), bx0 - 0.0018, SCR_CY, 0.0502)),
        _uv_antique_brass(translate_mesh(_slim_box(0.0038, SCR_H + 0.0076, 0.0046, 0.0003), bx1 + 0.0018, SCR_CY, 0.0502)),
    ]

    # 1:1 isotropic dielectric silkscreen strip on lower blackened-brass apron
    strip_u_span = 0.94
    iso_h = max(16, int(round((strip_u_span * 1024 / 0.316) * 0.040)))
    apron_face = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.316, 0.040, 0.0024, 0.0002), 0.0, -0.062, 0.0496),
            -0.158, 0.158, -0.082, -0.042,
        ),
        strip_u_span, iso_h / 1024.0, 0.03, 0.02,
    )

    bolts = [
        _uv_bolt(translate_mesh(_slim_box(0.004, 0.006, 0.006, 0.0005), sx * (PANEL_HW + CHEEK_T + 0.001), by, bz))
        for sx in (-1.0, 1.0)
        for by in (-0.052, 0.052)
        for bz in (-0.042, 0.022)
    ]
    mesh_chassis = merge_meshes([*feet, cab, *front_rails, apron_face, *bolts])

    # Dark American walnut end-blocks (exact 380 x 170 x 120 mm overall envelope)
    cheeks = []
    for sx in (-1.0, 1.0):
        ck = make_beveled_box(CHEEK_T, PANEL_H, CAB_D, 0.0028, segments=2)
        cheeks.append(offset_scale_uv(translate_mesh(ck, sx * (PANEL_HW + CHEEK_T * 0.5), 0.0, -0.004), 0.70, 0.70, 0.06, 0.06))
    mesh_walnut = merge_meshes(cheeks)

    # Co-planar display & UV-safe smoked-bronze AR glass ([0.65..0.81] x [0.65..0.77])
    pre_screen = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0462), 0.984, 0.968, 0.008, 0.016),
        0.0, SCR_CY, 0.0,
    )
    pre_glass = translate_mesh(
        offset_scale_uv(_normalize_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0496)), 0.16, 0.12, 0.65, 0.65),
        0.0, SCR_CY, 0.0,
    )

    k_prof = [(-0.002, 0.0112), (0.003, 0.0112), (0.004, 0.0102), (0.012, 0.0098), (0.0138, 0.0084), (0.0138, 0.0)]
    mesh_knob = merge_meshes([
        _uv_brass_knob(make_lathe_solid(k_prof, radial_segs=32, knurl_amp=0.00028, knurl_r_range=(2, 3))),
        _uv_ember_ink(translate_mesh(_slim_box(0.0014, 0.0042, 0.0010, 0.0001), 0.0, 0.0038, 0.0139)),
    ])
    mesh_btn = merge_meshes([
        _uv_dark_btn(_slim_box(0.024, 0.0092, 0.0048, 0.0004)),
        _uv_ember_ink(translate_mesh(_slim_box(0.012, 0.0014, 0.0010, 0.0001), 0.0, 0.0019, 0.0025)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("walnut", mesh_walnut),
        ("plinth", plinth),
        ("knob", mesh_knob),
        ("btn", mesh_btn),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"ember-glow/{nm}")

    verify_uv_and_tilt_hygiene(
        "ember-glow",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_walnut_cheeks", mesh_walnut, False),
            ("mesh_studio_slate", plinth, False),
            ("mesh_knob_ember_glow", mesh_knob, False),
            ("mesh_btn_ember_glow", mesh_btn, False),
            ("mesh_ember_glow_glass", pre_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_walnut_cheeks", mesh_walnut, 1),
        GlbMeshSpec("mesh_studio_slate", plinth, 2),
        GlbMeshSpec("mesh_knob_ember_glow", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_ember_glow", mesh_btn, 0),
        GlbMeshSpec("mesh_ember_glow_display", pre_screen, 3),
        GlbMeshSpec("mesh_ember_glow_glass", pre_glass, 4),
    ]

    ctrl_y = -0.0725
    ctrl_z = 0.0532
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Cheeks_Walnut", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 2, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_EmberGlow", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_EmberGlow", 6, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_EmberDrive", 3, (-0.116, ctrl_y, ctrl_z)),
        GlbNodeSpec("Button_EmberHold", 4, (-0.040, ctrl_y, ctrl_z - 0.001)),
        GlbNodeSpec("Button_EmberMode", 4, (0.040, ctrl_y, ctrl_z - 0.001)),
        GlbNodeSpec("Knob_EmberDraft", 3, (0.116, ctrl_y, ctrl_z)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "ember-glow")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"ember-glow instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "ember-glow.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] ember-glow.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_ember_glow()
