"""Standalone CAD forge script for `nature-biolum-bark`.

Forges `assets/models/nature_biolum_bark.glb` (412 x 160 x 114 mm museum vitrine):
- Sealed museum-grade Precision Noir matte-black anodized aluminum & sapphire desktop vitrine
  with precision satin-titanium corner hex-bolts and dark-tinted side vitrine reveal windows
  (`mat_sapphire_side`, OPAQUE, zero "glass" collision).
- Recessed 3D sculpted furrowed dark redwood bark side shoulders strictly flanking `Display_Vitrine`
  / `Glass_Vitrine` (`dot = 1.000000`, `axis_dot = 1.000000`, zero Z-occlusion).
- Lower-left `PRECISION NOIR` micro-legend and 4 brushed satin-titanium `56`-segment
  diamond-knurled rotary knobs on the lower-right front base:
  `Knob_Foxfire`, `Knob_MossDew`, `Knob_SporeCrest`, `Knob_BarkDepth`.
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
    compute_weighted_normals_and_tangents,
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

TOTAL_W = 0.412
PANEL_H = 0.160
PANEL_HH = PANEL_H * 0.5
BODY_D = 0.114
BODY_Z_FRONT = 0.057
BODY_Z_BACK = BODY_Z_FRONT - BODY_D

SCR_W = 0.312
SCR_H = 0.090
SCR_CX = 0.0
SCR_CY = 0.015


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


def _uv_matte_black(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.03, 0.30, 0.42, 0.80)


def _uv_bark(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.33, 0.62, 0.42, 0.80)


def _uv_titanium(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.65, 0.80, 0.42, 0.60)


def _uv_moss_trim(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.83, 0.97, 0.42, 0.60)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.65, 0.80, 0.63, 0.80)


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


def _make_bark_shoulder(w: float, h: float, d: float, phase: float) -> MeshData:
    """Closed outward-CCW vertical furrowed redwood bark shoulder flank."""
    base = make_beveled_box(w, h, d, bevel=0.0022, segments=2)
    p = base.positions.copy()
    furrow = (
        np.sin(p[:, 0] * 480.0 + np.sin(p[:, 1] * 44.0 + phase) * 1.4) * 0.0018
        + np.cos(p[:, 0] * 920.0 + p[:, 1] * 18.0 + phase * 1.7) * 0.0008
    )
    front_w = np.clip((p[:, 2] + d * 0.5) / max(d, 1e-6), 0.0, 1.0)
    p[:, 2] += furrow * front_w * np.abs(base.normals[:, 2])
    nrm, tan = compute_weighted_normals_and_tangents(p, base.uvs, base.indices)
    return MeshData(p.astype(np.float32), nrm, tan, base.uvs.copy(), base.indices.copy())


def _bake_vitrine_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    micro = _value_noise(uu, vv, 180, 180, 22501)
    bead = 0.6 * _value_noise(uu, vv, 210, 210, 22511) + 0.4 * _value_noise(uu, vv, 95, 95, 22517)
    brush = 0.72 * _value_noise(uu, vv, 5, 340, 22523) + 0.28 * _value_noise(uu, vv, 26, 210, 22531)

    # Matte-black anodized aluminum museum vitrine frame
    r = np.full_like(uu, 0.056) + (bead - 0.5) * 0.011
    g = np.full_like(uu, 0.058) + (bead - 0.5) * 0.011
    b = np.full_like(uu, 0.062) + (bead - 0.5) * 0.012
    rough = np.clip(0.38 + (bead - 0.5) * 0.06, 0.28, 0.46)
    metal = np.full_like(uu, 0.86)
    ao = 0.94 + 0.06 * micro
    h_field = bead * 0.22 + micro * 0.08

    # Deep furrowed dark reddish-umber redwood bark [0.32..0.63] x [0.40..0.82]
    in_bark = (uu >= 0.32) & (uu <= 0.63) & (vv >= 0.40) & (vv <= 0.82)
    fur = 0.5 + 0.5 * np.sin(uu * 240.0 + _value_noise(uu, vv, 18, 12, 22541) * 5.2)
    fib = _value_noise(uu, vv, 160, 24, 22549)
    moss_b = np.clip((vv - 0.70) / 0.12, 0.0, 1.0) * np.clip((micro - 0.45) * 2.5, 0.0, 1.0)
    br = (0.145 * (0.45 + 0.55 * fur) + 0.05 * fib) * (1.0 - moss_b) + 0.04 * moss_b
    bg = (0.074 * (0.45 + 0.55 * fur) + 0.03 * fib) * (1.0 - moss_b) + 0.16 * moss_b
    bb_c = (0.050 * (0.45 + 0.55 * fur) + 0.02 * fib) * (1.0 - moss_b) + 0.09 * moss_b
    r = np.where(in_bark, br, r)
    g = np.where(in_bark, bg, g)
    b = np.where(in_bark, bb_c, b)
    rough = np.where(in_bark, 0.88, rough)
    metal = np.where(in_bark, 0.02, metal)
    ao = np.where(in_bark, 0.65 + 0.35 * fur, ao)
    h_field = np.where(in_bark, fur * 0.72 + fib * 0.25, h_field)

    # Brushed satin-titanium corner hex-bolts & rotary knobs [0.64..0.81] x [0.40..0.61]
    in_ti = (uu >= 0.64) & (uu <= 0.81) & (vv >= 0.40) & (vv <= 0.61)
    r = np.where(in_ti, 0.66 + (brush - 0.5) * 0.05, r)
    g = np.where(in_ti, 0.68 + (brush - 0.5) * 0.05, g)
    b = np.where(in_ti, 0.72 + (brush - 0.5) * 0.05, b)
    rough = np.where(in_ti, 0.22, rough)
    metal = np.where(in_ti, 0.97, metal)

    # Dark forest emerald anodized accent trim [0.82..0.98] x [0.40..0.61]
    in_em = (uu >= 0.82) & (uu <= 0.98) & (vv >= 0.40) & (vv <= 0.61)
    r = np.where(in_em, 0.08, r)
    g = np.where(in_em, 0.30, g)
    b = np.where(in_em, 0.22, b)
    rough = np.where(in_em, 0.26, rough)
    metal = np.where(in_em, 0.88, metal)

    # Elastomer feet [0.64..0.81] x [0.62..0.82]
    in_rub = (uu >= 0.64) & (uu <= 0.81) & (vv >= 0.62) & (vv <= 0.82)
    r = np.where(in_rub, 0.022 + (micro - 0.5) * 0.005, r)
    g = np.where(in_rub, 0.024 + (micro - 0.5) * 0.005, g)
    b = np.where(in_rub, 0.026 + (micro - 0.5) * 0.005, b)
    rough = np.where(in_rub, 0.90, rough)
    metal = np.where(in_rub, 0.02, metal)

    # Bioluminescent cyan-emerald indicator pip [0.82..0.98] x [0.62..0.82]
    in_pip = (uu >= 0.82) & (uu <= 0.98) & (vv >= 0.62) & (vv <= 0.82)
    r = np.where(in_pip, 0.22, r)
    g = np.where(in_pip, 0.96, g)
    b = np.where(in_pip, 0.72, b)
    rough = np.where(in_pip, 0.20, rough)
    metal = np.where(in_pip, 0.14, metal)

    # Lower silkscreen legend strip (380 x 34 mm at y = -0.058)
    strip_w_m = 0.380
    strip_h_m = 0.034
    iso_w = int(round(0.94 * size))
    iso_h = max(36, int(round((iso_w / strip_w_m) * strip_h_m)))
    leg = Image.new("RGBA", (iso_w, iso_h), (14, 15, 17, 255))
    draw = ImageDraw.Draw(leg)
    f_title = _load_font(12)
    f_sub = _load_font(8)
    f_lbl = _load_font(8)

    def dtxt(txt: str, wx: float, wy: float, font, fill) -> None:
        bb = font.getbbox(txt)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        px = ((wx + strip_w_m * 0.5) / strip_w_m) * iso_w - tw * 0.5 - bb[0]
        py = ((strip_h_m * 0.5 - (wy - (-0.058))) / strip_h_m) * iso_h - th * 0.5 - bb[1]
        draw.text((px, py), txt, fill=fill, font=font)

    dtxt("PRECISION NOIR", -0.126, -0.0545, f_title, (238, 240, 240, 255))
    dtxt("MYCELIUM VITRINE  ·  SEQUOIA", -0.106, -0.0655, f_sub, (112, 236, 178, 255))
    for lbl, cx in [("FOXFIRE", 0.034), ("DEW", 0.076), ("SPORE", 0.118), ("BARK", 0.160)]:
        dtxt(lbl, cx, -0.0455, f_lbl, (220, 236, 228, 255))

    leg_np = np.array(leg, dtype=np.float32) / 255.0
    x0_i, y0_i = int(round(0.03 * size)), int(round(0.06 * size))
    r[y0_i:y0_i + iso_h, x0_i:x0_i + iso_w] = leg_np[..., 0]
    g[y0_i:y0_i + iso_h, x0_i:x0_i + iso_w] = leg_np[..., 1]
    b[y0_i:y0_i + iso_h, x0_i:x0_i + iso_w] = leg_np[..., 2]
    metal[y0_i:y0_i + iso_h, x0_i:x0_i + iso_w] = 0.25
    rough[y0_i:y0_i + iso_h, x0_i:x0_i + iso_w] = 0.42

    # Reserved foxfire emerald status jewel [0.31..0.42] x [0.90..0.95]
    in_led = (uu >= 0.31) & (uu <= 0.42) & (vv >= 0.90) & (vv <= 0.95)
    r = np.where(in_led, 0.16, r)
    g = np.where(in_led, 0.98, g)
    b = np.where(in_led, 0.68, b)
    metal = np.where(in_led, 0.02, metal)
    rough = np.where(in_led, 0.14, rough)

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    nx, ny = _height_to_normal_rg(h_field, 0.72)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_sapphire_side_tex(size: int = 128) -> tuple[bytes, bytes]:
    """Dark-tinted opaque sapphire side vitrine pane (zero 'glass' or BLEND collision)."""
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    diag = np.exp(-np.power(((uu * 0.8 + vv * 0.6) - 0.52) / 0.14, 2.0))
    r = 0.026 + 0.085 * diag
    g = 0.056 + 0.145 * diag
    b = 0.072 + 0.165 * diag
    rough = np.full_like(uu, 0.05)
    metal = np.full_like(uu, 0.36)
    ao = np.full_like(uu, 0.96)
    nx, ny = _height_to_normal_rg(np.zeros_like(uu), 0.10)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_nature_biolum_bark() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_vitrine_atlas(1024)
    sap_ar, sap_nm = _bake_sapphire_side_tex(128)
    disp_ar = _utility_png(0.010, 0.014, 0.012, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.86, 0.96, 0.94, 0.06, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    # OPAQUE on mat_sapphire_side; ONLY mat_vitrine_ar_glass contains "glass" / "BLEND".
    materials = [
        GlbMaterialSpec("mat_vitrine_chassis", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_sapphire_side", sap_ar, sap_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_vitrine_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.06, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_vitrine_ar_glass", glass_ar, glass_nm, (0.86, 0.96, 0.94, 0.06), 0.0, 0.018, (0.0, 0.0, 0.0), "BLEND"),
    ]

    feet = [
        _uv_rubber(
            translate_mesh(
                make_chamfered_box(0.036, 0.008, 0.030, 0.001, 0.0008, segments=1),
                sx * 0.164, -PANEL_HH - 0.004, fz,
            )
        )
        for sx in (-1.0, 1.0)
        for fz in (-0.034, 0.030)
    ]

    # Sealed matte-black museum vitrine body
    body = _uv_matte_black(
        translate_mesh(
            make_beveled_box(TOTAL_W - 0.004, PANEL_H, BODY_D, 0.0042, segments=2),
            0.0, 0.0, BODY_Z_FRONT - BODY_D * 0.5,
        )
    )
    # Recessed 3D sculpted dark redwood bark side shoulders flanking Display_Vitrine (x in [-0.190..-0.158], [+0.158..+0.190])
    bark_l = _uv_bark(translate_mesh(_make_bark_shoulder(0.032, 0.092, 0.012, 0.6), -0.174, SCR_CY, BODY_Z_FRONT - 0.001))
    bark_r = _uv_bark(translate_mesh(_make_bark_shoulder(0.032, 0.092, 0.012, 2.9), 0.174, SCR_CY, BODY_Z_FRONT - 0.001))
    bezel = _uv_matte_black(
        make_recessed_bezel_rim(
            SCR_W, SCR_H, rim_w=0.0044, depth=0.009,
            cx=SCR_CX, cy=SCR_CY, cz=BODY_Z_FRONT + 0.0016, chamfer=0.0010,
        )
    )
    # Precision satin-titanium corner hex bolts
    hex_prof = [(0.0, 0.0), (0.0, 0.0036), (0.0024, 0.0036), (0.0028, 0.0026), (0.0028, 0.0)]
    bolts = [
        _uv_titanium(translate_mesh(make_lathe_solid(hex_prof, radial_segs=6), sx * 0.190, sy * 0.066, BODY_Z_FRONT + 0.0004))
        for sx in (-1.0, 1.0)
        for sy in (-1.0, 1.0)
    ]
    # Thin emerald anodized framing trim line
    trim_bar = _uv_moss_trim(translate_mesh(_slim_box(0.382, 0.0022, 0.0024, 0.0002), 0.0, -0.036, BODY_Z_FRONT + 0.0018))
    # Rear ribs
    rear_ribs = [
        _uv_matte_black(translate_mesh(_slim_box(0.005, PANEL_H - 0.030, 0.014, 0.0005), -0.140 + i * 0.040, 0.0, BODY_Z_BACK - 0.006))
        for i in range(8)
    ]

    # Lower silkscreen legend strip
    apron_v_span = (0.94 * 1024 / 0.380) * 0.034 / 1024.0
    apron = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.380, 0.034, 0.0018, 0.0003), 0.0, -0.058, BODY_Z_FRONT + 0.0008),
            -0.190, 0.190, -0.075, -0.041,
        ),
        0.94, apron_v_span, 0.03, 0.06,
    )
    mesh_chassis = merge_meshes([*feet, body, bark_l, bark_r, bezel, *bolts, trim_bar, *rear_ribs, apron])

    # Dark-tinted side vitrine reveal windows (mat_sapphire_side, OPAQUE)
    sap_l = _uv_patch(translate_mesh(_slim_box(0.004, 0.098, 0.078, 0.0008), -(TOTAL_W * 0.5 - 0.001), SCR_CY, -0.002), 0.04, 0.96, 0.04, 0.80)
    sap_r = _uv_patch(translate_mesh(_slim_box(0.004, 0.098, 0.078, 0.0008), (TOTAL_W * 0.5 - 0.001), SCR_CY, -0.002), 0.04, 0.96, 0.04, 0.80)
    mesh_sapphire = merge_meshes([sap_l, sap_r])

    # Co-planar Display_Vitrine + Glass_Vitrine (dot = 1.000000, axis_dot = 1.000000)
    pre_screen = translate_mesh(make_display_quad(SCR_W, SCR_H, BODY_Z_FRONT + 0.0012), SCR_CX, SCR_CY, 0.0)
    pre_glass = translate_mesh(
        remap_glass_safe_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, BODY_Z_FRONT + 0.0046)),
        SCR_CX, SCR_CY, 0.0,
    )

    mesh_emitter = _uv_amber_led(
        translate_mesh(_slim_box(0.009, 0.0022, 0.0016, 0.0002), -0.174, -0.056, BODY_Z_FRONT + 0.0024)
    )

    # 4 brushed satin-titanium 56-segment diamond-knurled rotary knobs on lower-right front base
    mesh_knob = merge_meshes([
        _uv_titanium(make_diamond_cut_knob(radius=0.0092, depth=0.0152, radial_segs=56, chamfer=0.0005, knurl_amp=0.00032)),
        _uv_pip(translate_mesh(_slim_box(0.0015, 0.0045, 0.0011, 0.00014), 0.0, 0.0038, 0.0078)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("sapphire_side", mesh_sapphire),
        ("knob", mesh_knob),
        ("emitter", mesh_emitter),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"nature-biolum-bark/{nm}")

    verify_uv_and_tilt_hygiene(
        "nature-biolum-bark",
        [
            ("mesh_vitrine_chassis", mesh_chassis, False),
            ("mesh_vitrine_sapphire_side", mesh_sapphire, False),
            ("mesh_vitrine_knob", mesh_knob, False),
            ("mesh_vitrine_emitter", mesh_emitter, True),
            ("mesh_vitrine_glass", pre_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_vitrine_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_vitrine_sapphire_side", mesh_sapphire, 1),
        GlbMeshSpec("mesh_vitrine_knob", mesh_knob, 0),
        GlbMeshSpec("mesh_vitrine_emitter", mesh_emitter, 0),
        GlbMeshSpec("mesh_vitrine_display", pre_screen, 2),
        GlbMeshSpec("mesh_vitrine_glass", pre_glass, 3),
    ]

    ctrl_z = BODY_Z_FRONT + 0.0092
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Sapphire_SidePanes", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Vitrine_Emitter", 3, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Vitrine", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Vitrine", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_Foxfire", 2, (0.034, -0.060, ctrl_z)),
        GlbNodeSpec("Knob_MossDew", 2, (0.076, -0.060, ctrl_z)),
        GlbNodeSpec("Knob_SporeCrest", 2, (0.118, -0.060, ctrl_z)),
        GlbNodeSpec("Knob_BarkDepth", 2, (0.160, -0.060, ctrl_z)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "nature-biolum-bark")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"nature-biolum-bark instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "nature_biolum_bark.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] nature_biolum_bark.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_nature_biolum_bark()
