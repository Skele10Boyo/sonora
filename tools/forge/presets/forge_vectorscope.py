"""Standalone CAD forge script for Hooded Studio M/S Lissajous Vectorscope Goniometer.

Forges `assets/models/vectorscope.glb` (260 x 235 x 240 mm cubic hooded broadcast goniometer):
- Compact dark-Nextel matte charcoal monitor chassis with side ventilation louvers and rear XLR jacks.
- 3D molded four-sided glare shield hood flaring outward at 18 deg around the 142 x 142 mm screen
  so both tripod and 32-deg askew views keep the full Lissajous cloud + lower M/S RTA unoccluded.
- Lower machined control apron: `Knob_ScopeGain`, `Button_ScopeMode`, `Button_ScopeHold`, `Knob_ScopePersist`.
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
    rotate_mesh_y,
    translate_mesh,
)
from cad_lib import (
    clamp_non_emissive_uv,
    make_recessed_bezel_rim,
    remap_glass_safe_uv,
    verify_uv_and_tilt_hygiene,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise

BEZEL_HW = 0.128
BEZEL_HH = 0.111
SCR_CX = 0.0
SCR_CY = 0.022
SCR_S = 0.142
SCR_CUTOUT = (SCR_CX - SCR_S * 0.5, SCR_CY - SCR_S * 0.5, SCR_CX + SCR_S * 0.5, SCR_CY + SCR_S * 0.5)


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
    u_min, u_max = float(uv[:, 0].min()), float(uv[:, 0].max())
    v_min, v_max = float(uv[:, 1].min()), float(uv[:, 1].max())
    uv[:, 0] = (uv[:, 0] - u_min) / max(u_max - u_min, 1e-6)
    uv[:, 1] = (uv[:, 1] - v_min) / max(v_max - v_min, 1e-6)
    return MeshData(m.positions.copy(), m.normals.copy(), m.tangents.copy(), uv, m.indices.copy())


def _uv_patch(m: MeshData, su: float, sv: float, ou: float, ov: float) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), su, sv, ou, ov)


def _uv_nextel(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.42, 0.30, 0.025, 0.54)


def _uv_hood(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.42, 0.30, 0.545, 0.54)


def _uv_p31_led(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.025, 0.905)


def _uv_machined(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.145, 0.905)


def _uv_amber_led(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.330, 0.905)


def _uv_dark_cap(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.495, 0.905)


def _uv_recess(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.615, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.735, 0.905)


def _uv_chrome(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.855, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.00035) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _assert_no_collider_overlap(meshes: list[GlbMeshSpec], nodes: list[GlbNodeSpec], label: str) -> None:
    prefixes = ("Knob_", "Button_", "Fader_", "Touch_")
    aabbs: list[tuple[str, np.ndarray, np.ndarray]] = []
    for n in nodes:
        if not n.name.startswith(prefixes):
            continue
        pos = (meshes[n.mesh_index].mesh.positions * np.array(n.scale, dtype=np.float32)) + np.array(n.translation, dtype=np.float32)
        aabbs.append((n.name, pos.min(axis=0) - 0.004, pos.max(axis=0) + 0.004))
    for i in range(len(aabbs)):
        na, mina, maxa = aabbs[i]
        for j in range(i + 1, len(aabbs)):
            nb, minb, maxb = aabbs[j]
            if np.all(mina < maxb) and np.all(maxa > minb):
                raise ValueError(f"{label}: 3D collider AABB overlap between {na} and {nb}")


def _draw_silkscreen_checked(
    draw: ImageDraw.ImageDraw,
    size: int,
    text: str,
    cx_m: float,
    cy_m: float,
    font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    fill: tuple[int, int, int, int],
    cutout: tuple[float, float, float, float],
    min_clearance_m: float = 0.0052,
) -> None:
    def wx_to_px(x_m: float) -> float:
        return (0.016 + ((x_m + BEZEL_HW) / (2.0 * BEZEL_HW)) * 0.968) * size

    def wy_to_py(y_m: float) -> float:
        return (0.016 + ((BEZEL_HH - y_m) / (2.0 * BEZEL_HH)) * 0.464) * size

    bb = font.getbbox(text)
    tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
    tw_m = (tw_px / size) * ((2.0 * BEZEL_HW) / 0.968)
    th_m = (th_px / size) * ((2.0 * BEZEL_HH) / 0.464)
    x0, x1 = cx_m - tw_m * 0.5, cx_m + tw_m * 0.5
    y0, y1 = cy_m - th_m * 0.5, cy_m + th_m * 0.5

    if (
        x0 + BEZEL_HW < min_clearance_m
        or BEZEL_HW - x1 < min_clearance_m
        or y0 + BEZEL_HH < min_clearance_m
        or BEZEL_HH - y1 < min_clearance_m
    ):
        raise ValueError(f"vectorscope silkscreen '{text}' too close to bezel edge")

    bx0, by0, bx1, by1 = cutout
    dist = math.hypot(max(bx0 - x1, x0 - bx1, 0.0), max(by0 - y1, y0 - by1, 0.0))
    if dist < min_clearance_m:
        raise ValueError(f"vectorscope silkscreen '{text}' cutout clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm")

    draw.text(
        (wx_to_px(cx_m) - tw_px * 0.5 - bb[0], wy_to_py(cy_m) - th_px * 0.5 - bb[1]),
        text,
        fill=fill,
        font=font,
    )


def _bake_nextel_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    # Matte Nextel suede-like micro-speckle texture
    speck = 0.55 * _value_noise(uu, vv, 64, 64, 1201) + 0.45 * _value_noise(uu, vv, 180, 180, 1213)
    coarse = _value_noise(uu, vv, 24, 24, 1217)

    r = 0.115 + (speck - 0.5) * 0.022 + (coarse - 0.5) * 0.010
    g = 0.120 + (speck - 0.5) * 0.022 + (coarse - 0.5) * 0.010
    b = 0.132 + (speck - 0.5) * 0.024 + (coarse - 0.5) * 0.012
    rough = np.clip(0.76 + (speck - 0.5) * 0.10, 0.64, 0.88)
    metal = np.full_like(uu, 0.10)
    ao = 0.88 + 0.12 * speck

    in_face = vv < 0.495
    u_face = np.clip((uu - 0.016) / 0.968, 0.0, 1.0)
    v_face = np.clip((vv - 0.016) / 0.464, 0.0, 1.0)
    wx = u_face * (2.0 * BEZEL_HW) - BEZEL_HW
    wy = BEZEL_HH - v_face * (2.0 * BEZEL_HH)

    # Slightly darker recessed lower control apron plate
    in_apron = in_face & (wy < -0.056) & (np.abs(wx) < 0.118)
    r = np.where(in_apron, 0.095 + (speck - 0.5) * 0.016, r)
    g = np.where(in_apron, 0.102 + (speck - 0.5) * 0.016, g)
    b = np.where(in_apron, 0.116 + (speck - 0.5) * 0.018, b)
    metal = np.where(in_apron, 0.62, metal)
    rough = np.where(in_apron, 0.34, rough)

    in_scr = (
        in_face
        & (wx > SCR_CUTOUT[0] - 0.008)
        & (wx < SCR_CUTOUT[2] + 0.008)
        & (wy > SCR_CUTOUT[1] - 0.008)
        & (wy < SCR_CUTOUT[3] + 0.008)
    )
    ao = np.where(in_scr, 0.42, ao)

    # Glare shield hood deep matte Nextel interior
    in_hood = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_hood, 0.058 + (speck - 0.5) * 0.012, r)
    g = np.where(in_hood, 0.062 + (speck - 0.5) * 0.012, g)
    b = np.where(in_hood, 0.070 + (speck - 0.5) * 0.014, b)
    rough = np.where(in_hood, 0.90, rough)
    metal = np.where(in_hood, 0.04, metal)

    in_sw = (vv >= 0.89) & (vv <= 0.96)
    swatches = [
        (0.015, 0.115, (0.20, 0.96, 0.64), 0.15, 0.20),  # P31 emerald-cyan jewel (emissive UV zone)
        (0.135, 0.235, (0.64, 0.68, 0.74), 0.94, 0.22),  # machined aluminum skirt
        (0.315, 0.425, (1.00, 0.68, 0.16), 0.15, 0.20),  # amber LED indicator (emissive UV zone)
        (0.485, 0.585, (0.12, 0.13, 0.16), 0.50, 0.38),  # dark pot cap
        (0.605, 0.705, (0.03, 0.04, 0.05), 0.15, 0.66),  # inner optical recess
        (0.725, 0.825, (0.045, 0.048, 0.055), 0.04, 0.92),  # elastomer feet
        (0.845, 0.945, (0.76, 0.78, 0.82), 0.96, 0.18),  # chrome rear XLR
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    img = Image.fromarray(_pack_rgba8(r, g, b, rough), mode="RGBA")
    draw = ImageDraw.Draw(img)
    f_hdr = _load_font(12)
    f_sm = _load_font(9)
    white = (228, 236, 244, 255)
    p31 = (78, 245, 168, 255)
    amber = (255, 186, 74, 255)

    # Bottom apron legends clear of lower hood lip and screen cutout
    _draw_silkscreen_checked(draw, size, "GAIN", -0.084, -0.100, f_sm, white, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "M/S", -0.028, -0.070, f_sm, p31, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "HOLD", 0.028, -0.070, f_sm, amber, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "DECAY", 0.084, -0.100, f_sm, white, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "P31 GONIOMETER", 0.0, -0.100, f_hdr, p31, SCR_CUTOUT)

    ar_png = _encode_png_bytes(np.array(img, dtype=np.uint8))
    nx, ny = _height_to_normal_rg(speck * 0.78 + coarse * 0.22, 0.72)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_slate_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.56 * _value_noise(uu, vv, 18, 18, 1223) + 0.44 * _value_noise(uu, vv, 64, 64, 1229)
    base = 0.045 + (n - 0.5) * 0.011
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.93, base * 0.97, base * 1.08, np.clip(0.89 + (n - 0.5) * 0.08, 0.8, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.30), np.full_like(uu, 0.03), 0.90 + 0.10 * n)),
    )


def forge_vectorscope() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_nextel_atlas(1024)
    bench_ar, bench_nm = _bake_slate_bench(256)
    disp_ar = _utility_png(0.01, 0.03, 0.02, 0.16, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.07, 0.05, 0.14, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_nextel_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.05, 1.0),
        GlbMaterialSpec("mat_vectorscope_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.15, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_ar_glass", glass_ar, glass_nm, (0.02, 0.06, 0.05, 0.12), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    def _bz_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -BEZEL_HW, BEZEL_HW, -BEZEL_HH, BEZEL_HH), 0.968, 0.464, 0.016, 0.016)

    plinth = clamp_non_emissive_uv(translate_mesh(make_beveled_box(0.460, 0.020, 0.400, 0.0022, segments=2), 0.0, -0.130, -0.095))

    # Compact cubic dark-Nextel broadcast scope body (256 x 222 x 206 mm)
    body = _uv_nextel(translate_mesh(make_beveled_box(0.248, 0.214, 0.194, 0.004, segments=2), 0.0, 0.0, -0.104))
    # Side cooling louver ribs
    louvers = []
    for sx in (-1.0, 1.0):
        for rz in (-0.150, -0.126, -0.102, -0.078, -0.054):
            louvers.append(_uv_recess(translate_mesh(_slim_box(0.004, 0.118, 0.010, 0.0005), sx * 0.1245, 0.008, rz)))
    # Isolation feet sitting on plinth top (-0.120)
    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.034, 0.013, 0.034, 0.001, 0.001, segments=1), sx * 0.096, -0.1135, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.032, -0.172)
    ]
    # Rear balanced XLR L/R inputs
    xlr_l = _uv_chrome(translate_mesh(
        rotate_mesh_x(make_lathe_solid([(0.0, 0.010), (0.009, 0.010), (0.009, 0.0)], radial_segs=16), math.pi),
        -0.056, -0.022, -0.200,
    ))
    xlr_r = _uv_chrome(translate_mesh(
        rotate_mesh_x(make_lathe_solid([(0.0, 0.010), (0.009, 0.010), (0.009, 0.0)], radial_segs=16), math.pi),
        0.056, -0.022, -0.200,
    ))

    # Front sculpted bezel framing the 142 x 142 mm square AR display
    bx0, by0, bx1, by1 = SCR_CUTOUT
    bz_back = _bz_uv(translate_mesh(make_chamfered_box(0.256, 0.222, 0.016, top_front_chamfer=0.0024, bevel=0.0009, segments=2), 0.0, 0.0, 0.000))
    f_top = _bz_uv(translate_mesh(_slim_box(0.256, BEZEL_HH - by1, 0.007, 0.0005), 0.0, 0.5 * (BEZEL_HH + by1), 0.010))
    f_bot = _bz_uv(translate_mesh(_slim_box(0.256, by0 - (-BEZEL_HH), 0.007, 0.0005), 0.0, 0.5 * (by0 - BEZEL_HH), 0.010))
    f_l = _bz_uv(translate_mesh(_slim_box(bx0 - (-BEZEL_HW), SCR_S, 0.007, 0.0005), 0.5 * (-BEZEL_HW + bx0), SCR_CY, 0.010))
    f_r = _bz_uv(translate_mesh(_slim_box(BEZEL_HW - bx1, SCR_S, 0.007, 0.0005), 0.5 * (bx1 + BEZEL_HW), SCR_CY, 0.010))

    in_t = _uv_recess(translate_mesh(_slim_box(SCR_S + 0.006, 0.0032, 0.004, 0.0003), SCR_CX, by1 + 0.001, 0.0116))
    in_b = _uv_recess(translate_mesh(_slim_box(SCR_S + 0.006, 0.0032, 0.004, 0.0003), SCR_CX, by0 - 0.001, 0.0116))
    in_l = _uv_recess(translate_mesh(_slim_box(0.0032, SCR_S + 0.006, 0.004, 0.0003), bx0 - 0.001, SCR_CY, 0.0116))
    in_r = _uv_recess(translate_mesh(_slim_box(0.0032, SCR_S + 0.006, 0.004, 0.0003), bx1 + 0.001, SCR_CY, 0.0116))

    # 3D molded four-sided glare shield hood flaring outward at 18 deg around the square aperture
    flare = math.radians(18.0)
    hood_d_top = 0.024
    hood_d_side = 0.018
    hood_d_bot = 0.007
    # Top visor hinged from upper aperture frame edge flaring upward (+Y)
    hood_top = _uv_hood(translate_mesh(
        rotate_mesh_x(make_chamfered_box(SCR_S + 0.024, 0.0065, hood_d_top, 0.0012, 0.001, segments=1), -flare),
        SCR_CX, by1 + 0.0065 + math.sin(flare) * (hood_d_top * 0.5), 0.012 + math.cos(flare) * (hood_d_top * 0.5),
    ))
    # Subtle lower anti-reflection lip flaring downward (-Y) kept compact so apron legends remain clear at 32 deg askew
    hood_bot = _uv_hood(translate_mesh(
        rotate_mesh_x(make_chamfered_box(SCR_S + 0.024, 0.0046, hood_d_bot, 0.0008, 0.0008, segments=1), flare),
        SCR_CX, by0 - 0.0048 - math.sin(flare) * (hood_d_bot * 0.5), 0.012 + math.cos(flare) * (hood_d_bot * 0.5),
    ))
    # Left & Right sculpted wings flaring outward (±X)
    hood_l = _uv_hood(translate_mesh(
        rotate_mesh_y(make_chamfered_box(0.0065, SCR_S + 0.020, hood_d_side, 0.0012, 0.001, segments=1), -flare),
        bx0 - 0.0065 - math.sin(flare) * (hood_d_side * 0.5), SCR_CY, 0.012 + math.cos(flare) * (hood_d_side * 0.5),
    ))
    hood_r = _uv_hood(translate_mesh(
        rotate_mesh_y(make_chamfered_box(0.0065, SCR_S + 0.020, hood_d_side, 0.0012, 0.001, segments=1), flare),
        bx1 + 0.0065 + math.sin(flare) * (hood_d_side * 0.5), SCR_CY, 0.012 + math.cos(flare) * (hood_d_side * 0.5),
    ))

    mesh_chassis = merge_meshes([
        body, *louvers, *feet, xlr_l, xlr_r,
        bz_back, f_top, f_bot, f_l, f_r,
        in_t, in_b, in_l, in_r,
        hood_top, hood_bot, hood_l, hood_r,
    ])
    assert_ccw_outward(mesh_chassis, "vectorscope/mesh_chassis")

    # Lower machined gain & persistence pots
    k_prof = [(-0.003, 0.0132), (0.004, 0.0132), (0.005, 0.0114), (0.014, 0.0110), (0.016, 0.0094), (0.016, 0.0)]
    mesh_knob = merge_meshes([
        _uv_dark_cap(make_lathe_solid(k_prof, radial_segs=56, knurl_amp=0.00028, knurl_r_range=(2, 3))),
        _uv_machined(translate_mesh(make_lathe_solid([(0.0155, 0.0078), (0.0170, 0.0078), (0.0170, 0.0)], radial_segs=56), 0.0, 0.0, 0.0)),
        _uv_p31_led(translate_mesh(_slim_box(0.0020, 0.0052, 0.0014, 0.00015), 0.0, 0.0050, 0.0173)),
    ])
    btn_mode = merge_meshes([
        _uv_dark_cap(_slim_box(0.026, 0.011, 0.0054, 0.0006)),
        _uv_p31_led(translate_mesh(_slim_box(0.016, 0.0018, 0.0012, 0.00015), 0.0, 0.0026, 0.0028)),
    ])
    btn_hold = merge_meshes([
        _uv_dark_cap(_slim_box(0.026, 0.011, 0.0054, 0.0006)),
        _uv_amber_led(translate_mesh(_slim_box(0.016, 0.0018, 0.0012, 0.00015), 0.0, 0.0026, 0.0028)),
    ])
    assert_ccw_outward(mesh_knob, "vectorscope/mesh_knob")
    assert_ccw_outward(btn_mode, "vectorscope/btn_mode")
    assert_ccw_outward(btn_hold, "vectorscope/btn_hold")

    mesh_screen = offset_scale_uv(make_display_quad(SCR_S, SCR_S, 0.0), 0.984, 0.984, 0.008, 0.008)
    mesh_glass = remap_glass_safe_uv(make_display_quad(SCR_S + 0.002, SCR_S + 0.002, 0.0))
    assert_ccw_outward(plinth, "vectorscope/plinth")
    assert_ccw_outward(mesh_screen, "vectorscope/mesh_screen")
    assert_ccw_outward(mesh_glass, "vectorscope/mesh_glass")

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_plinth", plinth, 1),
        GlbMeshSpec("mesh_knob_scope_cap", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_mode_cap", btn_mode, 0),
        GlbMeshSpec("mesh_btn_hold_cap", btn_hold, 0),
        GlbMeshSpec("mesh_vectorscope_display", mesh_screen, 2),
        GlbMeshSpec("mesh_ar_glass", mesh_glass, 3),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Vectorscope", 5, (SCR_CX, SCR_CY, 0.0088)),
        GlbNodeSpec("Glass_AR_Screen", 6, (SCR_CX, SCR_CY, 0.0118)),
        GlbNodeSpec("Knob_ScopeGain", 2, (-0.084, -0.075, 0.0160)),
        GlbNodeSpec("Button_ScopeMode", 3, (-0.028, -0.083, 0.0154)),
        GlbNodeSpec("Button_ScopeHold", 4, (0.028, -0.083, 0.0154)),
        GlbNodeSpec("Knob_ScopePersist", 2, (0.084, -0.075, 0.0160)),
    ]

    verify_uv_and_tilt_hygiene(
        "vectorscope",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_plinth", plinth, False),
            ("mesh_ar_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_screen, SCR_CX, SCR_CY, 0.0088),
        pre_tilt_glass=translate_mesh(mesh_glass, SCR_CX, SCR_CY, 0.0118),
    )
    _assert_no_collider_overlap(meshes, nodes, "vectorscope")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"vectorscope instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "vectorscope.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] vectorscope.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_vectorscope()
