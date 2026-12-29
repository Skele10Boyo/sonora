"""Standalone CAD forge script for `nature-onyx-vein`.

Forges `assets/models/nature_onyx_vein.glb` (408 x 156 x 106 mm oiled-bronze monoblock):
- Luxury architectural brushed dark oiled-bronze monoblock enclosure with 45-deg mitered
  perimeter chamfers and 4 countersunk bronze corner hex screws.
- Flush polished mineral window (`Display_Onyx` + `Glass_Onyx`, `dot = 1.000000`, `axis_dot = 1.000000`).
- Lower fascia silkscreen: lower-left `PRECISION NOIR`, lower-right `24-BAND MINERAL SPECTRUM`,
  and 4 centered `56`-segment diamond-knurled brushed-bronze front rotary encoders:
  `Knob_Backlight`, `Knob_CrystalDepth`, `Knob_RubyInclusion`, `Knob_AgateMask`.
"""
from __future__ import annotations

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
    make_diamond_cut_knob,
    make_display_quad,
    make_lathe_solid,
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

TOTAL_W = 0.408
PANEL_H = 0.156
PANEL_HH = PANEL_H * 0.5
BODY_D = 0.106
BODY_Z_FRONT = 0.053
BODY_Z_BACK = BODY_Z_FRONT - BODY_D

SCR_W = 0.340
SCR_H = 0.088
SCR_CX = 0.0
SCR_CY = 0.017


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
    uv = m.uvs.copy().astype(np.float32)
    umin, umax = float(uv[:, 0].min()), float(uv[:, 0].max())
    vmin, vmax = float(uv[:, 1].min()), float(uv[:, 1].max())
    uv[:, 0] = (uv[:, 0] - umin) / max(umax - umin, 1e-6)
    uv[:, 1] = (uv[:, 1] - vmin) / max(vmax - vmin, 1e-6)
    return MeshData(m.positions.copy(), m.normals.copy(), m.tangents.copy(), uv, m.indices.copy())


def _uv_patch(m: MeshData, u0: float, u1: float, v0: float, v1: float) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), u1 - u0, v1 - v0, u0, v0)


def _uv_oiled_bronze(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.03, 0.34, 0.42, 0.80)


def _uv_cavity(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.37, 0.61, 0.42, 0.80)


def _uv_bright_bronze(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.64, 0.80, 0.42, 0.60)


def _uv_honey_trim(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.83, 0.97, 0.42, 0.60)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.64, 0.80, 0.63, 0.80)


def _uv_pip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.83, 0.97, 0.63, 0.80)


def _uv_amber_led(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.320, 0.410, 0.907, 0.943)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0004) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _assert_no_collider_overlap(meshes: list[GlbMeshSpec], nodes: list[GlbNodeSpec], label: str) -> None:
    prefixes = ("Knob_", "Switch_", "Dial_", "Button_", "Fader_", "Touch_")
    aabbs: list[tuple[str, np.ndarray, np.ndarray]] = []
    for n in nodes:
        if not n.name.startswith(prefixes):
            continue
        pos = meshes[n.mesh_index].mesh.positions * np.array(n.scale, dtype=np.float32)
        pos = pos + np.array(n.translation, dtype=np.float32)
        aabbs.append((n.name, pos.min(axis=0) - 0.0042, pos.max(axis=0) + 0.0042))
    for i in range(len(aabbs)):
        na, mina, maxa = aabbs[i]
        for j in range(i + 1, len(aabbs)):
            nb, minb, maxb = aabbs[j]
            if np.all(mina < maxb) and np.all(maxa > minb):
                raise ValueError(f"{label}: 3D collider AABB overlap (4.2mm pad) between {na} and {nb}")


