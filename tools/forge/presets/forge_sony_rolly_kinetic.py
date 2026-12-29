"""Standalone CAD forge script for `sony-rolly-kinetic` — Sony Rolly SEP-10BT Kinetic Stereo Wing & OEL Orrery.

Forges `assets/models/sony-rolly-kinetic.glb` (340 x 175 x 135 mm obsidian & brushed-titanium cradle):
- Sculpted obsidian & brushed-titanium desk cradle holding a pearl-anodized ovoid Sony Rolly studio core.
- Articulated dual opposing acoustic wing hoods (`Wing_Left`, `Wing_Right`) flanking twin translucent glowing
  LED gimbal rings (`mesh_rolly_emitter`).
- Front recessed wide-aspect curved-lip OEL telemetry visor (240 x 80 mm, exact 3:1 matching 1536x512 Rgba16Float)
  tilted identically with its UV-safe AR glass pane.
- Lower dock rail with WING SPAN, SENSITIVITY, RING MODE rotary encoders & CHOREO toggle button.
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

PANEL_W = 0.340
PANEL_H = 0.175
PANEL_HW = PANEL_W * 0.5
CAB_D = 0.135
SCR_W = 0.240
SCR_H = 0.080
SCR_CY = -0.015
TILT_RAD = -0.08
PIVOT_Y = -0.015
CORE_CY = 0.058
CORE_CZ = 0.008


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


def _uv_obsidian(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


def _uv_titanium(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


# Non-emissive auxiliary swatches strictly inside v in [0.905..0.945]
def _uv_pearl(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.15, 0.905)


def _uv_knob_mark(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.48, 0.905)


def _uv_dark_btn(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.60, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.72, 0.905)


def _uv_silver(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.84, 0.905)


# Emissive twin LED gimbal rings strictly inside reserved amber_led band u in [0.30..0.44)
def _uv_ring_led(m: MeshData, side: int) -> MeshData:
    u0 = 0.314 + side * 0.048
    return _uv_patch(m, 0.036, 0.036, u0, 0.907)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0003) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _quat_y(rad: float) -> tuple[float, float, float, float]:
    return (0.0, math.sin(rad * 0.5), 0.0, math.cos(rad * 0.5))


def _make_torus(major_r: float, minor_r: float, seg_major: int = 32, seg_minor: int = 12) -> MeshData:
    """Builds a closed outward-CCW torus ring in the YZ plane (axis along X)."""
    verts = []
    uvs = []
    for i in range(seg_major):
        u = i / seg_major
        th = u * 2.0 * math.pi
        ct, st = math.cos(th), math.sin(th)
        for j in range(seg_minor):
            v = j / seg_minor
            ph = v * 2.0 * math.pi
            cp, sp = math.cos(ph), math.sin(ph)
            rr = major_r + minor_r * cp
            x = minor_r * sp
            y = rr * ct
            z = rr * st
            verts.append([x, y, z])
            uvs.append([u, v])
    idx = []
    for i in range(seg_major):
        ni = (i + 1) % seg_major
        for j in range(seg_minor):
            nj = (j + 1) % seg_minor
            a = i * seg_minor + j
            b = ni * seg_minor + j
            c = ni * seg_minor + nj
            d = i * seg_minor + nj
            idx.extend([a, b, c, a, c, d])
    pos = np.array(verts, dtype=np.float32)
    uv = np.array(uvs, dtype=np.float32)
    indices = np.array(idx, dtype=np.uint32)
    # Verify outward winding via radial dot product from major ring center
    c0, c1, c2 = pos[indices[0]], pos[indices[1]], pos[indices[2]]
    fn = np.cross(c1 - c0, c2 - c0)
    radial = np.array([c0[0], c0[1] - major_r * (c0[1] / max(math.hypot(c0[1], c0[2]), 1e-6)), c0[2] - major_r * (c0[2] / max(math.hypot(c0[1], c0[2]), 1e-6))])
    if float(np.dot(fn, radial)) < 0.0:
        indices = indices.reshape(-1, 3)[:, [0, 2, 1]].reshape(-1)
    nrm, tan = compute_weighted_normals_and_tangents(pos, uv, indices)
    return MeshData(pos, nrm, tan, uv, indices)


def _make_ovoid_core(half_len: float, radius: float, seg_u: int = 36, seg_v: int = 18) -> MeshData:
    """Horizontal pearl-anodized ovoid Sony Rolly body aligned along the X axis."""
    prof = []
    for i in range(seg_v + 1):
        t = (i / seg_v) * math.pi
        z_local = -math.cos(t) * half_len
        r_local = math.sin(t) * radius * (0.94 + 0.06 * math.sin(t) ** 2)
        prof.append((z_local, max(0.0, r_local)))
    m = make_lathe_solid(prof, radial_segs=seg_u)
    return rotate_mesh_y(m, math.pi * 0.5)


def _make_wing_hood(radius: float, thickness: float) -> MeshData:
    """Sculpted cupped acoustic wing hood anchored near local X=0, opening outward along +X."""
    cap = make_lathe_solid(
        [
            (0.0, 0.0),
            (0.001, radius * 0.58),
            (0.005, radius * 0.88),
            (0.011, radius * 0.96),
            (0.016, radius * 0.86),
            (0.016 + thickness, radius * 0.42),
            (0.017 + thickness, 0.0),
        ],
        radial_segs=28,
    )
    return rotate_mesh_y(cap, math.pi * 0.5)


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


def _bake_rolly_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.62 * _value_noise(uu, vv, 10, 240, 16501) + 0.38 * _value_noise(uu, vv, 50, 150, 16503)
    micro = _value_noise(uu, vv, 128, 128, 16507)

    # Top strip [vv < 0.48]: smooth satin obsidian dock apron
    r = 0.056 + (micro - 0.5) * 0.006
    g = 0.062 + (micro - 0.5) * 0.006
    b = 0.074 + (micro - 0.5) * 0.007
    rough = np.clip(0.56 + (micro - 0.5) * 0.022, 0.52, 0.60)
    metal = np.full_like(uu, 0.24)
    ao = 0.94 + 0.06 * micro

    # Middle left: obsidian anodized sculpted cradle
    in_obs = (vv >= 0.52) & (vv < 0.86) & (uu < 0.48)
    r = np.where(in_obs, 0.068 + (streak - 0.5) * 0.015, r)
    g = np.where(in_obs, 0.074 + (streak - 0.5) * 0.016, g)
    b = np.where(in_obs, 0.088 + (streak - 0.5) * 0.018, b)
    rough = np.where(in_obs, np.clip(0.28 + (streak - 0.5) * 0.05, 0.21, 0.35), rough)
    metal = np.where(in_obs, 0.82, metal)

    # Middle right: brushed titanium cradle shoulders & wing rim
    in_ti = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_ti, 0.58 + (streak - 0.5) * 0.05, r)
    g = np.where(in_ti, 0.60 + (streak - 0.5) * 0.05, g)
    b = np.where(in_ti, 0.64 + (streak - 0.5) * 0.05, b)
    rough = np.where(in_ti, np.clip(0.22 + (streak - 0.5) * 0.05, 0.16, 0.29), rough)
    metal = np.where(in_ti, 0.94, metal)

    # Safe non-emissive swatch band [0.895..0.955]
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    swatches = [
        (0.14, 0.25, (0.86, 0.88, 0.90), 0.12, 0.16),  # glossy pearl-anodized Rolly ovoid
        (0.47, 0.58, (0.94, 0.98, 1.00), 0.08, 0.30),  # crisp encoder index pip
        (0.59, 0.70, (0.10, 0.11, 0.14), 0.26, 0.40),  # CHOREO toggle key
        (0.71, 0.82, (0.030, 0.032, 0.038), 0.04, 0.88),  # elastomer feet
        (0.83, 0.94, (0.72, 0.76, 0.82), 0.94, 0.20),  # machined silver collars
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    # Emissive twin LED gimbal rings strictly inside reserved amber_led band [0.30..0.44)
    for u0, u1, (cr, cg, cb) in [
        (0.308, 0.356, (0.18, 0.92, 1.00)),  # left electric-cyan gimbal ring
        (0.356, 0.404, (0.74, 0.88, 1.00)),  # right ice-white-cyan gimbal ring
    ]:
        m = in_sw & (uu >= u0) & (uu < u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, 0.04, metal)
        rough = np.where(m, 0.12, rough)

    # 1:1 isotropic dielectric silkscreen strip for lower dock apron (310 x 30 mm)
    strip_u_span = 0.94
    strip_w_m = 0.310
    strip_h_m = 0.030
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
            raise ValueError(f"sony-rolly-kinetic '{text}' violates 5.2 mm H margin")
        if cy_m - th_m * 0.5 + hh < 0.0038 or hh - (cy_m + th_m * 0.5) < 0.0038:
            raise ValueError(f"sony-rolly-kinetic '{text}' violates 3.8 mm V margin")
        px = ((cx_m + hw) / strip_w_m) * iso_w - tw_px * 0.5 - bb[0]
        py = ((hh - cy_m) / strip_h_m) * iso_h - th_px * 0.5 - bb[1]
        iso_draw.text((px, py), text, fill=fill, font=font)

    draw_iso("SONY ROLLY SEP-10BT  ·  KINETIC OEL", 0.0, 0.0092, f_hdr, (216, 232, 248, 255))
    for label, cx_m, col in [
        ("WING SPAN", -0.105, (148, 238, 255, 255)),
        ("SENS", -0.035, (236, 244, 255, 255)),
        ("RING MODE", 0.035, (176, 212, 255, 255)),
        ("CHOREO", 0.105, (255, 224, 154, 255)),
    ]:
        draw_iso(label, cx_m, 0.0018, f_lbl, col)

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
    h_field = np.where(vv < 0.48, micro * 0.020 * (1.0 - a_ink_full), streak * 0.54 + micro * 0.46)
    nx, ny = _height_to_normal_rg(h_field, 0.42)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.55 * _value_noise(uu, vv, 14, 14, 16521) + 0.45 * _value_noise(uu, vv, 52, 52, 16527)
    base = 0.030 + (n - 0.5) * 0.010
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.96, base * 1.00, base * 1.08, np.clip(0.88 + (n - 0.5) * 0.08, 0.78, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.25), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def forge_sony_rolly_kinetic() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_rolly_atlas(1024)
    bench_ar, bench_nm = _bake_studio_bench(256)
    disp_ar = _utility_png(0.006, 0.008, 0.014, 0.10, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.030, 0.038, 0.052, 0.11, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_rolly_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.04, 1.0),
        GlbMaterialSpec("mat_rolly_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.36, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_rolly_glass", glass_ar, glass_nm, (0.04, 0.05, 0.07, 0.07), 0.0, 0.06, (0.0, 0.0, 0.0), "BLEND"),
    ]

    plinth = offset_scale_uv(
        translate_mesh(make_beveled_box(0.490, 0.020, 0.305, 0.0022, segments=2), 0.0, -0.098, -0.008),
        0.78, 0.78, 0.05, 0.05,
    )
    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.034, 0.008, 0.030, 0.001, 0.0008, segments=1), sx * 0.130, -0.084, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.044, 0.030)
    ]

    # Sculpted obsidian lower cradle base & recessed pedestal (front face at +0.0435, behind apron_face)
    cradle_base = _uv_obsidian(translate_mesh(make_beveled_box(PANEL_W - 0.018, 0.106, CAB_D - 0.024, 0.0065, segments=2), 0.0, -0.027, -0.012))
    cradle_pedestal = _uv_obsidian(translate_mesh(make_beveled_box(PANEL_W, 0.034, CAB_D - 0.018, 0.0050, segments=2), 0.0, -0.068, -0.015))
    apron_backing = _uv_obsidian(translate_mesh(make_chamfered_box(PANEL_W - 0.012, 0.033, 0.010, 0.0016, 0.0010, segments=2), 0.0, -0.068, 0.0435))
    # Low sculpted brushed-titanium saddle cheek bolsters framing the Rolly core
    arm_pillars = [
        _uv_titanium(translate_mesh(make_beveled_box(0.026, 0.036, 0.052, 0.0060, segments=2), sx * 0.106, 0.034, 0.006))
        for sx in (-1.0, 1.0)
    ]
    neck_saddle = _uv_titanium(translate_mesh(make_chamfered_box(0.168, 0.014, 0.058, 0.0036, 0.0020, segments=2), 0.0, 0.030, CORE_CZ))

    # Pearl-anodized ovoid Sony Rolly studio core resting inside upper cradle
    ovoid_core = _uv_pearl(translate_mesh(_make_ovoid_core(0.054, 0.025, seg_u=36, seg_v=18), 0.0, CORE_CY, CORE_CZ))

    # Twin translucent glowing LED gimbal rings
    ring_l = _uv_ring_led(translate_mesh(_make_torus(0.0235, 0.0034, 32, 12), -0.050, CORE_CY, CORE_CZ), 0)
    ring_r = _uv_ring_led(translate_mesh(_make_torus(0.0235, 0.0034, 32, 12), 0.050, CORE_CY, CORE_CZ), 1)
    mesh_emitter = merge_meshes([ring_l, ring_r])

    # Articulated opposing acoustic wing hoods (Wing_Left & Wing_Right reuse mesh_rolly_wing via rotation)
    mesh_wing = merge_meshes([
        _uv_titanium(_make_wing_hood(0.0275, 0.0035)),
        _uv_silver(translate_mesh(_make_torus(0.0242, 0.0014, 24, 8), 0.002, 0.0, 0.0)),
    ])

    # Tilted front wide-aspect OEL telemetry visor bezel
    local_bezel = [
        _uv_obsidian(translate_mesh(make_chamfered_box(SCR_W + 0.022, 0.009, 0.014, 0.0015, 0.0009, segments=2), 0.0, SCR_H * 0.5 + 0.0045, 0.042)),
        _uv_obsidian(translate_mesh(make_chamfered_box(SCR_W + 0.022, 0.009, 0.014, 0.0015, 0.0009, segments=2), 0.0, -SCR_H * 0.5 - 0.0045, 0.042)),
        _uv_obsidian(translate_mesh(make_chamfered_box(0.011, SCR_H + 0.018, 0.014, 0.0015, 0.0009, segments=2), -SCR_W * 0.5 - 0.0055, 0.0, 0.042)),
        _uv_obsidian(translate_mesh(make_chamfered_box(0.011, SCR_H + 0.018, 0.014, 0.0015, 0.0009, segments=2), SCR_W * 0.5 + 0.0055, 0.0, 0.042)),
        _uv_titanium(translate_mesh(_slim_box(SCR_W + 0.008, 0.0028, 0.0038, 0.00025), 0.0, SCR_H * 0.5 + 0.0014, 0.049)),
        _uv_titanium(translate_mesh(_slim_box(SCR_W + 0.008, 0.0028, 0.0038, 0.00025), 0.0, -SCR_H * 0.5 - 0.0014, 0.049)),
    ]
    tilted_bezel = translate_mesh(rotate_mesh_x(merge_meshes(local_bezel), TILT_RAD), 0.0, PIVOT_Y, 0.0)

    # Lower dock apron silkscreen
    strip_u_span = 0.94
    iso_h = max(16, int(round((strip_u_span * 1024 / 0.310) * 0.030)))
    apron_face = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.310, 0.030, 0.0022, 0.0002), 0.0, -0.068, 0.0488),
            -0.155, 0.155, -0.083, -0.053,
        ),
        strip_u_span, iso_h / 1024.0, 0.03, 0.02,
    )

    mesh_chassis = merge_meshes([*feet, cradle_base, cradle_pedestal, apron_backing, *arm_pillars, neck_saddle, ovoid_core, tilted_bezel, apron_face])

    # Pre-tilt co-planar display & UV-safe glass ([0.65..0.81] x [0.65..0.77])
    pre_screen = offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0450), 0.984, 0.968, 0.008, 0.016)
    pre_glass = offset_scale_uv(_normalize_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0482)), 0.16, 0.12, 0.65, 0.65)
    mesh_screen = translate_mesh(rotate_mesh_x(pre_screen, TILT_RAD), 0.0, PIVOT_Y, 0.0)
    mesh_glass = translate_mesh(rotate_mesh_x(pre_glass, TILT_RAD), 0.0, PIVOT_Y, 0.0)

    k_prof = [(-0.0016, 0.0076), (0.0024, 0.0076), (0.0034, 0.0068), (0.0098, 0.0066), (0.0112, 0.0056), (0.0112, 0.0)]
    mesh_knob = merge_meshes([
        _uv_silver(make_lathe_solid(k_prof, radial_segs=32, knurl_amp=0.00020, knurl_r_range=(2, 3))),
        _uv_knob_mark(translate_mesh(_slim_box(0.0013, 0.0028, 0.0009, 0.0001), 0.0, 0.0024, 0.0113)),
    ])
    mesh_btn = _uv_dark_btn(_slim_box(0.022, 0.0084, 0.0052, 0.00035))

    for nm, m in [
        ("chassis", mesh_chassis),
        ("plinth", plinth),
        ("wing", mesh_wing),
        ("emitter", mesh_emitter),
        ("knob", mesh_knob),
        ("btn", mesh_btn),
        ("screen", mesh_screen),
        ("glass", mesh_glass),
    ]:
        assert_ccw_outward(m, f"sony-rolly-kinetic/{nm}")

    verify_uv_and_tilt_hygiene(
        "sony-rolly-kinetic",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_studio_slate", plinth, False),
            ("mesh_rolly_wing", mesh_wing, False),
            ("mesh_rolly_emitter", mesh_emitter, True),
            ("mesh_knob_rolly", mesh_knob, False),
            ("mesh_btn_rolly", mesh_btn, False),
            ("mesh_rolly_glass", mesh_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_studio_slate", plinth, 1),
        GlbMeshSpec("mesh_rolly_wing", mesh_wing, 0),
        GlbMeshSpec("mesh_rolly_emitter", mesh_emitter, 0),
        GlbMeshSpec("mesh_knob_rolly", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_rolly", mesh_btn, 0),
        GlbMeshSpec("mesh_rolly_display", mesh_screen, 2),
        GlbMeshSpec("mesh_rolly_glass", mesh_glass, 3),
    ]

    ctrl_y = -0.0755
    ctrl_z = 0.0512
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Rolly_Emitter", 3, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Wing_Left", 2, (-0.055, CORE_CY, CORE_CZ), rotation=_quat_y(math.pi)),
        GlbNodeSpec("Wing_Right", 2, (0.055, CORE_CY, CORE_CZ)),
        GlbNodeSpec("Display_SonyRolly", 6, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_SonyRolly", 7, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_RollyWingSpan", 4, (-0.105, ctrl_y, ctrl_z)),
        GlbNodeSpec("Knob_RollySens", 4, (-0.035, ctrl_y, ctrl_z)),
        GlbNodeSpec("Knob_RollyRingMode", 4, (0.035, ctrl_y, ctrl_z)),
        GlbNodeSpec("Button_RollyChoreo", 5, (0.105, ctrl_y, ctrl_z - 0.0004)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "sony-rolly-kinetic")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"sony-rolly-kinetic instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "sony-rolly-kinetic.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] sony-rolly-kinetic.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_sony_rolly_kinetic()
