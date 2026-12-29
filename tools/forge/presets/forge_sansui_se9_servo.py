"""Standalone CAD forge script for `sansui-se9-servo` — Sansui SE-9 Motorized Compu-Equalizer & Dual RTA.

Forges `assets/models/sansui-se9-servo.glb` (430 x 148 x 120 mm brushed silver-anodized JDM fascia):
- Brushed silver-anodized face with dark gunmetal hood & recessed lower charcoal control strip.
- Left-hand recessed smoked-glass VFD window (174 x 58 mm, exact 3:1 matching 1536x512 Rgba16Float).
- Right-hand bank of 16 physical brushed-aluminum L/R graphic EQ fader levers (Fader_L0..7, Fader_R0..7)
  with emissive red LED tip jewels inside recessed vertical track slots (width 4.4 mm, pitch 13.2 mm).
- Lower charcoal strip: OUTPUT/PINK rotary knobs, AUTO COMP, MEMORY 1-4, and DEFEAT tactile buttons.
"""
from __future__ import annotations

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

PANEL_W = 0.430
PANEL_H = 0.148
PANEL_HW = PANEL_W * 0.5
PANEL_HH = PANEL_H * 0.5
CAB_D = 0.120
SCR_W = 0.174
SCR_H = 0.058
SCR_CX = -0.112
SCR_CY = 0.022
FADER_CY = 0.022
FADER_L_XS = [-0.006 + i * 0.0132 for i in range(8)]
FADER_R_XS = [0.105 + i * 0.0132 for i in range(8)]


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


def _uv_silver_brush(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


def _uv_gunmetal(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


# Non-emissive auxiliary swatches strictly inside v in [0.905..0.945]
def _uv_fader_metal(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.15, 0.905)


def _uv_slot_dark(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.48, 0.905)


def _uv_dark_btn(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.60, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.72, 0.905)


def _uv_knob_mark(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.84, 0.905)


# Emissive red fader LED tip strictly inside reserved amber_led band u in [0.30..0.44)
def _uv_red_tip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.050, 0.036, 0.320, 0.907)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0003) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _assert_no_collider_overlap(meshes: list[GlbMeshSpec], nodes: list[GlbNodeSpec], label: str) -> None:
    prefixes = ("Knob_", "Button_", "Fader_", "Touch_", "Cursor_Rule")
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


