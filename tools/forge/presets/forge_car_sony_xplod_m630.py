"""Standalone CAD forge script for 2002 Sony Xplod CDX-M630 Motorized Red/Blue FL Spectrum Deck.

Independent 1-DIN architecture:
- Early-2000s Sony Xplod flip-down stealth faceplate seated in a sculpted dark pebble-leather
  1-DIN console pod on the studio slate bench.
- Satin dark-metallic silver-charcoal central fascia framed symmetrically by sculpted
  crimson-anodized Xplod end accents and glowing crimson side light-pipes.
- Panoramic dark-tinted fluorescent dot-matrix window (108 x 19.6 mm).
- Lower flush chrome micro-key strip + dual-wing SOURCE/DSO and VOL+/VOL- pads.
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
    make_battered_slab,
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

# Raised FL bezel outer rectangle (meters in DIN fascia frame)
FL_BEZEL_RECT = (-0.0552, -0.0088, 0.0552, 0.0124)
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
    return offset_scale_uv(_normalize_uv(m), 0.075, 0.04, 0.02, 0.905)


def _uv_crimson_led(m: MeshData) -> MeshData:
    # Constant self-lit Xplod crimson light-pipe swatch u in [0.30, 0.44), v in (0.88, 0.97)
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.325, 0.905)


def _uv_chrome(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.505, 0.905)


def _uv_ice_accent(m: MeshData) -> MeshData:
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

    if (
        x0 + DIN_HALF_W < min_clearance_m
        or DIN_HALF_W - x1 < min_clearance_m
        or y0 + DIN_HALF_H < min_clearance_m
        or DIN_HALF_H - y1 < min_clearance_m
    ):
        raise ValueError(f"xplod-m630 silkscreen '{text}' too close to DIN edge")

    bx0, by0, bx1, by1 = bezel_rect
    dx = max(bx0 - x1, x0 - bx1, 0.0)
    dy = max(by0 - y1, y0 - by1, 0.0)
    dist = math.hypot(dx, dy)
    if dist < min_clearance_m:
        raise ValueError(f"xplod-m630 silkscreen '{text}' clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm")

    draw.text(
        (wx_to_px(cx_m) - tw_px * 0.5 - bb[0], wy_to_py(cy_m) - th_px * 0.5 - bb[1]),
        text,
        fill=fill,
        font=font,
    )


def _bake_crimson_wing_tex(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.55 * _value_noise(uu, vv, 10, 192, 6301) + 0.45 * _value_noise(uu, vv, 36, 192, 6311)
    r = np.clip(0.58 + (streak - 0.5) * 0.14, 0.40, 0.78)
    g = np.clip(0.045 + (streak - 0.5) * 0.018, 0.02, 0.08)
    b = np.clip(0.072 + (streak - 0.5) * 0.024, 0.04, 0.12)
    rough = np.clip(0.24 + (streak - 0.5) * 0.08, 0.16, 0.34)
    metal = np.full_like(uu, 0.91)
    ao = 0.90 + 0.10 * streak
    nx, ny = _height_to_normal_rg(streak, 0.42)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _bake_m630_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    u_din = (uu - 0.012) / 0.976
    v_din = (vv - 0.012) / 0.464
    wx = u_din * 0.180 - 0.090
    wy = 0.025 - v_din * 0.050

    brush = 0.56 * _value_noise(uu, vv, 10, 512, 6323) + 0.44 * _value_noise(uu, vv, 44, 512, 6329)
    micro = _value_noise(uu, vv, 160, 160, 6337)

    # Satin dark-metallic silver-charcoal central faceplate
    base_l = 0.19 + (brush - 0.5) * 0.042 + (micro - 0.5) * 0.012
    r = base_l * 0.97
    g = base_l * 0.99
    b = base_l * 1.04
    rough = np.clip(0.25 + (brush - 0.5) * 0.09, 0.16, 0.36)
    metal = np.full_like(uu, 0.93)
    ao = 0.92 + 0.08 * micro

    # Subtle crimson bevel seam shadows framing the Xplod central panel
    in_seam = (np.abs(np.abs(wx) - 0.062) < 0.0012) & (vv < 0.49)
    r = np.where(in_seam, 0.32, r)
    g = np.where(in_seam, 0.03, g)
    b = np.where(in_seam, 0.05, b)
    ao = np.where(in_seam, 0.34, ao)

    # Recessed FL display window AO
    in_disp = (wx > -0.0552) & (wx < 0.0552) & (wy > -0.0088) & (wy < 0.0124) & (vv < 0.49)
    r = np.where(in_disp, 0.007, r)
    g = np.where(in_disp, 0.009, g)
    b = np.where(in_disp, 0.015, b)
    ao = np.where(in_disp, 0.18, ao)

    # Bottom-left island: brushed galvanized dark 1-DIN sleeve steel
    is_sleeve = (uu >= 0.012) & (uu <= 0.475) & (vv >= 0.515) & (vv <= 0.865)
    sv_brush = 0.65 * _value_noise(uu, vv, 14, 384, 6343) + 0.35 * _value_noise(uu, vv, 48, 384, 6353)
    slv = 0.14 + (sv_brush - 0.5) * 0.045 + (micro - 0.5) * 0.010
    r = np.where(is_sleeve, slv * 0.96, r)
    g = np.where(is_sleeve, slv * 0.99, g)
    b = np.where(is_sleeve, slv * 1.04, b)
    rough = np.where(is_sleeve, np.clip(0.36 + (sv_brush - 0.5) * 0.12, 0.24, 0.50), rough)
    metal = np.where(is_sleeve, 0.92, metal)
    ao = np.where(is_sleeve, 0.88 + 0.12 * sv_brush, ao)

    # Bottom-right island: dark anodized cavity & matte chassis trim
    is_dark = (uu >= 0.515) & (uu <= 0.985) & (vv >= 0.515) & (vv <= 0.865)
    dark_fbm = 0.55 * _value_noise(uu, vv, 36, 36, 6359) + 0.30 * _value_noise(uu, vv, 96, 96, 6361) + 0.15 * micro
    dv = 0.028 + (dark_fbm - 0.5) * 0.010
    r = np.where(is_dark, dv * 0.94, r)
    g = np.where(is_dark, dv * 0.98, g)
    b = np.where(is_dark, dv * 1.06, b)
    rough = np.where(is_dark, np.clip(0.80 + (dark_fbm - 0.5) * 0.08, 0.70, 0.92), rough)
    metal = np.where(is_dark, 0.14, metal)
    ao = np.where(is_dark, 0.86 + 0.14 * dark_fbm, ao)

    # Auxiliary swatches strictly inside vv in [0.890..0.960]
    is_aux = (vv >= 0.890) & (vv <= 0.960)
    r = np.where(is_aux, 0.16, r)
    g = np.where(is_aux, 0.17, g)
    b = np.where(is_aux, 0.19, b)
    rough = np.where(is_aux, 0.22, rough)
    metal = np.where(is_aux, 0.92, metal)
    ao = np.where(is_aux, 1.0, ao)

    # Dynamic toggle jewel swatch u in [0.012..0.115]
    in_jwl = is_aux & (uu >= 0.012) & (uu < 0.115)
    r = np.where(in_jwl, 1.00, r)
    g = np.where(in_jwl, 0.16, g)
    b = np.where(in_jwl, 0.22, b)
    rough = np.where(in_jwl, 0.08, rough)
    metal = np.where(in_jwl, 0.04, metal)

    # Constant self-lit Xplod crimson (#ff2238) swatch u in [0.305..0.435]
    in_red = is_aux & (uu >= 0.305) & (uu < 0.435)
    r = np.where(in_red, 1.00, r)
    g = np.where(in_red, 0.133, g)
    b = np.where(in_red, 0.220, b)
    rough = np.where(in_red, 0.08, rough)
    metal = np.where(in_red, 0.04, metal)

    # Mirror chrome micro-key & bezel trim swatch u in [0.490..0.610]
    in_chr = is_aux & (uu >= 0.490) & (uu < 0.610)
    r = np.where(in_chr, 0.86 + (brush - 0.5) * 0.06, r)
    g = np.where(in_chr, 0.89 + (brush - 0.5) * 0.06, g)
    b = np.where(in_chr, 0.94 + (brush - 0.5) * 0.06, b)
    rough = np.where(in_chr, 0.12, rough)
    metal = np.where(in_chr, 0.99, metal)

    # Ice-blue accent swatch u in [0.650..0.770]
    in_ice = is_aux & (uu >= 0.650) & (uu < 0.770)
    r = np.where(in_ice, 0.227, r)
    g = np.where(in_ice, 0.831, g)
    b = np.where(in_ice, 1.000, b)
    rough = np.where(in_ice, 0.12, rough)
    metal = np.where(in_ice, 0.06, metal)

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

    h_all = np.where(is_sleeve, sv_brush * 0.65, np.where(is_dark, dark_fbm * 0.30, brush * 0.70 + micro * 0.30))

    ar_img = Image.fromarray(_pack_rgba8(r, g, b, rough), mode="RGBA")
    draw = ImageDraw.Draw(ar_img)
    f_hdr = _load_font(10)
    silver_ink = (232, 238, 248, 120)

    # Centered silkscreen strictly >= 5.1 mm clear of DIN top (+0.025) and FL bezel (+0.0124)
    _draw_silkscreen_checked(draw, size, "SONY   ·   Xplod   ·   CDX-M630", 0.0, 0.0188, f_hdr, silver_ink, FL_BEZEL_RECT)

    buf = io.BytesIO()
    ar_img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.44)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_car_sony_xplod_m630() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_m630_atlas(1024)
    wing_ar, wing_nm = _bake_crimson_wing_tex(256)
    disp_ar = _utility_png(0.008, 0.012, 0.024, 0.16, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.03, 0.06, 0.22, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_m630_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_m630_crimson_wing", wing_ar, wing_nm, (1.0, 1.0, 1.0, 1.0), 0.91, 0.24, (0.35, 0.015, 0.028)),
        GlbMaterialSpec("mat_display_vfd", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.16, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_smoked_glass", glass_ar, glass_nm, (0.02, 0.03, 0.06, 0.22), 0.0, 0.02, (0.0, 0.0, 0.0), "BLEND"),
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

    # Outer stepped trim collar + flip-down faceplate hinge knuckles & release latch seam
    trim_collar = _uv_dark_recess(
        translate_mesh(
            make_chamfered_box(0.188, 0.058, 0.0082, top_front_chamfer=0.0020, bevel=0.0009, segments=2),
            0.0,
            0.0,
            0.0036,
        )
    )
    hinge_l = _uv_chrome(translate_mesh(_slim_box(0.016, 0.0034, 0.0052, 0.00035), -0.068, -0.0258, 0.0064))
    hinge_r = _uv_chrome(translate_mesh(_slim_box(0.016, 0.0034, 0.0052, 0.00035), 0.068, -0.0258, 0.0064))
    latch_notch = _uv_rubber(translate_mesh(_slim_box(0.016, 0.0028, 0.0026, 0.00025), -0.052, 0.0256, 0.0094))
    # Subtle recessed motorized CD slot seam along upper collar top lip (behind fascia silkscreen)
    cd_seam = _uv_dark_recess(translate_mesh(_slim_box(0.128, 0.0026, 0.0032, 0.0002), 0.0, 0.0252, 0.0074))
    # 4 stainless hex fasteners on outer trim collar corners
    corner_bolts = []
    for sx in (-0.0912, 0.0912):
        for sy in (-0.0238, 0.0238):
            corner_bolts.append(_uv_chrome(translate_mesh(make_hex_bolt(0.0016, 0.0012, segs=12), sx, sy, 0.0076)))

    def _din_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -0.090, 0.090, -0.025, 0.025), 0.976, 0.464, 0.012, 0.012)

    # Flip-down stealth central metallic fascia framing panoramic FL window (108 x 19.6 mm at y=+0.0018)
    fascia_back = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.050, 0.010, top_front_chamfer=0.0012, bevel=0.0005, segments=2), 0.0, 0.0, 0.0052))
    f_top = _din_uv(translate_mesh(_slim_box(0.180, 0.0134, 0.0042, 0.00018), 0.0, 0.0183, 0.0123))
    f_bot = _din_uv(translate_mesh(rotate_mesh_x(make_chamfered_box(0.180, 0.0170, 0.0048, top_front_chamfer=0.0008, bevel=0.00038, segments=1), math.radians(-5.0)), 0.0, -0.0165, 0.0126))
    f_left = _din_uv(translate_mesh(_slim_box(0.036, 0.0196, 0.0042, 0.00015), -0.072, 0.0018, 0.0123))
    f_right = _din_uv(translate_mesh(_slim_box(0.036, 0.0196, 0.0042, 0.00015), 0.072, 0.0018, 0.0123))

    # Flush chrome lower bevel strip, optical FL brow hood & FL perimeter bezel
    low_rail = _uv_chrome(translate_mesh(_slim_box(0.120, 0.0014, 0.0022, 0.00025), 0.0, -0.0126, 0.0149))
    fl_hood = _uv_dark_recess(translate_mesh(make_chamfered_box(0.111, 0.0018, 0.0034, top_front_chamfer=0.00045, bevel=0.00022, segments=1), 0.0, 0.0126, 0.0147))
    fl_bezel = _uv_chrome(
        make_recessed_bezel_rim(0.1080, 0.0196, rim_w=0.0012, depth=0.0016, cx=0.0, cy=0.0018, cz=0.0147, chamfer=0.0004)
    )

    # Blazing crimson Xplod light-pipe strips flanking the display window
    pipe_l = _uv_crimson_led(translate_mesh(_slim_box(0.0016, 0.038, 0.0018, 0.0002), -0.0615, 0.0, 0.0150))
    pipe_r = _uv_crimson_led(translate_mesh(_slim_box(0.0016, 0.038, 0.0018, 0.0002), 0.0615, 0.0, 0.0150))

    mesh_chassis = merge_meshes([
        *din_parts, trim_collar, hinge_l, hinge_r, latch_notch, cd_seam, *corner_bolts,
        fascia_back, f_top, f_bot, f_left, f_right,
        low_rail, fl_hood, fl_bezel,
    ])
    mesh_accent_emitter = merge_meshes([pipe_l, pipe_r])
    assert_ccw_outward(mesh_accent_emitter, "car-sony-xplod-m630/mesh_accent_emitter")
    assert_ccw_outward(mesh_chassis, "car-sony-xplod-m630/mesh_chassis")

    # Sculpted crimson-anodized Xplod end accents (UV v <= 0.84 to stay outside pbr.wgsl LED patch v > 0.88)
    wing_l = offset_scale_uv(_normalize_uv(translate_mesh(make_battered_slab(0.0265, 0.0205, 0.044, 0.0044, x_batter_top=0.0028, bevel=0.0008, segments=2), -0.0755, 0.0015, 0.0132)), 0.92, 0.80, 0.04, 0.04)
    wing_r = offset_scale_uv(_normalize_uv(translate_mesh(make_battered_slab(0.0265, 0.0205, 0.044, 0.0044, x_batter_top=-0.0028, bevel=0.0008, segments=2), 0.0755, 0.0015, 0.0132)), 0.92, 0.80, 0.04, 0.04)
    mesh_crimson_wings = merge_meshes([wing_l, wing_r])
    assert_ccw_outward(mesh_crimson_wings, "car-sony-xplod-m630/mesh_crimson_wings")

    # Wing function pad (SOURCE / DSO / VOL+ / VOL-)
    wp_body = _uv_chrome(make_chamfered_box(0.0062, 0.0030, 0.0028, top_front_chamfer=0.00045, bevel=0.00030, segments=2))
    wp_led = _uv_crimson_led(translate_mesh(_slim_box(0.0034, 0.0008, 0.0008, 0.0001), 0.0, 0.0006, 0.0015))
    wp_jwl = _uv_jewel(translate_mesh(_slim_box(0.0016, 0.0006, 0.0008, 0.0001), 0.0, -0.0007, 0.0015))
    mesh_wing_pad = merge_meshes([wp_body, wp_led, wp_jwl])
    assert_ccw_outward(mesh_wing_pad, "car-sony-xplod-m630/mesh_wing_pad")

    # Flush chrome lower-bevel micro-key
    mk_body = _uv_chrome(make_chamfered_box(0.0056, 0.0028, 0.0026, top_front_chamfer=0.0004, bevel=0.00028, segments=2))
    mk_ice = _uv_ice_accent(translate_mesh(_slim_box(0.0030, 0.0007, 0.0008, 0.0001), 0.0, 0.0006, 0.0014))
    mesh_micro_key = merge_meshes([mk_body, mk_ice])
    assert_ccw_outward(mesh_micro_key, "car-sony-xplod-m630/mesh_micro_key")

    mesh_fl = offset_scale_uv(make_display_quad(0.108, 0.0196, 0.0), 0.984, 0.968, 0.008, 0.016)
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.1095, 0.0202, 0.0))
    assert_ccw_outward(mesh_fl, "car-sony-xplod-m630/mesh_fl")
    assert_ccw_outward(mesh_glass, "car-sony-xplod-m630/mesh_glass")

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_crimson_wings", mesh_crimson_wings, 1),
        GlbMeshSpec("mesh_wing_pad_cap", mesh_wing_pad, 0),
        GlbMeshSpec("mesh_micro_key_cap", mesh_micro_key, 0),
        GlbMeshSpec("mesh_fl_display", mesh_fl, 2),
        GlbMeshSpec("mesh_smoked_glass", mesh_glass, 3),
        GlbMeshSpec("mesh_accent_emitter", mesh_accent_emitter, 0),
    ]

    # Button_Source (ToggleBypass) FIRST; exactly one ToggleSurround (DSO) & one ToggleDbfb (MBP)
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Accent_Emitter", 6, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Trim_CrimsonWings", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_FL", 4, (0.0, 0.0018, 0.0116)),
        GlbNodeSpec("Glass_FL_Pane", 5, (0.0, 0.0018, 0.0144)),
        GlbNodeSpec("Button_Source", 2, (-0.075, 0.0092, 0.0164)),
        GlbNodeSpec("Button_Dso", 2, (-0.075, -0.0058, 0.0164)),
        GlbNodeSpec("Button_VolumeUp", 2, (0.075, 0.0092, 0.0164)),
        GlbNodeSpec("Button_VolumeDown", 2, (0.075, -0.0058, 0.0164)),
        GlbNodeSpec("Button_Mbp", 3, (-0.048, -0.0185, 0.0158)),
        GlbNodeSpec("Button_Memory_1", 3, (-0.032, -0.0185, 0.0158)),
        GlbNodeSpec("Button_Vocal", 3, (-0.016, -0.0185, 0.0158)),
        GlbNodeSpec("Button_Memory_3", 3, (0.000, -0.0185, 0.0158)),
        GlbNodeSpec("Button_Flat", 3, (0.016, -0.0185, 0.0158)),
        GlbNodeSpec("Button_TrackPrev", 3, (0.032, -0.0185, 0.0158)),
        GlbNodeSpec("Button_TrackNext", 3, (0.048, -0.0185, 0.0158)),
    ]

    verify_uv_and_tilt_hygiene(
        "car-sony-xplod-m630",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_crimson_wings", mesh_crimson_wings, False),
            ("mesh_accent_emitter", mesh_accent_emitter, True),
            ("wp_body", wp_body, False),
            ("wp_led", wp_led, True),
            ("wp_jwl", wp_jwl, True),
            ("mk_body", mk_body, False),
            ("mk_ice", mk_ice, False),
            ("mesh_smoked_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_fl, 0.0, 0.0018, 0.0116),
        pre_tilt_glass=translate_mesh(mesh_glass, 0.0, 0.0018, 0.0144),
    )
    _assert_no_collider_overlap(meshes, nodes, "car-sony-xplod-m630")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"car-sony-xplod-m630 instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "car-sony-xplod-m630.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] car-sony-xplod-m630.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_car_sony_xplod_m630()
