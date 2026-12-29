"""Standalone 3D CAD forge script for the 2004 Sony Xplod CDX-M8800 "Motion Blade" FL Deck.

Dimensions: 180 x 50 mm brushed dark-titanium motorized flip-faceplate divided by a sharp
chamfered metallic Motion Blade ridge, sculpted mirror-chrome Xplod end-wings, crimson-backlit
left rotary jog/volume cylinder, 6 lower crimson-lit hardware keys, and a wide 8-shade
blue-white/crimson fluorescent dot-matrix window (1024x256 Rgba16Float).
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
    remap_glass_safe_uv,
    remap_planar_uv_xy,
    rotate_mesh_x,
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise
from cad_lib.uv_linter import verify_uv_and_tilt_hygiene

LOWER_KEYS = [
    ("Button_Source", -0.026),
    ("Button_Bbe", -0.006),
    ("Button_Dso", 0.014),
    ("Button_Memory_1", 0.034),
    ("Button_Memory_2", 0.054),
    ("Button_Flat", 0.074),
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
    return offset_scale_uv(_normalize_uv(m), 0.44, 0.31, 0.02, 0.53)


def _uv_slate(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.44, 0.31, 0.53, 0.53)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.08, 0.05, 0.02, 0.90)


def _uv_crimson_led(m: MeshData) -> MeshData:
    # Constant self-lit LED swatch zone u in [0.30..0.44], v in [0.88..0.97]
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.32, 0.90)


def _uv_chrome(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.50, 0.90)


def _uv_titanium(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.66, 0.90)


def _uv_dark_recess(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.82, 0.90)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.00025) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _assert_no_collider_overlap(meshes: list[GlbMeshSpec], nodes: list[GlbNodeSpec], label: str) -> None:
    prefixes = ("Knob_", "Button_", "Fader_", "Touch_")
    aabbs: list[tuple[str, np.ndarray, np.ndarray]] = []
    for n in nodes:
        if not n.name.startswith(prefixes):
            continue
        pos = meshes[n.mesh_index].mesh.positions * np.array(n.scale, dtype=np.float32) + np.array(n.translation, dtype=np.float32)
        aabbs.append((n.name, pos.min(axis=0) - 0.004, pos.max(axis=0) + 0.004))
    for i in range(len(aabbs)):
        na, mina, maxa = aabbs[i]
        for j in range(i + 1, len(aabbs)):
            nb, minb, maxb = aabbs[j]
            if np.all(mina < maxb) and np.all(maxa > minb):
                raise ValueError(f"{label}: 3D collider AABB overlap between {na} and {nb}")


def _bake_m8800_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    u_din = (uu - 0.012) / 0.976
    v_din = (vv - 0.012) / 0.464
    wx = u_din * 0.180 - 0.090
    wy = 0.025 - v_din * 0.050

    brush = 0.56 * _value_noise(uu, vv, 10, 512, 8803) + 0.44 * _value_noise(uu, vv, 40, 512, 8807)
    micro = _value_noise(uu, vv, 160, 160, 8819)

    # Dark gunmetal-titanium motorized Sony Xplod Motion Blade faceplate
    base_l = 0.14 + (brush - 0.5) * 0.042 + (micro - 0.5) * 0.012
    r = base_l * 0.95
    g = base_l * 0.98
    b = base_l * 1.06
    rough = np.clip(0.26 + (brush - 0.5) * 0.10, 0.16, 0.38)
    metal = np.full_like(uu, 0.93)
    ao = 0.92 + 0.08 * micro

    # Subtle crimson shadow under the angled blade ridge line
    in_ridge = (np.abs(wy + 0.0108) < 0.0016) & (vv < 0.49)
    r = np.where(in_ridge, 0.22, r)
    g = np.where(in_ridge, 0.03, g)
    b = np.where(in_ridge, 0.05, b)
    ao = np.where(in_ridge, 0.34, ao)

    # Recessed FL display window AO
    in_disp = (wx > -0.037) & (wx < 0.069) & (wy > -0.0085) & (wy < 0.0135) & (vv < 0.49)
    r = np.where(in_disp, 0.007, r)
    g = np.where(in_disp, 0.009, g)
    b = np.where(in_disp, 0.015, b)
    ao = np.where(in_disp, 0.20, ao)

    # Bottom-left island: dark leatherette 1-DIN pod
    is_leather = (uu >= 0.012) & (uu <= 0.475) & (vv >= 0.515) & (vv <= 0.865)
    pebble = 0.52 * _value_noise(uu, vv, 96, 96, 8821) + 0.30 * _value_noise(uu, vv, 192, 192, 8831) + 0.18 * micro
    lv = 0.044 + (pebble - 0.5) * 0.018
    r = np.where(is_leather, lv * 0.96, r)
    g = np.where(is_leather, lv * 0.97, g)
    b = np.where(is_leather, lv * 1.04, b)
    rough = np.where(is_leather, np.clip(0.73 + (pebble - 0.5) * 0.14, 0.58, 0.88), rough)
    metal = np.where(is_leather, 0.04, metal)
    ao = np.where(is_leather, 0.84 + 0.16 * pebble, ao)

    # Bottom-right island: dark studio slate bench
    is_slate = (uu >= 0.515) & (uu <= 0.985) & (vv >= 0.515) & (vv <= 0.865)
    slate_fbm = 0.55 * _value_noise(uu, vv, 24, 24, 8837) + 0.30 * _value_noise(uu, vv, 64, 64, 8839) + 0.15 * micro
    sv = 0.056 + (slate_fbm - 0.5) * 0.015
    r = np.where(is_slate, sv * 0.94, r)
    g = np.where(is_slate, sv * 0.99, g)
    b = np.where(is_slate, sv * 1.08, b)
    rough = np.where(is_slate, np.clip(0.86 + (slate_fbm - 0.5) * 0.08, 0.78, 0.96), rough)
    metal = np.where(is_slate, 0.05, metal)
    ao = np.where(is_slate, 0.88 + 0.12 * slate_fbm, ao)

    # Auxiliary swatch strip vv in [0.89..0.965]
    is_aux = (vv >= 0.89) & (vv <= 0.965)
    r = np.where(is_aux, 0.14, r)
    g = np.where(is_aux, 0.15, g)
    b = np.where(is_aux, 0.18, b)
    rough = np.where(is_aux, 0.22, rough)
    metal = np.where(is_aux, 0.92, metal)
    ao = np.where(is_aux, 1.0, ao)

    # Active toggle jewel pip swatch u in [0.012..0.115]
    in_jwl = is_aux & (uu >= 0.012) & (uu < 0.115)
    r = np.where(in_jwl, 1.00, r)
    g = np.where(in_jwl, 0.18, g)
    b = np.where(in_jwl, 0.24, b)
    rough = np.where(in_jwl, 0.08, rough)
    metal = np.where(in_jwl, 0.05, metal)

    # Constant self-lit Sony Xplod crimson halo/LED swatch u in [0.30..0.44] (#ff283c)
    in_red = is_aux & (uu >= 0.30) & (uu < 0.44)
    r = np.where(in_red, 1.00, r)
    g = np.where(in_red, 0.155, g)
    b = np.where(in_red, 0.235, b)
    rough = np.where(in_red, 0.08, rough)
    metal = np.where(in_red, 0.04, metal)

    # Mirror chrome Xplod blade & end-wing swatch u in [0.48..0.62]
    in_chr = is_aux & (uu >= 0.48) & (uu < 0.62)
    r = np.where(in_chr, 0.88 + (brush - 0.5) * 0.06, r)
    g = np.where(in_chr, 0.91 + (brush - 0.5) * 0.06, g)
    b = np.where(in_chr, 0.96 + (brush - 0.5) * 0.06, b)
    rough = np.where(in_chr, 0.12, rough)
    metal = np.where(in_chr, 0.99, metal)

    # Brushed dark-titanium key/knob body swatch u in [0.64..0.78]
    in_tit = is_aux & (uu >= 0.64) & (uu < 0.78)
    r = np.where(in_tit, 0.15 + (brush - 0.5) * 0.04, r)
    g = np.where(in_tit, 0.16 + (brush - 0.5) * 0.04, g)
    b = np.where(in_tit, 0.19 + (brush - 0.5) * 0.04, b)
    rough = np.where(in_tit, 0.26, rough)
    metal = np.where(in_tit, 0.90, metal)

    # Dark cavity swatch u in [0.80..0.96]
    in_dk = is_aux & (uu >= 0.80) & (uu <= 0.96)
    r = np.where(in_dk, 0.015, r)
    g = np.where(in_dk, 0.016, g)
    b = np.where(in_dk, 0.022, b)
    rough = np.where(in_dk, 0.85, rough)
    metal = np.where(in_dk, 0.10, metal)

    h_all = np.where(is_leather, pebble * 0.82, np.where(is_slate, slate_fbm * 0.28, brush * 0.70 + micro * 0.30))

    ar_img = Image.fromarray(_pack_rgba8(r, g, b, rough), mode="RGBA")
    draw = ImageDraw.Draw(ar_img)

    def wx_to_px(x_m: float) -> float:
        return (0.012 + ((x_m + 0.090) / 0.180) * 0.976) * size

    def wy_to_py(y_m: float) -> float:
        return (0.012 + ((0.025 - y_m) / 0.050) * 0.464) * size

    def draw_centered(text: str, cx_m: float, cy_m: float, font: ImageFont.ImageFont, fill: tuple[int, int, int, int]) -> None:
        bb = font.getbbox(text)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        draw.text((wx_to_px(cx_m) - tw * 0.5 - bb[0], wy_to_py(cy_m) - th * 0.5 - bb[1]), text, fill=fill, font=font)

    f_hdr = _load_font(15)
    f_tiny = _load_font(10)
    silver_ink = (228, 236, 248, 118)
    crimson_ink = (255, 52, 72, 120)

    # Header text strictly >= 5.8 mm clear of DIN top (+0.025) and FL bezel (+0.013)
    draw_centered("SONY   ·   CDX-M8800", 0.016, 0.0190, f_hdr, silver_ink)
    draw_centered("Xplod", -0.064, 0.0188, f_tiny, crimson_ink)

    buf = io.BytesIO()
    ar_img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.44)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_car_sony_cdx_m8800() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_m8800_atlas(1024)
    disp_ar = _utility_png(0.008, 0.012, 0.022, 0.16, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.03, 0.06, 0.24, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_m8800_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_display_vfd", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.16, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_fl_glass", glass_ar, glass_nm, (0.02, 0.03, 0.06, 0.24), 0.0, 0.02, (0.0, 0.0, 0.0), "BLEND"),
    ]

    bench = _uv_slate(translate_mesh(make_chamfered_box(0.330, 0.014, 0.240, top_front_chamfer=0.0028, bevel=0.0014, segments=2), 0.0, -0.050, -0.042))
    pod_main = _uv_leather(translate_mesh(make_chamfered_box(0.248, 0.084, 0.146, top_front_chamfer=0.012, bevel=0.003, segments=2), 0.0, -0.002, -0.072))
    pod_brow = _uv_leather(translate_mesh(make_chamfered_box(0.248, 0.011, 0.038, top_front_chamfer=0.0045, bevel=0.002, segments=2), 0.0, 0.0355, 0.002))
    pod_lip = _uv_leather(translate_mesh(make_chamfered_box(0.248, 0.014, 0.032, top_front_chamfer=0.003, bevel=0.0015, segments=2), 0.0, -0.036, 0.002))
    pod_cheek_l = _uv_leather(translate_mesh(make_battered_slab(0.033, 0.030, 0.078, 0.036, x_batter_top=-0.002, bevel=0.002, segments=2), -0.1075, -0.002, 0.001))
    pod_cheek_r = _uv_leather(translate_mesh(make_battered_slab(0.033, 0.030, 0.078, 0.036, x_batter_top=0.002, bevel=0.002, segments=2), 0.1075, -0.002, 0.001))
    pod_collar = _uv_slate(translate_mesh(_slim_box(0.186, 0.056, 0.008, 0.0008), 0.0, 0.0, 0.0055))

    def _din_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -0.090, 0.090, -0.025, 0.025), 0.976, 0.464, 0.012, 0.012)

    fascia_back = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.050, 0.010, top_front_chamfer=0.0012, bevel=0.0005, segments=2), 0.0, 0.0, 0.0052))
    f_top = _din_uv(translate_mesh(_slim_box(0.180, 0.0120, 0.0042, 0.00018), 0.0, 0.0190, 0.0123))
    f_bot = _din_uv(translate_mesh(rotate_mesh_x(make_chamfered_box(0.180, 0.0170, 0.0048, top_front_chamfer=0.0008, bevel=0.0004, segments=1), math.radians(-5.0)), 0.0, -0.0165, 0.0126))
    f_left = _din_uv(translate_mesh(_slim_box(0.054, 0.0210, 0.0042, 0.00015), -0.063, 0.0025, 0.0123))
    f_right = _din_uv(translate_mesh(_slim_box(0.022, 0.0210, 0.0042, 0.00015), 0.079, 0.0025, 0.0123))

    # Signature angled metallic "Motion Blade" ridge sweeping across the flip faceplate
    blade_main = _uv_chrome(translate_mesh(rotate_mesh_x(make_chamfered_box(0.168, 0.0024, 0.0044, top_front_chamfer=0.0009, bevel=0.0004, segments=1), math.radians(24.0)), 0.0, -0.0108, 0.0160))
    blade_accent = _uv_crimson_led(translate_mesh(_slim_box(0.118, 0.0008, 0.0014, 0.00015), 0.016, -0.0120, 0.0172))

    # Subtle sculpted mirror-chrome Xplod side end-wings
    wing_l = _uv_chrome(translate_mesh(make_battered_slab(0.0052, 0.0038, 0.046, 0.0062, x_batter_top=0.0018, bevel=0.0005, segments=1), -0.0875, 0.0, 0.0138))
    wing_r = _uv_chrome(translate_mesh(make_battered_slab(0.0052, 0.0038, 0.046, 0.0062, x_batter_top=-0.0018, bevel=0.0005, segments=1), 0.0875, 0.0, 0.0138))
    top_trim = _uv_chrome(translate_mesh(_slim_box(0.170, 0.0011, 0.0020, 0.0002), 0.0, 0.0238, 0.0145))

    # Inner FL bezel rails with 0.4 mm diamond-cut chamfer
    bz_t = _uv_chrome(translate_mesh(_slim_box(0.106, 0.0010, 0.0016, 0.0004), 0.016, 0.0132, 0.0147))
    bz_b = _uv_dark_recess(translate_mesh(_slim_box(0.106, 0.0010, 0.0016, 0.0004), 0.016, -0.0082, 0.0147))

    # Blazing crimson-backlit translucent acrylic halo ring split into its own emitter mesh (56-seg)
    halo_prof = [(-0.0016, 0.0104), (0.0018, 0.0104), (0.0023, 0.0092), (0.0023, 0.0085), (-0.0016, 0.0085)]
    red_halo = _uv_crimson_led(translate_mesh(make_lathe_solid(halo_prof, radial_segs=56), -0.064, 0.0025, 0.0148))
    outer_prof = [(-0.0015, 0.0114), (0.0014, 0.0114), (0.0018, 0.0105), (0.0018, 0.0100), (-0.0015, 0.0100)]
    outer_ring = _uv_chrome(translate_mesh(make_lathe_solid(outer_prof, radial_segs=56), -0.064, 0.0025, 0.0146))

    mesh_chassis = merge_meshes([
        bench, pod_main, pod_brow, pod_lip, pod_cheek_l, pod_cheek_r, pod_collar,
        fascia_back, f_top, f_bot, f_left, f_right,
        blade_main, wing_l, wing_r, top_trim, bz_t, bz_b, outer_ring,
    ])
    mesh_crimson_emitter = merge_meshes([blade_accent, red_halo])
    assert_ccw_outward(mesh_chassis, "car-sony-cdx-m8800/mesh_chassis")
    assert_ccw_outward(mesh_crimson_emitter, "car-sony-cdx-m8800/mesh_crimson_emitter")

    # Crimson-backlit rotary jog/volume cylinder (56-seg + 0.4 mm crown chamfer) with machined chrome chamfer rim
    kv_prof = [(-0.0044, 0.0082), (0.0046, 0.0082), (0.0060, 0.0078), (0.0064, 0.0074), (0.0064, 0.0054), (0.0058, 0.0018), (0.0060, 0.0)]
    kv_body = _uv_titanium(make_lathe_solid(kv_prof, radial_segs=56, knurl_amp=0.00018, knurl_r_range=(0, 1)))
    kv_rim = _uv_chrome(make_lathe_solid([(0.0046, 0.0074), (0.0063, 0.0070), (0.0063, 0.0063), (0.0046, 0.0065)], radial_segs=56))
    kv_pip = _uv_crimson_led(translate_mesh(_slim_box(0.0014, 0.0028, 0.0010, 0.0001), 0.0, 0.0042, 0.0062))
    mesh_knob_vol = merge_meshes([kv_body, kv_rim, kv_pip])
    assert_ccw_outward(mesh_knob_vol, "car-sony-cdx-m8800/mesh_knob_vol_cap")

    # Lower blade-ridge crimson-lit hardware keys
    kb_body = _uv_titanium(_slim_box(0.0066, 0.0032, 0.0028, 0.0004))
    kb_led = _uv_crimson_led(translate_mesh(_slim_box(0.0036, 0.0007, 0.0008, 0.0001), 0.0, 0.0008, 0.0015))
    kb_jwl = _uv_jewel(translate_mesh(_slim_box(0.0016, 0.0007, 0.0008, 0.0001), 0.0, -0.0007, 0.0015))
    mesh_key = merge_meshes([kb_body, kb_led, kb_jwl])
    assert_ccw_outward(mesh_key, "car-sony-cdx-m8800/mesh_blade_key_cap")

    mesh_fl = offset_scale_uv(make_display_quad(0.104, 0.021, 0.0), 0.976, 0.936, 0.012, 0.032)
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.105, 0.0214, 0.0))
    assert_ccw_outward(mesh_fl, "car-sony-cdx-m8800/mesh_fl")
    assert_ccw_outward(mesh_glass, "car-sony-cdx-m8800/mesh_glass")

    verify_uv_and_tilt_hygiene(
        "car-sony-cdx-m8800",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_crimson_emitter", mesh_crimson_emitter, True),
            ("kv_body", merge_meshes([kv_body, kv_rim]), False),
            ("kv_pip", kv_pip, True),
            ("kb_body", kb_body, False),
            ("kb_emit", merge_meshes([kb_led, kb_jwl]), True),
            ("mesh_fl_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_fl, 0.016, 0.0025, 0.0116),
        pre_tilt_glass=translate_mesh(mesh_glass, 0.016, 0.0025, 0.0144),
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_crimson_emitter", mesh_crimson_emitter, 0),
        GlbMeshSpec("mesh_knob_vol_cap", mesh_knob_vol, 0),
        GlbMeshSpec("mesh_blade_key_cap", mesh_key, 0),
        GlbMeshSpec("mesh_fl_display", mesh_fl, 1),
        GlbMeshSpec("mesh_fl_glass", mesh_glass, 2),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Crimson_Halo_Emitter", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_FL", 4, (0.016, 0.0025, 0.0116)),
        GlbNodeSpec("Glass_FL_Pane", 5, (0.016, 0.0025, 0.0144)),
        GlbNodeSpec("Knob_Volume", 2, (-0.064, 0.0025, 0.0192)),
        *[GlbNodeSpec(name, 3, (kx, -0.0182, 0.0164)) for name, kx in LOWER_KEYS],
    ]

    _assert_no_collider_overlap(meshes, nodes, "car-sony-cdx-m8800")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"car-sony-cdx-m8800 instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "car-sony-cdx-m8800.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] car-sony-cdx-m8800.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_car_sony_cdx_m8800()
