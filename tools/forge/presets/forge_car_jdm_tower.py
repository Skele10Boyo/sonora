"""Standalone CAD forge script for 1992 JDM Bubble-Era Triple-DIN Center Console Spectrum Tower.

Architecture (`180 x 150 mm` Triple-DIN angled JDM waterfall console):
- Dark stitched dash vinyl waterfall housing + brushed titanium trim frame + dark slate plinth.
- Top Bay:    Digital Quartz AM/FM/CD Master Tuner VFD + motorized rotary volume knob (amber-green halo)
              + 4 source/tuning tactile keys.
- Middle Bay: Dedicated 13-band panoramic bi-color turquoise-emerald/coral VFD graphic spectrum analyzer
              + 4 DSP soundfield pads (`HALL`, `LIVE`, `STUDIO`, `BASS DRIVE`).
- Bottom Bay: Matching motorized cassette/MD slave deck with illuminated emerald slot guide + L/R peak VFD.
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

TOWER_HW = 0.090
TOWER_HH = 0.075

TOP_BEZEL = (-0.0658, 0.0425, 0.0218, 0.0575)
MID_BEZEL = (-0.0718, -0.0078, 0.0718, 0.0182)
BOT_BEZEL = (0.0112, -0.0510, 0.0768, -0.0350)

TOP_KEYS = [
    ("Button_Source", -0.060),
    ("Button_BandPrev", -0.028),
    ("Button_BandNext", 0.004),
    ("Button_Defeat", 0.036),
]
MID_PADS = [
    ("Button_Hall", -0.054),
    ("Button_Live", -0.018),
    ("Button_Studio", 0.018),
    ("Button_BassDrive", 0.054),
]
BOT_KEYS = [
    ("Button_TrackPrev", -0.054),
    ("Button_TrackNext", -0.018),
    ("Button_Flat", 0.018),
    ("Button_Surround", 0.054),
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


def _uv_vinyl(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.43, 0.31, 0.025, 0.53)


def _uv_slate(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.43, 0.31, 0.535, 0.53)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.075, 0.04, 0.02, 0.905)


def _uv_halo_amber_green(m: MeshData) -> MeshData:
    # Self-lit amber-green swatch u in [0.305..0.360], v in [0.905..0.945]
    return offset_scale_uv(_normalize_uv(m), 0.045, 0.04, 0.310, 0.905)


def _uv_slot_emerald(m: MeshData) -> MeshData:
    # Self-lit emerald MD/tape slot guide swatch u in [0.375..0.430], v in [0.905..0.945]
    return offset_scale_uv(_normalize_uv(m), 0.045, 0.04, 0.380, 0.905)


def _uv_titanium(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.505, 0.905)


def _uv_gunmetal(m: MeshData) -> MeshData:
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
    bezels: list[tuple[float, float, float, float]],
    min_clearance_m: float = 0.0051,
) -> None:
    def wx_to_px(x_m: float) -> float:
        return (0.012 + ((x_m + TOWER_HW) / (2.0 * TOWER_HW)) * 0.976) * size

    def wy_to_py(y_m: float) -> float:
        return (0.012 + ((TOWER_HH - y_m) / (2.0 * TOWER_HH)) * 0.464) * size

    bb = font.getbbox(text)
    tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
    tw_m = (tw_px / size) * ((2.0 * TOWER_HW) / 0.976)
    th_m = (th_px / size) * ((2.0 * TOWER_HH) / 0.464)
    x0, x1 = cx_m - tw_m * 0.5, cx_m + tw_m * 0.5
    y0, y1 = cy_m - th_m * 0.5, cy_m + th_m * 0.5

    if (
        x0 + TOWER_HW < min_clearance_m
        or TOWER_HW - x1 < min_clearance_m
        or y0 + TOWER_HH < min_clearance_m
        or TOWER_HH - y1 < min_clearance_m
    ):
        raise ValueError(f"jdm-tower silkscreen '{text}' too close to outer edge: ({x0:.4f},{y0:.4f})-({x1:.4f},{y1:.4f})")

    for bx0, by0, bx1, by1 in bezels:
        dx = max(bx0 - x1, x0 - bx1, 0.0)
        dy = max(by0 - y1, y0 - by1, 0.0)
        dist = math.hypot(dx, dy)
        if dist < min_clearance_m:
            raise ValueError(f"jdm-tower silkscreen '{text}' bezel clearance {dist*1000:.2f} mm < {min_clearance_m*1000:.2f} mm")

    draw.text(
        (wx_to_px(cx_m) - tw_px * 0.5 - bb[0], wy_to_py(cy_m) - th_px * 0.5 - bb[1]),
        text,
        fill=fill,
        font=font,
    )


def _bake_jdm_tower_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    u_f = (uu - 0.012) / 0.976
    v_f = (vv - 0.012) / 0.464
    wx = u_f * (2.0 * TOWER_HW) - TOWER_HW
    wy = TOWER_HH - v_f * (2.0 * TOWER_HH)

    # Fine brushed gunmetal-titanium faceplate for the 3 stacked DIN bays
    brush = 0.55 * _value_noise(uu, vv, 10, 512, 1992) + 0.45 * _value_noise(uu, vv, 28, 512, 1993)
    micro = _value_noise(uu, vv, 160, 160, 1997)
    base = 0.145 + (brush - 0.5) * 0.032 + (micro - 0.5) * 0.008
    r, g, b = base * 0.94, base * 0.97, base * 1.04
    rough = np.clip(0.32 + (brush - 0.5) * 0.09, 0.22, 0.46)
    metal = np.full_like(uu, 0.88)
    ao = 0.94 + 0.06 * micro

    # Horizontal seam grooves separating Top / Middle / Bottom DIN bays
    seam = ((np.abs(wy - 0.025) < 0.0012) | (np.abs(wy + 0.025) < 0.0012)) & (vv < 0.49)
    r = np.where(seam, 0.015, r)
    g = np.where(seam, 0.018, g)
    b = np.where(seam, 0.022, b)
    ao = np.where(seam, 0.28, ao)

    # Dark cavity recesses behind all 3 VFD windows
    for bx0, by0, bx1, by1 in (TOP_BEZEL, MID_BEZEL, BOT_BEZEL):
        in_win = (wx > bx0) & (wx < bx1) & (wy > by0) & (wy < by1) & (vv < 0.49)
        r = np.where(in_win, 0.005, r)
        g = np.where(in_win, 0.010, g)
        b = np.where(in_win, 0.014, b)
        ao = np.where(in_win, 0.18, ao)

    # Bottom-left island (u in [0.012..0.475], v in [0.515..0.865]): Dark stitched JDM dash vinyl
    is_vinyl = (uu >= 0.012) & (uu <= 0.475) & (vv >= 0.515) & (vv <= 0.865)
    pebble = 0.50 * _value_noise(uu, vv, 92, 92, 1999) + 0.32 * _value_noise(uu, vv, 184, 184, 2003) + 0.18 * micro
    stitch_band = (np.abs(uu - 0.045) < 0.0022) | (np.abs(uu - 0.442) < 0.0022)
    stitch_dash = ((vv * 110.0) % 1.0) < 0.52
    is_stitch = is_vinyl & stitch_band & stitch_dash
    r = np.where(is_vinyl, 0.036 + pebble * 0.020, r)
    g = np.where(is_vinyl, 0.039 + pebble * 0.020, g)
    b = np.where(is_vinyl, 0.046 + pebble * 0.022, b)
    r = np.where(is_stitch, 0.28, r)
    g = np.where(is_stitch, 0.29, g)
    b = np.where(is_stitch, 0.32, b)
    rough = np.where(is_vinyl, np.clip(0.68 + (pebble - 0.5) * 0.14, 0.52, 0.84), rough)
    metal = np.where(is_vinyl, 0.03, metal)

    # Bottom-right island (u in [0.515..0.985], v in [0.515..0.865]): Dark studio slate plinth
    is_slate = (uu >= 0.515) & (uu <= 0.985) & (vv >= 0.515) & (vv <= 0.865)
    s_fbm = 0.65 * _value_noise(uu, vv, 24, 24, 2011) + 0.35 * _value_noise(uu, vv, 72, 72, 2017)
    r = np.where(is_slate, 0.040 + s_fbm * 0.022, r)
    g = np.where(is_slate, 0.044 + s_fbm * 0.022, g)
    b = np.where(is_slate, 0.052 + s_fbm * 0.024, b)
    rough = np.where(is_slate, 0.84, rough)
    metal = np.where(is_slate, 0.05, metal)

    # Swatch strip in vv in [0.895..0.955] (>= 8px UV wrap gutter from bottom edge)
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    # Active jewel emerald swatch
    in_jw = in_sw & (uu >= 0.015) & (uu <= 0.105)
    r = np.where(in_jw, 0.09, r)
    g = np.where(in_jw, 0.92, g)
    b = np.where(in_jw, 0.68, b)
    rough = np.where(in_jw, 0.22, rough)
    metal = np.where(in_jw, 0.08, metal)

    # Amber-green constant self-lit volume halo swatch
    in_ag = in_sw & (uu >= 0.305) & (uu <= 0.365)
    r = np.where(in_ag, 0.66, r)
    g = np.where(in_ag, 0.88, g)
    b = np.where(in_ag, 0.18, b)
    rough = np.where(in_ag, 0.16, rough)
    metal = np.where(in_ag, 0.05, metal)

    # Emerald constant self-lit MD/cassette slot guide swatch
    in_em = in_sw & (uu >= 0.375) & (uu <= 0.435)
    r = np.where(in_em, 0.14, r)
    g = np.where(in_em, 0.94, g)
    b = np.where(in_em, 0.66, b)
    rough = np.where(in_em, 0.16, rough)
    metal = np.where(in_em, 0.05, metal)

    # Brushed titanium trim swatch
    in_ti = in_sw & (uu >= 0.495) & (uu <= 0.605)
    ti_v = 0.44 + (brush - 0.5) * 0.09
    r = np.where(in_ti, ti_v * 0.98, r)
    g = np.where(in_ti, ti_v * 1.00, g)
    b = np.where(in_ti, ti_v * 1.05, b)
    rough = np.where(in_ti, 0.24, rough)
    metal = np.where(in_ti, 0.96, metal)

    # Dark anodized gunmetal button swatch
    in_gm = in_sw & (uu >= 0.655) & (uu <= 0.765)
    gm_v = 0.12 + (micro - 0.5) * 0.02
    r = np.where(in_gm, gm_v * 0.96, r)
    g = np.where(in_gm, gm_v * 0.98, g)
    b = np.where(in_gm, gm_v * 1.04, b)
    rough = np.where(in_gm, 0.34, rough)
    metal = np.where(in_gm, 0.85, metal)

    # Dark recess swatch
    in_dk = in_sw & (uu >= 0.815) & (uu <= 0.935)
    r = np.where(in_dk, 0.012, r)
    g = np.where(in_dk, 0.014, g)
    b = np.where(in_dk, 0.018, b)
    rough = np.where(in_dk, 0.82, rough)
    metal = np.where(in_dk, 0.08, metal)

    h_all = np.where(is_vinyl, pebble * 0.85, np.where(is_slate, s_fbm * 0.28, brush * 0.62 + micro * 0.38))
    ar_img = Image.fromarray(_pack_rgba8(r, g, b, rough), mode="RGBA")
    draw = ImageDraw.Draw(ar_img)
    f_hdr = _load_font(12)
    f_sm = _load_font(9)
    em_ink = (96, 240, 204, 240)
    white_ink = (232, 238, 246, 238)
    _draw_silkscreen_checked(draw, size, "QUARTZ MASTER · CD/TUNER", -0.020, 0.0662, f_hdr, white_ink, [TOP_BEZEL, MID_BEZEL, BOT_BEZEL])
    _draw_silkscreen_checked(draw, size, "MD / TAPE LOGIC", -0.036, -0.0312, f_sm, em_ink, [TOP_BEZEL, MID_BEZEL, BOT_BEZEL])

    buf = io.BytesIO()
    ar_img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.44)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_car_jdm_tower() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_jdm_tower_atlas(1024)
    disp_ar = _utility_png(0.004, 0.008, 0.014, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.01, 0.02, 0.03, 0.15, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_jdm_tower_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_jdm_titanium", atlas_ar, atlas_nm, (0.96, 0.98, 1.0, 1.0), 0.95, 0.24),
        GlbMaterialSpec("mat_display_vfd", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.12, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_optical_glass", glass_ar, glass_nm, (0.01, 0.02, 0.03, 0.14), 0.0, 0.02, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # Studio slate plinth + angled Bubble-Era stitched vinyl triple-DIN console housing
    plinth = _uv_slate(translate_mesh(make_chamfered_box(0.356, 0.014, 0.256, top_front_chamfer=0.0028, bevel=0.0014, segments=2), 0.0, -0.098, -0.048))
    pod_core = _uv_vinyl(translate_mesh(make_chamfered_box(0.248, 0.178, 0.144, top_front_chamfer=0.014, bevel=0.0035, segments=2), 0.0, -0.002, -0.072))
    pod_brow = _uv_vinyl(translate_mesh(make_chamfered_box(0.248, 0.014, 0.038, top_front_chamfer=0.005, bevel=0.0022, segments=2), 0.0, 0.082, 0.002))
    pod_lip = _uv_vinyl(translate_mesh(make_chamfered_box(0.248, 0.016, 0.032, top_front_chamfer=0.004, bevel=0.002, segments=2), 0.0, -0.083, 0.002))
    cheek_l = _uv_vinyl(translate_mesh(make_battered_slab(0.034, 0.028, 0.168, 0.036, x_batter_top=-0.002, bevel=0.0022, segments=2), -0.107, -0.002, 0.001))
    cheek_r = _uv_vinyl(translate_mesh(make_battered_slab(0.034, 0.028, 0.168, 0.036, x_batter_top=0.002, bevel=0.0022, segments=2), 0.107, -0.002, 0.001))
    collar = _uv_dark_recess(translate_mesh(_slim_box(0.188, 0.156, 0.008, 0.0008), 0.0, 0.0, 0.0055))

    def _tower_uv(m: MeshData) -> MeshData:
        return offset_scale_uv(remap_planar_uv_xy(m, -TOWER_HW, TOWER_HW, -TOWER_HH, TOWER_HH), 0.976, 0.464, 0.012, 0.012)

    # 3 Stacked 180 x 50 mm DIN Bay faceplates with crisp titanium trim strips
    bay_top_back = _tower_uv(translate_mesh(make_chamfered_box(0.180, 0.049, 0.010, top_front_chamfer=0.0012, bevel=0.0004, segments=2), 0.0, 0.050, 0.0052))
    bay_mid_back = _tower_uv(translate_mesh(make_chamfered_box(0.180, 0.049, 0.010, top_front_chamfer=0.0012, bevel=0.0004, segments=2), 0.0, 0.000, 0.0052))
    bay_bot_back = _tower_uv(translate_mesh(make_chamfered_box(0.180, 0.049, 0.010, top_front_chamfer=0.0012, bevel=0.0004, segments=2), 0.0, -0.050, 0.0052))

    # Top bay raised surrounds around TOP_BEZEL (-0.0658..0.0218, 0.0425..0.0575)
    t_top = _tower_uv(translate_mesh(_slim_box(0.180, 0.0170, 0.0042, 0.00018), 0.0, 0.0660, 0.0123))
    t_bot = _tower_uv(translate_mesh(_slim_box(0.180, 0.0170, 0.0042, 0.00018), 0.0, 0.0340, 0.0123))
    t_l = _tower_uv(translate_mesh(_slim_box(0.0242, 0.0150, 0.0042, 0.00015), -0.0779, 0.0500, 0.0123))
    t_r = _tower_uv(translate_mesh(_slim_box(0.0682, 0.0150, 0.0042, 0.00015), 0.0559, 0.0500, 0.0123))

    # Middle bay raised surrounds around MID_BEZEL (-0.0718..0.0718, -0.0078..0.0182)
    m_top = _tower_uv(translate_mesh(_slim_box(0.180, 0.0064, 0.0042, 0.00018), 0.0, 0.0214, 0.0123))
    m_bot = _tower_uv(translate_mesh(_slim_box(0.180, 0.0168, 0.0042, 0.00018), 0.0, -0.0162, 0.0123))
    m_l = _tower_uv(translate_mesh(_slim_box(0.0182, 0.0260, 0.0042, 0.00015), -0.0809, 0.0052, 0.0123))
    m_r = _tower_uv(translate_mesh(_slim_box(0.0182, 0.0260, 0.0042, 0.00015), 0.0809, 0.0052, 0.0123))

    # Bottom bay raised surrounds around BOT_BEZEL (0.0112..0.0768, -0.0510..-0.0350)
    b_top = _tower_uv(translate_mesh(_slim_box(0.180, 0.0095, 0.0042, 0.00018), 0.0, -0.03025, 0.0123))
    b_bot = _tower_uv(translate_mesh(_slim_box(0.180, 0.0235, 0.0042, 0.00018), 0.0, -0.06275, 0.0123))
    b_l = _tower_uv(translate_mesh(_slim_box(0.1012, 0.0160, 0.0042, 0.00015), -0.0394, -0.0430, 0.0123))
    b_r = _tower_uv(translate_mesh(_slim_box(0.0132, 0.0160, 0.0042, 0.00015), 0.0834, -0.0430, 0.0123))

    # Brushed titanium waterfall rails & bay dividers
    ti_rails = [
        _uv_titanium(translate_mesh(_slim_box(0.184, 0.0020, 0.0048, 0.00025), 0.0, 0.0748, 0.0138)),
        _uv_titanium(translate_mesh(_slim_box(0.182, 0.0018, 0.0036, 0.00022), 0.0, 0.0252, 0.0138)),
        _uv_titanium(translate_mesh(_slim_box(0.182, 0.0018, 0.0036, 0.00022), 0.0, -0.0248, 0.0138)),
        _uv_titanium(translate_mesh(_slim_box(0.184, 0.0020, 0.0048, 0.00025), 0.0, -0.0748, 0.0138)),
        _uv_titanium(translate_mesh(_slim_box(0.0032, 0.151, 0.0046, 0.00025), -0.0908, 0.0, 0.0138)),
        _uv_titanium(translate_mesh(_slim_box(0.0032, 0.151, 0.0046, 0.00025), 0.0908, 0.0, 0.0138)),
    ]

    # Top bay brushed titanium CD slot bevel + recessed dark slot
    cd_lip = _uv_titanium(translate_mesh(_slim_box(0.114, 0.0044, 0.0016, 0.0002), -0.016, 0.0702, 0.0144))
    cd_slot = _uv_dark_recess(translate_mesh(_slim_box(0.110, 0.0022, 0.0018, 0.00012), -0.016, 0.0702, 0.0147))

    # Middle bay stepped titanium display bezel
    mb_bezel = _uv_titanium(
        make_recessed_bezel_rim(0.1432, 0.0256, rim_w=0.0014, depth=0.0018, cx=0.0, cy=0.0052, cz=0.0148, chamfer=0.0004)
    )

    # Bottom bay motorized cassette/MD slot door with illuminated emerald slot guide
    md_door = _uv_gunmetal(translate_mesh(_slim_box(0.082, 0.0155, 0.0024, 0.00025), -0.038, -0.0430, 0.0146))
    md_slot = _uv_dark_recess(translate_mesh(_slim_box(0.074, 0.0026, 0.0020, 0.00015), -0.038, -0.0430, 0.0154))
    md_guide_top = _uv_slot_emerald(translate_mesh(_slim_box(0.074, 0.0011, 0.0012, 0.00012), -0.038, -0.0405, 0.0158))
    md_guide_bot = _uv_slot_emerald(translate_mesh(_slim_box(0.074, 0.0011, 0.0012, 0.00012), -0.038, -0.0455, 0.0158))

    # Right top-bay rotary volume collar + amber-green illuminated halo ring
    v_col = _uv_titanium(translate_mesh(make_lathe_solid([(-0.0016, 0.0114), (0.0020, 0.0114), (0.0024, 0.0102), (0.0024, 0.0094), (-0.0016, 0.0094)], radial_segs=56), 0.066, 0.049, 0.0148))
    v_halo = _uv_halo_amber_green(translate_mesh(make_lathe_solid([(-0.0008, 0.0100), (0.0028, 0.0100), (0.0028, 0.0088), (-0.0008, 0.0088)], radial_segs=56), 0.066, 0.049, 0.0151))

    mesh_chassis = merge_meshes([
        plinth, pod_core, pod_brow, pod_lip, cheek_l, cheek_r, collar,
        bay_top_back, bay_mid_back, bay_bot_back,
        t_top, t_bot, t_l, t_r, m_top, m_bot, m_l, m_r, b_top, b_bot, b_l, b_r,
        *ti_rails, cd_lip, cd_slot, mb_bezel,
        md_door, md_slot, v_col,
    ])
    mesh_accent_emitter = merge_meshes([md_guide_top, md_guide_bot, v_halo])
    assert_ccw_outward(mesh_chassis, "car-jdm-tower/mesh_chassis")
    assert_ccw_outward(mesh_accent_emitter, "car-jdm-tower/mesh_accent_emitter")

    # Motorized rotary volume knob with brushed face & amber-green pointer pip
    k_prof = [(-0.0040, 0.0084), (0.0052, 0.0084), (0.0056, 0.0080), (0.0064, 0.0050), (0.0058, 0.0018), (0.0060, 0.0)]
    k_body = _uv_gunmetal(make_lathe_solid(k_prof, radial_segs=56, knurl_amp=0.00018, knurl_r_range=(0, 1)))
    k_ring = _uv_titanium(translate_mesh(make_lathe_solid([(0.0, 0.0056), (0.0009, 0.0056), (0.0009, 0.0040), (0.0, 0.0040)], radial_segs=56), 0.0, 0.0, 0.0059))
    k_pip = _uv_halo_amber_green(translate_mesh(_slim_box(0.0012, 0.0024, 0.0010, 0.0001), 0.0, 0.0046, 0.0064))
    mesh_knob = merge_meshes([k_body, k_ring, k_pip])
    assert_ccw_outward(mesh_knob, "car-jdm-tower/mesh_knob")

    # Small source/transport button & wide DSP soundfield tactile pad
    sm_body = _uv_gunmetal(_slim_box(0.0110, 0.0044, 0.0028, 0.00032))
    sm_jwl = _uv_jewel(translate_mesh(_slim_box(0.0042, 0.0008, 0.0008, 0.0001), 0.0, 0.0010, 0.0015))
    mesh_sm_btn = merge_meshes([sm_body, sm_jwl])
    assert_ccw_outward(mesh_sm_btn, "car-jdm-tower/mesh_sm_btn")

    pad_body = _uv_gunmetal(_slim_box(0.0200, 0.0058, 0.0032, 0.00038))
    pad_trim = _uv_titanium(translate_mesh(_slim_box(0.0184, 0.0007, 0.0008, 0.0001), 0.0, -0.0018, 0.0017))
    pad_jwl = _uv_jewel(translate_mesh(_slim_box(0.0110, 0.0010, 0.0008, 0.0001), 0.0, 0.0014, 0.0017))
    mesh_pad = merge_meshes([pad_body, pad_trim, pad_jwl])
    assert_ccw_outward(mesh_pad, "car-jdm-tower/mesh_pad")

    # Merged 3-zone display quad mesh mapped directly to 1024x384 vfd_car_jdm_tower.wgsl
    q_top = translate_mesh(offset_scale_uv(make_display_quad(0.086, 0.0138, 0.0), 0.953, 0.167, 0.0234, 0.0260), -0.022, 0.0500, 0.0114)
    q_mid = translate_mesh(offset_scale_uv(make_display_quad(0.142, 0.0246, 0.0), 0.9688, 0.500, 0.0156, 0.2344), 0.0, 0.0052, 0.0114)
    q_bot = translate_mesh(offset_scale_uv(make_display_quad(0.064, 0.0146, 0.0), 0.953, 0.1875, 0.0234, 0.7760), 0.044, -0.0430, 0.0114)
    mesh_vfd = merge_meshes([q_top, q_mid, q_bot])
    assert_ccw_outward(mesh_vfd, "car-jdm-tower/mesh_vfd")

    g_top = translate_mesh(make_display_quad(0.0872, 0.0146, 0.0), -0.022, 0.0500, 0.0145)
    g_mid = translate_mesh(make_display_quad(0.1432, 0.0256, 0.0), 0.0, 0.0052, 0.0145)
    g_bot = translate_mesh(make_display_quad(0.0652, 0.0156, 0.0), 0.044, -0.0430, 0.0145)
    mesh_glass = remap_glass_safe_uv(merge_meshes([g_top, g_mid, g_bot]))
    assert_ccw_outward(mesh_glass, "car-jdm-tower/mesh_glass")

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_knob_cap", mesh_knob, 1),
        GlbMeshSpec("mesh_sm_btn_cap", mesh_sm_btn, 1),
        GlbMeshSpec("mesh_pad_cap", mesh_pad, 1),
        GlbMeshSpec("mesh_vfd_screens", mesh_vfd, 2),
        GlbMeshSpec("mesh_optical_glass", mesh_glass, 3),
        GlbMeshSpec("mesh_accent_emitter", mesh_accent_emitter, 1),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Accent_Emitter", 6, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_VFD", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Front_Pane", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_Volume", 1, (0.066, 0.049, 0.0185)),
        *[GlbNodeSpec(name, 2, (kx, 0.0325, 0.0156)) for name, kx in TOP_KEYS],
        *[GlbNodeSpec(name, 3, (kx, -0.0168, 0.0158)) for name, kx in MID_PADS],
        *[GlbNodeSpec(name, 2, (kx, -0.0655, 0.0156)) for name, kx in BOT_KEYS],
    ]

    verify_uv_and_tilt_hygiene(
        "car-jdm-tower",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_accent_emitter", mesh_accent_emitter, True),
            ("k_body", k_body, False),
            ("k_ring", k_ring, False),
            ("k_pip", k_pip, True),
            ("sm_body", sm_body, False),
            ("sm_jwl", sm_jwl, True),
            ("pad_body", pad_body, False),
            ("pad_trim", pad_trim, False),
            ("pad_jwl", pad_jwl, True),
            ("mesh_optical_glass", mesh_glass, False),
        ],
        pre_tilt_screen=mesh_vfd,
        pre_tilt_glass=mesh_glass,
    )
    _assert_no_collider_overlap(meshes, nodes, "car-jdm-tower")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"car-jdm-tower instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "car-jdm-tower.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] car-jdm-tower.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_car_jdm_tower()
