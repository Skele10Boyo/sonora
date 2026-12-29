"""Standalone CAD forge script for `fluid-matrix-rta` — Microfluidic Magnetic Ferrofluid Droplet Matrix RTA.

Forges `assets/models/fluid_matrix_rta.glb` (394 x 148 x 126 mm obsidian CNC + American black walnut):
- Precision obsidian-anodized CNC aluminum desktop body with diamond-cut chamfers and 4 inset elastomer feet
  (zero baked bench slabs so Wave 18A procedural studio plinths carry the stage).
- Oiled American black walnut side cheeks (18 mm cathedral-grain heartwood).
- Sealed stainless-steel fill-port cap + knurled collar + hex bolts centered on top crown.
- 10 machined vertical rear heatsink fins along the rear spine.
- Deep recessed bezel rim framing the 252 x 84 mm (exact 3:1) borosilicate suspension cell
  (`Display_Cell` + `Glass_Cell`, 138 nm MgF2 AR glass, dot > 0.999).
- 4 lower-right 56-segment brushed titanium rotary controls (`Knob_Tension`, `Knob_Field`,
  `Knob_Backlight`, `Switch_Mode`).
"""
from __future__ import annotations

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
    make_diamond_cut_knob,
    make_display_quad,
    make_lathe_solid,
    make_recessed_bezel_rim,
    merge_meshes,
    offset_scale_uv,
    remap_glass_safe_uv,
    remap_planar_uv_xy,
    rotate_mesh_x,
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise
from cad_lib.uv_linter import verify_uv_and_tilt_hygiene

CHASSIS_W = 0.358
CHEEK_W = 0.018
TOTAL_W = CHASSIS_W + CHEEK_W * 2.0  # 0.394 m
PANEL_H = 0.148
PANEL_HH = PANEL_H * 0.5
BODY_D = 0.114
BODY_Z_FRONT = 0.056
BODY_Z_BACK = BODY_Z_FRONT - BODY_D  # -0.058

SCR_W = 0.252
SCR_H = 0.084
SCR_CX = -0.028
SCR_CY = 0.021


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


# Strict non-emissive UV regions (ALL v <= 0.84 -> zero vertices with v >= 0.87)
def _uv_obsidian(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.03, 0.31, 0.44, 0.82)


def _uv_walnut(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.34, 0.64, 0.44, 0.82)


def _uv_titanium(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.67, 0.82, 0.44, 0.62)


def _uv_stainless(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.84, 0.97, 0.44, 0.62)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.67, 0.82, 0.65, 0.82)


def _uv_pip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.84, 0.97, 0.65, 0.82)


# Subtle power/cell status jewel strictly inside reserved amber_led band [0.31..0.42] x [0.905..0.945]
def _uv_amber_led(m: MeshData) -> MeshData:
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


