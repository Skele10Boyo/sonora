"""Standalone CAD forge script for Phosphor Scope — Benchtop Domed Borosilicate P31 Dual-Trace + FFT Scope.

Forges `assets/models/phosphor-scope.glb` (315 x 220 x 310 mm brushed cadet-slate metal cabinet):
- Molded matte-charcoal CRT glare hood framing a 4:3 (152 x 114 mm, 1024x768) phosphor screen.
- Slightly domed borosilicate glass lens (`Glass_BorosilicateDome`) with flat central apex cell so
  `primary_front_plane` reports exact (0,0,1) co-planar normal alignment with `Display_PhosphorScope`.
- Chrome side-hinged carry handle spanning cabinet sides & top.
- Right vertical instrument bay with 1:1 isotropic dielectric silkscreen (`>= 5.2 mm` clearance),
  knurled `TIME/DIV`, `VOLTS/DIV`, `TRIG LVL` knobs, `XY/YT+FFT` & `HOLD` buttons, and 3 recessed
  silver BNC jacks (`CH1 L`, `CH2 R`, `EXT TRIG`) with non-emissive white PTFE insulators.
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

CAB_W = 0.315
CAB_H = 0.220
CAB_D = 0.310
SCR_CX = -0.056
SCR_CY = 0.012
SCR_W = 0.152
SCR_H = 0.114  # exact 4:3 matching 1024x768

# Right vertical instrument bay face (1:1 isotropic dielectric silkscreen)
BAY_X0 = 0.044
BAY_X1 = 0.148
BAY_Y0 = -0.098
BAY_Y1 = 0.098
BAY_W = BAY_X1 - BAY_X0  # 104 mm
BAY_H = BAY_Y1 - BAY_Y0  # 196 mm
BAY_CX = 0.5 * (BAY_X0 + BAY_X1)
BAY_CY = 0.5 * (BAY_Y0 + BAY_Y1)
BAY_ISO_W = 244
BAY_ISO_H = int(round((BAY_ISO_W / BAY_W) * BAY_H))  # 460 px -> 1:1 isotropic!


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


def _uv_cadet_slate(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.36, 0.28, 0.30, 0.54)


def _uv_glare_hood(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.26, 0.28, 0.70, 0.54)


# Safe non-emissive auxiliary swatches strictly inside v in [0.905..0.945]
def _uv_ptfe_white(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.15, 0.905)


def _uv_p31_paint(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.48, 0.905)


def _uv_dark_knob(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.60, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.72, 0.905)


def _uv_chrome(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.84, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0003) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _make_domed_borosilicate_lens(width: float, height: float, z_rim: float, dome_h: float = 0.0022) -> MeshData:
    """Odd symmetric 9x7 domed borosilicate glass lens.
    The central cell has slightly larger XY span and strictly flat apex z = z_rim + dome_h so
    `primary_front_plane` resolves exact (0,0,1) co-planar alignment while edges curve smoothly.
    """
    nu, nv = 9, 7
    # Non-uniform coordinates giving center cell width ~1.35x neighbors (symmetric around 0.0)
    xs = np.array([-1.00, -0.76, -0.52, -0.28, -0.115, 0.115, 0.28, 0.52, 0.76, 1.00], dtype=np.float32)
    ys = np.array([-1.00, -0.72, -0.44, -0.155, 0.155, 0.44, 0.72, 1.00], dtype=np.float32)
    hw, hh = width * 0.5, height * 0.5

    pos_l = []
    uv_l = []
    for iy in range(nv + 1):
        yn = float(ys[iy])
        for ix in range(nu + 1):
            xn = float(xs[ix])
            # Flat apex crown inside central cell -> strictly largest triangle with exact normal +Z
            rx = max(abs(xn) - 0.115, 0.0) / (1.0 - 0.115)
            ry = max(abs(yn) - 0.155, 0.0) / (1.0 - 0.155)
            r2 = min(0.55 * rx * rx + 0.45 * ry * ry, 1.0)
            z = z_rim + dome_h * (1.0 - r2)
            pos_l.append([xn * hw, yn * hh, z])
            uv_l.append([0.05 + 0.78 * (0.5 + 0.5 * xn), 0.05 + 0.78 * (0.5 - 0.5 * yn)])

    idx_l = []
    stride = nu + 1
    for iy in range(nv):
        for ix in range(nu):
            a = iy * stride + ix
            b = a + 1
            c = a + stride
            d = c + 1
            idx_l.extend([a, b, d, a, d, c])

    pos = np.array(pos_l, dtype=np.float32)
    uv = np.array(uv_l, dtype=np.float32)
    idx = np.array(idx_l, dtype=np.uint32)
    nrm, tan = compute_weighted_normals_and_tangents(pos, uv, idx)
    return MeshData(pos, nrm, tan, uv, idx)


def _make_flared_hood(cx: float, cy: float, w: float, h: float, z0: float, depth: float, flare: float) -> MeshData:
    """Four-sided molded CRT glare shield hood with strictly outward CCW normals."""
    parts = []
    t = 0.005
    # Top lip angled slightly upward
    top_p = rotate_mesh_x(_slim_box(w + 2.0 * flare + t, t, depth, 0.0005), math.radians(-10.0))
    parts.append(translate_mesh(top_p, cx, cy + h * 0.5 + flare * 0.55, z0 + depth * 0.46))
    # Bottom lip subtle shield
    bot_p = rotate_mesh_x(_slim_box(w + 2.0 * flare + t, t, depth * 0.65, 0.0005), math.radians(8.0))
    parts.append(translate_mesh(bot_p, cx, cy - h * 0.5 - flare * 0.42, z0 + depth * 0.30))
    # Left & Right walls
    for sx in (-1.0, 1.0):
        wall = rotate_mesh_y(_slim_box(t, h + flare * 1.4, depth * 0.90, 0.0005), sx * math.radians(10.0))
        parts.append(translate_mesh(wall, cx + sx * (w * 0.5 + flare * 0.55), cy, z0 + depth * 0.42))
    return merge_meshes(parts)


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


def _bake_scope_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.65 * _value_noise(uu, vv, 10, 260, 4301) + 0.35 * _value_noise(uu, vv, 48, 160, 4303)
    micro = _value_noise(uu, vv, 128, 128, 4307)

    # Default background: brushed cadet-slate metal
    r = 0.145 + (streak - 0.5) * 0.025
    g = 0.180 + (streak - 0.5) * 0.028
    b = 0.215 + (streak - 0.5) * 0.032
    rough = np.clip(0.36 + (streak - 0.5) * 0.08, 0.28, 0.46)
    metal = np.full_like(uu, 0.72)
    ao = 0.90 + 0.10 * micro

    # Right-bay panel area [0.02..0.02+BAY_ISO_W/1024] x [0.02..0.02+BAY_ISO_H/1024] -> dark matte faceplate
    u_bay0 = 0.02
    v_bay0 = 0.02
    u_bay1 = u_bay0 + BAY_ISO_W / size
    v_bay1 = v_bay0 + BAY_ISO_H / size
    in_bay = (uu >= u_bay0) & (uu <= u_bay1) & (vv >= v_bay0) & (vv <= v_bay1)
    r = np.where(in_bay, 0.095 + (micro - 0.5) * 0.012, r)
    g = np.where(in_bay, 0.112 + (micro - 0.5) * 0.014, g)
    b = np.where(in_bay, 0.128 + (micro - 0.5) * 0.016, b)
    rough = np.where(in_bay, 0.58, rough)
    metal = np.where(in_bay, 0.22, metal)

    # Middle-middle: cadet-slate metal cabinet body
    in_cab = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.28) & (uu < 0.68)
    r = np.where(in_cab, 0.165 + (streak - 0.5) * 0.030, r)
    g = np.where(in_cab, 0.206 + (streak - 0.5) * 0.032, g)
    b = np.where(in_cab, 0.242 + (streak - 0.5) * 0.036, b)
    rough = np.where(in_cab, np.clip(0.34 + (streak - 0.5) * 0.08, 0.26, 0.44), rough)
    metal = np.where(in_cab, 0.78, metal)

    # Middle-right: matte charcoal molded CRT glare hood
    in_hood = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.68)
    r = np.where(in_hood, 0.052 + (micro - 0.5) * 0.012, r)
    g = np.where(in_hood, 0.056 + (micro - 0.5) * 0.012, g)
    b = np.where(in_hood, 0.064 + (micro - 0.5) * 0.014, b)
    rough = np.where(in_hood, 0.86, rough)
    metal = np.where(in_hood, 0.05, metal)

    # Safe auxiliary swatch band [0.895..0.955]
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    swatches = [
        (0.14, 0.25, (0.92, 0.92, 0.90), 0.02, 0.44),  # non-emissive white dielectric PTFE insulator
        (0.47, 0.58, (0.20, 0.96, 0.49), 0.18, 0.26),  # P31 emerald indicator paint (non-emissive)
        (0.59, 0.70, (0.09, 0.10, 0.12), 0.50, 0.38),  # dark knurled scope knob body
        (0.71, 0.82, (0.032, 0.035, 0.044), 0.04, 0.90),  # elastomer feet
        (0.83, 0.94, (0.86, 0.89, 0.92), 0.99, 0.12),  # polished chrome handle & BNC shells
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    # 1:1 isotropic dielectric silkscreen canvas for right vertical instrument bay (104 x 196 mm)
    px_per_m = BAY_ISO_W / BAY_W
    iso_img = Image.new("RGBA", (BAY_ISO_W, BAY_ISO_H), (0, 0, 0, 0))
    iso_draw = ImageDraw.Draw(iso_img)
    f_hdr = _load_font(12)
    f_sm = _load_font(9)
    white = (238, 244, 248, 255)
    p31 = (72, 255, 148, 255)
    amber = (255, 198, 92, 255)

    def draw_iso(text: str, wx_m: float, wy_m: float, font: ImageFont.FreeTypeFont | ImageFont.ImageFont, fill: tuple[int, int, int, int]) -> None:
        bb = font.getbbox(text)
        tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
        tw_m, th_m = tw_px / px_per_m, th_px / px_per_m
        if (wx_m - tw_m * 0.5 - BAY_X0 < 0.0052 or BAY_X1 - (wx_m + tw_m * 0.5) < 0.0052
                or wy_m - th_m * 0.5 - BAY_Y0 < 0.0052 or BAY_Y1 - (wy_m + th_m * 0.5) < 0.0052):
            raise ValueError(f"phosphor-scope silkscreen '{text}' violates 5.2 mm bezel clearance")
        tx = ((wx_m - BAY_X0) / BAY_W) * BAY_ISO_W - tw_px * 0.5 - bb[0]
        ty = ((BAY_Y1 - wy_m) / BAY_H) * BAY_ISO_H - th_px * 0.5 - bb[1]
        iso_draw.text((tx, ty), text, fill=fill, font=font)

    # Subtle framing divider line separating BNC input zone at bottom
    y_div = ((BAY_Y1 - (-0.036)) / BAY_H) * BAY_ISO_H
    iso_draw.line([(16, y_div), (BAY_ISO_W - 16, y_div)], fill=(120, 148, 162, 220), width=2)

    draw_iso("P31 DUAL CRO", BAY_CX, 0.086, f_hdr, p31)
    # Row 1: TIME/DIV & VOLTS/DIV knobs at (0.072, 0.052) and (0.122, 0.052)
    draw_iso("TIME/DIV", 0.072, 0.070, f_sm, white)
    draw_iso("VOLT/DIV", 0.122, 0.070, f_sm, white)
    # Row 2: TRIG LEVEL knob at (0.072, 0.002), XY button at (0.122, 0.012), HOLD at (0.122, -0.018)
    draw_iso("TRIG LVL", 0.072, 0.022, f_sm, amber)
    draw_iso("XY / FFT", 0.122, 0.028, f_sm, p31)
    draw_iso("HOLD", 0.122, -0.002, f_sm, white)
    # Bottom BNC jacks row at y = -0.068
    draw_iso("CH1 L", 0.064, -0.048, f_sm, p31)
    draw_iso("CH2 R", 0.096, -0.048, f_sm, p31)
    draw_iso("EXT", 0.128, -0.048, f_sm, amber)
    draw_iso("50 OHM · 1 M", BAY_CX, -0.088, f_sm, white)

    ink_np = np.array(iso_img, dtype=np.float32) / 255.0
    x0_i, y0_i = int(round(u_bay0 * size)), int(round(v_bay0 * size))
    x1_i, y1_i = x0_i + ink_np.shape[1], y0_i + ink_np.shape[0]
    a_ink = ink_np[..., 3]
    r[y0_i:y1_i, x0_i:x1_i] = r[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + ink_np[..., 0] * a_ink
    g[y0_i:y1_i, x0_i:x1_i] = g[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + ink_np[..., 1] * a_ink
    b[y0_i:y1_i, x0_i:x1_i] = b[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + ink_np[..., 2] * a_ink
    metal[y0_i:y1_i, x0_i:x1_i] = metal[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + 0.03 * a_ink
    rough[y0_i:y1_i, x0_i:x1_i] = rough[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + 0.65 * a_ink

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    h_field = np.where(in_bay, micro * 0.18, streak * 0.65 + micro * 0.35)
    nx, ny = _height_to_normal_rg(h_field, 0.52)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.55 * _value_noise(uu, vv, 14, 14, 4321) + 0.45 * _value_noise(uu, vv, 52, 52, 4327)
    base = 0.036 + (n - 0.5) * 0.010
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.94, base * 0.98, base * 1.02, np.clip(0.88 + (n - 0.5) * 0.08, 0.78, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.25), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def forge_phosphor_scope() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_scope_atlas(1024)
    bench_ar, bench_nm = _bake_studio_bench(256)
    disp_ar = _utility_png(0.008, 0.022, 0.012, 0.14, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.018, 0.044, 0.028, 0.12, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_scope_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.04, 1.0),
        GlbMaterialSpec("mat_phosphor_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.14, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_borosilicate_glass", glass_ar, glass_nm, (0.022, 0.046, 0.032, 0.11), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    plinth = offset_scale_uv(
        translate_mesh(make_beveled_box(0.520, 0.020, 0.440, 0.0022, segments=2), 0.0, -0.132, -0.125),
        0.78, 0.78, 0.05, 0.05,
    )

    # Cadet-slate benchtop oscilloscope cabinet (315 x 220 x 310 mm)
    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.038, 0.012, 0.034, 0.001, 0.001, segments=1), sx * 0.126, -0.116, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.036, -0.258)
    ]
    cabinet = _uv_cadet_slate(translate_mesh(make_beveled_box(CAB_W, CAB_H, CAB_D, 0.005, segments=2), 0.0, 0.0, -CAB_D * 0.5))

    # Side ventilation louvers
    louvers = []
    for sx in (-1.0, 1.0):
        for rz in (-0.230, -0.198, -0.166, -0.134, -0.102):
            louvers.append(_uv_glare_hood(translate_mesh(_slim_box(0.004, 0.110, 0.012, 0.0004), sx * (CAB_W * 0.5 + 0.001), 0.008, rz)))

    # Chrome side carry handle (hinged side trunnions + curved tubular bail arcing over cabinet)
    handle_parts = []
    for sx in (-1.0, 1.0):
        handle_parts.append(_uv_dark_knob(translate_mesh(
            rotate_mesh_y(make_lathe_solid([(0.0, 0.016), (0.012, 0.015), (0.014, 0.011), (0.014, 0.0)], radial_segs=18), sx * math.pi * 0.5),
            sx * (CAB_W * 0.5), 0.016, -0.140,
        )))
        # Side chrome struts reaching up
        handle_parts.append(_uv_chrome(translate_mesh(_slim_box(0.009, 0.126, 0.014, 0.0008), sx * (CAB_W * 0.5 + 0.016), 0.072, -0.140)))
    # Top chrome crossbar spanning between side arms
    handle_parts.append(_uv_chrome(translate_mesh(make_beveled_box(CAB_W + 0.042, 0.010, 0.016, 0.0022, segments=2), 0.0, 0.136, -0.140)))
    # Rubber grip sleeve on center of chrome handle
    handle_parts.append(_uv_rubber(translate_mesh(make_beveled_box(0.110, 0.014, 0.020, 0.003, segments=1), 0.0, 0.136, -0.140)))

    # Open-aperture 4-rail front bezel framing CRT cutout on left + right vertical control bay
    bx0, by0, bx1, by1 = SCR_CX - SCR_W * 0.5, SCR_CY - SCR_H * 0.5, SCR_CX + SCR_W * 0.5, SCR_CY + SCR_H * 0.5
    hw_b, hh_b = CAB_W * 0.5 + 0.004, CAB_H * 0.5 + 0.004
    bz_frame = merge_meshes([
        _uv_cadet_slate(translate_mesh(make_chamfered_box(hw_b * 2.0, hh_b - by1, 0.014, 0.002, 0.001, segments=1), 0.0, 0.5 * (hh_b + by1), 0.002)),
        _uv_cadet_slate(translate_mesh(make_chamfered_box(hw_b * 2.0, by0 - (-hh_b), 0.014, 0.002, 0.001, segments=1), 0.0, 0.5 * (by0 - hh_b), 0.002)),
        _uv_cadet_slate(translate_mesh(make_chamfered_box(bx0 - (-hw_b), SCR_H, 0.014, 0.002, 0.001, segments=1), 0.5 * (-hw_b + bx0), SCR_CY, 0.002)),
        _uv_cadet_slate(translate_mesh(make_chamfered_box(hw_b - bx1, SCR_H, 0.014, 0.002, 0.001, segments=1), 0.5 * (bx1 + hw_b), SCR_CY, 0.002)),
    ])
    crt_rim = merge_meshes([
        _uv_glare_hood(translate_mesh(_slim_box(SCR_W + 0.020, 0.012, 0.010, 0.0005), SCR_CX, SCR_CY + SCR_H * 0.5 + 0.006, 0.009)),
        _uv_glare_hood(translate_mesh(_slim_box(SCR_W + 0.020, 0.012, 0.010, 0.0005), SCR_CX, SCR_CY - SCR_H * 0.5 - 0.006, 0.009)),
        _uv_glare_hood(translate_mesh(_slim_box(0.012, SCR_H + 0.024, 0.010, 0.0005), SCR_CX - SCR_W * 0.5 - 0.006, SCR_CY, 0.009)),
        _uv_glare_hood(translate_mesh(_slim_box(0.012, SCR_H + 0.024, 0.010, 0.0005), SCR_CX + SCR_W * 0.5 + 0.006, SCR_CY, 0.009)),
        _uv_glare_hood(_make_flared_hood(SCR_CX, SCR_CY, SCR_W + 0.012, SCR_H + 0.012, 0.010, 0.030, 0.007)),
    ])

    # 1:1 isotropic dielectric silkscreen panel on right vertical instrument bay
    bay_face = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(BAY_W, BAY_H, 0.003, 0.00025), BAY_CX, BAY_CY, 0.0096),
            BAY_X0, BAY_X1, BAY_Y0, BAY_Y1,
        ),
        BAY_ISO_W / 1024.0, BAY_ISO_H / 1024.0, 0.02, 0.02,
    )

    mesh_chassis = merge_meshes([*feet, cabinet, *louvers, *handle_parts, bz_frame, crt_rim, bay_face])

    # 3 recessed silver/chrome BNC jacks (`CH1 L`, `CH2 R`, `EXT TRIG`) with non-emissive white PTFE insulators
    bnc_parts = []
    bnc_shell_prof = [(0.0, 0.0082), (0.004, 0.0082), (0.005, 0.0066), (0.014, 0.0066), (0.014, 0.0054), (0.004, 0.0054)]
    bnc_ptfe_prof = [(0.004, 0.0052), (0.0115, 0.0052), (0.0115, 0.0014), (0.004, 0.0014)]
    bnc_pin_prof = [(0.004, 0.0012), (0.0132, 0.0012), (0.0132, 0.0)]
    for bx in (0.064, 0.096, 0.128):
        bnc_parts.append(_uv_chrome(translate_mesh(make_lathe_solid(bnc_shell_prof, radial_segs=24), bx, -0.068, 0.0095)))
        bnc_parts.append(_uv_ptfe_white(translate_mesh(make_lathe_solid(bnc_ptfe_prof, radial_segs=20), bx, -0.068, 0.0095)))
        bnc_parts.append(_uv_chrome(translate_mesh(make_lathe_solid(bnc_pin_prof, radial_segs=12), bx, -0.068, 0.0095)))
    mesh_bnc_jacks = merge_meshes(bnc_parts)

    # Screen & slightly domed borosilicate glass lens sharing exact XY center
    pre_screen = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0086), 0.984, 0.968, 0.008, 0.016),
        SCR_CX, SCR_CY, 0.0,
    )
    pre_glass = translate_mesh(_make_domed_borosilicate_lens(SCR_W, SCR_H, 0.0108, dome_h=0.0022), SCR_CX, SCR_CY, 0.0)

    k_prof = [(-0.002, 0.0112), (0.003, 0.0112), (0.004, 0.0096), (0.014, 0.0094), (0.0155, 0.0080), (0.0155, 0.0)]
    mesh_knob = merge_meshes([
        _uv_dark_knob(make_lathe_solid(k_prof, radial_segs=32, knurl_amp=0.00028, knurl_r_range=(2, 3))),
        _uv_chrome(translate_mesh(make_lathe_solid([(0.015, 0.0068), (0.0162, 0.0068), (0.0162, 0.0)], radial_segs=24), 0.0, 0.0, 0.0)),
        _uv_p31_paint(translate_mesh(_slim_box(0.0014, 0.0040, 0.0010, 0.0001), 0.0, 0.0035, 0.0164)),
    ])
    mesh_btn = merge_meshes([
        _uv_dark_knob(_slim_box(0.022, 0.0095, 0.0056, 0.0004)),
        _uv_p31_paint(translate_mesh(_slim_box(0.012, 0.0015, 0.0010, 0.0001), 0.0, 0.0020, 0.0030)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("bnc_ptfe_jacks", mesh_bnc_jacks),
        ("plinth", plinth),
        ("knob", mesh_knob),
        ("btn", mesh_btn),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"phosphor-scope/{nm}")

    verify_uv_and_tilt_hygiene(
        "phosphor-scope",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_bnc_ptfe_jacks", mesh_bnc_jacks, False),
            ("mesh_studio_slate", plinth, False),
            ("mesh_knob_scope", mesh_knob, False),
            ("mesh_btn_scope", mesh_btn, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_bnc_ptfe_jacks", mesh_bnc_jacks, 0),
        GlbMeshSpec("mesh_studio_slate", plinth, 1),
        GlbMeshSpec("mesh_knob_scope", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_scope", mesh_btn, 0),
        GlbMeshSpec("mesh_phosphor_display", pre_screen, 2),
        GlbMeshSpec("mesh_borosilicate_glass", pre_glass, 3),
    ]

    ctrl_z = 0.0132
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Bnc_Ptfe_Jacks", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 2, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_PhosphorScope", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_BorosilicateDome", 6, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_ScopeTimeDiv", 3, (0.072, 0.048, ctrl_z)),
        GlbNodeSpec("Knob_ScopeVoltsDiv", 3, (0.122, 0.048, ctrl_z)),
        GlbNodeSpec("Knob_ScopeTrigLevel", 3, (0.072, -0.002, ctrl_z)),
        GlbNodeSpec("Button_ScopeXyMode", 4, (0.122, 0.012, ctrl_z - 0.001)),
        GlbNodeSpec("Button_ScopeTrigHold", 4, (0.122, -0.018, ctrl_z - 0.001)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "phosphor-scope")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"phosphor-scope instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "phosphor-scope.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] phosphor-scope.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_phosphor_scope()
