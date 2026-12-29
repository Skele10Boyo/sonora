"""Standalone CAD forge script for `pcb-enig-bus-rta` — Matte-Black ENIG 24k Gold Mastering PCB.

Forges `assets/models/pcb_enig_bus_rta.glb` (406 x 154 x 102 mm obsidian lab carrier + exposed FR-4 PCB):
- Machined matte-obsidian anodized aluminum laboratory carrier frame housing an exposed matte-black
  `FR-4` mastering PCB under a flush AR sapphire shield (`Display_Pcb` + `Glass_Pcb`, 240 x 84 mm,
  dot = 1.000000, 100% unobstructed Z-line-of-sight).
- Peripheral 3D board components strictly flanking the central display bay:
  crimson box WIMA polypropylene film capacitors, cylindrical MELF metal-foil resistors,
  3 lathed 24k gold turret test points (`TP_CLK`, `TP_REF`, `TP_GND`), stainless hex standoffs,
  and a 24k gold-lid ceramic QFP DSP ASIC (`SONORA ENIG-32`) with 32 3D gold gull-wing leads.
- 4 `56`-segment diamond-knurled dark-titanium front rotary controls:
  `Knob_BusGain`, `Knob_TracePulse`, `Knob_SolderGlint`, `Switch_Ledger`.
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
    rotate_mesh_y,
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise
from cad_lib.uv_linter import verify_uv_and_tilt_hygiene

TOTAL_W = 0.406
PANEL_H = 0.154
PANEL_HH = PANEL_H * 0.5
BODY_D = 0.102
BODY_Z_FRONT = 0.051
BODY_Z_BACK = BODY_Z_FRONT - BODY_D  # -0.051

SCR_W = 0.240
SCR_H = 0.084
SCR_CX = -0.024
SCR_CY = 0.018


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


# Strict non-emissive UV regions (all v <= 0.84)
def _uv_obsidian(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.03, 0.25, 0.44, 0.82)


def _uv_fr4_black(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.27, 0.47, 0.44, 0.82)


def _uv_wima_crimson(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.49, 0.64, 0.44, 0.62)


def _uv_melf_body(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.49, 0.64, 0.65, 0.82)


def _uv_gold_enig(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.66, 0.81, 0.44, 0.62)


def _uv_titanium(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.83, 0.97, 0.44, 0.62)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.66, 0.81, 0.65, 0.82)


def _uv_gold_pip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.83, 0.97, 0.65, 0.82)


def _uv_amber_led(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.320, 0.410, 0.907, 0.943)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.00035) -> MeshData:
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


def _bake_pcb_enig_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    micro = _value_noise(uu, vv, 175, 175, 21501)
    bead = 0.6 * _value_noise(uu, vv, 220, 220, 21503) + 0.4 * _value_noise(uu, vv, 100, 100, 21517)
    brush = 0.72 * _value_noise(uu, vv, 6, 320, 21521) + 0.28 * _value_noise(uu, vv, 24, 200, 21529)

    # Matte-obsidian anodized carrier aluminum
    r = np.full_like(uu, 0.062) + (bead - 0.5) * 0.012
    g = np.full_like(uu, 0.064) + (bead - 0.5) * 0.012
    b = np.full_like(uu, 0.070) + (bead - 0.5) * 0.014
    rough = np.clip(0.32 + (bead - 0.5) * 0.06, 0.24, 0.40)
    metal = np.full_like(uu, 0.88)
    ao = 0.94 + 0.06 * micro
    h_field = bead * 0.24 + micro * 0.10

    # Matte-black FR-4 solder mask with subtle fibreglass weave [0.26..0.48] x [0.42..0.84]
    in_fr4 = (uu >= 0.26) & (uu <= 0.48) & (vv >= 0.42) & (vv <= 0.84)
    weave = 0.5 + 0.5 * np.sin(uu * 420.0) * np.sin(vv * 420.0)
    r = np.where(in_fr4, 0.024 + weave * 0.008, r)
    g = np.where(in_fr4, 0.026 + weave * 0.008, g)
    b = np.where(in_fr4, 0.032 + weave * 0.010, b)
    rough = np.where(in_fr4, 0.78 + weave * 0.06, rough)
    metal = np.where(in_fr4, 0.05, metal)
    h_field = np.where(in_fr4, weave * 0.06, h_field)

    # Crimson box WIMA polypropylene film capacitor [0.48..0.65] x [0.42..0.63]
    in_wima = (uu > 0.48) & (uu <= 0.65) & (vv >= 0.42) & (vv <= 0.63)
    r = np.where(in_wima, 0.74 + (micro - 0.5) * 0.04, r)
    g = np.where(in_wima, 0.08 + (micro - 0.5) * 0.015, g)
    b = np.where(in_wima, 0.09 + (micro - 0.5) * 0.015, b)
    rough = np.where(in_wima, 0.34, rough)
    metal = np.where(in_wima, 0.04, metal)

    # MELF precision metal-foil resistor body (cool slate-blue) [0.48..0.65] x [0.64..0.84]
    in_melf = (uu > 0.48) & (uu <= 0.65) & (vv >= 0.64) & (vv <= 0.84)
    band = (np.abs(uu - 0.53) < 0.008) | (np.abs(uu - 0.58) < 0.008)
    r = np.where(in_melf, np.where(band, 0.86, 0.16), r)
    g = np.where(in_melf, np.where(band, 0.62, 0.28), g)
    b = np.where(in_melf, np.where(band, 0.20, 0.42), b)
    rough = np.where(in_melf, 0.26, rough)
    metal = np.where(in_melf, np.where(band, 0.85, 0.12), metal)

    # 24k ENIG immersion gold [0.65..0.82] x [0.42..0.63]
    in_gold = (uu > 0.65) & (uu <= 0.82) & (vv >= 0.42) & (vv <= 0.63)
    r = np.where(in_gold, 0.90 + (brush - 0.5) * 0.04, r)
    g = np.where(in_gold, 0.72 + (brush - 0.5) * 0.04, g)
    b = np.where(in_gold, 0.28 + (brush - 0.5) * 0.025, b)
    rough = np.where(in_gold, np.clip(0.16 + (brush - 0.5) * 0.03, 0.11, 0.22), rough)
    metal = np.where(in_gold, 0.99, metal)

    # Dark brushed titanium controls & hex standoffs [0.82..0.98] x [0.42..0.63]
    in_ti = (uu > 0.82) & (uu <= 0.98) & (vv >= 0.42) & (vv <= 0.63)
    r = np.where(in_ti, 0.32 + (brush - 0.5) * 0.04, r)
    g = np.where(in_ti, 0.33 + (brush - 0.5) * 0.04, g)
    b = np.where(in_ti, 0.36 + (brush - 0.5) * 0.042, b)
    rough = np.where(in_ti, 0.24, rough)
    metal = np.where(in_ti, 0.96, metal)

    # Elastomer feet [0.65..0.82] x [0.64..0.84]
    in_rub = (uu > 0.65) & (uu <= 0.82) & (vv >= 0.64) & (vv <= 0.84)
    r = np.where(in_rub, 0.024 + (micro - 0.5) * 0.005, r)
    g = np.where(in_rub, 0.024 + (micro - 0.5) * 0.005, g)
    b = np.where(in_rub, 0.028 + (micro - 0.5) * 0.005, b)
    rough = np.where(in_rub, 0.90, rough)
    metal = np.where(in_rub, 0.02, metal)

    # Gold/emerald pip [0.82..0.98] x [0.64..0.84]
    in_pip = (uu > 0.82) & (uu <= 0.98) & (vv >= 0.64) & (vv <= 0.84)
    r = np.where(in_pip, 0.96, r)
    g = np.where(in_pip, 0.78, g)
    b = np.where(in_pip, 0.28, b)
    rough = np.where(in_pip, 0.22, rough)
    metal = np.where(in_pip, 0.20, metal)

    # Lower silkscreen legend strip [0.03..0.97] x [0.06..0.185]
    strip_w_m = 0.368
    strip_h_m = 0.036
    iso_w = int(round(0.94 * size))
    iso_h = max(36, int(round((iso_w / strip_w_m) * strip_h_m)))
    leg = Image.new("RGBA", (iso_w, iso_h), (11, 12, 16, 255))
    draw = ImageDraw.Draw(leg)
    f_title = _load_font(12)
    f_lbl = _load_font(9)

    def dtxt(txt: str, wx: float, wy: float, font, fill) -> None:
        bb = font.getbbox(txt)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        px = ((wx + strip_w_m * 0.5) / strip_w_m) * iso_w - tw * 0.5 - bb[0]
        py = ((strip_h_m * 0.5 - (wy - (-0.056))) / strip_h_m) * iso_h - th * 0.5 - bb[1]
        draw.text((px, py), txt, fill=fill, font=font)

    dtxt("ENIG-32  ·  24K GOLD BUS RTA  ·  FR-4", -0.095, -0.056, f_title, (238, 198, 108, 255))
    for lbl, cx in [("BUS GAIN", 0.044), ("PULSE", 0.082), ("GLINT", 0.120), ("LEDGER", 0.156)]:
        dtxt(lbl, cx, -0.044, f_lbl, (232, 224, 198, 255))

    leg_np = np.array(leg, dtype=np.float32) / 255.0
    x0_i, y0_i = int(round(0.03 * size)), int(round(0.06 * size))
    x1_i, y1_i = x0_i + leg_np.shape[1], y0_i + leg_np.shape[0]
    r[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 0]
    g[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 1]
    b[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 2]
    metal[y0_i:y1_i, x0_i:x1_i] = 0.35
    rough[y0_i:y1_i, x0_i:x1_i] = 0.44

    # Ceramic QFP DSP ASIC 24k gold lid engraved patch [0.04..0.22] x [0.22..0.40]
    ax0, ay0 = int(round(0.04 * size)), int(round(0.22 * size))
    aw = int(round(0.18 * size))
    ah = aw
    asic = Image.new("RGBA", (aw, ah), (222, 180, 74, 255))
    ad = ImageDraw.Draw(asic)
    ad.rectangle([6, 6, aw - 7, ah - 7], outline=(112, 82, 26, 255), width=3)
    ad.ellipse([16, 16, 30, 30], fill=(80, 56, 18, 255))
    f_a1 = _load_font(20)
    f_a2 = _load_font(16)
    for txt, yf in [("SONORA", 0.36), ("ENIG-32", 0.56), ("DSP ASIC", 0.74)]:
        bb = (f_a1 if txt == "SONORA" else f_a2).getbbox(txt)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        ad.text(((aw - tw) * 0.5 - bb[0], yf * ah - th * 0.5 - bb[1]), txt, fill=(42, 30, 10, 255), font=(f_a1 if txt == "SONORA" else f_a2))
    asic_np = np.array(asic, dtype=np.float32) / 255.0
    r[ay0:ay0 + ah, ax0:ax0 + aw] = asic_np[..., 0]
    g[ay0:ay0 + ah, ax0:ax0 + aw] = asic_np[..., 1]
    b[ay0:ay0 + ah, ax0:ax0 + aw] = asic_np[..., 2]
    metal[ay0:ay0 + ah, ax0:ax0 + aw] = 0.96
    rough[ay0:ay0 + ah, ax0:ax0 + aw] = 0.17

    # Turret label plate patch [0.26..0.52] x [0.22..0.22+tp_v_span] matching isotropic 0.068x0.014 plate aspect
    tp_w_px = int(round(0.26 * size))
    tp_h_px = max(24, int(round(tp_w_px * (0.014 / 0.068))))
    tp_img = Image.new("RGBA", (tp_w_px, tp_h_px), (10, 12, 16, 255))
    td = ImageDraw.Draw(tp_img)
    td.rectangle([1, 1, tp_w_px - 2, tp_h_px - 2], outline=(238, 198, 108, 255), width=2)
    f_tp = _load_font(12)
    for txt, xf in [("TP_CLK", 0.18), ("TP_REF", 0.50), ("TP_GND", 0.82)]:
        bb = f_tp.getbbox(txt)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        td.text((xf * tp_w_px - tw * 0.5 - bb[0], 0.5 * tp_h_px - th * 0.5 - bb[1]), txt, fill=(252, 234, 162, 255), font=f_tp)
    tp_np = np.array(tp_img, dtype=np.float32) / 255.0
    tx0, ty0 = int(round(0.26 * size)), int(round(0.22 * size))
    r[ty0:ty0 + tp_h_px, tx0:tx0 + tp_w_px] = tp_np[..., 0]
    g[ty0:ty0 + tp_h_px, tx0:tx0 + tp_w_px] = tp_np[..., 1]
    b[ty0:ty0 + tp_h_px, tx0:tx0 + tp_w_px] = tp_np[..., 2]
    metal[ty0:ty0 + tp_h_px, tx0:tx0 + tp_w_px] = 0.18
    rough[ty0:ty0 + tp_h_px, tx0:tx0 + tp_w_px] = 0.62

    # Reserved amber_led patch [0.31..0.42] x [0.90..0.95]
    in_led = (uu >= 0.31) & (uu <= 0.42) & (vv >= 0.90) & (vv <= 0.95)
    r = np.where(in_led, 0.18, r)
    g = np.where(in_led, 0.96, g)
    b = np.where(in_led, 0.48, b)
    metal = np.where(in_led, 0.02, metal)
    rough = np.where(in_led, 0.14, rough)

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    nx, ny = _height_to_normal_rg(h_field, 0.42)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def forge_pcb_enig_bus_rta() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_pcb_enig_atlas(1024)
    disp_ar = _utility_png(0.014, 0.018, 0.014, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.92, 0.92, 0.86, 0.07, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_pcb_enig_chassis", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_pcb_enig_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.08, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_pcb_enig_ar_glass", glass_ar, glass_nm, (0.94, 0.92, 0.88, 0.07), 0.0, 0.02, (0.0, 0.0, 0.0), "BLEND"),
    ]

    feet = [
        _uv_rubber(
            translate_mesh(
                make_chamfered_box(0.034, 0.008, 0.030, 0.001, 0.0008, segments=1),
                sx * 0.160, -PANEL_HH - 0.004, fz,
            )
        )
        for sx in (-1.0, 1.0)
        for fz in (-0.032, 0.028)
    ]

    # Machined matte-obsidian CNC lab carrier frame
    body = _uv_obsidian(
        translate_mesh(
            make_beveled_box(TOTAL_W, PANEL_H, BODY_D, 0.0032, segments=2),
            0.0, 0.0, BODY_Z_FRONT - BODY_D * 0.5,
        )
    )
    # Exposed matte-black FR-4 PCB substrate mounted across upper front carrier bay
    pcb_board = _uv_fr4_black(
        translate_mesh(_slim_box(0.382, 0.098, 0.0036, 0.0004), 0.0, SCR_CY, BODY_Z_FRONT + 0.0002)
    )
    pcb_z = BODY_Z_FRONT + 0.0020
    # 4 stainless hex standoffs anchoring PCB corners
    hex_prof = [(0.0, 0.0), (0.0, 0.0042), (0.0042, 0.0042), (0.0046, 0.0034), (0.0046, 0.0)]
    standoffs = [
        _uv_titanium(translate_mesh(make_lathe_solid(hex_prof, radial_segs=6), sx * 0.180, SCR_CY + sy * 0.041, pcb_z))
        for sx in (-1.0, 1.0)
        for sy in (-1.0, 1.0)
    ]
    # Thin obsidian bezel collar framing central Display_Pcb (never occluding display)
    bezel = _uv_gold_enig(
        make_recessed_bezel_rim(
            SCR_W, SCR_H, rim_w=0.0038, depth=0.0044,
            cx=SCR_CX, cy=SCR_CY, cz=BODY_Z_FRONT + 0.0018, chamfer=0.0006,
        )
    )

    parts_3d: list[MeshData] = []
    # Left FR-4 bay (x in [-0.186..-0.152]): 4 crimson WIMA box caps + 4 MELF resistors
    for i in range(4):
        wy = SCR_CY - 0.028 + i * 0.019
        parts_3d.append(_uv_wima_crimson(translate_mesh(_slim_box(0.016, 0.011, 0.0075, 0.0005), -0.171, wy, pcb_z + 0.0038)))
        parts_3d.append(_uv_gold_enig(translate_mesh(_slim_box(0.0022, 0.0022, 0.0032, 0.0002), -0.176, wy, pcb_z + 0.0008)))
        parts_3d.append(_uv_gold_enig(translate_mesh(_slim_box(0.0022, 0.0022, 0.0032, 0.0002), -0.166, wy, pcb_z + 0.0008)))
        parts_3d.append(_uv_melf_body(translate_mesh(rotate_mesh_y(make_lathe_solid([(-0.0045, 0.0), (-0.0045, 0.0020), (0.0045, 0.0020), (0.0045, 0.0)], radial_segs=14), math.pi * 0.5), -0.156, wy, pcb_z + 0.0020)))

    # Right FR-4 bay (x in [+0.108..+0.188]): 24k gold-lid ceramic QFP DSP ASIC (`SONORA ENIG-32`) + 32 gold leads
    ax, ay = 0.146, SCR_CY + 0.010
    parts_3d.append(_uv_fr4_black(translate_mesh(_slim_box(0.044, 0.044, 0.0042, 0.0005), ax, ay, pcb_z + 0.0021)))
    asic_lid = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.036, 0.036, 0.0020, 0.0002), ax, ay, pcb_z + 0.0046),
            ax - 0.018, ax + 0.018, ay - 0.018, ay + 0.018,
        ),
        0.18, 0.18, 0.04, 0.22,
    )
    parts_3d.append(asic_lid)
    # 32 gold gull-wing leads (8 per side)
    for k in range(8):
        off = -0.0154 + k * 0.0044
        parts_3d.append(_uv_gold_enig(translate_mesh(_slim_box(0.0014, 0.0068, 0.0020, 0.0001), ax + off, ay + 0.0235, pcb_z + 0.0010)))
        parts_3d.append(_uv_gold_enig(translate_mesh(_slim_box(0.0014, 0.0068, 0.0020, 0.0001), ax + off, ay - 0.0235, pcb_z + 0.0010)))
        parts_3d.append(_uv_gold_enig(translate_mesh(_slim_box(0.0068, 0.0014, 0.0020, 0.0001), ax + 0.0235, ay + off, pcb_z + 0.0010)))
        parts_3d.append(_uv_gold_enig(translate_mesh(_slim_box(0.0068, 0.0014, 0.0020, 0.0001), ax - 0.0235, ay + off, pcb_z + 0.0010)))

    # 2 extra crimson WIMA film caps beside ASIC
    for wy in (SCR_CY + 0.024, SCR_CY - 0.004):
        parts_3d.append(_uv_wima_crimson(translate_mesh(_slim_box(0.012, 0.018, 0.0072, 0.0004), 0.110, wy, pcb_z + 0.0036)))

    # 3 lathed 24k gold turret test points (`TP_CLK`, `TP_REF`, `TP_GND`) + label plate
    turret_prof = [(0.0, 0.0), (0.0, 0.0034), (0.0018, 0.0034), (0.0022, 0.0019), (0.0060, 0.0019), (0.0066, 0.0032), (0.0080, 0.0032), (0.0080, 0.0)]
    for tx in (0.122, 0.146, 0.170):
        parts_3d.append(_uv_gold_enig(translate_mesh(make_lathe_solid(turret_prof, radial_segs=18), tx, SCR_CY - 0.024, pcb_z)))
    tp_v_span = round(0.26 * 1024 * (0.014 / 0.068)) / 1024.0
    tp_plate = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.068, 0.014, 0.0010, 0.00015), 0.146, SCR_CY - 0.035, pcb_z + 0.0005),
            0.146 - 0.034, 0.146 + 0.034, SCR_CY - 0.042, SCR_CY - 0.028,
        ),
        0.26, tp_v_span, 0.26, 0.22,
    )
    parts_3d.append(tp_plate)

    # Rear cooling ribs
    rear_ribs = [
        _uv_obsidian(translate_mesh(_slim_box(0.005, PANEL_H - 0.028, 0.014, 0.0005), -0.140 + i * 0.040, 0.0, BODY_Z_BACK - 0.006))
        for i in range(8)
    ]

    # Lower silkscreen legend apron
    apron_v_span = (0.94 * 1024 / 0.368) * 0.036 / 1024.0
    apron = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.368, 0.036, 0.0020, 0.0003), 0.0, -0.056, BODY_Z_FRONT + 0.0010),
            -0.184, 0.184, -0.074, -0.038,
        ),
        0.94, apron_v_span, 0.03, 0.06,
    )

    mesh_chassis = merge_meshes([*feet, body, pcb_board, *standoffs, bezel, *parts_3d, *rear_ribs, apron])

    # Co-planar Display_Pcb & Glass_Pcb (dot = 1.000000, strictly above pcb_board & bezel)
    pre_screen = translate_mesh(make_display_quad(SCR_W, SCR_H, pcb_z + 0.0005), SCR_CX, SCR_CY, 0.0)
    pre_glass = translate_mesh(
        remap_glass_safe_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, pcb_z + 0.0032)),
        SCR_CX, SCR_CY, 0.0,
    )

    # Tiny emerald power LED jewel strictly inside reserved amber_led UV patch
    mesh_emitter = _uv_amber_led(
        translate_mesh(_slim_box(0.010, 0.0022, 0.0016, 0.0002), -0.172, -0.056, BODY_Z_FRONT + 0.0026)
    )

    # 4 `56`-segment diamond-knurled dark-titanium front rotary controls
    mesh_knob = merge_meshes([
        _uv_titanium(make_diamond_cut_knob(radius=0.0088, depth=0.0150, radial_segs=56, chamfer=0.0005, knurl_amp=0.00032)),
        _uv_gold_pip(translate_mesh(_slim_box(0.0015, 0.0044, 0.0011, 0.00014), 0.0, 0.0035, 0.0076)),
    ])
    mesh_switch = merge_meshes([
        _uv_gold_enig(make_diamond_cut_knob(radius=0.0080, depth=0.0142, radial_segs=56, chamfer=0.0005, knurl_amp=0.00025)),
        _uv_gold_pip(translate_mesh(_slim_box(0.0020, 0.0106, 0.0022, 0.00022), 0.0, 0.0, 0.0075)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("knob", mesh_knob),
        ("switch", mesh_switch),
        ("emitter", mesh_emitter),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"pcb-enig-bus-rta/{nm}")

    verify_uv_and_tilt_hygiene(
        "pcb-enig-bus-rta",
        [
            ("mesh_pcb_chassis", mesh_chassis, False),
            ("mesh_pcb_knob", mesh_knob, False),
            ("mesh_pcb_switch", mesh_switch, False),
            ("mesh_pcb_emitter", mesh_emitter, True),
            ("mesh_pcb_glass", pre_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_pcb_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_pcb_knob", mesh_knob, 0),
        GlbMeshSpec("mesh_pcb_switch", mesh_switch, 0),
        GlbMeshSpec("mesh_pcb_emitter", mesh_emitter, 0),
        GlbMeshSpec("mesh_pcb_display", pre_screen, 1),
        GlbMeshSpec("mesh_pcb_glass", pre_glass, 2),
    ]

    ctrl_z = BODY_Z_FRONT + 0.0094
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Pcb_Emitter", 3, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Pcb", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Pcb", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_BusGain", 1, (0.044, -0.0590, ctrl_z)),
        GlbNodeSpec("Knob_TracePulse", 1, (0.082, -0.0590, ctrl_z)),
        GlbNodeSpec("Knob_SolderGlint", 1, (0.120, -0.0590, ctrl_z)),
        GlbNodeSpec("Switch_Ledger", 2, (0.156, -0.0590, ctrl_z)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "pcb-enig-bus-rta")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"pcb-enig-bus-rta instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "pcb_enig_bus_rta.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] pcb_enig_bus_rta.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_pcb_enig_bus_rta()
