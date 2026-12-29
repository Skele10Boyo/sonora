"""Standalone CAD forge script for Kenwood eXcelon KDC-X969 4-Tone FL Spectrum & G-Analyzer Deck.

Independent 1-DIN architecture:
- Brushed dark-gunmetal motorized faceplate with chrome-winged side chevrons and sled rails.
- Left diamond-knurled rotary volume encoder seated in a cobalt-blue halo ring.
- Right sculpted metallic multi-jog joystick.
- Wide recessed 100 x 21.6 mm 4-tone fine-dot FL spectrum + circular G-Analyzer window.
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

DIN_HALF_W = 0.090
DIN_HALF_H = 0.025
FL_BEZEL_RECT = (-0.0502, -0.0098, 0.0522, 0.0134)

LOWER_KEYS = [
    ("Button_Source", -0.076),
    ("Button_Bbe", -0.054),
    ("Button_Memory_1", -0.031),
    ("Button_Memory_2", -0.011),
    ("Button_Memory_3", 0.009),
    ("Button_Memory_4", 0.029),
    ("Button_Flat", 0.052),
    ("Button_SrsWow", 0.074),
]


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


def _uv_cobalt_led(m: MeshData) -> MeshData:
    # Constant self-lit swatch u in [0.30, 0.44), v in (0.88, 0.97) painted cobalt-blue #1e78ff
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.325, 0.905)


def _uv_chrome(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.505, 0.905)


def _uv_gunmetal(m: MeshData) -> MeshData:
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
        raise ValueError(f"kenwood-kdc silkscreen '{text}' too close to DIN edge: ({x0:.4f},{y0:.4f})-({x1:.4f},{y1:.4f})")

    bx0, by0, bx1, by1 = bezel_rect
    dx = max(bx0 - x1, x0 - bx1, 0.0)
    dy = max(by0 - y1, y0 - by1, 0.0)
    dist = math.hypot(dx, dy)
    if dist < min_clearance_m:
        raise ValueError(f"kenwood-kdc silkscreen '{text}' clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm")

    draw.text(
        (wx_to_px(cx_m) - tw_px * 0.5 - bb[0], wy_to_py(cy_m) - th_px * 0.5 - bb[1]),
        text,
        fill=fill,
        font=font,
    )


def _bake_kdc_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    u_din = (uu - 0.012) / 0.976
    v_din = (vv - 0.012) / 0.464
    wx = u_din * 0.180 - 0.090
    wy = 0.025 - v_din * 0.050

    brush = 0.58 * _value_noise(uu, vv, 10, 512, 9691) + 0.42 * _value_noise(uu, vv, 28, 512, 9697)
    micro = _value_noise(uu, vv, 160, 160, 9719)

    # Brushed dark-gunmetal eXcelon motorized faceplate
    gl = 0.145 + (brush - 0.5) * 0.032 + (micro - 0.5) * 0.008
    r = gl * 0.92
    g = gl * 0.96
    b = gl * 1.04
    rough = np.clip(0.28 + (brush - 0.5) * 0.08, 0.20, 0.40)
    metal = np.full_like(uu, 0.92)
    ao = 0.94 + 0.06 * micro

    # Dark recessed FL cavity
    in_fl = (wx > -0.0502) & (wx < 0.0522) & (wy > -0.0098) & (wy < 0.0134) & (vv < 0.49)
    r = np.where(in_fl, 0.008, r)
    g = np.where(in_fl, 0.014, g)
    b = np.where(in_fl, 0.018, b)
    ao = np.where(in_fl, 0.20, ao)

    # Bottom-left island: dark pebble-leather console pod
    is_leather = (uu >= 0.012) & (uu <= 0.475) & (vv >= 0.515) & (vv <= 0.865)
    pebble = 0.52 * _value_noise(uu, vv, 96, 96, 9733) + 0.30 * _value_noise(uu, vv, 192, 192, 9743) + 0.18 * micro
    lv = 0.044 + (pebble - 0.5) * 0.016
    r = np.where(is_leather, lv * 0.96, r)
    g = np.where(is_leather, lv * 0.98, g)
    b = np.where(is_leather, lv * 1.03, b)
    rough = np.where(is_leather, np.clip(0.74 + (pebble - 0.5) * 0.14, 0.58, 0.88), rough)
    metal = np.where(is_leather, 0.04, metal)
    ao = np.where(is_leather, 0.84 + 0.16 * pebble, ao)

    # Bottom-right island: dark studio slate bench
    is_slate = (uu >= 0.515) & (uu <= 0.985) & (vv >= 0.515) & (vv <= 0.865)
    slate_fbm = 0.55 * _value_noise(uu, vv, 24, 24, 9767) + 0.30 * _value_noise(uu, vv, 64, 64, 9781) + 0.15 * micro
    sv = 0.054 + (slate_fbm - 0.5) * 0.014
    r = np.where(is_slate, sv * 0.94, r)
    g = np.where(is_slate, sv * 0.99, g)
    b = np.where(is_slate, sv * 1.08, b)
    rough = np.where(is_slate, np.clip(0.86 + (slate_fbm - 0.5) * 0.08, 0.78, 0.96), rough)
    metal = np.where(is_slate, 0.05, metal)
    ao = np.where(is_slate, 0.88 + 0.12 * slate_fbm, ao)

    # Auxiliary swatches strictly inside vv in [0.895..0.955]
    is_aux = (vv >= 0.895) & (vv <= 0.955)
    r = np.where(is_aux, 0.16, r)
    g = np.where(is_aux, 0.18, g)
    b = np.where(is_aux, 0.21, b)
    rough = np.where(is_aux, 0.24, rough)
    metal = np.where(is_aux, 0.92, metal)
    ao = np.where(is_aux, 1.0, ao)

    # Dynamic active jewel swatch u in [0.012..0.115]
    in_jwl = is_aux & (uu >= 0.012) & (uu < 0.115)
    r = np.where(in_jwl, 0.12, r)
    g = np.where(in_jwl, 0.78, g)
    b = np.where(in_jwl, 1.00, b)
    rough = np.where(in_jwl, 0.08, rough)
    metal = np.where(in_jwl, 0.04, metal)

    # Constant self-lit cobalt-blue (#1e78ff) halo ring swatch u in [0.305..0.435]
    in_cob = is_aux & (uu >= 0.305) & (uu < 0.435)
    r = np.where(in_cob, 0.118, r)
    g = np.where(in_cob, 0.471, g)
    b = np.where(in_cob, 1.000, b)
    rough = np.where(in_cob, 0.08, rough)
    metal = np.where(in_cob, 0.04, metal)

    # Mirror chrome wing/collar swatch u in [0.490..0.610]
    in_chr = is_aux & (uu >= 0.490) & (uu < 0.610)
    r = np.where(in_chr, 0.86 + (brush - 0.5) * 0.06, r)
    g = np.where(in_chr, 0.88 + (brush - 0.5) * 0.06, g)
    b = np.where(in_chr, 0.93 + (brush - 0.5) * 0.06, b)
    rough = np.where(in_chr, 0.10, rough)
    metal = np.where(in_chr, 0.99, metal)

    # Sculpted dark gunmetal key/joystick swatch u in [0.650..0.770]
    in_gm = is_aux & (uu >= 0.650) & (uu < 0.770)
    r = np.where(in_gm, 0.14 + (brush - 0.5) * 0.04, r)
    g = np.where(in_gm, 0.15 + (brush - 0.5) * 0.04, g)
    b = np.where(in_gm, 0.18 + (brush - 0.5) * 0.04, b)
    rough = np.where(in_gm, 0.26, rough)
    metal = np.where(in_gm, 0.90, metal)

    # Dark cavity swatch u in [0.810..0.955]
    in_dk = is_aux & (uu >= 0.810) & (uu <= 0.955)
    r = np.where(in_dk, 0.012, r)
    g = np.where(in_dk, 0.014, g)
    b = np.where(in_dk, 0.018, b)
    rough = np.where(in_dk, 0.84, rough)
    metal = np.where(in_dk, 0.10, metal)

    h_all = np.where(is_leather, pebble * 0.80, np.where(is_slate, slate_fbm * 0.28, brush * 0.65 + micro * 0.35))
    ar_img = Image.fromarray(_pack_rgba8(r, g, b, rough), mode="RGBA")
    draw = ImageDraw.Draw(ar_img)
    f_hdr = _load_font(10)
    silver_ink = (224, 232, 246, 235)
    gold_ink = (242, 186, 78, 240)
    _draw_silkscreen_checked(draw, size, "KENWOOD  eXcelon", -0.040, 0.0192, f_hdr, silver_ink, FL_BEZEL_RECT)
    _draw_silkscreen_checked(draw, size, "KDC-X969  ·  G-ANALYZER", 0.036, 0.0192, f_hdr, gold_ink, FL_BEZEL_RECT)

    buf = io.BytesIO()
    ar_img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.44)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_car_kenwood_kdc() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_kdc_atlas(1024)
    disp_ar = _utility_png(0.005, 0.010, 0.014, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.01, 0.02, 0.03, 0.16, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_kdc_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_kdc_chrome", atlas_ar, atlas_nm, (0.95, 0.97, 1.00, 1.0), 0.98, 0.12),
        GlbMaterialSpec("mat_display_vfd", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.12, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_optical_glass", glass_ar, glass_nm, (0.01, 0.02, 0.03, 0.16), 0.0, 0.02, (0.0, 0.0, 0.0), "BLEND"),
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

    # Motorized dark-gunmetal faceplate slab framing recessed 100 x 21.6 mm FL window
    slab_back = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.050, 0.010, top_front_chamfer=0.0012, bevel=0.0005, segments=2), 0.0, 0.0, 0.0052))
    f_top = _din_uv(translate_mesh(_slim_box(0.180, 0.0116, 0.0044, 0.00018), 0.0, 0.0192, 0.0124))
    f_bot = _din_uv(translate_mesh(_slim_box(0.180, 0.0152, 0.0044, 0.00018), 0.0, -0.0174, 0.0124))
    f_l = _din_uv(translate_mesh(_slim_box(0.0398, 0.0232, 0.0044, 0.00015), -0.0701, 0.0018, 0.0124))
    f_r = _din_uv(translate_mesh(_slim_box(0.0378, 0.0232, 0.0044, 0.00015), 0.0711, 0.0018, 0.0124))

    # Signature Kenwood eXcelon mirror-chrome vertical wing chevrons & motorized slide rails
    wing_l = _uv_chrome(translate_mesh(make_battered_slab(0.0052, 0.0032, 0.046, 0.0042, x_batter_top=0.0016, bevel=0.0005, segments=2), -0.0870, 0.0, 0.0138))
    wing_r = _uv_chrome(translate_mesh(make_battered_slab(0.0052, 0.0032, 0.046, 0.0042, x_batter_top=-0.0016, bevel=0.0005, segments=2), 0.0870, 0.0, 0.0138))
    sled_l = _uv_chrome(translate_mesh(_slim_box(0.0018, 0.044, 0.010, 0.0002), -0.0906, 0.0, 0.0096))
    sled_r = _uv_chrome(translate_mesh(_slim_box(0.0018, 0.044, 0.010, 0.0002), 0.0906, 0.0, 0.0096))

    # Dark-chrome stepped FL bezel surrounding (+0.001, +0.0018)
    bz_t = _uv_chrome(translate_mesh(_slim_box(0.1024, 0.0010, 0.0018, 0.00018), 0.001, 0.0129, 0.0148))
    bz_b = _uv_chrome(translate_mesh(_slim_box(0.1024, 0.0010, 0.0018, 0.00018), 0.001, -0.0093, 0.0148))
    bz_l = _uv_chrome(translate_mesh(_slim_box(0.0012, 0.0232, 0.0018, 0.00018), -0.0496, 0.0018, 0.0148))
    bz_r = _uv_chrome(translate_mesh(_slim_box(0.0012, 0.0232, 0.0018, 0.00018), 0.0516, 0.0018, 0.0148))

    # Left-hand rotary chrome collar & cobalt-blue glowing acrylic halo ring
    col_prof = [(-0.0016, 0.0104), (0.0020, 0.0104), (0.0024, 0.0092), (0.0024, 0.0084), (-0.0016, 0.0084)]
    vol_collar = _uv_chrome(translate_mesh(make_lathe_solid(col_prof, radial_segs=56), -0.068, 0.0032, 0.0148))
    halo_prof = [(-0.0008, 0.0091), (0.0026, 0.0091), (0.0026, 0.0080), (-0.0008, 0.0080)]
    vol_halo = _uv_cobalt_led(translate_mesh(make_lathe_solid(halo_prof, radial_segs=56), -0.068, 0.0032, 0.0151))

    # Right-hand gimbal chrome collar behind multi-jog joystick
    jog_col_prof = [(-0.0016, 0.0096), (0.0018, 0.0096), (0.0022, 0.0082), (-0.0016, 0.0082)]
    jog_collar = _uv_chrome(translate_mesh(make_lathe_solid(jog_col_prof, radial_segs=56), 0.070, 0.0032, 0.0148))

    mesh_chassis = merge_meshes([
        bench, pod_main, pod_brow, pod_lip, pod_cheek_l, pod_cheek_r, pod_collar,
        slab_back, f_top, f_bot, f_l, f_r,
        wing_l, wing_r, sled_l, sled_r,
        bz_t, bz_b, bz_l, bz_r,
        vol_collar, jog_collar,
    ])
    assert_ccw_outward(mesh_chassis, "car-kenwood-kdc/mesh_chassis")
    assert_ccw_outward(vol_halo, "car-kenwood-kdc/mesh_accent_emitter")

    # Left diamond-knurled rotary volume encoder with cobalt pointer pip
    kv_prof = [(-0.0038, 0.0076), (0.0050, 0.0076), (0.0054, 0.0072), (0.0058, 0.0046), (0.0051, 0.0018), (0.0053, 0.0)]
    kv_body = _uv_gunmetal(make_lathe_solid(kv_prof, radial_segs=56, knurl_amp=0.00022, knurl_r_range=(0, 1)))
    kv_cap = _uv_chrome(translate_mesh(make_lathe_solid([(0.0, 0.0048), (0.0010, 0.0044), (0.0010, 0.0)], radial_segs=56), 0.0, 0.0, 0.0050))
    kv_pip = _uv_cobalt_led(translate_mesh(_slim_box(0.0011, 0.0024, 0.0009, 0.0001), 0.0, 0.0040, 0.0060))
    mesh_knob_vol = merge_meshes([kv_body, kv_cap, kv_pip])
    assert_ccw_outward(mesh_knob_vol, "car-kenwood-kdc/mesh_knob_vol")

    # Right sculpted metallic Multi-Jog joystick (narrow shaft + flared concave hat)
    jg_prof = [
        (-0.0034, 0.0040),
        (0.0016, 0.0042),
        (0.0028, 0.0072),
        (0.0054, 0.0074),
        (0.0060, 0.0052),
        (0.0051, 0.0020),
        (0.0053, 0.0),
    ]
    jg_body = _uv_chrome(make_lathe_solid(jg_prof, radial_segs=56))
    jg_pip = _uv_cobalt_led(translate_mesh(_slim_box(0.0012, 0.0022, 0.0009, 0.0001), 0.0, 0.0036, 0.0059))
    mesh_knob_jog = merge_meshes([jg_body, jg_pip])
    assert_ccw_outward(mesh_knob_jog, "car-kenwood-kdc/mesh_knob_jog")

    # Lower chrome/gunmetal sculpted key
    b_body = _uv_gunmetal(_slim_box(0.0048, 0.0030, 0.0028, 0.00038))
    b_cob = _uv_cobalt_led(translate_mesh(_slim_box(0.0022, 0.0006, 0.0008, 0.0001), 0.0, 0.0007, 0.0015))
    b_jwl = _uv_jewel(translate_mesh(_slim_box(0.0016, 0.0006, 0.0008, 0.0001), 0.0, -0.0007, 0.0015))
    mesh_btn = merge_meshes([b_body, b_cob, b_jwl])
    assert_ccw_outward(mesh_btn, "car-kenwood-kdc/mesh_btn")

    mesh_fl = offset_scale_uv(make_display_quad(0.100, 0.0216, 0.0), 0.984, 0.968, 0.008, 0.016)
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.1012, 0.0222, 0.0))
    assert_ccw_outward(mesh_fl, "car-kenwood-kdc/mesh_fl")
    assert_ccw_outward(mesh_glass, "car-kenwood-kdc/mesh_glass")

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_btn_cap", mesh_btn, 1),
        GlbMeshSpec("mesh_knob_vol_cap", mesh_knob_vol, 1),
        GlbMeshSpec("mesh_knob_jog_cap", mesh_knob_jog, 1),
        GlbMeshSpec("mesh_fl_display", mesh_fl, 2),
        GlbMeshSpec("mesh_optical_glass", mesh_glass, 3),
        GlbMeshSpec("mesh_accent_emitter", vol_halo, 1),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Accent_Emitter", 6, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_FL", 4, (0.001, 0.0018, 0.0114)),
        GlbNodeSpec("Glass_Front_Pane", 5, (0.001, 0.0018, 0.0144)),
        GlbNodeSpec("Knob_Volume", 2, (-0.068, 0.0032, 0.0184)),
        GlbNodeSpec("Knob_Jog", 3, (0.070, 0.0032, 0.0184)),
        *[GlbNodeSpec(name, 1, (kx, -0.0188, 0.0158)) for name, kx in LOWER_KEYS],
    ]

    verify_uv_and_tilt_hygiene(
        "car-kenwood-kdc",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_accent_emitter", vol_halo, True),
            ("kv_body", kv_body, False),
            ("kv_cap", kv_cap, False),
            ("kv_pip", kv_pip, True),
            ("jg_body", jg_body, False),
            ("jg_pip", jg_pip, True),
            ("b_body", b_body, False),
            ("b_cob", b_cob, True),
            ("b_jwl", b_jwl, True),
            ("mesh_optical_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_fl, 0.001, 0.0018, 0.0114),
        pre_tilt_glass=translate_mesh(mesh_glass, 0.001, 0.0018, 0.0144),
    )
    _assert_no_collider_overlap(meshes, nodes, "car-kenwood-kdc")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"car-kenwood-kdc instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "car-kenwood-kdc.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] car-kenwood-kdc.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_car_kenwood_kdc()
