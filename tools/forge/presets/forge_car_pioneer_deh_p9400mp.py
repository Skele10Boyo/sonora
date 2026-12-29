"""Standalone CAD forge script for Pioneer DEH-P9400MP Motorized Dual-Knob Amber/Cyan OEL Reference.

Independent 1-DIN architecture:
- 2002 Pioneer flagship brushed champagne-pewter motorized aluminum faceplate seated in a
  sculpted dark leather-grain 1-DIN console pod on the studio slate bench.
- Symmetrical left (VOLUME) and right (AUDIO / EQ) pop-out spun-chrome rotary cylinders
  with warm-gold / cyan halo rings.
- Wide recessed pure-black anti-reflective OEL glass window (96 x 20.4 mm).
- Subtle lower arched preset button bar (SOURCE, ASL, M1-M3, VOCAL, FLAT, SFEQ).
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

# Raised OEL bezel outer rectangle (meters in DIN fascia frame)
OEL_BEZEL_RECT = (-0.0492, -0.0088, 0.0492, 0.0132)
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


def _uv_gold_led(m: MeshData) -> MeshData:
    # Constant self-lit warm gold (#ffb428) swatch u in [0.30, 0.44), v in (0.88, 0.97)
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.325, 0.905)


def _uv_chrome(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.505, 0.905)


def _uv_cyan_ring(m: MeshData) -> MeshData:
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
        raise ValueError(f"deh-p9400mp silkscreen '{text}' too close to DIN edge")

    bx0, by0, bx1, by1 = bezel_rect
    dx = max(bx0 - x1, x0 - bx1, 0.0)
    dy = max(by0 - y1, y0 - by1, 0.0)
    dist = math.hypot(dx, dy)
    if dist < min_clearance_m:
        raise ValueError(f"deh-p9400mp silkscreen '{text}' clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm")

    draw.text(
        (wx_to_px(cx_m) - tw_px * 0.5 - bb[0], wy_to_py(cy_m) - th_px * 0.5 - bb[1]),
        text,
        fill=fill,
        font=font,
    )


def _bake_p9400_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    u_din = (uu - 0.012) / 0.976
    v_din = (vv - 0.012) / 0.464
    wx = u_din * 0.180 - 0.090
    wy = 0.025 - v_din * 0.050

    brush = 0.58 * _value_noise(uu, vv, 10, 512, 9401) + 0.42 * _value_noise(uu, vv, 42, 512, 9413)
    micro = _value_noise(uu, vv, 180, 180, 9421)

    # Brushed champagne-pewter motorized aluminum faceplate
    r = np.clip(0.45 + (brush - 0.5) * 0.055 + (micro - 0.5) * 0.012, 0.34, 0.58)
    g = np.clip(0.43 + (brush - 0.5) * 0.052 + (micro - 0.5) * 0.012, 0.32, 0.55)
    b = np.clip(0.39 + (brush - 0.5) * 0.048 + (micro - 0.5) * 0.012, 0.29, 0.50)
    rough = np.clip(0.23 + (brush - 0.5) * 0.08, 0.14, 0.34)
    metal = np.full_like(uu, 0.92)
    ao = 0.93 + 0.07 * micro

    # Recessed pure-black anti-reflective OEL glass window AO
    in_oel = (wx > -0.0492) & (wx < 0.0492) & (wy > -0.0088) & (wy < 0.0132) & (vv < 0.49)
    r = np.where(in_oel, 0.004, r)
    g = np.where(in_oel, 0.005, g)
    b = np.where(in_oel, 0.008, b)
    ao = np.where(in_oel, 0.16, ao)

    # Subtle arched hairline groove above lower preset button bar
    arch_y = -0.0140 - (wx / 0.068) ** 2 * 0.0014
    in_arch = (np.abs(wx) < 0.068) & (np.abs(wy - arch_y) < 0.0007) & (vv < 0.49)
    r = np.where(in_arch, 0.14, r)
    g = np.where(in_arch, 0.13, g)
    b = np.where(in_arch, 0.12, b)
    ao = np.where(in_arch, 0.40, ao)

    # Bottom-left island: dark leather-grain console pod
    is_leather = (uu >= 0.012) & (uu <= 0.475) & (vv >= 0.515) & (vv <= 0.865)
    pebble = 0.52 * _value_noise(uu, vv, 96, 96, 9431) + 0.30 * _value_noise(uu, vv, 192, 192, 9437) + 0.18 * micro
    lv = 0.043 + (pebble - 0.5) * 0.016
    r = np.where(is_leather, lv * 0.98, r)
    g = np.where(is_leather, lv * 0.97, g)
    b = np.where(is_leather, lv * 1.02, b)
    rough = np.where(is_leather, np.clip(0.73 + (pebble - 0.5) * 0.14, 0.58, 0.88), rough)
    metal = np.where(is_leather, 0.04, metal)
    ao = np.where(is_leather, 0.84 + 0.16 * pebble, ao)

    # Bottom-right island: dark studio slate bench
    is_slate = (uu >= 0.515) & (uu <= 0.985) & (vv >= 0.515) & (vv <= 0.865)
    slate_fbm = 0.55 * _value_noise(uu, vv, 24, 24, 9461) + 0.30 * _value_noise(uu, vv, 64, 64, 9467) + 0.15 * micro
    sv = 0.054 + (slate_fbm - 0.5) * 0.014
    r = np.where(is_slate, sv * 0.94, r)
    g = np.where(is_slate, sv * 0.99, g)
    b = np.where(is_slate, sv * 1.08, b)
    rough = np.where(is_slate, np.clip(0.86 + (slate_fbm - 0.5) * 0.08, 0.78, 0.96), rough)
    metal = np.where(is_slate, 0.05, metal)
    ao = np.where(is_slate, 0.88 + 0.12 * slate_fbm, ao)

    # Auxiliary swatches strictly inside vv in [0.890..0.960]
    is_aux = (vv >= 0.890) & (vv <= 0.960)
    r = np.where(is_aux, 0.34, r)
    g = np.where(is_aux, 0.32, g)
    b = np.where(is_aux, 0.29, b)
    rough = np.where(is_aux, 0.22, rough)
    metal = np.where(is_aux, 0.94, metal)
    ao = np.where(is_aux, 1.0, ao)

    # Dynamic toggle jewel swatch u in [0.012..0.115]
    in_jwl = is_aux & (uu >= 0.012) & (uu < 0.115)
    r = np.where(in_jwl, 0.196, r)
    g = np.where(in_jwl, 0.922, g)
    b = np.where(in_jwl, 1.000, b)
    rough = np.where(in_jwl, 0.08, rough)
    metal = np.where(in_jwl, 0.04, metal)

    # Constant self-lit warm-gold (#ffb428) swatch u in [0.305..0.435]
    in_gld = is_aux & (uu >= 0.305) & (uu < 0.435)
    r = np.where(in_gld, 1.000, r)
    g = np.where(in_gld, 0.706, g)
    b = np.where(in_gld, 0.157, b)
    rough = np.where(in_gld, 0.08, rough)
    metal = np.where(in_gld, 0.04, metal)

    # Spun champagne-chrome rotary swatch u in [0.490..0.610]
    in_chr = is_aux & (uu >= 0.490) & (uu < 0.610)
    r = np.where(in_chr, 0.80 + (brush - 0.5) * 0.06, r)
    g = np.where(in_chr, 0.78 + (brush - 0.5) * 0.06, g)
    b = np.where(in_chr, 0.72 + (brush - 0.5) * 0.06, b)
    rough = np.where(in_chr, 0.14, rough)
    metal = np.where(in_chr, 0.97, metal)

    # OEL cyan (#32ebff) ring swatch u in [0.650..0.770]
    in_cy = is_aux & (uu >= 0.650) & (uu < 0.770)
    r = np.where(in_cy, 0.196, r)
    g = np.where(in_cy, 0.922, g)
    b = np.where(in_cy, 1.000, b)
    rough = np.where(in_cy, 0.10, rough)
    metal = np.where(in_cy, 0.05, metal)

    # Dark cavity swatch u in [0.810..0.955]
    in_dk = is_aux & (uu >= 0.810) & (uu <= 0.955)
    r = np.where(in_dk, 0.012, r)
    g = np.where(in_dk, 0.013, g)
    b = np.where(in_dk, 0.016, b)
    rough = np.where(in_dk, 0.84, rough)
    metal = np.where(in_dk, 0.10, metal)

    h_all = np.where(is_leather, pebble * 0.80, np.where(is_slate, slate_fbm * 0.28, brush * 0.70 + micro * 0.30))

    ar_img = Image.fromarray(_pack_rgba8(r, g, b, rough), mode="RGBA")
    draw = ImageDraw.Draw(ar_img)
    f_hdr = _load_font(10)
    bronze_ink = (14, 11, 8, 240)

    # Silkscreen strictly >= 5.1 mm clear of DIN top (+0.025) and OEL bezel (+0.0132)
    _draw_silkscreen_checked(draw, size, "PIONEER   ·   DEH-P9400MP", 0.0, 0.0191, f_hdr, bronze_ink, OEL_BEZEL_RECT)

    buf = io.BytesIO()
    ar_img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.44)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_car_pioneer_deh_p9400mp() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_p9400_atlas(1024)
    disp_ar = _utility_png(0.004, 0.006, 0.010, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.01, 0.02, 0.03, 0.16, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_p9400_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_p9400_chrome", atlas_ar, atlas_nm, (0.94, 0.91, 0.86, 1.0), 0.97, 0.16),
        GlbMaterialSpec("mat_display_oel", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.12, (1.0, 1.0, 1.0)),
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

    # Brushed champagne-pewter motorized slab framing pure-black OEL window (96 x 20.4 mm at y=+0.0022)
    slab_back = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.050, 0.010, top_front_chamfer=0.0012, bevel=0.0005, segments=2), 0.0, 0.0, 0.0052))
    slab_top = _din_uv(translate_mesh(_slim_box(0.180, 0.0126, 0.0044, 0.00018), 0.0, 0.0187, 0.0124))
    slab_bot = _din_uv(translate_mesh(_slim_box(0.180, 0.0170, 0.0044, 0.00018), 0.0, -0.0165, 0.0124))
    slab_l = _din_uv(translate_mesh(_slim_box(0.042, 0.0204, 0.0044, 0.00015), -0.069, 0.0022, 0.0124))
    slab_r = _din_uv(translate_mesh(_slim_box(0.042, 0.0204, 0.0044, 0.00015), 0.069, 0.0022, 0.0124))

    # Recessed pure-black bezel rails surrounding OEL window
    oel_bezel = _uv_dark_recess(
        make_recessed_bezel_rim(0.0960, 0.0204, rim_w=0.0012, depth=0.0016, cx=0.0, cy=0.0022, cz=0.0147, chamfer=0.0004)
    )

    # Symmetrical spun-chrome rotary collars with dual cyan/gold accent rings
    col_prof = [(-0.0014, 0.0102), (0.0018, 0.0102), (0.0022, 0.0091), (0.0022, 0.0082), (-0.0014, 0.0082)]
    col_l = _uv_chrome(translate_mesh(make_lathe_solid(col_prof, radial_segs=56), -0.0715, 0.0026, 0.0148))
    col_r = _uv_chrome(translate_mesh(make_lathe_solid(col_prof, radial_segs=56), 0.0715, 0.0026, 0.0148))
    halo_prof = [(-0.0008, 0.0090), (0.0024, 0.0090), (0.0024, 0.0080), (-0.0008, 0.0080)]
    halo_l = _uv_cyan_ring(translate_mesh(make_lathe_solid(halo_prof, radial_segs=56), -0.0715, 0.0026, 0.0150))
    halo_r = _uv_gold_led(translate_mesh(make_lathe_solid(halo_prof, radial_segs=56), 0.0715, 0.0026, 0.0150))

    # Subtle lower arched chrome trim bar above preset keys
    arch_c = _uv_chrome(translate_mesh(_slim_box(0.056, 0.0010, 0.0014, 0.00018), 0.0, -0.0138, 0.0150))
    arch_l = _uv_chrome(translate_mesh(_slim_box(0.036, 0.0010, 0.0014, 0.00018), -0.044, -0.0146, 0.0150))
    arch_r = _uv_chrome(translate_mesh(_slim_box(0.036, 0.0010, 0.0014, 0.00018), 0.044, -0.0146, 0.0150))

    mesh_chassis = merge_meshes([
        bench, pod_main, pod_brow, pod_lip, pod_cheek_l, pod_cheek_r, pod_collar,
        slab_back, slab_top, slab_bot, slab_l, slab_r,
        oel_bezel,
        col_l, col_r, arch_c, arch_l, arch_r,
    ])
    mesh_accent_emitter = merge_meshes([halo_l, halo_r])
    assert_ccw_outward(mesh_accent_emitter, "car-pioneer-deh-p9400mp/mesh_accent_emitter")
    assert_ccw_outward(mesh_chassis, "car-pioneer-deh-p9400mp/mesh_chassis")

    # Symmetrical pop-out rotary cylinders (VOLUME left, AUDIO / EQ right)
    cyl_prof = [(-0.0040, 0.0076), (0.0050, 0.0076), (0.0054, 0.0072), (0.0056, 0.0050), (0.0050, 0.0018), (0.0052, 0.0)]
    knob_body = _uv_chrome(make_lathe_solid(cyl_prof, radial_segs=56, knurl_amp=0.00014, knurl_r_range=(0, 1)))
    knob_pip = _uv_gold_led(translate_mesh(_slim_box(0.0011, 0.0024, 0.0009, 0.0001), 0.0, 0.0040, 0.0055))
    mesh_knob = merge_meshes([knob_body, knob_pip])
    assert_ccw_outward(mesh_knob, "car-pioneer-deh-p9400mp/mesh_knob")

    # Arched lower preset micro-button
    b_body = _uv_chrome(_slim_box(0.0052, 0.0026, 0.0026, 0.00035))
    b_gld = _uv_gold_led(translate_mesh(_slim_box(0.0024, 0.0006, 0.0008, 0.0001), 0.0, 0.0006, 0.0014))
    b_jwl = _uv_jewel(translate_mesh(_slim_box(0.0016, 0.0006, 0.0008, 0.0001), 0.0, -0.0006, 0.0014))
    mesh_btn = merge_meshes([b_body, b_gld, b_jwl])
    assert_ccw_outward(mesh_btn, "car-pioneer-deh-p9400mp/mesh_btn")

    # Inset OEL display quad UVs to guarantee zero edge wrap bleed while locking 256x64 texels
    mesh_oel = offset_scale_uv(make_display_quad(0.096, 0.0204, 0.0), 0.984, 0.968, 0.008, 0.016)
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.0972, 0.0210, 0.0))
    assert_ccw_outward(mesh_oel, "car-pioneer-deh-p9400mp/mesh_oel")
    assert_ccw_outward(mesh_glass, "car-pioneer-deh-p9400mp/mesh_glass")

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_knob_cap", mesh_knob, 1),
        GlbMeshSpec("mesh_btn_cap", mesh_btn, 1),
        GlbMeshSpec("mesh_oel_display", mesh_oel, 2),
        GlbMeshSpec("mesh_optical_glass", mesh_glass, 3),
        GlbMeshSpec("mesh_accent_emitter", mesh_accent_emitter, 1),
    ]

    # Button_Source (ToggleBypass) FIRST; single ToggleDbfb (ASL) & single ToggleSurround (SFEQ)
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Accent_Emitter", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_OEL", 3, (0.0, 0.0022, 0.0114)),
        GlbNodeSpec("Glass_Front_Pane", 4, (0.0, 0.0022, 0.0144)),
        GlbNodeSpec("Button_Source", 2, (-0.064, -0.0190, 0.0158)),
        GlbNodeSpec("Knob_Volume", 1, (-0.0715, 0.0026, 0.0184)),
        GlbNodeSpec("Knob_Audio", 1, (0.0715, 0.0026, 0.0184)),
        GlbNodeSpec("Button_Asl", 2, (-0.046, -0.0186, 0.0158)),
        GlbNodeSpec("Button_Memory_1", 2, (-0.028, -0.0181, 0.0158)),
        GlbNodeSpec("Button_Memory_2", 2, (-0.010, -0.0178, 0.0158)),
        GlbNodeSpec("Button_Memory_3", 2, (0.008, -0.0178, 0.0158)),
        GlbNodeSpec("Button_Vocal", 2, (0.026, -0.0181, 0.0158)),
        GlbNodeSpec("Button_Flat", 2, (0.044, -0.0186, 0.0158)),
        GlbNodeSpec("Button_Sfeq", 2, (0.064, -0.0190, 0.0158)),
    ]

    verify_uv_and_tilt_hygiene(
        "car-pioneer-deh-p9400mp",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_accent_emitter", mesh_accent_emitter, True),
            ("knob_body", knob_body, False),
            ("knob_pip", knob_pip, True),
            ("b_body", b_body, False),
            ("b_gld", b_gld, True),
            ("b_jwl", b_jwl, True),
            ("mesh_optical_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_oel, 0.0, 0.0022, 0.0114),
        pre_tilt_glass=translate_mesh(mesh_glass, 0.0, 0.0022, 0.0144),
    )
    _assert_no_collider_overlap(meshes, nodes, "car-pioneer-deh-p9400mp")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"car-pioneer-deh-p9400mp instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "car-pioneer-deh-p9400mp.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] car-pioneer-deh-p9400mp.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_car_pioneer_deh_p9400mp()
