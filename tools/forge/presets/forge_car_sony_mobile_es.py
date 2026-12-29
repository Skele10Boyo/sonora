"""Standalone 3D CAD forge script for the Sony XAV-9500ES Mobile ES Reference Console.

Floating 10.1" (244 x 148 mm) bezel-less capacitive glass slab mounted on a CNC cantilever
arm from a recessed 1-DIN anodized chassis on the studio slate bench:
  - Diamond-cut satin-black aluminum perimeter frame with warm champagne-gold (#e8c882) rim.
  - 11 rear extruded anodized aluminum heatsink fins clearly visible in askew views.
  - Tactile gold-accented physical bottom hardware bar (VOL -, VOL +, HOME, VOICE, PREV, NEXT).
  - High-DPI capacitive display window (1536x512 Rgba16Float) + 10 depth-occluded on-screen
    interactive EQ drag zones (`Touch_Eq_0..9`) driving DspCommandHandle live.
"""
from __future__ import annotations

import io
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
    make_diamond_cut_knob,
    make_display_quad,
    make_lathe_solid,
    merge_meshes,
    offset_scale_uv,
    remap_planar_uv_xy,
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

HW_BAR_KEYS = [
    ("Button_VolumeDown", -0.098, "VOL -"),
    ("Button_VolumeUp", -0.066, "VOL +"),
    ("Button_Home", -0.034, "HOME"),
    ("Button_Voice", -0.002, "VOICE"),
    ("Button_TrackPrev", 0.030, "|<<"),
    ("Button_TrackNext", 0.062, ">>|"),
]
KNOB_VOL_POS = (0.101, -0.0560, 0.0310)
TOUCH_EQ_XS = [-0.090 + i * 0.020 for i in range(10)]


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


def _uv_dark_cavity(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.44, 0.31, 0.53, 0.53)


def _uv_rubber(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.44, 0.31, 0.53, 0.53)


def _uv_heatsink(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.44, 0.31, 0.02, 0.53)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.08, 0.05, 0.02, 0.90)


def _uv_gold_led(m: MeshData) -> MeshData:
    # Constant self-lit warm champagne-gold LED pip swatch u in [0.30..0.44], v in [0.88..0.97]
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.32, 0.90)


def _uv_gold_metal(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.50, 0.90)


def _uv_satin_black(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.66, 0.90)


def _uv_touch_hidden(m: MeshData) -> MeshData:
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


