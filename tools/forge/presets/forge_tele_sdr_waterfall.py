"""Standalone CAD forge script for Dual-Pane HF/VHF SDR Panadapter & Waterfall Console.

Forges `assets/models/tele-sdr-waterfall.glb` (380 x 165 x 260 mm desktop transceiver):
- Dark-anodized desktop communications receiver modeled after Icom IC-7610 / FlexRadio Maestro.
- Side heatsink fins & rear BNC / SO-239 RF antenna bulkheads visible on askew orbit.
- Wide recessed dual-pane AR glass display (195 x 78 mm, 2.5:1) for panadapter + waterfall.
- Weighted machined aluminum VFO tuning flywheel (`Knob_Vfo`, 58 mm OD) with sculpted finger dimple.
- Twin stepped `Knob_Pbt` / `Knob_Filter` knobs and backlit `Button_Mode` / `Button_Band` keys.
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
from cad_lib import (
    clamp_non_emissive_uv,
    make_recessed_bezel_rim,
    remap_glass_safe_uv,
    verify_uv_and_tilt_hygiene,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise

BEZEL_HW = 0.188
BEZEL_HH = 0.078
SCR_CX = -0.070
SCR_CY = 0.008
SCR_W = 0.195
SCR_H = 0.078
SCR_CUTOUT = (SCR_CX - SCR_W * 0.5, SCR_CY - SCR_H * 0.5, SCR_CX + SCR_W * 0.5, SCR_CY + SCR_H * 0.5)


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


def _uv_body(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.42, 0.30, 0.025, 0.54)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.42, 0.30, 0.545, 0.54)


def _uv_machined(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.07, 0.04, 0.212, 0.905)


def _uv_knurl_dark(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.06, 0.04, 0.135, 0.905)


def _uv_sdr_cyan(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.045, 0.04, 0.310, 0.905)


def _uv_amber_led(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.045, 0.04, 0.380, 0.905)


def _uv_dimple_dark(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.505, 0.905)


def _uv_chrome(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.625, 0.905)


def _uv_recess(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.745, 0.905)


def _uv_gold(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.865, 0.905)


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
        raise ValueError(f"tele-sdr-waterfall silkscreen '{text}' too close to bezel edge")

    bx0, by0, bx1, by1 = cutout
    dist = math.hypot(max(bx0 - x1, x0 - bx1, 0.0), max(by0 - y1, y0 - by1, 0.0))
    if dist < min_clearance_m:
        raise ValueError(f"tele-sdr-waterfall silkscreen '{text}' cutout clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm")

    draw.text(
        (wx_to_px(cx_m) - tw_px * 0.5 - bb[0], wy_to_py(cy_m) - th_px * 0.5 - bb[1]),
        text,
        fill=fill,
        font=font,
    )


def _bake_sdr_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    grain = 0.62 * _value_noise(uu, vv, 14, 140, 701) + 0.38 * _value_noise(uu, vv, 64, 64, 709)
    micro = _value_noise(uu, vv, 128, 128, 719)

    # Heavy dark-anodized transceiver gunmetal charcoal
    r = 0.088 + (grain - 0.5) * 0.018
    g = 0.098 + (grain - 0.5) * 0.020
    b = 0.118 + (grain - 0.5) * 0.024
    rough = np.clip(0.36 + (grain - 0.5) * 0.10, 0.24, 0.48)
    metal = np.full_like(uu, 0.80)
    ao = 0.90 + 0.10 * micro

    in_face = vv < 0.495
    u_face = np.clip((uu - 0.016) / 0.968, 0.0, 1.0)
    v_face = np.clip((vv - 0.016) / 0.464, 0.0, 1.0)
    wx = u_face * (2.0 * BEZEL_HW) - BEZEL_HW
    wy = BEZEL_HH - v_face * (2.0 * BEZEL_HH)

    in_scr = (
        in_face
        & (wx > SCR_CUTOUT[0] - 0.006)
        & (wx < SCR_CUTOUT[2] + 0.006)
        & (wy > SCR_CUTOUT[1] - 0.006)
        & (wy < SCR_CUTOUT[3] + 0.006)
    )
    ao = np.where(in_scr, 0.48, ao)

    # Subtle machined divider line between display pane and VFO bay
    in_div = in_face & (np.abs(wx - 0.044) < 0.0012) & (wy > -0.066) & (wy < 0.066)
    r = np.where(in_div, 0.20, r)
    g = np.where(in_div, 0.25, g)
    b = np.where(in_div, 0.31, b)

    in_rub = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_rub, 0.050 + (micro - 0.5) * 0.010, r)
    g = np.where(in_rub, 0.054 + (micro - 0.5) * 0.010, g)
    b = np.where(in_rub, 0.062 + (micro - 0.5) * 0.012, b)
    rough = np.where(in_rub, 0.90, rough)
    metal = np.where(in_rub, 0.05, metal)

    in_sw = (vv >= 0.89) & (vv <= 0.96)
    swatches = [
        (0.208, 0.288, (0.72, 0.75, 0.80), 0.96, 0.18),  # machined aluminum VFO skirt (safe non-emissive)
        (0.132, 0.200, (0.12, 0.14, 0.17), 0.65, 0.34),  # knurled dark rubber/metal grip (safe non-emissive)
        (0.305, 0.360, (0.16, 0.84, 0.96), 0.16, 0.20),  # SDR cyan LED (emissive UV zone)
        (0.375, 0.435, (0.98, 0.68, 0.18), 0.16, 0.22),  # amber mode LED (emissive UV zone)
        (0.495, 0.595, (0.04, 0.05, 0.07), 0.30, 0.52),  # dark VFO dimple
        (0.615, 0.715, (0.76, 0.79, 0.83), 0.96, 0.17),  # chrome BNC/SO-239
        (0.735, 0.835, (0.03, 0.04, 0.05), 0.20, 0.60),  # screen inner recess
        (0.855, 0.955, (0.86, 0.68, 0.26), 0.95, 0.19),  # gold RF pin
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
    f_brand = _load_font(17)
    f_lbl = _load_font(10)
    white = (228, 236, 246, 255)
    cyan = (66, 212, 244, 255)
    amber = (252, 184, 62, 255)
    muted = (168, 184, 204, 255)

    _draw_silkscreen_checked(draw, size, "FLEX-SDR  HF/VHF TRANSCEIVER", -0.070, 0.062, f_brand, white, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "DUAL-PANE PANADAPTER · 24-BIT DDC", -0.070, -0.054, f_lbl, cyan, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "PBT", 0.074, 0.034, f_lbl, muted, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "FILTER", 0.114, 0.034, f_lbl, muted, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "MODE", 0.158, 0.054, f_lbl, amber, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "BAND", 0.158, -0.012, f_lbl, cyan, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "MAIN VFO DIAL", 0.094, -0.058, f_lbl, white, SCR_CUTOUT)

    ar_png = _encode_png_bytes(np.array(img, dtype=np.uint8))
    nx, ny = _height_to_normal_rg(grain * 0.72 + micro * 0.28, 0.85)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_slate_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.56 * _value_noise(uu, vv, 18, 18, 727) + 0.44 * _value_noise(uu, vv, 64, 64, 733)
    base = 0.045 + (n - 0.5) * 0.011
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.93, base * 0.97, base * 1.08, np.clip(0.89 + (n - 0.5) * 0.08, 0.8, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.30), np.full_like(uu, 0.03), 0.90 + 0.10 * n)),
    )


def forge_tele_sdr_waterfall() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_sdr_atlas(1024)
    bench_ar, bench_nm = _bake_slate_bench(256)
    disp_ar = _utility_png(0.02, 0.04, 0.07, 0.16, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.03, 0.06, 0.11, 0.16, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_sdr_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.05, 1.0),
        GlbMaterialSpec("mat_sdr_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.16, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_ar_glass", glass_ar, glass_nm, (0.03, 0.07, 0.12, 0.16), 0.0, 0.04, (0.0, 0.0, 0.0), "BLEND"),
    ]

    def _bz_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -BEZEL_HW, BEZEL_HW, -BEZEL_HH, BEZEL_HH), 0.968, 0.464, 0.016, 0.016)

    plinth = clamp_non_emissive_uv(translate_mesh(make_beveled_box(0.600, 0.020, 0.400, 0.0022, segments=2), 0.0, -0.095, -0.105))

    # Heavy dark-anodized transceiver body (380 x 165 x 260 mm envelope)
    body = _uv_body(translate_mesh(make_beveled_box(0.368, 0.148, 0.236, 0.003, segments=2), 0.0, 0.0, -0.124))
    # Side cooling heatsink fins (8 per side)
    fins = []
    for sx in (-1.0, 1.0):
        for i in range(6):
            fz = -0.060 - i * 0.026
            fins.append(_uv_knurl_dark(translate_mesh(_slim_box(0.010, 0.120, 0.010, 0.0007), sx * 0.186, 0.0, fz)))
    # Elastomer feet sitting cleanly on plinth top (-0.085)
    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.042, 0.011, 0.034, 0.001, 0.001, segments=1), sx * 0.148, -0.0795, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.028, -0.205)
    ]
    # Rear SO-239 & BNC antenna bulkhead jacks visible on askew orbit
    so239 = _uv_chrome(translate_mesh(
        rotate_mesh_x(make_lathe_solid([(0.0, 0.011), (0.014, 0.011), (0.014, 0.004)], radial_segs=18), math.pi),
        -0.120, 0.012, -0.242,
    ))
    bnc_ant = _uv_gold(translate_mesh(
        rotate_mesh_x(make_lathe_solid([(0.0, 0.007), (0.012, 0.007), (0.012, 0.0)], radial_segs=14), math.pi),
        -0.082, 0.012, -0.242,
    ))

    # Front instrument bezel with wide dual-pane 195 x 78 mm display cutout
    bx0, by0, bx1, by1 = SCR_CUTOUT
    bz_back = _bz_uv(translate_mesh(make_chamfered_box(0.376, 0.156, 0.018, top_front_chamfer=0.0024, bevel=0.0008, segments=2), 0.0, 0.0, 0.000))
    f_top = _bz_uv(translate_mesh(_slim_box(0.376, BEZEL_HH - by1, 0.006, 0.00045), 0.0, 0.5 * (BEZEL_HH + by1), 0.0135))
    f_bot = _bz_uv(translate_mesh(_slim_box(0.376, by0 - (-BEZEL_HH), 0.006, 0.00045), 0.0, 0.5 * (by0 - BEZEL_HH), 0.0135))
    f_l = _bz_uv(translate_mesh(_slim_box(bx0 - (-BEZEL_HW), SCR_H, 0.006, 0.00045), 0.5 * (-BEZEL_HW + bx0), SCR_CY, 0.0135))
    f_r = _bz_uv(translate_mesh(_slim_box(BEZEL_HW - bx1, SCR_H, 0.006, 0.00045), 0.5 * (bx1 + BEZEL_HW), SCR_CY, 0.0135))
    in_t = _uv_recess(translate_mesh(_slim_box(SCR_W + 0.005, 0.0028, 0.004, 0.00025), SCR_CX, by1 + 0.001, 0.0150))
    in_b = _uv_recess(translate_mesh(_slim_box(SCR_W + 0.005, 0.0028, 0.004, 0.00025), SCR_CX, by0 - 0.001, 0.0150))
    in_l = _uv_recess(translate_mesh(_slim_box(0.0028, SCR_H + 0.005, 0.004, 0.00025), bx0 - 0.001, SCR_CY, 0.0150))
    in_r = _uv_recess(translate_mesh(_slim_box(0.0028, SCR_H + 0.005, 0.004, 0.00025), bx1 + 0.001, SCR_CY, 0.0150))
    # Subtle glowing ring surround behind VFO flywheel
    vfo_ring = _uv_sdr_cyan(translate_mesh(make_lathe_solid([(0.0, 0.0315), (0.0022, 0.0315), (0.0022, 0.0290), (0.0, 0.0290)], radial_segs=56), 0.094, -0.016, 0.0158))

    mesh_chassis = merge_meshes([
        body, *fins, *feet, so239, bnc_ant,
        bz_back, f_top, f_bot, f_l, f_r,
        in_t, in_b, in_l, in_r,
    ])
    assert_ccw_outward(mesh_chassis, "tele-sdr-waterfall/mesh_chassis")
    assert_ccw_outward(vfo_ring, "tele-sdr-waterfall/mesh_accent_emitter")

    # Large weighted machined aluminum VFO flywheel (58 mm OD) with off-center 3D finger dimple
    vfo_prof = [(-0.004, 0.0290), (0.006, 0.0290), (0.008, 0.0268), (0.020, 0.0264), (0.023, 0.0242), (0.023, 0.0)]
    vfo_body = _uv_knurl_dark(make_lathe_solid(vfo_prof, radial_segs=56, knurl_amp=0.00042, knurl_r_range=(2, 3)))
    vfo_skirt = _uv_machined(translate_mesh(make_lathe_solid([(0.0222, 0.0232), (0.0244, 0.0232), (0.0244, 0.0)], radial_segs=56), 0.0, 0.0, 0.0))
    vfo_dimple_rim = _uv_machined(translate_mesh(make_lathe_solid([(0.0240, 0.0068), (0.0258, 0.0068), (0.0258, 0.0048), (0.0240, 0.0048)], radial_segs=56), 0.014, 0.009, 0.0))
    vfo_dimple_core = _uv_dimple_dark(translate_mesh(make_lathe_solid([(0.0242, 0.0049), (0.0254, 0.0049), (0.0254, 0.0)], radial_segs=18), 0.014, 0.009, 0.0))
    vfo_pip = _uv_sdr_cyan(translate_mesh(_slim_box(0.0022, 0.0072, 0.0014, 0.00015), 0.0, 0.0175, 0.0248))
    mesh_vfo = merge_meshes([vfo_body, vfo_skirt, vfo_dimple_rim, vfo_dimple_core, vfo_pip])
    assert_ccw_outward(mesh_vfo, "tele-sdr-waterfall/mesh_vfo")

    # Stepped concentric PBT / FILTER knobs (radius 8.5 mm -> 40 mm spacing -> zero overlap)
    k_body = _uv_knurl_dark(make_lathe_solid([(-0.003, 0.0085), (0.007, 0.0085), (0.008, 0.0062), (0.016, 0.0058), (0.016, 0.0)], radial_segs=56, knurl_amp=0.00022, knurl_r_range=(0, 1)))
    k_top = _uv_machined(translate_mesh(make_lathe_solid([(0.0156, 0.0048), (0.0170, 0.0048), (0.0170, 0.0)], radial_segs=56), 0.0, 0.0, 0.0))
    k_pip = _uv_amber_led(translate_mesh(_slim_box(0.0016, 0.0038, 0.0012, 0.00015), 0.0, 0.0028, 0.0172))
    mesh_pbt = merge_meshes([k_body, k_top, k_pip])
    assert_ccw_outward(mesh_pbt, "tele-sdr-waterfall/mesh_pbt")

    # Backlit MODE / BAND tactile keys
    btn_mode = merge_meshes([
        _uv_knurl_dark(_slim_box(0.020, 0.010, 0.0052, 0.0006)),
        _uv_amber_led(translate_mesh(_slim_box(0.012, 0.0018, 0.0011, 0.00015), 0.0, 0.0026, 0.0027)),
    ])
    btn_band = merge_meshes([
        _uv_knurl_dark(_slim_box(0.020, 0.010, 0.0052, 0.0006)),
        _uv_sdr_cyan(translate_mesh(_slim_box(0.012, 0.0018, 0.0011, 0.00015), 0.0, 0.0026, 0.0027)),
    ])
    assert_ccw_outward(btn_mode, "tele-sdr-waterfall/btn_mode")
    assert_ccw_outward(btn_band, "tele-sdr-waterfall/btn_band")

    mesh_display = offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0), 0.984, 0.968, 0.008, 0.016)
    mesh_glass = remap_glass_safe_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0))
    assert_ccw_outward(plinth, "tele-sdr-waterfall/plinth")
    assert_ccw_outward(mesh_display, "tele-sdr-waterfall/mesh_display")
    assert_ccw_outward(mesh_glass, "tele-sdr-waterfall/mesh_glass")

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_plinth", plinth, 1),
        GlbMeshSpec("mesh_vfo_cap", mesh_vfo, 0),
        GlbMeshSpec("mesh_pbt_cap", mesh_pbt, 0),
        GlbMeshSpec("mesh_btn_mode_cap", btn_mode, 0),
        GlbMeshSpec("mesh_btn_band_cap", btn_band, 0),
        GlbMeshSpec("mesh_sdr_display", mesh_display, 2),
        GlbMeshSpec("mesh_ar_glass", mesh_glass, 3),
        GlbMeshSpec("mesh_accent_emitter", vfo_ring, 0),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Accent_Emitter", 8, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_SDR", 6, (SCR_CX, SCR_CY, 0.0134)),
        GlbNodeSpec("Glass_AR_Screen", 7, (SCR_CX, SCR_CY, 0.0162)),
        GlbNodeSpec("Knob_Vfo", 2, (0.094, -0.016, 0.0190)),
        GlbNodeSpec("Knob_Pbt", 3, (0.074, 0.052, 0.0185)),
        GlbNodeSpec("Knob_Filter", 3, (0.114, 0.052, 0.0185)),
        GlbNodeSpec("Button_Mode", 4, (0.158, 0.040, 0.0176)),
        GlbNodeSpec("Button_Band", 5, (0.158, 0.002, 0.0176)),
    ]

    verify_uv_and_tilt_hygiene(
        "tele-sdr-waterfall",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_plinth", plinth, False),
            ("mesh_accent_emitter", vfo_ring, True),
            ("vfo_body", vfo_body, False),
            ("vfo_skirt", vfo_skirt, False),
            ("vfo_dimple_rim", vfo_dimple_rim, False),
            ("vfo_dimple_core", vfo_dimple_core, False),
            ("k_body", k_body, False),
            ("k_top", k_top, False),
            ("k_pip", k_pip, True),
            ("mesh_ar_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_display, SCR_CX, SCR_CY, 0.0134),
        pre_tilt_glass=translate_mesh(mesh_glass, SCR_CX, SCR_CY, 0.0162),
    )
    _assert_no_collider_overlap(meshes, nodes, "tele-sdr-waterfall")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"tele-sdr-waterfall instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "tele-sdr-waterfall.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] tele-sdr-waterfall.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_tele_sdr_waterfall()
