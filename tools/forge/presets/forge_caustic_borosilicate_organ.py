"""Standalone CAD forge script for `caustic-borosilicate-organ`.

Forges `assets/models/caustic_borosilicate_organ.glb`:
- Sculpted speckled dark emerald-black honed granite base slab (`mat_granite_base`, OPAQUE)
  with 4 elastomer feet and foreground apron deck.
- Horizontal brushed dark-gunmetal stainless-steel manifold bar (`PRECISION NOIR` on left front),
  capped on both left and right ends by machined brushed-copper end-plates fastened with
  4 countersunk black hex-socket bolts each.
- 24 circular stainless socket collars with warm copper base O-ring seats along top of manifold
  strictly below `Display_Organ` (`y = -0.023` vs screen bottom `-0.021`, zero Z-occlusion).
- Flush vertical `Display_Organ` + `Glass_Organ` (`dot = 1.000000`, `axis_dot = 1.000000`).
- 4 `56`-segment diamond-knurled dark-titanium rotary knobs featuring warm brushed-copper 45-deg
  top crown chamfers on the foreground granite deck:
  `Knob_Meniscus`, `Knob_Vortex`, `Knob_CausticThrow`, `Knob_Kelvin`.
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

TOTAL_W = 0.412
SCR_W = 0.344
SCR_H = 0.096
SCR_CX = 0.0
SCR_CY = 0.027  # y in [-0.021 .. +0.075]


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


def _uv_gunmetal(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.03, 0.30, 0.42, 0.80)


def _uv_black_bolt(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.33, 0.46, 0.42, 0.60)


def _uv_titanium(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.49, 0.66, 0.42, 0.60)


def _uv_copper(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.69, 0.97, 0.42, 0.62)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.33, 0.56, 0.64, 0.80)


def _uv_pip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.69, 0.97, 0.64, 0.80)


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


def _bake_organ_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    micro = _value_noise(uu, vv, 180, 180, 22201)
    brush = 0.74 * _value_noise(uu, vv, 5, 340, 22207) + 0.26 * _value_noise(uu, vv, 28, 220, 22211)

    # Brushed dark-gunmetal stainless manifold & stage frame
    r = np.full_like(uu, 0.145) + (brush - 0.5) * 0.026
    g = np.full_like(uu, 0.152) + (brush - 0.5) * 0.026
    b = np.full_like(uu, 0.165) + (brush - 0.5) * 0.029
    rough = np.clip(0.25 + (brush - 0.5) * 0.05, 0.18, 0.34)
    metal = np.full_like(uu, 0.94)
    ao = 0.93 + 0.07 * micro
    h_field = brush * 0.20 + micro * 0.09

    # Black-oxide hex socket bolts [0.32..0.47] x [0.40..0.62]
    in_bolt = (uu >= 0.32) & (uu <= 0.47) & (vv >= 0.40) & (vv <= 0.62)
    r = np.where(in_bolt, 0.042 + (micro - 0.5) * 0.008, r)
    g = np.where(in_bolt, 0.044 + (micro - 0.5) * 0.008, g)
    b = np.where(in_bolt, 0.048 + (micro - 0.5) * 0.008, b)
    rough = np.where(in_bolt, 0.36, rough)
    metal = np.where(in_bolt, 0.88, metal)

    # Dark-titanium knurled knob cylinders [0.48..0.67] x [0.40..0.62]
    in_ti = (uu >= 0.48) & (uu <= 0.67) & (vv >= 0.40) & (vv <= 0.62)
    r = np.where(in_ti, 0.26 + (brush - 0.5) * 0.036, r)
    g = np.where(in_ti, 0.27 + (brush - 0.5) * 0.036, g)
    b = np.where(in_ti, 0.30 + (brush - 0.5) * 0.038, b)
    rough = np.where(in_ti, 0.24, rough)
    metal = np.where(in_ti, 0.96, metal)

    # Machined brushed copper end-plates, O-ring seats & 45-deg knob chamfers [0.68..0.98] x [0.40..0.63]
    in_cu = (uu >= 0.68) & (uu <= 0.98) & (vv >= 0.40) & (vv <= 0.63)
    r = np.where(in_cu, 0.88 + (brush - 0.5) * 0.055, r)
    g = np.where(in_cu, 0.49 + (brush - 0.5) * 0.042, g)
    b = np.where(in_cu, 0.24 + (brush - 0.5) * 0.028, b)
    rough = np.where(in_cu, 0.19, rough)
    metal = np.where(in_cu, 0.98, metal)

    # Elastomer feet [0.32..0.58] x [0.63..0.82]
    in_rub = (uu >= 0.32) & (uu <= 0.58) & (vv >= 0.63) & (vv <= 0.82)
    r = np.where(in_rub, 0.024 + (micro - 0.5) * 0.005, r)
    g = np.where(in_rub, 0.024 + (micro - 0.5) * 0.005, g)
    b = np.where(in_rub, 0.028 + (micro - 0.5) * 0.005, b)
    rough = np.where(in_rub, 0.90, rough)
    metal = np.where(in_rub, 0.02, metal)

    # Copper-silver indicator pip [0.68..0.98] x [0.63..0.82]
    in_pip = (uu >= 0.68) & (uu <= 0.98) & (vv >= 0.63) & (vv <= 0.82)
    r = np.where(in_pip, 0.98, r)
    g = np.where(in_pip, 0.72, g)
    b = np.where(in_pip, 0.46, b)
    rough = np.where(in_pip, 0.18, rough)
    metal = np.where(in_pip, 0.22, metal)

    # Manifold bar front silkscreen strip (352 x 14 mm at y = -0.0305)
    man_w_m = 0.352
    man_h_m = 0.014
    mw = int(round(0.92 * size))
    mh = max(28, int(round((mw / man_w_m) * man_h_m)))
    leg = Image.new("RGBA", (mw, mh), (33, 35, 39, 255))
    draw = ImageDraw.Draw(leg)
    f_man = _load_font(12)
    bb = f_man.getbbox("PRECISION NOIR")
    draw.text((22 - bb[0], (mh - (bb[3] - bb[1])) * 0.5 - bb[1]), "PRECISION NOIR", fill=(232, 236, 242, 255), font=f_man)
    f_sub = _load_font(9)
    stxt = "24-TUBE BOROSILICATE ORGAN"
    sb = f_sub.getbbox(stxt)
    draw.text((mw - (sb[2] - sb[0]) - 24 - sb[0], (mh - (sb[3] - sb[1])) * 0.5 - sb[1]), stxt, fill=(226, 152, 98, 255), font=f_sub)
    leg_np = np.array(leg, dtype=np.float32) / 255.0
    x0_i, y0_i = int(round(0.04 * size)), int(round(0.06 * size))
    r[y0_i:y0_i + mh, x0_i:x0_i + mw] = leg_np[..., 0]
    g[y0_i:y0_i + mh, x0_i:x0_i + mw] = leg_np[..., 1]
    b[y0_i:y0_i + mh, x0_i:x0_i + mw] = leg_np[..., 2]
    metal[y0_i:y0_i + mh, x0_i:x0_i + mw] = 0.45
    rough[y0_i:y0_i + mh, x0_i:x0_i + mw] = 0.34

    # Foreground knob fascia legend strip (376 x 30 mm at y = -0.056)
    fw_m = 0.376
    fh_m = 0.030
    fw_px = int(round(0.92 * size))
    fh_px = max(36, int(round((fw_px / fw_m) * fh_m)))
    fleg = Image.new("RGBA", (fw_px, fh_px), (16, 20, 19, 255))
    fd = ImageDraw.Draw(fleg)
    f_kl = _load_font(10)
    for lbl, kx in [("MENISCUS", -0.090), ("VORTEX", -0.030), ("CAUSTIC", 0.030), ("KELVIN", 0.090)]:
        kb = f_kl.getbbox(lbl)
        tw = kb[2] - kb[0]
        px = ((kx + fw_m * 0.5) / fw_m) * fw_px - tw * 0.5 - kb[0]
        fd.text((px, 4 - kb[1]), lbl, fill=(224, 232, 230, 255), font=f_kl)
    fleg_np = np.array(fleg, dtype=np.float32) / 255.0
    fx0, fy0 = int(round(0.04 * size)), int(round(0.18 * size))
    r[fy0:fy0 + fh_px, fx0:fx0 + fw_px] = fleg_np[..., 0]
    g[fy0:fy0 + fh_px, fx0:fx0 + fw_px] = fleg_np[..., 1]
    b[fy0:fy0 + fh_px, fx0:fx0 + fw_px] = fleg_np[..., 2]
    metal[fy0:fy0 + fh_px, fx0:fx0 + fw_px] = 0.14
    rough[fy0:fy0 + fh_px, fx0:fx0 + fw_px] = 0.28

    # Reserved amber_led patch [0.31..0.42] x [0.90..0.95]
    in_led = (uu >= 0.31) & (uu <= 0.42) & (vv >= 0.90) & (vv <= 0.95)
    r = np.where(in_led, 1.00, r)
    g = np.where(in_led, 0.64, g)
    b = np.where(in_led, 0.30, b)
    metal = np.where(in_led, 0.02, metal)
    rough = np.where(in_led, 0.14, rough)

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    nx, ny = _height_to_normal_rg(h_field, 0.38)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_emerald_granite_tex(size: int = 512) -> tuple[bytes, bytes]:
    """Speckled dark emerald-black honed granite base slab texture."""
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n1 = _value_noise(uu, vv, 96, 96, 22241)
    n2 = _value_noise(uu, vv, 210, 210, 22247)
    n3 = _value_noise(uu, vv, 42, 42, 22259)
    speck = np.clip((n2 - 0.68) * 3.4, 0.0, 1.0)
    em_fleck = np.clip((n1 - 0.72) * 3.8, 0.0, 1.0)
    r = 0.036 + 0.020 * n3 + 0.095 * speck + 0.025 * em_fleck
    g = 0.048 + 0.028 * n3 + 0.115 * speck + 0.115 * em_fleck
    b = 0.045 + 0.024 * n3 + 0.110 * speck + 0.080 * em_fleck
    rough = np.clip(0.24 - 0.10 * speck + 0.06 * (1.0 - n1), 0.12, 0.34)
    metal = np.clip(0.06 + 0.24 * speck, 0.04, 0.32)
    ao = 0.92 + 0.08 * n3
    nx, ny = _height_to_normal_rg(n2 * 0.25 + n1 * 0.15, 0.32)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def forge_caustic_borosilicate_organ() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_organ_atlas(1024)
    gran_ar, gran_nm = _bake_emerald_granite_tex(512)
    disp_ar = _utility_png(0.010, 0.016, 0.018, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.90, 0.95, 0.99, 0.06, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    # OPAQUE on mat_granite_base; ONLY mat_organ_ar_glass has "glass" / "BLEND".
    materials = [
        GlbMaterialSpec("mat_organ_chassis", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_granite_base", gran_ar, gran_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_organ_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.06, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_organ_ar_glass", glass_ar, glass_nm, (0.90, 0.95, 0.99, 0.06), 0.0, 0.02, (0.0, 0.0, 0.0), "BLEND"),
    ]

    feet = [
        _uv_rubber(
            translate_mesh(
                make_chamfered_box(0.036, 0.008, 0.030, 0.001, 0.0008, segments=1),
                sx * 0.168, -0.078, fz,
            )
        )
        for sx in (-1.0, 1.0)
        for fz in (-0.040, 0.038)
    ]

    # Speckled dark emerald-black honed granite base slab (depth 0.128 < 0.18 m so never split)
    granite_slab = _uv_patch(
        translate_mesh(
            make_chamfered_box(TOTAL_W, 0.036, 0.128, 0.0035, 0.0022, segments=2),
            0.0, -0.056, -0.004,
        ),
        0.04, 0.96, 0.04, 0.80,
    )

    # Horizontal brushed dark-gunmetal stainless manifold bar seated atop granite base (y in [-0.038 .. -0.023])
    manifold_bar = _uv_gunmetal(
        translate_mesh(make_chamfered_box(0.354, 0.015, 0.044, 0.0014, 0.0010, segments=2), 0.0, -0.0305, 0.014)
    )
    # Manifold front silkscreen strip
    man_v_span = (0.92 * 1024 / 0.352) * 0.014 / 1024.0
    man_label = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.352, 0.014, 0.0012, 0.0002), 0.0, -0.0305, 0.0364),
            -0.176, 0.176, -0.0375, -0.0235,
        ),
        0.92, man_v_span, 0.04, 0.06,
    )
    # Foreground granite control legend strip
    fg_v_span = (0.92 * 1024 / 0.376) * 0.030 / 1024.0
    fg_label = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.376, 0.030, 0.0014, 0.0002), 0.0, -0.056, 0.0604),
            -0.188, 0.188, -0.071, -0.041,
        ),
        0.92, fg_v_span, 0.04, 0.18,
    )

    # Proud machined brushed-copper end-plates + 4 countersunk black hex-socket bolts each
    end_plates: list[MeshData] = []
    bolt_prof = [(0.0, 0.0), (0.0, 0.0022), (0.0018, 0.0022), (0.0022, 0.0015), (0.0022, 0.0)]
    for sx in (-1.0, 1.0):
        px = sx * 0.184
        end_plates.append(
            _uv_copper(
                translate_mesh(make_chamfered_box(0.015, 0.024, 0.048, 0.0015, 0.0010, segments=1), px, -0.029, 0.014)
            )
        )
        for by in (-0.036, -0.022):
            for bz in (0.002, 0.026):
                b_mesh = rotate_mesh_x(make_lathe_solid(bolt_prof, radial_segs=6), math.pi * 0.5)
                # Mount flush on front/side faces so bolts clearly read in Tripod & Askew
                b_front = translate_mesh(
                    make_lathe_solid(bolt_prof, radial_segs=6),
                    px + sx * 0.001, by, 0.0382,
                )
                end_plates.append(_uv_black_bolt(b_front))
                b_top = translate_mesh(
                    rotate_mesh_x(make_lathe_solid(bolt_prof, radial_segs=6), -math.pi * 0.5),
                    px, -0.0168, bz,
                )
                end_plates.append(_uv_black_bolt(b_top))
                _ = b_mesh

    # 24 circular socket collars with warm copper base O-ring seats strictly at y = -0.023 (below screen bottom -0.021)
    sockets: list[MeshData] = []
    collar_prof = [(0.0, 0.0056), (0.0026, 0.0056), (0.0026, 0.0044), (0.0010, 0.0044), (0.0, 0.0044)]
    oring_prof = [(0.0, 0.0051), (0.0014, 0.0051), (0.0014, 0.0042), (0.0, 0.0042)]
    for i in range(24):
        cx = -0.158 + (i / 23.0) * 0.316
        cz = 0.0205 if (i & 1) == 0 else 0.0115
        col = translate_mesh(rotate_mesh_x(make_lathe_solid(collar_prof, radial_segs=14), -math.pi * 0.5), cx, -0.0232, cz)
        # Re-close bottom cap on lathe for CCW safety via simple disc-free solid ring
        solid_collar = translate_mesh(
            rotate_mesh_x(
                make_lathe_solid(
                    [(0.0, 0.0), (0.0, 0.0054), (0.0024, 0.0054), (0.0026, 0.0046), (0.0026, 0.0)],
                    radial_segs=12,
                ),
                -math.pi * 0.5,
            ),
            cx, -0.0232, cz,
        )
        solid_oring = translate_mesh(
            rotate_mesh_x(
                make_lathe_solid([(0.0, 0.0), (0.0, 0.0059), (0.0012, 0.0059), (0.0012, 0.0)], radial_segs=12),
                -math.pi * 0.5,
            ),
            cx, -0.0235, cz,
        )
        sockets.append(_uv_gunmetal(solid_collar))
        sockets.append(_uv_copper(solid_oring))
        _ = (col, collar_prof, oring_prof)

    # Vertical dark-gunmetal architectural arch framing Display_Organ cleanly
    back_wall = _uv_gunmetal(
        translate_mesh(make_beveled_box(0.376, 0.114, 0.036, 0.0028, segments=2), 0.0, 0.027, -0.002)
    )
    side_pillars = [
        _uv_gunmetal(
            translate_mesh(make_chamfered_box(0.016, 0.114, 0.044, 0.003, 0.0016, segments=1), sx * 0.180, 0.027, 0.004)
        )
        for sx in (-1.0, 1.0)
    ]
    top_lintel = _uv_gunmetal(
        translate_mesh(make_chamfered_box(0.376, 0.010, 0.044, 0.002, 0.0014, segments=1), 0.0, 0.080, 0.004)
    )
    bezel = _uv_gunmetal(
        make_recessed_bezel_rim(
            SCR_W, SCR_H, rim_w=0.0040, depth=0.006,
            cx=SCR_CX, cy=SCR_CY, cz=0.0195, chamfer=0.0008,
        )
    )

    mesh_chassis = merge_meshes([*feet, manifold_bar, man_label, fg_label, *end_plates, *sockets, back_wall, *side_pillars, top_lintel, bezel])

    # Co-planar Display_Organ + Glass_Organ (dot = 1.000000, axis_dot = 1.000000)
    pre_screen = translate_mesh(make_display_quad(SCR_W, SCR_H, 0.0180), SCR_CX, SCR_CY, 0.0)
    pre_glass = translate_mesh(
        remap_glass_safe_uv(make_display_quad(SCR_W + 0.002, SCR_H + 0.002, 0.0212)),
        SCR_CX, SCR_CY, 0.0,
    )

    # Subtle warm copper status jewel on left edge of foreground deck
    mesh_emitter = _uv_amber_led(translate_mesh(_slim_box(0.010, 0.0022, 0.0016, 0.0002), -0.172, -0.056, 0.0616))

    # 4 x 56-segment diamond-knurled dark-titanium rotary knobs with warm brushed-copper 45-deg top crown chamfers
    copper_crown_prof = [
        (0.0056, 0.0),
        (0.0056, 0.0104),
        (0.0070, 0.0104),
        (0.0080, 0.0094),
        (0.0080, 0.0076),
        (0.0077, 0.0068),
        (0.0076, 0.0),
    ]
    mesh_knob = merge_meshes([
        _uv_titanium(make_diamond_cut_knob(radius=0.0106, depth=0.0156, radial_segs=56, chamfer=0.0006, knurl_amp=0.00034)),
        _uv_copper(make_lathe_solid(copper_crown_prof, radial_segs=56)),
        _uv_pip(translate_mesh(_slim_box(0.0016, 0.0046, 0.0012, 0.00014), 0.0, 0.0040, 0.0082)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("granite_base", granite_slab),
        ("knob", mesh_knob),
        ("emitter", mesh_emitter),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"caustic-borosilicate-organ/{nm}")

    verify_uv_and_tilt_hygiene(
        "caustic-borosilicate-organ",
        [
            ("mesh_organ_chassis", mesh_chassis, False),
            ("mesh_organ_granite_base", granite_slab, False),
            ("mesh_organ_knob", mesh_knob, False),
            ("mesh_organ_emitter", mesh_emitter, True),
            ("mesh_organ_glass", pre_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_organ_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_organ_granite_base", granite_slab, 1),
        GlbMeshSpec("mesh_organ_knob", mesh_knob, 0),
        GlbMeshSpec("mesh_organ_emitter", mesh_emitter, 0),
        GlbMeshSpec("mesh_organ_display", pre_screen, 2),
        GlbMeshSpec("mesh_organ_glass", pre_glass, 3),
    ]

    ctrl_z = 0.0686
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Granite_Base", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Organ_Emitter", 3, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Organ", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Organ", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_Meniscus", 2, (-0.090, -0.056, ctrl_z)),
        GlbNodeSpec("Knob_Vortex", 2, (-0.030, -0.056, ctrl_z)),
        GlbNodeSpec("Knob_CausticThrow", 2, (0.030, -0.056, ctrl_z)),
        GlbNodeSpec("Knob_Kelvin", 2, (0.090, -0.056, ctrl_z)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "caustic-borosilicate-organ")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"caustic-borosilicate-organ instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "caustic_borosilicate_organ.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] caustic_borosilicate_organ.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_caustic_borosilicate_organ()
