"""Standalone CAD forge script for 1999 Nissan Skyline GT-R BNR34 Polyphony Digital MFD (DSP RTA Mode).

Authentic upper-dash hooded MFD pod:
- Sculpted matte dark-charcoal soft-touch R34 upper dashboard binnacle hood & sun-visor brow.
- Tilted brushed metallic-grey inner MFD bezel framing recessed 5.8" (138 x 55.2 mm, 2.5:1) TFT screen.
- Physical bottom row of 5 tactile rectangular buttons (`DISP`, `MODE`, `PEAK`, `SCALE`, `EQ`)
  plus right sculpted enterprise multi-directional `JOYSTICK` selector.
- Zero speed/RPM/boost gauges: dedicated strictly to Polyphony Digital DSP Audio RTA telemetry.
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
    make_lathe_solid,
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

BEZEL_HW = 0.096
BEZEL_HH = 0.052
TFT_CUTOUT = (-0.0698, -0.0188, 0.0698, 0.0378)

MFD_BUTTONS = [
    ("Button_Disp", -0.072),
    ("Button_Mode", -0.046),
    ("Button_Peak", -0.020),
    ("Button_Scale", 0.006),
    ("Button_Eq", 0.032),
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


def _uv_dash(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.43, 0.31, 0.025, 0.53)


def _uv_slate(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.43, 0.31, 0.535, 0.53)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.075, 0.04, 0.02, 0.905)


def _uv_amber_led(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.325, 0.905)


def _uv_metallic_grey(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.505, 0.905)


def _uv_btn_dark(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.665, 0.905)


def _uv_dark_recess(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.10, 0.04, 0.825, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.00024) -> MeshData:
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
    cutout: tuple[float, float, float, float],
    min_clearance_m: float = 0.0051,
) -> None:
    def wx_to_px(x_m: float) -> float:
        return (0.012 + ((x_m + BEZEL_HW) / (2.0 * BEZEL_HW)) * 0.976) * size

    def wy_to_py(y_m: float) -> float:
        return (0.012 + ((BEZEL_HH - y_m) / (2.0 * BEZEL_HH)) * 0.464) * size

    bb = font.getbbox(text)
    tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
    tw_m = (tw_px / size) * ((2.0 * BEZEL_HW) / 0.976)
    th_m = (th_px / size) * ((2.0 * BEZEL_HH) / 0.464)
    x0, x1 = cx_m - tw_m * 0.5, cx_m + tw_m * 0.5
    y0, y1 = cy_m - th_m * 0.5, cy_m + th_m * 0.5

    if (
        x0 + BEZEL_HW < min_clearance_m
        or BEZEL_HW - x1 < min_clearance_m
        or y0 + BEZEL_HH < min_clearance_m
        or BEZEL_HH - y1 < min_clearance_m
    ):
        raise ValueError(f"r34mfd silkscreen '{text}' too close to outer bezel edge: ({x0:.4f},{y0:.4f})-({x1:.4f},{y1:.4f})")

    bx0, by0, bx1, by1 = cutout
    dx = max(bx0 - x1, x0 - bx1, 0.0)
    dy = max(by0 - y1, y0 - by1, 0.0)
    dist = math.hypot(dx, dy)
    if dist < min_clearance_m:
        raise ValueError(f"r34mfd silkscreen '{text}' cutout clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm")

    draw.text(
        (wx_to_px(cx_m) - tw_px * 0.5 - bb[0], wy_to_py(cy_m) - th_px * 0.5 - bb[1]),
        text,
        fill=fill,
        font=font,
    )


def _bake_r34_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    u_f = (uu - 0.012) / 0.976
    v_f = (vv - 0.012) / 0.464
    wx = u_f * (2.0 * BEZEL_HW) - BEZEL_HW
    wy = BEZEL_HH - v_f * (2.0 * BEZEL_HH)

    # Signature BNR34 metallic silver-grey inner MFD bezel
    brush = 0.56 * _value_noise(uu, vv, 12, 512, 3401) + 0.44 * _value_noise(uu, vv, 32, 512, 3407)
    micro = _value_noise(uu, vv, 160, 160, 3413)
    base = 0.30 + (brush - 0.5) * 0.040 + (micro - 0.5) * 0.010
    r, g, b = base * 0.96, base * 0.99, base * 1.04
    rough = np.clip(0.30 + (brush - 0.5) * 0.08, 0.20, 0.42)
    metal = np.full_like(uu, 0.86)
    ao = 0.95 + 0.05 * micro

    # Dark cavity behind 5.8" TFT
    in_tft = (wx > TFT_CUTOUT[0]) & (wx < TFT_CUTOUT[2]) & (wy > TFT_CUTOUT[1]) & (wy < TFT_CUTOUT[3]) & (vv < 0.49)
    r = np.where(in_tft, 0.008, r)
    g = np.where(in_tft, 0.010, g)
    b = np.where(in_tft, 0.014, b)
    ao = np.where(in_tft, 0.20, ao)

    # Bottom-left island: Matte dark-charcoal R34 soft-touch upper dash vinyl
    is_dash = (uu >= 0.012) & (uu <= 0.475) & (vv >= 0.515) & (vv <= 0.865)
    pebble = 0.54 * _value_noise(uu, vv, 96, 96, 3433) + 0.30 * _value_noise(uu, vv, 192, 192, 3449) + 0.16 * micro
    r = np.where(is_dash, 0.040 + pebble * 0.022, r)
    g = np.where(is_dash, 0.043 + pebble * 0.022, g)
    b = np.where(is_dash, 0.049 + pebble * 0.024, b)
    rough = np.where(is_dash, np.clip(0.76 + (pebble - 0.5) * 0.12, 0.62, 0.90), rough)
    metal = np.where(is_dash, 0.02, metal)

    # Bottom-right island: Dark slate studio base
    is_slate = (uu >= 0.515) & (uu <= 0.985) & (vv >= 0.515) & (vv <= 0.865)
    s_fbm = 0.65 * _value_noise(uu, vv, 24, 24, 3457) + 0.35 * _value_noise(uu, vv, 72, 72, 3461)
    r = np.where(is_slate, 0.042 + s_fbm * 0.020, r)
    g = np.where(is_slate, 0.045 + s_fbm * 0.020, g)
    b = np.where(is_slate, 0.052 + s_fbm * 0.022, b)
    rough = np.where(is_slate, 0.85, rough)
    metal = np.where(is_slate, 0.04, metal)

    # Swatch strip vv in [0.895..0.955] (>= 8px UV gutter)
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    in_jw = in_sw & (uu >= 0.015) & (uu <= 0.105)
    r = np.where(in_jw, 0.96, r)
    g = np.where(in_jw, 0.72, g)
    b = np.where(in_jw, 0.16, b)
    rough = np.where(in_jw, 0.22, rough)
    metal = np.where(in_jw, 0.08, metal)

    in_am = in_sw & (uu >= 0.305) & (uu <= 0.435)
    r = np.where(in_am, 0.98, r)
    g = np.where(in_am, 0.62, g)
    b = np.where(in_am, 0.10, b)
    rough = np.where(in_am, 0.16, rough)
    metal = np.where(in_am, 0.04, metal)

    in_mg = in_sw & (uu >= 0.495) & (uu <= 0.605)
    mg_v = 0.38 + (brush - 0.5) * 0.06
    r = np.where(in_mg, mg_v * 0.97, r)
    g = np.where(in_mg, mg_v * 0.99, g)
    b = np.where(in_mg, mg_v * 1.04, b)
    rough = np.where(in_mg, 0.26, rough)
    metal = np.where(in_mg, 0.88, metal)

    in_bt = in_sw & (uu >= 0.655) & (uu <= 0.765)
    r = np.where(in_bt, 0.11 + (micro - 0.5) * 0.02, r)
    g = np.where(in_bt, 0.12 + (micro - 0.5) * 0.02, g)
    b = np.where(in_bt, 0.14 + (micro - 0.5) * 0.02, b)
    rough = np.where(in_bt, 0.38, rough)
    metal = np.where(in_bt, 0.32, metal)

    in_dk = in_sw & (uu >= 0.815) & (uu <= 0.935)
    r = np.where(in_dk, 0.012, r)
    g = np.where(in_dk, 0.015, g)
    b = np.where(in_dk, 0.020, b)
    rough = np.where(in_dk, 0.84, rough)
    metal = np.where(in_dk, 0.06, metal)

    h_all = np.where(is_dash, pebble * 0.85, np.where(is_slate, s_fbm * 0.28, brush * 0.58 + micro * 0.42))
    ar_img = Image.fromarray(_pack_rgba8(r, g, b, rough), mode="RGBA")
    draw = ImageDraw.Draw(ar_img)
    f_hdr = _load_font(12)
    amber_ink = (255, 192, 64, 244)
    stencil_ink = (242, 246, 250, 244)
    _draw_silkscreen_checked(draw, size, "BNR34   MULTI FUNCTION DISPLAY", -0.020, 0.0452, f_hdr, stencil_ink, TFT_CUTOUT)
    _draw_silkscreen_checked(draw, size, "DSP RTA", 0.060, 0.0452, f_hdr, amber_ink, TFT_CUTOUT)

    buf = io.BytesIO()
    ar_img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.46)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_auto8_r34mfd() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_r34_atlas(1024)
    disp_ar = _utility_png(0.008, 0.010, 0.014, 0.14, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.01, 0.015, 0.025, 0.16, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_r34_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_r34_controls", atlas_ar, atlas_nm, (0.98, 0.99, 1.0, 1.0), 0.72, 0.30),
        GlbMaterialSpec("mat_display_tft", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.14, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_optical_glass", glass_ar, glass_nm, (0.01, 0.015, 0.025, 0.13), 0.0, 0.02, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # Upper-dash studio plinth + sculpted BNR34 hooded binnacle pod
    plinth = _uv_slate(translate_mesh(make_chamfered_box(0.360, 0.014, 0.256, top_front_chamfer=0.0028, bevel=0.0014, segments=2), 0.0, -0.072, -0.048))
    hood_main = _uv_dash(translate_mesh(make_chamfered_box(0.252, 0.124, 0.154, top_front_chamfer=0.018, bevel=0.0045, segments=2), 0.0, 0.002, -0.074))
    hood_brow = _uv_dash(translate_mesh(make_chamfered_box(0.252, 0.015, 0.056, top_front_chamfer=0.007, bevel=0.003, segments=2), 0.0, 0.057, 0.008))
    hood_lip = _uv_dash(translate_mesh(make_chamfered_box(0.252, 0.016, 0.040, top_front_chamfer=0.004, bevel=0.002, segments=2), 0.0, -0.057, 0.004))
    cowl_l = _uv_dash(translate_mesh(make_battered_slab(0.032, 0.026, 0.114, 0.052, x_batter_top=-0.003, bevel=0.003, segments=2), -0.110, 0.002, 0.006))
    cowl_r = _uv_dash(translate_mesh(make_battered_slab(0.032, 0.026, 0.114, 0.052, x_batter_top=0.003, bevel=0.003, segments=2), 0.110, 0.002, 0.006))
    cavity_liner = _uv_dark_recess(translate_mesh(_slim_box(0.198, 0.108, 0.010, 0.0010), 0.0, 0.0, 0.0052))

    def _bz_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -BEZEL_HW, BEZEL_HW, -BEZEL_HH, BEZEL_HH), 0.976, 0.464, 0.012, 0.012)

    bz_back = _bz_uv(translate_mesh(make_chamfered_box(0.192, 0.104, 0.010, top_front_chamfer=0.0014, bevel=0.0005, segments=2), 0.0, 0.0, 0.0056))
    f_top = _bz_uv(translate_mesh(_slim_box(0.192, 0.0142, 0.0044, 0.0002), 0.0, 0.0449, 0.0125))
    f_bot = _bz_uv(translate_mesh(_slim_box(0.192, 0.0332, 0.0044, 0.0002), 0.0, -0.0354, 0.0125))
    f_l = _bz_uv(translate_mesh(_slim_box(0.0262, 0.0566, 0.0044, 0.0002), -0.0829, 0.0095, 0.0125))
    f_r = _bz_uv(translate_mesh(_slim_box(0.0262, 0.0566, 0.0044, 0.0002), 0.0829, 0.0095, 0.0125))

    # Recessed dark anti-glare inner TFT surround
    tft_bezel = _uv_dark_recess(
        make_recessed_bezel_rim(0.1380, 0.0552, rim_w=0.0018, depth=0.0032, cx=0.0, cy=0.0095, cz=0.0140, chamfer=0.0004)
    )

    # Amber-accented joystick ring collar
    joy_col = _uv_amber_led(translate_mesh(make_lathe_solid([(-0.001, 0.0102), (0.0016, 0.0102), (0.0016, 0.0086), (-0.001, 0.0086)], radial_segs=56), 0.068, -0.0355, 0.0148))

    mesh_chassis = merge_meshes([
        plinth, hood_main, hood_brow, hood_lip, cowl_l, cowl_r, cavity_liner,
        bz_back, f_top, f_bot, f_l, f_r, tft_bezel,
    ])
    assert_ccw_outward(mesh_chassis, "auto8-r34mfd/mesh_chassis")
    assert_ccw_outward(joy_col, "auto8-r34mfd/mesh_accent_emitter")

    # Rectangular tactile MFD button with slim amber indicator bar
    b_body = _uv_btn_dark(_slim_box(0.0140, 0.0056, 0.0034, 0.00038))
    b_bar = _uv_jewel(translate_mesh(_slim_box(0.0094, 0.0010, 0.0008, 0.0001), 0.0, 0.0014, 0.0018))
    mesh_btn = merge_meshes([b_body, b_bar])
    assert_ccw_outward(mesh_btn, "auto8-r34mfd/mesh_btn")

    # Sculpted BNR34 multi-directional enterprise joystick knob
    j_prof = [(-0.0038, 0.0078), (0.0032, 0.0078), (0.0052, 0.0066), (0.0058, 0.0044), (0.0054, 0.0016), (0.0056, 0.0)]
    j_body = _uv_btn_dark(make_lathe_solid(j_prof, radial_segs=56, knurl_amp=0.00016, knurl_r_range=(0, 1)))
    j_ring = _uv_metallic_grey(translate_mesh(make_lathe_solid([(0.0, 0.0048), (0.0008, 0.0048), (0.0008, 0.0032), (0.0, 0.0032)], radial_segs=56), 0.0, 0.0, 0.0055))
    j_pip = _uv_amber_led(translate_mesh(_slim_box(0.0014, 0.0022, 0.0009, 0.0001), 0.0, 0.0040, 0.0058))
    mesh_joy = merge_meshes([j_body, j_ring, j_pip])
    assert_ccw_outward(mesh_joy, "auto8-r34mfd/mesh_joy")

    # 5.8" (138 x 55.2 mm, exact 2.5:1) TFT screen + anti-reflective glass pane
    mesh_tft = offset_scale_uv(make_display_quad(0.138, 0.0552, 0.0), 0.984, 0.968, 0.008, 0.016)
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.1392, 0.0560, 0.0))
    assert_ccw_outward(mesh_tft, "auto8-r34mfd/mesh_tft")
    assert_ccw_outward(mesh_glass, "auto8-r34mfd/mesh_glass")

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_btn_cap", mesh_btn, 1),
        GlbMeshSpec("mesh_joy_cap", mesh_joy, 1),
        GlbMeshSpec("mesh_tft_display", mesh_tft, 2),
        GlbMeshSpec("mesh_optical_glass", mesh_glass, 3),
        GlbMeshSpec("mesh_accent_emitter", joy_col, 1),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Accent_Emitter", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_TFT", 3, (0.0, 0.0095, 0.0114)),
        GlbNodeSpec("Glass_Front_Pane", 4, (0.0, 0.0095, 0.0144)),
        GlbNodeSpec("Knob_Joystick", 2, (0.068, -0.0355, 0.0184)),
        *[GlbNodeSpec(name, 1, (bx, -0.0355, 0.0162)) for name, bx in MFD_BUTTONS],
    ]

    verify_uv_and_tilt_hygiene(
        "auto8-r34mfd",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_accent_emitter", joy_col, True),
            ("b_body", b_body, False),
            ("b_bar", b_bar, True),
            ("j_body", j_body, False),
            ("j_ring", j_ring, False),
            ("j_pip", j_pip, True),
            ("mesh_optical_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_tft, 0.0, 0.0095, 0.0114),
        pre_tilt_glass=translate_mesh(mesh_glass, 0.0, 0.0095, 0.0144),
    )
    _assert_no_collider_overlap(meshes, nodes, "auto8-r34mfd")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"auto8-r34mfd instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "auto8-r34mfd.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] auto8-r34mfd.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_auto8_r34mfd()
