"""Standalone CAD forge script for Pioneer CDJ-3000 Style Tri-Band RGB Deck Bridge.

Forges `assets/models/rgb-waveform.glb` (330 x 115 x 240 mm angled club upper display console):
- Matte club-black brushed aluminum display bridge tilted at -20 deg on twin cast stanchions.
- Recessed 9" (216 x 72 mm, 3:1) AR glass screen for scrolling tri-band mirrored RGB waveform.
- Top-bezel phase-meter LED bricks (`mat_backlit_led`).
- Left wing: circular amber `Button_Cue` and emerald `Button_Play` transport halo buttons.
- Right wing: knurled `Knob_BrowseZoom` rotary encoder & `Button_BeatSync` key.
- Rear Pro-DJ Link RJ45 + coaxial bulkhead hardware visible on askew orbit.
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

TILT_RAD = math.radians(-20.0)
PIVOT_Y = 0.008
PANEL_HW = 0.165
PANEL_HH = 0.056
SCR_CX = 0.0
SCR_CY = -0.002
SCR_W = 0.216
SCR_H = 0.072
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


def _uv_club_body(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.42, 0.30, 0.025, 0.54)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.42, 0.30, 0.545, 0.54)


# Utility swatch strips inside vv in [0.90..0.95]
def _uv_cue_amber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.330, 0.905)


def _uv_play_emerald(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.145, 0.905)


def _uv_spun_silver(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.075, 0.04, 0.208, 0.905)


def _uv_dark_cap(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.865, 0.905)


def _uv_sync_cyan(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.505, 0.905)


def _uv_recess(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.625, 0.905)


def _uv_chrome(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.745, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.00035) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _tilt_pos(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
    c, s = math.cos(TILT_RAD), math.sin(TILT_RAD)
    return (lx, PIVOT_Y + c * ly - s * lz, s * ly + c * lz)


def _tilt_quat() -> tuple[float, float, float, float]:
    return (math.sin(TILT_RAD * 0.5), 0.0, 0.0, math.cos(TILT_RAD * 0.5))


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
    prefixes = ("Knob_", "Button_", "Fader_", "Touch_")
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
        return (0.016 + ((x_m + PANEL_HW) / (2.0 * PANEL_HW)) * 0.968) * size

    def wy_to_py(y_m: float) -> float:
        return (0.016 + ((PANEL_HH - y_m) / (2.0 * PANEL_HH)) * 0.464) * size

    bb = font.getbbox(text)
    tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
    tw_m = (tw_px / size) * ((2.0 * PANEL_HW) / 0.968)
    th_m = (th_px / size) * ((2.0 * PANEL_HH) / 0.464)
    x0, x1 = cx_m - tw_m * 0.5, cx_m + tw_m * 0.5
    y0, y1 = cy_m - th_m * 0.5, cy_m + th_m * 0.5

    if (
        x0 + PANEL_HW < min_clearance_m
        or PANEL_HW - x1 < min_clearance_m
        or y0 + PANEL_HH < min_clearance_m
        or PANEL_HH - y1 < min_clearance_m
    ):
        raise ValueError(f"rgb-waveform silkscreen '{text}' too close to bezel edge")

    bx0, by0, bx1, by1 = cutout
    dist = math.hypot(max(bx0 - x1, x0 - bx1, 0.0), max(by0 - y1, y0 - by1, 0.0))
    if dist < min_clearance_m:
        raise ValueError(f"rgb-waveform silkscreen '{text}' cutout clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm")

    draw.text(
        (wx_to_px(cx_m) - tw_px * 0.5 - bb[0], wy_to_py(cy_m) - th_px * 0.5 - bb[1]),
        text,
        fill=fill,
        font=font,
    )


def _bake_cdj_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.65 * _value_noise(uu, vv, 8, 220, 811) + 0.35 * _value_noise(uu, vv, 28, 180, 821)
    micro = _value_noise(uu, vv, 96, 96, 823)

    base = 0.075 + (streak - 0.5) * 0.022
    r, g, b = base * 0.94, base * 0.98, base * 1.08
    rough = np.clip(0.28 + (streak - 0.5) * 0.09, 0.18, 0.40)
    metal = np.full_like(uu, 0.88)
    ao = 0.90 + 0.10 * micro

    in_face = vv < 0.495
    u_face = np.clip((uu - 0.016) / 0.968, 0.0, 1.0)
    v_face = np.clip((vv - 0.016) / 0.464, 0.0, 1.0)
    wx = u_face * (2.0 * PANEL_HW) - PANEL_HW
    wy = PANEL_HH - v_face * (2.0 * PANEL_HH)

    in_scr = (
        in_face
        & (wx > SCR_CUTOUT[0] - 0.006)
        & (wx < SCR_CUTOUT[2] + 0.006)
        & (wy > SCR_CUTOUT[1] - 0.006)
        & (wy < SCR_CUTOUT[3] + 0.006)
    )
    ao = np.where(in_scr, 0.45, ao)

    in_rub = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_rub, 0.048 + (micro - 0.5) * 0.010, r)
    g = np.where(in_rub, 0.052 + (micro - 0.5) * 0.010, g)
    b = np.where(in_rub, 0.060 + (micro - 0.5) * 0.012, b)
    rough = np.where(in_rub, 0.90, rough)
    metal = np.where(in_rub, 0.04, metal)

    in_sw = (vv >= 0.89) & (vv <= 0.96)
    swatches = [
        (0.135, 0.200, (0.12, 0.94, 0.48), 0.15, 0.22),  # PLAY emerald halo
        (0.202, 0.290, (0.76, 0.79, 0.84), 0.96, 0.18),  # spun silver cap (<= 0.290 safe)
        (0.315, 0.425, (1.00, 0.62, 0.10), 0.15, 0.22),  # CUE amber halo (emissive UV zone)
        (0.495, 0.595, (0.18, 0.76, 1.00), 0.18, 0.22),  # BEAT SYNC cyan
        (0.615, 0.715, (0.03, 0.04, 0.06), 0.20, 0.55),  # dark recess
        (0.735, 0.835, (0.68, 0.71, 0.76), 0.96, 0.18),  # chrome rear RJ45/RCA
        (0.855, 0.955, (0.11, 0.12, 0.15), 0.45, 0.36),  # dark anodized cap (non-emissive)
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
    f_lbl = _load_font(12)
    f_sm = _load_font(10)
    white = (232, 238, 246, 255)
    amber = (255, 176, 52, 255)
    emerald = (90, 255, 168, 255)
    cyan = (110, 218, 255, 255)

    _draw_silkscreen_checked(draw, size, "CDJ-3000  TRI-BAND DECK", -0.048, -0.047, f_lbl, white, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "PRO DJ LINK", 0.068, -0.047, f_sm, cyan, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "CUE", -0.136, 0.043, f_sm, amber, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "PLAY", -0.136, -0.045, f_sm, emerald, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "BROWSE", 0.136, 0.043, f_sm, white, SCR_CUTOUT)
    _draw_silkscreen_checked(draw, size, "SYNC", 0.136, -0.045, f_sm, cyan, SCR_CUTOUT)

    ar_png = _encode_png_bytes(np.array(img, dtype=np.uint8))
    nx, ny = _height_to_normal_rg(streak * 0.75 + micro * 0.25, 0.85)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_slate_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.56 * _value_noise(uu, vv, 20, 20, 839) + 0.44 * _value_noise(uu, vv, 64, 64, 853)
    base = 0.044 + (n - 0.5) * 0.011
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.94, base * 0.98, base * 1.08, np.clip(0.89 + (n - 0.5) * 0.08, 0.8, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.30), np.full_like(uu, 0.03), 0.90 + 0.10 * n)),
    )


def _bake_phase_led(size: int = 64) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    # 4 crisp club phase-meter brick tones across U
    r = np.where(uu < 0.25, 0.12, np.where(uu < 0.50, 0.16, np.where(uu < 0.75, 1.00, 1.00)))
    g = np.where(uu < 0.25, 0.88, np.where(uu < 0.50, 0.96, np.where(uu < 0.75, 0.68, 0.18)))
    b = np.where(uu < 0.25, 1.00, np.where(uu < 0.50, 0.56, np.where(uu < 0.75, 0.14, 0.22)))
    return (
        _encode_png_bytes(_pack_rgba8(r, g, b, np.full_like(uu, 0.18))),
        _encode_png_bytes(_pack_rgba8(np.full_like(uu, 0.5), np.full_like(uu, 0.5), np.full_like(uu, 0.05), np.full_like(uu, 1.0))),
    )


def forge_rgb_waveform() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_cdj_atlas(1024)
    bench_ar, bench_nm = _bake_slate_bench(256)
    led_ar, led_nm = _bake_phase_led(64)
    disp_ar = _utility_png(0.02, 0.03, 0.06, 0.16, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.05, 0.09, 0.16, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_cdj_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.05, 1.0),
        GlbMaterialSpec("mat_backlit_led", led_ar, led_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.18, (0.9, 0.9, 0.9)),
        GlbMaterialSpec("mat_rgb_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.16, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_ar_glass", glass_ar, glass_nm, (0.02, 0.05, 0.10, 0.16), 0.0, 0.04, (0.0, 0.0, 0.0), "BLEND"),
    ]

    def _bz_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -PANEL_HW, PANEL_HW, -PANEL_HH, PANEL_HH), 0.968, 0.464, 0.016, 0.016)

    plinth = clamp_non_emissive_uv(translate_mesh(make_beveled_box(0.540, 0.020, 0.360, 0.0022, segments=2), 0.0, -0.068, -0.072))

    # Twin cast side stanchions & deep club console rear deck housing (330 x 115 x 240 mm)
    st_l = _uv_club_body(translate_mesh(make_chamfered_box(0.032, 0.064, 0.188, 0.012, 0.0025, segments=2), -0.146, -0.025, -0.105))
    st_r = _uv_club_body(translate_mesh(make_chamfered_box(0.032, 0.064, 0.188, 0.012, 0.0025, segments=2), 0.146, -0.025, -0.105))
    base_deck = _uv_club_body(translate_mesh(make_beveled_box(0.326, 0.026, 0.180, 0.0025, segments=2), 0.0, -0.041, -0.108))
    rear_hump = _uv_club_body(translate_mesh(make_beveled_box(0.270, 0.064, 0.106, 0.003, segments=2), 0.0, -0.002, -0.128))
    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.036, 0.010, 0.036, 0.001, 0.001, segments=1), sx * 0.132, -0.053, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.036, -0.168)
    ]
    # Rear Pro-DJ Link RJ45 + coaxial RCA jack hardware visible on askew orbit
    rj45 = _uv_chrome(translate_mesh(_slim_box(0.018, 0.014, 0.010, 0.0005), -0.060, -0.018, -0.184))
    rca_l = _uv_chrome(translate_mesh(
        rotate_mesh_x(make_lathe_solid([(0.0, 0.0048), (0.008, 0.0048), (0.008, 0.0)], radial_segs=14), math.pi),
        0.032, -0.018, -0.181,
    ))
    rca_r = _uv_chrome(translate_mesh(
        rotate_mesh_x(make_lathe_solid([(0.0, 0.0048), (0.008, 0.0048), (0.008, 0.0)], radial_segs=14), math.pi), 0.052, -0.018, -0.181))

    # Tilted upper display bridge console (-20 deg around X)
    bx0, by0, bx1, by1 = SCR_CUTOUT
    panel_parts = [
        _bz_uv(translate_mesh(make_chamfered_box(0.330, 0.112, 0.034, top_front_chamfer=0.004, bevel=0.0016, segments=2), 0.0, 0.0, -0.010)),
        _bz_uv(translate_mesh(_slim_box(0.330, PANEL_HH - by1, 0.007, 0.0005), 0.0, 0.5 * (PANEL_HH + by1), 0.009)),
        _bz_uv(translate_mesh(_slim_box(0.330, by0 - (-PANEL_HH), 0.007, 0.0005), 0.0, 0.5 * (by0 - PANEL_HH), 0.009)),
        _bz_uv(translate_mesh(_slim_box(bx0 - (-PANEL_HW), SCR_H, 0.007, 0.0005), 0.5 * (-PANEL_HW + bx0), SCR_CY, 0.009)),
        _bz_uv(translate_mesh(_slim_box(PANEL_HW - bx1, SCR_H, 0.007, 0.0005), 0.5 * (bx1 + PANEL_HW), SCR_CY, 0.009)),
        # Inner dark screen recess (0.4 mm chamfered bezel)
        _uv_recess(make_recessed_bezel_rim(SCR_W, SCR_H, rim_w=0.0026, depth=0.004, cx=SCR_CX, cy=SCR_CY, cz=0.0105, chamfer=0.0004)),
    ]
    halo_em = merge_meshes([
        _uv_cue_amber(translate_mesh(make_lathe_solid([(0.0, 0.0155), (0.0026, 0.0155), (0.0026, 0.0128), (0.0, 0.0128)], radial_segs=56), -0.136, 0.018, 0.0122)),
        _uv_play_emerald(translate_mesh(make_lathe_solid([(0.0, 0.0155), (0.0026, 0.0155), (0.0026, 0.0128), (0.0, 0.0128)], radial_segs=56), -0.136, -0.022, 0.0122)),
    ])
    mesh_accent_emitter = translate_mesh(rotate_mesh_x(halo_em, TILT_RAD), 0.0, PIVOT_Y, 0.0)
    assert_ccw_outward(mesh_accent_emitter, "rgb-waveform/mesh_accent_emitter")
    tilted_panel = translate_mesh(rotate_mesh_x(merge_meshes(panel_parts), TILT_RAD), 0.0, PIVOT_Y, 0.0)
    mesh_chassis = merge_meshes([st_l, st_r, base_deck, rear_hump, *feet, rj45, rca_l, rca_r, tilted_panel])
    assert_ccw_outward(mesh_chassis, "rgb-waveform/mesh_chassis")

    # 4 top-bezel backlit phase-meter LED bricks
    led_bricks = []
    for i in range(4):
        lx = -0.066 + i * 0.044
        b_mesh = translate_mesh(_slim_box(0.036, 0.0045, 0.0032, 0.0003), lx, 0.045, 0.0124)
        led_bricks.append(offset_scale_uv(_normalize_uv(b_mesh), 0.20, 0.80, 0.025 + i * 0.25, 0.10))
    mesh_leds = translate_mesh(rotate_mesh_x(merge_meshes(led_bricks), TILT_RAD), 0.0, PIVOT_Y, 0.0)
    assert_ccw_outward(mesh_leds, "rgb-waveform/mesh_leds")

    # Circular silver-spun club transport buttons (CUE / PLAY) built in local +Z space
    btn_cue = merge_meshes([
        _uv_spun_silver(make_lathe_solid([(-0.003, 0.0122), (0.0045, 0.0122), (0.0058, 0.0108), (0.0058, 0.0)], radial_segs=56)),
        _uv_cue_amber(translate_mesh(make_lathe_solid([(0.0055, 0.0094), (0.0063, 0.0094), (0.0063, 0.0076), (0.0055, 0.0076)], radial_segs=56), 0.0, 0.0, 0.0)),
    ])
    btn_play = merge_meshes([
        _uv_spun_silver(make_lathe_solid([(-0.003, 0.0122), (0.0045, 0.0122), (0.0058, 0.0108), (0.0058, 0.0)], radial_segs=56)),
        _uv_play_emerald(translate_mesh(make_lathe_solid([(0.0055, 0.0094), (0.0063, 0.0094), (0.0063, 0.0076), (0.0055, 0.0076)], radial_segs=56), 0.0, 0.0, 0.0)),
    ])
    btn_sync = merge_meshes([
        _uv_dark_cap(_slim_box(0.022, 0.012, 0.006, 0.0007)),
        _uv_sync_cyan(translate_mesh(_slim_box(0.014, 0.0022, 0.0012, 0.0002), 0.0, 0.0032, 0.0030)),
    ])
    knob_zoom = merge_meshes([
        _uv_dark_cap(make_lathe_solid([(-0.003, 0.0112), (0.012, 0.0108), (0.014, 0.0094), (0.014, 0.0)], radial_segs=56, knurl_amp=0.00028, knurl_r_range=(0, 1))),
        _uv_spun_silver(translate_mesh(make_lathe_solid([(0.0135, 0.0072), (0.0150, 0.0072), (0.0150, 0.0)], radial_segs=56), 0.0, 0.0, 0.0)),
        _uv_sync_cyan(translate_mesh(_slim_box(0.0018, 0.0052, 0.0014, 0.00015), 0.0, 0.0052, 0.0152)),
    ])

    mesh_screen = translate_mesh(
        rotate_mesh_x(
            translate_mesh(
                offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0080), 0.984, 0.968, 0.008, 0.016),
                SCR_CX, SCR_CY, 0.0,
            ),
            TILT_RAD,
        ),
        0.0, PIVOT_Y, 0.0,
    )
    pre_tilt_screen = translate_mesh(offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0080), 0.984, 0.968, 0.008, 0.016), SCR_CX, SCR_CY, 0.0)
    pre_tilt_glass = translate_mesh(remap_glass_safe_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0112)), SCR_CX, SCR_CY, 0.0)
    mesh_glass = translate_mesh(rotate_mesh_x(pre_tilt_glass, TILT_RAD), 0.0, PIVOT_Y, 0.0)

    for nm, m in [("plinth", plinth), ("btn_cue", btn_cue), ("btn_play", btn_play), ("btn_sync", btn_sync), ("knob_zoom", knob_zoom), ("screen", mesh_screen), ("glass", mesh_glass)]:
        assert_ccw_outward(m, f"rgb-waveform/{nm}")

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_plinth", plinth, 1),
        GlbMeshSpec("mesh_phase_leds_emitter", mesh_leds, 2),
        GlbMeshSpec("mesh_btn_cue_cap", btn_cue, 0),
        GlbMeshSpec("mesh_btn_play_cap", btn_play, 0),
        GlbMeshSpec("mesh_knob_zoom_cap", knob_zoom, 0),
        GlbMeshSpec("mesh_btn_sync_cap", btn_sync, 0),
        GlbMeshSpec("mesh_rgb_display", mesh_screen, 3),
        GlbMeshSpec("mesh_ar_glass", mesh_glass, 4),
        GlbMeshSpec("mesh_accent_emitter", mesh_accent_emitter, 0),
    ]

    tq = _tilt_quat()
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Accent_Emitter", 9, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Phase_Meter_LEDs", 2, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_RGB_Deck", 7, _tilt_pos(SCR_CX, SCR_CY, 0.0)),
        GlbNodeSpec("Glass_AR_Screen", 8, _tilt_pos(SCR_CX, SCR_CY, 0.0)),
        GlbNodeSpec("Button_Cue", 3, _tilt_pos(-0.136, 0.018, 0.0142), rotation=tq),
        GlbNodeSpec("Button_Play", 4, _tilt_pos(-0.136, -0.022, 0.0142), rotation=tq),
        GlbNodeSpec("Knob_BrowseZoom", 5, _tilt_pos(0.136, 0.018, 0.0156), rotation=tq),
        GlbNodeSpec("Button_BeatSync", 6, _tilt_pos(0.136, -0.022, 0.0148), rotation=tq),
    ]
    # Wait: Display_RGB_Deck and Glass_AR_Screen already baked tilt+PIVOT_Y in vertices!
    # Fix their node translation back to origin (0,0,0) so they sit flush inside the recessed cutout.
    nodes[3] = GlbNodeSpec("Display_RGB_Deck", 7, (0.0, 0.0, 0.0))
    nodes[4] = GlbNodeSpec("Glass_AR_Screen", 8, (0.0, 0.0, 0.0))

    verify_uv_and_tilt_hygiene(
        "rgb-waveform",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_plinth", plinth, False),
            ("mesh_phase_leds_emitter", mesh_leds, True),
            ("mesh_accent_emitter", mesh_accent_emitter, True),
            ("mesh_ar_glass", mesh_glass, False),
        ],
        pre_tilt_screen=pre_tilt_screen,
        pre_tilt_glass=pre_tilt_glass,
    )
    _assert_no_collider_overlap(meshes, nodes, "rgb-waveform")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"rgb-waveform instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "rgb-waveform.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] rgb-waveform.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_rgb_waveform()
