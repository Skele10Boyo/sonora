"""Bespoke 3D CAD Forge for the Sony SEQ-411 14-Fader Mechanical Graphic EQ & VFD RTA.

Dimensions: 430 x 105 x 275 mm symmetrical satin-black graphic equalizer.
Features: 7 Left vertical fader slots + 7 Right vertical fader slots flanking a central recessed
smoked-acrylic 7-band VFD RTA window (1024x256), plus 14 named 3D grooved brushed-metal
fader-cap nodes (`Fader_L0..L6`, `Fader_R0..R6`) each housing an inset glowing red-amber
center pointer LED jewel mapped to the mip-padded red-amber UV island.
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
    make_beveled_box,
    make_chamfered_box,
    make_display_quad,
    make_lathe_solid,
    merge_meshes,
    offset_scale_uv,
    remap_planar_uv_xy,
    rotate_mesh_x,
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise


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


LEFT_SLOTS_X = [-0.198 + i * 0.0195 for i in range(7)]
RIGHT_SLOTS_X = [0.081 + i * 0.0195 for i in range(7)]


def _bake_seq411_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    # 430 x 105 mm fascia
    wx = uu * 0.430 - 0.215
    wy = 0.0525 - (vv / 0.5) * 0.105

    streak = 0.58 * _value_noise(uu, vv, 10, 512, 809) + 0.42 * _value_noise(uu, vv, 36, 512, 811)
    micro = _value_noise(uu, vv, 128, 128, 821)
    h_metal = streak * 0.85 + micro * 0.15

    base_l = 0.125 + (streak - 0.5) * 0.028 + (micro - 0.5) * 0.008
    r = base_l * 0.96
    g = base_l * 1.00
    b = base_l * 1.12
    rough = np.clip(0.28 + (streak - 0.5) * 0.11, 0.17, 0.42)
    metal = np.full_like(uu, 0.92)
    ao = 0.92 + 0.08 * micro

    # Central recessed VFD window pocket
    d_vfd = _rounded_rect_sdf(wx, wy, 0.0, 0.012, 0.066, 0.024, 0.003)
    ao *= np.where(d_vfd > 0.0, 0.44 + 0.56 * np.clip(d_vfd / 0.010, 0.0, 1.0), 0.34)

    # 14 recessed vertical fader slot tracks + cavity shadows + dB ticks
    for sx in LEFT_SLOTS_X + RIGHT_SLOTS_X:
        ds = _rounded_rect_sdf(wx, wy, sx, 0.003, 0.0018, 0.022, 0.0008)
        in_slot = (ds <= 0.0) & (vv < 0.5)
        r = np.where(in_slot, 0.012, r)
        g = np.where(in_slot, 0.012, g)
        b = np.where(in_slot, 0.015, b)
        rough = np.where(in_slot, 0.90, rough)
        metal = np.where(in_slot, 0.0, metal)
        ao *= np.where(ds > 0.0, 0.54 + 0.46 * np.clip(ds / 0.004, 0.0, 1.0), 0.25)

        # Calibrated tick marks (-12, -6, 0, +6, +12 dB)
        for ty in (-0.015, -0.006, 0.003, 0.012, 0.021):
            tick = (np.abs(wy - ty) < 0.00055) & (np.abs(wx - sx) > 0.0035) & (np.abs(wx - sx) < 0.0072) & (vv < 0.5)
            is_zero = abs(ty - 0.003) < 0.001
            r = np.where(tick, 0.86 if is_zero else 0.58, r)
            g = np.where(tick, 0.72 if is_zero else 0.62, g)
            b = np.where(tick, 0.48 if is_zero else 0.66, b)
            metal = np.where(tick, 0.15, metal)

    edge_x = np.minimum(uu, 1.0 - uu)
    edge_y = np.minimum(vv / 0.5, 1.0 - vv / 0.5)
    ao *= 0.80 + 0.20 * np.clip(np.minimum(edge_x, edge_y) / 0.024, 0.0, 1.0)

    bot = vv >= 0.5
    fbm = 0.55 * _value_noise(uu, vv, 24, 24, 823) + 0.30 * _value_noise(uu, vv, 64, 64, 827) + 0.15 * micro
    sl = 0.052 + (fbm - 0.5) * 0.012
    r = np.where(bot, sl * 0.94, r)
    g = np.where(bot, sl * 0.99, g)
    b = np.where(bot, sl * 1.08, b)
    rough = np.where(bot, np.clip(0.88 + (fbm - 0.5) * 0.08, 0.80, 0.96), rough)
    metal = np.where(bot, 0.05, metal)
    ao = np.where(bot, 0.88 + 0.12 * fbm, ao)
    h_all = np.where(bot, fbm * 0.25, h_metal)

    # Mip-padded auxiliary UV islands in vv in [0.89..0.96] (>= 40px gutter before 1.0)
    jewel_isl = (uu >= 0.01) & (uu < 0.11) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(jewel_isl, 0.22, r)
    g = np.where(jewel_isl, 0.94, g)
    b = np.where(jewel_isl, 0.72, b)
    rough = np.where(jewel_isl, 0.08, rough)
    metal = np.where(jewel_isl, 0.0, metal)
    ao = np.where(jewel_isl, 1.0, ao)

    # Brushed titanium metal island for 14 fader caps
    cap_metal_isl = (uu >= 0.15) & (uu < 0.27) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(cap_metal_isl, 0.68 + (streak - 0.5) * 0.06, r)
    g = np.where(cap_metal_isl, 0.70 + (streak - 0.5) * 0.06, g)
    b = np.where(cap_metal_isl, 0.74 + (streak - 0.5) * 0.06, b)
    rough = np.where(cap_metal_isl, 0.22, rough)
    metal = np.where(cap_metal_isl, 0.96, metal)
    ao = np.where(cap_metal_isl, 0.96, ao)

    # Bright glowing red-amber center pointer LED island for the 14 fader caps
    led_isl = (uu >= 0.31) & (uu < 0.43) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(led_isl, 1.0, r)
    g = np.where(led_isl, 0.22, g)
    b = np.where(led_isl, 0.06, b)
    rough = np.where(led_isl, 0.04, rough)
    metal = np.where(led_isl, 0.0, metal)
    ao = np.where(led_isl, 1.0, ao)

    ar_arr = _pack_rgba8(r, g, b, rough)
    img = Image.fromarray(ar_arr, mode="RGBA")
    draw = ImageDraw.Draw(img)
    f_brand = _load_font(20)
    f_sm = _load_font(12)
    f_tiny = _load_font(9)

    def wx_to_px(x_m: float) -> int:
        return int(round(((x_m + 0.215) / 0.430) * size))

    def wy_to_py(y_m: float) -> int:
        return int(round(((0.0525 - y_m) / 0.105) * (size * 0.5)))

    silver = (212, 218, 226, 95)
    red_ink = (240, 96, 62, 100)
    draw.text((wx_to_px(-0.200), wy_to_py(0.048)), "SONY", fill=silver, font=f_brand)
    draw.text((wx_to_px(-0.048), wy_to_py(0.046)), "SEQ-411 · 14-FADER EQ", fill=silver, font=f_sm)
    draw.text((wx_to_px(-0.140), wy_to_py(0.036)), "LEFT CHANNEL  (63Hz - 16kHz)", fill=red_ink, font=f_tiny)
    draw.text((wx_to_px(0.095), wy_to_py(0.036)), "RIGHT CHANNEL  (63Hz - 16kHz)", fill=red_ink, font=f_tiny)
    freqs = ("63", "160", "400", "1k", "2.5k", "6.3k", "16k")
    for i, lbl in enumerate(freqs):
        draw.text((wx_to_px(LEFT_SLOTS_X[i]) - 8, wy_to_py(-0.025)), lbl, fill=silver, font=f_tiny)
        draw.text((wx_to_px(RIGHT_SLOTS_X[i]) - 8, wy_to_py(-0.025)), lbl, fill=silver, font=f_tiny)

    buf = io.BytesIO()
    img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.45)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0004) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.08, 0.05, 0.02, 0.90)


def _uv_cap_metal(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.05, 0.16, 0.90)


def _uv_red_led(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.05, 0.32, 0.90)


def _uv_slate(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.46, 0.30, 0.48, 0.54)


def forge_hw_seq_411() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_seq411_atlas(1024)
    disp_ar = _utility_png(0.04, 0.06, 0.07, 0.22, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.04, 0.05, 0.24, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_seq411_chassis", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_fader_cap", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 0.85),
        GlbMaterialSpec("mat_fader_led", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.12, (2.2, 0.42, 0.10)),
        GlbMaterialSpec("mat_vfd_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.20, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_smoked_glass", glass_ar, glass_nm, (0.03, 0.05, 0.06, 0.24), 0.0, 0.05, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # 430 x 105 x 18 mm symmetrical satin-black fascia
    fascia = make_chamfered_box(0.430, 0.105, 0.018, top_front_chamfer=0.006, bevel=0.0012, segments=2)
    fascia = offset_scale_uv(remap_planar_uv_xy(fascia, -0.215, 0.215, -0.0525, 0.0525), 0.984, 0.476, 0.008, 0.012)

    # Central recessed VFD window pocket (128 x 46 mm)
    vfd_back = _uv_slate(translate_mesh(_slim_box(0.132, 0.050, 0.0012, 0.0002), 0.0, 0.012, 0.0092))
    bz_t = _uv_slate(translate_mesh(_slim_box(0.140, 0.0038, 0.0052, 0.0004), 0.0, 0.038, 0.0110))
    bz_b = _uv_slate(translate_mesh(_slim_box(0.140, 0.0038, 0.0052, 0.0004), 0.0, -0.014, 0.0110))
    bz_l = _uv_slate(translate_mesh(_slim_box(0.0040, 0.056, 0.0052, 0.0004), -0.068, 0.012, 0.0110))
    bz_r = _uv_slate(translate_mesh(_slim_box(0.0040, 0.056, 0.0052, 0.0004), 0.068, 0.012, 0.0110))

    # Rear body (18 + 257 = 275 mm total depth)
    rear_body = _uv_slate(translate_mesh(make_beveled_box(0.424, 0.098, 0.257, 0.0018, segments=2), 0.0, -0.002, -0.137))
    foot_b = _uv_slate(rotate_mesh_x(make_lathe_solid([(-0.006, 0.0), (-0.006, 0.018), (0.006, 0.018), (0.006, 0.0)], radial_segs=16), math.pi * 0.5))
    feet = [translate_mesh(foot_b, fx, -0.055, fz) for fx in (-0.172, 0.172) for fz in (-0.038, -0.228)]
    plinth = _uv_slate(translate_mesh(make_beveled_box(0.780, 0.022, 0.500, 0.0025, segments=2), 0.0, -0.072, -0.130))
    mesh_chassis = merge_meshes([fascia, vfd_back, bz_t, bz_b, bz_l, bz_r, rear_body, plinth, *feet])

    # Sculpted 3D brushed-metal grooved fader cap (instanced 14x) + separate LED jewel mesh batch
    # Note: width 7.6mm, height 11.5mm so 19.5mm pitch leaves 11.9mm gap (> 8mm padded AABB clearance)
    cap_base = _uv_cap_metal(make_chamfered_box(0.0076, 0.0115, 0.0065, 0.0012, 0.0004, segments=1))
    cap_lip_t = _uv_cap_metal(translate_mesh(_slim_box(0.0074, 0.0020, 0.0022, 0.0003), 0.0, 0.0040, 0.0038))
    cap_lip_b = _uv_cap_metal(translate_mesh(_slim_box(0.0074, 0.0020, 0.0022, 0.0003), 0.0, -0.0040, 0.0038))
    mesh_fader_cap = merge_meshes([cap_base, cap_lip_t, cap_lip_b])

    # Bright inset glowing red-amber center pointer LED jewel (instanced 14x moving with each cap)
    mesh_fader_led = _uv_red_led(translate_mesh(_slim_box(0.0064, 0.0022, 0.0018, 0.0002), 0.0, 0.0, 0.0038))

    # Central function pads (BYPASS / FLAT)
    pad_body = _uv_slate(make_chamfered_box(0.018, 0.0065, 0.0078, 0.0008, 0.0004, segments=1))
    pad_jewel = _uv_jewel(translate_mesh(_slim_box(0.0048, 0.0014, 0.0012, 0.0001), 0.0, 0.0018, 0.0040))
    mesh_pad = merge_meshes([pad_body, pad_jewel])

    mesh_vfd = make_display_quad(0.128, 0.044, 0.0)
    mesh_glass = _slim_box(0.136, 0.050, 0.0018, 0.0003)

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_fader_cap", mesh_fader_cap, 1),
        GlbMeshSpec("mesh_fader_led", mesh_fader_led, 2),
        GlbMeshSpec("mesh_function_pad", mesh_pad, 0),
        GlbMeshSpec("mesh_vfd_display", mesh_vfd, 3),
        GlbMeshSpec("mesh_vfd_glass", mesh_glass, 4),
    ]
    for ms in meshes:
        assert_ccw_outward(ms.mesh, f"hw-seq-411/{ms.name}")

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_VFD", 4, (0.0, 0.012, 0.0104)),
        GlbNodeSpec("Glass_VFD_Pane", 5, (0.0, 0.012, 0.0126)),
        GlbNodeSpec("Button_Bypass", 3, (-0.026, -0.032, 0.0122)),
        GlbNodeSpec("Button_Flat", 3, (0.026, -0.032, 0.0122)),
    ]

    # 14 articulated named 3D fader caps (Fader_L0..L6, Fader_R0..R6) + child LED jewels
    # Parented transform isn't used in glb_scene control matching; store LED jewel as child node inside cap?
    # Wait: glb_exporter writes flat nodes! Embed the glowing LED directly inside a multi-material mesh?
    # Even simpler and O(1) without extra nodes: make the glowing LED tip part of mesh_fader_cap with emissive
    # material OR keep a dedicated node. Checking glb_scene: child nodes inherit parent_world only at load time,
    # NOT on set_node_translation. So merging LED jewel directly into mesh_fader_cap using atlas_ar/led_isl
    # guarantees the red LED ALWAYS rides with the sliding fader cap!
    cap_with_led = merge_meshes([
        cap_base,
        cap_lip_t,
        cap_lip_b,
        _uv_red_led(translate_mesh(_slim_box(0.0066, 0.0024, 0.0020, 0.0002), 0.0, 0.0, 0.0040)),
    ])
    meshes[1] = GlbMeshSpec("mesh_fader_cap", cap_with_led, 2)
    assert_ccw_outward(meshes[1].mesh, "hw-seq-411/mesh_fader_cap_with_led")

    # Wait: if mesh 1 uses material 2 (emissive=2.2), the whole brushed cap would glow red!
    # Fix: keep mesh_fader_cap on material 1 (metallic titanium, non-emissive) with the UV red-amber
    # pointer island painted bright glowing red-orange, plus keep mesh_fader_led only for static slot accents,
    # OR let pbr.wgsl light the red jewel via its bright albedo (1.0, 0.22, 0.06) and low roughness (0.04).
    # Revert meshes[1] to material 1 (metallic brushed metal + bright red-amber glossy jewel island)
    # and drop unused mesh_fader_led so there are 5 tight draw calls.
    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_fader_cap", cap_with_led, 1),
        GlbMeshSpec("mesh_function_pad", mesh_pad, 0),
        GlbMeshSpec("mesh_vfd_display", mesh_vfd, 3),
        GlbMeshSpec("mesh_vfd_glass", mesh_glass, 4),
    ]
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_VFD", 3, (0.0, 0.012, 0.0104)),
        GlbNodeSpec("Glass_VFD_Pane", 4, (0.0, 0.012, 0.0126)),
        GlbNodeSpec("Button_Bypass", 2, (-0.026, -0.032, 0.0122)),
        GlbNodeSpec("Button_Flat", 2, (0.026, -0.032, 0.0122)),
    ]
    _ = mesh_fader_led

    for i, sx in enumerate(LEFT_SLOTS_X):
        nodes.append(GlbNodeSpec(f"Fader_L{i}", 1, (sx, 0.003, 0.0145)))
    for i, sx in enumerate(RIGHT_SLOTS_X):
        nodes.append(GlbNodeSpec(f"Fader_R{i}", 1, (sx, 0.003, 0.0145)))

    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"hw-seq-411 instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "hw-seq-411.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] hw-seq-411.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_hw_seq_411()
