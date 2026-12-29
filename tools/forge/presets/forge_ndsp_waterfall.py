"""Standalone CAD forge script for `ndsp-waterfall` — 3D Perspective Wire-Mesh Spectral Terrain Stage.

Forges `assets/models/ndsp-waterfall.glb` (385 x 185 x 120 mm chamfered gunmetal viewport housing):
- Heavy chamfered gunmetal anodized enclosure with machined cooling fin ribs & deep beveled bezel.
- Open-aperture tall viewport (`330 x 110 mm`, exact 3:1 matching `1536x512` Rgba16Float) behind AR glass.
- Knurled `PITCH ANGLE`, `TIME DEPTH`, and `FLOOR dB` rotary encoders + tactile `HOLD` button.
- Smooth satin lower control apron (`micro <= 0.03`, `roughness ~ 0.62`, `metallic ~ 0.24`) with 1:1 isotropic
  dielectric silkscreen (`metallic = 0.03`, `>= 5.2 mm` margin), legends clear of askew knobs.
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
    make_display_quad,
    make_lathe_solid,
    merge_meshes,
    offset_scale_uv,
    remap_planar_uv_xy,
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise
from cad_lib.uv_linter import verify_uv_and_tilt_hygiene

PANEL_W = 0.385
PANEL_H = 0.185
PANEL_HW = PANEL_W * 0.5
PANEL_HH = PANEL_H * 0.5
CAB_D = 0.120
SCR_W = 0.330
SCR_H = 0.110
SCR_CY = 0.020
SCR_CUTOUT = (-SCR_W * 0.5, SCR_CY - SCR_H * 0.5, SCR_W * 0.5, SCR_CY + SCR_H * 0.5)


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


def _uv_gunmetal(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


def _uv_steel_bezel(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


def _uv_knob(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.15, 0.905)


def _uv_cyan_ink(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.48, 0.905)


def _uv_dark_btn(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.60, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.72, 0.905)


def _uv_bolt(m: MeshData) -> MeshData:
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
        aabbs.append((n.name, pos.min(axis=0) - 0.003, pos.max(axis=0) + 0.003))
    for i in range(len(aabbs)):
        na, mina, maxa = aabbs[i]
        for j in range(i + 1, len(aabbs)):
            nb, minb, maxb = aabbs[j]
            if np.all(mina < maxb) and np.all(maxa > minb):
                raise ValueError(f"{label}: 3D collider AABB overlap between {na} and {nb}")


def _bake_waterfall_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.60 * _value_noise(uu, vv, 10, 260, 15201) + 0.40 * _value_noise(uu, vv, 48, 160, 15203)
    micro = _value_noise(uu, vv, 128, 128, 15207)

    # Top strip [vv < 0.48]: smooth gunmetal lower apron
    r = 0.118 + (micro - 0.5) * 0.008
    g = 0.126 + (micro - 0.5) * 0.008
    b = 0.140 + (micro - 0.5) * 0.009
    rough = np.clip(0.62 + (micro - 0.5) * 0.025, 0.59, 0.65)
    metal = np.full_like(uu, 0.24)
    ao = 0.93 + 0.07 * micro

    # Middle left: chamfered gunmetal anodized aluminum body
    in_body = (vv >= 0.52) & (vv < 0.86) & (uu < 0.48)
    r = np.where(in_body, 0.165 + (streak - 0.5) * 0.024, r)
    g = np.where(in_body, 0.178 + (streak - 0.5) * 0.024, g)
    b = np.where(in_body, 0.200 + (streak - 0.5) * 0.026, b)
    rough = np.where(in_body, np.clip(0.30 + (streak - 0.5) * 0.06, 0.22, 0.38), rough)
    metal = np.where(in_body, 0.89, metal)

    # Middle right: machined brushed steel bezel trim
    in_steel = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_steel, 0.42 + (streak - 0.5) * 0.05, r)
    g = np.where(in_steel, 0.46 + (streak - 0.5) * 0.05, g)
    b = np.where(in_steel, 0.50 + (streak - 0.5) * 0.05, b)
    rough = np.where(in_steel, np.clip(0.24 + (streak - 0.5) * 0.05, 0.17, 0.31), rough)
    metal = np.where(in_steel, 0.95, metal)

    # Safe auxiliary swatch band [0.895..0.955]
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    swatches = [
        (0.14, 0.25, (0.34, 0.38, 0.43), 0.93, 0.24),  # knurled gunmetal encoder
        (0.47, 0.58, (0.14, 0.92, 0.86), 0.18, 0.28),  # cyan index line
        (0.59, 0.70, (0.075, 0.082, 0.095), 0.48, 0.38),  # hold tactile switch
        (0.71, 0.82, (0.030, 0.032, 0.036), 0.04, 0.90),  # elastomer feet
        (0.83, 0.94, (0.76, 0.80, 0.84), 0.96, 0.18),  # hex bezel bolts
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    # 1:1 isotropic dielectric silkscreen strip (360 x 50 mm)
    strip_u_span = 0.94
    strip_w_m = 0.360
    strip_h_m = 0.050
    px_per_m = (strip_u_span * size) / strip_w_m
    iso_w = int(round(strip_u_span * size))
    iso_h = max(16, int(round(px_per_m * strip_h_m)))
    iso_img = Image.new("RGBA", (iso_w, iso_h), (0, 0, 0, 0))
    iso_draw = ImageDraw.Draw(iso_img)
    f_hdr = _load_font(11)
    f_lbl = _load_font(9)

    c_cyan = (62, 238, 224, 255)
    c_frost = (224, 238, 248, 255)
    c_amber = (255, 198, 72, 255)

    def draw_iso(text: str, cx_m: float, cy_m: float, font: ImageFont.FreeTypeFont | ImageFont.ImageFont, fill: tuple[int, int, int, int]) -> None:
        bb = font.getbbox(text)
        tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
        tw_m, th_m = tw_px / px_per_m, th_px / px_per_m
        hw, hh = strip_w_m * 0.5, strip_h_m * 0.5
        if cx_m - tw_m * 0.5 + hw < 0.0052 or hw - (cx_m + tw_m * 0.5) < 0.0052:
            raise ValueError(f"ndsp-waterfall silkscreen '{text}' violates 5.2 mm horizontal margin")
        if cy_m - th_m * 0.5 + hh < 0.0052 or hh - (cy_m + th_m * 0.5) < 0.0052:
            raise ValueError(f"ndsp-waterfall silkscreen '{text}' violates 5.2 mm vertical margin")
        px = ((cx_m + hw) / strip_w_m) * iso_w - tw_px * 0.5 - bb[0]
        py = ((hh - cy_m) / strip_h_m) * iso_h - th_px * 0.5 - bb[1]
        iso_draw.text((px, py), text, fill=fill, font=font)

    # Apron spans y in [-0.089, -0.039] (center y = -0.064).
    # Controls at ctrl_y = -0.074 (cy_m = -0.010, knob top = +0.0002).
    # Legends placed cleanly at cy_m = +0.0072 (7.0 mm clear above knob tops).
    draw_iso("NDSP-WATERFALL  ·  3D PERSPECTIVE MESH TERRAIN", 0.0, 0.0168, f_hdr, c_cyan)
    draw_iso("PITCH ANGLE", -0.128, 0.0072, f_lbl, c_frost)
    draw_iso("TIME DEPTH", -0.042, 0.0072, f_lbl, c_frost)
    draw_iso("FLOOR dB", 0.044, 0.0072, f_lbl, c_frost)
    draw_iso("HOLD", 0.128, 0.0072, f_lbl, c_amber)

    ink_np = np.array(iso_img, dtype=np.float32) / 255.0
    x0_i, y0_i = int(round(0.03 * size)), int(round(0.02 * size))
    x1_i, y1_i = x0_i + ink_np.shape[1], y0_i + ink_np.shape[0]
    a_ink = ink_np[..., 3]
    a_ink_full = np.zeros_like(uu)
    a_ink_full[y0_i:y1_i, x0_i:x1_i] = a_ink

    r[y0_i:y1_i, x0_i:x1_i] = r[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + ink_np[..., 0] * a_ink
    g[y0_i:y1_i, x0_i:x1_i] = g[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + ink_np[..., 1] * a_ink
    b[y0_i:y1_i, x0_i:x1_i] = b[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + ink_np[..., 2] * a_ink
    metal[y0_i:y1_i, x0_i:x1_i] = metal[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + 0.03 * a_ink
    rough[y0_i:y1_i, x0_i:x1_i] = rough[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + 0.65 * a_ink

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    h_field = np.where(vv < 0.48, micro * 0.025 * (1.0 - a_ink_full), streak * 0.60 + micro * 0.40)
    nx, ny = _height_to_normal_rg(h_field, 0.48)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.55 * _value_noise(uu, vv, 14, 14, 15221) + 0.45 * _value_noise(uu, vv, 52, 52, 15227)
    base = 0.035 + (n - 0.5) * 0.010
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.96, base * 1.00, base * 1.06, np.clip(0.88 + (n - 0.5) * 0.08, 0.78, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.25), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def forge_ndsp_waterfall() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_waterfall_atlas(1024)
    bench_ar, bench_nm = _bake_studio_bench(256)
    disp_ar = _utility_png(0.008, 0.016, 0.030, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.030, 0.050, 0.068, 0.12, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_ndsp_waterfall_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.04, 1.0),
        GlbMaterialSpec("mat_ndsp_waterfall_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.12, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_ndsp_waterfall_glass", glass_ar, glass_nm, (0.035, 0.055, 0.072, 0.12), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    plinth = offset_scale_uv(
        translate_mesh(make_beveled_box(0.535, 0.020, 0.310, 0.0022, segments=2), 0.0, -0.1105, -0.010),
        0.78, 0.78, 0.05, 0.05,
    )

    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.036, 0.008, 0.034, 0.001, 0.0008, segments=1), sx * 0.155, -0.0965, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.044, 0.030)
    ]

    bx0, by0, bx1, by1 = SCR_CUTOUT
    cab = _uv_gunmetal(translate_mesh(make_beveled_box(PANEL_W, PANEL_H, CAB_D - 0.018, 0.0046, segments=2), 0.0, 0.0, -0.012))
    side_ribs = [
        _uv_steel_bezel(translate_mesh(_slim_box(0.006, 0.008, CAB_D - 0.038, 0.0006), sx * (PANEL_HW + 0.0015), ry, -0.014))
        for sx in (-1.0, 1.0)
        for ry in (-0.038, -0.014, 0.010, 0.034, 0.058)
    ]
    front_rails = [
        _uv_gunmetal(translate_mesh(make_chamfered_box(PANEL_W, PANEL_HH - by1, 0.020, 0.0028, 0.0014, segments=2), 0.0, 0.5 * (PANEL_HH + by1), 0.040)),
        _uv_gunmetal(translate_mesh(make_chamfered_box(PANEL_W, by0 - (-PANEL_HH), 0.020, 0.0028, 0.0014, segments=2), 0.0, 0.5 * (by0 - PANEL_HH), 0.040)),
        _uv_gunmetal(translate_mesh(make_chamfered_box(bx0 - (-PANEL_HW), SCR_H, 0.020, 0.0024, 0.0014, segments=1), 0.5 * (-PANEL_HW + bx0), SCR_CY, 0.040)),
        _uv_gunmetal(translate_mesh(make_chamfered_box(PANEL_HW - bx1, SCR_H, 0.020, 0.0024, 0.0014, segments=1), 0.5 * (bx1 + PANEL_HW), SCR_CY, 0.040)),
        # Deep chamfered steel viewport bezel
        _uv_steel_bezel(translate_mesh(_slim_box(SCR_W + 0.014, 0.0065, 0.0072, 0.0006), 0.0, by1 + 0.0032, 0.0512)),
        _uv_steel_bezel(translate_mesh(_slim_box(SCR_W + 0.014, 0.0065, 0.0072, 0.0006), 0.0, by0 - 0.0032, 0.0512)),
        _uv_steel_bezel(translate_mesh(_slim_box(0.0065, SCR_H + 0.013, 0.0072, 0.0006), bx0 - 0.0032, SCR_CY, 0.0512)),
        _uv_steel_bezel(translate_mesh(_slim_box(0.0065, SCR_H + 0.013, 0.0072, 0.0006), bx1 + 0.0032, SCR_CY, 0.0512)),
    ]

    hex_prof = [(0.0, 0.0034), (0.0026, 0.0034), (0.0034, 0.0026), (0.0034, 0.0)]
    bolts = [
        _uv_bolt(translate_mesh(make_lathe_solid(hex_prof, radial_segs=6), bx, by, 0.0504))
        for bx in (-0.178, 0.178)
        for by in (-0.072, 0.076)
    ]

    strip_u_span = 0.94
    iso_h = max(16, int(round((strip_u_span * 1024 / 0.360) * 0.050)))
    apron_face = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.360, 0.050, 0.0024, 0.0002), 0.0, -0.064, 0.0504),
            -0.180, 0.180, -0.089, -0.039,
        ),
        strip_u_span, iso_h / 1024.0, 0.03, 0.02,
    )

    mesh_chassis = merge_meshes([*feet, cab, *side_ribs, *front_rails, *bolts, apron_face])

    # Co-planar display & UV-safe glass ([0.65..0.81] x [0.65..0.77])
    pre_screen = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.0458), 0.984, 0.968, 0.008, 0.016),
        0.0, SCR_CY, 0.0,
    )
    pre_glass = translate_mesh(
        offset_scale_uv(_normalize_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0496)), 0.16, 0.12, 0.65, 0.65),
        0.0, SCR_CY, 0.0,
    )

    k_prof = [(-0.002, 0.0102), (0.003, 0.0102), (0.004, 0.0092), (0.012, 0.0090), (0.0138, 0.0076), (0.0138, 0.0)]
    mesh_knob = merge_meshes([
        _uv_knob(make_lathe_solid(k_prof, radial_segs=32, knurl_amp=0.00030, knurl_r_range=(2, 3))),
        _uv_cyan_ink(translate_mesh(_slim_box(0.0014, 0.0038, 0.0010, 0.0001), 0.0, 0.0034, 0.0139)),
    ])
    mesh_btn = merge_meshes([
        _uv_dark_btn(_slim_box(0.026, 0.0102, 0.0050, 0.0004)),
        _uv_cyan_ink(translate_mesh(_slim_box(0.014, 0.0015, 0.0010, 0.0001), 0.0, 0.0022, 0.0026)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("plinth", plinth),
        ("knob", mesh_knob),
        ("btn", mesh_btn),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"ndsp-waterfall/{nm}")

    verify_uv_and_tilt_hygiene(
        "ndsp-waterfall",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_studio_slate", plinth, False),
            ("mesh_knob_ndsp_waterfall", mesh_knob, False),
            ("mesh_btn_ndsp_waterfall", mesh_btn, False),
            ("mesh_ndsp_waterfall_glass", pre_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_studio_slate", plinth, 1),
        GlbMeshSpec("mesh_knob_ndsp_waterfall", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_ndsp_waterfall", mesh_btn, 0),
        GlbMeshSpec("mesh_ndsp_waterfall_display", pre_screen, 2),
        GlbMeshSpec("mesh_ndsp_waterfall_glass", pre_glass, 3),
    ]

    ctrl_y = -0.074
    ctrl_z = 0.0534
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_NdspWaterfall", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_NdspWaterfall", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_WfPitch", 2, (-0.128, ctrl_y, ctrl_z)),
        GlbNodeSpec("Knob_WfDepth", 2, (-0.042, ctrl_y, ctrl_z)),
        GlbNodeSpec("Knob_WfFloor", 2, (0.044, ctrl_y, ctrl_z)),
        GlbNodeSpec("Button_WfHold", 3, (0.128, ctrl_y, ctrl_z - 0.001)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "ndsp-waterfall")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"ndsp-waterfall instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "ndsp-waterfall.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] ndsp-waterfall.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_ndsp_waterfall()
