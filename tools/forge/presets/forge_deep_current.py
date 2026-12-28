"""Standalone CAD forge script for Deep Current — Pelagic Anodized Viewport & Laminar Stereo Flow Chamber.

Forges `assets/models/deep-current.glb` (415 x 170 x 100 mm marine-navy anodized aluminum housing):
- Heavy machined marine-navy anodized aluminum enclosure on elastomer feet & studio slate plinth.
- Open-aperture pelagic viewport (336 x 100 mm) clamped by a beveled brushed-stainless flange
  with 12 perimeter stainless hex bolts (5 top, 5 bottom, 1 mid-left, 1 mid-right).
- Smooth satin lower control apron (micro <= 0.03, roughness ~ 0.62, metallic ~ 0.20) carrying a
  1:1 isotropic dielectric silkscreen strip (`>= 5.2 mm` clearance), twin rotary encoders
  (`Knob_FlowVelocity`, `Knob_DepthStrata`), and 2 mode buttons (`Button_CurrentHold`, `Button_CurrentMode`).
- Co-planar display (`Display_DeepCurrent`, 1536x512 Rgba16Float) + UV-safe glass (`mesh_deep_current_glass`).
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

PANEL_W = 0.415
PANEL_H = 0.170
PANEL_HW = PANEL_W * 0.5
PANEL_HH = PANEL_H * 0.5
CAB_D = 0.100
SCR_W = 0.336
SCR_H = 0.100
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


def _uv_navy_body(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


def _uv_stainless(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


# Safe non-emissive auxiliary swatches strictly inside v in [0.905..0.945]
def _uv_encoder(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.15, 0.905)


def _uv_biolum_ink(m: MeshData) -> MeshData:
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


def _bake_deep_current_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.62 * _value_noise(uu, vv, 10, 280, 6401) + 0.38 * _value_noise(uu, vv, 44, 160, 6403)
    micro = _value_noise(uu, vv, 128, 128, 6407)

    # Top strip [vv < 0.48]: smooth satin marine-navy anodized control apron (no specular mottling)
    r = 0.046 + (micro - 0.5) * 0.008
    g = 0.088 + (micro - 0.5) * 0.010
    b = 0.148 + (micro - 0.5) * 0.014
    rough = np.clip(0.62 + (micro - 0.5) * 0.03, 0.58, 0.66)
    metal = np.full_like(uu, 0.22)
    ao = 0.92 + 0.08 * micro

    # Middle left: heavy marine-navy anodized aluminum enclosure body
    in_navy = (vv >= 0.52) & (vv < 0.86) & (uu < 0.48)
    r = np.where(in_navy, 0.036 + (micro - 0.5) * 0.010, r)
    g = np.where(in_navy, 0.072 + (micro - 0.5) * 0.012, g)
    b = np.where(in_navy, 0.128 + (micro - 0.5) * 0.016, b)
    rough = np.where(in_navy, np.clip(0.38 + (micro - 0.5) * 0.06, 0.30, 0.46), rough)
    metal = np.where(in_navy, 0.78, metal)

    # Middle right: machined brushed-stainless clamping flange
    in_ss = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_ss, 0.64 + (streak - 0.5) * 0.05, r)
    g = np.where(in_ss, 0.68 + (streak - 0.5) * 0.05, g)
    b = np.where(in_ss, 0.72 + (streak - 0.5) * 0.05, b)
    rough = np.where(in_ss, np.clip(0.24 + (streak - 0.5) * 0.07, 0.16, 0.32), rough)
    metal = np.where(in_ss, 0.96, metal)

    # Safe auxiliary swatch band [0.895..0.955]
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    swatches = [
        (0.14, 0.25, (0.62, 0.68, 0.74), 0.96, 0.20),  # machined stainless rotary encoder
        (0.47, 0.58, (0.16, 0.94, 0.84), 0.18, 0.28),  # bioluminescent cyan-emerald marker paint
        (0.59, 0.70, (0.05, 0.09, 0.15), 0.48, 0.38),  # marine anodized button cap
        (0.71, 0.82, (0.028, 0.032, 0.042), 0.04, 0.90),  # elastomer feet
        (0.83, 0.94, (0.78, 0.82, 0.86), 0.98, 0.16),  # perimeter stainless hex bolts
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    # 1:1 isotropic dielectric silkscreen strip for lower front apron (386 x 40 mm)
    strip_u_span = 0.94
    strip_w_m = 0.386
    strip_h_m = 0.040
    px_per_m = (strip_u_span * size) / strip_w_m
    iso_w = int(round(strip_u_span * size))
    iso_h = max(16, int(round(px_per_m * strip_h_m)))
    iso_img = Image.new("RGBA", (iso_w, iso_h), (0, 0, 0, 0))
    iso_draw = ImageDraw.Draw(iso_img)
    f_hdr = _load_font(12)
    f_lbl = _load_font(10)
    cyan = (88, 245, 224, 255)
    ice = (224, 240, 248, 255)
    slate = (146, 198, 228, 255)

    def draw_iso(text: str, cx_m: float, cy_m: float, font: ImageFont.FreeTypeFont | ImageFont.ImageFont, fill: tuple[int, int, int, int]) -> None:
        bb = font.getbbox(text)
        tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
        tw_m, th_m = tw_px / px_per_m, th_px / px_per_m
        hw, hh = strip_w_m * 0.5, strip_h_m * 0.5
        if cx_m - tw_m * 0.5 + hw < 0.0052 or hw - (cx_m + tw_m * 0.5) < 0.0052:
            raise ValueError(f"deep-current silkscreen '{text}' violates 5.2 mm horizontal margin")
        if cy_m - th_m * 0.5 + hh < 0.0052 or hh - (cy_m + th_m * 0.5) < 0.0052:
            raise ValueError(f"deep-current silkscreen '{text}' violates 5.2 mm vertical margin")
        px = ((cx_m + hw) / strip_w_m) * iso_w - tw_px * 0.5 - bb[0]
        py = ((hh - cy_m) / strip_h_m) * iso_h - th_px * 0.5 - bb[1]
        iso_draw.text((px, py), text, fill=fill, font=font)

    # Legends sit cleanly ABOVE the protruding rotary encoders/buttons so askew views never occlude them
    draw_iso("DEEP CURRENT  ·  PELAGIC LAMINAR STEREO", 0.0, 0.0125, f_hdr, cyan)
    draw_iso("FLOW VELOCITY", -0.132, 0.0036, f_lbl, ice)
    draw_iso("HOLD", -0.046, 0.0036, f_lbl, slate)
    draw_iso("STRATA", 0.046, 0.0036, f_lbl, cyan)
    draw_iso("DEPTH STRATA", 0.132, 0.0036, f_lbl, ice)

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
    n = 0.55 * _value_noise(uu, vv, 14, 14, 6421) + 0.45 * _value_noise(uu, vv, 52, 52, 6427)
    base = 0.034 + (n - 0.5) * 0.009
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.90, base * 0.96, base * 1.08, np.clip(0.88 + (n - 0.5) * 0.08, 0.78, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.25), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def forge_deep_current() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_deep_current_atlas(1024)
    bench_ar, bench_nm = _bake_studio_bench(256)
    disp_ar = _utility_png(0.006, 0.020, 0.036, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.020, 0.056, 0.082, 0.11, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_deep_current_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.04, 1.0),
        GlbMaterialSpec("mat_deep_current_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.12, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_deep_current_glass", glass_ar, glass_nm, (0.022, 0.060, 0.088, 0.11), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    plinth = offset_scale_uv(
        translate_mesh(make_beveled_box(0.540, 0.020, 0.280, 0.0022, segments=2), 0.0, -0.103, -0.008),
        0.78, 0.78, 0.05, 0.05,
    )

    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.036, 0.008, 0.028, 0.001, 0.0008, segments=1), sx * 0.165, -0.089, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.034, 0.026)
    ]

    # Flush machined marine-navy anodized housing (415 x 170 x 100 mm, zero protruding rear tabs)
    bx0, by0, bx1, by1 = SCR_CUTOUT
    cab = _uv_navy_body(translate_mesh(make_beveled_box(PANEL_W, PANEL_H, CAB_D - 0.016, 0.0040, segments=2), 0.0, 0.0, -0.012))
    front_rails = [
        _uv_navy_body(translate_mesh(make_chamfered_box(PANEL_W, PANEL_HH - by1, 0.018, 0.0022, 0.0012, segments=2), 0.0, 0.5 * (PANEL_HH + by1), 0.033)),
        _uv_navy_body(translate_mesh(make_chamfered_box(PANEL_W, by0 - (-PANEL_HH), 0.018, 0.0022, 0.0012, segments=2), 0.0, 0.5 * (by0 - PANEL_HH), 0.033)),
        _uv_navy_body(translate_mesh(make_chamfered_box(bx0 - (-PANEL_HW), SCR_H, 0.018, 0.0020, 0.0012, segments=1), 0.5 * (-PANEL_HW + bx0), SCR_CY, 0.033)),
        _uv_navy_body(translate_mesh(make_chamfered_box(PANEL_HW - bx1, SCR_H, 0.018, 0.0020, 0.0012, segments=1), 0.5 * (bx1 + PANEL_HW), SCR_CY, 0.033)),
    ]

    # Beveled brushed-stainless viewport clamping flange + 12 perimeter stainless hex bolts
    fl_t = 0.012
    flange = [
        _uv_stainless(translate_mesh(_slim_box(SCR_W + 2.0 * fl_t, fl_t, 0.009, 0.0008), 0.0, by1 + fl_t * 0.5, 0.0435)),
        _uv_stainless(translate_mesh(_slim_box(SCR_W + 2.0 * fl_t, fl_t, 0.009, 0.0008), 0.0, by0 - fl_t * 0.5, 0.0435)),
        _uv_stainless(translate_mesh(_slim_box(fl_t, SCR_H + 2.0 * fl_t, 0.009, 0.0008), bx0 - fl_t * 0.5, SCR_CY, 0.0435)),
        _uv_stainless(translate_mesh(_slim_box(fl_t, SCR_H + 2.0 * fl_t, 0.009, 0.0008), bx1 + fl_t * 0.5, SCR_CY, 0.0435)),
    ]
    hex_prof = [(0.0, 0.0038), (0.0028, 0.0038), (0.0036, 0.0030), (0.0036, 0.0)]
    bolts = []
    # 5 top rail bolts + 5 bottom rail bolts + 1 mid-left + 1 mid-right = 12 stainless hex bolts
    for ux in (-0.156, -0.078, 0.0, 0.078, 0.156):
        bolts.append(_uv_bolt(translate_mesh(make_lathe_solid(hex_prof, radial_segs=6), ux, by1 + fl_t * 0.5, 0.0478)))
        bolts.append(_uv_bolt(translate_mesh(make_lathe_solid(hex_prof, radial_segs=6), ux, by0 - fl_t * 0.5, 0.0478)))
    for sx in (-1.0, 1.0):
        bolts.append(_uv_bolt(translate_mesh(make_lathe_solid(hex_prof, radial_segs=6), sx * (SCR_W * 0.5 + fl_t * 0.5), SCR_CY, 0.0478)))

    # 1:1 isotropic dielectric silkscreen plate on lower apron (centered at y = -0.062)
    strip_u_span = 0.94
    iso_h = max(16, int(round((strip_u_span * 1024 / 0.386) * 0.040)))
    apron_face = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.386, 0.040, 0.0024, 0.0002), 0.0, -0.062, 0.0426),
            -0.193, 0.193, -0.082, -0.042,
        ),
        strip_u_span, iso_h / 1024.0, 0.03, 0.02,
    )

    mesh_chassis = merge_meshes([*feet, cab, *front_rails, *flange, *bolts, apron_face])

    # Co-planar pelagic display & UV-safe beveled glass ([0.65..0.81] x [0.65..0.77])
    pre_screen = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0385), 0.984, 0.968, 0.008, 0.016),
        0.0, SCR_CY, 0.0,
    )
    pre_glass = translate_mesh(
        offset_scale_uv(_normalize_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0420)), 0.16, 0.12, 0.65, 0.65),
        0.0, SCR_CY, 0.0,
    )

    # Twin machined rotary encoders & tactile mode buttons
    k_prof = [(-0.002, 0.0108), (0.003, 0.0108), (0.004, 0.0098), (0.012, 0.0096), (0.0138, 0.0082), (0.0138, 0.0)]
    mesh_knob = merge_meshes([
        _uv_encoder(make_lathe_solid(k_prof, radial_segs=32, knurl_amp=0.00026, knurl_r_range=(2, 3))),
        _uv_biolum_ink(translate_mesh(_slim_box(0.0014, 0.0040, 0.0010, 0.0001), 0.0, 0.0036, 0.0139)),
    ])
    mesh_btn = merge_meshes([
        _uv_dark_btn(_slim_box(0.024, 0.0092, 0.0048, 0.0004)),
        _uv_biolum_ink(translate_mesh(_slim_box(0.012, 0.0014, 0.0010, 0.0001), 0.0, 0.0019, 0.0025)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("plinth", plinth),
        ("knob", mesh_knob),
        ("btn", mesh_btn),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"deep-current/{nm}")

    verify_uv_and_tilt_hygiene(
        "deep-current",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_studio_slate", plinth, False),
            ("mesh_knob_deep_current", mesh_knob, False),
            ("mesh_btn_deep_current", mesh_btn, False),
            ("mesh_deep_current_glass", pre_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_studio_slate", plinth, 1),
        GlbMeshSpec("mesh_knob_deep_current", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_deep_current", mesh_btn, 0),
        GlbMeshSpec("mesh_deep_current_display", pre_screen, 2),
        GlbMeshSpec("mesh_deep_current_glass", pre_glass, 3),
    ]

    ctrl_y = -0.0725
    ctrl_z = 0.0462
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_DeepCurrent", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_DeepCurrent", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_FlowVelocity", 2, (-0.132, ctrl_y, ctrl_z)),
        GlbNodeSpec("Button_CurrentHold", 3, (-0.046, ctrl_y, ctrl_z - 0.001)),
        GlbNodeSpec("Button_CurrentMode", 3, (0.046, ctrl_y, ctrl_z - 0.001)),
        GlbNodeSpec("Knob_DepthStrata", 2, (0.132, ctrl_y, ctrl_z)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "deep-current")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"deep-current instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "deep-current.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] deep-current.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_deep_current()
