"""Standalone CAD forge script for Polar Stereo — 180-deg Hemispherical Azimuth Soundstage Console.

Forges `assets/models/polar-stereo.glb` (345 x 180 x 125 mm satin dark-slate aluminum mastering console):
- Semi-circular arched upper bezel matching the 180-deg hemispherical soundstage dome.
- Recessed D-arched 2:1 display (264 x 132 mm, 1280x640 Rgba16Float) + co-planar AR glass dome.
- 1:1 isotropic dielectric silkscreen strip (>= 5.2 mm clearance from bezels/chamfers/controls).
- Controls: `Knob_StageWidth`, `Button_PolarPanorama`, `Button_PolarMs`, `Knob_PolarPeakHold`.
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

TILT_RAD = math.radians(-12.0)
PIVOT_Y = 0.010

# Outer chassis envelope: 345 x 180 x 125 mm
PANEL_W = 0.345
PANEL_H = 0.180
CHASSIS_D = 0.125
SCR_W = 0.264
SCR_H = 0.132  # exact 2:1 matching 1280x640
SCR_R = SCR_H  # semicircle radius = 0.132 m -> width = 2*R = 0.264 m
SCR_BASE_Y = -0.028  # bottom straight edge of D-arch in local panel coords
SCR_CY = SCR_BASE_Y + SCR_H * 0.5  # +0.038 m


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


def _uv_dark_slate(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


def _uv_brushed_bezel(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


# Safe non-emissive auxiliary swatches strictly inside v in [0.905..0.945]
def _uv_knurl_metal(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.15, 0.905)


def _uv_cyan_ink(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.48, 0.905)


def _uv_dark_btn(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.60, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.72, 0.905)


def _uv_amber_pip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.84, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0003) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _quat_x(rad: float) -> tuple[float, float, float, float]:
    return (math.sin(rad * 0.5), 0.0, 0.0, math.cos(rad * 0.5))


def _quat_to_mat3(q: tuple[float, float, float, float] | None) -> np.ndarray:
    if q is None:
        return np.eye(3, dtype=np.float32)
    x, y, z, w = q
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ], dtype=np.float32)


def _assert_no_collider_overlap(meshes: list[GlbMeshSpec], nodes: list[GlbNodeSpec], label: str) -> None:
    prefixes = ("Knob_", "Button_", "Fader_", "Touch_", "Cursor_Rule")
    aabbs: list[tuple[str, np.ndarray, np.ndarray]] = []
    for n in nodes:
        if not n.name.startswith(prefixes):
            continue
        rot = _quat_to_mat3(n.rotation)
        pos = (meshes[n.mesh_index].mesh.positions * np.array(n.scale, dtype=np.float32)) @ rot.T
        pos = pos + np.array(n.translation, dtype=np.float32)
        aabbs.append((n.name, pos.min(axis=0) - 0.004, pos.max(axis=0) + 0.004))
    for i in range(len(aabbs)):
        na, mina, maxa = aabbs[i]
        for j in range(i + 1, len(aabbs)):
            nb, minb, maxb = aabbs[j]
            if np.all(mina < maxb) and np.all(maxa > minb):
                raise ValueError(f"{label}: 3D collider AABB overlap between {na} and {nb}")


def _make_d_arch_plate(radius: float, z: float, segs: int = 48) -> MeshData:
    """Flat +Z D-arch display/glass quad mapped linearly into padded [0.008..0.992] x [0.016..0.984]."""
    pos = np.zeros((segs + 2, 3), dtype=np.float32)
    uv = np.zeros((segs + 2, 2), dtype=np.float32)
    pos[0] = [0.0, 0.0, z]
    uv[0] = [0.5, 0.984]
    for i in range(segs + 1):
        ang = math.pi * (i / segs)
        x = radius * math.cos(ang)
        y = radius * math.sin(ang)
        pos[i + 1] = [x, y, z]
        uv[i + 1] = [
            0.008 + (x + radius) / (2.0 * radius) * 0.984,
            0.016 + (1.0 - y / radius) * 0.968,
        ]
    indices = []
    for i in range(segs):
        indices.extend([0, i + 1, i + 2])
    idx = np.array(indices, dtype=np.uint32)
    nrm, tan = compute_weighted_normals_and_tangents(pos, uv, idx)
    return MeshData(pos, nrm, tan, uv, idx)


def _make_semi_arch_bezel(r_in: float, r_out: float, z_back: float, z_front: float, segs: int = 48) -> MeshData:
    """Closed CCW semi-circular extruded bezel arch in XY along +Z."""
    pos_l = []
    uv_l = []
    idx_l = []

    def add_strip(p0: list[list[float]], p1: list[list[float]], v0: float, v1: float, flip: bool = False) -> None:
        base = len(pos_l)
        n = len(p0)
        for i in range(n):
            u = i / (n - 1)
            pos_l.append(p0[i])
            uv_l.append([u, v0])
            pos_l.append(p1[i])
            uv_l.append([u, v1])
        for i in range(n - 1):
            a = base + i * 2
            b = a + 1
            c = a + 2
            d = a + 3
            if not flip:
                idx_l.extend([a, c, d, a, d, b])
            else:
                idx_l.extend([a, d, c, a, b, d])

    in_b, in_f, out_b, out_f = [], [], [], []
    for i in range(segs + 1):
        ang = math.pi * (i / segs)
        ca, sa = math.cos(ang), math.sin(ang)
        in_b.append([r_in * ca, r_in * sa, z_back])
        in_f.append([r_in * ca, r_in * sa, z_front])
        out_b.append([r_out * ca, r_out * sa, z_back])
        out_f.append([r_out * ca, r_out * sa, z_front])

    # Front face (+Z), Back face (-Z), Outer rim (+r), Inner lip (-r)
    add_strip(in_f, out_f, 0.1, 0.9, flip=True)
    add_strip(out_b, in_b, 0.1, 0.9, flip=True)
    add_strip(out_f, out_b, 0.1, 0.9, flip=True)
    add_strip(in_b, in_f, 0.1, 0.9, flip=True)

    # Bottom end caps at y = 0 (ang=0 right, ang=pi left)
    def add_cap(pts_4: list[list[float]], out_n: np.ndarray) -> None:
        base = len(pos_l)
        for k, pt in enumerate(pts_4):
            pos_l.append(pt)
            uv_l.append([float(k & 1), float((k >> 1) & 1)])
        pa, pb, pc = np.array(pts_4[0]), np.array(pts_4[1]), np.array(pts_4[2])
        if np.dot(np.cross(pb - pa, pc - pa), out_n) >= 0.0:
            idx_l.extend([base, base + 1, base + 2, base, base + 2, base + 3])
        else:
            idx_l.extend([base, base + 2, base + 1, base, base + 3, base + 2])

    add_cap([in_b[0], out_b[0], out_f[0], in_f[0]], np.array([0.0, -1.0, 0.0]))
    add_cap([out_b[-1], in_b[-1], in_f[-1], out_f[-1]], np.array([0.0, -1.0, 0.0]))

    pos = np.array(pos_l, dtype=np.float32)
    uv = np.array(uv_l, dtype=np.float32)
    idx = np.array(idx_l, dtype=np.uint32)
    nrm, tan = compute_weighted_normals_and_tangents(pos, uv, idx)
    return MeshData(pos, nrm, tan, uv, idx)


def _bake_polar_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.62 * _value_noise(uu, vv, 10, 280, 1301) + 0.38 * _value_noise(uu, vv, 44, 160, 1303)
    micro = _value_noise(uu, vv, 128, 128, 1307)

    # Top strip [v in 0..0.48]: satin matte dark-slate control apron base (smooth for crisp legends)
    r = 0.088 + (micro - 0.5) * 0.012
    g = 0.098 + (micro - 0.5) * 0.012
    b = 0.118 + (micro - 0.5) * 0.014
    rough = np.clip(0.62 + (micro - 0.5) * 0.04, 0.56, 0.68)
    metal = np.full_like(uu, 0.14)
    ao = 0.90 + 0.10 * micro

    # Middle left: dark-slate matte-anodized console chassis body
    in_body = (vv >= 0.52) & (vv < 0.86) & (uu < 0.48)
    r = np.where(in_body, 0.072 + (micro - 0.5) * 0.015, r)
    g = np.where(in_body, 0.080 + (micro - 0.5) * 0.015, g)
    b = np.where(in_body, 0.098 + (micro - 0.5) * 0.018, b)
    rough = np.where(in_body, np.clip(0.42 + (micro - 0.5) * 0.08, 0.34, 0.52), rough)
    metal = np.where(in_body, 0.68, metal)

    # Middle right: machined satin silver-slate arch bezel
    in_bz = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_bz, 0.195 + (streak - 0.5) * 0.030, r)
    g = np.where(in_bz, 0.212 + (streak - 0.5) * 0.030, g)
    b = np.where(in_bz, 0.242 + (streak - 0.5) * 0.032, b)
    rough = np.where(in_bz, np.clip(0.24 + (streak - 0.5) * 0.06, 0.18, 0.32), rough)
    metal = np.where(in_bz, 0.94, metal)

    # Safe auxiliary swatch band [0.895..0.955]
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    swatches = [
        (0.14, 0.25, (0.58, 0.62, 0.68), 0.96, 0.20),  # knurled aluminum encoder
        (0.47, 0.58, (0.18, 0.86, 0.72), 0.24, 0.28),  # emerald-cyan indicator paint
        (0.59, 0.70, (0.09, 0.10, 0.13), 0.52, 0.38),  # dark anodized switch
        (0.71, 0.82, (0.032, 0.035, 0.044), 0.04, 0.90),  # elastomer feet
        (0.83, 0.94, (0.94, 0.66, 0.18), 0.85, 0.24),  # amber azimuth marker paint
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    # 1:1 isotropic dielectric silkscreen strip (336 x 40 mm physical apron face)
    strip_u_span = 0.94
    strip_w_m = 0.336
    strip_h_m = 0.040
    px_per_m = (strip_u_span * size) / strip_w_m
    iso_w = int(round(strip_u_span * size))
    iso_h = max(16, int(round(px_per_m * strip_h_m)))
    iso_img = Image.new("RGBA", (iso_w, iso_h), (0, 0, 0, 0))
    iso_draw = ImageDraw.Draw(iso_img)
    f_hdr = _load_font(12)
    f_lbl = _load_font(11)
    ink_w = (234, 244, 248, 255)
    ink_c = (94, 240, 206, 255)
    ink_a = (255, 196, 92, 255)

    def draw_iso(text: str, cx_m: float, cy_m: float, font: ImageFont.FreeTypeFont | ImageFont.ImageFont, fill: tuple[int, int, int, int]) -> None:
        bb = font.getbbox(text)
        tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
        tw_m, th_m = tw_px / px_per_m, th_px / px_per_m
        hw, hh = strip_w_m * 0.5, strip_h_m * 0.5
        if cx_m - tw_m * 0.5 + hw < 0.0052 or hw - (cx_m + tw_m * 0.5) < 0.0052:
            raise ValueError(f"polar-stereo silkscreen '{text}' violates 5.2 mm horizontal margin")
        if cy_m - th_m * 0.5 + hh < 0.0052 or hh - (cy_m + th_m * 0.5) < 0.0052:
            raise ValueError(f"polar-stereo silkscreen '{text}' violates 5.2 mm vertical margin")
        px = ((cx_m + hw) / strip_w_m) * iso_w - tw_px * 0.5 - bb[0]
        py = ((hh - cy_m) / strip_h_m) * iso_h - th_px * 0.5 - bb[1]
        iso_draw.text((px, py), text, fill=fill, font=font)

    # Top title row clear of controls (knobs at -0.112/+0.112, buttons at -0.042/+0.042)
    draw_iso("POLAR GONIOMETER 180°", 0.0, 0.0115, f_hdr, ink_c)
    draw_iso("WIDTH", -0.147, -0.008, f_lbl, ink_w)
    draw_iso("PAN", -0.077, -0.008, f_lbl, ink_c)
    draw_iso("M-S", 0.0, -0.008, f_lbl, ink_a)
    draw_iso("HOLD", 0.077, -0.008, f_lbl, ink_w)
    draw_iso("PEAK", 0.147, -0.008, f_lbl, ink_a)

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
    h_field = np.where(vv < 0.48, micro * 0.04, streak * 0.62 + micro * 0.38)
    nx, ny = _height_to_normal_rg(h_field, 0.52)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.55 * _value_noise(uu, vv, 14, 14, 1321) + 0.45 * _value_noise(uu, vv, 52, 52, 1327)
    base = 0.038 + (n - 0.5) * 0.010
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.94, base * 0.98, base * 1.06, np.clip(0.88 + (n - 0.5) * 0.08, 0.78, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.25), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def forge_polar_stereo() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_polar_atlas(1024)
    bench_ar, bench_nm = _bake_studio_bench(256)
    disp_ar = _utility_png(0.010, 0.020, 0.024, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.020, 0.038, 0.044, 0.11, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_polar_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.04, 1.0),
        GlbMaterialSpec("mat_polar_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.12, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_polar_glass", glass_ar, glass_nm, (0.022, 0.036, 0.044, 0.10), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    plinth = offset_scale_uv(
        translate_mesh(make_beveled_box(0.500, 0.020, 0.310, 0.0022, segments=2), 0.0, -0.096, -0.036),
        0.78, 0.78, 0.05, 0.05,
    )

    # Lower console base + rear wedge feet sitting on plinth top (y = -0.086)
    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.034, 0.010, 0.026, 0.001, 0.0008, segments=1), sx * 0.132, -0.081, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.004, -0.088)
    ]
    rear_shell = _uv_dark_slate(translate_mesh(make_beveled_box(0.304, 0.060, 0.090, 0.004, segments=2), 0.0, -0.050, -0.066))
    rear_arch = _uv_dark_slate(translate_mesh(_make_semi_arch_bezel(0.005, 0.150, -0.068, -0.006, segs=40), 0.0, SCR_BASE_Y, 0.0))

    # Tilted front face assembly: semi-circular arched upper bezel framing D-arched 180-deg display
    arch_bz = _uv_brushed_bezel(translate_mesh(_make_semi_arch_bezel(SCR_R, 0.154, -0.014, 0.012, segs=48), 0.0, SCR_BASE_Y, 0.0))
    # Radial CNC degree index bosses around the 180-deg soundstage arch (-90, -45, 0, +45, +90)
    bosses = []
    for deg in (0, 45, 90, 135, 180):
        ang = math.radians(deg)
        bx = 0.143 * math.cos(ang)
        by = SCR_BASE_Y + 0.143 * math.sin(ang)
        bosses.append(_uv_amber_pip(translate_mesh(_slim_box(0.006, 0.006, 0.004, 0.0004), bx, by, 0.0128)))

    # Lower display sill + control apron core + 1:1 isotropic dielectric silkscreen face
    sill = _uv_brushed_bezel(translate_mesh(make_chamfered_box(PANEL_W, 0.018, 0.034, 0.002, 0.001, segments=2), 0.0, SCR_BASE_Y - 0.009, -0.002))
    apron_core = _uv_dark_slate(translate_mesh(make_chamfered_box(PANEL_W, 0.048, 0.048, 0.004, 0.0012, segments=2), 0.0, -0.062, 0.004))

    strip_u_span = 0.94
    iso_h = max(16, int(round((strip_u_span * 1024 / 0.336) * 0.040)))
    apron_face = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.336, 0.040, 0.0024, 0.0002), 0.0, -0.062, 0.0285),
            -0.168, 0.168, -0.082, -0.042,
        ),
        strip_u_span, iso_h / 1024.0, 0.03, 0.02,
    )

    back_plate = _uv_dark_slate(translate_mesh(_slim_box(0.296, 0.028, 0.010, 0.0005), 0.0, -0.042, -0.006))
    panel_local = merge_meshes([rear_arch, arch_bz, *bosses, sill, apron_core, apron_face, back_plate])
    panel_tilted = translate_mesh(rotate_mesh_x(panel_local, TILT_RAD), 0.0, PIVOT_Y, 0.0)
    mesh_chassis = merge_meshes([*feet, rear_shell, panel_tilted])

    # Co-planar D-arch display & glass sharing exact XY origin pre-tilt
    pre_screen = translate_mesh(_make_d_arch_plate(SCR_R, 0.0058, segs=48), 0.0, SCR_BASE_Y, 0.0)
    pre_glass = offset_scale_uv(
        translate_mesh(_make_d_arch_plate(SCR_R, 0.0086, segs=48), 0.0, SCR_BASE_Y, 0.0),
        0.65, 0.65, 0.16, 0.12,
    )

    # Knurled aluminum knobs & tactile satin switches
    k_prof = [(-0.002, 0.0105), (0.003, 0.0105), (0.004, 0.0096), (0.012, 0.0094), (0.0135, 0.0082), (0.0135, 0.0)]
    mesh_knob = merge_meshes([
        _uv_knurl_metal(make_lathe_solid(k_prof, radial_segs=32, knurl_amp=0.00025, knurl_r_range=(2, 3))),
        _uv_amber_pip(translate_mesh(_slim_box(0.0014, 0.0042, 0.0010, 0.0001), 0.0, 0.0035, 0.0136)),
    ])
    mesh_btn = merge_meshes([
        _uv_dark_btn(_slim_box(0.022, 0.0095, 0.0050, 0.0004)),
        _uv_cyan_ink(translate_mesh(_slim_box(0.012, 0.0014, 0.0010, 0.0001), 0.0, 0.0020, 0.0026)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("plinth", plinth),
        ("knob", mesh_knob),
        ("btn", mesh_btn),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"polar-stereo/{nm}")

    verify_uv_and_tilt_hygiene(
        "polar-stereo",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_studio_slate", plinth, False),
            ("mesh_knob_polar", mesh_knob, False),
            ("mesh_btn_polar", mesh_btn, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_studio_slate", plinth, 1),
        GlbMeshSpec("mesh_knob_polar", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_polar", mesh_btn, 0),
        GlbMeshSpec("mesh_polar_display", pre_screen, 2),
        GlbMeshSpec("mesh_polar_glass", pre_glass, 3),
    ]

    q_tilt = _quat_x(TILT_RAD)

    def t_pos(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
        c, s = math.cos(TILT_RAD), math.sin(TILT_RAD)
        return (lx, PIVOT_Y + c * ly - s * lz, s * ly + c * lz)

    ctrl_y = -0.070
    ctrl_z = 0.032
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_PolarStereo", 4, (0.0, PIVOT_Y, 0.0), rotation=q_tilt),
        GlbNodeSpec("Glass_PolarDome", 5, (0.0, PIVOT_Y, 0.0), rotation=q_tilt),
        GlbNodeSpec("Knob_StageWidth", 2, t_pos(-0.112, ctrl_y, ctrl_z), rotation=q_tilt),
        GlbNodeSpec("Button_PolarPanorama", 3, t_pos(-0.042, ctrl_y, ctrl_z - 0.001), rotation=q_tilt),
        GlbNodeSpec("Button_PolarMs", 3, t_pos(0.042, ctrl_y, ctrl_z - 0.001), rotation=q_tilt),
        GlbNodeSpec("Knob_PolarPeakHold", 2, t_pos(0.112, ctrl_y, ctrl_z), rotation=q_tilt),
    ]

    _assert_no_collider_overlap(meshes, nodes, "polar-stereo")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"polar-stereo instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "polar-stereo.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] polar-stereo.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_polar_stereo()
