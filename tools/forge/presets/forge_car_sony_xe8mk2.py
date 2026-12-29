"""Standalone CAD forge script for Sony XE-8MkII 1-DIN Digital Synthesized VFD Spectrum Equalizer.

Independent 1-DIN architecture:
- Late-1980s Sony Mobile dark-anodized electronic graphic equalizer seated in a sculpted
  satin-carbon console pod on a dark studio slate bench.
- Wide left/center recessed smoked-acrylic VFD window (96 x 19.6 mm) displaying 8 cyan
  frequency bands + coral-red SUB column.
- Right-hand sculpted vertical BAND (left/right) and LEVEL (up/down) rocker clusters.
- Lower rail: DEFEAT, SUBWOOFER, VOCAL, JAZZ, ROCK, FLAT preset keys with pinpoint LED pips.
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
    make_chamfered_box,
    make_display_quad,
    merge_meshes,
    offset_scale_uv,
    remap_planar_uv_xy,
    rotate_mesh_x,
    translate_mesh,
)
from cad_lib import (
    make_recessed_bezel_rim,
    remap_glass_safe_uv,
    verify_uv_and_tilt_hygiene,
)
from cad_lib.din_sculpt import (
    make_hex_bolt,
    make_louvered_din_chassis,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise

# Raised VFD bezel outer rectangle (meters in DIN fascia frame)
VFD_BEZEL_RECT = (-0.0775, -0.0098, 0.0215, 0.0118)
DIN_HALF_W = 0.090
DIN_HALF_H = 0.025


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


def _uv_sleeve(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.43, 0.31, 0.025, 0.53)


def _uv_dark_recess(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.43, 0.31, 0.535, 0.53)


def _uv_jewel(m: MeshData) -> MeshData:
    # Dynamic jewel UV patch strictly inside u < 0.12, v in (0.88, 0.97) with >= 16px pad
    return offset_scale_uv(_normalize_uv(m), 0.075, 0.04, 0.02, 0.905)


def _uv_amber_led(m: MeshData) -> MeshData:
    # Constant self-lit LED swatch u in [0.30, 0.44), v in (0.88, 0.97)
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.325, 0.905)


def _uv_titanium(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.505, 0.905)


def _uv_green_pip(m: MeshData) -> MeshData:
    # Non-amber static emerald accent swatch u in [0.65..0.77], v in [0.89..0.96]
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.665, 0.905)


def _uv_gold_rca(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.06, 0.04, 0.815, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.055, 0.04, 0.900, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.00022) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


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
    bezel_rect: tuple[float, float, float, float],
    min_clearance_m: float = 0.0051,
) -> None:
    def wx_to_px(x_m: float) -> float:
        return (0.012 + ((x_m + 0.090) / 0.180) * 0.976) * size

    def wy_to_py(y_m: float) -> float:
        return (0.012 + ((0.025 - y_m) / 0.050) * 0.464) * size

    bb = font.getbbox(text)
    tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
    tw_m = (tw_px / size) * (0.180 / 0.976)
    th_m = (th_px / size) * (0.050 / 0.464)
    x0, x1 = cx_m - tw_m * 0.5, cx_m + tw_m * 0.5
    y0, y1 = cy_m - th_m * 0.5, cy_m + th_m * 0.5

    # Check outer DIN clearance
    if (
        x0 + DIN_HALF_W < min_clearance_m
        or DIN_HALF_W - x1 < min_clearance_m
        or y0 + DIN_HALF_H < min_clearance_m
        or DIN_HALF_H - y1 < min_clearance_m
    ):
        raise ValueError(f"xe8mk2 silkscreen '{text}' too close to DIN edge: ({x0:.4f},{y0:.4f})-({x1:.4f},{y1:.4f})")

    # Check raised VFD bezel clearance (if horizontally or vertically overlapping)
    bx0, by0, bx1, by1 = bezel_rect
    dx = max(bx0 - x1, x0 - bx1, 0.0)
    dy = max(by0 - y1, y0 - by1, 0.0)
    dist = math.hypot(dx, dy)
    if dist < min_clearance_m:
        raise ValueError(f"xe8mk2 silkscreen '{text}' clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm from VFD bezel")

    draw.text(
        (wx_to_px(cx_m) - tw_px * 0.5 - bb[0], wy_to_py(cy_m) - th_px * 0.5 - bb[1]),
        text,
        fill=fill,
        font=font,
    )


def _bake_xe8_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    u_din = (uu - 0.012) / 0.976
    v_din = (vv - 0.012) / 0.464
    wx = u_din * 0.180 - 0.090
    wy = 0.025 - v_din * 0.050

    brush = 0.60 * _value_noise(uu, vv, 12, 512, 8101) + 0.40 * _value_noise(uu, vv, 48, 512, 8111)
    micro = _value_noise(uu, vv, 180, 180, 8123)

    # Late-1980s Sony Mobile dark-charcoal anodized aluminum
    base_l = 0.088 + (brush - 0.5) * 0.026 + (micro - 0.5) * 0.008
    r = base_l * 0.97
    g = base_l * 0.99
    b = base_l * 1.03
    rough = np.clip(0.32 + (brush - 0.5) * 0.10, 0.22, 0.44)
    metal = np.full_like(uu, 0.89)
    ao = 0.92 + 0.08 * micro

    # Subtle recessed pocket shadow around left/center VFD window
    in_vfd = (wx > -0.0775) & (wx < 0.0215) & (wy > -0.0098) & (wy < 0.0118) & (vv < 0.49)
    r = np.where(in_vfd, 0.008, r)
    g = np.where(in_vfd, 0.011, g)
    b = np.where(in_vfd, 0.014, b)
    ao = np.where(in_vfd, 0.20, ao)

    # Fine vertical pin-groove separating the VFD bay from the right rocker bay
    in_div = (np.abs(wx - 0.029) < 0.0008) & (np.abs(wy) < 0.022) & (vv < 0.49)
    r = np.where(in_div, 0.02, r)
    g = np.where(in_div, 0.02, g)
    b = np.where(in_div, 0.024, b)
    ao = np.where(in_div, 0.35, ao)

    # Bottom-left island: brushed galvanized dark 1-DIN steel sleeve
    is_sleeve = (uu >= 0.012) & (uu <= 0.475) & (vv >= 0.515) & (vv <= 0.865)
    sv_brush = 0.65 * _value_noise(uu, vv, 14, 384, 8147) + 0.35 * _value_noise(uu, vv, 48, 384, 8153)
    slv = 0.14 + (sv_brush - 0.5) * 0.045 + (micro - 0.5) * 0.010
    r = np.where(is_sleeve, slv * 0.96, r)
    g = np.where(is_sleeve, slv * 0.99, g)
    b = np.where(is_sleeve, slv * 1.04, b)
    rough = np.where(is_sleeve, np.clip(0.36 + (sv_brush - 0.5) * 0.12, 0.24, 0.50), rough)
    metal = np.where(is_sleeve, 0.92, metal)
    ao = np.where(is_sleeve, 0.88 + 0.12 * sv_brush, ao)

    # Bottom-right island: dark anodized cavity & recessed chassis trim
    is_dark = (uu >= 0.515) & (uu <= 0.985) & (vv >= 0.515) & (vv <= 0.865)
    dark_fbm = 0.54 * _value_noise(uu, vv, 32, 32, 8161) + 0.30 * _value_noise(uu, vv, 96, 96, 8171) + 0.16 * micro
    dv = 0.028 + (dark_fbm - 0.5) * 0.010
    r = np.where(is_dark, dv * 0.94, r)
    g = np.where(is_dark, dv * 0.98, g)
    b = np.where(is_dark, dv * 1.06, b)
    rough = np.where(is_dark, np.clip(0.80 + (dark_fbm - 0.5) * 0.08, 0.70, 0.92), rough)
    metal = np.where(is_dark, 0.14, metal)
    ao = np.where(is_dark, 0.86 + 0.14 * dark_fbm, ao)

    # Auxiliary swatches strictly inside vv in [0.890..0.960] (>= 40px from v=1.0)
    is_aux = (vv >= 0.890) & (vv <= 0.960)
    r = np.where(is_aux, 0.11, r)
    g = np.where(is_aux, 0.12, g)
    b = np.where(is_aux, 0.13, b)
    rough = np.where(is_aux, 0.28, rough)
    metal = np.where(is_aux, 0.88, metal)
    ao = np.where(is_aux, 1.0, ao)

    # Dynamic jewel swatch u in [0.012..0.115] (coral-amber base)
    in_jwl = is_aux & (uu >= 0.012) & (uu < 0.115)
    r = np.where(in_jwl, 1.00, r)
    g = np.where(in_jwl, 0.36, g)
    b = np.where(in_jwl, 0.12, b)
    rough = np.where(in_jwl, 0.10, rough)
    metal = np.where(in_jwl, 0.04, metal)

    # Constant self-lit warm amber LED pip swatch u in [0.305..0.435]
    in_amb = is_aux & (uu >= 0.305) & (uu < 0.435)
    r = np.where(in_amb, 1.00, r)
    g = np.where(in_amb, 0.62, g)
    b = np.where(in_amb, 0.12, b)
    rough = np.where(in_amb, 0.10, rough)
    metal = np.where(in_amb, 0.04, metal)

    # Dark anodized titanium key/bezel swatch u in [0.490..0.610]
    in_tit = is_aux & (uu >= 0.490) & (uu < 0.610)
    r = np.where(in_tit, 0.14 + (brush - 0.5) * 0.04, r)
    g = np.where(in_tit, 0.15 + (brush - 0.5) * 0.04, g)
    b = np.where(in_tit, 0.17 + (brush - 0.5) * 0.04, b)
    rough = np.where(in_tit, 0.28, rough)
    metal = np.where(in_tit, 0.90, metal)

    # Pinpoint green preset LED swatch u in [0.650..0.770]
    in_grn = is_aux & (uu >= 0.650) & (uu < 0.770)
    r = np.where(in_grn, 0.18, r)
    g = np.where(in_grn, 0.92, g)
    b = np.where(in_grn, 0.58, b)
    rough = np.where(in_grn, 0.12, rough)
    metal = np.where(in_grn, 0.05, metal)

    # Gold-plated RCA barrel swatch u in [0.808..0.882]
    in_gold = is_aux & (uu >= 0.808) & (uu < 0.882)
    r = np.where(in_gold, 0.88 + (brush - 0.5) * 0.05, r)
    g = np.where(in_gold, 0.70 + (brush - 0.5) * 0.04, g)
    b = np.where(in_gold, 0.30 + (brush - 0.5) * 0.03, b)
    rough = np.where(in_gold, 0.18, rough)
    metal = np.where(in_gold, 0.97, metal)

    # Matte elastomer isolation foot swatch u in [0.892..0.962]
    in_rub = is_aux & (uu >= 0.892) & (uu <= 0.962)
    r = np.where(in_rub, 0.022, r)
    g = np.where(in_rub, 0.024, g)
    b = np.where(in_rub, 0.028, b)
    rough = np.where(in_rub, 0.90, rough)
    metal = np.where(in_rub, 0.04, metal)

    h_all = np.where(
        is_sleeve,
        sv_brush * 0.65,
        np.where(is_dark, dark_fbm * 0.30, brush * 0.65 + micro * 0.35),
    )

    ar_img = Image.fromarray(_pack_rgba8(r, g, b, rough), mode="RGBA")
    draw = ImageDraw.Draw(ar_img)
    f_hdr = _load_font(11)
    f_sub = _load_font(9)
    silver_ink = (224, 230, 236, 118)
    amber_ink = (255, 168, 52, 118)

    # Top silkscreen >= 5.2 mm clear of DIN top chamfer (+0.025) and VFD bezel (+0.0118)
    _draw_silkscreen_checked(draw, size, "SONY   XE-8MkII", -0.028, 0.0184, f_hdr, silver_ink, VFD_BEZEL_RECT)
    # Right-side cluster labels >= 5.2 mm clear of DIN edges and VFD bezel
    _draw_silkscreen_checked(draw, size, "BAND", 0.044, 0.0184, f_sub, amber_ink, VFD_BEZEL_RECT)
    _draw_silkscreen_checked(draw, size, "LEVEL", 0.070, 0.0184, f_sub, amber_ink, VFD_BEZEL_RECT)

    buf = io.BytesIO()
    ar_img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.46)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_car_sony_xe8mk2() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_xe8_atlas(1024)
    disp_ar = _utility_png(0.012, 0.028, 0.026, 0.16, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.03, 0.04, 0.20, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_xe8_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_display_vfd", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.16, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_smoked_glass", glass_ar, glass_nm, (0.02, 0.04, 0.045, 0.20), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # Exposed sculpted louvered 1-DIN steel chassis + 14 rear heatsink fins + 4 gold RCA pre-outs + elastomer feet
    din_parts = make_louvered_din_chassis(
        width=0.178,
        height=0.050,
        depth=0.146,
        z_front=0.0020,
        cy=0.0,
        uv_sleeve=_uv_sleeve,
        uv_trim=_uv_gold_rca,
        uv_dark=_uv_dark_recess,
        uv_rubber=_uv_rubber,
        fin_count=14,
        rca_count=4,
        side_louvers=7,
        top_louvers=6,
        foot_height=0.0068,
        foot_radius=0.0085,
    )

    # Outer stepped trim collar with detachable-faceplate release seam & left latch catch
    trim_collar = _uv_dark_recess(
        translate_mesh(
            make_chamfered_box(0.188, 0.058, 0.0082, top_front_chamfer=0.0020, bevel=0.0009, segments=2),
            0.0,
            0.0,
            0.0036,
        )
    )
    latch_notch = _uv_rubber(translate_mesh(_slim_box(0.014, 0.0030, 0.0026, 0.00025), -0.072, -0.0242, 0.0102))

    # 4 precision stainless hex fasteners on outer trim collar corners
    corner_bolts = []
    for sx in (-0.0912, 0.0912):
        for sy in (-0.0238, 0.0238):
            corner_bolts.append(_uv_titanium(translate_mesh(make_hex_bolt(0.0016, 0.0012, segs=12), sx, sy, 0.0076)))

    def _din_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -0.090, 0.090, -0.025, 0.025), 0.976, 0.464, 0.012, 0.012)

    fascia_back = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.050, 0.010, top_front_chamfer=0.0012, bevel=0.0005, segments=2), 0.0, 0.0, 0.0052))
    f_top = _din_uv(translate_mesh(_slim_box(0.180, 0.0142, 0.0042, 0.00018), 0.0, 0.0179, 0.0123))
    f_bot = _din_uv(translate_mesh(rotate_mesh_x(make_chamfered_box(0.180, 0.0162, 0.0046, top_front_chamfer=0.0007, bevel=0.00035, segments=1), math.radians(-4.0)), 0.0, -0.0169, 0.0125))
    f_left = _din_uv(translate_mesh(_slim_box(0.0140, 0.0196, 0.0042, 0.00015), -0.0830, 0.0010, 0.0123))
    f_right = _din_uv(translate_mesh(_slim_box(0.0700, 0.0196, 0.0042, 0.00015), 0.0550, 0.0010, 0.0123))

    # Raised titanium VFD bezel surrounding (-0.028, +0.0010) with optical brow hood
    vfd_bezel = _uv_titanium(
        make_recessed_bezel_rim(0.0960, 0.0196, rim_w=0.0015, depth=0.0018, cx=-0.028, cy=0.0010, cz=0.0147, chamfer=0.0004)
    )
    vfd_hood = _uv_dark_recess(
        translate_mesh(make_chamfered_box(0.099, 0.0018, 0.0034, top_front_chamfer=0.00045, bevel=0.00022, segments=1), -0.028, 0.0119, 0.0148)
    )

    # Right rocker bay surround frame & center pivot bridges for vertical BAND & LEVEL clusters
    rocker_div = _uv_titanium(translate_mesh(_slim_box(0.0012, 0.044, 0.0018, 0.00018), 0.0290, 0.0, 0.0148))
    rocker_top = _uv_titanium(translate_mesh(_slim_box(0.0540, 0.0012, 0.0016, 0.00018), 0.0570, 0.0226, 0.0148))
    rocker_bot = _uv_titanium(translate_mesh(_slim_box(0.0540, 0.0012, 0.0016, 0.00018), 0.0570, -0.0226, 0.0148))
    rocker_bridge_band = _uv_dark_recess(translate_mesh(_slim_box(0.0096, 0.0024, 0.0024, 0.0002), 0.044, 0.0010, 0.0149))
    rocker_bridge_lvl = _uv_dark_recess(translate_mesh(_slim_box(0.0096, 0.0024, 0.0024, 0.0002), 0.070, 0.0010, 0.0149))

    # Subtle bottom-edge amber pinstripe accent
    pinstripe = _uv_amber_led(translate_mesh(_slim_box(0.160, 0.0008, 0.0010, 0.0001), 0.0, -0.0235, 0.0146))

    mesh_chassis = merge_meshes([
        *din_parts, trim_collar, latch_notch, *corner_bolts,
        fascia_back, f_top, f_bot, f_left, f_right,
        vfd_bezel, vfd_hood,
        rocker_div, rocker_top, rocker_bot,
        rocker_bridge_band, rocker_bridge_lvl,
    ])
    assert_ccw_outward(mesh_chassis, "car-sony-xe8mk2/mesh_chassis")

    # Lower memory/sub/defeat button (seg=2) with pinpoint amber LED pip
    bm_body = _uv_titanium(make_chamfered_box(0.0056, 0.0030, 0.0028, top_front_chamfer=0.00042, bevel=0.00032, segments=2))
    bm_led = _uv_amber_led(translate_mesh(_slim_box(0.0020, 0.0008, 0.0008, 0.0001), 0.0, 0.0008, 0.0015))
    mesh_btn_amber = merge_meshes([bm_body, bm_led])
    assert_ccw_outward(mesh_btn_amber, "car-sony-xe8mk2/mesh_btn_amber")

    # Lower preset button (seg=2) with pinpoint green LED pip + dynamic jewel slot
    bg_body = _uv_titanium(make_chamfered_box(0.0056, 0.0030, 0.0028, top_front_chamfer=0.00042, bevel=0.00032, segments=2))
    bg_led = _uv_green_pip(translate_mesh(_slim_box(0.0020, 0.0008, 0.0008, 0.0001), 0.0, 0.0008, 0.0015))
    bg_jwl = _uv_jewel(translate_mesh(_slim_box(0.0016, 0.0006, 0.0008, 0.0001), 0.0, -0.0007, 0.0015))
    mesh_btn_green = merge_meshes([bg_body, bg_led, bg_jwl])
    assert_ccw_outward(mesh_btn_green, "car-sony-xe8mk2/mesh_btn_green")

    # Right-hand sculpted vertical rocker half (seg=2, BAND </> and LEVEL ^/v)
    rk_body = _uv_titanium(make_chamfered_box(0.0074, 0.0038, 0.0032, top_front_chamfer=0.00065, bevel=0.00032, segments=2))
    rk_pip = _uv_amber_led(translate_mesh(_slim_box(0.0032, 0.0008, 0.0008, 0.0001), 0.0, 0.0, 0.0017))
    mesh_rocker = merge_meshes([rk_body, rk_pip])
    assert_ccw_outward(mesh_rocker, "car-sony-xe8mk2/mesh_rocker")

    # Inset display quad UVs (0.984, 0.968, 0.008, 0.016) to eliminate edge wrap bleed
    mesh_vfd = offset_scale_uv(make_display_quad(0.096, 0.0196, 0.0), 0.984, 0.968, 0.008, 0.016)
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.098, 0.0204, 0.0))
    assert_ccw_outward(mesh_vfd, "car-sony-xe8mk2/mesh_vfd")
    assert_ccw_outward(mesh_glass, "car-sony-xe8mk2/mesh_glass")

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_btn_amber_cap", mesh_btn_amber, 0),
        GlbMeshSpec("mesh_btn_green_cap", mesh_btn_green, 0),
        GlbMeshSpec("mesh_rocker_cap", mesh_rocker, 0),
        GlbMeshSpec("mesh_vfd_display", mesh_vfd, 1),
        GlbMeshSpec("mesh_smoked_glass", mesh_glass, 2),
        GlbMeshSpec("mesh_accent_emitter", pinstripe, 0),
    ]

    # Button_Defeat (ToggleBypass) placed FIRST so single-pass raycast turns DSP ON.
    # Exactly one ToggleDbfb (Button_Subwoofer) and one SelectVenue (Button_Jazz).
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Accent_Emitter", 6, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_VFD", 4, (-0.028, 0.0010, 0.0114)),
        GlbNodeSpec("Glass_VFD_Pane", 5, (-0.028, 0.0010, 0.0142)),
        GlbNodeSpec("Button_Defeat", 1, (-0.070, -0.0180, 0.0156)),
        GlbNodeSpec("Button_Subwoofer", 2, (-0.053, -0.0180, 0.0156)),
        GlbNodeSpec("Button_Vocal", 2, (-0.035, -0.0180, 0.0156)),
        GlbNodeSpec("Button_Jazz", 2, (-0.019, -0.0180, 0.0156)),
        GlbNodeSpec("Button_Rock", 2, (-0.003, -0.0180, 0.0156)),
        GlbNodeSpec("Button_Flat", 1, (0.013, -0.0180, 0.0156)),
        GlbNodeSpec("Button_BandPrev", 3, (0.044, 0.0086, 0.0158)),
        GlbNodeSpec("Button_BandNext", 3, (0.044, -0.0066, 0.0158)),
        GlbNodeSpec("Button_LevelUp", 3, (0.070, 0.0086, 0.0158)),
        GlbNodeSpec("Button_LevelDown", 3, (0.070, -0.0066, 0.0158)),
    ]

    verify_uv_and_tilt_hygiene(
        "car-sony-xe8mk2",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_accent_emitter", pinstripe, True),
            ("bm_body", bm_body, False),
            ("bm_led", bm_led, True),
            ("bg_body", bg_body, False),
            ("bg_led", bg_led, True),
            ("bg_jwl", bg_jwl, True),
            ("rk_body", rk_body, False),
            ("rk_pip", rk_pip, True),
            ("mesh_smoked_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_vfd, -0.028, 0.0010, 0.0114),
        pre_tilt_glass=translate_mesh(mesh_glass, -0.028, 0.0010, 0.0142),
    )
    _assert_no_collider_overlap(meshes, nodes, "car-sony-xe8mk2")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"car-sony-xe8mk2 instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "car-sony-xe8mk2.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] car-sony-xe8mk2.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_car_sony_xe8mk2()
