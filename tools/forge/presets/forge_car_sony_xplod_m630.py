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
    clamp_non_emissive_uv,
    make_recessed_bezel_rim,
    remap_glass_safe_uv,
    verify_uv_and_tilt_hygiene,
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


def _uv_leather(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.43, 0.31, 0.025, 0.53)


def _uv_slate(m: MeshData) -> MeshData:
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


def _uv_dark_recess(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.04, 0.825, 0.905)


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

    # Bottom-left island: dark pebble-leather console pod
    is_leather = (uu >= 0.012) & (uu <= 0.475) & (vv >= 0.515) & (vv <= 0.865)
    pebble = 0.52 * _value_noise(uu, vv, 96, 96, 6343) + 0.30 * _value_noise(uu, vv, 192, 192, 6353) + 0.18 * micro
    lv = 0.042 + (pebble - 0.5) * 0.016
    r = np.where(is_leather, lv * 0.96, r)
    g = np.where(is_leather, lv * 0.97, g)
    b = np.where(is_leather, lv * 1.04, b)
    rough = np.where(is_leather, np.clip(0.74 + (pebble - 0.5) * 0.14, 0.58, 0.88), rough)
    metal = np.where(is_leather, 0.04, metal)
    ao = np.where(is_leather, 0.84 + 0.16 * pebble, ao)

    # Bottom-right island: dark studio slate bench
    is_slate = (uu >= 0.515) & (uu <= 0.985) & (vv >= 0.515) & (vv <= 0.865)
    slate_fbm = 0.55 * _value_noise(uu, vv, 24, 24, 6359) + 0.30 * _value_noise(uu, vv, 64, 64, 6361) + 0.15 * micro
    sv = 0.054 + (slate_fbm - 0.5) * 0.014
    r = np.where(is_slate, sv * 0.94, r)
    g = np.where(is_slate, sv * 0.99, g)
    b = np.where(is_slate, sv * 1.08, b)
    rough = np.where(is_slate, np.clip(0.86 + (slate_fbm - 0.5) * 0.08, 0.78, 0.96), rough)
    metal = np.where(is_slate, 0.05, metal)
    ao = np.where(is_slate, 0.88 + 0.12 * slate_fbm, ao)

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

    # Dark cavity swatch u in [0.810..0.955]
    in_dk = is_aux & (uu >= 0.810) & (uu <= 0.955)
    r = np.where(in_dk, 0.014, r)
    g = np.where(in_dk, 0.016, g)
    b = np.where(in_dk, 0.022, b)
    rough = np.where(in_dk, 0.84, rough)
    metal = np.where(in_dk, 0.10, metal)

    h_all = np.where(is_leather, pebble * 0.80, np.where(is_slate, slate_fbm * 0.28, brush * 0.70 + micro * 0.30))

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

    bench = _uv_slate(translate_mesh(make_chamfered_box(0.336, 0.014, 0.244, top_front_chamfer=0.0028, bevel=0.0014, segments=2), 0.0, -0.050, -0.042))
    pod_main = _uv_leather(translate_mesh(make_chamfered_box(0.250, 0.084, 0.146, top_front_chamfer=0.012, bevel=0.003, segments=2), 0.0, -0.002, -0.072))
    pod_brow = _uv_leather(translate_mesh(make_chamfered_box(0.250, 0.011, 0.038, top_front_chamfer=0.0045, bevel=0.002, segments=2), 0.0, 0.0355, 0.002))
    pod_lip = _uv_leather(translate_mesh(make_chamfered_box(0.250, 0.014, 0.032, top_front_chamfer=0.003, bevel=0.0015, segments=2), 0.0, -0.036, 0.002))
    pod_cheek_l = _uv_leather(translate_mesh(make_battered_slab(0.034, 0.030, 0.078, 0.036, x_batter_top=-0.002, bevel=0.002, segments=2), -0.108, -0.002, 0.001))
    pod_cheek_r = _uv_leather(translate_mesh(make_battered_slab(0.034, 0.030, 0.078, 0.036, x_batter_top=0.002, bevel=0.002, segments=2), 0.108, -0.002, 0.001))
    pod_collar = _uv_dark_recess(translate_mesh(_slim_box(0.186, 0.056, 0.008, 0.0008), 0.0, 0.0, 0.0055))

    def _din_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -0.090, 0.090, -0.025, 0.025), 0.976, 0.464, 0.012, 0.012)

    # Flip-down stealth central metallic fascia framing panoramic FL window (108 x 19.6 mm at y=+0.0018)
    fascia_back = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.050, 0.010, top_front_chamfer=0.0012, bevel=0.0005, segments=2), 0.0, 0.0, 0.0052))
    f_top = _din_uv(translate_mesh(_slim_box(0.180, 0.0134, 0.0042, 0.00018), 0.0, 0.0183, 0.0123))
    f_bot = _din_uv(translate_mesh(rotate_mesh_x(make_chamfered_box(0.180, 0.0170, 0.0048, top_front_chamfer=0.0008, bevel=0.00038, segments=1), math.radians(-5.0)), 0.0, -0.0165, 0.0126))
    f_left = _din_uv(translate_mesh(_slim_box(0.036, 0.0196, 0.0042, 0.00015), -0.072, 0.0018, 0.0123))
    f_right = _din_uv(translate_mesh(_slim_box(0.036, 0.0196, 0.0042, 0.00015), 0.072, 0.0018, 0.0123))

    # Flush chrome lower bevel strip & FL perimeter bezel
    low_rail = _uv_chrome(translate_mesh(_slim_box(0.120, 0.0014, 0.0022, 0.00025), 0.0, -0.0126, 0.0149))
    fl_bezel = _uv_chrome(
        make_recessed_bezel_rim(0.1080, 0.0196, rim_w=0.0012, depth=0.0016, cx=0.0, cy=0.0018, cz=0.0147, chamfer=0.0004)
    )

    # Blazing crimson Xplod light-pipe strips flanking the display window
    pipe_l = _uv_crimson_led(translate_mesh(_slim_box(0.0016, 0.038, 0.0018, 0.0002), -0.0615, 0.0, 0.0150))
    pipe_r = _uv_crimson_led(translate_mesh(_slim_box(0.0016, 0.038, 0.0018, 0.0002), 0.0615, 0.0, 0.0150))

    mesh_chassis = merge_meshes([
        bench, pod_main, pod_brow, pod_lip, pod_cheek_l, pod_cheek_r, pod_collar,
        fascia_back, f_top, f_bot, f_left, f_right,
        low_rail, fl_bezel,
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
    wp_body = _uv_chrome(make_chamfered_box(0.0062, 0.0030, 0.0028, top_front_chamfer=0.00045, bevel=0.00025, segments=1))
    wp_led = _uv_crimson_led(translate_mesh(_slim_box(0.0034, 0.0008, 0.0008, 0.0001), 0.0, 0.0006, 0.0015))
    wp_jwl = _uv_jewel(translate_mesh(_slim_box(0.0016, 0.0006, 0.0008, 0.0001), 0.0, -0.0007, 0.0015))
    mesh_wing_pad = merge_meshes([wp_body, wp_led, wp_jwl])
    assert_ccw_outward(mesh_wing_pad, "car-sony-xplod-m630/mesh_wing_pad")

    # Flush chrome lower-bevel micro-key
    mk_body = _uv_chrome(make_chamfered_box(0.0056, 0.0028, 0.0026, top_front_chamfer=0.0004, bevel=0.0002, segments=1))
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