def _bake_fluid_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    micro = _value_noise(uu, vv, 140, 140, 20101)
    brush_h = 0.65 * _value_noise(uu, vv, 12, 260, 20103) + 0.35 * _value_noise(uu, vv, 48, 180, 20107)
    bead = 0.6 * _value_noise(uu, vv, 190, 190, 20111) + 0.4 * _value_noise(uu, vv, 90, 90, 20113)

    # Default background: smooth satin obsidian CNC aluminum
    r = np.full_like(uu, 0.072) + (bead - 0.5) * 0.012
    g = np.full_like(uu, 0.074) + (bead - 0.5) * 0.012
    b = np.full_like(uu, 0.080) + (bead - 0.5) * 0.014
    rough = np.clip(0.30 + (bead - 0.5) * 0.06, 0.22, 0.38)
    metal = np.full_like(uu, 0.86)
    ao = 0.94 + 0.06 * micro
    h_field = bead * 0.28 + micro * 0.12

    # Region: American black walnut side cheeks [0.33..0.65] x [0.42..0.84]
    in_walnut = (uu >= 0.33) & (uu <= 0.65) & (vv >= 0.42) & (vv <= 0.84)
    warp = _value_noise(uu, vv, 6, 16, 20121) * 1.9 + _value_noise(uu, vv, 14, 40, 20123) * 0.45
    ring = 0.5 + 0.5 * np.sin((uu * 46.0 + warp * 2.8) * math.pi)
    pore = _value_noise(uu, vv, 120, 28, 20129)
    tone = np.clip(ring * 0.70 + pore * 0.30, 0.0, 1.0)
    wr = 0.145 + 0.165 * tone
    wg = 0.078 + 0.095 * tone
    wb = 0.042 + 0.048 * tone
    r = np.where(in_walnut, wr, r)
    g = np.where(in_walnut, wg, g)
    b = np.where(in_walnut, wb, b)
    rough = np.where(in_walnut, np.clip(0.32 + (1.0 - pore) * 0.16, 0.24, 0.52), rough)
    metal = np.where(in_walnut, 0.02, metal)
    h_field = np.where(in_walnut, tone * 0.55 + pore * 0.35, h_field)

    # Region: Brushed dark satin titanium [0.66..0.83] x [0.42..0.63]
    brush_ti = 0.72 * _value_noise(uu, vv, 4, 340, 20103) + 0.28 * _value_noise(uu, vv, 20, 240, 20107)
    in_ti = (uu >= 0.66) & (uu <= 0.83) & (vv >= 0.42) & (vv <= 0.63)
    r = np.where(in_ti, 0.36 + (brush_ti - 0.5) * 0.038, r)
    g = np.where(in_ti, 0.37 + (brush_ti - 0.5) * 0.038, g)
    b = np.where(in_ti, 0.39 + (brush_ti - 0.5) * 0.040, b)
    rough = np.where(in_ti, np.clip(0.28 + (brush_ti - 0.5) * 0.04, 0.22, 0.36), rough)
    metal = np.where(in_ti, 0.92, metal)
    h_field = np.where(in_ti, brush_ti * 0.07, h_field)

    # Region: Machined stainless fill-port cap [0.83..0.98] x [0.42..0.63]
    in_ss = (uu > 0.83) & (uu <= 0.98) & (vv >= 0.42) & (vv <= 0.63)
    r = np.where(in_ss, 0.74 + (brush_h - 0.5) * 0.04, r)
    g = np.where(in_ss, 0.76 + (brush_h - 0.5) * 0.04, g)
    b = np.where(in_ss, 0.79 + (brush_h - 0.5) * 0.04, b)
    rough = np.where(in_ss, np.clip(0.18 + (brush_h - 0.5) * 0.04, 0.12, 0.24), rough)
    metal = np.where(in_ss, 0.97, metal)

    # Region: Elastomer isolation feet [0.66..0.83] x [0.64..0.84]
    in_rub = (uu >= 0.66) & (uu <= 0.83) & (vv >= 0.64) & (vv <= 0.84)
    r = np.where(in_rub, 0.028 + (micro - 0.5) * 0.006, r)
    g = np.where(in_rub, 0.028 + (micro - 0.5) * 0.006, g)
    b = np.where(in_rub, 0.032 + (micro - 0.5) * 0.006, b)
    rough = np.where(in_rub, 0.88, rough)
    metal = np.where(in_rub, 0.02, metal)

    # Region: Luminous-white engraved indicator pip [0.83..0.98] x [0.64..0.84]
    in_pip = (uu > 0.83) & (uu <= 0.98) & (vv >= 0.64) & (vv <= 0.84)
    r = np.where(in_pip, 0.96, r)
    g = np.where(in_pip, 0.68, g)
    b = np.where(in_pip, 0.34, b)
    rough = np.where(in_pip, 0.28, rough)
    metal = np.where(in_pip, 0.15, metal)

    # Top silkscreen legend strip [0.03..0.97] x [0.06..0.185] covering lower fascia apron
    strip_w_m = 0.336
    strip_h_m = 0.044
    iso_w = int(round(0.94 * size))
    iso_h = max(32, int(round((iso_w / strip_w_m) * strip_h_m)))
    leg_img = Image.new("RGBA", (iso_w, iso_h), (20, 21, 23, 255))
    draw = ImageDraw.Draw(leg_img)
    f_title = _load_font(12)
    f_lbl = _load_font(10)

    def dtxt(txt: str, wx: float, wy: float, font, fill) -> None:
        # wx relative to chassis center, wy relative to apron center -0.048
        bb = font.getbbox(txt)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        px = ((wx + strip_w_m * 0.5) / strip_w_m) * iso_w - tw * 0.5 - bb[0]
        py = ((strip_h_m * 0.5 - (wy - (-0.048))) / strip_h_m) * iso_h - th * 0.5 - bb[1]
        draw.text((px, py), txt, fill=fill, font=font)

    dtxt("FERROFLUID MATRIX RTA  ·  24-COIL CELL", -0.072, -0.052, f_title, (238, 198, 138, 255))
    for lbl, cx in [("TENSION", 0.036), ("FIELD", 0.076), ("KELVIN", 0.116), ("MODE", 0.152)]:
        dtxt(lbl, cx, -0.0355, f_lbl, (232, 230, 224, 255))

    leg_np = np.array(leg_img, dtype=np.float32) / 255.0
    x0_i, y0_i = int(round(0.03 * size)), int(round(0.06 * size))
    x1_i, y1_i = x0_i + leg_np.shape[1], y0_i + leg_np.shape[0]
    r[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 0]
    g[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 1]
    b[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 2]
    metal[y0_i:y1_i, x0_i:x1_i] = 0.25
    rough[y0_i:y1_i, x0_i:x1_i] = 0.42

    # Engraved right-hand side_plate patch [0.04..0.145] x [0.22..0.40] (0.056 x 0.0984 m aspect)
    sp_w_m, sp_h_m = 0.056, 0.0984
    sp_h = int(round(0.18 * size))
    sp_w = int(round(sp_h * sp_w_m / sp_h_m))
    sp_x0, sp_y0 = int(round(0.04 * size)), int(round(0.22 * size))
    sp_x1, sp_y1 = sp_x0 + sp_w, sp_y0 + sp_h
    if sp_y1 > int(0.42 * size):
        raise ValueError("fluid-matrix-rta: side_plate texture overflows atlas band")
    sp_img = Image.new("RGBA", (sp_w, sp_h), (68, 71, 76, 255))
    sdraw = ImageDraw.Draw(sp_img)
    sdraw.rectangle([3, 3, sp_w - 4, sp_h - 4], outline=(108, 112, 118, 255), width=1)
    sdraw.line([(12, 62), (sp_w - 12, 62)], fill=(128, 118, 104, 255), width=1)
    f_sp = _load_font(8)
    for txt, py_frac, fill in [
        ("CELL 24", 0.44, (226, 206, 174, 255)),
        ("MgF2 AR", 0.56, (188, 192, 198, 255)),
        ("2700 K", 0.66, (216, 176, 120, 255)),
        ("OIL SEAL", 0.78, (156, 160, 166, 255)),
    ]:
        bb = f_sp.getbbox(txt)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        sdraw.text(((sp_w - tw) * 0.5 - bb[0], py_frac * sp_h - th * 0.5 - bb[1]), txt, fill=fill, font=f_sp)
    sp_np = np.array(sp_img, dtype=np.float32) / 255.0
    local_bt = brush_ti[sp_y0:sp_y1, sp_x0:sp_x1]
    r[sp_y0:sp_y1, sp_x0:sp_x1] = np.clip(sp_np[..., 0] + (local_bt - 0.5) * 0.032, 0.0, 1.0)
    g[sp_y0:sp_y1, sp_x0:sp_x1] = np.clip(sp_np[..., 1] + (local_bt - 0.5) * 0.032, 0.0, 1.0)
    b[sp_y0:sp_y1, sp_x0:sp_x1] = np.clip(sp_np[..., 2] + (local_bt - 0.5) * 0.034, 0.0, 1.0)
    metal[sp_y0:sp_y1, sp_x0:sp_x1] = 0.88
    rough[sp_y0:sp_y1, sp_x0:sp_x1] = 0.30
    h_field[sp_y0:sp_y1, sp_x0:sp_x1] = local_bt * 0.05

    # Reserved amber status jewel UV patch [0.31..0.42] x [0.90..0.95] (used ONLY by mesh_fluid_emitter)
    in_led = (uu >= 0.31) & (uu <= 0.42) & (vv >= 0.90) & (vv <= 0.95)
    r = np.where(in_led, 1.00, r)
    g = np.where(in_led, 0.56, g)
    b = np.where(in_led, 0.16, b)
    metal = np.where(in_led, 0.02, metal)
    rough = np.where(in_led, 0.14, rough)

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    nx, ny = _height_to_normal_rg(h_field, 0.42)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def forge_fluid_matrix_rta() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_fluid_atlas(1024)
    disp_ar = _utility_png(0.04, 0.025, 0.012, 0.14, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.92, 0.86, 0.78, 0.08, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_fluid_matrix_chassis", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_fluid_matrix_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.10, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_fluid_matrix_ar_glass", glass_ar, glass_nm, (0.95, 0.90, 0.82, 0.08), 0.0, 0.025, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # 4 inset elastomer isolation feet (NO baked bench slab -> Wave 18A studio plinth sits cleanly under chassis_min.y)
    feet = [
        _uv_rubber(
            translate_mesh(
                make_chamfered_box(0.032, 0.008, 0.028, 0.001, 0.0008, segments=1),
                sx * 0.145, -PANEL_HH - 0.004, fz,
            )
        )
        for sx in (-1.0, 1.0)
        for fz in (-0.036, 0.028)
    ]

    # Obsidian-anodized CNC desktop chassis core
    body = _uv_obsidian(
        translate_mesh(
            make_beveled_box(CHASSIS_W, PANEL_H, BODY_D, 0.0026, segments=2),
            0.0, 0.0, BODY_Z_FRONT - BODY_D * 0.5,
        )
    )

    # Oiled American black walnut side cheeks (18 mm thick, flanking left & right)
    cheeks = [
        _uv_walnut(
            translate_mesh(
                make_chamfered_box(CHEEK_W, PANEL_H + 0.002, BODY_D + 0.008, 0.0028, 0.0018, segments=2),
                sx * (CHASSIS_W * 0.5 + CHEEK_W * 0.5), 0.0, BODY_Z_FRONT - BODY_D * 0.5 + 0.001,
            )
        )
        for sx in (-1.0, 1.0)
    ]

    # Sealed stainless fill-port cap on top crown + knurled collar + 4 socket bolts
    cap_prof = [
        (0.0, 0.020), (0.003, 0.020), (0.005, 0.018),
        (0.010, 0.0175), (0.012, 0.0155), (0.012, 0.0),
    ]
    fill_cap = _uv_stainless(
        translate_mesh(
            rotate_mesh_x(make_lathe_solid(cap_prof, radial_segs=32, knurl_amp=0.0004, knurl_r_range=(2, 3)), -math.pi * 0.5),
            0.0, PANEL_HH - 0.0005, -0.004,
        )
    )
    bolt_prof = [(0.0, 0.0026), (0.0022, 0.0026), (0.0028, 0.0018), (0.0028, 0.0)]
    cap_bolts = [
        _uv_stainless(
            translate_mesh(
                rotate_mesh_x(make_lathe_solid(bolt_prof, radial_segs=6), -math.pi * 0.5),
                math.cos(ang) * 0.025, PANEL_HH - 0.0005, -0.004 + math.sin(ang) * 0.025,
            )
        )
        for ang in [0.0, math.pi * 0.5, math.pi, math.pi * 1.5]
    ]

    # 10 machined vertical rear heatsink fins
    heatsink_fins = [
        _uv_obsidian(
            translate_mesh(
                _slim_box(0.0045, PANEL_H - 0.024, 0.018, 0.0005),
                -0.135 + i * 0.030, 0.0, BODY_Z_BACK - 0.008,
            )
        )
        for i in range(10)
    ]

    # Deep recessed bezel rim framing the borosilicate suspension cell (252 x 84 mm)
    bezel = _uv_obsidian(
        make_recessed_bezel_rim(
            SCR_W, SCR_H, rim_w=0.0072, depth=0.0085,
            cx=SCR_CX, cy=SCR_CY, cz=BODY_Z_FRONT + 0.0015, chamfer=0.0008,
        )
    )

    # Side right engraved satin-gunmetal titanium nameplate aligned flush with bezel [0.04..0.142] x [0.22..0.40]
    sp_h = SCR_H + 0.0144
    sp_u_span = (0.18 * 1024 * 0.056 / sp_h) / 1024.0
    side_plate = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.056, sp_h, 0.0036, 0.0006), 0.138, SCR_CY, BODY_Z_FRONT + 0.0014),
            0.138 - 0.028, 0.138 + 0.028, SCR_CY - sp_h * 0.5, SCR_CY + sp_h * 0.5,
        ),
        sp_u_span, 0.18, 0.04, 0.22,
    )

    # Lower fascia control legend apron plate (336 x 44 mm) mapped to atlas top strip
    apron_v_span = (0.94 * 1024 / 0.336) * 0.044 / 1024.0
    apron = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.336, 0.044, 0.0026, 0.0004), 0.0, -0.048, BODY_Z_FRONT + 0.0010),
            -0.168, 0.168, -0.070, -0.026,
        ),
        0.94, apron_v_span, 0.03, 0.06,
    )

    mesh_chassis = merge_meshes([*feet, body, *cheeks, fill_cap, *cap_bolts, *heatsink_fins, bezel, side_plate, apron])

    # Co-planar Display_Cell & Glass_Cell (exact matching origin, dot = 1.000000 > 0.999)
    pre_screen = translate_mesh(make_display_quad(SCR_W, SCR_H, BODY_Z_FRONT + 0.0010), SCR_CX, SCR_CY, 0.0)
    pre_glass = translate_mesh(
        remap_glass_safe_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, BODY_Z_FRONT + 0.0036)),
        SCR_CX, SCR_CY, 0.0,
    )

    # Small warm amber cell-power indicator jewel on dedicated emitter mesh
    mesh_emitter = _uv_amber_led(
        translate_mesh(_slim_box(0.010, 0.0030, 0.0018, 0.0002), 0.138, SCR_CY + 0.024, BODY_Z_FRONT + 0.0038)
    )

    # 56-segment diamond-cut brushed titanium rotary knobs & toggle switch
    mesh_knob = merge_meshes([
        _uv_titanium(make_diamond_cut_knob(radius=0.0108, depth=0.0155, radial_segs=56, chamfer=0.0005, knurl_amp=0.00032)),
        _uv_pip(translate_mesh(_slim_box(0.0016, 0.0050, 0.0012, 0.00015), 0.0, 0.0044, 0.0079)),
    ])
    mesh_switch = merge_meshes([
        _uv_stainless(make_diamond_cut_knob(radius=0.0092, depth=0.0145, radial_segs=56, chamfer=0.0005, knurl_amp=0.00025)),
        _uv_pip(translate_mesh(_slim_box(0.0022, 0.0132, 0.0026, 0.00025), 0.0, 0.0, 0.0080)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("knob", mesh_knob),
        ("switch", mesh_switch),
        ("emitter", mesh_emitter),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"fluid-matrix-rta/{nm}")

    verify_uv_and_tilt_hygiene(
        "fluid-matrix-rta",
        [
            ("mesh_fluid_chassis", mesh_chassis, False),
            ("mesh_fluid_knob", mesh_knob, False),
            ("mesh_fluid_switch", mesh_switch, False),
            ("mesh_fluid_emitter", mesh_emitter, True),
            ("mesh_fluid_glass", pre_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_fluid_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_fluid_knob", mesh_knob, 0),
        GlbMeshSpec("mesh_fluid_switch", mesh_switch, 0),
        GlbMeshSpec("mesh_fluid_emitter", mesh_emitter, 0),
        GlbMeshSpec("mesh_fluid_display", pre_screen, 1),
        GlbMeshSpec("mesh_fluid_glass", pre_glass, 2),
    ]

    ctrl_z = BODY_Z_FRONT + 0.0096
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Fluid_Emitter", 3, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Cell", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Cell", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_Tension", 1, (0.036, -0.0535, ctrl_z)),
        GlbNodeSpec("Knob_Field", 1, (0.076, -0.0535, ctrl_z)),
        GlbNodeSpec("Knob_Backlight", 1, (0.116, -0.0535, ctrl_z)),
        GlbNodeSpec("Switch_Mode", 2, (0.152, -0.0535, ctrl_z)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "fluid-matrix-rta")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"fluid-matrix-rta instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "fluid_matrix_rta.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] fluid_matrix_rta.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_fluid_matrix_rta()
