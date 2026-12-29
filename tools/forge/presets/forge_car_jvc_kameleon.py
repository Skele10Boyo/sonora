"""Standalone CAD forge script for JVC KD-SHX700 "El Kameleon" 256-Color Flush Stealth Glass Deck.

Independent 1-DIN architecture:
- Zero-protrusion El Kameleon flat beveled smoked-borosilicate glass slab (171 x 46 mm).
- Brushed satin-titanium vertical side rails framing an obsidian stealth inner cavity.
- 7 flush crimson-illuminated capacitive touch pads along the lower glass margin.
- Wide 136 x 23.6 mm 256-color PICT OEL/TFT spectrum display emerging out of pure black glass.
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
PICT_RECT = (-0.068, -0.0104, 0.068, 0.0132)  # 136 x 23.6 mm centered at (0, +0.0014)

TOUCH_PADS = [
    ("Touch_Source", -0.072),
    ("Touch_VolDown", -0.048),
    ("Touch_VolUp", -0.024),
    ("Touch_Bbe", 0.000),
    ("Touch_Preset_1", 0.024),
    ("Touch_Preset_2", 0.048),
    ("Touch_Ieq", 0.072),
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


def _uv_crimson_led(m: MeshData) -> MeshData:
    # Constant self-lit swatch u in [0.30, 0.44), v in (0.88, 0.97) painted crimson #ff1e38
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.325, 0.905)


def _uv_titanium(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.505, 0.905)


def _uv_touch_glass(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.665, 0.905)


def _uv_obsidian(m: MeshData) -> MeshData:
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
        raise ValueError(f"jvc-kameleon silkscreen '{text}' too close to DIN edge: ({x0:.4f},{y0:.4f})-({x1:.4f},{y1:.4f})")

    bx0, by0, bx1, by1 = bezel_rect
    dx = max(bx0 - x1, x0 - bx1, 0.0)
    dy = max(by0 - y1, y0 - by1, 0.0)
    dist = math.hypot(dx, dy)
    if dist < min_clearance_m:
        raise ValueError(f"jvc-kameleon silkscreen '{text}' clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm")

    draw.text(
        (wx_to_px(cx_m) - tw_px * 0.5 - bb[0], wy_to_py(cy_m) - th_px * 0.5 - bb[1]),
        text,
        fill=fill,
        font=font,
    )


def _bake_kameleon_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    micro = _value_noise(uu, vv, 160, 160, 7001)
    brush_v = 0.55 * _value_noise(uu, vv, 260, 12, 7013) + 0.45 * _value_noise(uu, vv, 480, 20, 7027)

    # Pure deep smoked-obsidian stealth interior slab
    r = np.full_like(uu, 0.012) + (micro - 0.5) * 0.004
    g = np.full_like(uu, 0.013) + (micro - 0.5) * 0.004
    b = np.full_like(uu, 0.016) + (micro - 0.5) * 0.005
    rough = np.full_like(uu, 0.14)
    metal = np.full_like(uu, 0.35)
    ao = np.full_like(uu, 0.96)

    # Bottom-left island: dark carbon/pebble-leather 1-DIN pod
    is_leather = (uu >= 0.012) & (uu <= 0.475) & (vv >= 0.515) & (vv <= 0.865)
    pebble = 0.52 * _value_noise(uu, vv, 96, 96, 7039) + 0.30 * _value_noise(uu, vv, 192, 192, 7043) + 0.18 * micro
    lv = 0.042 + (pebble - 0.5) * 0.015
    r = np.where(is_leather, lv * 0.96, r)
    g = np.where(is_leather, lv * 0.98, g)
    b = np.where(is_leather, lv * 1.04, b)
    rough = np.where(is_leather, np.clip(0.74 + (pebble - 0.5) * 0.12, 0.58, 0.88), rough)
    metal = np.where(is_leather, 0.04, metal)
    ao = np.where(is_leather, 0.84 + 0.16 * pebble, ao)

    # Bottom-right island: dark studio slate bench
    is_slate = (uu >= 0.515) & (uu <= 0.985) & (vv >= 0.515) & (vv <= 0.865)
    slate_fbm = 0.55 * _value_noise(uu, vv, 24, 24, 7057) + 0.30 * _value_noise(uu, vv, 64, 64, 7069) + 0.15 * micro
    sv = 0.052 + (slate_fbm - 0.5) * 0.014
    r = np.where(is_slate, sv * 0.94, r)
    g = np.where(is_slate, sv * 0.99, g)
    b = np.where(is_slate, sv * 1.08, b)
    rough = np.where(is_slate, np.clip(0.86 + (slate_fbm - 0.5) * 0.08, 0.78, 0.96), rough)
    metal = np.where(is_slate, 0.05, metal)
    ao = np.where(is_slate, 0.88 + 0.12 * slate_fbm, ao)

    # Auxiliary swatches strictly inside vv in [0.895..0.955] (>= 8px UV wrap gutter)
    is_aux = (vv >= 0.895) & (vv <= 0.955)
    r = np.where(is_aux, 0.05, r)
    g = np.where(is_aux, 0.05, g)
    b = np.where(is_aux, 0.06, b)
    rough = np.where(is_aux, 0.24, rough)
    metal = np.where(is_aux, 0.78, metal)
    ao = np.where(is_aux, 1.0, ao)

    # Dynamic active jewel swatch u in [0.012..0.115]
    in_jwl = is_aux & (uu >= 0.012) & (uu < 0.115)
    r = np.where(in_jwl, 1.00, r)
    g = np.where(in_jwl, 0.14, g)
    b = np.where(in_jwl, 0.22, b)
    rough = np.where(in_jwl, 0.08, rough)
    metal = np.where(in_jwl, 0.04, metal)

    # Constant self-lit crimson capacitive LED swatch u in [0.305..0.435] (#ff1e38)
    in_red = is_aux & (uu >= 0.305) & (uu < 0.435)
    r = np.where(in_red, 1.00, r)
    g = np.where(in_red, 0.118, g)
    b = np.where(in_red, 0.220, b)
    rough = np.where(in_red, 0.08, rough)
    metal = np.where(in_red, 0.04, metal)

    # Brushed satin-titanium rail swatch u in [0.490..0.610]
    in_ti = is_aux & (uu >= 0.490) & (uu < 0.610)
    tv = 0.54 + (brush_v - 0.5) * 0.10
    r = np.where(in_ti, tv * 0.98, r)
    g = np.where(in_ti, tv * 1.00, g)
    b = np.where(in_ti, tv * 1.05, b)
    rough = np.where(in_ti, 0.22, rough)
    metal = np.where(in_ti, 0.96, metal)

    # Flush dark glass touch-zone swatch u in [0.650..0.770]
    in_tg = is_aux & (uu >= 0.650) & (uu < 0.770)
    r = np.where(in_tg, 0.025, r)
    g = np.where(in_tg, 0.022, g)
    b = np.where(in_tg, 0.028, b)
    rough = np.where(in_tg, 0.08, rough)
    metal = np.where(in_tg, 0.25, metal)

    # Deep obsidian recess swatch u in [0.810..0.955]
    in_obs = is_aux & (uu >= 0.810) & (uu <= 0.955)
    r = np.where(in_obs, 0.008, r)
    g = np.where(in_obs, 0.009, g)
    b = np.where(in_obs, 0.012, b)
    rough = np.where(in_obs, 0.82, rough)
    metal = np.where(in_obs, 0.10, metal)

    h_all = np.where(is_leather, pebble * 0.82, np.where(is_slate, slate_fbm * 0.28, np.where(in_ti, brush_v * 0.5, micro * 0.05)))
    ar_img = Image.fromarray(_pack_rgba8(r, g, b, rough), mode="RGBA")
    draw = ImageDraw.Draw(ar_img)
    f_hdr = _load_font(10)
    ti_ink = (214, 224, 238, 228)
    _draw_silkscreen_checked(draw, size, "JVC   ·   KD-SHX700   EL KAMELEON", 0.0, 0.0191, f_hdr, ti_ink, PICT_RECT)

    buf = io.BytesIO()
    ar_img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.36)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_car_jvc_kameleon() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_kameleon_atlas(1024)
    disp_ar = _utility_png(0.002, 0.003, 0.005, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.015, 0.020, 0.028, 0.18, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_kameleon_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_kameleon_titanium", atlas_ar, atlas_nm, (0.94, 0.96, 1.00, 1.0), 0.96, 0.22),
        GlbMaterialSpec("mat_display_oel", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.12, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_stealth_glass", glass_ar, glass_nm, (0.012, 0.016, 0.024, 0.18), 0.0, 0.02, (0.0, 0.0, 0.0), "BLEND"),
    ]

    bench = _uv_slate(translate_mesh(make_chamfered_box(0.336, 0.014, 0.244, top_front_chamfer=0.0028, bevel=0.0014, segments=2), 0.0, -0.050, -0.042))
    pod_main = _uv_leather(translate_mesh(make_chamfered_box(0.250, 0.084, 0.146, top_front_chamfer=0.012, bevel=0.003, segments=2), 0.0, -0.002, -0.072))
    pod_brow = _uv_leather(translate_mesh(make_chamfered_box(0.250, 0.011, 0.038, top_front_chamfer=0.0045, bevel=0.002, segments=2), 0.0, 0.0355, 0.002))
    pod_lip = _uv_leather(translate_mesh(make_chamfered_box(0.250, 0.014, 0.032, top_front_chamfer=0.003, bevel=0.0015, segments=2), 0.0, -0.036, 0.002))
    pod_cheek_l = _uv_leather(translate_mesh(make_battered_slab(0.034, 0.030, 0.078, 0.036, x_batter_top=-0.002, bevel=0.002, segments=2), -0.108, -0.002, 0.001))
    pod_cheek_r = _uv_leather(translate_mesh(make_battered_slab(0.034, 0.030, 0.078, 0.036, x_batter_top=0.002, bevel=0.002, segments=2), 0.108, -0.002, 0.001))
    pod_collar = _uv_obsidian(translate_mesh(_slim_box(0.186, 0.056, 0.008, 0.0008), 0.0, 0.0, 0.0055))

    def _din_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -0.090, 0.090, -0.025, 0.025), 0.976, 0.464, 0.012, 0.012)

    # Legendary zero-protrusion El Kameleon flat obsidian slab (NO protruding knobs or bezels!)
    slab_back = _din_uv(translate_mesh(make_chamfered_box(0.180, 0.050, 0.010, top_front_chamfer=0.0010, bevel=0.0004, segments=2), 0.0, 0.0, 0.0052))

    # Brushed satin-titanium vertical side rails framing the flat borosilicate glass slab
    rail_l = _uv_titanium(translate_mesh(make_chamfered_box(0.0042, 0.050, 0.0052, top_front_chamfer=0.0008, bevel=0.0004, segments=2), -0.0879, 0.0, 0.0126))
    rail_r = _uv_titanium(translate_mesh(make_chamfered_box(0.0042, 0.050, 0.0052, top_front_chamfer=0.0008, bevel=0.0004, segments=2), 0.0879, 0.0, 0.0126))
    lip_t = _uv_titanium(translate_mesh(_slim_box(0.1716, 0.0016, 0.0042, 0.0003), 0.0, 0.0242, 0.0125))
    lip_b = _uv_titanium(translate_mesh(_slim_box(0.1716, 0.0016, 0.0042, 0.0003), 0.0, -0.0242, 0.0125))
    # Flush hairline crimson accent divider above capacitive touch strip
    cap_seam = _uv_crimson_led(translate_mesh(_slim_box(0.168, 0.0006, 0.0009, 0.0001), 0.0, -0.0138, 0.0141))

    mesh_chassis = merge_meshes([
        bench, pod_main, pod_brow, pod_lip, pod_cheek_l, pod_cheek_r, pod_collar,
        slab_back, rail_l, rail_r, lip_t, lip_b,
    ])
    assert_ccw_outward(cap_seam, "car-jvc-kameleon/mesh_accent_emitter")
    assert_ccw_outward(mesh_chassis, "car-jvc-kameleon/mesh_chassis")

    # Flush red-illuminated capacitive touch sensor pad (4.8 x 2.6 x 0.8 mm)
    pad_body = _uv_touch_glass(_slim_box(0.0048, 0.0026, 0.0008, 0.00012))
    pad_red = _uv_crimson_led(translate_mesh(_slim_box(0.0038, 0.0006, 0.0005, 0.00008), 0.0, -0.0008, 0.00045))
    pad_jwl = _uv_jewel(translate_mesh(_slim_box(0.0018, 0.0005, 0.0005, 0.00008), 0.0, 0.0006, 0.00045))
    mesh_touch_pad = merge_meshes([pad_body, pad_red, pad_jwl])
    assert_ccw_outward(mesh_touch_pad, "car-jvc-kameleon/mesh_touch_pad")

    # Full-width hovering 256-color PICT display & edge-to-edge beveled smoked-borosilicate glass slab
    mesh_pict = offset_scale_uv(make_display_quad(0.136, 0.0236, 0.0), 0.984, 0.968, 0.008, 0.016)
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.171, 0.0456, 0.0))
    assert_ccw_outward(mesh_pict, "car-jvc-kameleon/mesh_pict")
    assert_ccw_outward(mesh_glass, "car-jvc-kameleon/mesh_glass")

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_touch_pad_cap", mesh_touch_pad, 1),
        GlbMeshSpec("mesh_pict_display", mesh_pict, 2),
        GlbMeshSpec("mesh_stealth_glass", mesh_glass, 3),
        GlbMeshSpec("mesh_accent_emitter", cap_seam, 0),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Accent_Emitter", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_PICT", 2, (0.0, 0.0006, 0.0114)),
        GlbNodeSpec("Glass_Kameleon_Slab", 3, (0.0, 0.0006, 0.0149)),
        *[GlbNodeSpec(name, 1, (tx, -0.0186, 0.0142)) for name, tx in TOUCH_PADS],
    ]

    verify_uv_and_tilt_hygiene(
        "car-jvc-kameleon",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_accent_emitter", cap_seam, True),
            ("pad_body", pad_body, False),
            ("pad_red", pad_red, True),
            ("pad_jwl", pad_jwl, True),
            ("mesh_stealth_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_pict, 0.0, 0.0006, 0.0114),
        pre_tilt_glass=translate_mesh(mesh_glass, 0.0, 0.0006, 0.0149),
    )
    _assert_no_collider_overlap(meshes, nodes, "car-jvc-kameleon")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"car-jvc-kameleon instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "car-jvc-kameleon.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] car-jvc-kameleon.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_car_jvc_kameleon()
