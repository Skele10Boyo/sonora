"""Standalone CAD forge script for `pcb-kapton-flex-asic` — Kapton Flex-Circuit & Ceramic ASIC Jig.

Forges `assets/models/pcb_kapton_flex_asic.glb` (410 x 158 x 106 mm dark-gunmetal titanium test jig):
- Heavy CNC-milled bead-blasted dark-gunmetal titanium rectangular optical test jig with
  4 countersunk stainless hex-socket corner bolts and machined inner pocket.
- Inside the pocket strictly framing `Display_Kapton` / `Glass_Kapton` (234 x 78 mm, dot = 1.000000,
  zero Z-occlusion): 5 smooth 14-segment 3D curved translucent amber-orange Kapton polyimide flex
  ribbon loops rolling over the upper and lower sub-carrier edges, plus a 3D white alumina-ceramic
  open-cavity PGA/LCC ASIC package on the right bay with stepped 24k gold cavity, mirror silicon die,
  and 32 3D gold leadframe pins.
- 4 front-bulkhead `+Z` `56`-segment diamond-knurled titanium shaft encoders:
  `Knob_Translucency`, `Knob_TraceShadow`, `Knob_PeakGold`, `Knob_AsicClock`.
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
    rotate_mesh_x,
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise
from cad_lib.uv_linter import verify_uv_and_tilt_hygiene

TOTAL_W = 0.410
PANEL_H = 0.158
PANEL_HH = PANEL_H * 0.5
BODY_D = 0.106
BODY_Z_FRONT = 0.053
BODY_Z_BACK = BODY_Z_FRONT - BODY_D  # -0.053

SCR_W = 0.234
SCR_H = 0.078
SCR_CX = -0.038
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


def _uv_titanium_jig(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.03, 0.25, 0.44, 0.82)


def _uv_pocket_dark(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.27, 0.45, 0.44, 0.82)


def _uv_kapton(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.47, 0.64, 0.44, 0.62)


def _uv_alumina(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.47, 0.64, 0.65, 0.82)


def _uv_gold(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.66, 0.81, 0.44, 0.62)


def _uv_stainless(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.83, 0.97, 0.44, 0.62)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.66, 0.81, 0.65, 0.82)


def _uv_cyan_pip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.83, 0.97, 0.65, 0.82)


def _uv_amber_led(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.320, 0.410, 0.907, 0.943)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.00035) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _make_curved_kapton_loop(cx: float, y_base: float, z_base: float, width: float, loop_h: float, loop_d: float, thick: float, sign_y: float = 1.0, segs: int = 14) -> MeshData:
    """Closed 14-segment 3D curved polyimide flex ribbon loop rolling along YZ with outward CCW normals."""
    pos_list: list[list[float]] = []
    uv_list: list[list[float]] = []
    idx_list: list[int] = []

    hw = width * 0.5
    ht = thick * 0.5
    # Generate centerline points in (y, z) forming a smooth U-turn arch rolling over sub-carrier edge
    pts_yz: list[tuple[float, float]] = []
    for i in range(segs + 1):
        t = i / segs
        ang = t * math.pi
        cy_i = y_base + sign_y * (0.5 * loop_h * math.sin(ang) + 0.0015 * t)
        cz_i = z_base + loop_d * (1.0 - math.cos(ang)) * 0.5
        pts_yz.append((cy_i, cz_i))

    # Build top/bottom surfaces + left/right side walls + two end caps
    top_l, top_r, bot_l, bot_r = [], [], [], []
    for i, (cy_i, cz_i) in enumerate(pts_yz):
        p_prev = pts_yz[max(i - 1, 0)]
        p_next = pts_yz[min(i + 1, segs)]
        ty = p_next[0] - p_prev[0]
        tz = p_next[1] - p_prev[1]
        tl = max(math.hypot(ty, tz), 1e-6)
        ty /= tl
        tz /= tl
        # Normal perpendicular to tangent in YZ plane pointing outward from arch center
        ny = -tz * sign_y
        nz = ty * sign_y
        top_l.append((cx - hw, cy_i + ny * ht, cz_i + nz * ht))
        top_r.append((cx + hw, cy_i + ny * ht, cz_i + nz * ht))
        bot_l.append((cx - hw, cy_i - ny * ht, cz_i - nz * ht))
        bot_r.append((cx + hw, cy_i - ny * ht, cz_i - nz * ht))

    def add_quad(a, b, c, d, u0, u1, v0, v1, target_n):
        base = len(pos_list)
        va = np.array(a, dtype=np.float32)
        vb = np.array(b, dtype=np.float32)
        vc = np.array(c, dtype=np.float32)
        fn = np.cross(vb - va, vc - va)
        if np.dot(fn, np.array(target_n, dtype=np.float32)) < 0.0:
            a, b, c, d = a, d, c, b
        pos_list.extend([a, b, c, d])
        uv_list.extend([[u0, v0], [u1, v0], [u1, v1], [u0, v1]])
        idx_list.extend([base, base + 1, base + 2, base, base + 2, base + 3])

    for i in range(segs):
        v0, v1 = i / segs, (i + 1) / segs
        mid_a = np.array(top_l[i]) + np.array(top_r[i]) + np.array(top_l[i + 1]) + np.array(top_r[i + 1])
        mid_b = np.array(bot_l[i]) + np.array(bot_r[i]) + np.array(bot_l[i + 1]) + np.array(bot_r[i + 1])
        n_out = (mid_a - mid_b)
        add_quad(top_l[i], top_r[i], top_r[i + 1], top_l[i + 1], 0.0, 1.0, v0, v1, n_out)
        add_quad(bot_r[i], bot_l[i], bot_l[i + 1], bot_r[i + 1], 0.0, 1.0, v0, v1, -n_out)
        add_quad(bot_l[i], top_l[i], top_l[i + 1], bot_l[i + 1], 0.0, 0.2, v0, v1, (-1.0, 0.0, 0.0))
        add_quad(top_r[i], bot_r[i], bot_r[i + 1], top_r[i + 1], 0.8, 1.0, v0, v1, (1.0, 0.0, 0.0))

    add_quad(bot_l[0], bot_r[0], top_r[0], top_l[0], 0.0, 1.0, 0.0, 0.1, (0.0, -sign_y, -1.0))
    add_quad(top_l[segs], top_r[segs], bot_r[segs], bot_l[segs], 0.0, 1.0, 0.9, 1.0, (0.0, -sign_y, 1.0))

    pos = np.array(pos_list, dtype=np.float32)
    uv = np.array(uv_list, dtype=np.float32)
    idx = np.array(idx_list, dtype=np.uint32)
    nrm, tan = compute_weighted_normals_and_tangents(pos, uv, idx)
    return MeshData(pos, nrm, tan, uv, idx)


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


def _bake_kapton_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    micro = _value_noise(uu, vv, 175, 175, 21601)
    bead = 0.65 * _value_noise(uu, vv, 225, 225, 21611) + 0.35 * _value_noise(uu, vv, 100, 100, 21613)
    brush = 0.72 * _value_noise(uu, vv, 6, 320, 21617) + 0.28 * _value_noise(uu, vv, 26, 200, 21647)

    # Bead-blasted dark-gunmetal titanium test jig
    r = np.full_like(uu, 0.140) + (bead - 0.5) * 0.022
    g = np.full_like(uu, 0.146) + (bead - 0.5) * 0.022
    b = np.full_like(uu, 0.160) + (bead - 0.5) * 0.024
    rough = np.clip(0.35 + (bead - 0.5) * 0.06, 0.26, 0.44)
    metal = np.full_like(uu, 0.90)
    ao = 0.94 + 0.06 * micro
    h_field = bead * 0.26 + micro * 0.10

    # Machined recessed pocket floor [0.26..0.46] x [0.42..0.84]
    in_pk = (uu >= 0.26) & (uu <= 0.46) & (vv >= 0.42) & (vv <= 0.84)
    r = np.where(in_pk, 0.042 + (micro - 0.5) * 0.008, r)
    g = np.where(in_pk, 0.032 + (micro - 0.5) * 0.006, g)
    b = np.where(in_pk, 0.024 + (micro - 0.5) * 0.006, b)
    rough = np.where(in_pk, 0.56, rough)
    metal = np.where(in_pk, 0.52, metal)

    # Translucent-look honey-amber Kapton polyimide film with laminated copper micro-traces [0.46..0.65] x [0.42..0.63]
    in_kp = (uu > 0.46) & (uu <= 0.65) & (vv >= 0.42) & (vv <= 0.63)
    trace_stripe = np.abs(np.sin((uu - 0.46) * 280.0)) > 0.72
    r = np.where(in_kp, np.where(trace_stripe, 0.62, 0.86), r)
    g = np.where(in_kp, np.where(trace_stripe, 0.26, 0.46), g)
    b = np.where(in_kp, np.where(trace_stripe, 0.04, 0.07), b)
    rough = np.where(in_kp, 0.18, rough)
    metal = np.where(in_kp, np.where(trace_stripe, 0.68, 0.06), metal)

    # White alumina-ceramic open-cavity package [0.46..0.65] x [0.64..0.84]
    in_al = (uu > 0.46) & (uu <= 0.65) & (vv >= 0.64) & (vv <= 0.84)
    r = np.where(in_al, 0.88 + (micro - 0.5) * 0.03, r)
    g = np.where(in_al, 0.86 + (micro - 0.5) * 0.03, g)
    b = np.where(in_al, 0.82 + (micro - 0.5) * 0.03, b)
    rough = np.where(in_al, 0.46, rough)
    metal = np.where(in_al, 0.04, metal)

    # 24k gold die cavity / leadframe [0.65..0.82] x [0.42..0.63]
    in_gold = (uu > 0.65) & (uu <= 0.82) & (vv >= 0.42) & (vv <= 0.63)
    r = np.where(in_gold, 0.92 + (brush - 0.5) * 0.04, r)
    g = np.where(in_gold, 0.74 + (brush - 0.5) * 0.04, g)
    b = np.where(in_gold, 0.26 + (brush - 0.5) * 0.025, b)
    rough = np.where(in_gold, 0.15, rough)
    metal = np.where(in_gold, 0.99, metal)

    # Stainless hex-socket bolts & titanium knobs [0.82..0.98] x [0.42..0.63]
    in_ss = (uu > 0.82) & (uu <= 0.98) & (vv >= 0.42) & (vv <= 0.63)
    r = np.where(in_ss, 0.64 + (brush - 0.5) * 0.04, r)
    g = np.where(in_ss, 0.66 + (brush - 0.5) * 0.04, g)
    b = np.where(in_ss, 0.70 + (brush - 0.5) * 0.042, b)
    rough = np.where(in_ss, 0.22, rough)
    metal = np.where(in_ss, 0.97, metal)

    # Elastomer feet [0.65..0.82] x [0.64..0.84]
    in_rub = (uu > 0.65) & (uu <= 0.82) & (vv >= 0.64) & (vv <= 0.84)
    r = np.where(in_rub, 0.024 + (micro - 0.5) * 0.005, r)
    g = np.where(in_rub, 0.024 + (micro - 0.5) * 0.005, g)
    b = np.where(in_rub, 0.028 + (micro - 0.5) * 0.005, b)
    rough = np.where(in_rub, 0.90, rough)
    metal = np.where(in_rub, 0.02, metal)

    # Ice-cyan micro-die pip [0.82..0.98] x [0.64..0.84]
    in_pip = (uu > 0.82) & (uu <= 0.98) & (vv >= 0.64) & (vv <= 0.84)
    r = np.where(in_pip, 0.42, r)
    g = np.where(in_pip, 0.92, g)
    b = np.where(in_pip, 1.00, b)
    rough = np.where(in_pip, 0.22, rough)
    metal = np.where(in_pip, 0.14, metal)

    # Dark mirror silicon center die with fine radial gold wirebonds [0.04..0.22] x [0.22..0.40]
    dx0, dy0 = int(round(0.04 * size)), int(round(0.22 * size))
    dw = int(round(0.18 * size))
    die_img = Image.new("RGBA", (dw, dw), (222, 178, 66, 255))
    dd = ImageDraw.Draw(die_img)
    dd.rectangle([10, 10, dw - 11, dw - 11], outline=(110, 82, 24, 255), width=2)
    m0 = int(dw * 0.24)
    m1 = int(dw * 0.76)
    dd.rectangle([m0, m0, m1, m1], fill=(16, 20, 28, 255), outline=(238, 198, 92, 255), width=2)
    for k in range(10):
        t = (k + 0.5) / 10.0
        px_e = m0 + t * (m1 - m0)
        ox_e = 14 + t * (dw - 28)
        dd.line([(px_e, m0), (ox_e, 10)], fill=(246, 212, 106, 255), width=1)
        dd.line([(px_e, m1), (ox_e, dw - 10)], fill=(246, 212, 106, 255), width=1)
        dd.line([(m0, px_e), (10, ox_e)], fill=(246, 212, 106, 255), width=1)
        dd.line([(m1, px_e), (dw - 10, ox_e)], fill=(246, 212, 106, 255), width=1)
    # Faint cyan laser grid on silicon die
    for g_i in range(1, 4):
        gp = m0 + (m1 - m0) * g_i / 4.0
        dd.line([(gp, m0 + 4), (gp, m1 - 4)], fill=(48, 98, 128, 255), width=1)
        dd.line([(m0 + 4, gp), (m1 - 4, gp)], fill=(48, 98, 128, 255), width=1)
    die_np = np.array(die_img, dtype=np.float32) / 255.0
    r[dy0:dy0 + dw, dx0:dx0 + dw] = die_np[..., 0]
    g[dy0:dy0 + dw, dx0:dx0 + dw] = die_np[..., 1]
    b[dy0:dy0 + dw, dx0:dx0 + dw] = die_np[..., 2]
    metal[dy0:dy0 + dw, dx0:dx0 + dw] = 0.94
    rough[dy0:dy0 + dw, dx0:dx0 + dw] = 0.14

    # Lower silkscreen legend apron [0.03..0.97] x [0.06..0.185]
    strip_w_m = 0.372
    strip_h_m = 0.035
    iso_w = int(round(0.94 * size))
    iso_h = max(34, int(round((iso_w / strip_w_m) * strip_h_m)))
    leg = Image.new("RGBA", (iso_w, iso_h), (24, 26, 30, 255))
    draw = ImageDraw.Draw(leg)
    f_title = _load_font(12)
    f_lbl = _load_font(9)

    def dtxt(txt: str, wx: float, wy: float, font, fill) -> None:
        bb = font.getbbox(txt)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        px = ((wx + strip_w_m * 0.5) / strip_w_m) * iso_w - tw * 0.5 - bb[0]
        py = ((strip_h_m * 0.5 - (wy - (-0.0585))) / strip_h_m) * iso_h - th * 0.5 - bb[1]
        draw.text((px, py), txt, fill=fill, font=font)

    dtxt("KAPTON HN  ·  COF FLEX + CERAMIC ASIC", -0.095, -0.0585, f_title, (242, 168, 56, 255))
    for lbl, cx in [("SCATTER", 0.044), ("COPPER", 0.082), ("GOLD", 0.120), ("CLOCK", 0.156)]:
        dtxt(lbl, cx, -0.0460, f_lbl, (226, 234, 240, 255))

    leg_np = np.array(leg, dtype=np.float32) / 255.0
    x0_i, y0_i = int(round(0.03 * size)), int(round(0.06 * size))
    x1_i, y1_i = x0_i + leg_np.shape[1], y0_i + leg_np.shape[0]
    r[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 0]
    g[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 1]
    b[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 2]
    metal[y0_i:y1_i, x0_i:x1_i] = 0.25
    rough[y0_i:y1_i, x0_i:x1_i] = 0.42

    # Reserved amber_led patch [0.31..0.42] x [0.90..0.95]
    in_led = (uu >= 0.31) & (uu <= 0.42) & (vv >= 0.90) & (vv <= 0.95)
    r = np.where(in_led, 1.00, r)
    g = np.where(in_led, 0.62, g)
    b = np.where(in_led, 0.14, b)
    metal = np.where(in_led, 0.02, metal)
    rough = np.where(in_led, 0.14, rough)

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    nx, ny = _height_to_normal_rg(h_field, 0.42)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def forge_pcb_kapton_flex_asic() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_kapton_atlas(1024)
    disp_ar = _utility_png(0.030, 0.016, 0.004, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.96, 0.92, 0.86, 0.07, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_kapton_jig_chassis", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_kapton_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.07, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_kapton_ar_glass", glass_ar, glass_nm, (0.96, 0.92, 0.86, 0.07), 0.0, 0.02, (0.0, 0.0, 0.0), "BLEND"),
    ]

    feet = [
        _uv_rubber(
            translate_mesh(
                make_chamfered_box(0.036, 0.008, 0.030, 0.001, 0.0008, segments=1),
                sx * 0.162, -PANEL_HH - 0.004, fz,
            )
        )
        for sx in (-1.0, 1.0)
        for fz in (-0.034, 0.030)
    ]

    # CNC-milled dark-gunmetal titanium optical test jig
    body = _uv_titanium_jig(
        translate_mesh(
            make_beveled_box(TOTAL_W, PANEL_H, BODY_D, 0.0036, segments=2),
            0.0, 0.0, BODY_Z_FRONT - BODY_D * 0.5,
        )
    )
    # Recessed dark pocket backdrop panel housing flex loops + Display_Kapton + Ceramic ASIC
    pocket_floor = _uv_pocket_dark(
        translate_mesh(_slim_box(0.376, 0.104, 0.0030, 0.0004), 0.0, SCR_CY, BODY_Z_FRONT + 0.0001)
    )
    pk_z = BODY_Z_FRONT + 0.0016
    pocket_rim = _uv_titanium_jig(
        make_recessed_bezel_rim(
            0.374, 0.102, rim_w=0.0062, depth=0.0095,
            cx=0.0, cy=SCR_CY, cz=BODY_Z_FRONT + 0.0038, chamfer=0.0012,
        )
    )
    # 4 countersunk stainless hex-socket corner bolts
    bolt_prof = [(0.0, 0.0), (0.0, 0.0048), (0.0022, 0.0048), (0.0028, 0.0038), (0.0028, 0.0)]
    bolts = [
        _uv_stainless(translate_mesh(make_lathe_solid(bolt_prof, radial_segs=6), sx * 0.194, sy * 0.068, BODY_Z_FRONT + 0.0040))
        for sx in (-1.0, 1.0)
        for sy in (-1.0, 1.0)
    ]

    # 5 smooth 14-segment 3D curved amber-orange Kapton polyimide flexible ribbon loops
    # strictly rolling over upper (y > +0.056) and lower (y < -0.026) edges (zero Z-occlusion of Display_Kapton!)
    kapton_loops = [
        _uv_kapton(_make_curved_kapton_loop(-0.128, SCR_CY + 0.041, pk_z + 0.0002, 0.028, 0.011, 0.011, 0.0012, sign_y=1.0)),
        _uv_kapton(_make_curved_kapton_loop(-0.042, SCR_CY + 0.041, pk_z + 0.0002, 0.032, 0.012, 0.012, 0.0012, sign_y=1.0)),
        _uv_kapton(_make_curved_kapton_loop(0.042, SCR_CY + 0.041, pk_z + 0.0002, 0.028, 0.011, 0.011, 0.0012, sign_y=1.0)),
        _uv_kapton(_make_curved_kapton_loop(-0.088, SCR_CY - 0.041, pk_z + 0.0002, 0.030, 0.010, 0.010, 0.0012, sign_y=-1.0)),
        _uv_kapton(_make_curved_kapton_loop(0.002, SCR_CY - 0.041, pk_z + 0.0002, 0.030, 0.010, 0.010, 0.0012, sign_y=-1.0)),
    ]
    # Narrow Kapton flex bridge connecting display bay right edge to ASIC bay left edge
    flex_bridge = _uv_kapton(
        translate_mesh(_slim_box(0.024, 0.042, 0.0016, 0.0002), 0.092, SCR_CY + 0.001, pk_z + 0.0008)
    )

    # White alumina-ceramic open-cavity PGA/LCC ASIC package on right bay (cx = +0.132, cy = +0.016)
    ax, ay = 0.132, SCR_CY + 0.001
    asic_parts: list[MeshData] = [
        _uv_alumina(translate_mesh(_slim_box(0.054, 0.054, 0.0046, 0.0006), ax, ay, pk_z + 0.0023)),
        _uv_alumina(make_recessed_bezel_rim(0.034, 0.034, rim_w=0.008, depth=0.0038, cx=ax, cy=ay, cz=pk_z + 0.0056, chamfer=0.0006)),
        _uv_gold(make_recessed_bezel_rim(0.028, 0.028, rim_w=0.0032, depth=0.0020, cx=ax, cy=ay, cz=pk_z + 0.0052, chamfer=0.0003)),
    ]
    # Recessed dark mirror silicon center die + radial wirebond fanout patch
    silicon_die = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.028, 0.028, 0.0014, 0.0002), ax, ay, pk_z + 0.0046),
            ax - 0.014, ax + 0.014, ay - 0.014, ay + 0.014,
        ),
        0.18, 0.18, 0.04, 0.22,
    )
    asic_parts.append(silicon_die)
    # 32 3D gold leadframe pins (8 per side)
    for k in range(8):
        off = -0.021 + k * 0.0060
        asic_parts.append(_uv_gold(translate_mesh(_slim_box(0.0018, 0.0062, 0.0024, 0.00015), ax + off, ay + 0.0292, pk_z + 0.0012)))
        asic_parts.append(_uv_gold(translate_mesh(_slim_box(0.0018, 0.0062, 0.0024, 0.00015), ax + off, ay - 0.0292, pk_z + 0.0012)))
        asic_parts.append(_uv_gold(translate_mesh(_slim_box(0.0062, 0.0018, 0.0024, 0.00015), ax + 0.0292, ay + off, pk_z + 0.0012)))
        asic_parts.append(_uv_gold(translate_mesh(_slim_box(0.0062, 0.0018, 0.0024, 0.00015), ax - 0.0292, ay + off, pk_z + 0.0012)))

    # Rear cooling fins
    rear_ribs = [
        _uv_titanium_jig(translate_mesh(_slim_box(0.005, PANEL_H - 0.028, 0.014, 0.0005), -0.140 + i * 0.040, 0.0, BODY_Z_BACK - 0.006))
        for i in range(8)
    ]

    # Lower silkscreen legend apron
    apron_v_span = (0.94 * 1024 / 0.372) * 0.035 / 1024.0
    apron = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.372, 0.035, 0.0020, 0.0003), 0.0, -0.0585, BODY_Z_FRONT + 0.0010),
            -0.186, 0.186, -0.076, -0.041,
        ),
        0.94, apron_v_span, 0.03, 0.06,
    )

    # Display aperture framing collar (thin anodized gold)
    disp_collar = _uv_gold(
        make_recessed_bezel_rim(
            SCR_W, SCR_H, rim_w=0.0026, depth=0.0036,
            cx=SCR_CX, cy=SCR_CY, cz=pk_z + 0.0012, chamfer=0.0004,
        )
    )

    mesh_chassis = merge_meshes([
        *feet, body, pocket_floor, pocket_rim, *bolts, *kapton_loops,
        flex_bridge, *asic_parts, disp_collar, *rear_ribs, apron,
    ])

    # Co-planar Display_Kapton & Glass_Kapton (dot = 1.000000, strictly above pocket_floor, zero Z-occlusion)
    pre_screen = translate_mesh(make_display_quad(SCR_W, SCR_H, pk_z + 0.0006), SCR_CX, SCR_CY, 0.0)
    pre_glass = translate_mesh(
        remap_glass_safe_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, pk_z + 0.0032)),
        SCR_CX, SCR_CY, 0.0,
    )

    # Warm honey-amber power LED jewel strictly inside reserved amber_led UV patch
    mesh_emitter = _uv_amber_led(
        translate_mesh(_slim_box(0.010, 0.0022, 0.0016, 0.0002), -0.172, -0.0585, BODY_Z_FRONT + 0.0026)
    )

    # 4 front-bulkhead +Z 56-segment diamond-knurled titanium shaft encoders (local_center.xy == (0,0))
    mesh_knob = merge_meshes([
        _uv_stainless(make_diamond_cut_knob(radius=0.0086, depth=0.0155, radial_segs=56, chamfer=0.0005, knurl_amp=0.00032)),
        _uv_cyan_pip(translate_mesh(_slim_box(0.0015, 0.0044, 0.0011, 0.00014), 0.0, 0.0035, 0.0078)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("knob", mesh_knob),
        ("emitter", mesh_emitter),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"pcb-kapton-flex-asic/{nm}")

    verify_uv_and_tilt_hygiene(
        "pcb-kapton-flex-asic",
        [
            ("mesh_kapton_chassis", mesh_chassis, False),
            ("mesh_kapton_knob", mesh_knob, False),
            ("mesh_kapton_emitter", mesh_emitter, True),
            ("mesh_kapton_glass", pre_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_kapton_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_kapton_knob", mesh_knob, 0),
        GlbMeshSpec("mesh_kapton_emitter", mesh_emitter, 0),
        GlbMeshSpec("mesh_kapton_display", pre_screen, 1),
        GlbMeshSpec("mesh_kapton_glass", pre_glass, 2),
    ]

    ctrl_z = BODY_Z_FRONT + 0.0096
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Kapton_Emitter", 2, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Kapton", 3, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Kapton", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_Translucency", 1, (0.044, -0.0610, ctrl_z)),
        GlbNodeSpec("Knob_TraceShadow", 1, (0.082, -0.0610, ctrl_z)),
        GlbNodeSpec("Knob_PeakGold", 1, (0.120, -0.0610, ctrl_z)),
        GlbNodeSpec("Knob_AsicClock", 1, (0.156, -0.0610, ctrl_z)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "pcb-kapton-flex-asic")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"pcb-kapton-flex-asic instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "pcb_kapton_flex_asic.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] pcb_kapton_flex_asic.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_pcb_kapton_flex_asic()