def _bake_se9_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.65 * _value_noise(uu, vv, 8, 280, 16201) + 0.35 * _value_noise(uu, vv, 48, 180, 16203)
    micro = _value_noise(uu, vv, 128, 128, 16207)

    # Top strip [vv < 0.48]: smooth satin lower charcoal control strip
    r = 0.082 + (micro - 0.5) * 0.008
    g = 0.088 + (micro - 0.5) * 0.008
    b = 0.098 + (micro - 0.5) * 0.009
    rough = np.clip(0.56 + (micro - 0.5) * 0.024, 0.52, 0.60)
    metal = np.full_like(uu, 0.18)
    ao = 0.94 + 0.06 * micro

    # Middle left: brushed silver-anodized JDM aluminum fascia
    in_silver = (vv >= 0.52) & (vv < 0.86) & (uu < 0.48)
    r = np.where(in_silver, 0.72 + (streak - 0.5) * 0.055, r)
    g = np.where(in_silver, 0.74 + (streak - 0.5) * 0.055, g)
    b = np.where(in_silver, 0.77 + (streak - 0.5) * 0.055, b)
    rough = np.where(in_silver, np.clip(0.24 + (streak - 0.5) * 0.05, 0.17, 0.31), rough)
    metal = np.where(in_silver, 0.92, metal)

    # Middle right: dark gunmetal cabinet cover & recess
    in_gun = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_gun, 0.11 + (streak - 0.5) * 0.018, r)
    g = np.where(in_gun, 0.12 + (streak - 0.5) * 0.018, g)
    b = np.where(in_gun, 0.135 + (streak - 0.5) * 0.020, b)
    rough = np.where(in_gun, np.clip(0.38 + (streak - 0.5) * 0.05, 0.30, 0.46), rough)
    metal = np.where(in_gun, 0.62, metal)

    # Safe non-emissive swatch band [0.895..0.955]
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    swatches = [
        (0.14, 0.25, (0.80, 0.82, 0.85), 0.94, 0.18),  # brushed-aluminum fader cap & knob
        (0.47, 0.58, (0.028, 0.030, 0.036), 0.15, 0.72),  # dark slot track groove
        (0.59, 0.70, (0.14, 0.15, 0.17), 0.35, 0.38),  # charcoal tactile push button
        (0.71, 0.82, (0.030, 0.032, 0.038), 0.04, 0.88),  # elastomer feet
        (0.83, 0.94, (0.94, 0.96, 0.99), 0.10, 0.30),  # crisp knob pointer mark
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    # Emissive red fader tip LED strictly inside reserved amber_led band [0.30..0.44)
    m_led = in_sw & (uu >= 0.310) & (uu < 0.410)
    r = np.where(m_led, 1.00, r)
    g = np.where(m_led, 0.18, g)
    b = np.where(m_led, 0.12, b)
    metal = np.where(m_led, 0.04, metal)
    rough = np.where(m_led, 0.14, rough)

    # 1:1 isotropic dielectric silkscreen strip for lower charcoal control strip (404 x 40 mm)
    strip_u_span = 0.94
    strip_w_m = 0.404
    strip_h_m = 0.040
    px_per_m = (strip_u_span * size) / strip_w_m
    iso_w = int(round(strip_u_span * size))
    iso_h = max(16, int(round(px_per_m * strip_h_m)))
    iso_img = Image.new("RGBA", (iso_w, iso_h), (0, 0, 0, 0))
    iso_draw = ImageDraw.Draw(iso_img)
    f_hdr = _load_font(10)
    f_lbl = _load_font(9)

    def draw_iso(text: str, cx_m: float, cy_m: float, font, fill) -> None:
        bb = font.getbbox(text)
        tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
        tw_m, th_m = tw_px / px_per_m, th_px / px_per_m
        hw, hh = strip_w_m * 0.5, strip_h_m * 0.5
        if cx_m - tw_m * 0.5 + hw < 0.0052 or hw - (cx_m + tw_m * 0.5) < 0.0052:
            raise ValueError(f"sansui-se9-servo '{text}' violates 5.2 mm H margin")
        if cy_m - th_m * 0.5 + hh < 0.0052 or hh - (cy_m + th_m * 0.5) < 0.0052:
            raise ValueError(f"sansui-se9-servo '{text}' violates 5.2 mm V margin")
        px = ((cx_m + hw) / strip_w_m) * iso_w - tw_px * 0.5 - bb[0]
        py = ((hh - cy_m) / strip_h_m) * iso_h - th_px * 0.5 - bb[1]
        iso_draw.text((px, py), text, fill=fill, font=font)

    # Strip spans y in [-0.070, -0.030] (center y = -0.050). Controls sit at y = -0.0575 (top ~ -0.0495).
    draw_iso("SANSUI SE-9  ·  COMPU-EQUALIZER  ·  80Hz - 10kHz SERVO", -0.015, 0.0122, f_hdr, (148, 232, 238, 255))
    for label, cx_m, col in [
        ("OUTPUT", -0.174, (232, 238, 244, 255)),
        ("PINK", -0.118, (232, 238, 244, 255)),
        ("AUTO", -0.054, (112, 238, 224, 255)),
        ("MEM 1", 0.004, (226, 232, 238, 255)),
        ("MEM 2", 0.044, (226, 232, 238, 255)),
        ("MEM 3", 0.084, (226, 232, 238, 255)),
        ("MEM 4", 0.124, (226, 232, 238, 255)),
        ("DEFEAT", 0.174, (255, 134, 98, 255)),
    ]:
        draw_iso(label, cx_m, 0.0038, f_lbl, col)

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

    # Secondary upper fader-bay header strip (214 x 18 mm) placed at atlas v in [0.26..0.44]
    f_w_m, f_h_m = 0.214, 0.018
    f_u_span = 0.90
    f_px_m = (f_u_span * size) / f_w_m
    fi_w = int(round(f_u_span * size))
    fi_h = max(16, int(round(f_px_m * f_h_m)))
    f_img = Image.new("RGBA", (fi_w, fi_h), (28, 32, 38, 255))
    f_draw = ImageDraw.Draw(f_img)
    f_sub = _load_font(12)
    for txt, cx_m in [("LEFT EQ  80Hz - 10kHz", -0.056), ("RIGHT EQ  80Hz - 10kHz", 0.054)]:
        bb = f_sub.getbbox(txt)
        tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
        px_t = ((cx_m + f_w_m * 0.5) / f_w_m) * fi_w - tw_px * 0.5 - bb[0]
        py_t = (f_h_m * 0.5 / f_h_m) * fi_h - th_px * 0.5 - bb[1]
        f_draw.text((px_t, py_t), txt, fill=(214, 232, 238, 255), font=f_sub)
    f_np = np.array(f_img, dtype=np.float32) / 255.0
    fx0_i, fy0_i = int(round(0.05 * size)), int(round(0.26 * size))
    fx1_i, fy1_i = fx0_i + f_np.shape[1], fy0_i + f_np.shape[0]
    r[fy0_i:fy1_i, fx0_i:fx1_i] = f_np[..., 0]
    g[fy0_i:fy1_i, fx0_i:fx1_i] = f_np[..., 1]
    b[fy0_i:fy1_i, fx0_i:fx1_i] = f_np[..., 2]
    metal[fy0_i:fy1_i, fx0_i:fx1_i] = 0.05
    rough[fy0_i:fy1_i, fx0_i:fx1_i] = 0.58

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    h_field = np.where(vv < 0.48, micro * 0.024 * (1.0 - a_ink_full), streak * 0.62 + micro * 0.38)
    nx, ny = _height_to_normal_rg(h_field, 0.45)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.55 * _value_noise(uu, vv, 14, 14, 16221) + 0.45 * _value_noise(uu, vv, 52, 52, 16227)
    base = 0.032 + (n - 0.5) * 0.010
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.96, base * 1.00, base * 1.08, np.clip(0.88 + (n - 0.5) * 0.08, 0.78, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.25), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def forge_sansui_se9_servo() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_se9_atlas(1024)
    bench_ar, bench_nm = _bake_studio_bench(256)
    disp_ar = _utility_png(0.008, 0.016, 0.022, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.024, 0.030, 0.038, 0.18, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_se9_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.04, 1.0),
        GlbMaterialSpec("mat_se9_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.12, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_se9_glass", glass_ar, glass_nm, (0.025, 0.032, 0.042, 0.20), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    plinth = offset_scale_uv(
        translate_mesh(make_beveled_box(0.560, 0.020, 0.290, 0.0022, segments=2), 0.0, -0.092, -0.008),
        0.78, 0.78, 0.05, 0.05,
    )
    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.038, 0.008, 0.032, 0.001, 0.0008, segments=1), sx * 0.175, -0.078, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.040, 0.028)
    ]

    # Gunmetal outer cabinet + silver-anodized front plate with left VFD cutout & right fader bay
    cab = _uv_gunmetal(translate_mesh(make_beveled_box(PANEL_W - 0.012, PANEL_H - 0.008, CAB_D - 0.022, 0.0040, segments=2), 0.0, 0.002, -0.012))
    side_bars = [
        _uv_silver_brush(translate_mesh(make_chamfered_box(0.014, PANEL_H - 0.004, 0.022, 0.0024, 0.0014, segments=2), sx * (PANEL_HW - 0.007), 0.0, 0.038))
        for sx in (-1.0, 1.0)
    ]
    bx0, bx1 = SCR_CX - SCR_W * 0.5, SCR_CX + SCR_W * 0.5
    by0, by1 = SCR_CY - SCR_H * 0.5, SCR_CY + SCR_H * 0.5
    silver_front = [
        # Upper silver rail above VFD and faders
        _uv_silver_brush(translate_mesh(make_chamfered_box(PANEL_W - 0.024, PANEL_HH - by1, 0.016, 0.0020, 0.0010, segments=2), 0.0, 0.5 * (PANEL_HH + by1), 0.040)),
        # Bridge rail between VFD bottom and lower charcoal strip
        _uv_silver_brush(translate_mesh(make_chamfered_box(PANEL_W - 0.024, by0 - (-0.030), 0.016, 0.0018, 0.0010, segments=2), 0.0, 0.5 * (by0 - 0.030), 0.040)),
        # Left pillar beside VFD
        _uv_silver_brush(translate_mesh(make_chamfered_box(bx0 - (-PANEL_HW + 0.012), SCR_H, 0.016, 0.0016, 0.0008, segments=1), 0.5 * (-PANEL_HW + 0.012 + bx0), SCR_CY, 0.040)),
        # Center divider pillar between VFD and fader bay
        _uv_silver_brush(translate_mesh(make_chamfered_box((-0.015) - bx1, SCR_H, 0.016, 0.0016, 0.0008, segments=1), 0.5 * (bx1 - 0.015), SCR_CY, 0.040)),
        # Right fader bay brushed backing plate (behind dark recessed tracks)
        _uv_silver_brush(translate_mesh(make_chamfered_box(0.220, SCR_H + 0.002, 0.014, 0.0012, 0.0008, segments=1), 0.095, SCR_CY, 0.039)),
        # Smoked VFD inner bezel frame
        _uv_gunmetal(translate_mesh(_slim_box(SCR_W + 0.010, 0.0040, 0.0052, 0.0003), SCR_CX, by1 + 0.0020, 0.0480)),
        _uv_gunmetal(translate_mesh(_slim_box(SCR_W + 0.010, 0.0040, 0.0052, 0.0003), SCR_CX, by0 - 0.0020, 0.0480)),
        _uv_gunmetal(translate_mesh(_slim_box(0.0040, SCR_H + 0.0080, 0.0052, 0.0003), bx0 - 0.0020, SCR_CY, 0.0480)),
        _uv_gunmetal(translate_mesh(_slim_box(0.0040, SCR_H + 0.0080, 0.0052, 0.0003), bx1 + 0.0020, SCR_CY, 0.0480)),
    ]

    # 16 recessed dark vertical slot tracks + L/R channel divider rule
    slot_tracks = [
        _uv_slot_dark(translate_mesh(_slim_box(0.0022, 0.048, 0.0030, 0.00015), fx, FADER_CY, 0.0462))
        for fx in (*FADER_L_XS, *FADER_R_XS)
    ]
    center_divider = _uv_gunmetal(translate_mesh(_slim_box(0.0028, 0.056, 0.0040, 0.0002), 0.096, FADER_CY, 0.0468))

    # Lower charcoal control strip + 1:1 isotropic dielectric silkscreen
    lower_strip = _uv_gunmetal(translate_mesh(make_chamfered_box(PANEL_W - 0.022, 0.044, 0.018, 0.0020, 0.0012, segments=2), 0.0, -0.050, 0.039))
    strip_u_span = 0.94
    iso_h = max(16, int(round((strip_u_span * 1024 / 0.404) * 0.040)))
    strip_face = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.404, 0.040, 0.0022, 0.0002), 0.0, -0.050, 0.0488),
            -0.202, 0.202, -0.070, -0.030,
        ),
        strip_u_span, iso_h / 1024.0, 0.03, 0.02,
    )

    f_hdr_h = max(16, int(round((0.90 * 1024 / 0.214) * 0.018)))
    fader_hdr_plate = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.214, 0.018, 0.0018, 0.00015), 0.095, 0.058, 0.0484),
            0.095 - 0.107, 0.095 + 0.107, 0.058 - 0.009, 0.058 + 0.009,
        ),
        0.90, f_hdr_h / 1024.0, 0.05, 0.26,
    )

    mesh_chassis = merge_meshes([*feet, cab, *side_bars, *silver_front, *slot_tracks, center_divider, lower_strip, strip_face, fader_hdr_plate])

    # Co-planar display & UV-safe glass ([0.65..0.81] x [0.65..0.77])
    pre_screen = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0446), 0.984, 0.968, 0.008, 0.016),
        SCR_CX, SCR_CY, 0.0,
    )
    pre_glass = translate_mesh(
        offset_scale_uv(_normalize_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0478)), 0.16, 0.12, 0.65, 0.65),
        SCR_CX, SCR_CY, 0.0,
    )

    # Instanced brushed-aluminum motorized fader paddle lever (4.4 mm wide -> 12.4 mm inflated < 13.2 mm pitch!)
    cap_body = _uv_fader_metal(make_chamfered_box(0.0044, 0.0086, 0.0070, 0.0008, 0.0003, segments=1))
    cap_led = _uv_red_tip(translate_mesh(_slim_box(0.0036, 0.0018, 0.0018, 0.00015), 0.0, 0.0, 0.0038))
    mesh_fader_cap = merge_meshes([cap_body, cap_led])

    k_prof = [(-0.0016, 0.0080), (0.0026, 0.0080), (0.0036, 0.0072), (0.0102, 0.0070), (0.0118, 0.0060), (0.0118, 0.0)]
    mesh_knob = merge_meshes([
        _uv_fader_metal(make_lathe_solid(k_prof, radial_segs=32, knurl_amp=0.00022, knurl_r_range=(2, 3))),
        _uv_knob_mark(translate_mesh(_slim_box(0.0013, 0.0032, 0.0009, 0.0001), 0.0, 0.0026, 0.0119)),
    ])
    mesh_btn = _uv_dark_btn(_slim_box(0.018, 0.0086, 0.0046, 0.00035))

    for nm, m in [
        ("chassis", mesh_chassis),
        ("plinth", plinth),
        ("fader_cap", mesh_fader_cap),
        ("knob", mesh_knob),
        ("btn", mesh_btn),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"sansui-se9-servo/{nm}")

    verify_uv_and_tilt_hygiene(
        "sansui-se9-servo",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_studio_slate", plinth, False),
            ("mesh_se9_fader_cap", mesh_fader_cap, True),
            ("mesh_knob_se9", mesh_knob, False),
            ("mesh_btn_se9", mesh_btn, False),
            ("mesh_se9_glass", pre_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_studio_slate", plinth, 1),
        GlbMeshSpec("mesh_se9_fader_cap", mesh_fader_cap, 0),
        GlbMeshSpec("mesh_knob_se9", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_se9", mesh_btn, 0),
        GlbMeshSpec("mesh_se9_display", pre_screen, 2),
        GlbMeshSpec("mesh_se9_glass", pre_glass, 3),
    ]

    ctrl_y = -0.0575
    ctrl_z = 0.0504
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_SansuiSe9", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_SansuiSe9", 6, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_Se9Output", 3, (-0.174, ctrl_y, ctrl_z)),
        GlbNodeSpec("Knob_Se9Pink", 3, (-0.118, ctrl_y, ctrl_z)),
        GlbNodeSpec("Button_Se9AutoComp", 4, (-0.054, ctrl_y, ctrl_z - 0.0008)),
        GlbNodeSpec("Button_Memory_1", 4, (0.004, ctrl_y, ctrl_z - 0.0008)),
        GlbNodeSpec("Button_Memory_2", 4, (0.044, ctrl_y, ctrl_z - 0.0008)),
        GlbNodeSpec("Button_Memory_3", 4, (0.084, ctrl_y, ctrl_z - 0.0008)),
        GlbNodeSpec("Button_Memory_4", 4, (0.124, ctrl_y, ctrl_z - 0.0008)),
        GlbNodeSpec("Button_Defeat", 4, (0.174, ctrl_y, ctrl_z - 0.0008)),
    ]
    for i, fx in enumerate(FADER_L_XS):
        nodes.append(GlbNodeSpec(f"Fader_L{i}", 2, (fx, FADER_CY, 0.0496)))
    for i, fx in enumerate(FADER_R_XS):
        nodes.append(GlbNodeSpec(f"Fader_R{i}", 2, (fx, FADER_CY, 0.0496)))

    _assert_no_collider_overlap(meshes, nodes, "sansui-se9-servo")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"sansui-se9-servo instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "sansui-se9-servo.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] sansui-se9-servo.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_sansui_se9_servo()
