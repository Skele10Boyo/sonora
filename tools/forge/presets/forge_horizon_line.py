"""Procedural CAD forge for `horizon-line` — Frameless Smoked-Quartz Bipolar Water-Horizon Monolith.

Envelope: 445 x 160 x 20 mm optical plate suspended between brushed-titanium end-stanchions
over an obsidian mirror baseplate with low-profile knurled RIPPLE DAMPING & TWILIGHT SHIFT dials.
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tools" / "forge"))

from cad_lib import verify_uv_and_tilt_hygiene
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
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise

# Frameless quartz optical monolith centered at (0, 0.088, 0)
PLATE_W = 0.405
PLATE_H = 0.144
PLATE_D = 0.020
PLATE_CY = 0.088
SCR_W = 0.384
SCR_H = 0.128
SCR_CY = 0.088
SCR_CUTOUT = (-SCR_W * 0.5, SCR_CY - SCR_H * 0.5, SCR_W * 0.5, SCR_CY + SCR_H * 0.5)

# Front control bridge dimensions (strictly below optical plate bottom y=0.016)
BRIDGE_W = 0.384
BRIDGE_H = 0.022
BRIDGE_D = 0.036
BRIDGE_CY = 0.008
BRIDGE_CZ = 0.044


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
    umin, umax = float(uv[:, 0].min()), float(uv[:, 0].max())
    vmin, vmax = float(uv[:, 1].min()), float(uv[:, 1].max())
    uv[:, 0] = (uv[:, 0] - umin) / max(umax - umin, 1e-6)
    uv[:, 1] = (uv[:, 1] - vmin) / max(vmax - vmin, 1e-6)
    return MeshData(m.positions.copy(), m.normals.copy(), m.tangents.copy(), uv, m.indices.copy())


def _uv_patch(m: MeshData, su: float, sv: float, ou: float, ov: float) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), su, sv, ou, ov)


def _uv_titanium(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


def _uv_dark_quartz(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


# Safe non-emissive auxiliary swatches inside v in [0.905..0.945], >=8px away from reserved LED bands
def _uv_knurl_ti(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.15, 0.905)


def _uv_gold_pip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.48, 0.905)


def _uv_dark_key(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.60, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.72, 0.905)


def _uv_chamfer(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.84, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.00035) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _assert_no_collider_overlap(meshes: list[GlbMeshSpec], nodes: list[GlbNodeSpec], label: str) -> None:
    prefixes = ("Knob_", "Button_", "Fader_", "Touch_", "Cursor_Rule")
    aabbs: list[tuple[str, np.ndarray, np.ndarray]] = []
    for n in nodes:
        if not n.name.startswith(prefixes):
            continue
        pos = meshes[n.mesh_index].mesh.positions * np.array(n.scale, dtype=np.float32)
        pos = pos + np.array(n.translation, dtype=np.float32)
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
    panel_w: float,
    panel_h: float,
    font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    fill: tuple[int, int, int, int],
    min_clearance_m: float = 0.0055,
) -> None:
    bb = font.getbbox(text)
    tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
    tw_m = (tw_px / size) * (panel_w / 0.968)
    th_m = (th_px / size) * (panel_h / 0.464)
    x0, x1 = cx_m - tw_m * 0.5, cx_m + tw_m * 0.5
    y0, y1 = cy_m - th_m * 0.5, cy_m + th_m * 0.5
    hw, hh = panel_w * 0.5, panel_h * 0.5
    if (
        x0 + hw < min_clearance_m
        or hw - x1 < min_clearance_m
        or y0 + hh < min_clearance_m
        or hh - y1 < min_clearance_m
    ):
        raise ValueError(f"horizon-line silkscreen '{text}' violates {min_clearance_m*1000:.1f} mm bezel clearance")
    px = (0.016 + ((cx_m + hw) / panel_w) * 0.968) * size
    py = (0.016 + ((hh - cy_m) / panel_h) * 0.464) * size
    draw.text((px - tw_px * 0.5 - bb[0], py - th_px * 0.5 - bb[1]), text, fill=fill, font=font)


def _bake_horizon_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.65 * _value_noise(uu, vv, 10, 260, 1201) + 0.35 * _value_noise(uu, vv, 40, 160, 1203)
    micro = _value_noise(uu, vv, 128, 128, 1207)

    # Top strip [v in 0..0.48]: satin dark-titanium front control bridge faceplate (dielectric-leaning so etching pops)
    r = 0.115 + (streak - 0.5) * 0.022
    g = 0.122 + (streak - 0.5) * 0.022
    b = 0.138 + (streak - 0.5) * 0.024
    rough = np.clip(0.44 + (streak - 0.5) * 0.08, 0.34, 0.54)
    metal = np.full_like(uu, 0.36)
    ao = 0.90 + 0.10 * micro

    # Middle left [0.02..0.48, 0.52..0.86]: machined brushed titanium stanchions
    in_ti = (vv >= 0.52) & (vv < 0.86) & (uu < 0.48)
    r = np.where(in_ti, 0.56 + (streak - 0.5) * 0.07, r)
    g = np.where(in_ti, 0.58 + (streak - 0.5) * 0.07, g)
    b = np.where(in_ti, 0.62 + (streak - 0.5) * 0.07, b)
    rough = np.where(in_ti, np.clip(0.22 + (streak - 0.5) * 0.07, 0.14, 0.32), rough)
    metal = np.where(in_ti, 0.97, metal)

    # Middle right [0.50..0.98, 0.52..0.86]: deep smoked-quartz housing frame
    in_qz = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_qz, 0.045 + (micro - 0.5) * 0.012, r)
    g = np.where(in_qz, 0.050 + (micro - 0.5) * 0.012, g)
    b = np.where(in_qz, 0.068 + (micro - 0.5) * 0.015, b)
    rough = np.where(in_qz, np.clip(0.11 + (micro - 0.5) * 0.04, 0.06, 0.18), rough)
    metal = np.where(in_qz, 0.32, metal)

    # Safe auxiliary swatch band [0.895..0.955]
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    swatches = [
        (0.14, 0.25, (0.68, 0.70, 0.74), 0.97, 0.18),  # knurled titanium
        (0.47, 0.58, (0.98, 0.76, 0.34), 0.92, 0.22),  # gold hairline indicator paint
        (0.59, 0.70, (0.09, 0.10, 0.13), 0.58, 0.34),  # dark anodized cap
        (0.71, 0.82, (0.03, 0.035, 0.045), 0.04, 0.90),  # elastomer feet
        (0.83, 0.94, (0.28, 0.30, 0.35), 0.92, 0.26),  # chamfered steel
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    # Draw isotropic (physically square) silkscreen onto a proportional strip canvas (384 x 22 mm)
    px_per_m = (0.968 * size) / BRIDGE_W
    iso_w = int(round(0.968 * size))
    iso_h = max(16, int(round(px_per_m * 0.022)))
    iso_img = Image.new("RGBA", (iso_w, iso_h), (0, 0, 0, 0))
    iso_draw = ImageDraw.Draw(iso_img)
    f_lbl = _load_font(11)
    f_sm = _load_font(10)
    gold = (255, 206, 118, 255)
    silver = (232, 240, 248, 255)

    def draw_iso_label(text: str, cx_m: float, font: ImageFont.FreeTypeFont | ImageFont.ImageFont, fill: tuple[int, int, int, int]) -> None:
        bb = font.getbbox(text)
        tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
        tw_m, th_m = tw_px / px_per_m, th_px / px_per_m
        hw, hh = BRIDGE_W * 0.5, 0.011
        if (cx_m - tw_m * 0.5 + hw < 0.0055 or hw - (cx_m + tw_m * 0.5) < 0.0055
                or hh - th_m * 0.5 < 0.0055):
            raise ValueError(f"horizon-line silkscreen '{text}' violates 5.5 mm bezel clearance (w={tw_m*1000:.1f}mm h={th_m*1000:.1f}mm)")
        tx = ((cx_m + hw) / BRIDGE_W) * iso_w - tw_px * 0.5 - bb[0]
        ty = iso_h * 0.5 - th_px * 0.5 - bb[1]
        iso_draw.text((tx, ty), text, fill=fill, font=font)

    # Clear of knobs at -0.122 (r=0.010), -0.030 (r=0.010), buttons at 0.072 & 0.136 (hw=0.013)
    draw_iso_label("RIPPLE DAMP", -0.160, f_sm, gold)
    draw_iso_label("TWILIGHT", -0.076, f_lbl, gold)
    draw_iso_label("HOLD", 0.034, f_lbl, silver)
    draw_iso_label("MODE", 0.168, f_sm, silver)

    # Composite 1:1 isotropic silkscreen (zero vertical oversampling -> eliminates mipmap blur)
    ink_np = np.array(iso_img, dtype=np.float32) / 255.0
    x0_i, y0_i = int(round(0.016 * size)), int(round(0.016 * size))
    x1_i, y1_i = x0_i + ink_np.shape[1], y0_i + ink_np.shape[0]
    a_ink = ink_np[..., 3]
    r[y0_i:y1_i, x0_i:x1_i] = r[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + ink_np[..., 0] * a_ink
    g[y0_i:y1_i, x0_i:x1_i] = g[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + ink_np[..., 1] * a_ink
    b[y0_i:y1_i, x0_i:x1_i] = b[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + ink_np[..., 2] * a_ink
    metal[y0_i:y1_i, x0_i:x1_i] = metal[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + 0.03 * a_ink
    rough[y0_i:y1_i, x0_i:x1_i] = rough[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + 0.65 * a_ink

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    nx, ny = _height_to_normal_rg(streak * 0.65 + micro * 0.35, 0.60)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_obsidian_mirror(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.55 * _value_noise(uu, vv, 12, 12, 1213) + 0.45 * _value_noise(uu, vv, 48, 48, 1217)
    base = 0.020 + (n - 0.5) * 0.006
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.90, base * 0.96, base * 1.15, np.clip(0.065 + (n - 0.5) * 0.02, 0.04, 0.11))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.10), np.full_like(uu, 0.25), 0.95 + 0.05 * n)),
    )


def forge_horizon_line() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_horizon_atlas(1024)
    obs_ar, obs_nm = _bake_obsidian_mirror(256)
    disp_ar = _utility_png(0.012, 0.016, 0.028, 0.10, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.03, 0.032, 0.048, 0.12, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_horizon_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_obsidian_mirror", obs_ar, obs_nm, (1.0, 1.0, 1.0, 1.0), 0.28, 1.0),
        GlbMaterialSpec("mat_horizon_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.10, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_quartz_glass", glass_ar, glass_nm, (0.04, 0.038, 0.055, 0.11), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # High-gloss obsidian mirror baseplate (456 x 14 x 148 mm)
    baseplate = offset_scale_uv(
        translate_mesh(make_beveled_box(0.456, 0.014, 0.148, 0.0020, segments=2), 0.0, -0.008, 0.006),
        0.78, 0.78, 0.05, 0.05,
    )

    # Twin CNC brushed-titanium end stanchions clamping 445 x 160 x 20 mm envelope
    stanchions = []
    for sx in (-1.0, 1.0):
        stanchions.append(_uv_titanium(translate_mesh(make_chamfered_box(0.022, 0.160, 0.042, 0.003, 0.0014, segments=2), sx * 0.2115, 0.079, -0.002)))
        stanchions.append(_uv_titanium(translate_mesh(make_beveled_box(0.028, 0.012, 0.088, 0.0016, segments=2), sx * 0.2115, 0.005, 0.004)))
        stanchions.append(_uv_chamfer(translate_mesh(_slim_box(0.006, 0.120, 0.024, 0.0005), sx * 0.200, 0.088, 0.0)))
        for fz in (-0.046, 0.052):
            stanchions.append(_uv_rubber(translate_mesh(make_chamfered_box(0.036, 0.005, 0.024, 0.001, 0.0008, segments=1), sx * 0.194, -0.0165, fz)))

    # Frameless beveled dark-quartz optical plate (405 x 144 x 20 mm) suspended 16 mm above mirror base
    bx0, by0, bx1, by1 = SCR_CUTOUT
    plate_parts = [
        _uv_dark_quartz(translate_mesh(make_chamfered_box(PLATE_W, PLATE_H, PLATE_D - 0.004, 0.0026, 0.0015, segments=2), 0.0, PLATE_CY, -0.003)),
        _uv_dark_quartz(translate_mesh(_slim_box(PLATE_W, (PLATE_CY + PLATE_H * 0.5) - by1, 0.005, 0.0005), 0.0, 0.5 * ((PLATE_CY + PLATE_H * 0.5) + by1), 0.007)),
        _uv_dark_quartz(translate_mesh(_slim_box(PLATE_W, by0 - (PLATE_CY - PLATE_H * 0.5), 0.005, 0.0005), 0.0, 0.5 * (by0 + (PLATE_CY - PLATE_H * 0.5)), 0.007)),
        _uv_dark_quartz(translate_mesh(_slim_box(bx0 - (-PLATE_W * 0.5), SCR_H, 0.005, 0.0005), 0.5 * (-PLATE_W * 0.5 + bx0), SCR_CY, 0.007)),
        _uv_dark_quartz(translate_mesh(_slim_box(PLATE_W * 0.5 - bx1, SCR_H, 0.005, 0.0005), 0.5 * (bx1 + PLATE_W * 0.5), SCR_CY, 0.007)),
        _uv_gold_pip(translate_mesh(_slim_box(SCR_W + 0.004, 0.0014, 0.0020, 0.00015), 0.0, by0 - 0.0006, 0.0096)),
    ]

    # Low-profile brushed-titanium front control bridge resting on obsidian mirror baseplate
    bridge_core = _uv_chamfer(translate_mesh(make_chamfered_box(BRIDGE_W, BRIDGE_H, BRIDGE_D, 0.0024, 0.0012, segments=2), 0.0, 0.003, BRIDGE_CZ))
    bridge_face = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(BRIDGE_W - 0.004, BRIDGE_H - 0.001, 0.0025, 0.00025), 0.0, 0.003, BRIDGE_CZ + BRIDGE_D * 0.5 + 0.0006),
            -BRIDGE_W * 0.5, BRIDGE_W * 0.5, 0.003 - 0.011, 0.003 + 0.011,
        ),
        0.968, max(16, int(round((0.968 * 1024 / BRIDGE_W) * 0.022))) / 1024.0, 0.016, 0.016,
    )
    mesh_chassis = merge_meshes([*stanchions, *plate_parts, bridge_core, bridge_face])

    # Knurled titanium rotary dials + tactile pill buttons
    k_prof = [(-0.002, 0.0096), (0.002, 0.0096), (0.003, 0.0086), (0.010, 0.0084), (0.0115, 0.0074), (0.0115, 0.0)]
    mesh_knob = merge_meshes([
        _uv_knurl_ti(make_lathe_solid(k_prof, radial_segs=32, knurl_amp=0.00024, knurl_r_range=(2, 3))),
        _uv_gold_pip(translate_mesh(_slim_box(0.0014, 0.0038, 0.0010, 0.00012), 0.0, 0.0032, 0.0116)),
    ])
    mesh_btn = merge_meshes([
        _uv_dark_key(_slim_box(0.026, 0.0082, 0.0042, 0.0004)),
        _uv_gold_pip(translate_mesh(_slim_box(0.012, 0.0013, 0.0010, 0.00012), 0.0, 0.0018, 0.0022)),
    ])

    pre_screen = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0068), 0.984, 0.968, 0.008, 0.016),
        0.0, SCR_CY, 0.0,
    )
    pre_glass = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0092), 0.78, 0.78, 0.05, 0.05),
        0.0, SCR_CY, 0.0,
    )

    for nm, m in [("chassis", mesh_chassis), ("baseplate", baseplate), ("knob", mesh_knob), ("btn", mesh_btn), ("screen", pre_screen), ("glass", pre_glass)]:
        assert_ccw_outward(m, f"horizon-line/{nm}")

    verify_uv_and_tilt_hygiene(
        "horizon-line",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_obsidian_base", baseplate, False),
            ("mesh_knob_ti", mesh_knob, False),
            ("mesh_btn_horizon", mesh_btn, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_obsidian_base", baseplate, 1),
        GlbMeshSpec("mesh_knob_ti", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_horizon", mesh_btn, 0),
        GlbMeshSpec("mesh_horizon_display", pre_screen, 2),
        GlbMeshSpec("mesh_quartz_glass", pre_glass, 3),
    ]

    ctrl_z = BRIDGE_CZ + BRIDGE_D * 0.5 + 0.0040
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Base_Obsidian_Mirror", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_HorizonLine", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Smoked_Quartz", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_RippleDamping", 2, (-0.122, 0.005, ctrl_z)),
        GlbNodeSpec("Knob_TwilightShift", 2, (-0.030, 0.005, ctrl_z)),
        GlbNodeSpec("Button_HorizonHold", 3, (0.072, 0.005, ctrl_z - 0.001)),
        GlbNodeSpec("Button_HorizonMode", 3, (0.136, 0.005, ctrl_z - 0.001)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "horizon-line")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"horizon-line instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "horizon-line.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] horizon-line.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_horizon_line()
