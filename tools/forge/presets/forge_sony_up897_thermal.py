"""Standalone CAD forge script for `sony-up897-thermal` — Medical Thermal Sonogram & RTA Printer.

Forges `assets/models/sony-up897-thermal.glb` (360 x 155 x 125 mm clinical off-white & charcoal CNC):
- Clinical off-white medical enclosure with dark charcoal lower bay and chamfered visor hood.
- Upper brow recessed paper-exit slot with machined stainless serrated tear-bar teeth & emerging paper lip.
- Angled glossy thermal readout viewport (282 x 94 mm, exact 3:1 for 1536x512 Rgba16Float) behind UV-safe glass.
- Dedicated emissive green READY / amber PRINT jewel lamps (`mesh_up897_emitter`).
- Lower charcoal apron with 1:1 isotropic dielectric silkscreen (`>= 5.2 mm` margin), 3 rotary pots & 2 pads.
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
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise
from cad_lib.uv_linter import verify_uv_and_tilt_hygiene

PANEL_W = 0.360
PANEL_H = 0.155
PANEL_HW = PANEL_W * 0.5
PANEL_HH = PANEL_H * 0.5
CAB_D = 0.125
SCR_W = 0.234
SCR_H = 0.078
SCR_CY = 0.004
SCR_CUTOUT = (-SCR_W * 0.5, SCR_CY - SCR_H * 0.5, SCR_W * 0.5, SCR_CY + SCR_H * 0.5)
TILT_RAD = -0.10
PIVOT_Y = 0.004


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


def _uv_med_white(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


def _uv_charcoal(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


# Non-emissive auxiliary swatches strictly inside v in [0.905..0.945], outside reserved LED zones
def _uv_steel(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.15, 0.905)


def _uv_paper_lip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.48, 0.905)


def _uv_dark_btn(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.60, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.72, 0.905)


def _uv_knob_mark(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.84, 0.905)


# Emissive READY (green) & PRINT (amber) jewel lamps inside reserved amber_led band u in [0.30..0.44)
def _uv_led_slot(m: MeshData, slot: int) -> MeshData:
    u0 = 0.314 + slot * 0.048
    return _uv_patch(m, 0.036, 0.036, u0, 0.907)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.00035) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _tilt_pos(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
    c, s = math.cos(TILT_RAD), math.sin(TILT_RAD)
    return (lx, PIVOT_Y + c * ly - s * lz, s * ly + c * lz)


def _quat_x(rad: float) -> tuple[float, float, float, float]:
    return (math.sin(rad * 0.5), 0.0, 0.0, math.cos(rad * 0.5))


def _make_tooth_bar(width: float, tooth_count: int, tooth_h: float, depth: float) -> MeshData:
    """Builds a closed outward-CCW serrated stainless tear bar along X."""
    step = width / tooth_count
    parts = [translate_mesh(_slim_box(width, 0.0024, depth, 0.0002), 0.0, 0.0012, 0.0)]
    for i in range(tooth_count):
        tx = -width * 0.5 + (i + 0.5) * step
        hw = step * 0.44
        hd = depth * 0.45
        verts = np.array([
            [tx - hw, 0.0, -hd],
            [tx + hw, 0.0, -hd],
            [tx + hw, 0.0, hd],
            [tx - hw, 0.0, hd],
            [tx, -tooth_h, 0.0],
        ], dtype=np.float32)
        idx = np.array([
            0, 1, 2, 0, 2, 3,  # top base (+Y)
            3, 2, 4,           # front face (+Z/-Y)
            1, 0, 4,           # back face (-Z/-Y)
            0, 3, 4,           # left face
            2, 1, 4,           # right face
        ], dtype=np.uint32)
        uv = np.array([
            [0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0], [0.5, 0.5],
        ], dtype=np.float32)
        from cad_lib.bevel_mesh import compute_weighted_normals_and_tangents
        nrm, tan = compute_weighted_normals_and_tangents(verts, uv, idx)
        parts.append(MeshData(verts, nrm, tan, uv, idx))
    return merge_meshes(parts)


def _assert_no_collider_overlap(meshes: list[GlbMeshSpec], nodes: list[GlbNodeSpec], label: str) -> None:
    prefixes = ("Knob_", "Button_", "Fader_", "Touch_", "Cursor_Rule")
    aabbs: list[tuple[str, np.ndarray, np.ndarray]] = []
    for n in nodes:
        if not n.name.startswith(prefixes):
            continue
        pos = meshes[n.mesh_index].mesh.positions * np.array(n.scale, dtype=np.float32)
        if n.rotation is not None:
            qx, qy, qz, qw = n.rotation
            v = pos
            qvec = np.array([qx, qy, qz], dtype=np.float32)
            t = 2.0 * np.cross(qvec, v)
            pos = v + qw * t + np.cross(qvec, t)
        pos = pos + np.array(n.translation, dtype=np.float32)
        aabbs.append((n.name, pos.min(axis=0) - 0.0042, pos.max(axis=0) + 0.0042))
    for i in range(len(aabbs)):
        na, mina, maxa = aabbs[i]
        for j in range(i + 1, len(aabbs)):
            nb, minb, maxb = aabbs[j]
            if np.all(mina < maxb) and np.all(maxa > minb):
                raise ValueError(f"{label}: 3D collider AABB overlap (4.2mm pad) between {na} and {nb}")


def _bake_up897_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.62 * _value_noise(uu, vv, 10, 220, 16101) + 0.38 * _value_noise(uu, vv, 44, 140, 16103)
    micro = _value_noise(uu, vv, 128, 128, 16107)

    # Top strip [vv < 0.48]: smooth satin medical-charcoal lower control apron
    r = 0.095 + (micro - 0.5) * 0.008
    g = 0.105 + (micro - 0.5) * 0.008
    b = 0.122 + (micro - 0.5) * 0.009
    rough = np.clip(0.58 + (micro - 0.5) * 0.025, 0.54, 0.62)
    metal = np.full_like(uu, 0.16)
    ao = 0.94 + 0.06 * micro

    # Middle left: clinical medical off-white powder-coated CNC shell
    in_white = (vv >= 0.52) & (vv < 0.86) & (uu < 0.48)
    r = np.where(in_white, 0.835 + (micro - 0.5) * 0.020, r)
    g = np.where(in_white, 0.846 + (micro - 0.5) * 0.020, g)
    b = np.where(in_white, 0.822 + (micro - 0.5) * 0.020, b)
    rough = np.where(in_white, np.clip(0.36 + (micro - 0.5) * 0.04, 0.30, 0.42), rough)
    metal = np.where(in_white, 0.08, metal)

    # Middle right: medical charcoal bezel & bay
    in_char = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_char, 0.102 + (streak - 0.5) * 0.014, r)
    g = np.where(in_char, 0.112 + (streak - 0.5) * 0.015, g)
    b = np.where(in_char, 0.128 + (streak - 0.5) * 0.016, b)
    rough = np.where(in_char, np.clip(0.42 + (streak - 0.5) * 0.05, 0.35, 0.49), rough)
    metal = np.where(in_char, 0.28, metal)

    # Safe non-emissive swatch band [0.895..0.955]
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    swatches = [
        (0.14, 0.25, (0.76, 0.79, 0.82), 0.94, 0.20),  # stainless tear-bar & knob collar
        (0.47, 0.58, (0.91, 0.89, 0.83), 0.02, 0.48),  # glossy warm-ivory thermal paper lip
        (0.59, 0.70, (0.14, 0.16, 0.19), 0.16, 0.42),  # charcoal tactile push pad
        (0.71, 0.82, (0.032, 0.034, 0.040), 0.04, 0.88),  # elastomer feet
        (0.83, 0.94, (0.94, 0.97, 0.99), 0.08, 0.32),  # crisp knob index pip
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    # Emissive jewel lamps strictly inside reserved amber_led band [0.30..0.44)
    for u0, u1, (cr, cg, cb) in [
        (0.308, 0.356, (0.14, 0.96, 0.46)),  # READY green jewel lamp
        (0.356, 0.404, (1.00, 0.68, 0.12)),  # PRINT amber jewel lamp
    ]:
        m = in_sw & (uu >= u0) & (uu < u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, 0.04, metal)
        rough = np.where(m, 0.16, rough)

    # 1:1 isotropic dielectric silkscreen strip for lower charcoal apron (340 x 36 mm)
    strip_u_span = 0.94
    strip_w_m = 0.340
    strip_h_m = 0.036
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
            raise ValueError(f"sony-up897-thermal '{text}' violates 5.2 mm H margin")
        if cy_m - th_m * 0.5 + hh < 0.0040 or hh - (cy_m + th_m * 0.5) < 0.0040:
            raise ValueError(f"sony-up897-thermal '{text}' violates 4.0 mm V margin")
        px = ((cx_m + hw) / strip_w_m) * iso_w - tw_px * 0.5 - bb[0]
        py = ((hh - cy_m) / strip_h_m) * iso_h - th_px * 0.5 - bb[1]
        iso_draw.text((px, py), text, fill=fill, font=font)

    # Apron spans y in [-0.075, -0.039] (center y=-0.057). Controls at y=-0.0645 -> knob top ~ -0.0569 (local +0.0001).
    draw_iso("SONY UP-897MD  ·  THERMAL SONOGRAM", -0.032, 0.0102, f_hdr, (218, 224, 232, 255))
    draw_iso("READY", 0.150, 0.0060, f_lbl, (132, 232, 178, 255))
    draw_iso("PRINT", 0.150, -0.0070, f_lbl, (255, 198, 96, 255))
    for label, cx_m, col in [
        ("CONTRAST", -0.132, (226, 232, 238, 255)),
        ("SCROLL", -0.076, (226, 232, 238, 255)),
        ("GAMMA", -0.020, (226, 232, 238, 255)),
        ("FEED", 0.040, (132, 232, 178, 255)),
        ("INVERT", 0.092, (255, 198, 96, 255)),
    ]:
        draw_iso(label, cx_m, 0.0030, f_lbl, col)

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
    h_field = np.where(vv < 0.48, micro * 0.022 * (1.0 - a_ink_full), streak * 0.45 + micro * 0.55)
    nx, ny = _height_to_normal_rg(h_field, 0.40)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.55 * _value_noise(uu, vv, 14, 14, 16121) + 0.45 * _value_noise(uu, vv, 52, 52, 16127)
    base = 0.036 + (n - 0.5) * 0.010
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.96, base * 1.00, base * 1.08, np.clip(0.88 + (n - 0.5) * 0.08, 0.78, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.25), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def forge_sony_up897_thermal() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_up897_atlas(1024)
    bench_ar, bench_nm = _bake_studio_bench(256)
    disp_ar = _utility_png(0.010, 0.012, 0.014, 0.10, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.030, 0.034, 0.040, 0.10, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_up897_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.04, 1.0),
        GlbMaterialSpec("mat_up897_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.10, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_up897_glass", glass_ar, glass_nm, (0.04, 0.045, 0.055, 0.10), 0.0, 0.025, (0.0, 0.0, 0.0), "BLEND"),
    ]

    plinth = offset_scale_uv(
        translate_mesh(make_beveled_box(0.500, 0.020, 0.300, 0.0022, segments=2), 0.0, -0.095, -0.008),
        0.78, 0.78, 0.05, 0.05,
    )
    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.034, 0.008, 0.030, 0.001, 0.0008, segments=1), sx * 0.140, -0.081, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.042, 0.032)
    ]

    # Clinical off-white rear body, side cheeks, and stepped printer hood
    cab_main = _uv_med_white(translate_mesh(make_beveled_box(PANEL_W - 0.012, PANEL_H - 0.014, CAB_D - 0.026, 0.0050, segments=2), 0.0, -0.004, -0.015))
    top_hood = _uv_med_white(translate_mesh(make_beveled_box(PANEL_W, 0.022, CAB_D - 0.014, 0.0042, segments=2), 0.0, PANEL_HH - 0.011, -0.008))
    side_cheeks = [
        _uv_med_white(translate_mesh(make_beveled_box(0.018, PANEL_H - 0.010, CAB_D - 0.006, 0.0038, segments=2), sx * (PANEL_HW - 0.009), -0.002, -0.004))
        for sx in (-1.0, 1.0)
    ]

    # Recessed dark paper-exit slot with stainless serrated tear bar and emerging warm-ivory paper lip
    slot_recess = _uv_charcoal(translate_mesh(make_chamfered_box(0.284, 0.011, 0.024, 0.0012, 0.0008, segments=1), 0.0, 0.066, 0.042))
    tear_bar = _uv_steel(translate_mesh(_make_tooth_bar(0.272, 34, 0.0032, 0.0030), 0.0, 0.0695, 0.0565))
    paper_lip = _uv_paper_lip(
        translate_mesh(rotate_mesh_x(_slim_box(0.264, 0.0016, 0.013, 0.0002), 0.24), 0.0, 0.0625, 0.054)
    )

    # Lower medical-charcoal front fascia apron (holds knobs, buttons & silkscreen)
    bay_backing = _uv_charcoal(translate_mesh(make_chamfered_box(PANEL_W - 0.030, 0.108, 0.028, 0.0020, 0.0012, segments=2), 0.0, 0.012, 0.022))
    apron_base = _uv_charcoal(translate_mesh(make_chamfered_box(PANEL_W - 0.028, 0.038, 0.024, 0.0022, 0.0014, segments=2), 0.0, -0.057, 0.038))
    strip_u_span = 0.94
    iso_h = max(16, int(round((strip_u_span * 1024 / 0.340) * 0.036)))
    apron_face = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.340, 0.036, 0.0022, 0.0002), 0.0, -0.057, 0.0504),
            -0.170, 0.170, -0.075, -0.039,
        ),
        strip_u_span, iso_h / 1024.0, 0.03, 0.02,
    )

    # Angled glossy thermal readout viewport bezel (tilted by TILT_RAD around PIVOT_Y)
    bx0, by0, bx1, by1 = SCR_CUTOUT
    local_bezel = [
        _uv_charcoal(translate_mesh(make_chamfered_box(SCR_W + 0.026, 0.010, 0.016, 0.0016, 0.0010, segments=2), 0.0, by1 + 0.005, 0.040)),
        _uv_charcoal(translate_mesh(make_chamfered_box(SCR_W + 0.026, 0.010, 0.016, 0.0016, 0.0010, segments=2), 0.0, by0 - 0.005, 0.040)),
        _uv_charcoal(translate_mesh(make_chamfered_box(0.013, SCR_H + 0.020, 0.016, 0.0016, 0.0010, segments=2), bx0 - 0.0065, SCR_CY, 0.040)),
        _uv_charcoal(translate_mesh(make_chamfered_box(0.013, SCR_H + 0.020, 0.016, 0.0016, 0.0010, segments=2), bx1 + 0.0065, SCR_CY, 0.040)),
        # Inner steel accent surround
        _uv_steel(translate_mesh(_slim_box(SCR_W + 0.008, 0.0032, 0.0040, 0.0003), 0.0, by1 + 0.0015, 0.0485)),
        _uv_steel(translate_mesh(_slim_box(SCR_W + 0.008, 0.0032, 0.0040, 0.0003), 0.0, by0 - 0.0015, 0.0485)),
        _uv_steel(translate_mesh(_slim_box(0.0032, SCR_H + 0.0064, 0.0040, 0.0003), bx0 - 0.0015, SCR_CY, 0.0485)),
        _uv_steel(translate_mesh(_slim_box(0.0032, SCR_H + 0.0064, 0.0040, 0.0003), bx1 + 0.0015, SCR_CY, 0.0485)),
    ]
    tilted_bezel = translate_mesh(
        rotate_mesh_x(translate_mesh(merge_meshes(local_bezel), 0.0, -PIVOT_Y, 0.0), TILT_RAD),
        0.0, PIVOT_Y, 0.0,
    )

    mesh_chassis = merge_meshes([*feet, cab_main, top_hood, *side_cheeks, slot_recess, tear_bar, paper_lip, bay_backing, apron_base, apron_face, tilted_bezel])

    # Pre-tilt co-planar display and UV-safe glass ([0.65..0.81] x [0.65..0.77])
    pre_screen = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0446), 0.984, 0.968, 0.008, 0.016),
        0.0, SCR_CY - PIVOT_Y, 0.0,
    )
    pre_glass = translate_mesh(
        offset_scale_uv(_normalize_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0478)), 0.16, 0.12, 0.65, 0.65),
        0.0, SCR_CY - PIVOT_Y, 0.0,
    )
    mesh_screen = translate_mesh(rotate_mesh_x(pre_screen, TILT_RAD), 0.0, PIVOT_Y, 0.0)
    mesh_glass = translate_mesh(rotate_mesh_x(pre_glass, TILT_RAD), 0.0, PIVOT_Y, 0.0)

    # Controls: 3 rotary pots + 2 tactile pads on lower charcoal apron
    k_prof = [(-0.0016, 0.0076), (0.0026, 0.0076), (0.0036, 0.0068), (0.0102, 0.0066), (0.0118, 0.0056), (0.0118, 0.0)]
    mesh_knob = merge_meshes([
        _uv_steel(make_lathe_solid(k_prof, radial_segs=32, knurl_amp=0.00020, knurl_r_range=(2, 3))),
        _uv_knob_mark(translate_mesh(_slim_box(0.0013, 0.0030, 0.0009, 0.0001), 0.0, 0.0026, 0.0119)),
    ])
    mesh_btn = _uv_dark_btn(_slim_box(0.022, 0.0092, 0.0044, 0.00035))

    # Dedicated emitter mesh for green READY & amber PRINT jewel lamps (left of READY / PRINT legends)
    led_ready = _uv_led_slot(translate_mesh(make_lathe_solid([(0.0, 0.0028), (0.0018, 0.0026), (0.0026, 0.0012), (0.0026, 0.0)], radial_segs=16), 0.130, -0.0510, 0.0518), 0)
    led_print = _uv_led_slot(translate_mesh(make_lathe_solid([(0.0, 0.0028), (0.0018, 0.0026), (0.0026, 0.0012), (0.0026, 0.0)], radial_segs=16), 0.130, -0.0640, 0.0518), 1)
    mesh_emitter = merge_meshes([led_ready, led_print])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("plinth", plinth),
        ("knob", mesh_knob),
        ("btn", mesh_btn),
        ("emitter", mesh_emitter),
        ("screen", mesh_screen),
        ("glass", mesh_glass),
    ]:
        assert_ccw_outward(m, f"sony-up897-thermal/{nm}")

    verify_uv_and_tilt_hygiene(
        "sony-up897-thermal",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_studio_slate", plinth, False),
            ("mesh_knob_up897", mesh_knob, False),
            ("mesh_btn_up897", mesh_btn, False),
            ("mesh_up897_emitter", mesh_emitter, True),
            ("mesh_up897_glass", mesh_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_studio_slate", plinth, 1),
        GlbMeshSpec("mesh_knob_up897", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_up897", mesh_btn, 0),
        GlbMeshSpec("mesh_up897_emitter", mesh_emitter, 0),
        GlbMeshSpec("mesh_up897_display", mesh_screen, 2),
        GlbMeshSpec("mesh_up897_glass", mesh_glass, 3),
    ]

    ctrl_y = -0.0645
    ctrl_z = 0.0522
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Up897_Emitter", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_SonyUp897", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_SonyUp897", 6, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_Up897Contrast", 2, (-0.132, ctrl_y, ctrl_z)),
        GlbNodeSpec("Knob_Up897Scroll", 2, (-0.076, ctrl_y, ctrl_z)),
        GlbNodeSpec("Knob_Up897Gamma", 2, (-0.020, ctrl_y, ctrl_z)),
        GlbNodeSpec("Button_Up897Feed", 3, (0.040, ctrl_y, ctrl_z - 0.0008)),
        GlbNodeSpec("Button_Up897Invert", 3, (0.092, ctrl_y, ctrl_z - 0.0008)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "sony-up897-thermal")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"sony-up897-thermal instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "sony-up897-thermal.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] sony-up897-thermal.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_sony_up897_thermal()
