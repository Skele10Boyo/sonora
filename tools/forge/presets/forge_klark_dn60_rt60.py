"""Standalone CAD forge script for `klark-dn60-rt60` — Klark Teknik DN60 1/3-Octave LED Matrix & RT60 Rack.

Forges `assets/models/klark-dn60-rt60.glb` (430 x 132 x 110 mm British creme-silver 2U anodized rack):
- Creme-silver anodized 2U fascia with cast rack ears, bolt slots, and stainless hex rack bolts.
- Recessed deep-ruby contrast-filter display window (246 x 82 mm, exact 3:1 matching 1536x512 Rgba16Float).
- Detailed 3D front 3-pin XLR measurement mic receptacle (nickel flange, latch, bore, 3 brass sleeves).
- Stepped RESPONSE / SCALE / REF dB rotary switches + MEM A/B/C, PK HOLD, RT60 square push-buttons
  with dedicated emissive status LEDs (`mesh_dn60_emitter`).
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

PANEL_W = 0.430
PANEL_H = 0.132
PANEL_HW = PANEL_W * 0.5
PANEL_HH = PANEL_H * 0.5
CAB_D = 0.110
SCR_W = 0.246
SCR_H = 0.082
SCR_CX = -0.018
SCR_CY = 0.012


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


def _uv_creme_silver(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


def _uv_dark_rack(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


# Non-emissive auxiliary swatches strictly inside v in [0.905..0.945]
def _uv_nickel(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.15, 0.905)


def _uv_brass(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.48, 0.905)


def _uv_dark_btn(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.60, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.72, 0.905)


def _uv_knob_mark(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.84, 0.905)


# Emissive button LEDs strictly inside reserved amber_led band u in [0.30..0.44)
def _uv_status_led(m: MeshData, slot: int) -> MeshData:
    u0 = 0.312 + (slot % 2) * 0.048
    return _uv_patch(m, 0.036, 0.036, u0, 0.907)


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


def _bake_dn60_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.62 * _value_noise(uu, vv, 10, 240, 16401) + 0.38 * _value_noise(uu, vv, 46, 150, 16403)
    micro = _value_noise(uu, vv, 128, 128, 16407)

    # Top strip [vv < 0.48]: smooth satin dark-espresso studio control legend band
    r = 0.145 + (micro - 0.5) * 0.008
    g = 0.142 + (micro - 0.5) * 0.008
    b = 0.138 + (micro - 0.5) * 0.008
    rough = np.clip(0.58 + (micro - 0.5) * 0.024, 0.54, 0.62)
    metal = np.full_like(uu, 0.16)
    ao = 0.94 + 0.06 * micro

    # Middle left: classic British creme-silver anodized aluminum fascia
    in_creme = (vv >= 0.52) & (vv < 0.86) & (uu < 0.48)
    r = np.where(in_creme, 0.76 + (streak - 0.5) * 0.045, r)
    g = np.where(in_creme, 0.75 + (streak - 0.5) * 0.045, g)
    b = np.where(in_creme, 0.71 + (streak - 0.5) * 0.045, b)
    rough = np.where(in_creme, np.clip(0.28 + (streak - 0.5) * 0.05, 0.21, 0.35), rough)
    metal = np.where(in_creme, 0.84, metal)

    # Middle right: dark matte steel rack chassis / bezel / XLR bore
    in_dark = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_dark, 0.092 + (micro - 0.5) * 0.015, r)
    g = np.where(in_dark, 0.088 + (micro - 0.5) * 0.015, g)
    b = np.where(in_dark, 0.090 + (micro - 0.5) * 0.015, b)
    rough = np.where(in_dark, np.clip(0.46 + (micro - 0.5) * 0.06, 0.38, 0.54), rough)
    metal = np.where(in_dark, 0.45, metal)

    # Safe non-emissive swatch band [0.895..0.955]
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    swatches = [
        (0.14, 0.25, (0.78, 0.80, 0.83), 0.96, 0.18),  # nickel XLR flange & rack bolts
        (0.47, 0.58, (0.86, 0.68, 0.28), 0.94, 0.24),  # brass XLR contact pins
        (0.59, 0.70, (0.14, 0.13, 0.13), 0.18, 0.44),  # square push buttons & rotary skirts
        (0.71, 0.82, (0.030, 0.032, 0.038), 0.04, 0.88),  # elastomer feet
        (0.83, 0.94, (0.95, 0.95, 0.92), 0.08, 0.32),  # crisp switch pointer pip
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    # Emissive ruby/amber button LEDs strictly inside reserved amber_led band [0.30..0.44)
    for u0, u1, (cr, cg, cb) in [
        (0.308, 0.356, (1.00, 0.18, 0.14)),  # ruby LED
        (0.356, 0.404, (1.00, 0.72, 0.16)),  # amber RT60 LED
    ]:
        m = in_sw & (uu >= u0) & (uu < u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, 0.04, metal)
        rough = np.where(m, 0.16, rough)

    # 1:1 isotropic dielectric silkscreen strip for lower rail (370 x 28 mm)
    strip_u_span = 0.94
    strip_w_m = 0.370
    strip_h_m = 0.028
    px_per_m = (strip_u_span * size) / strip_w_m
    iso_w = int(round(strip_u_span * size))
    iso_h = max(16, int(round(px_per_m * strip_h_m)))
    iso_img = Image.new("RGBA", (iso_w, iso_h), (0, 0, 0, 0))
    iso_draw = ImageDraw.Draw(iso_img)
    f_hdr = _load_font(8)
    f_lbl = _load_font(8)

    def draw_iso(text: str, cx_m: float, cy_m: float, font, fill) -> None:
        bb = font.getbbox(text)
        tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
        tw_m, th_m = tw_px / px_per_m, th_px / px_per_m
        hw, hh = strip_w_m * 0.5, strip_h_m * 0.5
        if cx_m - tw_m * 0.5 + hw < 0.0052 or hw - (cx_m + tw_m * 0.5) < 0.0052:
            raise ValueError(f"klark-dn60-rt60 '{text}' violates 5.2 mm H margin")
        if cy_m - th_m * 0.5 + hh < 0.0040 or hh - (cy_m + th_m * 0.5) < 0.0040:
            raise ValueError(f"klark-dn60-rt60 '{text}' violates 4.0 mm V margin")
        px = ((cx_m + hw) / strip_w_m) * iso_w - tw_px * 0.5 - bb[0]
        py = ((hh - cy_m) / strip_h_m) * iso_h - th_px * 0.5 - bb[1]
        iso_draw.text((px, py), text, fill=fill, font=font)

    draw_iso("DN60  MIC", -0.158, 0.0045, f_hdr, (240, 232, 222, 255))
    for label, cx_m, col in [
        ("MEM A", -0.106, (242, 236, 228, 255)),
        ("MEM B", -0.060, (242, 236, 228, 255)),
        ("MEM C", -0.014, (242, 236, 228, 255)),
        ("PK HLD", 0.032, (255, 134, 118, 255)),
        ("RT60", 0.078, (255, 206, 98, 255)),
    ]:
        draw_iso(label, cx_m, 0.0052, f_lbl, col)
    draw_iso("KLARK TEKNIK", 0.140, 0.0045, f_hdr, (246, 212, 168, 255))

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

    # Secondary right-bay rotary switch legend plate (88 x 80 mm) at atlas v in [0.24..0.46]
    # Covers x in [0.107..0.195] (cx=0.151), y in [-0.028..0.052] (cy=0.012)
    s_w_m, s_h_m = 0.088, 0.080
    s_u_span = 0.22
    s_px_m = (s_u_span * size) / s_w_m
    si_w = int(round(s_u_span * size))
    si_h = max(16, int(round(s_px_m * s_h_m)))
    s_img = Image.new("RGBA", (si_w, si_h), (36, 35, 34, 255))
    s_draw = ImageDraw.Draw(s_img)
    f_sh = _load_font(10)

    def draw_s(txt: str, wx: float, wy: float, fill) -> None:
        cx_m = wx - 0.151
        cy_m = wy - 0.012
        bb = f_sh.getbbox(txt)
        tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
        px_t = ((cx_m + s_w_m * 0.5) / s_w_m) * si_w - tw_px * 0.5 - bb[0]
        py_t = ((s_h_m * 0.5 - cy_m) / s_h_m) * si_h - th_px * 0.5 - bb[1]
        s_draw.text((px_t, py_t), txt, fill=fill, font=f_sh)

    draw_s("RESP", 0.132, 0.044, (242, 236, 224, 255))
    draw_s("SCALE", 0.172, 0.044, (242, 236, 224, 255))
    draw_s("REF dB", 0.152, 0.004, (255, 208, 120, 255))
    s_np = np.array(s_img, dtype=np.float32) / 255.0
    sx0_i, sy0_i = int(round(0.05 * size)), int(round(0.24 * size))
    sx1_i, sy1_i = sx0_i + s_np.shape[1], sy0_i + s_np.shape[0]
    r[sy0_i:sy1_i, sx0_i:sx1_i] = s_np[..., 0]
    g[sy0_i:sy1_i, sx0_i:sx1_i] = s_np[..., 1]
    b[sy0_i:sy1_i, sx0_i:sx1_i] = s_np[..., 2]
    metal[sy0_i:sy1_i, sx0_i:sx1_i] = 0.06
    rough[sy0_i:sy1_i, sx0_i:sx1_i] = 0.56

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    h_field = np.where(vv < 0.48, micro * 0.020 * (1.0 - a_ink_full), streak * 0.56 + micro * 0.44)
    nx, ny = _height_to_normal_rg(h_field, 0.44)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.55 * _value_noise(uu, vv, 14, 14, 16421) + 0.45 * _value_noise(uu, vv, 52, 52, 16427)
    base = 0.034 + (n - 0.5) * 0.010
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.96, base * 1.00, base * 1.08, np.clip(0.88 + (n - 0.5) * 0.08, 0.78, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.25), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def forge_klark_dn60_rt60() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_dn60_atlas(1024)
    bench_ar, bench_nm = _bake_studio_bench(256)
    disp_ar = _utility_png(0.024, 0.004, 0.006, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.18, 0.020, 0.028, 0.16, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_dn60_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.04, 1.0),
        GlbMaterialSpec("mat_dn60_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.12, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_dn60_glass", glass_ar, glass_nm, (0.20, 0.025, 0.032, 0.18), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    plinth = offset_scale_uv(
        translate_mesh(make_beveled_box(0.560, 0.020, 0.285, 0.0022, segments=2), 0.0, -0.084, -0.008),
        0.78, 0.78, 0.05, 0.05,
    )
    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.036, 0.008, 0.030, 0.001, 0.0008, segments=1), sx * 0.170, -0.070, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.036, 0.026)
    ]

    bx0, bx1 = SCR_CX - SCR_W * 0.5, SCR_CX + SCR_W * 0.5
    by0, by1 = SCR_CY - SCR_H * 0.5, SCR_CY + SCR_H * 0.5

    # Dark 2U steel body + creme-silver rack fascia + cast ears
    cab = _uv_dark_rack(translate_mesh(make_beveled_box(PANEL_W - 0.036, PANEL_H - 0.006, CAB_D - 0.018, 0.0036, segments=2), 0.0, 0.0, -0.010))
    ears = [
        _uv_creme_silver(translate_mesh(make_chamfered_box(0.018, PANEL_H, 0.010, 0.0018, 0.0010, segments=2), sx * (PANEL_HW - 0.009), 0.0, 0.043))
        for sx in (-1.0, 1.0)
    ]
    hex_prof = [(0.0, 0.0036), (0.0024, 0.0036), (0.0032, 0.0028), (0.0032, 0.0)]
    rack_bolts = [
        _uv_nickel(translate_mesh(make_lathe_solid(hex_prof, radial_segs=6), sx * (PANEL_HW - 0.009), by, 0.0482))
        for sx in (-1.0, 1.0)
        for by in (-0.046, 0.046)
    ]

    front_rails = [
        # Upper creme-silver rail above ruby display
        _uv_creme_silver(translate_mesh(make_chamfered_box(PANEL_W - 0.036, PANEL_HH - by1, 0.016, 0.0018, 0.0010, segments=2), 0.0, 0.5 * (PANEL_HH + by1), 0.040)),
        # Lower creme-silver rail below display
        _uv_creme_silver(translate_mesh(make_chamfered_box(PANEL_W - 0.036, by0 - (-PANEL_HH), 0.016, 0.0018, 0.0010, segments=2), 0.0, 0.5 * (by0 - PANEL_HH), 0.040)),
        # Left XLR bay plate
        _uv_creme_silver(translate_mesh(make_chamfered_box(bx0 - (-PANEL_HW + 0.018), SCR_H, 0.016, 0.0016, 0.0008, segments=1), 0.5 * (-PANEL_HW + 0.018 + bx0), SCR_CY, 0.040)),
        # Right rotary switch bay plate
        _uv_creme_silver(translate_mesh(make_chamfered_box((PANEL_HW - 0.018) - bx1, SCR_H, 0.016, 0.0018, 0.0010, segments=2), 0.5 * (bx1 + PANEL_HW - 0.018), SCR_CY, 0.040)),
        # Deep dark bezel surround framing ruby optical filter
        _uv_dark_rack(translate_mesh(_slim_box(SCR_W + 0.010, 0.0040, 0.0052, 0.0003), SCR_CX, by1 + 0.0020, 0.0480)),
        _uv_dark_rack(translate_mesh(_slim_box(SCR_W + 0.010, 0.0040, 0.0052, 0.0003), SCR_CX, by0 - 0.0020, 0.0480)),
        _uv_dark_rack(translate_mesh(_slim_box(0.0040, SCR_H + 0.0080, 0.0052, 0.0003), bx0 - 0.0020, SCR_CY, 0.0480)),
        _uv_dark_rack(translate_mesh(_slim_box(0.0040, SCR_H + 0.0080, 0.0052, 0.0003), bx1 + 0.0020, SCR_CY, 0.0480)),
    ]

    # Detailed 3D front 3-pin XLR measurement mic receptacle at (-0.169, 0.006)
    xlr_x, xlr_y = -0.169, 0.006
    xlr_flange = _uv_nickel(translate_mesh(make_chamfered_box(0.024, 0.026, 0.0042, 0.0016, 0.0006, segments=2), xlr_x, xlr_y, 0.0486))
    xlr_latch = _uv_nickel(translate_mesh(_slim_box(0.006, 0.0042, 0.0038, 0.00025), xlr_x, xlr_y + 0.0138, 0.0496))
    xlr_bore = _uv_dark_rack(translate_mesh(make_lathe_solid([(0.0, 0.0086), (0.0028, 0.0086), (0.0028, 0.0)], radial_segs=24), xlr_x, xlr_y, 0.0492))
    xlr_pins = [
        _uv_brass(translate_mesh(make_lathe_solid([(0.0, 0.0014), (0.0028, 0.0014), (0.0028, 0.0)], radial_segs=10), xlr_x + dx, xlr_y + dy, 0.0504))
        for dx, dy in [(-0.0036, 0.0024), (0.0036, 0.0024), (0.0, -0.0034)]
    ]

    strip_u_span = 0.94
    iso_h = max(16, int(round((strip_u_span * 1024 / 0.370) * 0.028)))
    apron_face = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.370, 0.028, 0.0022, 0.0002), 0.0, -0.047, 0.0484),
            -0.185, 0.185, -0.061, -0.033,
        ),
        strip_u_span, iso_h / 1024.0, 0.03, 0.02,
    )

    s_v_span = max(16, int(round((0.22 * 1024 / 0.088) * 0.080))) / 1024.0
    switch_legend_plate = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.088, 0.080, 0.0014, 0.00015), 0.151, 0.012, 0.0484),
            0.107, 0.195, -0.028, 0.052,
        ),
        0.22, s_v_span, 0.05, 0.24,
    )

    mesh_chassis = merge_meshes([*feet, cab, *ears, *rack_bolts, *front_rails, xlr_flange, xlr_latch, xlr_bore, *xlr_pins, apron_face, switch_legend_plate])

    # Co-planar display & ruby-tinted UV-safe glass ([0.65..0.81] x [0.65..0.77])
    pre_screen = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0446), 0.984, 0.968, 0.008, 0.016),
        SCR_CX, SCR_CY, 0.0,
    )
    pre_glass = translate_mesh(
        offset_scale_uv(_normalize_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0478)), 0.16, 0.12, 0.65, 0.65),
        SCR_CX, SCR_CY, 0.0,
    )

    # Stepped rotary switches & square push-buttons
    k_prof = [(-0.0016, 0.0084), (0.0028, 0.0084), (0.0038, 0.0074), (0.0108, 0.0072), (0.0124, 0.0062), (0.0124, 0.0)]
    mesh_knob = merge_meshes([
        _uv_dark_btn(make_lathe_solid(k_prof, radial_segs=24, knurl_amp=0.00028, knurl_r_range=(2, 3))),
        _uv_knob_mark(translate_mesh(_slim_box(0.0014, 0.0036, 0.0010, 0.0001), 0.0, 0.0028, 0.0125)),
    ])
    mesh_btn = _uv_dark_btn(_slim_box(0.013, 0.0086, 0.0048, 0.00035))

    btn_xs = [-0.106, -0.060, -0.014, 0.032, 0.078]
    btn_y = -0.0525
    led_parts = [
        _uv_status_led(translate_mesh(_slim_box(0.0075, 0.0020, 0.0012, 0.0001), bx, btn_y + 0.0066, 0.0504), 1 if i == 4 else 0)
        for i, bx in enumerate(btn_xs)
    ]
    mesh_emitter = merge_meshes(led_parts)

    for nm, m in [
        ("chassis", mesh_chassis),
        ("plinth", plinth),
        ("knob", mesh_knob),
        ("btn", mesh_btn),
        ("emitter", mesh_emitter),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"klark-dn60-rt60/{nm}")

    verify_uv_and_tilt_hygiene(
        "klark-dn60-rt60",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_studio_slate", plinth, False),
            ("mesh_knob_dn60", mesh_knob, False),
            ("mesh_btn_dn60", mesh_btn, False),
            ("mesh_dn60_emitter", mesh_emitter, True),
            ("mesh_dn60_glass", pre_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_studio_slate", plinth, 1),
        GlbMeshSpec("mesh_knob_dn60", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_dn60", mesh_btn, 0),
        GlbMeshSpec("mesh_dn60_emitter", mesh_emitter, 0),
        GlbMeshSpec("mesh_dn60_display", pre_screen, 2),
        GlbMeshSpec("mesh_dn60_glass", pre_glass, 3),
    ]

    ctrl_z = 0.0504
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Dn60_Emitter", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_KlarkDn60", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_KlarkDn60", 6, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_Dn60Response", 2, (0.132, 0.028, ctrl_z)),
        GlbNodeSpec("Knob_Dn60Scale", 2, (0.172, 0.028, ctrl_z)),
        GlbNodeSpec("Knob_Dn60RefDb", 2, (0.152, -0.012, ctrl_z)),
        GlbNodeSpec("Button_Dn60MemA", 3, (btn_xs[0], btn_y, ctrl_z - 0.0008)),
        GlbNodeSpec("Button_Dn60MemB", 3, (btn_xs[1], btn_y, ctrl_z - 0.0008)),
        GlbNodeSpec("Button_Dn60MemC", 3, (btn_xs[2], btn_y, ctrl_z - 0.0008)),
        GlbNodeSpec("Button_Dn60PkHold", 3, (btn_xs[3], btn_y, ctrl_z - 0.0008)),
        GlbNodeSpec("Button_Dn60Rt60", 3, (btn_xs[4], btn_y, ctrl_z - 0.0008)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "klark-dn60-rt60")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"klark-dn60-rt60 instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "klark-dn60-rt60.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] klark-dn60-rt60.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_klark_dn60_rt60()
