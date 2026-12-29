"""Standalone CAD forge script for AudioControl SA-3055 1/3-Octave RTA + The Epicenter Stack.

Independent competition trunk/console dual-chassis billet rack architecture (264 x 116 mm):
- Dark charcoal-carpeted IASCA/USACi mobile amplifier rack enclosure on the studio slate bench.
- Left & right machined clear-anodized billet aluminum vertical rack rails with 4 hex bolts.
- Upper SA-3055 chassis: calibrated dB SPL rotary switch, competition push switches, and
  300 individual physical 3D flat-top rectangular LED blocks (30 ISO 1/3-octave cols x 10 rows).
- Lower The Epicenter chassis: Para-Bass SWEEP & WIDE rotary knobs, RESTORATION/CONCERT buttons,
  and iconic central backlit glowing red "THE EPICENTER" logo badge driven by <80 Hz sub-bass.
"""
from __future__ import annotations

import io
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
    make_chamfered_box,
    make_display_quad,
    make_lathe_solid,
    merge_meshes,
    offset_scale_uv,
    remap_planar_uv_xy,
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

RACK_HALF_W = 0.110
RACK_HALF_H = 0.050
RTA_BEZEL_RECT = (-0.070, 0.009, 0.076, 0.0375)
EPI_BEZEL_RECT = (-0.028, -0.0385, 0.048, -0.0170)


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


def _uv_carpet(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.43, 0.31, 0.025, 0.53)


def _uv_slate(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.43, 0.31, 0.535, 0.53)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.075, 0.04, 0.02, 0.905)


def _uv_salmon_led(m: MeshData) -> MeshData:
    # Constant self-lit AudioControl salmon-red swatch u in [0.305..0.435], v in [0.895..0.955]
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.325, 0.905)


def _uv_billet(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.505, 0.905)


def _uv_white_ptr(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.665, 0.905)


def _uv_powder_black(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.04, 0.825, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.00022) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _make_30x10_rta_leds() -> MeshData:
    """Build 300 individual outward-CCW 3D flat-top rectangular LED blocks (5 visible faces each).

    UVs map directly into the inner 50% of each cell in Zone A of led_car_audiocontrol_eqs.wgsl
    so every solid-state LED lights discretely with zero neighbor bleed.
    """
    x0, x1 = -0.068, 0.074
    y0, y1 = 0.010, 0.036
    z_back, z_front = 0.0128, 0.0144
    pitch_x = (x1 - x0) / 30.0
    pitch_y = (y1 - y0) / 10.0
    hw = 0.00170  # 3.4 mm wide LED block
    hh = 0.00080  # 1.6 mm tall LED block

    positions_all: list[np.ndarray] = []
    uvs_all: list[np.ndarray] = []
    indices_all: list[np.ndarray] = []
    base = 0

    def add_quad(p0: list[float], p1: list[float], p2: list[float], p3: list[float],
                 uv0: list[float], uv1: list[float], uv2: list[float], uv3: list[float]) -> None:
        nonlocal base
        positions_all.append(np.array([p0, p1, p2, p3], dtype=np.float32))
        uvs_all.append(np.array([uv0, uv1, uv2, uv3], dtype=np.float32))
        indices_all.append(np.array([base, base + 1, base + 2, base, base + 2, base + 3], dtype=np.uint32))
        base += 4

    for col in range(30):
        cx = x0 + (col + 0.5) * pitch_x
        u_ctr = (22.0 + (col + 0.5) * (980.0 / 30.0)) / 1024.0
        u_half = (0.24 * (980.0 / 30.0)) / 1024.0
        u_l, u_r = u_ctr - u_half, u_ctr + u_half

        for row in range(10):
            cy = y0 + (row + 0.5) * pitch_y
            row_top = 9 - row
            v_ctr = (14.0 + (row_top + 0.5) * (144.0 / 10.0)) / 256.0
            v_half = (0.24 * (144.0 / 10.0)) / 256.0
            v_t, v_b = v_ctr - v_half, v_ctr + v_half

            xl, xr = cx - hw, cx + hw
            yb, yt = cy - hh, cy + hh

            # Front +Z flat-top LED face (CCW viewed from +Z)
            add_quad([xl, yb, z_front], [xr, yb, z_front], [xr, yt, z_front], [xl, yt, z_front],
                     [u_l, v_b], [u_r, v_b], [u_r, v_t], [u_l, v_t])
            # Top +Y side
            add_quad([xl, yt, z_front], [xr, yt, z_front], [xr, yt, z_back], [xl, yt, z_back],
                     [u_l, v_t], [u_r, v_t], [u_r, v_t], [u_l, v_t])
            # Bottom -Y side
            add_quad([xl, yb, z_back], [xr, yb, z_back], [xr, yb, z_front], [xl, yb, z_front],
                     [u_l, v_b], [u_r, v_b], [u_r, v_b], [u_l, v_b])
            # Right +X side
            add_quad([xr, yb, z_front], [xr, yb, z_back], [xr, yt, z_back], [xr, yt, z_front],
                     [u_r, v_b], [u_r, v_b], [u_r, v_t], [u_r, v_t])
            # Left -X side
            add_quad([xl, yb, z_back], [xl, yb, z_front], [xl, yt, z_front], [xl, yt, z_back],
                     [u_l, v_b], [u_l, v_b], [u_l, v_t], [u_l, v_t])

    pos = np.concatenate(positions_all, axis=0).astype(np.float32)
    uv = np.concatenate(uvs_all, axis=0).astype(np.float32)
    idx = np.concatenate(indices_all, axis=0).astype(np.uint32)
    nrm, tan = compute_weighted_normals_and_tangents(pos, uv, idx)
    return MeshData(pos, nrm, tan, uv, idx)


