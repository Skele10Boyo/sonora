"""Standalone 3D CAD forge script for the Sony XE-744 Synthesized VFD Car Spectrum Equalizer.

Dimensions: 180 x 50 mm 1-DIN JDM charcoal-black anodized under-dash unit seated inside a
bespoke sculpted pebbled-leather & satin-carbon console pod on a dark studio slate bench.
Features a recessed ~62% left smoked-acrylic VFD window (1024x256) and a disjoint 2x4 right
micro-key cluster with pinpoint amber backlight jewels (`FREQ`, `SUB`, `LVL +/-`, `MEM 1-4`).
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
    make_recessed_bezel_rim,
    merge_meshes,
    offset_scale_uv,
    remap_glass_safe_uv,
    remap_planar_uv_xy,
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise
from cad_lib.uv_linter import verify_uv_and_tilt_hygiene


def _utility_png(r: float, g: float, b: float, a: float, size: int = 16) -> bytes:
    arr = np.zeros((size, size, 4), dtype=np.uint8)
    arr[..., 0] = int(round(r * 255))
    arr[..., 1] = int(round(g * 255))
    arr[..., 2] = int(round(b * 255))
    arr[..., 3] = int(round(a * 255))
    return _encode_png_bytes(arr)


def _rounded_rect_sdf(x: np.ndarray, y: np.ndarray, cx: float, cy: float, hw: float, hh: float, r: float) -> np.ndarray:
    qx = np.abs(x - cx) - (hw - r)
    qy = np.abs(y - cy) - (hh - r)
    outside = np.sqrt(np.maximum(qx, 0.0) ** 2 + np.maximum(qy, 0.0) ** 2)
    inside = np.minimum(np.maximum(qx, qy), 0.0)
    return outside + inside - r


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
    nm = _normalize_uv(m)
    return offset_scale_uv(nm, 0.40, 0.27, 0.04, 0.55)


def _uv_slate(m: MeshData) -> MeshData:
    nm = _normalize_uv(m)
    return offset_scale_uv(nm, 0.42, 0.27, 0.52, 0.55)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.08, 0.05, 0.02, 0.90)


def _uv_titanium(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.05, 0.16, 0.90)


def _uv_amber_led(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.05, 0.32, 0.90)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.00035) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


# Key centers (disjoint padded AABBs with +/-4.0 mm padding around 5.2 x 3.0 mm caps)
KEY_X_COLS = (0.048, 0.073)
KEY_Y_ROWS = (0.0175, 0.0058, -0.0058, -0.0175)


def _bake_xe744_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    # Top half [vv in 0..0.5]: 180 x 50 mm DIN faceplate (inset into u in [0.008..0.992], v in [0.012..0.488])
    u_din = (uu - 0.008) / 0.984
    v_din = (vv - 0.012) / 0.476
    wx = u_din * 0.180 - 0.090
    wy = 0.025 - v_din * 0.050

    streak = 0.56 * _value_noise(uu, vv, 12, 512, 1301) + 0.44 * _value_noise(uu, vv, 40, 512, 1303)
    micro = _value_noise(uu, vv, 160, 160, 1307)
    h_metal = streak * 0.80 + micro * 0.20

    # JDM charcoal-black anodized aluminum
    base_l = 0.095 + (streak - 0.5) * 0.022 + (micro - 0.5) * 0.008
    r = base_l * 0.94
    g = base_l * 0.98
    b = base_l * 1.08
    rough = np.clip(0.32 + (streak - 0.5) * 0.10, 0.22, 0.46)
    metal = np.full_like(uu, 0.90)
    ao = 0.92 + 0.08 * micro

    # Recessed VFD pocket shadow x in [-0.083, +0.029], y in [-0.0165, +0.0100]
    d_vfd = _rounded_rect_sdf(wx, wy, -0.027, -0.00325, 0.056, 0.01325, 0.0018)
    in_vfd_pocket = (d_vfd <= 0.0) & (vv < 0.5)
    r = np.where(in_vfd_pocket, 0.018, r)
    g = np.where(in_vfd_pocket, 0.020, g)
    b = np.where(in_vfd_pocket, 0.024, b)
    ao *= np.where(d_vfd > 0.0, 0.50 + 0.50 * np.clip(d_vfd / 0.0045, 0.0, 1.0), 0.30)

    # Subtle vertical accent divider between VFD window and electronic key bay
    div_line = (np.abs(wx - 0.032) < 0.0005) & (np.abs(wy) < 0.021) & (vv < 0.5)
    r = np.where(div_line, 0.035, r)
    g = np.where(div_line, 0.036, g)
    b = np.where(div_line, 0.042, b)

    # Micro-key pocket cavities
    for kx in KEY_X_COLS:
        for ky in KEY_Y_ROWS:
            dk = _rounded_rect_sdf(wx, wy, kx, ky, 0.0034, 0.0022, 0.0006)
            ao *= np.where(dk > 0.0, 0.62 + 0.38 * np.clip(dk / 0.0025, 0.0, 1.0), 0.32)

    # Edge chamfer darkening
    ex = np.minimum(u_din, 1.0 - u_din)
    ey = np.minimum(v_din, 1.0 - v_din)
    ao *= 0.80 + 0.20 * np.clip(np.minimum(ex, ey) / 0.04, 0.0, 1.0)

    # Bottom-left island [u: 0.02..0.46, v: 0.53..0.84]: Dark pebbled automotive leather-grain pod
    is_leather = (uu >= 0.0) & (uu < 0.48) & (vv >= 0.50) & (vv < 0.87)
    pebble = (
        0.52 * _value_noise(uu, vv, 96, 96, 1319)
        + 0.30 * _value_noise(uu, vv, 192, 192, 1321)
        + 0.18 * _value_noise(uu, vv, 32, 32, 1327)
    )
    pebble_grain = np.power(np.clip(pebble, 0.0, 1.0), 0.72)
    l_val = 0.048 + (pebble_grain - 0.5) * 0.026
    r = np.where(is_leather, l_val * 0.98, r)
    g = np.where(is_leather, l_val * 0.97, g)
    b = np.where(is_leather, l_val * 1.05, b)
    rough = np.where(is_leather, np.clip(0.72 + (pebble_grain - 0.5) * 0.14, 0.56, 0.88), rough)
    metal = np.where(is_leather, 0.04, metal)
    ao = np.where(is_leather, 0.84 + 0.16 * pebble_grain, ao)

    # Bottom-right island [u: 0.48..1.00, v: 0.50..0.87]: Dark studio slate bench
    is_slate = (uu >= 0.48) & (vv >= 0.50) & (vv < 0.87)
    slate_fbm = 0.55 * _value_noise(uu, vv, 24, 24, 1361) + 0.30 * _value_noise(uu, vv, 64, 64, 1367) + 0.15 * micro
    s_val = 0.056 + (slate_fbm - 0.5) * 0.016
    r = np.where(is_slate, s_val * 0.94, r)
    g = np.where(is_slate, s_val * 0.99, g)
    b = np.where(is_slate, s_val * 1.09, b)
    rough = np.where(is_slate, np.clip(0.86 + (slate_fbm - 0.5) * 0.08, 0.78, 0.96), rough)
    metal = np.where(is_slate, 0.06, metal)
    ao = np.where(is_slate, 0.88 + 0.12 * slate_fbm, ao)

    h_all = np.where(is_leather, pebble_grain * 0.85, np.where(is_slate, slate_fbm * 0.30, h_metal))

    # Clear bottom margin strip [vv >= 0.87] with neutral charcoal before placing mip-padded islands
    is_aux_bg = vv >= 0.87
    r = np.where(is_aux_bg, 0.05, r)
    g = np.where(is_aux_bg, 0.05, g)
    b = np.where(is_aux_bg, 0.06, b)
    rough = np.where(is_aux_bg, 0.55, rough)
    metal = np.where(is_aux_bg, 0.08, metal)
    ao = np.where(is_aux_bg, 1.0, ao)

    # Mip-padded auxiliary UV islands strictly inside vv in [0.89..0.96]
    jewel_isl = (uu >= 0.01) & (uu < 0.11) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(jewel_isl, 0.22, r)
    g = np.where(jewel_isl, 0.96, g)
    b = np.where(jewel_isl, 0.78, b)
    rough = np.where(jewel_isl, 0.08, rough)
    metal = np.where(jewel_isl, 0.0, metal)
    ao = np.where(jewel_isl, 1.0, ao)

    tit_isl = (uu >= 0.15) & (uu < 0.27) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(tit_isl, 0.54 + (streak - 0.5) * 0.06, r)
    g = np.where(tit_isl, 0.56 + (streak - 0.5) * 0.06, g)
    b = np.where(tit_isl, 0.60 + (streak - 0.5) * 0.06, b)
    rough = np.where(tit_isl, 0.26, rough)
    metal = np.where(tit_isl, 0.94, metal)
    ao = np.where(tit_isl, 0.95, ao)

    # Pinpoint amber backlight jewel island (self-emissive in pbr.wgsl!)
    amber_isl = (uu >= 0.31) & (uu < 0.43) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(amber_isl, 1.00, r)
    g = np.where(amber_isl, 0.56, g)
    b = np.where(amber_isl, 0.10, b)
    rough = np.where(amber_isl, 0.06, rough)
    metal = np.where(amber_isl, 0.0, metal)
    ao = np.where(amber_isl, 1.0, ao)

    ar_arr = _pack_rgba8(r, g, b, rough)
    img = Image.fromarray(ar_arr, mode="RGBA")
    draw = ImageDraw.Draw(img)

    # Aspect-corrected silkscreen coordinates inside [u: 0.008..0.992, v: 0.012..0.488]
    def wx_to_px(x_m: float) -> float:
        return (0.008 + ((x_m + 0.090) / 0.180) * 0.984) * size

    def wy_to_py(y_m: float) -> float:
        return (0.012 + ((0.025 - y_m) / 0.050) * 0.476) * size

    # Text scale compensation: physical 180x50 = 3.6:1, atlas top half 1024x487 = 2.1:1
    f_hdr = _load_font(22)
    f_sub = _load_font(14)
    f_key = _load_font(11)
    silver = (218, 224, 232, 95)
    amber_ink = (248, 168, 72, 100)

    def draw_centered_text(text: str, cx_m: float, cy_m: float, font: ImageFont.ImageFont, fill: tuple[int, int, int, int]) -> None:
        bbox = font.getbbox(text)
        tw = bbox[2] - bbox[0]
        th = bbox[3] - bbox[1]
        px = wx_to_px(cx_m) - tw * 0.5 - bbox[0]
        py = wy_to_py(cy_m) - th * 0.5 - bbox[1]
        draw.text((px, py), text, fill=fill, font=font)

    # Main brand header strictly in y in [+0.0155..+0.0195] (>= 5.5 mm above VFD bezel +0.0100 & >= 5.5 mm below +0.0250)
    draw_centered_text("SONY", -0.068, 0.0176, f_hdr, silver)
    draw_centered_text("XE-744  SYNTHESIZED EQ", -0.014, 0.0176, f_sub, silver)

    # Key silkscreen labels cleanly spaced left of each column (>= 5.1 mm from VFD bezel right edge +0.029)
    # Using anchor offset left of each key cap
    key_labels = [
        (KEY_X_COLS[0] - 0.0092, KEY_Y_ROWS[0], "FRQ", amber_ink),
        (KEY_X_COLS[1] - 0.0092, KEY_Y_ROWS[0], "SUB", amber_ink),
        (KEY_X_COLS[0] - 0.0092, KEY_Y_ROWS[1], "LV+", silver),
        (KEY_X_COLS[1] - 0.0092, KEY_Y_ROWS[1], "LV-", silver),
        (KEY_X_COLS[0] - 0.0092, KEY_Y_ROWS[2], "M1", silver),
        (KEY_X_COLS[1] - 0.0092, KEY_Y_ROWS[2], "M2", silver),
        (KEY_X_COLS[0] - 0.0092, KEY_Y_ROWS[3], "M3", silver),
        (KEY_X_COLS[1] - 0.0092, KEY_Y_ROWS[3], "M4", silver),
    ]
    for lx, ly, txt, col in key_labels:
        draw_centered_text(txt, lx, ly, f_key, col)

    buf = io.BytesIO()
    img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.50)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_car_sony_xe744() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_xe744_atlas(1024)
    disp_ar = _utility_png(0.03, 0.06, 0.07, 0.22, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.04, 0.05, 0.24, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_xe744_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_xe744_metal", atlas_ar, atlas_nm, (0.90, 0.92, 0.96, 1.0), 0.92, 0.30),
        GlbMaterialSpec("mat_display_vfd", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.2, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_vfd_glass", glass_ar, glass_nm, (0.06, 0.11, 0.13, 0.22), 0.0, 0.04, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # 1. Studio slate bench plinth resting underneath the sculpted console pod
    bench = _uv_slate(translate_mesh(make_chamfered_box(0.330, 0.014, 0.240, top_front_chamfer=0.0028, bevel=0.0014, segments=2), 0.0, -0.050, -0.042))

    # 2. Sculpted beveled dark leather-grain dashboard console pod (~155 mm deep, flush silhouette)
    pod_main = _uv_leather(translate_mesh(make_chamfered_box(0.248, 0.084, 0.146, top_front_chamfer=0.012, bevel=0.003, segments=2), 0.0, -0.002, -0.072))
    pod_brow = _uv_leather(translate_mesh(make_chamfered_box(0.248, 0.011, 0.038, top_front_chamfer=0.0045, bevel=0.002, segments=2), 0.0, 0.0355, 0.002))
    pod_lip = _uv_leather(translate_mesh(make_chamfered_box(0.248, 0.014, 0.032, top_front_chamfer=0.003, bevel=0.0015, segments=2), 0.0, -0.036, 0.002))
    pod_cheek_l = _uv_leather(translate_mesh(make_battered_slab(0.033, 0.030, 0.078, 0.036, x_batter_top=-0.002, bevel=0.002, segments=2), -0.1075, -0.002, 0.001))
    pod_cheek_r = _uv_leather(translate_mesh(make_battered_slab(0.033, 0.030, 0.078, 0.036, x_batter_top=0.002, bevel=0.002, segments=2), 0.1075, -0.002, 0.001))
    # Tight dark recessed DIN mounting surround (zero bright silver gap!)
    pod_collar = _uv_slate(translate_mesh(_slim_box(0.186, 0.056, 0.008, 0.0008), 0.0, 0.0, 0.0055))

    # 3. 180 x 50 mm 1-DIN JDM charcoal-black aluminum fascia with true recessed VFD cavity
    def _din_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -0.090, 0.090, -0.025, 0.025), 0.984, 0.476, 0.008, 0.012)

    fascia_back = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.050, 0.010, top_front_chamfer=0.0012, bevel=0.0006, segments=2), 0.0, 0.0, 0.0052))
    # Build proud fascia frame strips around VFD pocket x in [-0.083, +0.029], y in [-0.0165, +0.0100]
    fascia_top = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.0150, 0.0044, top_front_chamfer=0.0008, bevel=0.00015, segments=1), 0.0, 0.0175, 0.0124))
    fascia_bot = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.0085, 0.0044, top_front_chamfer=0.0002, bevel=0.00015, segments=1), 0.0, -0.02075, 0.0124))
    fascia_left = _din_uv(translate_mesh(_slim_box(0.0070, 0.0265, 0.0044, 0.00012), -0.0865, -0.00325, 0.0124))
    fascia_right = _din_uv(translate_mesh(_slim_box(0.0610, 0.0265, 0.0044, 0.00012), 0.0595, -0.00325, 0.0124))

    # Crisp dark titanium inner VFD bezel rails with 0.4 mm diamond-cut chamfer
    vfd_rim = _uv_titanium(
        make_recessed_bezel_rim(0.1106, 0.0251, rim_w=0.0014, depth=0.0018, cx=-0.027, cy=-0.00325, cz=0.0147, chamfer=0.0004)
    )

    # Decorative front chassis trim bolts flush on the leather pod cheeks
    rivets = []
    for sx in (-0.098, 0.098):
        for sy in (-0.019, 0.019):
            rivets.append(_uv_titanium(translate_mesh(_slim_box(0.0024, 0.0024, 0.0016, 0.0003), sx, sy, 0.0192)))

    mesh_chassis = merge_meshes([
        bench, pod_main, pod_brow, pod_lip, pod_cheek_l, pod_cheek_r, pod_collar,
        fascia_back, fascia_top, fascia_bot, fascia_left, fascia_right,
        vfd_rim, *rivets,
    ])
    assert_ccw_outward(mesh_chassis, "car-sony-xe744/mesh_chassis")

    # 4. Sculpted electronic micro-key with pinpoint amber backlight jewel
    key_body = _uv_titanium(_slim_box(0.0052, 0.0030, 0.0028, 0.0004))
    key_amber = _uv_amber_led(translate_mesh(_slim_box(0.0016, 0.0009, 0.0009, 0.0001), 0.0, 0.0005, 0.0015))
    mesh_micro_key = merge_meshes([key_body, key_amber])
    assert_ccw_outward(mesh_micro_key, "car-sony-xe744/mesh_micro_key_cap")

    # 5. Recessed VFD display & flush smoked-acrylic glass pane (safe glass UV)
    mesh_vfd = make_display_quad(0.106, 0.0225, 0.0)
    assert_ccw_outward(mesh_vfd, "car-sony-xe744/mesh_vfd")
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.109, 0.0245, 0.0))
    assert_ccw_outward(mesh_glass, "car-sony-xe744/mesh_glass")

    verify_uv_and_tilt_hygiene(
        "car-sony-xe744",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("key_body", key_body, False),
            ("key_amber", key_amber, True),
            ("mesh_vfd_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_vfd, -0.027, -0.00325, 0.0114),
        pre_tilt_glass=translate_mesh(mesh_glass, -0.027, -0.00325, 0.0142),
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_micro_key_cap", mesh_micro_key, 1),
        GlbMeshSpec("mesh_vfd_display", mesh_vfd, 2),
        GlbMeshSpec("mesh_vfd_glass", mesh_glass, 3),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_VFD", 2, (-0.027, -0.00325, 0.0114)),
        GlbNodeSpec("Glass_VFD_Pane", 3, (-0.027, -0.00325, 0.0142)),
        GlbNodeSpec("Button_FreqNext", 1, (KEY_X_COLS[0], KEY_Y_ROWS[0], 0.0156)),
        GlbNodeSpec("Button_Subwoofer", 1, (KEY_X_COLS[1], KEY_Y_ROWS[0], 0.0156)),
        GlbNodeSpec("Button_LevelUp", 1, (KEY_X_COLS[0], KEY_Y_ROWS[1], 0.0156)),
        GlbNodeSpec("Button_LevelDown", 1, (KEY_X_COLS[1], KEY_Y_ROWS[1], 0.0156)),
        GlbNodeSpec("Button_Memory_1", 1, (KEY_X_COLS[0], KEY_Y_ROWS[2], 0.0156)),
        GlbNodeSpec("Button_Memory_2", 1, (KEY_X_COLS[1], KEY_Y_ROWS[2], 0.0156)),
        GlbNodeSpec("Button_Memory_3", 1, (KEY_X_COLS[0], KEY_Y_ROWS[3], 0.0156)),
        GlbNodeSpec("Button_Memory_4", 1, (KEY_X_COLS[1], KEY_Y_ROWS[3], 0.0156)),
    ]

    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"car-sony-xe744 instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "car-sony-xe744.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] car-sony-xe744.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_car_sony_xe744()
