"""Forges `assets/models/car-sony-blackpanel.glb` — 2000 Sony CDX-M600 "Black Panel" Stealth Deck.

Iconic millennium Sony Mask / Black Panel industrial design: buttonless flush high-gloss
piano-obsidian glass front face accented by delicate mirror-chrome end-chamfers and a subtle
lower flip-down sub-keypad reveal lip with 8 miniature emerald/amber micro-switches.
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
    make_display_quad,
    merge_meshes,
    offset_scale_uv,
    remap_glass_safe_uv,
    remap_planar_uv_xy,
    translate_mesh,
)
from cad_lib.din_sculpt import (
    make_cd_slot_throat,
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
    return offset_scale_uv(_normalize_uv(m), 0.44, 0.30, 0.02, 0.53)


def _uv_dark_anodized(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.44, 0.30, 0.54, 0.53)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.08, 0.05, 0.02, 0.90)


def _uv_chrome(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.16, 0.90)


def _uv_amber_led(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.32, 0.90)


def _uv_obsidian_key(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.52, 0.90)


def _uv_gold_rca(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.05, 0.70, 0.90)


def _uv_rubber(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.08, 0.05, 0.86, 0.90)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0003) -> MeshData:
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


# 8 miniature micro-switches along flip-down sub-keypad reveal lip (min pitch 17.0 mm >> 11.6 mm)
SUB_KEYS = [
    ("Button_VolumeDown", -0.074, False),
    ("Button_VolumeUp", -0.056, False),
    ("Button_Surround", -0.034, True),
    ("Button_Dbfb", -0.017, False),
    ("Button_Memory_1", 0.000, True),
    ("Button_Memory_2", 0.017, True),
    ("Button_Memory_3", 0.034, True),
    ("Button_Flat", 0.056, False),
]


def _bake_m600_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    micro = _value_noise(uu, vv, 160, 160, 4111)
    brush = 0.55 * _value_noise(uu, vv, 14, 420, 4123) + 0.45 * _value_noise(uu, vv, 48, 420, 4125)

    # Pure high-gloss piano-obsidian glass front panel
    r = np.full_like(uu, 0.010)
    g = np.full_like(uu, 0.011)
    b = np.full_like(uu, 0.015)
    rough = np.full_like(uu, 0.055)
    metal = np.full_like(uu, 0.05)
    ao = np.full_like(uu, 0.98)

    # Bottom-left island: Brushed dark-galvanized 1-DIN steel sleeve
    is_galv = (uu < 0.48) & (vv >= 0.50) & (vv < 0.87)
    g_val = 0.145 + (brush - 0.5) * 0.032 + (micro - 0.5) * 0.014
    r = np.where(is_galv, g_val * 0.95, r)
    g = np.where(is_galv, g_val * 0.98, g)
    b = np.where(is_galv, g_val * 1.05, b)
    rough = np.where(is_galv, np.clip(0.32 + (brush - 0.5) * 0.10, 0.20, 0.46), rough)
    metal = np.where(is_galv, 0.90, metal)
    ao = np.where(is_galv, 0.88 + 0.12 * micro, ao)

    # Bottom-right island: Bead-blasted dark anodized structural frame & vent cavities
    is_dark = (uu >= 0.48) & (vv >= 0.50) & (vv < 0.87)
    dk_fbm = 0.55 * _value_noise(uu, vv, 24, 24, 4133) + 0.30 * _value_noise(uu, vv, 64, 64, 4139) + 0.15 * micro
    s_val = 0.032 + (dk_fbm - 0.5) * 0.012
    r = np.where(is_dark, s_val * 0.95, r)
    g = np.where(is_dark, s_val * 0.99, g)
    b = np.where(is_dark, s_val * 1.06, b)
    rough = np.where(is_dark, np.clip(0.56 + (dk_fbm - 0.5) * 0.12, 0.42, 0.72), rough)
    metal = np.where(is_dark, 0.45, metal)
    ao = np.where(is_dark, 0.86 + 0.14 * dk_fbm, ao)

    # Auxiliary swatch strip vv in [0.89..0.96]
    is_aux = vv >= 0.87
    r = np.where(is_aux, 0.08, r)
    g = np.where(is_aux, 0.09, g)
    b = np.where(is_aux, 0.11, b)
    rough = np.where(is_aux, 0.16, rough)
    metal = np.where(is_aux, 0.88, metal)
    ao = np.where(is_aux, 1.0, ao)

    # Emerald micro-LED jewel u in [0.00..0.12]
    in_jwl = is_aux & (uu < 0.12)
    r = np.where(in_jwl, 0.12, r)
    g = np.where(in_jwl, 1.00, g)
    b = np.where(in_jwl, 0.62, b)
    rough = np.where(in_jwl, 0.08, rough)
    metal = np.where(in_jwl, 0.05, metal)

    # Mirror chrome swatch u in [0.14..0.28]
    in_chr = is_aux & (uu >= 0.14) & (uu < 0.28)
    r = np.where(in_chr, 0.90, r)
    g = np.where(in_chr, 0.93, g)
    b = np.where(in_chr, 0.98, b)
    rough = np.where(in_chr, 0.10, rough)
    metal = np.where(in_chr, 0.98, metal)

    # Amber micro-LED swatch u in [0.30..0.44]
    in_amb = is_aux & (uu >= 0.30) & (uu < 0.44)
    r = np.where(in_amb, 1.00, r)
    g = np.where(in_amb, 0.56, g)
    b = np.where(in_amb, 0.12, b)
    rough = np.where(in_amb, 0.10, rough)
    metal = np.where(in_amb, 0.05, metal)

    # Satin-obsidian key body swatch u in [0.49..0.65]
    in_ok = is_aux & (uu >= 0.49) & (uu < 0.65)
    r = np.where(in_ok, 0.04, r)
    g = np.where(in_ok, 0.045, g)
    b = np.where(in_ok, 0.055, b)
    rough = np.where(in_ok, 0.18, rough)
    metal = np.where(in_ok, 0.45, metal)

    # Gold-plated RCA pre-out barrel swatch u in [0.68..0.82]
    in_gold = is_aux & (uu >= 0.68) & (uu < 0.82)
    r = np.where(in_gold, 0.86, r)
    g = np.where(in_gold, 0.68, g)
    b = np.where(in_gold, 0.30, b)
    rough = np.where(in_gold, 0.18, rough)
    metal = np.where(in_gold, 0.96, metal)

    # Matte elastomer isolation foot swatch u in [0.84..0.97]
    in_rub = is_aux & (uu >= 0.84) & (uu <= 0.97)
    r = np.where(in_rub, 0.024, r)
    g = np.where(in_rub, 0.026, g)
    b = np.where(in_rub, 0.030, b)
    rough = np.where(in_rub, 0.82, rough)
    metal = np.where(in_rub, 0.05, metal)

    h_all = np.where(is_galv, brush * 0.55 + micro * 0.25, np.where(is_dark, dk_fbm * 0.28, micro * 0.04))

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

    silver_under = (224, 232, 244, 28)
    f_hdr = _load_font(16)
    draw_centered("SONY   ·   CDX-M600   DSO · D-BASS", 0.0, 0.0178, f_hdr, silver_under)

    buf = io.BytesIO()
    img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.36)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_car_sony_blackpanel() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_m600_atlas(1024)
    disp_ar = _utility_png(0.005, 0.008, 0.014, 0.14, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.03, 0.05, 0.24, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_obsidian_piano", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_m600_chrome", atlas_ar, atlas_nm, (0.98, 0.99, 1.00, 1.0), 0.98, 0.12),
        GlbMaterialSpec("mat_display_vfd", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.16, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_stealth_glass", glass_ar, glass_nm, (0.01, 0.015, 0.022, 0.28), 0.0, 0.02, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # Exposed museum-grade louvered 1-DIN steel chassis, rear heatsink fins, gold RCAs, isolation feet & hex bolts
    din_parts = make_louvered_din_chassis(
        width=0.178,
        height=0.050,
        depth=0.148,
        z_front=0.0020,
        cy=0.0,
        uv_sleeve=_uv_galvanized,
        uv_trim=_uv_gold_rca,
        uv_dark=_uv_dark_anodized,
        uv_rubber=_uv_rubber,
        fin_count=14,
        rca_count=4,
        side_louvers=7,
        top_louvers=6,
        foot_height=0.0068,
        foot_radius=0.0085,
    )

    def _din_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -0.090, 0.090, -0.025, 0.025), 0.980, 0.464, 0.010, 0.012)

    # Sculpted multi-profile stealth piano-obsidian motorized flip-down fascia
    bezel_outer = _uv_dark_anodized(
        translate_mesh(
            make_chamfered_box(0.188, 0.058, 0.0085, top_front_chamfer=0.0020, bevel=0.0009, segments=2),
            0.0,
            0.0,
            0.0038,
        )
    )
    slab_back = _din_uv(
        translate_mesh(
            make_chamfered_box(0.180, 0.050, 0.010, top_front_chamfer=0.0014, bevel=0.0006, segments=2),
            0.0,
            0.0,
            0.0052,
        )
    )
    # Recessed motorized CD slot throat tucked cleanly above the stealth glass seam
    cd_slot = make_cd_slot_throat(
        width=0.124,
        height=0.0026,
        depth=0.0048,
        cx=0.0,
        cy=0.0268,
        cz=0.0068,
        uv_metal=_uv_dark_anodized,
        uv_dark=_uv_rubber,
    )
    # Motorized lower flip-down sub-keypad reveal lip + hinge knuckles & detachable latch seam
    sub_lip = _uv_obsidian_key(
        translate_mesh(
            make_chamfered_box(0.174, 0.0088, 0.0050, top_front_chamfer=0.0008, bevel=0.0004, segments=2),
            0.0,
            -0.0199,
            0.0126,
        )
    )
    hinge_l = _uv_chrome(translate_mesh(make_chamfered_box(0.0075, 0.0042, 0.0052, bevel=0.0005, segments=1), -0.086, -0.0242, 0.0098))
    hinge_r = _uv_chrome(translate_mesh(make_chamfered_box(0.0075, 0.0042, 0.0052, bevel=0.0005, segments=1), 0.086, -0.0242, 0.0098))
    latch_catch = _uv_dark_anodized(translate_mesh(_slim_box(0.016, 0.0024, 0.0022, 0.00025), 0.072, 0.0235, 0.0108))

    # Delicate mirror-chrome vertical end-chamfers & hairline rules
    chr_l = _uv_chrome(translate_mesh(make_chamfered_box(0.0028, 0.048, 0.0044, bevel=0.0004, segments=1), -0.0888, 0.0, 0.0128))
    chr_r = _uv_chrome(translate_mesh(make_chamfered_box(0.0028, 0.048, 0.0044, bevel=0.0004, segments=1), 0.0888, 0.0, 0.0128))
    chr_t = _uv_chrome(translate_mesh(_slim_box(0.174, 0.0012, 0.0024, 0.0002), 0.0, 0.0238, 0.0138))
    chr_seam = _uv_chrome(translate_mesh(_slim_box(0.174, 0.0009, 0.0018, 0.00015), 0.0, -0.0150, 0.0148))

    # 4 precision stainless hex corner fasteners on the outer trim collar
    corner_bolts = []
    for sx in (-0.0912, 0.0912):
        for sy in (-0.0238, 0.0238):
            corner_bolts.append(_uv_chrome(translate_mesh(make_hex_bolt(0.0016, 0.0012, segs=12), sx, sy, 0.0078)))

    mesh_chassis = merge_meshes([
        *din_parts,
        bezel_outer,
        slab_back,
        *cd_slot,
        sub_lip,
        hinge_l,
        hinge_r,
        latch_catch,
        chr_l,
        chr_r,
        chr_t,
        chr_seam,
        *corner_bolts,
    ])
    assert_ccw_outward(mesh_chassis, "car-sony-blackpanel/mesh_chassis")

    # Sculpted emerald-lit & amber-lit flip-down micro-switches (seg=2 chamfered caps)
    k_base_em = _uv_obsidian_key(make_chamfered_box(0.0040, 0.0026, 0.0026, top_front_chamfer=0.0004, bevel=0.0003, segments=2))
    k_led_em = _uv_jewel(translate_mesh(_slim_box(0.0022, 0.0007, 0.0008, 0.0001), 0.0, 0.0006, 0.0014))
    mesh_key_em = merge_meshes([k_base_em, k_led_em])
    assert_ccw_outward(mesh_key_em, "car-sony-blackpanel/mesh_key_emerald_cap")

    k_base_am = _uv_obsidian_key(make_chamfered_box(0.0040, 0.0026, 0.0026, top_front_chamfer=0.0004, bevel=0.0003, segments=2))
    k_led_am = _uv_amber_led(translate_mesh(_slim_box(0.0022, 0.0007, 0.0008, 0.0001), 0.0, 0.0006, 0.0014))
    mesh_key_am = merge_meshes([k_base_am, k_led_am])
    assert_ccw_outward(mesh_key_am, "car-sony-blackpanel/mesh_key_amber_cap")

    # Hovering 112 x 23 mm FL display + full-width 173 x 26 mm flush stealth black-glass pane aligned to y=+0.0010
    mesh_vfd = make_display_quad(0.112, 0.023, 0.0)
    assert_ccw_outward(mesh_vfd, "car-sony-blackpanel/mesh_vfd")
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.173, 0.026, 0.0))
    assert_ccw_outward(mesh_glass, "car-sony-blackpanel/mesh_glass")

    verify_uv_and_tilt_hygiene(
        "car-sony-blackpanel",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("k_base_em", k_base_em, False),
            ("k_led_em", k_led_em, True),
            ("k_base_am", k_base_am, False),
            ("k_led_am", k_led_am, True),
            ("mesh_stealth_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_vfd, 0.0, 0.0010, 0.0112),
        pre_tilt_glass=translate_mesh(mesh_glass, 0.0, 0.0010, 0.0138),
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_key_emerald_cap", mesh_key_em, 1),
        GlbMeshSpec("mesh_key_amber_cap", mesh_key_am, 1),
        GlbMeshSpec("mesh_fl_display", mesh_vfd, 2),
        GlbMeshSpec("mesh_stealth_glass", mesh_glass, 3),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_FL", 3, (0.0, 0.0010, 0.0112)),
        GlbNodeSpec("Glass_Front_Pane", 4, (0.0, 0.0010, 0.0138)),
        *[GlbNodeSpec(name, 1 if is_em else 2, (kx, -0.0200, 0.0166)) for name, kx, is_em in SUB_KEYS],
    ]

    _assert_no_collider_overlap(meshes, nodes, "car-sony-blackpanel")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"car-sony-blackpanel instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "car-sony-blackpanel.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] car-sony-blackpanel.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_car_sony_blackpanel()