def _assert_no_collider_overlap(meshes: list[GlbMeshSpec], nodes: list[GlbNodeSpec], label: str) -> None:
    prefixes = ("Knob_", "Button_", "Fader_", "Touch_")
    aabbs: list[tuple[str, np.ndarray, np.ndarray]] = []
    for n in nodes:
        if not n.name.startswith(prefixes):
            continue
        pos = (
            meshes[n.mesh_index].mesh.positions * np.array(n.scale, dtype=np.float32)
            + np.array(n.translation, dtype=np.float32)
        )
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
    chassis_y0: float,
    chassis_y1: float,
    bezel_rect: tuple[float, float, float, float],
    min_clearance_m: float = 0.0051,
) -> None:
    def wx_to_px(x_m: float) -> float:
        return (0.012 + ((x_m + RACK_HALF_W) / (2.0 * RACK_HALF_W)) * 0.976) * size

    def wy_to_py(y_m: float) -> float:
        return (0.012 + ((RACK_HALF_H - y_m) / (2.0 * RACK_HALF_H)) * 0.464) * size

    bb = font.getbbox(text)
    tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
    tw_m = (tw_px / size) * ((2.0 * RACK_HALF_W) / 0.976)
    th_m = (th_px / size) * ((2.0 * RACK_HALF_H) / 0.464)
    x0, x1 = cx_m - tw_m * 0.5, cx_m + tw_m * 0.5
    y0, y1 = cy_m - th_m * 0.5, cy_m + th_m * 0.5

    if x0 + RACK_HALF_W < min_clearance_m or RACK_HALF_W - x1 < min_clearance_m:
        raise ValueError(f"audiocontrol silkscreen '{text}' too close to rack side edge")
    if y0 - chassis_y0 < min_clearance_m or chassis_y1 - y1 < min_clearance_m:
        raise ValueError(f"audiocontrol silkscreen '{text}' too close to chassis top/bottom edge: ({y0:.4f},{y1:.4f}) in [{chassis_y0:.4f},{chassis_y1:.4f}]")

    bx0, by0, bx1, by1 = bezel_rect
    dx = max(bx0 - x1, x0 - bx1, 0.0)
    dy = max(by0 - y1, y0 - by1, 0.0)
    dist = math.hypot(dx, dy)
    if dist < min_clearance_m:
        raise ValueError(f"audiocontrol silkscreen '{text}' clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm")

    draw.text(
        (wx_to_px(cx_m) - tw_px * 0.5 - bb[0], wy_to_py(cy_m) - th_px * 0.5 - bb[1]),
        text,
        fill=fill,
        font=font,
    )


