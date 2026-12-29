"""Standalone CAD forge script for `kinetic-flipdot-rta` — AlfaZeta Bistable 24k Gold & Vermilion Flip-Dot Console.

Forges `assets/models/kinetic_flipdot_rta.glb` (424 x 150 x 116 mm bead-blasted charcoal shadow-box):
- Heavy matte bead-blasted charcoal aluminum architectural frame with 18 mm deep recessed shadow-box bezel.
- Hidden upper inner-bezel warm-white (3400K) grazing LED light bar geometry (`mesh_flipdot_emitter`).
- Anti-reflective sapphire front window (`Glass_Matrix` / `Display_Matrix`, exact 3:1, dot > 0.999).
- Machined right-hand brushed titanium control column with 4 56-segment diamond-cut knurled knobs:
  `Knob_Gain`, `Knob_Decay`, `Knob_PeakHold`, `Knob_Range`.
- Zero baked bench slabs so Wave 18A procedural studio plinths carry the stage.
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

PANEL_W = 0.424
PANEL_H = 0.150
PANEL_HW = PANEL_W * 0.5
PANEL_HH = PANEL_H * 0.5
BODY_D = 0.116
BODY_Z_FRONT = 0.056

SCR_W = 0.276
SCR_H = 0.092
SCR_CX = -0.046
SCR_CY = 0.002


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


# ALL non-emissive UVs strictly inside v <= 0.84
def _uv_charcoal(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.03, 0.39, 0.44, 0.82)


def _uv_titanium(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.42, 0.68, 0.44, 0.82)


def _uv_recess_matte(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.71, 0.84, 0.44, 0.62)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.71, 0.84, 0.65, 0.82)


def _uv_pip_gold(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.86, 0.97, 0.44, 0.62)


def _uv_pip_vermilion(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.86, 0.97, 0.65, 0.82)


# Grazing warm-white LED light bar diffuser strictly inside amber_led [0.31..0.42] x [0.905..0.945]
def _uv_graze_led(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.320, 0.410, 0.907, 0.943)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0005) -> MeshData:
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


def _bake_flipdot_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    bead = 0.58 * _value_noise(uu, vv, 200, 200, 20201) + 0.42 * _value_noise(uu, vv, 95, 95, 20203)
    brush_v = 0.65 * _value_noise(uu, vv, 240, 14, 20207) + 0.35 * _value_noise(uu, vv, 140, 40, 20211)
    micro = _value_noise(uu, vv, 160, 160, 20219)

    # Bead-blasted charcoal aluminum architectural frame
    r = np.full_like(uu, 0.125) + (bead - 0.5) * 0.022
    g = np.full_like(uu, 0.128) + (bead - 0.5) * 0.022
    b = np.full_like(uu, 0.134) + (bead - 0.5) * 0.024
    rough = np.clip(0.56 + (bead - 0.5) * 0.08, 0.46, 0.66)
    metal = np.full_like(uu, 0.72)
    ao = 0.94 + 0.06 * micro
    h_field = bead * 0.45

    # Brushed right-hand titanium control column [0.41..0.69] x [0.42..0.84]
    in_ti = (uu >= 0.41) & (uu <= 0.69) & (vv >= 0.42) & (vv <= 0.84)
    r = np.where(in_ti, 0.56 + (brush_v - 0.5) * 0.055, r)
    g = np.where(in_ti, 0.57 + (brush_v - 0.5) * 0.055, g)
    b = np.where(in_ti, 0.58 + (brush_v - 0.5) * 0.055, b)
    rough = np.where(in_ti, np.clip(0.28 + (brush_v - 0.5) * 0.05, 0.21, 0.35), rough)
    metal = np.where(in_ti, 0.93, metal)
    h_field = np.where(in_ti, brush_v * 0.48, h_field)

    # Ultra-matte inner shadow-box reveal walls [0.70..0.85] x [0.42..0.63]
    in_rec = (uu >= 0.70) & (uu <= 0.85) & (vv >= 0.42) & (vv <= 0.63)
    r = np.where(in_rec, 0.032 + (micro - 0.5) * 0.008, r)
    g = np.where(in_rec, 0.032 + (micro - 0.5) * 0.008, g)
    b = np.where(in_rec, 0.035 + (micro - 0.5) * 0.008, b)
    rough = np.where(in_rec, 0.86, rough)
    metal = np.where(in_rec, 0.12, metal)

    # Elastomer feet [0.70..0.85] x [0.64..0.84]
    in_rub = (uu >= 0.70) & (uu <= 0.85) & (vv >= 0.64) & (vv <= 0.84)
    r = np.where(in_rub, 0.025, r)
    g = np.where(in_rub, 0.025, g)
    b = np.where(in_rub, 0.028, b)
    rough = np.where(in_rub, 0.90, rough)
    metal = np.where(in_rub, 0.02, metal)

    # 24k Gold knob pointer pip [0.86..0.98] x [0.42..0.63]
    in_gold = (uu >= 0.86) & (uu <= 0.98) & (vv >= 0.42) & (vv <= 0.63)
    r = np.where(in_gold, 0.96, r)
    g = np.where(in_gold, 0.76, g)
    b = np.where(in_gold, 0.30, b)
    rough = np.where(in_gold, 0.18, rough)
    metal = np.where(in_gold, 0.98, metal)

    # Warm Vermilion anodized accent pip [0.86..0.98] x [0.64..0.84]
    in_verm = (uu >= 0.86) & (uu <= 0.98) & (vv >= 0.64) & (vv <= 0.84)
    r = np.where(in_verm, 1.00, r)
    g = np.where(in_verm, 0.34, g)
    b = np.where(in_verm, 0.22, b)
    rough = np.where(in_verm, 0.28, rough)
    metal = np.where(in_verm, 0.65, metal)

    # Right-hand titanium control column engraved legend plate [0.05..0.30] x [0.035..0.365]
    col_w_m, col_h_m = 0.094, 0.122
    col_u_span = 0.25
    cw_px = int(round(col_u_span * size))
    ch_px = max(32, int(round((cw_px / col_w_m) * col_h_m)))
    x0_i, y0_i = int(round(0.05 * size)), int(round(0.035 * size))
    x1_i, y1_i = x0_i + cw_px, y0_i + ch_px
    if y1_i > int(0.415 * size) or x1_i > int(0.96 * size):
        raise ValueError(f"kinetic-flipdot-rta: legend plate [{x0_i}:{x1_i}, {y0_i}:{y1_i}] overflows atlas band")

    c_img = Image.new("RGBA", (cw_px, ch_px), (156, 159, 164, 255))
    cdraw = ImageDraw.Draw(c_img)
    f_hdr = _load_font(15)
    f_lbl = _load_font(11)

    def dcol(txt: str, wx: float, wy: float, font, fill) -> None:
        bb = font.getbbox(txt)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        px = ((wx - 0.156 + col_w_m * 0.5) / col_w_m) * cw_px - tw * 0.5 - bb[0]
        py = ((col_h_m * 0.5 - wy) / col_h_m) * ch_px - th * 0.5 - bb[1]
        cdraw.text((px, py), txt, fill=fill, font=font)

    # Subtle hairline border and header rule on brushed titanium plate
    cdraw.rectangle([4, 4, cw_px - 5, ch_px - 5], outline=(98, 100, 104, 255), width=1)
    cdraw.line([(20, 44), (cw_px - 20, 44)], fill=(66, 68, 72, 255), width=1)
    dcol("ALFAZETA", 0.156, 0.051, f_hdr, (20, 21, 24, 255))
    for lbl, kx, ky in [
        ("GAIN", 0.133, 0.0365),
        ("DECAY", 0.179, 0.0365),
        ("PEAK HOLD", 0.133, -0.0115),
        ("RANGE", 0.179, -0.0115),
    ]:
        dcol(lbl, kx, ky, f_lbl, (18, 19, 22, 255))
    dcol("48x20 BISTABLE", 0.156, -0.052, f_lbl, (192, 48, 28, 255))

    c_np = np.array(c_img, dtype=np.float32) / 255.0
    local_bv = brush_v[y0_i:y1_i, x0_i:x1_i]
    r[y0_i:y1_i, x0_i:x1_i] = np.clip(c_np[..., 0] + (local_bv - 0.5) * 0.055, 0.0, 1.0)
    g[y0_i:y1_i, x0_i:x1_i] = np.clip(c_np[..., 1] + (local_bv - 0.5) * 0.055, 0.0, 1.0)
    b[y0_i:y1_i, x0_i:x1_i] = np.clip(c_np[..., 2] + (local_bv - 0.5) * 0.055, 0.0, 1.0)
    metal[y0_i:y1_i, x0_i:x1_i] = 0.88
    rough[y0_i:y1_i, x0_i:x1_i] = np.clip(0.28 + (local_bv - 0.5) * 0.05, 0.21, 0.36)
    h_field[y0_i:y1_i, x0_i:x1_i] = local_bv * 0.22

    # Warm-white 3400K grazing LED bar strictly in amber_led patch [0.31..0.42] x [0.90..0.95]
    in_led = (uu >= 0.31) & (uu <= 0.42) & (vv >= 0.90) & (vv <= 0.95)
    r = np.where(in_led, 1.00, r)
    g = np.where(in_led, 0.86, g)
    b = np.where(in_led, 0.64, b)
    metal = np.where(in_led, 0.02, metal)
    rough = np.where(in_led, 0.18, rough)

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    nx, ny = _height_to_normal_rg(h_field, 0.46)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def forge_kinetic_flipdot_rta() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_flipdot_atlas(1024)
    disp_ar = _utility_png(0.02, 0.02, 0.022, 0.45, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.86, 0.88, 0.92, 0.06, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_flipdot_chassis", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_flipdot_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.40, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_flipdot_ar_glass", glass_ar, glass_nm, (0.90, 0.92, 0.96, 0.06), 0.0, 0.02, (0.0, 0.0, 0.0), "BLEND"),
    ]

    feet = [
        _uv_rubber(
            translate_mesh(
                make_chamfered_box(0.036, 0.008, 0.030, 0.001, 0.0008, segments=1),
                sx * 0.165, -PANEL_HH - 0.004, fz,
            )
        )
        for sx in (-1.0, 1.0)
        for fz in (-0.035, 0.028)
    ]

    # Rear solid enclosure seated behind the 18 mm deep shadow-box recess (front face at z = 0.038 m)
    rear_cab = _uv_charcoal(
        translate_mesh(
            make_beveled_box(PANEL_W, PANEL_H, BODY_D - 0.018, 0.0024, segments=2),
            0.0, 0.0, BODY_Z_FRONT - 0.018 - (BODY_D - 0.018) * 0.5,
        )
    )

    bx0, bx1 = SCR_CX - SCR_W * 0.5, SCR_CX + SCR_W * 0.5
    by0, by1 = SCR_CY - SCR_H * 0.5, SCR_CY + SCR_H * 0.5

    # Architectural 18 mm deep shadow-box perimeter walls (full-height side pillars eliminate corner seam slits)
    wall_d = 0.018
    wall_z = BODY_Z_FRONT - wall_d * 0.5
    walls = [
        # Left full-height frame pillar
        _uv_charcoal(translate_mesh(make_chamfered_box(bx0 + PANEL_HW, PANEL_H, wall_d, 0.0014, 0.0008, segments=2), 0.5 * (-PANEL_HW + bx0), 0.0, wall_z)),
        # Right full-height bridge backing behind titanium control column
        _uv_charcoal(translate_mesh(make_chamfered_box(PANEL_HW - bx1, PANEL_H, wall_d, 0.0014, 0.0008, segments=2), 0.5 * (bx1 + PANEL_HW), 0.0, wall_z)),
        # Top overhang beam tucked cleanly between left/right pillars (hides upper inner-bezel 3400K grazing LED bar)
        _uv_charcoal(translate_mesh(make_chamfered_box(SCR_W, PANEL_HH - by1, wall_d, 0.0014, 0.0006, segments=2), SCR_CX, 0.5 * (PANEL_HH + by1), wall_z)),
        # Bottom heavy frame beam tucked cleanly between left/right pillars
        _uv_charcoal(translate_mesh(make_chamfered_box(SCR_W, by0 + PANEL_HH, wall_d, 0.0014, 0.0006, segments=2), SCR_CX, 0.5 * (by0 - PANEL_HH), wall_z)),
    ]

    # Ultra-matte inner recessed bezel reveal rim
    inner_rim = _uv_recess_matte(
        make_recessed_bezel_rim(
            SCR_W, SCR_H, rim_w=0.0055, depth=0.0175,
            cx=SCR_CX, cy=SCR_CY, cz=BODY_Z_FRONT - 0.0085, chamfer=0.0005,
        )
    )

    # Machined right-hand brushed titanium control column (94 x 122 mm) mapped 1:1 to [0.05..0.30] x [0.035..0.359]
    col_u_span = 0.25
    col_v_span = (col_u_span * 1024 / 0.094) * 0.122 / 1024.0
    ti_column = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.094, 0.122, 0.0040, 0.0008), 0.156, 0.0, BODY_Z_FRONT + 0.0015),
            0.156 - 0.047, 0.156 + 0.047, -0.061, 0.061,
        ),
        col_u_span, col_v_span, 0.05, 0.035,
    )

    mesh_chassis = merge_meshes([*feet, rear_cab, *walls, inner_rim, ti_column])

    # Hidden upper inner-bezel warm-white (3400K) grazing LED light bar geometry tucked inside top cavity
    mesh_emitter = _uv_graze_led(
        translate_mesh(_slim_box(SCR_W - 0.014, 0.0028, 0.0055, 0.0003), SCR_CX, by1 - 0.0018, BODY_Z_FRONT - 0.0068)
    )

    # Flip-dot matrix plane recessed 17 mm inside shadow-box + AR sapphire window near front bezel
    pre_screen = translate_mesh(make_display_quad(SCR_W, SCR_H, BODY_Z_FRONT - 0.0170), SCR_CX, SCR_CY, 0.0)
    pre_glass = translate_mesh(
        remap_glass_safe_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, BODY_Z_FRONT - 0.0020)),
        SCR_CX, SCR_CY, 0.0,
    )

    # 4 x 56-segment diamond-cut knurled titanium knobs on right control column
    mesh_knob = merge_meshes([
        _uv_titanium(make_diamond_cut_knob(radius=0.0128, depth=0.0165, radial_segs=56, chamfer=0.0005, knurl_amp=0.00038)),
        _uv_pip_gold(translate_mesh(_slim_box(0.0016, 0.0056, 0.0012, 0.00015), 0.0, 0.0048, 0.0084)),
    ])
    mesh_knob_peak = merge_meshes([
        _uv_titanium(make_diamond_cut_knob(radius=0.0128, depth=0.0165, radial_segs=56, chamfer=0.0005, knurl_amp=0.00038)),
        _uv_pip_vermilion(translate_mesh(_slim_box(0.0016, 0.0056, 0.0012, 0.00015), 0.0, 0.0048, 0.0084)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("knob", mesh_knob),
        ("knob_peak", mesh_knob_peak),
        ("emitter", mesh_emitter),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"kinetic-flipdot-rta/{nm}")

    verify_uv_and_tilt_hygiene(
        "kinetic-flipdot-rta",
        [
            ("mesh_flipdot_chassis", mesh_chassis, False),
            ("mesh_flipdot_knob", mesh_knob, False),
            ("mesh_flipdot_knob_peak", mesh_knob_peak, False),
            ("mesh_flipdot_emitter", mesh_emitter, True),
            ("mesh_flipdot_glass", pre_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_flipdot_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_flipdot_knob", mesh_knob, 0),
        GlbMeshSpec("mesh_flipdot_knob_peak", mesh_knob_peak, 0),
        GlbMeshSpec("mesh_flipdot_emitter", mesh_emitter, 0),
        GlbMeshSpec("mesh_flipdot_display", pre_screen, 1),
        GlbMeshSpec("mesh_flipdot_glass", pre_glass, 2),
    ]

    ctrl_z = BODY_Z_FRONT + 0.0110
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Flipdot_Emitter", 3, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Matrix", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Matrix", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_Gain", 1, (0.133, 0.016, ctrl_z)),
        GlbNodeSpec("Knob_Decay", 1, (0.179, 0.016, ctrl_z)),
        GlbNodeSpec("Knob_PeakHold", 2, (0.133, -0.032, ctrl_z)),
        GlbNodeSpec("Knob_Range", 1, (0.179, -0.032, ctrl_z)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "kinetic-flipdot-rta")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"kinetic-flipdot-rta instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "kinetic_flipdot_rta.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] kinetic_flipdot_rta.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_kinetic_flipdot_rta()
