"""Standalone CAD forge script for `ndsp-stems` — 4-Stem Real-Time HPSS Energy Separator Bridge.

Forges `assets/models/ndsp-stems.glb` (395 x 165 x 115 mm angled CNC dark-slate aluminum bridge):
- Wide machined dark-slate aluminum bridge enclosure with sculpted angled wing cheeks & visor hood.
- Open-aperture display (`312 x 104 mm`, exact 3:1 matching `1536x512` Rgba16Float) behind UV-safe AR glass.
- 4 color-coded illuminated stem focus/solo pads (`SUB/BASS` cobalt-indigo, `DRUMS` coral-crimson,
  `VOX/HARM` emerald-cyan, `AIR` champagne-gold) paired with 4 machined rotary trim pots.
- Smooth satin lower apron (`micro <= 0.03`, `roughness ~ 0.62`, `metallic ~ 0.24`) with 1:1 isotropic
  dielectric silkscreen (`metallic = 0.03`, `>= 5.2 mm` margin), legends clear of askew knobs.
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

PANEL_W = 0.395
PANEL_H = 0.165
PANEL_HW = PANEL_W * 0.5
PANEL_HH = PANEL_H * 0.5
CAB_D = 0.115
SCR_W = 0.312
SCR_H = 0.104
SCR_CY = 0.017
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


def _uv_slate_body(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


def _uv_pewter_trim(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


# Non-emissive auxiliary swatches strictly inside v in [0.905..0.945], outside reserved LED zones
def _uv_knob_metal(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.15, 0.905)


def _uv_knob_mark(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.48, 0.905)


def _uv_dark_btn(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.60, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.72, 0.905)


def _uv_bolt(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.84, 0.905)


# Emissive stem focus pad indicator bars strictly inside reserved amber_led band u in [0.30..0.44)
def _uv_stem_led(m: MeshData, slot: int) -> MeshData:
    u0 = 0.312 + slot * 0.030
    return _uv_patch(m, 0.022, 0.036, u0, 0.907)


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
        aabbs.append((n.name, pos.min(axis=0) - 0.0025, pos.max(axis=0) + 0.0025))
    for i in range(len(aabbs)):
        na, mina, maxa = aabbs[i]
        for j in range(i + 1, len(aabbs)):
            nb, minb, maxb = aabbs[j]
            if np.all(mina < maxb) and np.all(maxa > minb):
                raise ValueError(f"{label}: 3D collider AABB overlap between {na} and {nb}")


def _bake_stems_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.62 * _value_noise(uu, vv, 12, 260, 15101) + 0.38 * _value_noise(uu, vv, 52, 160, 15103)
    micro = _value_noise(uu, vv, 128, 128, 15107)

    # Top strip [vv < 0.48]: smooth satin dark-slate aluminum apron (roughness ~ 0.62, metallic ~ 0.24)
    r = 0.088 + (micro - 0.5) * 0.008
    g = 0.098 + (micro - 0.5) * 0.008
    b = 0.118 + (micro - 0.5) * 0.009
    rough = np.clip(0.62 + (micro - 0.5) * 0.025, 0.59, 0.65)
    metal = np.full_like(uu, 0.24)
    ao = 0.93 + 0.07 * micro

    # Middle left: dark-slate CNC brushed aluminum body
    in_body = (vv >= 0.52) & (vv < 0.86) & (uu < 0.48)
    r = np.where(in_body, 0.112 + (streak - 0.5) * 0.020, r)
    g = np.where(in_body, 0.126 + (streak - 0.5) * 0.022, g)
    b = np.where(in_body, 0.152 + (streak - 0.5) * 0.024, b)
    rough = np.where(in_body, np.clip(0.32 + (streak - 0.5) * 0.06, 0.24, 0.40), rough)
    metal = np.where(in_body, 0.86, metal)

    # Middle right: machined pewter bezel flange & bridge shoulders
    in_trim = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_trim, 0.48 + (streak - 0.5) * 0.05, r)
    g = np.where(in_trim, 0.51 + (streak - 0.5) * 0.05, g)
    b = np.where(in_trim, 0.56 + (streak - 0.5) * 0.05, b)
    rough = np.where(in_trim, np.clip(0.24 + (streak - 0.5) * 0.05, 0.17, 0.31), rough)
    metal = np.where(in_trim, 0.94, metal)

    # Safe non-emissive swatch band [0.895..0.955]
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    swatches = [
        (0.14, 0.25, (0.56, 0.60, 0.66), 0.94, 0.22),  # machined trim pot cap
        (0.47, 0.58, (0.94, 0.97, 1.00), 0.10, 0.35),  # crisp knob index pip
        (0.59, 0.70, (0.065, 0.072, 0.088), 0.22, 0.42),  # dark solo pad housing
        (0.71, 0.82, (0.030, 0.032, 0.038), 0.04, 0.90),  # elastomer feet
        (0.83, 0.94, (0.76, 0.79, 0.84), 0.96, 0.18),  # stainless hex bolts
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    # Emissive 4-stem pad color swatches inside reserved amber_led band [0.30..0.44)
    stem_led_colors = [
        (0.308, 0.338, (0.28, 0.50, 1.00)),   # SUB/BASS cobalt-indigo
        (0.338, 0.368, (1.00, 0.28, 0.36)),   # DRUMS coral-crimson
        (0.368, 0.398, (0.14, 0.94, 0.74)),   # VOX/HARM emerald-cyan
        (0.398, 0.428, (1.00, 0.84, 0.38)),   # AIR champagne-gold
    ]
    for u0, u1, (cr, cg, cb) in stem_led_colors:
        m = in_sw & (uu >= u0) & (uu < u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, 0.05, metal)
        rough = np.where(m, 0.18, rough)

    # 1:1 isotropic dielectric silkscreen strip for lower apron (370 x 44 mm)
    strip_u_span = 0.94
    strip_w_m = 0.370
    strip_h_m = 0.044
    px_per_m = (strip_u_span * size) / strip_w_m
    iso_w = int(round(strip_u_span * size))
    iso_h = max(16, int(round(px_per_m * strip_h_m)))
    iso_img = Image.new("RGBA", (iso_w, iso_h), (0, 0, 0, 0))
    iso_draw = ImageDraw.Draw(iso_img)
    f_hdr = _load_font(10)
    f_lbl = _load_font(9)

    c_hdr = (210, 224, 240, 255)
    c_sub = (122, 168, 255, 255)
    c_drum = (255, 112, 126, 255)
    c_vox = (74, 240, 200, 255)
    c_air = (255, 220, 128, 255)

    def draw_iso(
        text: str,
        cx_m: float,
        cy_m: float,
        font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
        fill: tuple[int, int, int, int],
    ) -> None:
        bb = font.getbbox(text)
        tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
        tw_m, th_m = tw_px / px_per_m, th_px / px_per_m
        hw, hh = strip_w_m * 0.5, strip_h_m * 0.5
        if cx_m - tw_m * 0.5 + hw < 0.0052 or hw - (cx_m + tw_m * 0.5) < 0.0052:
            raise ValueError(f"ndsp-stems silkscreen '{text}' violates 5.2 mm horizontal margin")
        if cy_m - th_m * 0.5 + hh < 0.0052 or hh - (cy_m + th_m * 0.5) < 0.0052:
            raise ValueError(f"ndsp-stems silkscreen '{text}' violates 5.2 mm vertical margin")
        px = ((cx_m + hw) / strip_w_m) * iso_w - tw_px * 0.5 - bb[0]
        py = ((hh - cy_m) / strip_h_m) * iso_h - th_px * 0.5 - bb[1]
        iso_draw.text((px, py), text, fill=fill, font=font)

    # Apron spans world y in [-0.080, -0.036] (center y = -0.058).
    # Knobs & pads sit at ctrl_y = -0.0685 (cy_m = -0.0105, knob top = -0.0020).
    # Labels sit at cy_m = +0.0046 (6.6 mm clearance above knob tops, clear in askew view).
    draw_iso("NDSP-STEMS  ·  4-STEM HPSS SEPARATOR", 0.0, 0.0144, f_hdr, c_hdr)
    for label, cx_m, col in [
        ("SUB/BASS", -0.128, c_sub),
        ("DRUMS", -0.043, c_drum),
        ("VOX/HARM", 0.043, c_vox),
        ("AIR", 0.128, c_air),
    ]:
        draw_iso(label, cx_m, 0.0048, f_lbl, col)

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
    h_field = np.where(vv < 0.48, micro * 0.025 * (1.0 - a_ink_full), streak * 0.60 + micro * 0.40)
    nx, ny = _height_to_normal_rg(h_field, 0.48)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.55 * _value_noise(uu, vv, 14, 14, 15121) + 0.45 * _value_noise(uu, vv, 52, 52, 15127)
    base = 0.034 + (n - 0.5) * 0.010
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.96, base * 1.00, base * 1.08, np.clip(0.88 + (n - 0.5) * 0.08, 0.78, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.25), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def forge_ndsp_stems() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_stems_atlas(1024)
    bench_ar, bench_nm = _bake_studio_bench(256)
    disp_ar = _utility_png(0.008, 0.014, 0.024, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.035, 0.048, 0.068, 0.12, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_ndsp_stems_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.04, 1.0),
        GlbMaterialSpec("mat_ndsp_stems_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.12, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_ndsp_stems_glass", glass_ar, glass_nm, (0.04, 0.055, 0.075, 0.12), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    plinth = offset_scale_uv(
        translate_mesh(make_beveled_box(0.540, 0.020, 0.300, 0.0022, segments=2), 0.0, -0.1005, -0.010),
        0.78, 0.78, 0.05, 0.05,
    )

    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.036, 0.008, 0.032, 0.001, 0.0008, segments=1), sx * 0.155, -0.0865, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.042, 0.028)
    ]

    bx0, by0, bx1, by1 = SCR_CUTOUT
    # Angled CNC bridge silhouette: deep stepped rear spine, wide desk sled base, and recessed visor brow
    cab = _uv_slate_body(translate_mesh(make_beveled_box(PANEL_W - 0.016, PANEL_H - 0.008, CAB_D - 0.024, 0.0040, segments=2), 0.0, 0.002, -0.012))
    bridge_base = _uv_slate_body(translate_mesh(make_chamfered_box(PANEL_W, 0.032, CAB_D - 0.014, 0.0024, 0.0018, segments=2), 0.0, -PANEL_HH + 0.016, -0.008))
    visor_brow = _uv_pewter_trim(translate_mesh(make_chamfered_box(PANEL_W - 0.008, 0.012, 0.028, 0.0018, 0.0012, segments=2), 0.0, PANEL_HH - 0.006, 0.038))
    wings = [
        _uv_pewter_trim(translate_mesh(make_chamfered_box(0.014, PANEL_H - 0.016, CAB_D - 0.006, 0.0024, 0.0014, segments=2), sx * (PANEL_HW - 0.007), -0.002, -0.006))
        for sx in (-1.0, 1.0)
    ]
    front_rails = [
        _uv_slate_body(translate_mesh(make_chamfered_box(PANEL_W - 0.016, PANEL_HH - by1, 0.018, 0.0020, 0.0010, segments=2), 0.0, 0.5 * (PANEL_HH + by1), 0.038)),
        _uv_slate_body(translate_mesh(make_chamfered_box(PANEL_W - 0.016, by0 - (-PANEL_HH), 0.018, 0.0020, 0.0010, segments=2), 0.0, 0.5 * (by0 - PANEL_HH), 0.038)),
        _uv_slate_body(translate_mesh(make_chamfered_box(bx0 - (-PANEL_HW + 0.008), SCR_H, 0.018, 0.0018, 0.0010, segments=1), 0.5 * (-PANEL_HW + 0.008 + bx0), SCR_CY, 0.038)),
        _uv_slate_body(translate_mesh(make_chamfered_box((PANEL_HW - 0.008) - bx1, SCR_H, 0.018, 0.0018, 0.0010, segments=1), 0.5 * (bx1 + PANEL_HW - 0.008), SCR_CY, 0.038)),
        # Pewter inner bezel frame
        _uv_pewter_trim(translate_mesh(_slim_box(SCR_W + 0.010, 0.0042, 0.0052, 0.00035), 0.0, by1 + 0.0020, 0.0480)),
        _uv_pewter_trim(translate_mesh(_slim_box(SCR_W + 0.010, 0.0042, 0.0052, 0.00035), 0.0, by0 - 0.0020, 0.0480)),
        _uv_pewter_trim(translate_mesh(_slim_box(0.0042, SCR_H + 0.0084, 0.0052, 0.00035), bx0 - 0.0020, SCR_CY, 0.0480)),
        _uv_pewter_trim(translate_mesh(_slim_box(0.0042, SCR_H + 0.0084, 0.0052, 0.00035), bx1 + 0.0020, SCR_CY, 0.0480)),
    ]

    hex_prof = [(0.0, 0.0032), (0.0024, 0.0032), (0.0031, 0.0025), (0.0031, 0.0)]
    bolts = [
        _uv_bolt(translate_mesh(make_lathe_solid(hex_prof, radial_segs=6), sx * (PANEL_HW - 0.022), by, 0.0472))
        for sx in (-1.0, 1.0)
        for by in (-0.056, 0.058)
    ]

    strip_u_span = 0.94
    iso_h = max(16, int(round((strip_u_span * 1024 / 0.370) * 0.044)))
    apron_face = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.370, 0.044, 0.0024, 0.0002), 0.0, -0.058, 0.0474),
            -0.185, 0.185, -0.080, -0.036,
        ),
        strip_u_span, iso_h / 1024.0, 0.03, 0.02,
    )

    mesh_chassis = merge_meshes([*feet, cab, bridge_base, visor_brow, *wings, *front_rails, *bolts, apron_face])

    # Co-planar display & UV-safe glass ([0.65..0.81] x [0.65..0.77])
    pre_screen = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0440), 0.984, 0.968, 0.008, 0.016),
        0.0, SCR_CY, 0.0,
    )
    pre_glass = translate_mesh(
        offset_scale_uv(_normalize_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0474)), 0.16, 0.12, 0.65, 0.65),
        0.0, SCR_CY, 0.0,
    )

    k_prof = [(-0.0018, 0.0084), (0.0026, 0.0084), (0.0036, 0.0076), (0.0108, 0.0074), (0.0124, 0.0062), (0.0124, 0.0)]
    mesh_knob = merge_meshes([
        _uv_knob_metal(make_lathe_solid(k_prof, radial_segs=28, knurl_amp=0.00022, knurl_r_range=(2, 3))),
        _uv_knob_mark(translate_mesh(_slim_box(0.0013, 0.0032, 0.0009, 0.0001), 0.0, 0.0028, 0.0125)),
    ])
    mesh_btn = _uv_dark_btn(_slim_box(0.022, 0.0105, 0.0046, 0.0004))

    # Color-coded illuminated stem focus/solo pad LEDs (dedicated emitter mesh)
    ctrl_y = -0.0685
    ctrl_z = 0.0504
    pair_xs = [-0.128, -0.043, 0.043, 0.128]
    pad_leds = []
    for i, px in enumerate(pair_xs):
        pad_leds.append(
            _uv_stem_led(
                translate_mesh(_slim_box(0.016, 0.0024, 0.0012, 0.0001), px - 0.016, ctrl_y + 0.0028, ctrl_z + 0.0016),
                i,
            )
        )
    mesh_stem_emitter = merge_meshes(pad_leds)

    for nm, m in [
        ("chassis", mesh_chassis),
        ("plinth", plinth),
        ("knob", mesh_knob),
        ("btn", mesh_btn),
        ("emitter", mesh_stem_emitter),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"ndsp-stems/{nm}")

    verify_uv_and_tilt_hygiene(
        "ndsp-stems",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_studio_slate", plinth, False),
            ("mesh_knob_ndsp_stems", mesh_knob, False),
            ("mesh_btn_ndsp_stems", mesh_btn, False),
            ("mesh_stem_emitter", mesh_stem_emitter, True),
            ("mesh_ndsp_stems_glass", pre_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_studio_slate", plinth, 1),
        GlbMeshSpec("mesh_knob_ndsp_stems", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_ndsp_stems", mesh_btn, 0),
        GlbMeshSpec("mesh_stem_emitter", mesh_stem_emitter, 0),
        GlbMeshSpec("mesh_ndsp_stems_display", pre_screen, 2),
        GlbMeshSpec("mesh_ndsp_stems_glass", pre_glass, 3),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stem_Emitter", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_NdspStems", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_NdspStems", 6, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Button_StemSub", 3, (pair_xs[0] - 0.016, ctrl_y, ctrl_z - 0.001)),
        GlbNodeSpec("Knob_StemSub", 2, (pair_xs[0] + 0.016, ctrl_y, ctrl_z)),
        GlbNodeSpec("Button_StemDrums", 3, (pair_xs[1] - 0.016, ctrl_y, ctrl_z - 0.001)),
        GlbNodeSpec("Knob_StemDrums", 2, (pair_xs[1] + 0.016, ctrl_y, ctrl_z)),
        GlbNodeSpec("Button_StemVox", 3, (pair_xs[2] - 0.016, ctrl_y, ctrl_z - 0.001)),
        GlbNodeSpec("Knob_StemVox", 2, (pair_xs[2] + 0.016, ctrl_y, ctrl_z)),
        GlbNodeSpec("Button_StemAir", 3, (pair_xs[3] - 0.016, ctrl_y, ctrl_z - 0.001)),
        GlbNodeSpec("Knob_StemAir", 2, (pair_xs[3] + 0.016, ctrl_y, ctrl_z)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "ndsp-stems")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"ndsp-stems instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "ndsp-stems.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] ndsp-stems.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_ndsp_stems()
