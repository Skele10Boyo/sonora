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
    make_chamfered_box,
    make_display_quad,
    merge_meshes,
    offset_scale_uv,
    remap_planar_uv_xy,
    translate_mesh,
)
from cad_lib import (
    remap_glass_safe_uv,
    verify_uv_and_tilt_hygiene,
)
from cad_lib.din_sculpt import (
    make_cd_slot_throat,
    make_hex_bolt,
    make_louvered_din_chassis,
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


def _uv_galvanized(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.43, 0.31, 0.025, 0.53)


def _uv_dark_anodized(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.43, 0.31, 0.535, 0.53)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.075, 0.04, 0.02, 0.905)


def _uv_crimson_led(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.325, 0.905)


def _uv_titanium(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.505, 0.905)


def _uv_gold_rca(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.08, 0.04, 0.665, 0.905)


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
    brush_h = 0.55 * _value_noise(uu, vv, 14, 420, 7031) + 0.45 * _value_noise(uu, vv, 44, 420, 7033)

    # Pure deep smoked-obsidian stealth interior slab
    r = np.full_like(uu, 0.012) + (micro - 0.5) * 0.004
    g = np.full_like(uu, 0.013) + (micro - 0.5) * 0.004
    b = np.full_like(uu, 0.016) + (micro - 0.5) * 0.005
    rough = np.full_like(uu, 0.14)
    metal = np.full_like(uu, 0.35)
    ao = np.full_like(uu, 0.96)

    # Bottom-left island: Brushed galvanized 1-DIN steel sleeve
    is_galv = (uu >= 0.012) & (uu <= 0.475) & (vv >= 0.515) & (vv <= 0.865)
    gv = 0.155 + (brush_h - 0.5) * 0.032 + (micro - 0.5) * 0.014
    r = np.where(is_galv, gv * 0.96, r)
    g = np.where(is_galv, gv * 0.98, g)
    b = np.where(is_galv, gv * 1.05, b)
    rough = np.where(is_galv, np.clip(0.30 + (brush_h - 0.5) * 0.10, 0.20, 0.44), rough)
    metal = np.where(is_galv, 0.92, metal)
    ao = np.where(is_galv, 0.88 + 0.12 * micro, ao)

    # Bottom-right island: Dark bead-blasted anodized bezel & vent cavity
    is_dark = (uu >= 0.515) & (uu <= 0.985) & (vv >= 0.515) & (vv <= 0.865)
    dk_fbm = 0.55 * _value_noise(uu, vv, 24, 24, 7057) + 0.30 * _value_noise(uu, vv, 64, 64, 7069) + 0.15 * micro
    sv = 0.032 + (dk_fbm - 0.5) * 0.012
    r = np.where(is_dark, sv * 0.95, r)
    g = np.where(is_dark, sv * 0.98, g)
    b = np.where(is_dark, sv * 1.06, b)
    rough = np.where(is_dark, np.clip(0.56 + (dk_fbm - 0.5) * 0.10, 0.42, 0.72), rough)
    metal = np.where(is_dark, 0.44, metal)
    ao = np.where(is_dark, 0.88 + 0.12 * dk_fbm, ao)

    # Auxiliary swatches strictly inside vv in [0.895..0.955] (>= 8px UV wrap gutter)
    is_aux = (vv >= 0.895) & (vv <= 0.955)
    r = np.where(is_aux, 0.05, r)
    g = np.where(is_aux, 0.05, g)
    b = np.where(is_aux, 0.06, b)
    rough = np.where(is_aux, 0.24, rough)
    metal = np.where(is_aux, 0.78, metal)
    ao = np.where(is_aux, 1.0, ao)

    in_jwl = is_aux & (uu >= 0.012) & (uu < 0.115)
    r = np.where(in_jwl, 1.00, r)
    g = np.where(in_jwl, 0.14, g)
    b = np.where(in_jwl, 0.22, b)
    rough = np.where(in_jwl, 0.08, rough)
    metal = np.where(in_jwl, 0.04, metal)

    in_red = is_aux & (uu >= 0.305) & (uu < 0.435)
    r = np.where(in_red, 1.00, r)
    g = np.where(in_red, 0.118, g)
    b = np.where(in_red, 0.220, b)
    rough = np.where(in_red, 0.08, rough)
    metal = np.where(in_red, 0.04, metal)

    in_ti = is_aux & (uu >= 0.490) & (uu < 0.610)
    tv = 0.56 + (brush_v - 0.5) * 0.10
    r = np.where(in_ti, tv * 0.98, r)
    g = np.where(in_ti, tv * 1.00, g)
    b = np.where(in_ti, tv * 1.05, b)
    rough = np.where(in_ti, 0.20, rough)
    metal = np.where(in_ti, 0.96, metal)

    # Gold-plated RCA pre-out brass swatch u in [0.650..0.770]
    in_gold = is_aux & (uu >= 0.650) & (uu < 0.770)
    r = np.where(in_gold, 0.86, r)
    g = np.where(in_gold, 0.68, g)
    b = np.where(in_gold, 0.30, b)
    rough = np.where(in_gold, 0.18, rough)
    metal = np.where(in_gold, 0.96, metal)

    # Deep matte obsidian / elastomer foot swatch u in [0.810..0.955]
    in_obs = is_aux & (uu >= 0.810) & (uu <= 0.955)
    r = np.where(in_obs, 0.018, r)
    g = np.where(in_obs, 0.020, g)
    b = np.where(in_obs, 0.024, b)
    rough = np.where(in_obs, 0.84, rough)
    metal = np.where(in_obs, 0.06, metal)

    h_all = np.where(is_galv, brush_h * 0.60, np.where(is_dark, dk_fbm * 0.28, np.where(in_ti, brush_v * 0.5, micro * 0.05)))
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

    # Exposed museum-grade louvered 1-DIN galvanized steel sleeve, rear heatsink fins, gold RCAs, feet & hex bolts
    din_parts = make_louvered_din_chassis(
        width=0.178,
        height=0.050,
        depth=0.148,
        z_front=0.0020,
        cy=0.0,
        uv_sleeve=_uv_galvanized,
        uv_trim=_uv_gold_rca,
        uv_dark=_uv_dark_anodized,
        uv_rubber=_uv_obsidian,
        fin_count=14,
        rca_count=4,
        side_louvers=7,
        top_louvers=6,
        foot_height=0.0068,
        foot_radius=0.0085,
    )

    def _din_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -0.090, 0.090, -0.025, 0.025), 0.976, 0.464, 0.012, 0.012)

    # Outer stepped stealth collar & detachable faceplate latch seam
    monolith_collar = _uv_dark_anodized(
        translate_mesh(
            make_chamfered_box(0.188, 0.058, 0.0086, top_front_chamfer=0.0022, bevel=0.0009, segments=2),
            0.0,
            0.0,
            0.0038,
        )
    )
    slab_back = _din_uv(
        translate_mesh(
            make_chamfered_box(0.180, 0.050, 0.010, top_front_chamfer=0.0012, bevel=0.0005, segments=2),
            0.0,
            0.0,
            0.0052,
        )
    )
    # Recessed motorized CD slot throat behind sliding upper stealth lip
    cd_slot = make_cd_slot_throat(
        width=0.126,
        height=0.0026,
        depth=0.0048,
        cx=0.0,
        cy=0.0268,
        cz=0.0068,
        uv_metal=_uv_dark_anodized,
        uv_dark=_uv_obsidian,
    )

    # Multi-stepped diamond-chamfered brushed titanium monolith rails
    rail_l = _uv_titanium(translate_mesh(make_chamfered_box(0.0044, 0.050, 0.0054, top_front_chamfer=0.0009, bevel=0.0004, segments=2), -0.0878, 0.0, 0.0126))
    rail_r = _uv_titanium(translate_mesh(make_chamfered_box(0.0044, 0.050, 0.0054, top_front_chamfer=0.0009, bevel=0.0004, segments=2), 0.0878, 0.0, 0.0126))
    lip_t = _uv_titanium(translate_mesh(make_chamfered_box(0.1716, 0.0018, 0.0044, top_front_chamfer=0.0004, bevel=0.0003, segments=1), 0.0, 0.0241, 0.0125))
    lip_b = _uv_titanium(translate_mesh(make_chamfered_box(0.1716, 0.0018, 0.0044, top_front_chamfer=0.0004, bevel=0.0003, segments=1), 0.0, -0.0241, 0.0125))

    # Recessed lower motorized T-bar control strip housing & detachable release latch seam
    tbar_frame = _uv_titanium(translate_mesh(make_chamfered_box(0.169, 0.0014, 0.0016, bevel=0.0002, segments=1), 0.0, -0.0148, 0.0132))
    tbar_center = _uv_dark_anodized(translate_mesh(make_chamfered_box(0.168, 0.0068, 0.0012, bevel=0.0002, segments=1), 0.0, -0.0186, 0.0128))
    latch_l = _uv_obsidian(translate_mesh(_slim_box(0.012, 0.0022, 0.0020, 0.0002), -0.072, -0.0248, 0.0096))
    latch_r = _uv_obsidian(translate_mesh(_slim_box(0.012, 0.0022, 0.0020, 0.0002), 0.072, -0.0248, 0.0096))

    # 4 precision stainless hex/Torx fasteners on outer trim collar
    corner_bolts = []
    for sx in (-0.0912, 0.0912):
        for sy in (-0.0238, 0.0238):
            corner_bolts.append(_uv_titanium(translate_mesh(make_hex_bolt(0.0016, 0.0012, segs=12), sx, sy, 0.0078)))

    # Flush hairline crimson accent divider above capacitive touch strip
    cap_seam = _uv_crimson_led(translate_mesh(_slim_box(0.168, 0.0007, 0.0009, 0.0001), 0.0, -0.0138, 0.0142))

    mesh_chassis = merge_meshes([
        *din_parts,
        monolith_collar,
        slab_back,
        *cd_slot,
        rail_l,
        rail_r,
        lip_t,
        lip_b,
        tbar_frame,
        tbar_center,
        latch_l,
        latch_r,
        *corner_bolts,
    ])
    assert_ccw_outward(cap_seam, "car-jvc-kameleon/mesh_accent_emitter")
    assert_ccw_outward(mesh_chassis, "car-jvc-kameleon/mesh_chassis")

    # Flush sculpted crimson-illuminated capacitive touch sensor pad (5.2 x 2.8 mm, seg=2)
    pad_body = _uv_obsidian(make_chamfered_box(0.0052, 0.0028, 0.0010, top_front_chamfer=0.0002, bevel=0.00014, segments=2))
    pad_red = _uv_crimson_led(translate_mesh(_slim_box(0.0038, 0.0006, 0.0005, 0.00008), 0.0, -0.0008, 0.0005))
    pad_jwl = _uv_jewel(translate_mesh(_slim_box(0.0018, 0.0005, 0.0005, 0.00008), 0.0, 0.0006, 0.0005))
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