def _bake_onyx_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    micro = _value_noise(uu, vv, 175, 175, 22401)
    brush = 0.72 * _value_noise(uu, vv, 5, 340, 22409) + 0.28 * _value_noise(uu, vv, 24, 210, 22417)

    # Brushed dark oiled-bronze monoblock enclosure
    r = np.full_like(uu, 0.165) + (brush - 0.5) * 0.028
    g = np.full_like(uu, 0.125) + (brush - 0.5) * 0.022
    b = np.full_like(uu, 0.088) + (brush - 0.5) * 0.016
    rough = np.clip(0.30 + (brush - 0.5) * 0.06, 0.22, 0.38)
    metal = np.full_like(uu, 0.90)
    ao = 0.94 + 0.06 * micro
    h_field = brush * 0.20 + micro * 0.08

    # Inner dark smoky bezel recess [0.36..0.62] x [0.40..0.82]
    in_cav = (uu >= 0.36) & (uu <= 0.62) & (vv >= 0.40) & (vv <= 0.82)
    r = np.where(in_cav, 0.036 + (micro - 0.5) * 0.008, r)
    g = np.where(in_cav, 0.029 + (micro - 0.5) * 0.007, g)
    b = np.where(in_cav, 0.024 + (micro - 0.5) * 0.006, b)
    rough = np.where(in_cav, 0.48, rough)
    metal = np.where(in_cav, 0.35, metal)

    # Brushed satin-bronze rotary encoders & corner screws [0.63..0.81] x [0.40..0.61]
    in_bz = (uu >= 0.63) & (uu <= 0.81) & (vv >= 0.40) & (vv <= 0.61)
    r = np.where(in_bz, 0.58 + (brush - 0.5) * 0.05, r)
    g = np.where(in_bz, 0.42 + (brush - 0.5) * 0.04, g)
    b = np.where(in_bz, 0.25 + (brush - 0.5) * 0.025, b)
    rough = np.where(in_bz, 0.23, rough)
    metal = np.where(in_bz, 0.96, metal)

    # Honey-gold chamfer trim [0.82..0.98] x [0.40..0.61]
    in_hg = (uu >= 0.82) & (uu <= 0.98) & (vv >= 0.40) & (vv <= 0.61)
    r = np.where(in_hg, 0.86 + (brush - 0.5) * 0.04, r)
    g = np.where(in_hg, 0.64 + (brush - 0.5) * 0.035, g)
    b = np.where(in_hg, 0.30 + (brush - 0.5) * 0.02, b)
    rough = np.where(in_hg, 0.18, rough)
    metal = np.where(in_hg, 0.97, metal)

    # Elastomer feet [0.63..0.81] x [0.62..0.82]
    in_rub = (uu >= 0.63) & (uu <= 0.81) & (vv >= 0.62) & (vv <= 0.82)
    r = np.where(in_rub, 0.024 + (micro - 0.5) * 0.005, r)
    g = np.where(in_rub, 0.022 + (micro - 0.5) * 0.005, g)
    b = np.where(in_rub, 0.020 + (micro - 0.5) * 0.005, b)
    rough = np.where(in_rub, 0.90, rough)
    metal = np.where(in_rub, 0.02, metal)

    # Honey-amber indicator pip [0.82..0.98] x [0.62..0.82]
    in_pip = (uu >= 0.82) & (uu <= 0.98) & (vv >= 0.62) & (vv <= 0.82)
    r = np.where(in_pip, 1.00, r)
    g = np.where(in_pip, 0.78, g)
    b = np.where(in_pip, 0.34, b)
    rough = np.where(in_pip, 0.20, rough)
    metal = np.where(in_pip, 0.16, metal)

    # Lower silkscreen legend plate (380 x 34 mm at y = -0.056)
    strip_w_m = 0.380
    strip_h_m = 0.034
    iso_w = int(round(0.94 * size))
    iso_h = max(36, int(round((iso_w / strip_w_m) * strip_h_m)))
    leg = Image.new("RGBA", (iso_w, iso_h), (34, 26, 19, 255))
    draw = ImageDraw.Draw(leg)
    f_title = _load_font(11)
    f_sub = _load_font(9)
    f_lbl = _load_font(8)

    def dtxt(txt: str, wx: float, wy: float, font, fill) -> None:
        bb = font.getbbox(txt)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        px = ((wx + strip_w_m * 0.5) / strip_w_m) * iso_w - tw * 0.5 - bb[0]
        py = ((strip_h_m * 0.5 - (wy - (-0.056))) / strip_h_m) * iso_h - th * 0.5 - bb[1]
        draw.text((px, py), txt, fill=fill, font=font)

    dtxt("PRECISION NOIR", -0.134, -0.056, f_title, (240, 224, 198, 255))
    dtxt("24-BAND MINERAL SPECTRUM", 0.134, -0.056, f_sub, (226, 180, 108, 255))
    for lbl, cx in [("LIGHT", -0.063), ("DEPTH", -0.021), ("RUBY", 0.021), ("AGATE", 0.063)]:
        dtxt(lbl, cx, -0.0436, f_lbl, (236, 224, 200, 255))

    leg_np = np.array(leg, dtype=np.float32) / 255.0
    x0_i, y0_i = int(round(0.03 * size)), int(round(0.06 * size))
    r[y0_i:y0_i + iso_h, x0_i:x0_i + iso_w] = leg_np[..., 0]
    g[y0_i:y0_i + iso_h, x0_i:x0_i + iso_w] = leg_np[..., 1]
    b[y0_i:y0_i + iso_h, x0_i:x0_i + iso_w] = leg_np[..., 2]
    metal[y0_i:y0_i + iso_h, x0_i:x0_i + iso_w] = 0.45
    rough[y0_i:y0_i + iso_h, x0_i:x0_i + iso_w] = 0.36

    # Reserved honey-amber status jewel [0.31..0.42] x [0.90..0.95]
    in_led = (uu >= 0.31) & (uu <= 0.42) & (vv >= 0.90) & (vv <= 0.95)
    r = np.where(in_led, 1.00, r)
    g = np.where(in_led, 0.72, g)
    b = np.where(in_led, 0.24, b)
    metal = np.where(in_led, 0.02, metal)
    rough = np.where(in_led, 0.14, rough)

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    nx, ny = _height_to_normal_rg(h_field, 0.40)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def forge_nature_onyx_vein() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_onyx_atlas(1024)
    disp_ar = _utility_png(0.014, 0.011, 0.008, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.96, 0.90, 0.80, 0.06, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_onyx_chassis", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_onyx_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.05, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_onyx_ar_glass", glass_ar, glass_nm, (0.96, 0.90, 0.82, 0.06), 0.0, 0.018, (0.0, 0.0, 0.0), "BLEND"),
    ]

    feet = [
        _uv_rubber(
            translate_mesh(
                make_chamfered_box(0.036, 0.008, 0.030, 0.001, 0.0008, segments=1),
                sx * 0.160, -PANEL_HH - 0.004, fz,
            )
        )
        for sx in (-1.0, 1.0)
        for fz in (-0.032, 0.028)
    ]

    # Luxury brushed dark oiled-bronze monoblock enclosure with crisp 45-deg perimeter chamfers
    body = _uv_oiled_bronze(
        translate_mesh(
            make_chamfered_box(TOTAL_W, PANEL_H, BODY_D, 0.008, 0.0045, segments=2),
            0.0, 0.0, BODY_Z_FRONT - BODY_D * 0.5,
        )
    )
    bezel = _uv_honey_trim(
        make_recessed_bezel_rim(
            SCR_W, SCR_H, rim_w=0.0048, depth=0.0070,
            cx=SCR_CX, cy=SCR_CY, cz=BODY_Z_FRONT + 0.0012, chamfer=0.0014,
        )
    )
    cavity_lip = _uv_cavity(
        make_recessed_bezel_rim(
            SCR_W - 0.001, SCR_H - 0.001, rim_w=0.0022, depth=0.006,
            cx=SCR_CX, cy=SCR_CY, cz=BODY_Z_FRONT + 0.0018, chamfer=0.0005,
        )
    )
    # 4 countersunk bronze corner hex screws
    hex_prof = [(0.0, 0.0), (0.0, 0.0034), (0.0022, 0.0034), (0.0026, 0.0024), (0.0026, 0.0)]
    screws = [
        _uv_bright_bronze(
            translate_mesh(make_lathe_solid(hex_prof, radial_segs=6), sx * 0.188, sy * 0.064, BODY_Z_FRONT + 0.0002)
        )
        for sx in (-1.0, 1.0)
        for sy in (-1.0, 1.0)
    ]
    # Rear cooling spine
    rear_ribs = [
        _uv_oiled_bronze(translate_mesh(_slim_box(0.005, PANEL_H - 0.032, 0.014, 0.0005), -0.140 + i * 0.040, 0.0, BODY_Z_BACK - 0.006))
        for i in range(8)
    ]

    # Lower silkscreen legend plate
    apron_v_span = (0.94 * 1024 / 0.380) * 0.034 / 1024.0
    apron = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.380, 0.034, 0.0018, 0.0003), 0.0, -0.056, BODY_Z_FRONT + 0.0008),
            -0.190, 0.190, -0.073, -0.039,
        ),
        0.94, apron_v_span, 0.03, 0.06,
    )

    mesh_chassis = merge_meshes([*feet, body, bezel, cavity_lip, *screws, *rear_ribs, apron])

    # Flush polished mineral window: Display_Onyx + Glass_Onyx (dot = 1.000000)
    pre_screen = translate_mesh(make_display_quad(SCR_W, SCR_H, BODY_Z_FRONT + 0.0014), SCR_CX, SCR_CY, 0.0)
    pre_glass = translate_mesh(
        remap_glass_safe_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, BODY_Z_FRONT + 0.0046)),
        SCR_CX, SCR_CY, 0.0,
    )

    mesh_emitter = _uv_amber_led(
        translate_mesh(_slim_box(0.009, 0.0022, 0.0016, 0.0002), -0.180, -0.066, BODY_Z_FRONT + 0.0022)
    )

    # 4 centered brushed-bronze 56-segment diamond-knurled front rotary encoders
    mesh_knob = merge_meshes([
        _uv_bright_bronze(make_diamond_cut_knob(radius=0.0094, depth=0.0150, radial_segs=56, chamfer=0.00055, knurl_amp=0.00032)),
        _uv_pip(translate_mesh(_slim_box(0.0015, 0.0046, 0.0011, 0.00014), 0.0, 0.0038, 0.0077)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("knob", mesh_knob),
        ("emitter", mesh_emitter),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"nature-onyx-vein/{nm}")

    verify_uv_and_tilt_hygiene(
        "nature-onyx-vein",
        [
            ("mesh_onyx_chassis", mesh_chassis, False),
            ("mesh_onyx_knob", mesh_knob, False),
            ("mesh_onyx_emitter", mesh_emitter, True),
            ("mesh_onyx_glass", pre_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_onyx_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_onyx_knob", mesh_knob, 0),
        GlbMeshSpec("mesh_onyx_emitter", mesh_emitter, 0),
        GlbMeshSpec("mesh_onyx_display", pre_screen, 1),
        GlbMeshSpec("mesh_onyx_glass", pre_glass, 2),
    ]

    ctrl_z = BODY_Z_FRONT + 0.0090
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Onyx_Emitter", 2, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Onyx", 3, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Onyx", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_Backlight", 1, (-0.063, -0.058, ctrl_z)),
        GlbNodeSpec("Knob_CrystalDepth", 1, (-0.021, -0.058, ctrl_z)),
        GlbNodeSpec("Knob_RubyInclusion", 1, (0.021, -0.058, ctrl_z)),
        GlbNodeSpec("Knob_AgateMask", 1, (0.063, -0.058, ctrl_z)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "nature-onyx-vein")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"nature-onyx-vein instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "nature_onyx_vein.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] nature_onyx_vein.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_nature_onyx_vein()
