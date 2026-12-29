"""Standalone 3D CAD forge script for the Sony XE-90MkII 9-Band Micro-Fader + Spectrum EQ.

Dimensions: 180 x 50 mm 1-DIN console unit housed in a bespoke satin-carbon & dark leather
under-dash console pod resting on the studio slate bench.
Features 9 articulated 3D vertical micro-faders (`Fader_0..8`, 60Hz-16kHz) each carrying an
inset glowing amber-red LED light-pipe bar, right-hand recessed spectrum matrix (1024x256),
and stacked knurled rotary `Knob_Sub` / `Knob_Fader` cylinders.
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
    make_beveled_knob,
    make_chamfered_box,
    make_diamond_cut_knob,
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


def _uv_carbon_leather(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.40, 0.27, 0.04, 0.55)


def _uv_slate(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.42, 0.27, 0.52, 0.55)


def _uv_titanium(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.05, 0.16, 0.90)


def _uv_amber_led(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.05, 0.32, 0.90)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0003) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


# 9 fader slots at 11.8 mm center pitch (disjoint with +/-4.0 mm AABB padding around 3.4 mm cap)
FADER_SLOTS_X = [-0.0780 + i * 0.0118 for i in range(9)]
FADER_FREQS = ("60", "120", "250", "500", "1k", "2k", "4k", "8k", "16k")


def _bake_xe90_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    u_din = (uu - 0.008) / 0.984
    v_din = (vv - 0.012) / 0.476
    wx = u_din * 0.180 - 0.090
    wy = 0.025 - v_din * 0.050

    streak = 0.58 * _value_noise(uu, vv, 10, 512, 1409) + 0.42 * _value_noise(uu, vv, 36, 512, 1423)
    micro = _value_noise(uu, vv, 160, 160, 1427)
    h_metal = streak * 0.82 + micro * 0.18

    base_l = 0.110 + (streak - 0.5) * 0.025 + (micro - 0.5) * 0.008
    r = base_l * 0.95
    g = base_l * 0.99
    b = base_l * 1.10
    rough = np.clip(0.30 + (streak - 0.5) * 0.10, 0.19, 0.44)
    metal = np.full_like(uu, 0.91)
    ao = 0.92 + 0.08 * micro

    # 9 vertical micro-fader slot tracks in y in [-0.0088, +0.0088] + calibrated dB ticks
    for sx in FADER_SLOTS_X:
        ds = _rounded_rect_sdf(wx, wy, sx, 0.0, 0.0011, 0.0088, 0.0004)
        in_slot = (ds <= 0.0) & (vv < 0.5)
        r = np.where(in_slot, 0.010, r)
        g = np.where(in_slot, 0.011, g)
        b = np.where(in_slot, 0.014, b)
        rough = np.where(in_slot, 0.92, rough)
        metal = np.where(in_slot, 0.0, metal)
        ao *= np.where(ds > 0.0, 0.56 + 0.44 * np.clip(ds / 0.0028, 0.0, 1.0), 0.24)

        for ty in (-0.006, 0.0, 0.006):
            tick = (np.abs(wy - ty) < 0.00032) & (np.abs(wx - sx) > 0.0020) & (np.abs(wx - sx) < 0.0040) & (vv < 0.5)
            is_zero = abs(ty) < 0.0005
            r = np.where(tick, 0.96 if is_zero else 0.58, r)
            g = np.where(tick, 0.56 if is_zero else 0.62, g)
            b = np.where(tick, 0.22 if is_zero else 0.68, b)
            metal = np.where(tick, 0.12, metal)

    # Recessed right-hand spectrum pocket x in [+0.026, +0.064], y in [-0.0135, +0.0135]
    d_vfd = _rounded_rect_sdf(wx, wy, 0.045, 0.0, 0.019, 0.0135, 0.0016)
    in_vfd = (d_vfd <= 0.0) & (vv < 0.5)
    r = np.where(in_vfd, 0.016, r)
    g = np.where(in_vfd, 0.018, g)
    b = np.where(in_vfd, 0.022, b)
    ao *= np.where(d_vfd > 0.0, 0.48 + 0.52 * np.clip(d_vfd / 0.0045, 0.0, 1.0), 0.30)

    ex = np.minimum(u_din, 1.0 - u_din)
    ey = np.minimum(v_din, 1.0 - v_din)
    ao *= 0.80 + 0.20 * np.clip(np.minimum(ex, ey) / 0.04, 0.0, 1.0)

    # Bottom-left island: Satin carbon-weave console pod texture
    is_carbon = (uu < 0.48) & (vv >= 0.50) & (vv < 0.87)
    wx_c = (uu * 140.0) % 1.0
    wy_c = (vv * 140.0) % 1.0
    diag_cell = (np.floor(uu * 140.0) + np.floor(vv * 140.0)) % 2.0
    weave = np.where(diag_cell < 0.5, 0.5 + 0.5 * np.sin(wx_c * math.pi), 0.5 + 0.5 * np.sin(wy_c * math.pi))
    c_val = 0.038 + weave * 0.024 + (micro - 0.5) * 0.008
    r = np.where(is_carbon, c_val * 0.96, r)
    g = np.where(is_carbon, c_val * 0.99, g)
    b = np.where(is_carbon, c_val * 1.06, b)
    rough = np.where(is_carbon, np.clip(0.38 + (1.0 - weave) * 0.22, 0.28, 0.64), rough)
    metal = np.where(is_carbon, 0.16, metal)
    ao = np.where(is_carbon, 0.82 + 0.18 * weave, ao)

    # Bottom-right island: Dark studio slate bench
    is_slate = (uu >= 0.48) & (vv >= 0.50) & (vv < 0.87)
    slate_fbm = 0.55 * _value_noise(uu, vv, 24, 24, 1433) + 0.30 * _value_noise(uu, vv, 64, 64, 1439) + 0.15 * micro
    s_val = 0.056 + (slate_fbm - 0.5) * 0.015
    r = np.where(is_slate, s_val * 0.94, r)
    g = np.where(is_slate, s_val * 0.99, g)
    b = np.where(is_slate, s_val * 1.08, b)
    rough = np.where(is_slate, np.clip(0.86 + (slate_fbm - 0.5) * 0.08, 0.78, 0.96), rough)
    metal = np.where(is_slate, 0.05, metal)
    ao = np.where(is_slate, 0.88 + 0.12 * slate_fbm, ao)

    h_all = np.where(is_carbon, weave * 0.55, np.where(is_slate, slate_fbm * 0.28, h_metal))

    is_aux_bg = vv >= 0.87
    r = np.where(is_aux_bg, 0.05, r)
    g = np.where(is_aux_bg, 0.05, g)
    b = np.where(is_aux_bg, 0.06, b)
    rough = np.where(is_aux_bg, 0.55, rough)
    metal = np.where(is_aux_bg, 0.08, metal)
    ao = np.where(is_aux_bg, 1.0, ao)

    # Mip-padded auxiliary islands strictly inside vv in [0.89..0.96]
    jewel_isl = (uu >= 0.01) & (uu < 0.11) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(jewel_isl, 0.22, r)
    g = np.where(jewel_isl, 0.94, g)
    b = np.where(jewel_isl, 0.74, b)
    rough = np.where(jewel_isl, 0.08, rough)
    metal = np.where(jewel_isl, 0.0, metal)
    ao = np.where(jewel_isl, 1.0, ao)

    tit_isl = (uu >= 0.15) & (uu < 0.27) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(tit_isl, 0.62 + (streak - 0.5) * 0.06, r)
    g = np.where(tit_isl, 0.64 + (streak - 0.5) * 0.06, g)
    b = np.where(tit_isl, 0.68 + (streak - 0.5) * 0.06, b)
    rough = np.where(tit_isl, 0.22, rough)
    metal = np.where(tit_isl, 0.96, metal)
    ao = np.where(tit_isl, 0.96, ao)

    # Bright amber-red LED light-pipe island for the 9 physical micro-fader caps (self-emissive in pbr.wgsl)
    amber_red_isl = (uu >= 0.31) & (uu < 0.43) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(amber_red_isl, 1.00, r)
    g = np.where(amber_red_isl, 0.26, g)
    b = np.where(amber_red_isl, 0.06, b)
    rough = np.where(amber_red_isl, 0.04, rough)
    metal = np.where(amber_red_isl, 0.0, metal)
    ao = np.where(amber_red_isl, 1.0, ao)

    ar_arr = _pack_rgba8(r, g, b, rough)
    img = Image.fromarray(ar_arr, mode="RGBA")
    draw = ImageDraw.Draw(img)

    def wx_to_px(x_m: float) -> float:
        return (0.008 + ((x_m + 0.090) / 0.180) * 0.984) * size

    def wy_to_py(y_m: float) -> float:
        return (0.012 + ((0.025 - y_m) / 0.050) * 0.476) * size

    f_hdr = _load_font(20)
    f_freq = _load_font(12)
    f_sm = _load_font(12)
    silver = (218, 224, 232, 95)
    amber_ink = (250, 128, 64, 100)

    def draw_centered(text: str, cx_m: float, cy_m: float, font: ImageFont.ImageFont, fill: tuple[int, int, int, int]) -> None:
        bb = font.getbbox(text)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        draw.text((wx_to_px(cx_m) - tw * 0.5 - bb[0], wy_to_py(cy_m) - th * 0.5 - bb[1]), text, fill=fill, font=font)

    # Top silkscreen strictly in y in [+0.0148..+0.0188] (>= 6.0 mm clear of slots & top chamfer)
    draw_centered("SONY   XE-90MkII", -0.032, 0.0169, f_hdr, silver)
    draw_centered("RTA", 0.045, 0.0192, f_sm, amber_ink)

    # Bottom frequency labels strictly in y in [-0.0188..-0.0148] (>= 6.0 mm below slots & above -0.0250)
    for sx, lbl in zip(FADER_SLOTS_X, FADER_FREQS):
        draw_centered(lbl, sx, -0.0169, f_freq, silver)

    # Right knob legend centered neatly at y = 0.0 between Knob_Sub (+0.011) and Knob_Fader (-0.011)
    draw_centered("S/F", 0.077, 0.0, f_sm, amber_ink)

    buf = io.BytesIO()
    img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.48)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_car_sony_xe90mk2() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_xe90_atlas(1024)
    disp_ar = _utility_png(0.03, 0.05, 0.06, 0.22, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.03, 0.04, 0.24, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_xe90_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_xe90_fader_metal", atlas_ar, atlas_nm, (0.94, 0.96, 1.0, 1.0), 0.95, 0.24),
        GlbMaterialSpec("mat_display_vfd", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.2, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_vfd_glass", glass_ar, glass_nm, (0.06, 0.09, 0.11, 0.22), 0.0, 0.04, (0.0, 0.0, 0.0), "BLEND"),
    ]

    bench = _uv_slate(translate_mesh(make_chamfered_box(0.332, 0.014, 0.242, top_front_chamfer=0.0028, bevel=0.0014, segments=2), 0.0, -0.050, -0.042))

    # Sculpted satin-carbon console pod framing the 1-DIN unit (flush rear silhouette)
    pod_main = _uv_carbon_leather(translate_mesh(make_chamfered_box(0.252, 0.084, 0.148, top_front_chamfer=0.011, bevel=0.0028, segments=2), 0.0, -0.002, -0.072))
    pod_brow = _uv_carbon_leather(translate_mesh(make_chamfered_box(0.252, 0.011, 0.038, top_front_chamfer=0.0042, bevel=0.002, segments=2), 0.0, 0.0355, 0.002))
    pod_lip = _uv_carbon_leather(translate_mesh(make_chamfered_box(0.252, 0.014, 0.032, top_front_chamfer=0.003, bevel=0.0015, segments=2), 0.0, -0.036, 0.002))
    pod_cheek_l = _uv_carbon_leather(translate_mesh(make_battered_slab(0.035, 0.032, 0.078, 0.036, x_batter_top=-0.002, bevel=0.002, segments=2), -0.1085, -0.002, 0.001))
    pod_cheek_r = _uv_carbon_leather(translate_mesh(make_battered_slab(0.035, 0.032, 0.078, 0.036, x_batter_top=0.002, bevel=0.002, segments=2), 0.1085, -0.002, 0.001))
    pod_collar = _uv_slate(translate_mesh(_slim_box(0.186, 0.056, 0.008, 0.0008), 0.0, 0.0, 0.0055))

    def _din_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -0.090, 0.090, -0.025, 0.025), 0.984, 0.476, 0.008, 0.012)

    fascia_back = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.050, 0.010, top_front_chamfer=0.0012, bevel=0.0006, segments=2), 0.0, 0.0, 0.0052))
    # Left/center fader deck slab flush at z=0.0144
    fascia_eq_bay = _din_uv(translate_mesh(make_chamfered_box(0.116, 0.050, 0.0042, top_front_chamfer=0.0008, bevel=0.00015, segments=1), -0.032, 0.0, 0.0123))
    # Right pocket frame around x in [+0.026, +0.064], y in [-0.0135, +0.0135]
    fascia_rt_top = _din_uv(translate_mesh(make_chamfered_box(0.064, 0.0115, 0.0042, top_front_chamfer=0.0008, bevel=0.00015, segments=1), 0.058, 0.01925, 0.0123))
    fascia_rt_bot = _din_uv(translate_mesh(make_chamfered_box(0.064, 0.0115, 0.0042, top_front_chamfer=0.0002, bevel=0.00015, segments=1), 0.058, -0.01925, 0.0123))
    fascia_knob_bay = _din_uv(translate_mesh(_slim_box(0.026, 0.0270, 0.0042, 0.00012), 0.077, 0.0, 0.0123))

    # Crisp dark titanium bezel rails around right-hand spectrum matrix with 0.4 mm chamfer
    vfd_rim = _uv_titanium(
        make_recessed_bezel_rim(0.0366, 0.0256, rim_w=0.0014, depth=0.0018, cx=0.045, cy=0.0, cz=0.0146, chamfer=0.0004)
    )

    mesh_chassis = merge_meshes([
        bench, pod_main, pod_brow, pod_lip, pod_cheek_l, pod_cheek_r, pod_collar,
        fascia_back, fascia_eq_bay, fascia_rt_top, fascia_rt_bot, fascia_knob_bay,
        vfd_rim,
    ])
    assert_ccw_outward(mesh_chassis, "car-sony-xe90mk2/mesh_chassis")

    # Articulated micro-fader cap (3.4 x 3.4 x 4.2 mm) with inset glowing amber-red LED light-pipe bar
    cap_top = _uv_titanium(translate_mesh(_slim_box(0.0034, 0.0011, 0.0040, 0.0002), 0.0, 0.00115, 0.0))
    cap_bot = _uv_titanium(translate_mesh(_slim_box(0.0034, 0.0011, 0.0040, 0.0002), 0.0, -0.00115, 0.0))
    cap_core = _uv_titanium(translate_mesh(_slim_box(0.0032, 0.0013, 0.0032, 0.0001), 0.0, 0.0, -0.0004))
    cap_led_bar = _uv_amber_led(translate_mesh(_slim_box(0.0026, 0.0010, 0.0016, 0.0001), 0.0, 0.0, 0.0017))
    mesh_micro_fader = merge_meshes([cap_top, cap_bot, cap_core, cap_led_bar])
    assert_ccw_outward(mesh_micro_fader, "car-sony-xe90mk2/mesh_micro_fader_cap")

    # Knurled diamond-cut rotary SUB / FADER mini-knob (56-seg + 0.4 mm crown chamfer)
    knob_body = _uv_titanium(make_diamond_cut_knob(radius=0.0044, depth=0.0065, radial_segs=56, chamfer=0.0004, knurl_amp=0.00022))
    knob_pip = _uv_amber_led(translate_mesh(_slim_box(0.0008, 0.0022, 0.0008, 0.0001), 0.0, 0.0024, 0.0033))
    mesh_knob = merge_meshes([knob_body, knob_pip])
    assert_ccw_outward(mesh_knob, "car-sony-xe90mk2/mesh_knob_cap")

    mesh_vfd = make_display_quad(0.034, 0.023, 0.0)
    assert_ccw_outward(mesh_vfd, "car-sony-xe90mk2/mesh_vfd")
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.036, 0.025, 0.0))
    assert_ccw_outward(mesh_glass, "car-sony-xe90mk2/mesh_glass")

    verify_uv_and_tilt_hygiene(
        "car-sony-xe90mk2",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("fader_body", merge_meshes([cap_top, cap_bot, cap_core]), False),
            ("fader_led", cap_led_bar, True),
            ("knob_body", knob_body, False),
            ("knob_pip", knob_pip, True),
            ("mesh_vfd_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_vfd, 0.045, 0.0, 0.0114),
        pre_tilt_glass=translate_mesh(mesh_glass, 0.045, 0.0, 0.0140),
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_micro_fader_cap", mesh_micro_fader, 1),
        GlbMeshSpec("mesh_knob_cap", mesh_knob, 1),
        GlbMeshSpec("mesh_vfd_display", mesh_vfd, 2),
        GlbMeshSpec("mesh_vfd_glass", mesh_glass, 3),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_VFD", 3, (0.045, 0.0, 0.0114)),
        GlbNodeSpec("Glass_VFD_Pane", 4, (0.045, 0.0, 0.0140)),
        GlbNodeSpec("Knob_Sub", 2, (0.077, 0.0110, 0.0168)),
        GlbNodeSpec("Knob_Fader", 2, (0.077, -0.0110, 0.0168)),
    ]
    for i, sx in enumerate(FADER_SLOTS_X):
        nodes.append(GlbNodeSpec(f"Fader_{i}", 1, (sx, 0.0, 0.0164)))

    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"car-sony-xe90mk2 instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "car-sony-xe90mk2.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] car-sony-xe90mk2.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_car_sony_xe90mk2()
