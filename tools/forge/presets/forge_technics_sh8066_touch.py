"""Standalone CAD forge script for `technics-sh8066-touch` — Direct-Touch Coordinate Matrix Analyzer.

Forges `assets/models/technics-sh8066-touch.glb` (430 x 120 x 115 mm satin gunmetal-black JDM chassis):
- Satin gunmetal-black aluminum body with champagne-gold pinstripe trim.
- Continuous dual-zone 270 x 90 mm (exact 3:1 matching 1536x512 Rgba16Float) glass window split by a
  sculpted vertical mullion into left FL spectrum analyzer & center-right 12x13 touch-membrane coordinate
  frame with ultra-slim tactile micro-ribbed column dividers.
- 4 lower direct-touch bank pads, right-hand 8-preset memory grid, EQ PLUS / SPECTRUM / DISPLAY keys,
  and MIC ATT rotary trim pot.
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
PANEL_H = 0.120
PANEL_HW = PANEL_W * 0.5
PANEL_HH = PANEL_H * 0.5
CAB_D = 0.115
SCR_W = 0.258
SCR_H = 0.086
SCR_CX = -0.066
SCR_CY = 0.009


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


def _uv_gunmetal(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


def _uv_gold_trim(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


# Non-emissive auxiliary swatches strictly inside v in [0.905..0.945]
def _uv_knob_metal(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.15, 0.905)


def _uv_knob_mark(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.48, 0.905)


def _uv_dark_btn(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.60, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.72, 0.905)


def _uv_rib(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.84, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.00025) -> MeshData:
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


def _bake_sh8066_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.64 * _value_noise(uu, vv, 10, 260, 16301) + 0.36 * _value_noise(uu, vv, 52, 160, 16303)
    micro = _value_noise(uu, vv, 128, 128, 16307)

    # Top strip [vv < 0.48]: smooth satin gunmetal-black legend plate
    r = 0.072 + (micro - 0.5) * 0.007
    g = 0.076 + (micro - 0.5) * 0.007
    b = 0.088 + (micro - 0.5) * 0.008
    rough = np.clip(0.58 + (micro - 0.5) * 0.024, 0.54, 0.62)
    metal = np.full_like(uu, 0.22)
    ao = 0.94 + 0.06 * micro

    # Middle left: satin gunmetal-black brushed aluminum chassis
    in_body = (vv >= 0.52) & (vv < 0.86) & (uu < 0.48)
    r = np.where(in_body, 0.095 + (streak - 0.5) * 0.018, r)
    g = np.where(in_body, 0.100 + (streak - 0.5) * 0.018, g)
    b = np.where(in_body, 0.114 + (streak - 0.5) * 0.020, b)
    rough = np.where(in_body, np.clip(0.32 + (streak - 0.5) * 0.05, 0.25, 0.40), rough)
    metal = np.where(in_body, 0.86, metal)

    # Middle right: brushed champagne-gold accent pinstripe
    in_gold = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_gold, 0.68 + (streak - 0.5) * 0.05, r)
    g = np.where(in_gold, 0.58 + (streak - 0.5) * 0.04, g)
    b = np.where(in_gold, 0.36 + (streak - 0.5) * 0.03, b)
    rough = np.where(in_gold, np.clip(0.24 + (streak - 0.5) * 0.05, 0.18, 0.31), rough)
    metal = np.where(in_gold, 0.92, metal)

    # Safe non-emissive swatch band [0.895..0.955]
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    swatches = [
        (0.14, 0.25, (0.48, 0.50, 0.55), 0.92, 0.24),  # MIC ATT knob metal
        (0.47, 0.58, (0.94, 0.97, 1.00), 0.10, 0.32),  # knob index pip
        (0.59, 0.70, (0.12, 0.13, 0.16), 0.26, 0.42),  # tactile key caps
        (0.71, 0.82, (0.030, 0.032, 0.038), 0.04, 0.88),  # elastomer feet
        (0.83, 0.94, (0.28, 0.32, 0.38), 0.78, 0.28),  # micro-ribbed membrane dividers
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    # 1:1 isotropic dielectric silkscreen strip for lower rail (406 x 24 mm)
    strip_u_span = 0.94
    strip_w_m = 0.406
    strip_h_m = 0.024
    px_per_m = (strip_u_span * size) / strip_w_m
    iso_w = int(round(strip_u_span * size))
    iso_h = max(16, int(round(px_per_m * strip_h_m)))
    iso_img = Image.new("RGBA", (iso_w, iso_h), (0, 0, 0, 0))
    iso_draw = ImageDraw.Draw(iso_img)
    f_hdr = _load_font(8)
    f_lbl = _load_font(7)

    def draw_iso(text: str, cx_m: float, cy_m: float, font, fill) -> None:
        bb = font.getbbox(text)
        tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
        tw_m, th_m = tw_px / px_per_m, th_px / px_per_m
        hw, hh = strip_w_m * 0.5, strip_h_m * 0.5
        if cx_m - tw_m * 0.5 + hw < 0.0052 or hw - (cx_m + tw_m * 0.5) < 0.0052:
            raise ValueError(f"technics-sh8066-touch '{text}' violates 5.2 mm H margin")
        if cy_m - th_m * 0.5 + hh < 0.0040 or hh - (cy_m + th_m * 0.5) < 0.0040:
            raise ValueError(f"technics-sh8066-touch '{text}' violates 4.0 mm V margin")
        px = ((cx_m + hw) / strip_w_m) * iso_w - tw_px * 0.5 - bb[0]
        py = ((hh - cy_m) / strip_h_m) * iso_h - th_px * 0.5 - bb[1]
        iso_draw.text((px, py), text, fill=fill, font=font)

    draw_iso("TECHNICS SH-8066  ·  DIRECT EQ TOUCH", -0.118, 0.0002, f_hdr, (206, 224, 236, 255))
    draw_iso("LOW", -0.032, 0.0058, f_lbl, (112, 238, 226, 255))
    draw_iso("LO-MID", -0.004, 0.0058, f_lbl, (112, 238, 226, 255))
    draw_iso("HI-MID", 0.024, 0.0058, f_lbl, (255, 168, 108, 255))
    draw_iso("HIGH", 0.052, 0.0058, f_lbl, (255, 168, 108, 255))
    draw_iso("MIC ATT", 0.145, 0.0002, f_lbl, (226, 206, 150, 255))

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

    # Secondary right-hand key-bank legend plate (106 x 72 mm) placed at atlas v in [0.24..0.46]
    # Covers x in [0.088..0.194] (cx=0.141), y in [-0.022..0.050] (cy=0.014)
    k_w_m, k_h_m = 0.106, 0.072
    k_u_span = 0.28
    k_px_m = (k_u_span * size) / k_w_m
    ki_w = int(round(k_u_span * size))
    ki_h = max(16, int(round(k_px_m * k_h_m)))
    k_img = Image.new("RGBA", (ki_w, ki_h), (24, 26, 30, 255))
    k_draw = ImageDraw.Draw(k_img)
    f_kh = _load_font(10)
    f_kl = _load_font(9)

    def draw_k(txt: str, wx: float, wy: float, font, fill) -> None:
        cx_m = wx - 0.141
        cy_m = wy - 0.014
        bb = font.getbbox(txt)
        tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
        px_t = ((cx_m + k_w_m * 0.5) / k_w_m) * ki_w - tw_px * 0.5 - bb[0]
        py_t = ((k_h_m * 0.5 - cy_m) / k_h_m) * ki_h - th_px * 0.5 - bb[1]
        k_draw.text((px_t, py_t), txt, fill=fill, font=font)

    draw_k("DIRECT MEMORY 1 - 8", 0.138, 0.0445, f_kh, (226, 212, 166, 255))
    for i in range(4):
        draw_k(str(i + 1), 0.102 + i * 0.024, 0.0265, f_kl, (214, 224, 232, 255))
        draw_k(str(i + 5), 0.102 + i * 0.024, 0.0065, f_kl, (214, 224, 232, 255))
    draw_k("EQ+", 0.102, -0.016, f_kl, (120, 238, 226, 255))
    draw_k("SPEC", 0.126, -0.016, f_kl, (255, 178, 120, 255))
    draw_k("DISP", 0.150, -0.016, f_kl, (214, 224, 232, 255))
    k_np = np.array(k_img, dtype=np.float32) / 255.0
    kx0_i, ky0_i = int(round(0.05 * size)), int(round(0.24 * size))
    kx1_i, ky1_i = kx0_i + k_np.shape[1], ky0_i + k_np.shape[0]
    r[ky0_i:ky1_i, kx0_i:kx1_i] = k_np[..., 0]
    g[ky0_i:ky1_i, kx0_i:kx1_i] = k_np[..., 1]
    b[ky0_i:ky1_i, kx0_i:kx1_i] = k_np[..., 2]
    metal[ky0_i:ky1_i, kx0_i:kx1_i] = 0.06
    rough[ky0_i:ky1_i, kx0_i:kx1_i] = 0.56

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    h_field = np.where(vv < 0.48, micro * 0.020 * (1.0 - a_ink_full), streak * 0.58 + micro * 0.42)
    nx, ny = _height_to_normal_rg(h_field, 0.44)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.55 * _value_noise(uu, vv, 14, 14, 16321) + 0.45 * _value_noise(uu, vv, 52, 52, 16327)
    base = 0.032 + (n - 0.5) * 0.010
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.96, base * 1.00, base * 1.08, np.clip(0.88 + (n - 0.5) * 0.08, 0.78, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.25), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def forge_technics_sh8066_touch() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_sh8066_atlas(1024)
    bench_ar, bench_nm = _bake_studio_bench(256)
    disp_ar = _utility_png(0.008, 0.012, 0.018, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.028, 0.036, 0.048, 0.12, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_sh8066_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.04, 1.0),
        GlbMaterialSpec("mat_sh8066_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.12, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_sh8066_glass", glass_ar, glass_nm, (0.03, 0.04, 0.055, 0.12), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    plinth = offset_scale_uv(
        translate_mesh(make_beveled_box(0.560, 0.020, 0.285, 0.0022, segments=2), 0.0, -0.078, -0.008),
        0.78, 0.78, 0.05, 0.05,
    )
    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.038, 0.008, 0.032, 0.001, 0.0008, segments=1), sx * 0.175, -0.064, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.040, 0.026)
    ]

    bx0, bx1 = SCR_CX - SCR_W * 0.5, SCR_CX + SCR_W * 0.5
    by0, by1 = SCR_CY - SCR_H * 0.5, SCR_CY + SCR_H * 0.5

    cab = _uv_gunmetal(translate_mesh(make_beveled_box(PANEL_W - 0.012, PANEL_H - 0.008, CAB_D - 0.022, 0.0040, segments=2), 0.0, 0.001, -0.012))
    side_cheeks = [
        _uv_gunmetal(translate_mesh(make_chamfered_box(0.012, PANEL_H - 0.004, CAB_D - 0.008, 0.0022, 0.0012, segments=2), sx * (PANEL_HW - 0.006), 0.0, -0.006))
        for sx in (-1.0, 1.0)
    ]
    gold_stripe = _uv_gold_trim(translate_mesh(_slim_box(PANEL_W - 0.020, 0.0018, 0.0032, 0.00018), 0.0, PANEL_HH - 0.0045, 0.0484))

    front_rails = [
        # Top fascia strip above window
        _uv_gunmetal(translate_mesh(make_chamfered_box(PANEL_W - 0.020, PANEL_HH - by1, 0.016, 0.0018, 0.0010, segments=2), 0.0, 0.5 * (PANEL_HH + by1), 0.040)),
        # Bottom rail below window
        _uv_gunmetal(translate_mesh(make_chamfered_box(PANEL_W - 0.020, by0 - (-PANEL_HH), 0.016, 0.0018, 0.0010, segments=2), 0.0, 0.5 * (by0 - PANEL_HH), 0.040)),
        # Left pillar beside FL bezel
        _uv_gunmetal(translate_mesh(make_chamfered_box(bx0 - (-PANEL_HW + 0.010), SCR_H, 0.016, 0.0016, 0.0008, segments=1), 0.5 * (-PANEL_HW + 0.010 + bx0), SCR_CY, 0.040)),
        # Right control bay backing plate
        _uv_gunmetal(translate_mesh(make_chamfered_box((PANEL_HW - 0.010) - bx1, SCR_H, 0.016, 0.0018, 0.0010, segments=2), 0.5 * (bx1 + PANEL_HW - 0.010), SCR_CY, 0.040)),
        # Inner bezel perimeter around dual-zone screen
        _uv_rib(translate_mesh(_slim_box(SCR_W + 0.008, 0.0034, 0.0048, 0.00025), SCR_CX, by1 + 0.0016, 0.0482)),
        _uv_rib(translate_mesh(_slim_box(SCR_W + 0.008, 0.0034, 0.0048, 0.00025), SCR_CX, by0 - 0.0016, 0.0482)),
        _uv_rib(translate_mesh(_slim_box(0.0034, SCR_H + 0.0068, 0.0048, 0.00025), bx0 - 0.0016, SCR_CY, 0.0482)),
        _uv_rib(translate_mesh(_slim_box(0.0034, SCR_H + 0.0068, 0.0048, 0.00025), bx1 + 0.0016, SCR_CY, 0.0482)),
    ]

    # Center mullion separating left 54% FL spectrum bezel from right 46% 12x13 touch-membrane coordinate frame
    mullion_x = bx0 + SCR_W * 0.538
    mullion = _uv_rib(translate_mesh(_slim_box(0.0028, SCR_H + 0.002, 0.0024, 0.00018), mullion_x, SCR_CY, 0.0484))

    # Ultra-slim tactile micro-ribbed column dividers over right 46% touch grid matching [g_x0 .. g_x1]
    rib_x0 = bx0 + SCR_W * 0.596
    rib_x1 = bx0 + SCR_W * 0.982
    ribs = [
        _uv_rib(translate_mesh(_slim_box(0.00045, SCR_H * 0.72, 0.0012, 0.0001), rib_x0 + (rib_x1 - rib_x0) * (ci / 12.0), SCR_CY - 0.002, 0.0487))
        for ci in range(1, 12)
    ]

    strip_u_span = 0.94
    iso_h = max(16, int(round((strip_u_span * 1024 / 0.406) * 0.024)))
    apron_face = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.406, 0.024, 0.0022, 0.0002), 0.0, -0.047, 0.0486),
            -0.203, 0.203, -0.059, -0.035,
        ),
        strip_u_span, iso_h / 1024.0, 0.03, 0.02,
    )

    k_v_span = max(16, int(round((0.28 * 1024 / 0.106) * 0.072))) / 1024.0
    key_legend_plate = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.106, 0.072, 0.0014, 0.00015), 0.141, 0.014, 0.0486),
            0.088, 0.194, -0.022, 0.050,
        ),
        0.28, k_v_span, 0.05, 0.24,
    )

    mesh_chassis = merge_meshes([*feet, cab, *side_cheeks, gold_stripe, *front_rails, mullion, *ribs, apron_face, key_legend_plate])

    # Continuous co-planar display & UV-safe glass ([0.65..0.81] x [0.65..0.77])
    pre_screen = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0446), 0.984, 0.968, 0.008, 0.016),
        SCR_CX, SCR_CY, 0.0,
    )
    pre_glass = translate_mesh(
        offset_scale_uv(_normalize_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0478)), 0.16, 0.12, 0.65, 0.65),
        SCR_CX, SCR_CY, 0.0,
    )

    mesh_btn = _uv_dark_btn(_slim_box(0.0115, 0.0056, 0.0040, 0.0003))
    mesh_touch = _uv_rib(_slim_box(0.0145, 0.0052, 0.0032, 0.00025))
    k_prof = [(-0.0014, 0.0068), (0.0024, 0.0068), (0.0032, 0.0060), (0.0094, 0.0058), (0.0108, 0.0048), (0.0108, 0.0)]
    mesh_knob = merge_meshes([
        _uv_knob_metal(make_lathe_solid(k_prof, radial_segs=28, knurl_amp=0.00018, knurl_r_range=(2, 3))),
        _uv_knob_mark(translate_mesh(_slim_box(0.0011, 0.0026, 0.0008, 0.0001), 0.0, 0.0022, 0.0109)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("plinth", plinth),
        ("btn", mesh_btn),
        ("touch", mesh_touch),
        ("knob", mesh_knob),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"technics-sh8066-touch/{nm}")

    verify_uv_and_tilt_hygiene(
        "technics-sh8066-touch",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_studio_slate", plinth, False),
            ("mesh_btn_sh8066", mesh_btn, False),
            ("mesh_touch_sh8066", mesh_touch, False),
            ("mesh_knob_sh8066", mesh_knob, False),
            ("mesh_sh8066_glass", pre_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_studio_slate", plinth, 1),
        GlbMeshSpec("mesh_btn_sh8066", mesh_btn, 0),
        GlbMeshSpec("mesh_touch_sh8066", mesh_touch, 0),
        GlbMeshSpec("mesh_knob_sh8066", mesh_knob, 0),
        GlbMeshSpec("mesh_sh8066_display", pre_screen, 2),
        GlbMeshSpec("mesh_sh8066_glass", pre_glass, 3),
    ]

    ctrl_z = 0.0504
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_TechnicsSh8066", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_TechnicsSh8066", 6, (0.0, 0.0, 0.0)),
        # 4 direct-touch bank pads under right coordinate touch grid
        GlbNodeSpec("Touch_Sh8066Low", 3, (-0.032, -0.050, ctrl_z - 0.0008)),
        GlbNodeSpec("Touch_Sh8066LoMid", 3, (-0.004, -0.050, ctrl_z - 0.0008)),
        GlbNodeSpec("Touch_Sh8066HiMid", 3, (0.024, -0.050, ctrl_z - 0.0008)),
        GlbNodeSpec("Touch_Sh8066High", 3, (0.052, -0.050, ctrl_z - 0.0008)),
        # 8-preset memory key bank on right panel (X pitch 24 mm > 11.5+8.4 mm)
        GlbNodeSpec("Button_Sh8066Mem1", 2, (0.102, 0.034, ctrl_z - 0.0008)),
        GlbNodeSpec("Button_Sh8066Mem2", 2, (0.126, 0.034, ctrl_z - 0.0008)),
        GlbNodeSpec("Button_Sh8066Mem3", 2, (0.150, 0.034, ctrl_z - 0.0008)),
        GlbNodeSpec("Button_Sh8066Mem4", 2, (0.174, 0.034, ctrl_z - 0.0008)),
        GlbNodeSpec("Button_Sh8066Mem5", 2, (0.102, 0.014, ctrl_z - 0.0008)),
        GlbNodeSpec("Button_Sh8066Mem6", 2, (0.126, 0.014, ctrl_z - 0.0008)),
        GlbNodeSpec("Button_Sh8066Mem7", 2, (0.150, 0.014, ctrl_z - 0.0008)),
        GlbNodeSpec("Button_Sh8066Mem8", 2, (0.174, 0.014, ctrl_z - 0.0008)),
        # Mode tactile keys
        GlbNodeSpec("Button_Sh8066EqPlus", 2, (0.102, -0.008, ctrl_z - 0.0008)),
        GlbNodeSpec("Button_Sh8066Spectrum", 2, (0.126, -0.008, ctrl_z - 0.0008)),
        GlbNodeSpec("Button_Sh8066Display", 2, (0.150, -0.008, ctrl_z - 0.0008)),
        # MIC ATT trim pot
        GlbNodeSpec("Knob_Sh8066MicAtt", 4, (0.178, -0.036, ctrl_z)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "technics-sh8066-touch")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"technics-sh8066-touch instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "technics-sh8066-touch.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] technics-sh8066-touch.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_technics_sh8066_touch()
