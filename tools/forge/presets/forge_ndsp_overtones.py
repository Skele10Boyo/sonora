"""Standalone CAD forge script for `ndsp-overtones` — Fundamental f0 & 16-Harmonic Comb Console.

Forges `assets/models/ndsp-overtones.glb` (365 x 160 x 110 mm brushed silver-titanium metrology console):
- Brushed silver-titanium acoustic metrology fascia with dark anodized side ears.
- Optical glass aperture (`260 x 104 mm`, exact 2.5:1 matching `1280x512` Rgba16Float).
- Glowing emerald `F0 PITCH LOCK` jewel indicator (`mesh_f0_lock_emitter`), rotary `HARMONIC CURSOR`
  & `SENSITIVITY` encoders, and tactile mode buttons (`MODE`, `HOLD`).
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

PANEL_W = 0.365
PANEL_H = 0.160
PANEL_HW = PANEL_W * 0.5
PANEL_HH = PANEL_H * 0.5
CAB_D = 0.110
SCR_W = 0.260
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


def _uv_silver_ti(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


def _uv_dark_ear(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


def _uv_knob(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.15, 0.905)


def _uv_emerald_ink(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.48, 0.905)


def _uv_dark_btn(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.60, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.72, 0.905)


def _uv_bolt(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.84, 0.905)


def _uv_f0_emitter(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.036, 0.33, 0.907)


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
        aabbs.append((n.name, pos.min(axis=0) - 0.003, pos.max(axis=0) + 0.003))
    for i in range(len(aabbs)):
        na, mina, maxa = aabbs[i]
        for j in range(i + 1, len(aabbs)):
            nb, minb, maxb = aabbs[j]
            if np.all(mina < maxb) and np.all(maxa > minb):
                raise ValueError(f"{label}: 3D collider AABB overlap between {na} and {nb}")


def _bake_overtones_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.64 * _value_noise(uu, vv, 10, 290, 15301) + 0.36 * _value_noise(uu, vv, 44, 170, 15303)
    micro = _value_noise(uu, vv, 128, 128, 15307)

    # Top strip [vv < 0.48]: smooth matte silver-titanium lower apron
    r = 0.240 + (micro - 0.5) * 0.010
    g = 0.252 + (micro - 0.5) * 0.010
    b = 0.268 + (micro - 0.5) * 0.011
    rough = np.clip(0.62 + (micro - 0.5) * 0.025, 0.59, 0.65)
    metal = np.full_like(uu, 0.24)
    ao = 0.93 + 0.07 * micro

    # Middle left: brushed silver-titanium acoustic metrology fascia
    in_ti = (vv >= 0.52) & (vv < 0.86) & (uu < 0.48)
    r = np.where(in_ti, 0.60 + (streak - 0.5) * 0.045, r)
    g = np.where(in_ti, 0.63 + (streak - 0.5) * 0.045, g)
    b = np.where(in_ti, 0.66 + (streak - 0.5) * 0.048, b)
    rough = np.where(in_ti, np.clip(0.24 + (streak - 0.5) * 0.05, 0.17, 0.31), rough)
    metal = np.where(in_ti, 0.95, metal)

    # Middle right: dark charcoal anodized ears & recessed display trim
    in_dk = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_dk, 0.105 + (micro - 0.5) * 0.014, r)
    g = np.where(in_dk, 0.115 + (micro - 0.5) * 0.014, g)
    b = np.where(in_dk, 0.128 + (micro - 0.5) * 0.015, b)
    rough = np.where(in_dk, np.clip(0.36 + (micro - 0.5) * 0.05, 0.28, 0.44), rough)
    metal = np.where(in_dk, 0.78, metal)

    # Auxiliary swatch band [0.895..0.955]
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    swatches = [
        (0.14, 0.25, (0.72, 0.75, 0.78), 0.96, 0.20),  # brushed silver knob
        (0.47, 0.58, (0.10, 0.82, 0.62), 0.18, 0.30),  # emerald index marker
        (0.59, 0.70, (0.095, 0.108, 0.122), 0.42, 0.38),  # tactile button cap
        (0.71, 0.82, (0.030, 0.032, 0.036), 0.04, 0.90),  # elastomer feet
        (0.83, 0.94, (0.82, 0.85, 0.88), 0.96, 0.16),  # metrology screws
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    # Glowing emerald F0 PITCH LOCK jewel inside reserved amber_led band [0.30..0.44)
    m_led = in_sw & (uu >= 0.31) & (uu < 0.43)
    r = np.where(m_led, 0.10, r)
    g = np.where(m_led, 0.98, g)
    b = np.where(m_led, 0.68, b)
    metal = np.where(m_led, 0.05, metal)
    rough = np.where(m_led, 0.14, rough)

    # 1:1 isotropic dielectric silkscreen strip (336 x 40 mm)
    strip_u_span = 0.94
    strip_w_m = 0.336
    strip_h_m = 0.040
    px_per_m = (strip_u_span * size) / strip_w_m
    iso_w = int(round(strip_u_span * size))
    iso_h = max(16, int(round(px_per_m * strip_h_m)))
    iso_img = Image.new("RGBA", (iso_w, iso_h), (0, 0, 0, 0))
    iso_draw = ImageDraw.Draw(iso_img)
    f_hdr = _load_font(10)
    f_lbl = _load_font(9)

    c_dark = (232, 240, 248, 255)
    c_em = (68, 244, 198, 255)
    c_amb = (255, 196, 78, 255)

    def draw_iso(text: str, cx_m: float, cy_m: float, font: ImageFont.FreeTypeFont | ImageFont.ImageFont, fill: tuple[int, int, int, int]) -> None:
        bb = font.getbbox(text)
        tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
        tw_m, th_m = tw_px / px_per_m, th_px / px_per_m
        hw, hh = strip_w_m * 0.5, strip_h_m * 0.5
        if cx_m - tw_m * 0.5 + hw < 0.0052 or hw - (cx_m + tw_m * 0.5) < 0.0052:
            raise ValueError(f"ndsp-overtones silkscreen '{text}' violates 5.2 mm horizontal margin")
        if cy_m - th_m * 0.5 + hh < 0.0052 or hh - (cy_m + th_m * 0.5) < 0.0052:
            raise ValueError(f"ndsp-overtones silkscreen '{text}' violates 5.2 mm vertical margin")
        px = ((cx_m + hw) / strip_w_m) * iso_w - tw_px * 0.5 - bb[0]
        py = ((hh - cy_m) / strip_h_m) * iso_h - th_px * 0.5 - bb[1]
        iso_draw.text((px, py), text, fill=fill, font=font)

    # Apron spans y in [-0.077, -0.037] (center y = -0.057).
    # Controls sit at ctrl_y = -0.0675 (cy_m = -0.0105, knob top = -0.0010).
    # Labels sit cleanly at cy_m = +0.0044 (5.4 mm clear above knob tops).
    draw_iso("NDSP-OVERTONES  ·  F0 & 16-HARMONIC COMB", 0.0, 0.0126, f_hdr, c_dark)
    draw_iso("HARMONIC CURSOR", -0.106, 0.0044, f_lbl, c_dark)
    draw_iso("MODE", -0.032, 0.0044, f_lbl, c_em)
    draw_iso("HOLD", 0.032, 0.0044, f_lbl, c_amb)
    draw_iso("SENSITIVITY", 0.106, 0.0044, f_lbl, c_dark)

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
    h_field = np.where(vv < 0.48, micro * 0.025 * (1.0 - a_ink_full), streak * 0.62 + micro * 0.38)
    nx, ny = _height_to_normal_rg(h_field, 0.46)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.55 * _value_noise(uu, vv, 14, 14, 15321) + 0.45 * _value_noise(uu, vv, 52, 52, 15327)
    base = 0.038 + (n - 0.5) * 0.010
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.96, base * 1.00, base * 1.05, np.clip(0.88 + (n - 0.5) * 0.08, 0.78, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.25), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def forge_ndsp_overtones() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_overtones_atlas(1024)
    bench_ar, bench_nm = _bake_studio_bench(256)
    disp_ar = _utility_png(0.008, 0.014, 0.018, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.025, 0.036, 0.044, 0.14, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_ndsp_overtones_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.04, 1.0),
        GlbMaterialSpec("mat_ndsp_overtones_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.12, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_ndsp_overtones_glass", glass_ar, glass_nm, (0.03, 0.042, 0.052, 0.14), 0.0, 0.025, (0.0, 0.0, 0.0), "BLEND"),
    ]

    plinth = offset_scale_uv(
        translate_mesh(make_beveled_box(0.520, 0.020, 0.290, 0.0022, segments=2), 0.0, -0.098, -0.010),
        0.78, 0.78, 0.05, 0.05,
    )

    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.032, 0.008, 0.028, 0.001, 0.0008, segments=1), sx * 0.145, -0.084, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.038, 0.026)
    ]

    bx0, by0, bx1, by1 = SCR_CUTOUT
    cab = _uv_silver_ti(translate_mesh(make_beveled_box(PANEL_W - 0.024, PANEL_H, CAB_D - 0.018, 0.0036, segments=2), 0.0, 0.0, -0.012))
    side_ears = [
        _uv_dark_ear(translate_mesh(make_chamfered_box(0.014, PANEL_H - 0.006, CAB_D - 0.008, 0.0022, 0.0012, segments=2), sx * (PANEL_HW - 0.007), 0.0, -0.008))
        for sx in (-1.0, 1.0)
    ]
    front_rails = [
        _uv_silver_ti(translate_mesh(make_chamfered_box(PANEL_W - 0.024, PANEL_HH - by1, 0.018, 0.0022, 0.0012, segments=2), 0.0, 0.5 * (PANEL_HH + by1), 0.038)),
        _uv_silver_ti(translate_mesh(make_chamfered_box(PANEL_W - 0.024, by0 - (-PANEL_HH), 0.018, 0.0022, 0.0012, segments=2), 0.0, 0.5 * (by0 - PANEL_HH), 0.038)),
        _uv_silver_ti(translate_mesh(make_chamfered_box(bx0 - (-PANEL_HW + 0.012), SCR_H, 0.018, 0.0020, 0.0012, segments=1), 0.5 * (-PANEL_HW + 0.012 + bx0), SCR_CY, 0.038)),
        _uv_silver_ti(translate_mesh(make_chamfered_box((PANEL_HW - 0.012) - bx1, SCR_H, 0.018, 0.0020, 0.0012, segments=1), 0.5 * (bx1 + PANEL_HW - 0.012), SCR_CY, 0.038)),
        # Dark optical bezel around viewport
        _uv_dark_ear(translate_mesh(_slim_box(SCR_W + 0.010, 0.0046, 0.0056, 0.00035), 0.0, by1 + 0.0022, 0.0480)),
        _uv_dark_ear(translate_mesh(_slim_box(SCR_W + 0.010, 0.0046, 0.0056, 0.00035), 0.0, by0 - 0.0022, 0.0480)),
        _uv_dark_ear(translate_mesh(_slim_box(0.0046, SCR_H + 0.0092, 0.0056, 0.00035), bx0 - 0.0022, SCR_CY, 0.0480)),
        _uv_dark_ear(translate_mesh(_slim_box(0.0046, SCR_H + 0.0092, 0.0056, 0.00035), bx1 + 0.0022, SCR_CY, 0.0480)),
        # Machined collar ring around emerald F0 PITCH LOCK jewel on left ear
        _uv_dark_ear(translate_mesh(make_lathe_solid([(0.0, 0.004), (0.0062, 0.004), (0.0068, 0.002), (0.0068, 0.0)], radial_segs=16), -0.152, SCR_CY + 0.018, 0.0462)),
    ]

    hex_prof = [(0.0, 0.0028), (0.0022, 0.0028), (0.0028, 0.0022), (0.0028, 0.0)]
    bolts = [
        _uv_bolt(translate_mesh(make_lathe_solid(hex_prof, radial_segs=6), sx * 0.152, by, 0.0472))
        for sx in (-1.0, 1.0)
        for by in (-0.056, 0.058)
    ]

    strip_u_span = 0.94
    iso_h = max(16, int(round((strip_u_span * 1024 / 0.336) * 0.040)))
    apron_face = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.336, 0.040, 0.0024, 0.0002), 0.0, -0.057, 0.0472),
            -0.168, 0.168, -0.077, -0.037,
        ),
        strip_u_span, iso_h / 1024.0, 0.03, 0.02,
    )

    mesh_chassis = merge_meshes([*feet, cab, *side_ears, *front_rails, *bolts, apron_face])

    # Dedicated glowing emerald F0 PITCH LOCK jewel emitter
    mesh_f0_lock_emitter = _uv_f0_emitter(
        translate_mesh(
            make_lathe_solid([(0.0, 0.0046), (0.0042, 0.0046), (0.0046, 0.0032), (0.0046, 0.0)], radial_segs=16),
            -0.152, SCR_CY + 0.018, 0.0470,
        )
    )

    # Co-planar display & UV-safe glass ([0.65..0.81] x [0.65..0.77])
    pre_screen = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0442), 0.984, 0.968, 0.008, 0.016),
        0.0, SCR_CY, 0.0,
    )
    pre_glass = translate_mesh(
        offset_scale_uv(_normalize_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0474)), 0.16, 0.12, 0.65, 0.65),
        0.0, SCR_CY, 0.0,
    )

    k_prof = [(-0.0018, 0.0096), (0.0028, 0.0096), (0.0038, 0.0086), (0.0114, 0.0084), (0.0130, 0.0072), (0.0130, 0.0)]
    mesh_knob = merge_meshes([
        _uv_knob(make_lathe_solid(k_prof, radial_segs=32, knurl_amp=0.00024, knurl_r_range=(2, 3))),
        _uv_emerald_ink(translate_mesh(_slim_box(0.0013, 0.0036, 0.0009, 0.0001), 0.0, 0.0032, 0.0131)),
    ])
    mesh_btn = merge_meshes([
        _uv_dark_btn(_slim_box(0.024, 0.0094, 0.0046, 0.0004)),
        _uv_emerald_ink(translate_mesh(_slim_box(0.012, 0.0014, 0.0010, 0.0001), 0.0, 0.0020, 0.0024)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("plinth", plinth),
        ("knob", mesh_knob),
        ("btn", mesh_btn),
        ("emitter", mesh_f0_lock_emitter),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"ndsp-overtones/{nm}")

    verify_uv_and_tilt_hygiene(
        "ndsp-overtones",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_studio_slate", plinth, False),
            ("mesh_knob_ndsp_overtones", mesh_knob, False),
            ("mesh_btn_ndsp_overtones", mesh_btn, False),
            ("mesh_f0_lock_emitter", mesh_f0_lock_emitter, True),
            ("mesh_ndsp_overtones_glass", pre_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_studio_slate", plinth, 1),
        GlbMeshSpec("mesh_knob_ndsp_overtones", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_ndsp_overtones", mesh_btn, 0),
        GlbMeshSpec("mesh_f0_lock_emitter", mesh_f0_lock_emitter, 0),
        GlbMeshSpec("mesh_ndsp_overtones_display", pre_screen, 2),
        GlbMeshSpec("mesh_ndsp_overtones_glass", pre_glass, 3),
    ]

    ctrl_y = -0.0675
    ctrl_z = 0.0504
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("F0Lock_Emitter", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_NdspOvertones", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_NdspOvertones", 6, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_HarmCursor", 2, (-0.106, ctrl_y, ctrl_z)),
        GlbNodeSpec("Button_HarmMode", 3, (-0.032, ctrl_y, ctrl_z - 0.001)),
        GlbNodeSpec("Button_HarmHold", 3, (0.032, ctrl_y, ctrl_z - 0.001)),
        GlbNodeSpec("Knob_HarmSens", 2, (0.106, ctrl_y, ctrl_z)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "ndsp-overtones")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"ndsp-overtones instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "ndsp-overtones.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] ndsp-overtones.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_ndsp_overtones()
