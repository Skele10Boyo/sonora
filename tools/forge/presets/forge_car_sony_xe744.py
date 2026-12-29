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
    make_chamfered_box,
    make_display_quad,
    make_recessed_bezel_rim,
    merge_meshes,
    offset_scale_uv,
    remap_glass_safe_uv,
    remap_planar_uv_xy,
    translate_mesh,
)
from cad_lib.din_sculpt import (
    make_hex_bolt,
    make_louvered_din_chassis,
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


def _uv_sleeve(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.40, 0.27, 0.04, 0.55)


def _uv_dark(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.42, 0.27, 0.52, 0.55)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.08, 0.05, 0.02, 0.90)


def _uv_titanium(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.16, 0.90)


def _uv_amber_led(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.32, 0.90)


def _uv_gold_rca(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.52, 0.90)


def _uv_rubber(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.72, 0.90)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.00035) -> MeshData:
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


# Key centers (disjoint padded AABBs with +/-4.0 mm padding around 5.2 x 3.0 mm caps)
KEY_X_COLS = (0.048, 0.073)
KEY_Y_ROWS = (0.0175, 0.0058, -0.0058, -0.0175)


def _bake_xe744_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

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

    ex = np.minimum(u_din, 1.0 - u_din)
    ey = np.minimum(v_din, 1.0 - v_din)
    ao *= 0.80 + 0.20 * np.clip(np.minimum(ex, ey) / 0.04, 0.0, 1.0)

    # Bottom-left island: Brushed gunmetal-anodized 1-DIN steel chassis sleeve
    is_sleeve = (uu >= 0.0) & (uu < 0.48) & (vv >= 0.50) & (vv < 0.87)
    s_l = 0.130 + (streak - 0.5) * 0.030 + (micro - 0.5) * 0.012
    r = np.where(is_sleeve, s_l * 0.96, r)
    g = np.where(is_sleeve, s_l * 0.98, g)
    b = np.where(is_sleeve, s_l * 1.06, b)
    rough = np.where(is_sleeve, np.clip(0.32 + (streak - 0.5) * 0.10, 0.20, 0.46), rough)
    metal = np.where(is_sleeve, 0.90, metal)
    ao = np.where(is_sleeve, 0.88 + 0.12 * micro, ao)

    # Bottom-right island: Dark anodized vent cavity & trim flange
    is_dark = (uu >= 0.48) & (vv >= 0.50) & (vv < 0.87)
    dk_fbm = 0.55 * _value_noise(uu, vv, 24, 24, 1361) + 0.30 * _value_noise(uu, vv, 64, 64, 1367) + 0.15 * micro
    s_val = 0.034 + (dk_fbm - 0.5) * 0.012
    r = np.where(is_dark, s_val * 0.95, r)
    g = np.where(is_dark, s_val * 0.98, g)
    b = np.where(is_dark, s_val * 1.05, b)
    rough = np.where(is_dark, np.clip(0.56 + (dk_fbm - 0.5) * 0.10, 0.44, 0.72), rough)
    metal = np.where(is_dark, 0.42, metal)
    ao = np.where(is_dark, 0.88 + 0.12 * dk_fbm, ao)

    h_all = np.where(is_sleeve, h_metal * 0.85, np.where(is_dark, dk_fbm * 0.30, h_metal))

    is_aux_bg = vv >= 0.87
    r = np.where(is_aux_bg, 0.05, r)
    g = np.where(is_aux_bg, 0.05, g)
    b = np.where(is_aux_bg, 0.06, b)
    rough = np.where(is_aux_bg, 0.55, rough)
    metal = np.where(is_aux_bg, 0.08, metal)
    ao = np.where(is_aux_bg, 1.0, ao)

    jewel_isl = (uu >= 0.01) & (uu < 0.11) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(jewel_isl, 0.22, r)
    g = np.where(jewel_isl, 0.96, g)
    b = np.where(jewel_isl, 0.78, b)
    rough = np.where(jewel_isl, 0.08, rough)
    metal = np.where(jewel_isl, 0.0, metal)
    ao = np.where(jewel_isl, 1.0, ao)

    tit_isl = (uu >= 0.15) & (uu < 0.27) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(tit_isl, 0.58 + (streak - 0.5) * 0.06, r)
    g = np.where(tit_isl, 0.60 + (streak - 0.5) * 0.06, g)
    b = np.where(tit_isl, 0.65 + (streak - 0.5) * 0.06, b)
    rough = np.where(tit_isl, 0.22, rough)
    metal = np.where(tit_isl, 0.95, metal)
    ao = np.where(tit_isl, 0.95, ao)

    amber_isl = (uu >= 0.31) & (uu < 0.43) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(amber_isl, 1.00, r)
    g = np.where(amber_isl, 0.56, g)
    b = np.where(amber_isl, 0.10, b)
    rough = np.where(amber_isl, 0.06, rough)
    metal = np.where(amber_isl, 0.0, metal)
    ao = np.where(amber_isl, 1.0, ao)

    # Gold-plated RCA pre-out brass swatch u in [0.50..0.64]
    gold_isl = (uu >= 0.50) & (uu < 0.64) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(gold_isl, 0.86, r)
    g = np.where(gold_isl, 0.68, g)
    b = np.where(gold_isl, 0.30, b)
    rough = np.where(gold_isl, 0.18, rough)
    metal = np.where(gold_isl, 0.96, metal)
    ao = np.where(gold_isl, 1.0, ao)

    # Matte elastomer foot swatch u in [0.70..0.84]
    rub_isl = (uu >= 0.70) & (uu < 0.84) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(rub_isl, 0.024, r)
    g = np.where(rub_isl, 0.026, g)
    b = np.where(rub_isl, 0.030, b)
    rough = np.where(rub_isl, 0.82, rough)
    metal = np.where(rub_isl, 0.05, metal)
    ao = np.where(rub_isl, 1.0, ao)

    ar_arr = _pack_rgba8(r, g, b, rough)
    img = Image.fromarray(ar_arr, mode="RGBA")
    draw = ImageDraw.Draw(img)

    def wx_to_px(x_m: float) -> float:
        return (0.008 + ((x_m + 0.090) / 0.180) * 0.984) * size

    def wy_to_py(y_m: float) -> float:
        return (0.012 + ((0.025 - y_m) / 0.050) * 0.476) * size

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

    draw_centered_text("SONY", -0.068, 0.0176, f_hdr, silver)
    draw_centered_text("XE-744  SYNTHESIZED EQ", -0.014, 0.0176, f_sub, silver)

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

    # Exposed sculpted louvered 1-DIN steel chassis + rear heatsink + gold RCA pre-outs + elastomer feet + hex bolts
    din_parts = make_louvered_din_chassis(
        width=0.178,
        height=0.050,
        depth=0.144,
        z_front=0.0020,
        cy=0.0,
        uv_sleeve=_uv_sleeve,
        uv_trim=_uv_gold_rca,
        uv_dark=_uv_dark,
        uv_rubber=_uv_rubber,
        fin_count=12,
        rca_count=4,
        side_louvers=7,
        top_louvers=6,
        foot_height=0.0068,
        foot_radius=0.0085,
    )

    def _din_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -0.090, 0.090, -0.025, 0.025), 0.984, 0.476, 0.008, 0.012)

    # Outer stepped trim collar with detachable-faceplate release seam & left catch notch
    trim_collar = _uv_dark(
        translate_mesh(
            make_chamfered_box(0.188, 0.058, 0.0082, top_front_chamfer=0.0020, bevel=0.0009, segments=2),
            0.0,
            0.0,
            0.0036,
        )
    )
    latch_notch = _uv_rubber(translate_mesh(_slim_box(0.014, 0.0032, 0.0028, 0.00025), -0.072, -0.0242, 0.0102))

    # Sculpted 180 x 50 mm 1-DIN charcoal-black aluminum fascia with true recessed VFD hood cavity
    fascia_back = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.050, 0.010, top_front_chamfer=0.0014, bevel=0.0006, segments=2), 0.0, 0.0, 0.0052))
    fascia_top = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.0150, 0.0044, top_front_chamfer=0.0008, bevel=0.0002, segments=2), 0.0, 0.0175, 0.0124))
    fascia_bot = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.0085, 0.0044, top_front_chamfer=0.0004, bevel=0.0002, segments=2), 0.0, -0.02075, 0.0124))
    fascia_left = _din_uv(translate_mesh(make_chamfered_box(0.0070, 0.0265, 0.0044, bevel=0.00018, segments=1), -0.0865, -0.00325, 0.0124))
    fascia_right = _din_uv(translate_mesh(make_chamfered_box(0.0610, 0.0265, 0.0044, bevel=0.00022, segments=2), 0.0595, -0.00325, 0.0124))

    # Dual-stepped titanium inner VFD optical hood throat & diamond-cut bezel rim
    vfd_rim = _uv_titanium(
        make_recessed_bezel_rim(0.1106, 0.0251, rim_w=0.0016, depth=0.0020, cx=-0.027, cy=-0.00325, cz=0.0148, chamfer=0.00045)
    )
    vfd_hood = _uv_dark(
        translate_mesh(make_chamfered_box(0.112, 0.0020, 0.0036, top_front_chamfer=0.0005, bevel=0.00025, segments=1), -0.027, 0.0102, 0.0148)
    )
    # Control island surround trim bars framing the 2x4 micro-key cluster
    island_div = _uv_titanium(translate_mesh(_slim_box(0.0014, 0.044, 0.0020, 0.0002), 0.0320, 0.0, 0.0148))
    island_top = _uv_titanium(translate_mesh(_slim_box(0.0510, 0.0012, 0.0018, 0.0002), 0.0590, 0.0226, 0.0148))
    island_bot = _uv_titanium(translate_mesh(_slim_box(0.0510, 0.0012, 0.0018, 0.0002), 0.0590, -0.0226, 0.0148))

    # 4 precision stainless hex corner fasteners on the outer trim collar
    corner_bolts = []
    for sx in (-0.0912, 0.0912):
        for sy in (-0.0238, 0.0238):
            corner_bolts.append(_uv_titanium(translate_mesh(make_hex_bolt(0.0016, 0.0012, segs=12), sx, sy, 0.0076)))

    mesh_chassis = merge_meshes([
        *din_parts,
        trim_collar,
        latch_notch,
        fascia_back,
        fascia_top,
        fascia_bot,
        fascia_left,
        fascia_right,
        vfd_rim,
        vfd_hood,
        island_div,
        island_top,
        island_bot,
        *corner_bolts,
    ])
    assert_ccw_outward(mesh_chassis, "car-sony-xe744/mesh_chassis")

    # Sculpted electronic micro-key (seg=2 chamfered cap) with pinpoint amber backlight jewel
    key_body = _uv_titanium(make_chamfered_box(0.0054, 0.0032, 0.0028, top_front_chamfer=0.00045, bevel=0.00032, segments=2))
    key_amber = _uv_amber_led(translate_mesh(_slim_box(0.0018, 0.0009, 0.0009, 0.0001), 0.0, 0.0005, 0.0015))
    mesh_micro_key = merge_meshes([key_body, key_amber])
    assert_ccw_outward(mesh_micro_key, "car-sony-xe744/mesh_micro_key_cap")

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

    _assert_no_collider_overlap(meshes, nodes, "car-sony-xe744")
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

