"""Standalone 3D CAD forge script for the 2007 Alpine CDA-9887 Biolite IMPRINT DSP Receiver.

Dimensions: 180 x 50 mm brushed gunmetal-titanium 1-DIN faceplate inside a sculpted dark
leather dashboard console pod on the studio slate bench:
  - Off-center left pop-out knurled rotary encoder surrounded by glowing ice-cyan halo ring.
  - 4 angled left-wing SOURCE / IMPRINT / BAND / MX illuminated hardware buttons.
  - Bottom row of 6 sculpted preset keys.
  - Wide recessed high-contrast Biolite polymer-OLED window (1024x256 Rgba16Float).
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
    make_recessed_bezel_rim,
    merge_meshes,
    offset_scale_uv,
    remap_glass_safe_uv,
    remap_planar_uv_xy,
    rotate_mesh_y,
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise
from cad_lib.uv_linter import verify_uv_and_tilt_hygiene

WING_BUTTONS = [
    ("Button_Source", -0.081, 0.0085),
    ("Button_Imprint", -0.065, 0.0085),
    ("Button_Dbfb", -0.081, -0.0075),
    ("Button_Flat", -0.065, -0.0075),
]
PRESET_XS = [-0.0150, 0.0038, 0.0226, 0.0414, 0.0602, 0.0790]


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


def _uv_ice_led(m: MeshData) -> MeshData:
    # Matches pbr.wgsl constant self-lit LED swatch zone u in [0.30..0.44], v in [0.88..0.97]
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.32, 0.90)


def _uv_silver(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.50, 0.90)


def _uv_gunmetal(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.66, 0.90)


def _uv_slot_dark(m: MeshData) -> MeshData:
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


def _bake_cda9887_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    u_din = (uu - 0.012) / 0.976
    v_din = (vv - 0.012) / 0.464
    wx = u_din * 0.180 - 0.090
    wy = 0.025 - v_din * 0.050

    brush = 0.56 * _value_noise(uu, vv, 10, 512, 9887) + 0.44 * _value_noise(uu, vv, 36, 512, 9893)
    micro = _value_noise(uu, vv, 160, 160, 9901)

    # Brushed gunmetal-titanium 2007 Alpine faceplate
    base_l = 0.24 + (brush - 0.5) * 0.055 + (micro - 0.5) * 0.014
    r = base_l * 0.96
    g = base_l * 1.00
    b = base_l * 1.08
    rough = np.clip(0.28 + (brush - 0.5) * 0.10, 0.18, 0.40)
    metal = np.full_like(uu, 0.94)
    ao = 0.92 + 0.08 * micro

    # Subtle lower preset shelf dark-anodized strip
    in_shelf = (wy < -0.0125) & (wx > -0.026) & (vv < 0.49)
    r = np.where(in_shelf, 0.11 + (brush - 0.5) * 0.025, r)
    g = np.where(in_shelf, 0.12 + (brush - 0.5) * 0.025, g)
    b = np.where(in_shelf, 0.14 + (brush - 0.5) * 0.025, b)
    rough = np.where(in_shelf, 0.36, rough)

    # Biolite window recess AO
    in_disp = (wx > -0.021) & (wx < 0.081) & (wy > -0.0065) & (wy < 0.0155) & (vv < 0.49)
    r = np.where(in_disp, 0.008, r)
    g = np.where(in_disp, 0.011, g)
    b = np.where(in_disp, 0.016, b)
    ao = np.where(in_disp, 0.20, ao)

    # Bottom-left island: dark leather-grain 1-DIN pod
    is_leather = (uu >= 0.012) & (uu <= 0.475) & (vv >= 0.515) & (vv <= 0.865)
    pebble = 0.52 * _value_noise(uu, vv, 96, 96, 9907) + 0.30 * _value_noise(uu, vv, 192, 192, 9923) + 0.18 * micro
    lv = 0.044 + (pebble - 0.5) * 0.018
    r = np.where(is_leather, lv * 0.96, r)
    g = np.where(is_leather, lv * 0.98, g)
    b = np.where(is_leather, lv * 1.05, b)
    rough = np.where(is_leather, np.clip(0.73 + (pebble - 0.5) * 0.14, 0.58, 0.88), rough)
    metal = np.where(is_leather, 0.04, metal)
    ao = np.where(is_leather, 0.84 + 0.16 * pebble, ao)

    # Bottom-right island: dark studio slate bench
    is_slate = (uu >= 0.515) & (uu <= 0.985) & (vv >= 0.515) & (vv <= 0.865)
    slate_fbm = 0.55 * _value_noise(uu, vv, 24, 24, 9929) + 0.30 * _value_noise(uu, vv, 64, 64, 9931) + 0.15 * micro
    sv = 0.056 + (slate_fbm - 0.5) * 0.015
    r = np.where(is_slate, sv * 0.94, r)
    g = np.where(is_slate, sv * 0.99, g)
    b = np.where(is_slate, sv * 1.08, b)
    rough = np.where(is_slate, np.clip(0.86 + (slate_fbm - 0.5) * 0.08, 0.78, 0.96), rough)
    metal = np.where(is_slate, 0.05, metal)
    ao = np.where(is_slate, 0.88 + 0.12 * slate_fbm, ao)

    # Auxiliary swatch strip vv in [0.89..0.965] (>= 8px away from wrap edges)
    is_aux = (vv >= 0.89) & (vv <= 0.965)
    r = np.where(is_aux, 0.18, r)
    g = np.where(is_aux, 0.19, g)
    b = np.where(is_aux, 0.22, b)
    rough = np.where(is_aux, 0.26, rough)
    metal = np.where(is_aux, 0.90, metal)
    ao = np.where(is_aux, 1.0, ao)

    # Active jewel pip swatch u in [0.012..0.115]
    in_jwl = is_aux & (uu >= 0.012) & (uu < 0.115)
    r = np.where(in_jwl, 0.18, r)
    g = np.where(in_jwl, 0.94, g)
    b = np.where(in_jwl, 1.00, b)
    rough = np.where(in_jwl, 0.08, rough)
    metal = np.where(in_jwl, 0.05, metal)

    # Constant self-lit ice-cyan backlight ring/slit swatch u in [0.30..0.44]
    in_ice = is_aux & (uu >= 0.30) & (uu < 0.44)
    r = np.where(in_ice, 0.16, r)
    g = np.where(in_ice, 0.85, g)
    b = np.where(in_ice, 1.00, b)
    rough = np.where(in_ice, 0.08, rough)
    metal = np.where(in_ice, 0.05, metal)

    # Bright silver-titanium trim swatch u in [0.48..0.62]
    in_slv = is_aux & (uu >= 0.48) & (uu < 0.62)
    r = np.where(in_slv, 0.72 + (brush - 0.5) * 0.06, r)
    g = np.where(in_slv, 0.75 + (brush - 0.5) * 0.06, g)
    b = np.where(in_slv, 0.80 + (brush - 0.5) * 0.06, b)
    rough = np.where(in_slv, 0.20, rough)
    metal = np.where(in_slv, 0.96, metal)

    # Brushed gunmetal key/knob body swatch u in [0.64..0.78]
    in_gun = is_aux & (uu >= 0.64) & (uu < 0.78)
    r = np.where(in_gun, 0.20 + (brush - 0.5) * 0.04, r)
    g = np.where(in_gun, 0.21 + (brush - 0.5) * 0.04, g)
    b = np.where(in_gun, 0.24 + (brush - 0.5) * 0.04, b)
    rough = np.where(in_gun, 0.28, rough)
    metal = np.where(in_gun, 0.90, metal)

    # Dark CD slot swatch u in [0.80..0.96]
    in_slt = is_aux & (uu >= 0.80) & (uu <= 0.96)
    r = np.where(in_slt, 0.015, r)
    g = np.where(in_slt, 0.017, g)
    b = np.where(in_slt, 0.022, b)
    rough = np.where(in_slt, 0.88, rough)
    metal = np.where(in_slt, 0.08, metal)

    h_all = np.where(is_leather, pebble * 0.82, np.where(is_slate, slate_fbm * 0.28, brush * 0.72 + micro * 0.28))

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

    f_brand = _load_font(16)
    f_tiny = _load_font(9)
    ice_ink = (150, 232, 255, 118)
    white_ink = (232, 240, 248, 112)

    # Silkscreen strictly >= 5.5 mm clear of DIN edges & bezels
    draw_centered("ALPINE  CDA-9887", -0.050, 0.0185, f_brand, white_ink)
    draw_centered("IMPRINT · BIOLITE", -0.072, -0.0180, f_tiny, ice_ink)

    buf = io.BytesIO()
    ar_img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.44)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_car_alpine_cda9887() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_cda9887_atlas(1024)
    disp_ar = _utility_png(0.008, 0.014, 0.022, 0.16, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.05, 0.08, 0.22, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_cda9887_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_display_oel", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.16, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_biolite_glass", glass_ar, glass_nm, (0.02, 0.05, 0.08, 0.22), 0.0, 0.02, (0.0, 0.0, 0.0), "BLEND"),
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
    f_top = _din_uv(translate_mesh(_slim_box(0.180, 0.0100, 0.0042, 0.00018), 0.0, 0.0200, 0.0123))
    f_bot = _din_uv(translate_mesh(_slim_box(0.180, 0.0190, 0.0042, 0.00018), 0.0, -0.0155, 0.0123))
    f_left = _din_uv(translate_mesh(_slim_box(0.070, 0.0210, 0.0042, 0.00015), -0.055, 0.0045, 0.0123))
    f_right = _din_uv(translate_mesh(_slim_box(0.010, 0.0210, 0.0042, 0.00015), 0.085, 0.0045, 0.0123))

    # Top disc loading slot reveal & sculpted silver-titanium lower trim bar
    cd_slot = _uv_slot_dark(translate_mesh(_slim_box(0.100, 0.0020, 0.0016, 0.00015), 0.030, 0.0218, 0.0143))
    trim_bot = _uv_silver(translate_mesh(_slim_box(0.176, 0.0014, 0.0020, 0.0002), 0.0, -0.0238, 0.0145))
    trim_mid = _uv_silver(translate_mesh(_slim_box(0.112, 0.0010, 0.0018, 0.0002), 0.030, -0.0115, 0.0147))

    # Crisp inner Biolite OLED surround frame with 0.4 mm chamfer
    oel_rim = _uv_silver(
        make_recessed_bezel_rim(0.0996, 0.0203, rim_w=0.0012, depth=0.0016, cx=0.030, cy=0.0045, cz=0.0146, chamfer=0.0004)
    )

    # Glowing ice-cyan acrylic ring collar split into its own emitter mesh (56-seg)
    halo_prof = [(-0.0015, 0.0102), (0.0018, 0.0102), (0.0022, 0.0091), (0.0022, 0.0085), (-0.0015, 0.0085)]
    halo_ring = _uv_ice_led(translate_mesh(make_lathe_solid(halo_prof, radial_segs=56), -0.040, 0.0015, 0.0148))
    collar_prof = [(-0.0015, 0.0112), (0.0012, 0.0112), (0.0016, 0.0102), (0.0016, 0.0098), (-0.0015, 0.0098)]
    outer_collar = _uv_silver(translate_mesh(make_lathe_solid(collar_prof, radial_segs=56), -0.040, 0.0015, 0.0146))

    mesh_chassis = merge_meshes([
        bench, pod_main, pod_brow, pod_lip, pod_cheek_l, pod_cheek_r, pod_collar,
        fascia_back, f_top, f_bot, f_left, f_right,
        cd_slot, trim_bot, trim_mid, oel_rim, outer_collar,
    ])
    assert_ccw_outward(mesh_chassis, "car-alpine-cda9887/mesh_chassis")
    assert_ccw_outward(halo_ring, "car-alpine-cda9887/mesh_halo_emitter")

    # Iconic pop-out knurled rotary encoder (56-seg + 0.4 mm crown chamfer) with silver bezel cap & ice-cyan indicator pip
    kv_prof = [(-0.0048, 0.0082), (0.0052, 0.0082), (0.0066, 0.0078), (0.0070, 0.0074), (0.0070, 0.0054), (0.0064, 0.0018), (0.0066, 0.0)]
    kv_body = _uv_gunmetal(make_lathe_solid(kv_prof, radial_segs=56, knurl_amp=0.00020, knurl_r_range=(0, 1)))
    kv_ring = _uv_silver(make_lathe_solid([(0.0052, 0.0072), (0.0069, 0.0068), (0.0069, 0.0061), (0.0052, 0.0063)], radial_segs=56))
    kv_pip = _uv_ice_led(translate_mesh(_slim_box(0.0012, 0.0026, 0.0010, 0.0001), 0.0, 0.0042, 0.0068))
    mesh_knob_vol = merge_meshes([kv_body, kv_ring, kv_pip])
    assert_ccw_outward(mesh_knob_vol, "car-alpine-cda9887/mesh_knob_vol_cap")

    # Angled left-wing backlit button (subtle Y-cant toward driver)
    wb_body = _uv_gunmetal(_slim_box(0.0052, 0.0036, 0.0030, 0.0004))
    wb_led = _uv_ice_led(translate_mesh(_slim_box(0.0030, 0.0007, 0.0008, 0.0001), 0.0, 0.0009, 0.0016))
    mesh_wing_btn = rotate_mesh_y(merge_meshes([wb_body, wb_led]), math.radians(-8.0))
    assert_ccw_outward(mesh_wing_btn, "car-alpine-cda9887/mesh_wing_btn_cap")

    # Bottom row sculpted preset key with active jewel pip
    pk_body = _uv_gunmetal(_slim_box(0.0070, 0.0032, 0.0028, 0.0004))
    pk_jwl = _uv_jewel(translate_mesh(_slim_box(0.0034, 0.0007, 0.0008, 0.0001), 0.0, 0.0007, 0.0015))
    mesh_preset_key = merge_meshes([pk_body, pk_jwl])
    assert_ccw_outward(mesh_preset_key, "car-alpine-cda9887/mesh_preset_key_cap")

    # Recessed Biolite polymer-OLED display quad & anti-reflective glass pane (safe glass UV)
    mesh_oel = offset_scale_uv(make_display_quad(0.100, 0.021, 0.0), 0.976, 0.936, 0.012, 0.032)
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.101, 0.0214, 0.0))
    assert_ccw_outward(mesh_oel, "car-alpine-cda9887/mesh_oel")
    assert_ccw_outward(mesh_glass, "car-alpine-cda9887/mesh_glass")

    verify_uv_and_tilt_hygiene(
        "car-alpine-cda9887",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_halo_emitter", halo_ring, True),
            ("kv_body", merge_meshes([kv_body, kv_ring]), False),
            ("kv_pip", kv_pip, True),
            ("wb_body", wb_body, False),
            ("wb_led", wb_led, True),
            ("pk_body", pk_body, False),
            ("pk_jwl", pk_jwl, True),
            ("mesh_biolite_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_oel, 0.030, 0.0045, 0.0116),
        pre_tilt_glass=translate_mesh(mesh_glass, 0.030, 0.0045, 0.0144),
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_halo_emitter", halo_ring, 0),
        GlbMeshSpec("mesh_knob_vol_cap", mesh_knob_vol, 0),
        GlbMeshSpec("mesh_wing_btn_cap", mesh_wing_btn, 0),
        GlbMeshSpec("mesh_preset_key_cap", mesh_preset_key, 0),
        GlbMeshSpec("mesh_biolite_oled", mesh_oel, 1),
        GlbMeshSpec("mesh_biolite_glass", mesh_glass, 2),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Halo_Ring_Emitter", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Biolite", 5, (0.030, 0.0045, 0.0116)),
        GlbNodeSpec("Glass_Biolite_Pane", 6, (0.030, 0.0045, 0.0144)),
        GlbNodeSpec("Knob_Volume", 2, (-0.040, 0.0015, 0.0196)),
        *[GlbNodeSpec(name, 3, (bx, by, 0.0162)) for name, bx, by in WING_BUTTONS],
        *[GlbNodeSpec(f"Button_Memory_{i + 1}", 4, (px, -0.0185, 0.0162)) for i, px in enumerate(PRESET_XS)],
    ]

    _assert_no_collider_overlap(meshes, nodes, "car-alpine-cda9887")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"car-alpine-cda9887 instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "car-alpine-cda9887.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] car-alpine-cda9887.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_car_alpine_cda9887()
