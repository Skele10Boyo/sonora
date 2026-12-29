"""Forges `assets/models/car-pioneer-p99rs.glb` — Pioneer DEX-P99RS Copper-Shielded Reference Master.

Pure audiophile 1-DIN symmetry: full-width piano-black optical acrylic slab framed by a thick
brushed dark-anodized perimeter border, twin symmetrical spun-aluminum & chrome-ringed rotary
encoders, central 96 x 24 mm (4:1) pure-white OEL window, and an EXPOSED brushed copper-plated
competition chassis (178 x 48 x 138 mm) resting on low-profile open cradle brackets so the
copper side/top shielding and louvres gleam clearly in askew views.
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
    clamp_non_emissive_uv,
    make_beveled_box,
    make_chamfered_box,
    make_display_quad,
    make_lathe_solid,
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


def _uv_slate(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.44, 0.30, 0.54, 0.53)


def _uv_anodized(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.44, 0.30, 0.02, 0.53)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.08, 0.05, 0.02, 0.90)


def _uv_chrome(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.16, 0.90)


def _uv_copper_pad(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.96, 0.96, 0.02, 0.02)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0003) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


BTN_XS = (-0.036, -0.012, 0.012, 0.036)


def _bake_p99rs_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    u_din = (uu - 0.010) / 0.980
    v_din = (vv - 0.012) / 0.464
    wx = u_din * 0.180 - 0.090
    wy = 0.025 - v_din * 0.050

    micro = _value_noise(uu, vv, 160, 160, 3109)
    streak = _value_noise(uu, vv, 12, 512, 3119)

    # Full-width piano-black optical acrylic slab inside crisp dark-anodized perimeter border
    r = np.full_like(uu, 0.016)
    g = np.full_like(uu, 0.018)
    b = np.full_like(uu, 0.022)
    rough = np.full_like(uu, 0.065)
    metal = np.full_like(uu, 0.06)
    ao = np.full_like(uu, 0.98)

    # Subtle OEL recess AO around x in [-0.049..+0.049], y in [-0.0135..+0.0105]
    in_oel = (np.abs(wx) < 0.049) & (wy > -0.0135) & (wy < 0.0105) & (vv < 0.5)
    r = np.where(in_oel, 0.008, r)
    g = np.where(in_oel, 0.009, g)
    b = np.where(in_oel, 0.012, b)

    # Bottom-left island: Brushed dark anodized aluminum perimeter border & cradle brackets
    is_anod = (uu < 0.48) & (vv >= 0.50) & (vv < 0.87)
    a_val = 0.075 + (streak - 0.5) * 0.022 + (micro - 0.5) * 0.008
    r = np.where(is_anod, a_val * 0.96, r)
    g = np.where(is_anod, a_val * 0.98, g)
    b = np.where(is_anod, a_val * 1.04, b)
    rough = np.where(is_anod, np.clip(0.32 + (streak - 0.5) * 0.10, 0.22, 0.44), rough)
    metal = np.where(is_anod, 0.88, metal)
    ao = np.where(is_anod, 0.88 + 0.12 * micro, ao)

    # Bottom-right island: Dark studio slate bench
    is_slate = (uu >= 0.48) & (vv >= 0.50) & (vv < 0.87)
    slate_fbm = 0.55 * _value_noise(uu, vv, 24, 24, 3121) + 0.30 * _value_noise(uu, vv, 64, 64, 3137) + 0.15 * micro
    s_val = 0.056 + (slate_fbm - 0.5) * 0.015
    r = np.where(is_slate, s_val * 0.94, r)
    g = np.where(is_slate, s_val * 0.99, g)
    b = np.where(is_slate, s_val * 1.08, b)
    rough = np.where(is_slate, np.clip(0.86 + (slate_fbm - 0.5) * 0.08, 0.78, 0.96), rough)
    metal = np.where(is_slate, 0.05, metal)
    ao = np.where(is_slate, 0.88 + 0.12 * slate_fbm, ao)

    # Auxiliary swatch strip vv >= 0.87
    is_aux = vv >= 0.87
    r = np.where(is_aux, 0.88, r)
    g = np.where(is_aux, 0.90, g)
    b = np.where(is_aux, 0.94, b)
    rough = np.where(is_aux, 0.14, rough)
    metal = np.where(is_aux, 0.98, metal)
    ao = np.where(is_aux, 1.0, ao)

    in_jwl = is_aux & (uu < 0.12)
    r = np.where(in_jwl, 0.78, r)
    g = np.where(in_jwl, 0.94, g)
    b = np.where(in_jwl, 1.00, b)
    rough = np.where(in_jwl, 0.10, rough)
    metal = np.where(in_jwl, 0.05, metal)

    h_all = np.where(is_anod, streak * 0.65 + micro * 0.25, np.where(is_slate, slate_fbm * 0.28, micro * 0.06))

    rgb = np.stack([r, g, b], axis=-1)
    rgba = np.concatenate([np.clip(rgb, 0.0, 1.0), np.clip(rough[..., None], 0.05, 0.98)], axis=-1)
    img = Image.fromarray((rgba * 255.0).astype(np.uint8), mode="RGBA")
    draw = ImageDraw.Draw(img)

    def wx_to_px(x_m: float) -> float:
        return (0.010 + ((x_m + 0.090) / 0.180) * 0.980) * size

    def wy_to_py(y_m: float) -> float:
        return (0.012 + ((0.025 - y_m) / 0.050) * 0.464) * size

    def draw_centered(text: str, cx_m: float, cy_m: float, font: ImageFont.ImageFont, fill: tuple[int, int, int, int]) -> None:
        bbox = font.getbbox(text)
        tw = bbox[2] - bbox[0]
        th = bbox[3] - bbox[1]
        draw.text((wx_to_px(cx_m) - tw * 0.5 - bbox[0], wy_to_py(cy_m) - th * 0.5 - bbox[1]), text, fill=fill, font=font)

    white_ink = (238, 244, 255, 28)
    f_hdr = _load_font(16)
    # Silkscreen strictly at y = +0.0178 (>= 7.0 mm clear of top edge +0.0250 and OEL window +0.0105)
    draw_centered("PIONEER   ·   DEX-P99RS   REFERENCE", 0.0, 0.0178, f_hdr, white_ink)

    buf = io.BytesIO()
    img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.40)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _bake_copper_atlas(size: int = 512) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.60 * _value_noise(uu, vv, 8, 256, 3203) + 0.40 * _value_noise(uu, vv, 28, 256, 3209)
    micro = _value_noise(uu, vv, 128, 128, 3217)
    # Subtle stamped copper cooling louvre slots along side/top panel midline
    in_slot_x = (np.abs(uu - 0.50) < 0.30) & (np.abs(np.sin(uu * 95.0)) > 0.72)
    in_slot_y = (vv > 0.34) & (vv < 0.66)
    louvre = in_slot_x & in_slot_y

    base = 0.88 + (streak - 0.5) * 0.14 + (micro - 0.5) * 0.04
    r = np.where(louvre, base * 0.24, base * 1.00)
    g = np.where(louvre, base * 0.14, base * 0.94)
    b = np.where(louvre, base * 0.09, base * 0.90)
    rough = np.where(louvre, 0.58, np.clip(0.20 + (streak - 0.5) * 0.09, 0.12, 0.34))
    metal = np.where(louvre, 0.65, 0.98)
    ao = np.where(louvre, 0.42, 0.92 + 0.08 * micro)
    h_all = np.where(louvre, 0.08, 0.65 + streak * 0.25 + micro * 0.10)

    rgb = np.stack([r, g, b], axis=-1)
    rgba = np.concatenate([np.clip(rgb, 0.0, 1.0), np.clip(rough[..., None], 0.05, 0.98)], axis=-1)
    nx, ny = _height_to_normal_rg(h_all, 0.55)
    return _encode_png_bytes((rgba * 255.0).astype(np.uint8)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_car_pioneer_p99rs() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_p99rs_atlas(1024)
    copper_ar, copper_nm = _bake_copper_atlas(512)
    disp_ar = _utility_png(0.01, 0.01, 0.02, 0.16, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.03, 0.05, 0.18, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_p99rs_acrylic", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_p99rs_copper", copper_ar, copper_nm, (0.96, 0.53, 0.33, 1.0), 0.96, 0.20),
        GlbMaterialSpec("mat_p99rs_chrome", atlas_ar, atlas_nm, (0.96, 0.98, 1.00, 1.0), 0.98, 0.16),
        GlbMaterialSpec("mat_display_oel", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.16, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_optical_glass", glass_ar, glass_nm, (0.04, 0.06, 0.09, 0.16), 0.0, 0.02, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # Studio slate bench plinth & low-profile open black-anodized competition cradle brackets
    # (No enclosing leather pod -> gleaming copper-plated side/top chassis fully exposed in askew views!)
    bench = _uv_slate(translate_mesh(make_chamfered_box(0.340, 0.014, 0.250, top_front_chamfer=0.0028, bevel=0.0014, segments=2), 0.0, -0.042, -0.058))
    foot_fl = _uv_anodized(translate_mesh(_slim_box(0.026, 0.011, 0.024, 0.0008), -0.072, -0.0295, -0.020))
    foot_fr = _uv_anodized(translate_mesh(_slim_box(0.026, 0.011, 0.024, 0.0008), 0.072, -0.0295, -0.020))
    foot_bl = _uv_anodized(translate_mesh(_slim_box(0.026, 0.011, 0.024, 0.0008), -0.072, -0.0295, -0.118))
    foot_br = _uv_anodized(translate_mesh(_slim_box(0.026, 0.011, 0.024, 0.0008), 0.072, -0.0295, -0.118))

    # Brushed dark-anodized thick perimeter border around full-width 180 x 50 mm piano-black slab
    bdr_t = _uv_anodized(translate_mesh(_slim_box(0.184, 0.0030, 0.0145, 0.0005), 0.0, 0.0255, 0.0072))
    bdr_b = _uv_anodized(translate_mesh(_slim_box(0.184, 0.0030, 0.0145, 0.0005), 0.0, -0.0255, 0.0072))
    bdr_l = _uv_anodized(translate_mesh(_slim_box(0.0030, 0.0540, 0.0145, 0.0005), -0.0905, 0.0, 0.0072))
    bdr_r = _uv_anodized(translate_mesh(_slim_box(0.0030, 0.0540, 0.0145, 0.0005), 0.0905, 0.0, 0.0072))

    def _din_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -0.090, 0.090, -0.025, 0.025), 0.980, 0.464, 0.010, 0.012)

    # Full-width piano-black optical acrylic front slab framing recessed 96 x 24 mm (4:1) OEL window
    slab_back = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.050, 0.010, top_front_chamfer=0.0010, bevel=0.0004, segments=2), 0.0, 0.0, 0.0052))
    slab_top = _din_uv(translate_mesh(_slim_box(0.180, 0.0145, 0.0044, 0.00018), 0.0, 0.01775, 0.0124))
    slab_bot = _din_uv(translate_mesh(_slim_box(0.180, 0.0115, 0.0044, 0.00018), 0.0, -0.01925, 0.0124))
    slab_l = _din_uv(translate_mesh(_slim_box(0.042, 0.024, 0.0044, 0.00015), -0.069, -0.0015, 0.0124))
    slab_r = _din_uv(translate_mesh(_slim_box(0.042, 0.024, 0.0044, 0.00015), 0.069, -0.0015, 0.0124))

    mesh_chassis = merge_meshes([
        bench, foot_fl, foot_fr, foot_bl, foot_br,
        bdr_t, bdr_b, bdr_l, bdr_r,
        slab_back, slab_top, slab_bot, slab_l, slab_r,
    ])
    assert_ccw_outward(mesh_chassis, "car-pioneer-p99rs/mesh_chassis")

    # Exposed gleaming COPPER-PLATED 1-DIN competition chassis (178 x 48 x 138 mm)
    cop_body = _uv_copper_pad(translate_mesh(make_beveled_box(0.178, 0.048, 0.138, bevel=0.0016, segments=2), 0.0, 0.0, -0.071))
    cop_rib_l = _uv_copper_pad(translate_mesh(_slim_box(0.0030, 0.036, 0.118, 0.0006), -0.0895, 0.0, -0.070))
    cop_rib_r = _uv_copper_pad(translate_mesh(_slim_box(0.0030, 0.036, 0.118, 0.0006), 0.0895, 0.0, -0.070))
    # Rear copper/gold shielding flange + side copper mounting bolts
    cop_bolts = [
        _uv_copper_pad(translate_mesh(_slim_box(0.0035, 0.0045, 0.0045, 0.0006), sx, sy, sz))
        for sx in (-0.0908, 0.0908)
        for sy in (-0.013, 0.013)
        for sz in (-0.022, -0.068, -0.114)
    ]
    mesh_copper = clamp_non_emissive_uv(merge_meshes([cop_body, cop_rib_l, cop_rib_r, *cop_bolts]), 0.016, 0.984, 0.016, 0.850)
    assert_ccw_outward(mesh_copper, "car-pioneer-p99rs/mesh_copper")

    # Chrome hairline accents & twin spun-aluminum rotary collars (56-seg)
    hair_b = _uv_chrome(translate_mesh(_slim_box(0.104, 0.0011, 0.0015, 0.0002), 0.0, -0.0156, 0.0150))
    collar_prof = [(-0.0014, 0.0106), (0.0016, 0.0106), (0.0020, 0.0094), (0.0020, 0.0086), (-0.0014, 0.0086)]
    col_l = _uv_chrome(translate_mesh(make_lathe_solid(collar_prof, radial_segs=56), -0.0715, -0.0015, 0.0148))
    col_r = _uv_chrome(translate_mesh(make_lathe_solid(collar_prof, radial_segs=56), 0.0715, -0.0015, 0.0148))
    mesh_trim = merge_meshes([hair_b, col_l, col_r])
    assert_ccw_outward(mesh_trim, "car-pioneer-p99rs/mesh_trim")

    # Twin symmetrical spun-aluminum & chrome-ringed rotary encoders (r = 8.4 mm, 56-seg + 0.4 mm crown chamfer)
    cyl_prof = [
        (-0.0040, 0.0084),
        (0.0038, 0.0084),
        (0.0050, 0.0080),
        (0.0054, 0.0076),
        (0.0054, 0.0058),
        (0.0049, 0.0022),
        (0.0051, 0.0),
    ]
    knob_body = _uv_chrome(make_lathe_solid(cyl_prof, radial_segs=56, knurl_amp=0.00014, knurl_r_range=(0, 1)))
    knob_pip = _uv_jewel(translate_mesh(_slim_box(0.0011, 0.0026, 0.0010, 0.0001), 0.0, 0.0046, 0.0053))
    mesh_knob = merge_meshes([knob_body, knob_pip])
    assert_ccw_outward(mesh_knob, "car-pioneer-p99rs/mesh_knob_cap")

    # Lower audiophile micro-switch (4.8 x 2.6 mm)
    b_body = _uv_chrome(_slim_box(0.0048, 0.0026, 0.0026, 0.0004))
    b_jwl = _uv_jewel(translate_mesh(_slim_box(0.0022, 0.0007, 0.0008, 0.0001), 0.0, 0.0006, 0.0014))
    mesh_btn = merge_meshes([b_body, b_jwl])
    assert_ccw_outward(mesh_btn, "car-pioneer-p99rs/mesh_btn_cap")

    # Exact 4:1 (96 x 24 mm) OEL display & flush optical glass pane (safe glass UV)
    mesh_oel = make_display_quad(0.096, 0.024, 0.0)
    assert_ccw_outward(mesh_oel, "car-pioneer-p99rs/mesh_oel")
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.099, 0.025, 0.0))
    assert_ccw_outward(mesh_glass, "car-pioneer-p99rs/mesh_glass")

    verify_uv_and_tilt_hygiene(
        "car-pioneer-p99rs",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_copper", mesh_copper, False),
            ("mesh_trim", mesh_trim, False),
            ("knob_body", knob_body, False),
            ("knob_pip", knob_pip, True),
            ("b_body", b_body, False),
            ("b_jwl", b_jwl, True),
            ("mesh_optical_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_oel, 0.0, -0.0015, 0.0114),
        pre_tilt_glass=translate_mesh(mesh_glass, 0.0, -0.0015, 0.0146),
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_copper", mesh_copper, 1),
        GlbMeshSpec("mesh_trim", mesh_trim, 2),
        GlbMeshSpec("mesh_knob_cap", mesh_knob, 2),
        GlbMeshSpec("mesh_btn_cap", mesh_btn, 2),
        GlbMeshSpec("mesh_oel_display", mesh_oel, 3),
        GlbMeshSpec("mesh_optical_glass", mesh_glass, 4),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Chassis_CopperShield", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Trim_Chrome", 2, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_OEL", 5, (0.0, -0.0015, 0.0114)),
        GlbNodeSpec("Glass_Front_Pane", 6, (0.0, -0.0015, 0.0146)),
        GlbNodeSpec("Knob_Volume", 3, (-0.0715, -0.0015, 0.0182)),
        GlbNodeSpec("Knob_Jog", 3, (0.0715, -0.0015, 0.0182)),
        GlbNodeSpec("Button_Memory_1", 4, (BTN_XS[0], -0.0198, 0.0156)),
        GlbNodeSpec("Button_ChanLR", 4, (BTN_XS[1], -0.0198, 0.0156)),
        GlbNodeSpec("Button_Dbfb", 4, (BTN_XS[2], -0.0198, 0.0156)),
        GlbNodeSpec("Button_Bypass", 4, (BTN_XS[3], -0.0198, 0.0156)),
    ]

    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"car-pioneer-p99rs instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "car-pioneer-p99rs.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] car-pioneer-p99rs.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_car_pioneer_p99rs()