def _bake_audiocontrol_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    u_f = (uu - 0.012) / 0.976
    v_f = (vv - 0.012) / 0.464
    wx = u_f * (2.0 * RACK_HALF_W) - RACK_HALF_W
    wy = RACK_HALF_H - v_f * (2.0 * RACK_HALF_H)

    coat = 0.58 * _value_noise(uu, vv, 140, 140, 3055) + 0.42 * _value_noise(uu, vv, 280, 280, 3061)
    micro = _value_noise(uu, vv, 220, 220, 3067)

    # Matte black powder-coated steel AudioControl fascia
    pv = 0.048 + (coat - 0.5) * 0.016 + (micro - 0.5) * 0.006
    r = pv * 0.98
    g = pv * 0.98
    b = pv * 1.02
    rough = np.clip(0.56 + (coat - 0.5) * 0.12, 0.42, 0.72)
    metal = np.full_like(uu, 0.35)
    ao = 0.90 + 0.10 * coat

    # Vibrant AudioControl salmon-red accent pinstripes on lower Epicenter chassis
    in_pin_top = (vv < 0.49) & (np.abs(wy - (-0.0052)) < 0.0007)
    in_pin_bot = (vv < 0.49) & (np.abs(wy - (-0.0468)) < 0.0007)
    r = np.where(in_pin_top | in_pin_bot, 0.94, r)
    g = np.where(in_pin_top | in_pin_bot, 0.22, g)
    b = np.where(in_pin_top | in_pin_bot, 0.20, b)
    rough = np.where(in_pin_top | in_pin_bot, 0.32, rough)
    metal = np.where(in_pin_top | in_pin_bot, 0.12, metal)

    # Dark recessed cavities for 30x10 RTA matrix and Epicenter badge
    in_rta = (wx > -0.070) & (wx < 0.076) & (wy > 0.009) & (wy < 0.0375) & (vv < 0.49)
    in_epi = (wx > -0.028) & (wx < 0.048) & (wy > -0.0385) & (wy < -0.0170) & (vv < 0.49)
    r = np.where(in_rta | in_epi, 0.008, r)
    g = np.where(in_rta | in_epi, 0.006, g)
    b = np.where(in_rta | in_epi, 0.008, b)
    ao = np.where(in_rta | in_epi, 0.18, ao)

    # Bottom-left island: dark charcoal acoustic trunk carpet
    is_carpet = (uu >= 0.012) & (uu <= 0.475) & (vv >= 0.515) & (vv <= 0.865)
    carp = 0.50 * _value_noise(uu, vv, 128, 128, 3079) + 0.32 * _value_noise(uu, vv, 256, 256, 3083) + 0.18 * micro
    cv = 0.040 + (carp - 0.5) * 0.022
    r = np.where(is_carpet, cv * 0.96, r)
    g = np.where(is_carpet, cv * 0.97, g)
    b = np.where(is_carpet, cv * 1.03, b)
    rough = np.where(is_carpet, np.clip(0.92 + (carp - 0.5) * 0.06, 0.85, 0.98), rough)
    metal = np.where(is_carpet, 0.02, metal)
    ao = np.where(is_carpet, 0.78 + 0.22 * carp, ao)

    # Bottom-right island: dark studio slate bench
    is_slate = (uu >= 0.515) & (uu <= 0.985) & (vv >= 0.515) & (vv <= 0.865)
    slate_fbm = 0.55 * _value_noise(uu, vv, 24, 24, 3089) + 0.30 * _value_noise(uu, vv, 64, 64, 3109) + 0.15 * micro
    sv = 0.052 + (slate_fbm - 0.5) * 0.014
    r = np.where(is_slate, sv * 0.94, r)
    g = np.where(is_slate, sv * 0.99, g)
    b = np.where(is_slate, sv * 1.08, b)
    rough = np.where(is_slate, np.clip(0.86 + (slate_fbm - 0.5) * 0.08, 0.78, 0.96), rough)
    metal = np.where(is_slate, 0.05, metal)
    ao = np.where(is_slate, 0.88 + 0.12 * slate_fbm, ao)

    # Auxiliary swatches strictly inside vv in [0.895..0.955]
    is_aux = (vv >= 0.895) & (vv <= 0.955)
    r = np.where(is_aux, 0.06, r)
    g = np.where(is_aux, 0.06, g)
    b = np.where(is_aux, 0.07, b)
    rough = np.where(is_aux, 0.45, rough)
    metal = np.where(is_aux, 0.42, metal)
    ao = np.where(is_aux, 1.0, ao)

    # Dynamic active jewel swatch u in [0.012..0.115]
    in_jwl = is_aux & (uu >= 0.012) & (uu < 0.115)
    r = np.where(in_jwl, 1.00, r)
    g = np.where(in_jwl, 0.22, g)
    b = np.where(in_jwl, 0.18, b)
    rough = np.where(in_jwl, 0.08, rough)
    metal = np.where(in_jwl, 0.04, metal)

    # Constant self-lit AudioControl salmon-red swatch u in [0.305..0.435] (#f03a34)
    in_red = is_aux & (uu >= 0.305) & (uu < 0.435)
    r = np.where(in_red, 0.941, r)
    g = np.where(in_red, 0.227, g)
    b = np.where(in_red, 0.204, b)
    rough = np.where(in_red, 0.12, rough)
    metal = np.where(in_red, 0.06, metal)

    # Machined clear-anodized billet aluminum rack rail swatch u in [0.490..0.610]
    in_bil = is_aux & (uu >= 0.490) & (uu < 0.610)
    bv = 0.72 + (_value_noise(uu, vv, 240, 14, 3119) - 0.5) * 0.08
    r = np.where(in_bil, bv * 0.98, r)
    g = np.where(in_bil, bv * 1.00, g)
    b = np.where(in_bil, bv * 1.04, b)
    rough = np.where(in_bil, 0.20, rough)
    metal = np.where(in_bil, 0.97, metal)

    # Crisp white pointer ink swatch u in [0.650..0.770]
    in_wh = is_aux & (uu >= 0.650) & (uu < 0.770)
    r = np.where(in_wh, 0.92, r)
    g = np.where(in_wh, 0.92, g)
    b = np.where(in_wh, 0.94, b)
    rough = np.where(in_wh, 0.28, rough)
    metal = np.where(in_wh, 0.10, metal)

    # Matte powder-coated black swatch u in [0.810..0.955]
    in_pb = is_aux & (uu >= 0.810) & (uu <= 0.955)
    r = np.where(in_pb, 0.045, r)
    g = np.where(in_pb, 0.045, g)
    b = np.where(in_pb, 0.052, b)
    rough = np.where(in_pb, 0.56, rough)
    metal = np.where(in_pb, 0.32, metal)

    h_all = np.where(is_carpet, carp * 0.92, np.where(is_slate, slate_fbm * 0.28, coat * 0.45 + micro * 0.20))
    ar_img = Image.fromarray(_pack_rgba8(r, g, b, rough), mode="RGBA")
    draw = ImageDraw.Draw(ar_img)
    f_brand = _load_font(10)
    red_ink = (242, 60, 52, 245)
    white_ink = (238, 240, 244, 240)

    # Upper SA-3055 fascia spans y in [+0.004..+0.050] (top bezel = +0.0375)
    _draw_silkscreen_checked(draw, size, "AudioControl", -0.068, 0.0438, f_brand, red_ink, 0.004, 0.050, RTA_BEZEL_RECT)
    _draw_silkscreen_checked(draw, size, "SA-3055  ·  1/3 OCTAVE RTA", 0.032, 0.0438, f_brand, white_ink, 0.004, 0.050, RTA_BEZEL_RECT)

    # Lower Epicenter fascia spans y in [-0.048..-0.004] (top bezel = -0.0170)
    _draw_silkscreen_checked(draw, size, "PARA-BASS", -0.068, -0.0106, f_brand, white_ink, -0.048, -0.004, EPI_BEZEL_RECT)
    _draw_silkscreen_checked(draw, size, "BASS RESTORATION", 0.022, -0.0106, f_brand, red_ink, -0.048, -0.004, EPI_BEZEL_RECT)

    buf = io.BytesIO()
    ar_img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.46)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_car_audiocontrol_eqs() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_audiocontrol_atlas(1024)
    disp_ar = _utility_png(0.010, 0.005, 0.006, 0.16, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.018, 0.006, 0.008, 0.16, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_ac_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_ac_hardware", atlas_ar, atlas_nm, (0.98, 0.98, 0.99, 1.0), 0.72, 0.34),
        GlbMaterialSpec("mat_display_led", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.18, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_acrylic_glass", glass_ar, glass_nm, (0.02, 0.008, 0.01, 0.16), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # Studio slate bench + carpeted IASCA competition trunk rack enclosure
    bench = _uv_slate(translate_mesh(make_chamfered_box(0.380, 0.014, 0.256, top_front_chamfer=0.0028, bevel=0.0014, segments=2), 0.0, -0.068, -0.042))
    rack_box = _uv_carpet(translate_mesh(make_chamfered_box(0.264, 0.116, 0.156, top_front_chamfer=0.008, bevel=0.0026, segments=2), 0.0, 0.0, -0.072))

    # Clear-anodized billet aluminum vertical rack rails + 4 hex rack-mount bolts
    rail_l = _uv_billet(translate_mesh(make_chamfered_box(0.012, 0.108, 0.012, top_front_chamfer=0.0014, bevel=0.0006, segments=2), -0.116, 0.0, 0.010))
    rail_r = _uv_billet(translate_mesh(make_chamfered_box(0.012, 0.108, 0.012, top_front_chamfer=0.0014, bevel=0.0006, segments=2), 0.116, 0.0, 0.010))
    bolt_prof = [(-0.0012, 0.0032), (0.0022, 0.0032), (0.0026, 0.0024), (0.0026, 0.0)]
    bolts = [
        _uv_powder_black(translate_mesh(make_lathe_solid(bolt_prof, radial_segs=6), bx, by, 0.0168))
        for bx in (-0.116, 0.116)
        for by in (0.036, -0.036)
    ]

    def _rack_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -RACK_HALF_W, RACK_HALF_W, -RACK_HALF_H, RACK_HALF_H), 0.976, 0.464, 0.012, 0.012)

    # Upper SA-3055 fascia (220 x 46 mm centered y=+0.027) & Lower Epicenter fascia (220 x 44 mm centered y=-0.026)
    up_fascia = _rack_uv(translate_mesh(make_chamfered_box(0.220, 0.046, 0.010, top_front_chamfer=0.0010, bevel=0.0004, segments=2), 0.0, 0.027, 0.0072))
    lo_fascia = _rack_uv(translate_mesh(make_chamfered_box(0.220, 0.044, 0.010, top_front_chamfer=0.0010, bevel=0.0004, segments=2), 0.0, -0.026, 0.0072))

    # Recessed steel bezel framing the 30x10 RTA matrix (x[-0.070..+0.076], y[+0.009..+0.0375])
    rta_bezel = _uv_powder_black(
        make_recessed_bezel_rim(0.1456, 0.0276, rim_w=0.0018, depth=0.0028, cx=0.003, cy=0.0230, cz=0.0138, chamfer=0.0004)
    )
    ep_bezel = _uv_powder_black(
        make_recessed_bezel_rim(0.0748, 0.0208, rim_w=0.0018, depth=0.0026, cx=0.010, cy=-0.0278, cz=0.0138, chamfer=0.0004)
    )

    mesh_chassis = merge_meshes([
        bench, rack_box, rail_l, rail_r, *bolts,
        up_fascia, lo_fascia,
        rta_bezel, ep_bezel,
    ])
    assert_ccw_outward(mesh_chassis, "car-audiocontrol-eqs/mesh_chassis")

    # SA-3055 calibrated dB SPL rotary switch knob with crisp white pointer blade
    spl_prof = [(-0.0038, 0.0076), (0.0038, 0.0076), (0.0056, 0.0066), (0.0058, 0.0044), (0.0050, 0.0014), (0.0052, 0.0)]
    spl_body = _uv_powder_black(make_lathe_solid(spl_prof, radial_segs=56))
    spl_ptr = _uv_white_ptr(translate_mesh(_slim_box(0.0014, 0.0052, 0.0014, 0.00015), 0.0, 0.0024, 0.0056))
    mesh_knob_spl = merge_meshes([spl_body, spl_ptr])
    assert_ccw_outward(mesh_knob_spl, "car-audiocontrol-eqs/mesh_knob_spl")

    # Epicenter Para-Bass SWEEP & WIDE fluted rotary knobs with salmon-red indicator cap
    pb_prof = [(-0.0038, 0.0072), (0.0036, 0.0072), (0.0054, 0.0062), (0.0056, 0.0042), (0.0048, 0.0012), (0.0050, 0.0)]
    pb_body = _uv_powder_black(make_lathe_solid(pb_prof, radial_segs=56, knurl_amp=0.00024, knurl_r_range=(0, 1)))
    pb_cap = _uv_salmon_led(translate_mesh(_slim_box(0.0013, 0.0036, 0.0012, 0.00012), 0.0, 0.0024, 0.0054))
    mesh_knob_para = merge_meshes([pb_body, pb_cap])
    assert_ccw_outward(mesh_knob_para, "car-audiocontrol-eqs/mesh_knob_para")

    # Discrete competition push-switch button
    b_body = _uv_powder_black(_slim_box(0.0060, 0.0036, 0.0032, 0.0004))
    b_led = _uv_salmon_led(translate_mesh(_slim_box(0.0034, 0.0008, 0.0009, 0.0001), 0.0, 0.0009, 0.0016))
    b_jwl = _uv_jewel(translate_mesh(_slim_box(0.0018, 0.0007, 0.0009, 0.0001), 0.0, -0.0007, 0.0016))
    mesh_btn = merge_meshes([b_body, b_led, b_jwl])
    assert_ccw_outward(mesh_btn, "car-audiocontrol-eqs/mesh_btn")

    # 300 individual physical 3D flat-top rectangular LED blocks (1 draw call!)
    mesh_rta_leds = _make_30x10_rta_leds()
    assert_ccw_outward(mesh_rta_leds, "car-audiocontrol-eqs/mesh_rta_leds")

    # Central glowing backlit "THE EPICENTER" emblem mapped strictly to Zone B (v in [0.695..0.960])
    mesh_epi_badge = offset_scale_uv(make_display_quad(0.074, 0.020, 0.0), 0.94, 0.265, 0.03, 0.695)
    assert_ccw_outward(mesh_epi_badge, "car-audiocontrol-eqs/mesh_epi_badge")

    mesh_glass_epi = remap_glass_safe_uv(make_display_quad(0.0748, 0.0208, 0.0))
    mesh_glass_rta = remap_glass_safe_uv(make_display_quad(0.1456, 0.0276, 0.0))
    assert_ccw_outward(mesh_glass_epi, "car-audiocontrol-eqs/mesh_glass_epi")
    assert_ccw_outward(mesh_glass_rta, "car-audiocontrol-eqs/mesh_glass_rta")

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_btn_cap", mesh_btn, 1),
        GlbMeshSpec("mesh_knob_spl_cap", mesh_knob_spl, 1),
        GlbMeshSpec("mesh_knob_para_cap", mesh_knob_para, 1),
        GlbMeshSpec("mesh_rta_leds_300", mesh_rta_leds, 2),
        GlbMeshSpec("mesh_epicenter_badge", mesh_epi_badge, 2),
        GlbMeshSpec("mesh_epicenter_glass", mesh_glass_epi, 3),
        GlbMeshSpec("mesh_rta_glass", mesh_glass_rta, 3),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Upper_RTA_LEDs", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Upper_RTA_Pane", 7, (0.0030, 0.0230, 0.0154)),
        GlbNodeSpec("Display_Lower_Epicenter", 5, (0.010, -0.0278, 0.0128)),
        GlbNodeSpec("Glass_Lower_Epicenter_Pane", 6, (0.010, -0.0278, 0.0146)),
        GlbNodeSpec("Knob_SplRange", 2, (-0.089, 0.0230, 0.0160)),
        GlbNodeSpec("Button_Source", 1, (0.092, 0.0320, 0.0142)),
        GlbNodeSpec("Button_Flat", 1, (0.092, 0.0130, 0.0142)),
        GlbNodeSpec("Knob_Sweep", 3, (-0.084, -0.0260, 0.0160)),
        GlbNodeSpec("Knob_Wide", 3, (-0.052, -0.0260, 0.0160)),
        GlbNodeSpec("Button_Epicenter", 1, (0.068, -0.0260, 0.0142)),
        GlbNodeSpec("Button_Surround", 1, (0.092, -0.0260, 0.0142)),
    ]

    verify_uv_and_tilt_hygiene(
        "car-audiocontrol-eqs",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("spl_body", spl_body, False),
            ("spl_ptr", spl_ptr, False),
            ("pb_body", pb_body, False),
            ("pb_cap", pb_cap, True),
            ("b_body", b_body, False),
            ("b_led", b_led, True),
            ("b_jwl", b_jwl, True),
            ("mesh_epicenter_glass", mesh_glass_epi, False),
            ("mesh_rta_glass", mesh_glass_rta, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_epi_badge, 0.010, -0.0278, 0.0128),
        pre_tilt_glass=translate_mesh(mesh_glass_epi, 0.010, -0.0278, 0.0146),
    )
    _assert_no_collider_overlap(meshes, nodes, "car-audiocontrol-eqs")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"car-audiocontrol-eqs instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "car-audiocontrol-eqs.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] car-audiocontrol-eqs.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_car_audiocontrol_eqs()
