"""Standalone CAD forge script for Bifrost — Dual-Wing Opposing L/R Prismatic Crystal-Spine Bridge.

Forges `assets/models/bifrost.glb` (430 x 155 x 110 mm brushed titanium base + canted dark-glass wings):
- Left & right canted dark-glass wings (+/- 11 deg Y, -10 deg X) mapping bilateral 1536x512 display texture.
- Physical 3D beveled refractive quartz crystal spine `Central_Prism` (`sculpture_emitter` path in pbr.wgsl).
- 1:1 isotropic dielectric silkscreen strip on brushed titanium base (>= 5.2 mm clearance).
- Controls: `Knob_BifrostDispersion`, `Button_BifrostHold`, `Button_BifrostSpread`, `Knob_BifrostSpine`.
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

BASE_W = 0.430
BASE_H = 0.028
BASE_D = 0.110
WING_W = 0.184
WING_H = 0.116
WING_D = 0.016
WING_PIVOT_X = 0.106
WING_PIVOT_Y = 0.068
WING_PIVOT_Z = -0.002
TILT_X = math.radians(-10.0)
CANT_Y = math.radians(11.0)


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


def _uv_titanium(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


def _uv_dark_frame(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


# Safe non-emissive auxiliary swatches strictly inside v in [0.905..0.945]
def _uv_knurl_ti(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.15, 0.905)


def _uv_cyan_pip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.48, 0.905)


def _uv_dark_btn(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.60, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.72, 0.905)


def _uv_brass_collar(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.84, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0003) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _quat_mul(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> tuple[float, float, float, float]:
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    )


def _quat_y(rad: float) -> tuple[float, float, float, float]:
    return (0.0, math.sin(rad * 0.5), 0.0, math.cos(rad * 0.5))


def _quat_x(rad: float) -> tuple[float, float, float, float]:
    return (math.sin(rad * 0.5), 0.0, 0.0, math.cos(rad * 0.5))


def _make_faceted_prism_column(width: float, height: float, depth: float) -> MeshData:
    """Octagonal beveled refractive quartz crystal spine along Y with uv.y=0 base -> uv.y=1 apex."""
    hw, hd, hh = width * 0.5, depth * 0.5, height * 0.5
    # 8-point elongated diamond/chamfered crystal cross-section (CCW viewed from +Y)
    ring_pts = [
        (0.0, hd),
        (hw * 0.72, hd * 0.55),
        (hw, 0.0),
        (hw * 0.72, -hd * 0.55),
        (0.0, -hd),
        (-hw * 0.72, -hd * 0.55),
        (-hw, 0.0),
        (-hw * 0.72, hd * 0.55),
    ]
    n_p = len(ring_pts)
    y_levels = [
        (-hh, 0.76, 0.04),
        (-hh + 0.010, 1.00, 0.11),
        (-hh * 0.35, 1.00, 0.34),
        (hh * 0.35, 1.00, 0.62),
        (hh - 0.010, 1.00, 0.82),
        (hh, 0.62, 0.85),
    ]
    pos_l, uv_l, idx_l = [], [], []
    # Unwelded flat facets for crisp crystalline refraction highlights
    for li in range(len(y_levels) - 1):
        y0, s0, v0 = y_levels[li]
        y1, s1, v1 = y_levels[li + 1]
        for ip in range(n_p):
            ip_n = (ip + 1) % n_p
            x0, z0 = ring_pts[ip]
            x1, z1 = ring_pts[ip_n]
            p00 = [x0 * s0, y0, z0 * s0]
            p10 = [x1 * s0, y0, z1 * s0]
            p11 = [x1 * s1, y1, z1 * s1]
            p01 = [x0 * s1, y1, z0 * s1]
            u0 = 0.05 + 0.90 * (ip / n_p)
            u1 = 0.05 + 0.90 * ((ip + 1) / n_p)
            base = len(pos_l)
            pos_l.extend([p00, p10, p11, p01])
            uv_l.extend([[u0, v0], [u1, v0], [u1, v1], [u0, v1]])
            # Check outward orientation against radial center vector
            mid = np.array([(x0 + x1) * 0.5, 0.0, (z0 + z1) * 0.5])
            fn = np.cross(np.array(p10) - np.array(p00), np.array(p11) - np.array(p00))
            if np.dot(fn, mid) >= 0.0:
                idx_l.extend([base, base + 1, base + 2, base, base + 2, base + 3])
            else:
                idx_l.extend([base, base + 2, base + 1, base, base + 3, base + 2])

    # Top and bottom caps
    for y_val, sc_v, v_tex, out_y in ((hh, 0.62, 0.85, 1.0), (-hh, 0.76, 0.04, -1.0)):
        c_idx = len(pos_l)
        pos_l.append([0.0, y_val, 0.0])
        uv_l.append([0.5, v_tex])
        for ip in range(n_p):
            x, z = ring_pts[ip]
            pos_l.append([x * sc_v, y_val, z * sc_v])
            uv_l.append([0.5 + x * 0.2, v_tex])
        for ip in range(n_p):
            a = c_idx + 1 + ip
            b = c_idx + 1 + ((ip + 1) % n_p)
            pa, pb, pc = np.array(pos_l[c_idx]), np.array(pos_l[a]), np.array(pos_l[b])
            if np.cross(pb - pa, pc - pa)[1] * out_y >= 0.0:
                idx_l.extend([c_idx, a, b])
            else:
                idx_l.extend([c_idx, b, a])

    pos = np.array(pos_l, dtype=np.float32)
    uv = np.array(uv_l, dtype=np.float32)
    idx = np.array(idx_l, dtype=np.uint32)
    nrm, tan = compute_weighted_normals_and_tangents(pos, uv, idx)
    return MeshData(pos, nrm, tan, uv, idx)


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


def _bake_bifrost_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.65 * _value_noise(uu, vv, 10, 280, 2301) + 0.35 * _value_noise(uu, vv, 44, 160, 2303)
    micro = _value_noise(uu, vv, 128, 128, 2307)

    # Top strip: satin dark-titanium apron base (crisp contrast for dielectric white/gold legends)
    r = 0.145 + (streak - 0.5) * 0.025
    g = 0.156 + (streak - 0.5) * 0.025
    b = 0.175 + (streak - 0.5) * 0.028
    rough = np.clip(0.38 + (streak - 0.5) * 0.08, 0.30, 0.46)
    metal = np.full_like(uu, 0.58)
    ao = 0.90 + 0.10 * micro

    # Middle left: dark anodized wing frame
    in_fr = (vv >= 0.52) & (vv < 0.86) & (uu < 0.48)
    r = np.where(in_fr, 0.055 + (micro - 0.5) * 0.014, r)
    g = np.where(in_fr, 0.060 + (micro - 0.5) * 0.014, g)
    b = np.where(in_fr, 0.074 + (micro - 0.5) * 0.016, b)
    rough = np.where(in_fr, np.clip(0.30 + (micro - 0.5) * 0.06, 0.22, 0.38), rough)
    metal = np.where(in_fr, 0.80, metal)

    # Middle right: machined brushed titanium plinth base
    in_ti = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_ti, 0.58 + (streak - 0.5) * 0.07, r)
    g = np.where(in_ti, 0.60 + (streak - 0.5) * 0.07, g)
    b = np.where(in_ti, 0.64 + (streak - 0.5) * 0.07, b)
    rough = np.where(in_ti, np.clip(0.22 + (streak - 0.5) * 0.07, 0.14, 0.30), rough)
    metal = np.where(in_ti, 0.97, metal)

    # Safe auxiliary swatch band [0.895..0.955]
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    swatches = [
        (0.14, 0.25, (0.68, 0.72, 0.76), 0.97, 0.18),  # knurled titanium
        (0.47, 0.58, (0.28, 0.90, 0.92), 0.24, 0.24),  # prismatic cyan pip
        (0.59, 0.70, (0.10, 0.11, 0.14), 0.55, 0.36),  # dark anodized switch
        (0.71, 0.82, (0.032, 0.035, 0.044), 0.04, 0.90),  # elastomer feet
        (0.83, 0.94, (0.86, 0.68, 0.32), 0.94, 0.22),  # warm brass index collar
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    # 1:1 isotropic dielectric silkscreen strip (416 x 24 mm front titanium base face)
    strip_u_span = 0.94
    strip_w_m = 0.416
    strip_h_m = 0.024
    px_per_m = (strip_u_span * size) / strip_w_m
    iso_w = int(round(strip_u_span * size))
    iso_h = max(16, int(round(px_per_m * strip_h_m)))
    iso_img = Image.new("RGBA", (iso_w, iso_h), (0, 0, 0, 0))
    iso_draw = ImageDraw.Draw(iso_img)
    f_lbl = _load_font(11)
    f_hdr = _load_font(10)
    white = (242, 246, 252, 255)
    cyan = (108, 238, 236, 255)
    gold = (255, 212, 128, 255)

    def draw_iso(text: str, cx_m: float, font: ImageFont.FreeTypeFont | ImageFont.ImageFont, fill: tuple[int, int, int, int]) -> None:
        bb = font.getbbox(text)
        tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
        tw_m, th_m = tw_px / px_per_m, th_px / px_per_m
        hw, hh = strip_w_m * 0.5, strip_h_m * 0.5
        if cx_m - tw_m * 0.5 + hw < 0.0052 or hw - (cx_m + tw_m * 0.5) < 0.0052:
            raise ValueError(f"bifrost silkscreen '{text}' violates 5.2 mm horizontal margin")
        if hh - th_m * 0.5 < 0.0050:
            raise ValueError(f"bifrost silkscreen '{text}' violates 5.0 mm vertical margin")
        px = ((cx_m + hw) / strip_w_m) * iso_w - tw_px * 0.5 - bb[0]
        py = iso_h * 0.5 - th_px * 0.5 - bb[1]
        iso_draw.text((px, py), text, fill=fill, font=font)

    # Clear of knobs at -0.136, +0.136 (r=0.010) and buttons at -0.058, +0.058 (hw=0.012)
    draw_iso("DISP", -0.175, f_lbl, white)
    draw_iso("HOLD", -0.098, f_lbl, cyan)
    draw_iso("BIFROST", 0.0, f_hdr, gold)
    draw_iso("SPREAD", 0.097, f_lbl, cyan)
    draw_iso("SPINE", 0.176, f_lbl, white)

    ink_np = np.array(iso_img, dtype=np.float32) / 255.0
    x0_i, y0_i = int(round(0.03 * size)), int(round(0.02 * size))
    x1_i, y1_i = x0_i + ink_np.shape[1], y0_i + ink_np.shape[0]
    a_ink = ink_np[..., 3]
    r[y0_i:y1_i, x0_i:x1_i] = r[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + ink_np[..., 0] * a_ink
    g[y0_i:y1_i, x0_i:x1_i] = g[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + ink_np[..., 1] * a_ink
    b[y0_i:y1_i, x0_i:x1_i] = b[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + ink_np[..., 2] * a_ink
    metal[y0_i:y1_i, x0_i:x1_i] = metal[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + 0.03 * a_ink
    rough[y0_i:y1_i, x0_i:x1_i] = rough[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + 0.65 * a_ink

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    nx, ny = _height_to_normal_rg(streak * 0.65 + micro * 0.35, 0.58)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.55 * _value_noise(uu, vv, 14, 14, 2321) + 0.45 * _value_noise(uu, vv, 52, 52, 2327)
    base = 0.036 + (n - 0.5) * 0.010
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.94, base * 0.96, base * 1.04, np.clip(0.88 + (n - 0.5) * 0.08, 0.78, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.25), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def forge_bifrost() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_bifrost_atlas(1024)
    bench_ar, bench_nm = _bake_studio_bench(256)
    disp_ar = _utility_png(0.012, 0.014, 0.024, 0.10, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.024, 0.026, 0.042, 0.11, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    prism_ar = _utility_png(0.90, 0.96, 1.00, 0.08, 16)
    prism_nm = _utility_png(0.5, 0.5, 0.92, 0.98, 16)

    materials = [
        GlbMaterialSpec("mat_bifrost_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.04, 1.0),
        GlbMaterialSpec("mat_bifrost_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.10, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_bifrost_glass", glass_ar, glass_nm, (0.028, 0.030, 0.048, 0.10), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
        GlbMaterialSpec("mat_central_prism_sculpture_emitter", prism_ar, prism_nm, (1.0, 1.0, 1.0, 1.0), 0.1, 0.10, (1.0, 1.0, 1.0)),
    ]

    plinth = offset_scale_uv(
        translate_mesh(make_beveled_box(0.580, 0.020, 0.280, 0.0022, segments=2), 0.0, -0.024, -0.006),
        0.78, 0.78, 0.05, 0.05,
    )

    # Brushed titanium base (430 x 28 x 110 mm) sitting on plinth top (y = -0.014)
    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.034, 0.006, 0.024, 0.001, 0.0008, segments=1), sx * 0.180, -0.011, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.034, 0.036)
    ]
    base_slab = _uv_titanium(translate_mesh(make_chamfered_box(BASE_W, BASE_H, BASE_D, 0.003, 0.0014, segments=2), 0.0, 0.006, 0.0))

    # 1:1 isotropic dielectric silkscreen face strip across front of titanium base
    strip_u_span = 0.94
    iso_h = max(16, int(round((strip_u_span * 1024 / 0.416) * 0.024)))
    front_strip = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.416, 0.024, 0.0024, 0.0002), 0.0, 0.006, BASE_D * 0.5 + 0.0006),
            -0.208, 0.208, -0.006, 0.018,
        ),
        strip_u_span, iso_h / 1024.0, 0.03, 0.02,
    )

    # Rear spine collar pedestal & upper bridge cap behind Central_Prism
    prism_base = _uv_dark_frame(translate_mesh(make_chamfered_box(0.034, 0.014, 0.038, 0.002, 0.0008, segments=2), 0.0, 0.025, 0.000))
    prism_crown = _uv_brass_collar(translate_mesh(make_chamfered_box(0.030, 0.008, 0.030, 0.0015, 0.0006, segments=2), 0.0, 0.146, -0.004))
    spine_pillar = _uv_dark_frame(translate_mesh(make_beveled_box(0.022, 0.126, 0.014, 0.0015, segments=1), 0.0, 0.084, -0.022))

    # Canted wing housings (+/- 11 deg Y, -10 deg X)
    def build_wing_housing(sign_x: float) -> MeshData:
        parts = [
            _uv_dark_frame(translate_mesh(make_chamfered_box(WING_W + 0.016, WING_H + 0.016, WING_D, 0.0024, 0.0012, segments=2), 0.0, 0.0, -0.004)),
            _uv_titanium(translate_mesh(_slim_box(WING_W + 0.018, 0.006, 0.008, 0.0004), 0.0, WING_H * 0.5 + 0.006, 0.005)),
            _uv_titanium(translate_mesh(_slim_box(WING_W + 0.018, 0.006, 0.008, 0.0004), 0.0, -WING_H * 0.5 - 0.006, 0.005)),
            _uv_dark_frame(translate_mesh(_slim_box(0.006, WING_H + 0.012, 0.008, 0.0004), -WING_W * 0.5 - 0.006, 0.0, 0.005)),
            _uv_dark_frame(translate_mesh(_slim_box(0.006, WING_H + 0.012, 0.008, 0.0004), WING_W * 0.5 + 0.006, 0.0, 0.005)),
            # Lower titanium strut anchoring wing into base slab
            _uv_titanium(translate_mesh(_slim_box(0.028, 0.022, 0.018, 0.0006), -sign_x * 0.044, -WING_H * 0.5 - 0.014, -0.006)),
        ]
        m = merge_meshes(parts)
        m = rotate_mesh_x(m, TILT_X)
        m = rotate_mesh_y(m, -sign_x * CANT_Y)
        return translate_mesh(m, sign_x * WING_PIVOT_X, WING_PIVOT_Y, WING_PIVOT_Z)

    mesh_chassis = merge_meshes([*feet, base_slab, front_strip, prism_base, prism_crown, spine_pillar, build_wing_housing(-1.0), build_wing_housing(1.0)])

    # Co-planar Left & Right Wing display quads (first Display_*/Glass_* pair are LeftWing)
    left_scr = offset_scale_uv(make_display_quad(WING_W, WING_H, 0.0046), 0.482, 0.968, 0.006, 0.016)
    left_gls = offset_scale_uv(make_display_quad(WING_W, WING_H, 0.0072), 0.78, 0.78, 0.05, 0.05)
    right_scr = offset_scale_uv(make_display_quad(WING_W, WING_H, 0.0046), 0.482, 0.968, 0.512, 0.016)
    right_gls = offset_scale_uv(make_display_quad(WING_W, WING_H, 0.0072), 0.78, 0.78, 0.05, 0.05)

    # Physical 3D beveled refractive quartz crystal spine (`Central_Prism`)
    mesh_prism = _make_faceted_prism_column(0.020, 0.130, 0.024)

    k_prof = [(-0.002, 0.0098), (0.003, 0.0098), (0.004, 0.0088), (0.011, 0.0086), (0.0125, 0.0076), (0.0125, 0.0)]
    mesh_knob = merge_meshes([
        _uv_knurl_ti(make_lathe_solid(k_prof, radial_segs=32, knurl_amp=0.00024, knurl_r_range=(2, 3))),
        _uv_brass_collar(translate_mesh(_slim_box(0.0014, 0.0038, 0.0010, 0.0001), 0.0, 0.0032, 0.0126)),
    ])
    mesh_btn = merge_meshes([
        _uv_dark_btn(_slim_box(0.024, 0.0090, 0.0046, 0.0004)),
        _uv_cyan_pip(translate_mesh(_slim_box(0.012, 0.0013, 0.0010, 0.0001), 0.0, 0.0018, 0.0024)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("plinth", plinth),
        ("prism", mesh_prism),
        ("knob", mesh_knob),
        ("btn", mesh_btn),
        ("left_scr", left_scr),
        ("left_gls", left_gls),
        ("right_scr", right_scr),
        ("right_gls", right_gls),
    ]:
        assert_ccw_outward(m, f"bifrost/{nm}")

    verify_uv_and_tilt_hygiene(
        "bifrost",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_studio_slate", plinth, False),
            ("mesh_knob_bifrost", mesh_knob, False),
            ("mesh_btn_bifrost", mesh_btn, False),
            ("mesh_central_prism", mesh_prism, True),
        ],
        atlas_size=1024,
        pre_tilt_screen=left_scr,
        pre_tilt_glass=left_gls,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_studio_slate", plinth, 1),
        GlbMeshSpec("mesh_knob_bifrost", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_bifrost", mesh_btn, 0),
        GlbMeshSpec("mesh_central_prism", mesh_prism, 4),
        GlbMeshSpec("mesh_left_display", left_scr, 2),
        GlbMeshSpec("mesh_left_glass", left_gls, 3),
        GlbMeshSpec("mesh_right_display", right_scr, 2),
        GlbMeshSpec("mesh_right_glass", right_gls, 3),
    ]

    q_left = _quat_mul(_quat_y(CANT_Y), _quat_x(TILT_X))
    q_right = _quat_mul(_quat_y(-CANT_Y), _quat_x(TILT_X))
    ctrl_z = BASE_D * 0.5 + 0.0040
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Central_Prism", 4, (0.0, 0.088, 0.002)),
        GlbNodeSpec("Display_LeftWing", 5, (-WING_PIVOT_X, WING_PIVOT_Y, WING_PIVOT_Z), rotation=q_left),
        GlbNodeSpec("Glass_LeftWing", 6, (-WING_PIVOT_X, WING_PIVOT_Y, WING_PIVOT_Z), rotation=q_left),
        GlbNodeSpec("Display_RightWing", 7, (WING_PIVOT_X, WING_PIVOT_Y, WING_PIVOT_Z), rotation=q_right),
        GlbNodeSpec("Glass_RightWing", 8, (WING_PIVOT_X, WING_PIVOT_Y, WING_PIVOT_Z), rotation=q_right),
        GlbNodeSpec("Knob_BifrostDispersion", 2, (-0.136, 0.006, ctrl_z)),
        GlbNodeSpec("Button_BifrostHold", 3, (-0.058, 0.006, ctrl_z - 0.001)),
        GlbNodeSpec("Button_BifrostSpread", 3, (0.058, 0.006, ctrl_z - 0.001)),
        GlbNodeSpec("Knob_BifrostSpine", 2, (0.136, 0.006, ctrl_z)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "bifrost")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"bifrost instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "bifrost.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] bifrost.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_bifrost()