def _bake_xav9500es_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    u_scr = (uu - 0.012) / 0.976
    v_scr = (vv - 0.012) / 0.464
    wx = u_scr * 0.244 - 0.122
    wy = 0.076 - v_scr * 0.148

    brush = 0.56 * _value_noise(uu, vv, 10, 512, 9503) + 0.44 * _value_noise(uu, vv, 36, 512, 9511)
    micro = _value_noise(uu, vv, 160, 160, 9521)

    # Satin-black CNC anodized Mobile ES aluminum bezel & chin
    base_l = 0.068 + (brush - 0.5) * 0.018 + (micro - 0.5) * 0.006
    r = base_l * 0.97
    g = base_l * 0.98
    b = base_l * 1.02
    rough = np.clip(0.28 + (brush - 0.5) * 0.08, 0.20, 0.38)
    metal = np.full_like(uu, 0.92)
    ao = 0.92 + 0.08 * micro

    # Subtle recessed OLED glass bed darkening
    in_oled = (np.abs(wx) < 0.114) & (wy > -0.042) & (wy < 0.071) & (vv < 0.49)
    r = np.where(in_oled, 0.008, r)
    g = np.where(in_oled, 0.009, g)
    b = np.where(in_oled, 0.012, b)
    ao = np.where(in_oled, 0.24, ao)

    # Bottom-left island: finely anodized rear heatsink fin texture
    is_sink = (uu >= 0.012) & (uu <= 0.475) & (vv >= 0.515) & (vv <= 0.865)
    rib = 0.5 + 0.5 * np.sin(uu * 240.0)
    hval = 0.095 + (rib - 0.5) * 0.025 + (brush - 0.5) * 0.016
    r = np.where(is_sink, hval * 0.97, r)
    g = np.where(is_sink, hval * 0.98, g)
    b = np.where(is_sink, hval * 1.04, b)
    rough = np.where(is_sink, np.clip(0.32 + (brush - 0.5) * 0.08, 0.22, 0.42), rough)
    metal = np.where(is_sink, 0.94, metal)
    ao = np.where(is_sink, 0.82 + 0.18 * rib, ao)

    # Bottom-right island: dark anodized cavity & matte elastomer rubber texture
    is_dark_isl = (uu >= 0.515) & (uu <= 0.985) & (vv >= 0.515) & (vv <= 0.865)
    dark_fbm = 0.55 * _value_noise(uu, vv, 36, 36, 9533) + 0.30 * _value_noise(uu, vv, 96, 96, 9539) + 0.15 * micro
    dv = 0.032 + (dark_fbm - 0.5) * 0.010
    r = np.where(is_dark_isl, dv * 0.94, r)
    g = np.where(is_dark_isl, dv * 0.98, g)
    b = np.where(is_dark_isl, dv * 1.06, b)
    rough = np.where(is_dark_isl, np.clip(0.84 + (dark_fbm - 0.5) * 0.08, 0.74, 0.94), rough)
    metal = np.where(is_dark_isl, 0.08, metal)
    ao = np.where(is_dark_isl, 0.88 + 0.12 * dark_fbm, ao)

    # Auxiliary swatch strip vv in [0.89..0.965]
    is_aux = (vv >= 0.89) & (vv <= 0.965)
    r = np.where(is_aux, 0.08, r)
    g = np.where(is_aux, 0.085, g)
    b = np.where(is_aux, 0.095, b)
    rough = np.where(is_aux, 0.24, rough)
    metal = np.where(is_aux, 0.92, metal)
    ao = np.where(is_aux, 1.0, ao)

    # Active jewel swatch u in [0.012..0.115]
    in_jwl = is_aux & (uu >= 0.012) & (uu < 0.115)
    r = np.where(in_jwl, 0.91, r)
    g = np.where(in_jwl, 0.78, g)
    b = np.where(in_jwl, 0.51, b)
    rough = np.where(in_jwl, 0.10, rough)
    metal = np.where(in_jwl, 0.25, metal)

    # Warm champagne-gold (#e8c882) self-lit LED swatch u in [0.30..0.44]
    in_gled = is_aux & (uu >= 0.30) & (uu < 0.44)
    r = np.where(in_gled, 0.91, r)
    g = np.where(in_gled, 0.784, g)
    b = np.where(in_gled, 0.510, b)
    rough = np.where(in_gled, 0.12, rough)
    metal = np.where(in_gled, 0.10, metal)

    # Diamond-cut champagne-gold Mobile ES trim metal swatch u in [0.48..0.62]
    in_gold = is_aux & (uu >= 0.48) & (uu < 0.62)
    r = np.where(in_gold, 0.91 + (brush - 0.5) * 0.04, r)
    g = np.where(in_gold, 0.784 + (brush - 0.5) * 0.04, g)
    b = np.where(in_gold, 0.510 + (brush - 0.5) * 0.04, b)
    rough = np.where(in_gold, 0.16, rough)
    metal = np.where(in_gold, 0.98, metal)

    # Satin-black key cap / chassis body swatch u in [0.64..0.78]
    in_blk = is_aux & (uu >= 0.64) & (uu < 0.78)
    r = np.where(in_blk, 0.07 + (brush - 0.5) * 0.02, r)
    g = np.where(in_blk, 0.074 + (brush - 0.5) * 0.02, g)
    b = np.where(in_blk, 0.084 + (brush - 0.5) * 0.02, b)
    rough = np.where(in_blk, 0.24, rough)
    metal = np.where(in_blk, 0.90, metal)

    # Hidden touch-collider swatch u in [0.80..0.96]
    in_tc = is_aux & (uu >= 0.80) & (uu <= 0.96)
    r = np.where(in_tc, 0.02, r)
    g = np.where(in_tc, 0.02, g)
    b = np.where(in_tc, 0.025, b)
    rough = np.where(in_tc, 0.90, rough)
    metal = np.where(in_tc, 0.10, metal)

    h_all = np.where(is_sink, rib * 0.45 + brush * 0.35, np.where(is_dark_isl, dark_fbm * 0.28, brush * 0.55 + micro * 0.25))

    ar_img = Image.fromarray(_pack_rgba8(r, g, b, rough), mode="RGBA")
    draw = ImageDraw.Draw(ar_img)

    def wx_to_px(x_m: float) -> float:
        return (0.012 + ((x_m + 0.122) / 0.244) * 0.976) * size

    def wy_to_py(y_m: float) -> float:
        return (0.012 + ((0.076 - y_m) / 0.148) * 0.464) * size

    def draw_centered(text: str, cx_m: float, cy_m: float, font: ImageFont.ImageFont, fill: tuple[int, int, int, int]) -> None:
        bb = font.getbbox(text)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        draw.text((wx_to_px(cx_m) - tw * 0.5 - bb[0], wy_to_py(cy_m) - th * 0.5 - bb[1]), text, fill=fill, font=font)

    gold_ink = (232, 200, 130, 128)
    f_lbl = _load_font(12)
    # Legends centered cleanly at y = -0.0650 (>= 7 mm clear of bottom edge -0.072, >= 6.5 mm below keys)
    for _, kx, lbl in HW_BAR_KEYS:
        draw_centered(lbl, kx, -0.0650, f_lbl, gold_ink)
    draw_centered("MASTER", KNOB_VOL_POS[0], -0.0668, _load_font(9), gold_ink)

    buf = io.BytesIO()
    ar_img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.42)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_car_sony_mobile_es() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_xav9500es_atlas(1024)
    disp_ar = _utility_png(0.004, 0.006, 0.010, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.01, 0.015, 0.022, 0.18, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_xav9500es_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_display_oled", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.12, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_capacitive_glass", glass_ar, glass_nm, (0.01, 0.015, 0.022, 0.18), 0.0, 0.015, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # Exposed sculpted louvered 1-DIN chassis + 16 rear heatsink fins + 6 gold RCA pre-outs + 4 elastomer feet
    din_parts = make_louvered_din_chassis(
        width=0.178,
        height=0.048,
        depth=0.132,
        z_front=-0.006,
        cy=-0.044,
        uv_sleeve=_uv_heatsink,
        uv_trim=_uv_gold_metal,
        uv_dark=_uv_dark_cavity,
        uv_rubber=_uv_rubber,
        fin_count=12,
        rca_count=6,
        side_louvers=5,
        top_louvers=4,
        foot_height=0.0068,
        foot_radius=0.0085,
    )

    # Rigid CNC cantilever neck + champagne-gold side inlays & mounting collar
    cnc_neck = _uv_satin_black(translate_mesh(make_chamfered_box(0.096, 0.054, 0.032, top_front_chamfer=0.002, bevel=0.0012, segments=2), 0.0, -0.008, 0.000))
    neck_collar = _uv_dark_cavity(translate_mesh(make_chamfered_box(0.114, 0.060, 0.008, top_front_chamfer=0.001, bevel=0.0006, segments=1), 0.0, -0.012, -0.006))
    neck_gold_l = _uv_gold_metal(translate_mesh(_slim_box(0.0024, 0.050, 0.030, 0.0003), -0.0486, -0.008, 0.000))
    neck_gold_r = _uv_gold_metal(translate_mesh(_slim_box(0.0024, 0.050, 0.030, 0.0003), 0.0486, -0.008, 0.000))

    # 13 extruded rear anodized aluminum heatsink fins clearly visible in askew (+32 deg, -18 deg) views
    fins = []
    for i in range(13):
        fx = -0.114 + i * 0.0190
        fins.append(_uv_heatsink(translate_mesh(_slim_box(0.0038, 0.128, 0.017, 0.00035), fx, 0.004, 0.0075)))

    # Floating 10.1" (244 x 148 mm) CNC satin-black aluminum tablet slab (y in [-0.072..+0.076])
    def _slab_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -0.122, 0.122, -0.072, 0.076), 0.976, 0.464, 0.012, 0.012)

    slab_body = _slab_uv(translate_mesh(make_chamfered_box(0.244, 0.148, 0.0110, top_front_chamfer=0.0016, bevel=0.0010, segments=2), 0.0, 0.002, 0.0213))

    # Diamond-cut champagne-gold (#e8c882) Mobile ES perimeter chamfer rim & rear gold badge bar
    g_top = _uv_gold_metal(translate_mesh(_slim_box(0.245, 0.0018, 0.0038, 0.0003), 0.0, 0.0754, 0.0258))
    g_bot = _uv_gold_metal(translate_mesh(_slim_box(0.245, 0.0018, 0.0038, 0.0003), 0.0, -0.0714, 0.0258))
    g_left = _uv_gold_metal(translate_mesh(_slim_box(0.0018, 0.148, 0.0038, 0.0003), -0.1214, 0.002, 0.0258))
    g_right = _uv_gold_metal(translate_mesh(_slim_box(0.0018, 0.148, 0.0038, 0.0003), 0.1214, 0.002, 0.0258))
    g_chin_line = _uv_gold_metal(translate_mesh(_slim_box(0.228, 0.0010, 0.0016, 0.0002), 0.0, -0.0472, 0.0273))
    g_rear_bar = _uv_gold_metal(translate_mesh(_slim_box(0.236, 0.0034, 0.0030, 0.0003), 0.0, 0.068, 0.0145))

    # Recessed gold rotary collar bezel around right-chin Knob_Volume
    collar_prof = [
        (0.0266, 0.0079),
        (0.0266, 0.0091),
        (0.0277, 0.0091),
        (0.0281, 0.0085),
        (0.0281, 0.0079),
        (0.0266, 0.0079),
    ]
    vol_collar = _uv_gold_metal(translate_mesh(make_lathe_solid(collar_prof, radial_segs=48), KNOB_VOL_POS[0], KNOB_VOL_POS[1], 0.0))

    # 4 stainless hex fasteners on rear corners of cantilever tablet mounting plate
    rear_bolts = []
    for sx in (-0.088, 0.088):
        for sy in (-0.024, 0.048):
            rear_bolts.append(_uv_gold_metal(translate_mesh(make_hex_bolt(0.0018, 0.0014, segs=12), sx, sy, 0.0156)))

    mesh_chassis = merge_meshes([
        *din_parts,
        cnc_neck, neck_collar, neck_gold_l, neck_gold_r,
        *fins, slab_body, g_top, g_bot, g_left, g_right, g_chin_line, g_rear_bar,
        vol_collar, *rear_bolts,
    ])
    assert_ccw_outward(mesh_chassis, "car-sony-mobile-es/mesh_chassis")

    # Tactile champagne-gold-accented physical bottom hardware bar key (seg=2 chamfered cap)
    hk_base = _uv_satin_black(make_chamfered_box(0.0150, 0.0050, 0.0034, top_front_chamfer=0.00055, bevel=0.00038, segments=2))
    hk_gold = _uv_gold_led(translate_mesh(_slim_box(0.0114, 0.0008, 0.0008, 0.0001), 0.0, 0.0014, 0.0018))
    hk_jwl = _uv_jewel(translate_mesh(_slim_box(0.0024, 0.0007, 0.0008, 0.0001), 0.0, -0.0014, 0.0018))
    mesh_hw_key = merge_meshes([hk_base, hk_gold, hk_jwl])
    assert_ccw_outward(mesh_hw_key, "car-sony-mobile-es/mesh_hw_key")

    # 56-segment diamond-cut rotary volume commander (satin-black knurled drum + champagne-gold front bezel ring)
    knob_body = _uv_satin_black(make_diamond_cut_knob(radius=0.0076, depth=0.0082, radial_segs=56, chamfer=0.00048, knurl_amp=0.00028))
    cap_ring_prof = [
        (0.0038, 0.0049),
        (0.0038, 0.0061),
        (0.00425, 0.0061),
        (0.00425, 0.0053),
        (0.0038, 0.0049),
    ]
    knob_ring = _uv_gold_metal(make_lathe_solid(cap_ring_prof, radial_segs=56))
    mesh_knob_vol = merge_meshes([knob_body, knob_ring])
    assert_ccw_outward(mesh_knob_vol, "car-sony-mobile-es/mesh_knob_vol")

    # Depth-occluded interactive touch EQ band strip (sits at z=+0.0272 behind opaque Display_OLED at z=+0.0280)
    mesh_touch_eq = _uv_touch_hidden(make_display_quad(0.0060, 0.0400, 0.0))
    assert_ccw_outward(mesh_touch_eq, "car-sony-mobile-es/mesh_touch_eq")

    # High-DPI 1536x512 OLED display quad + anti-reflective bezel-less capacitive glass slab
    mesh_oled = offset_scale_uv(make_display_quad(0.224, 0.110, 0.0), 0.984, 0.960, 0.008, 0.020)
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.236, 0.120, 0.0))
    assert_ccw_outward(mesh_oled, "car-sony-mobile-es/mesh_oled")
    assert_ccw_outward(mesh_glass, "car-sony-mobile-es/mesh_glass")

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_hw_key_cap", mesh_hw_key, 0),
        GlbMeshSpec("mesh_touch_eq_cap", mesh_touch_eq, 0),
        GlbMeshSpec("mesh_oled_display", mesh_oled, 1),
        GlbMeshSpec("mesh_capacitive_glass", mesh_glass, 2),
        GlbMeshSpec("mesh_knob_vol", mesh_knob_vol, 0),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_OLED", 3, (0.0, 0.015, 0.0280)),
        GlbNodeSpec("Glass_Capacitive_Pane", 4, (0.0, 0.015, 0.0294)),
        *[GlbNodeSpec(name, 1, (kx, -0.0560, 0.0282)) for name, kx, _ in HW_BAR_KEYS],
        GlbNodeSpec("Knob_Volume", 5, KNOB_VOL_POS),
        *[GlbNodeSpec(f"Touch_Eq_{i}", 2, (tx, 0.015, 0.0272)) for i, tx in enumerate(TOUCH_EQ_XS)],
    ]

    verify_uv_and_tilt_hygiene(
        "car-sony-mobile-es",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("hk_base", hk_base, False),
            ("hk_gold", hk_gold, True),
            ("hk_jwl", hk_jwl, True),
            ("mesh_knob_vol", mesh_knob_vol, False),
            ("mesh_touch_eq_cap", mesh_touch_eq, False),
            ("mesh_capacitive_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_oled, 0.0, 0.015, 0.0280),
        pre_tilt_glass=translate_mesh(mesh_glass, 0.0, 0.015, 0.0294),
    )
    _assert_no_collider_overlap(meshes, nodes, "car-sony-mobile-es")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"car-sony-mobile-es instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "car-sony-mobile-es.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] car-sony-mobile-es.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_car_sony_mobile_es()
