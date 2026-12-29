"""Standalone CAD forge script for `phys-ultrasonic-levitator` — 40 kHz Ultrasonic Phased-Array Acoustic Levitation Lattice.

Forges `assets/models/phys_ultrasonic_levitator.glb` (420 x 154 x 144 mm Noir optical table + brass micrometers):
- Precision Noir optical-table baseplate in matte black titanium with engraved coordinate vernier ticks
  and M6 tap-grid texture, supported on 4 damped pneumatic isolation feet (no baked bench slabs).
- Twin opposing curved black-anodized ultrasonic transducer array towers lined with recessed
  micro-perforated 24k gold piezo emitter grilles.
- Central anti-reflective quartz optical chamber (`Display_Chamber` + `Glass_Chamber`, exact 3:1, dot > 0.999).
- 4 solid machined brass 56-segment micrometer vernier dials (`Knob_Phase`, `Knob_LaserGain`,
  `Knob_Damping`, `Switch_Harmonic`) mounted along the front micrometer control deck.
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
    make_recessed_bezel_rim,
    merge_meshes,
    offset_scale_uv,
    remap_glass_safe_uv,
    remap_planar_uv_xy,
    rotate_mesh_y,
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise
from cad_lib.uv_linter import verify_uv_and_tilt_hygiene

BASE_W = 0.420
BASE_H = 0.036
BASE_D = 0.144
CHAMBER_W = 0.258
CHAMBER_H = 0.086
CHAMBER_CX = 0.0
CHAMBER_CY = 0.018
FRONT_Z = 0.068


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
def _uv_noir_ti(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.03, 0.34, 0.44, 0.82)


def _uv_piezo_gold(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.37, 0.65, 0.44, 0.82)


def _uv_brass(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.68, 0.84, 0.44, 0.62)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.68, 0.84, 0.65, 0.82)


def _uv_cyan_pip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.86, 0.97, 0.44, 0.62)


def _uv_laser_emit(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.025, 0.105, 0.907, 0.943)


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


def _bake_levitator_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    bead = 0.6 * _value_noise(uu, vv, 180, 180, 20301) + 0.4 * _value_noise(uu, vv, 80, 80, 20303)
    brush = 0.65 * _value_noise(uu, vv, 16, 220, 20309) + 0.35 * _value_noise(uu, vv, 52, 160, 20311)

    # Matte black titanium optical-table finish
    r = np.full_like(uu, 0.056) + (bead - 0.5) * 0.012
    g = np.full_like(uu, 0.058) + (bead - 0.5) * 0.012
    b = np.full_like(uu, 0.064) + (bead - 0.5) * 0.014
    rough = np.clip(0.46 + (bead - 0.5) * 0.06, 0.38, 0.56)
    metal = np.full_like(uu, 0.78)
    ao = 0.94 + 0.06 * bead
    h_field = bead * 0.35

    # Micro-perforated 24k gold piezo emitter grille [0.36..0.66] x [0.42..0.84]
    in_piezo = (uu >= 0.36) & (uu <= 0.66) & (vv >= 0.42) & (vv <= 0.84)
    gx = (uu - 0.36) * 140.0
    gy = (vv - 0.42) * 140.0
    fx = np.mod(gx, 1.0) - 0.5
    fy = np.mod(gy + 0.5 * np.mod(np.floor(gx), 2.0), 1.0) - 0.5
    hole = (fx * fx + fy * fy) < (0.28 * 0.28)
    pr = np.where(hole, 0.06, 0.92 + (brush - 0.5) * 0.06)
    pg = np.where(hole, 0.04, 0.72 + (brush - 0.5) * 0.05)
    pb = np.where(hole, 0.02, 0.26 + (brush - 0.5) * 0.04)
    r = np.where(in_piezo, pr, r)
    g = np.where(in_piezo, pg, g)
    b = np.where(in_piezo, pb, b)
    metal = np.where(in_piezo, np.where(hole, 0.15, 0.97), metal)
    rough = np.where(in_piezo, np.where(hole, 0.82, 0.22), rough)
    h_field = np.where(in_piezo, np.where(hole, 0.0, 0.88), h_field)

    # Solid machined brass micrometer dials [0.67..0.85] x [0.42..0.63]
    in_brass = (uu >= 0.67) & (uu <= 0.85) & (vv >= 0.42) & (vv <= 0.63)
    r = np.where(in_brass, 0.88 + (brush - 0.5) * 0.05, r)
    g = np.where(in_brass, 0.68 + (brush - 0.5) * 0.04, g)
    b = np.where(in_brass, 0.28 + (brush - 0.5) * 0.03, b)
    metal = np.where(in_brass, 0.96, metal)
    rough = np.where(in_brass, np.clip(0.22 + (brush - 0.5) * 0.05, 0.16, 0.30), rough)
    h_field = np.where(in_brass, brush * 0.42, h_field)

    # Elastomer isolation feet [0.67..0.85] x [0.64..0.84]
    in_rub = (uu >= 0.67) & (uu <= 0.85) & (vv >= 0.64) & (vv <= 0.84)
    r = np.where(in_rub, 0.025, r)
    g = np.where(in_rub, 0.026, g)
    b = np.where(in_rub, 0.030, b)
    metal = np.where(in_rub, 0.02, metal)
    rough = np.where(in_rub, 0.90, rough)

    # Cyan vernier pointer pip [0.86..0.98] x [0.42..0.63]
    in_pip = (uu >= 0.86) & (uu <= 0.98) & (vv >= 0.42) & (vv <= 0.63)
    r = np.where(in_pip, 0.24, r)
    g = np.where(in_pip, 0.92, g)
    b = np.where(in_pip, 1.00, b)
    metal = np.where(in_pip, 0.12, metal)
    rough = np.where(in_pip, 0.25, rough)

    # Front optical-table vernier coordinate legend apron (396 x 34 mm)
    sw_m, sh_m = 0.396, 0.034
    iw = int(round(0.94 * size))
    ih = max(24, int(round((iw / sw_m) * sh_m)))
    leg = Image.new("RGBA", (iw, ih), (18, 20, 24, 255))
    draw = ImageDraw.Draw(leg)
    f_lbl = _load_font(9)
    # Engraved vernier millimeter ticks across the top bevel line
    for ti in range(41):
        tx = int(round((0.03 + 0.94 * (ti / 40.0)) * iw))
        th = 6 if ti % 5 == 0 else 3
        draw.line([(tx, 1), (tx, 1 + th)], fill=(180, 198, 212, 220), width=1)
    for lbl, cx, cy in [
        ("40 kHz ARRAY", -0.145, -0.006),
        ("PHASE", -0.042, 0.0085),
        ("LASER", 0.016, 0.0085),
        ("DAMPING", 0.074, 0.0085),
        ("HARM", 0.132, 0.0085),
    ]:
        bb = f_lbl.getbbox(lbl)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        px = ((cx + sw_m * 0.5) / sw_m) * iw - tw * 0.5 - bb[0]
        py = ((sh_m * 0.5 - cy) / sh_m) * ih - th * 0.5 - bb[1]
        draw.text((px, py), lbl, fill=(218, 232, 240, 255) if not lbl.startswith("40") else (102, 228, 246, 255), font=f_lbl)
    leg_np = np.array(leg, dtype=np.float32) / 255.0
    x0_i, y0_i = int(round(0.03 * size)), int(round(0.08 * size))
    x1_i, y1_i = x0_i + leg_np.shape[1], y0_i + leg_np.shape[0]
    r[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 0]
    g[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 1]
    b[y0_i:y1_i, x0_i:x1_i] = leg_np[..., 2]
    metal[y0_i:y1_i, x0_i:x1_i] = 0.25
    rough[y0_i:y1_i, x0_i:x1_i] = 0.44

    # Cyan laser collimator slit strictly in jewel_led UV band [0.0..0.12) x [0.90..0.95]
    in_laser = (uu >= 0.02) & (uu <= 0.11) & (vv >= 0.90) & (vv <= 0.95)
    r = np.where(in_laser, 0.16, r)
    g = np.where(in_laser, 0.94, g)
    b = np.where(in_laser, 1.00, b)
    metal = np.where(in_laser, 0.02, metal)
    rough = np.where(in_laser, 0.12, rough)

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    nx, ny = _height_to_normal_rg(h_field, 0.62)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def forge_phys_ultrasonic_levitator() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_levitator_atlas(1024)
    disp_ar = _utility_png(0.008, 0.014, 0.022, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.84, 0.94, 0.98, 0.07, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_levitator_chassis", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_levitator_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.08, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_levitator_ar_glass", glass_ar, glass_nm, (0.86, 0.95, 1.00, 0.07), 0.0, 0.02, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # Pneumatic isolation feet (NO baked bench slab)
    feet = [
        _uv_rubber(
            translate_mesh(
                make_chamfered_box(0.036, 0.009, 0.032, 0.001, 0.0008, segments=1),
                sx * 0.168, -0.0705, fz,
            )
        )
        for sx in (-1.0, 1.0)
        for fz in (-0.046, 0.044)
    ]

    # Precision Noir optical-table baseplate (y from -0.066 to -0.030)
    baseplate = _uv_noir_ti(
        translate_mesh(
            make_chamfered_box(BASE_W, BASE_H, BASE_D, 0.0045, 0.0018, segments=2),
            0.0, -0.048, 0.0,
        )
    )

    # Engraved front micrometer deck strip (396 x 34 mm)
    av_span = (0.94 * 1024 / 0.396) * 0.034 / 1024.0
    apron = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.396, 0.034, 0.0024, 0.0004), 0.0, -0.048, FRONT_Z + 0.0048),
            -0.198, 0.198, -0.065, -0.031,
        ),
        0.94, av_span, 0.03, 0.08,
    )

    # Twin opposing curved black-anodized ultrasonic phased-array towers flanking central chamber
    # Each tower built as 3 angled segments forming a concave parabolic acoustic focus facing x = 0
    tower_parts: list[MeshData] = []
    piezo_grilles: list[MeshData] = []
    for sx in (-1.0, 1.0):
        tx_outer = sx * 0.166
        # Heavy vertical outer spine pillar
        tower_parts.append(
            _uv_noir_ti(
                translate_mesh(
                    make_beveled_box(0.046, 0.106, 0.096, 0.0028, segments=2),
                    tx_outer, 0.022, 0.0,
                )
            )
        )
        # Concave 3-segment piezo emitter array facing inward toward chamber center
        for si, (sy, tilt_deg) in enumerate([(-0.012, -16.0), (0.022, 0.0), (0.056, 16.0)]):
            inner_x = sx * (0.140 - (0.003 if si != 1 else 0.0))
            grille = _uv_piezo_gold(
                translate_mesh(
                    rotate_mesh_y(_slim_box(0.006, 0.030, 0.068, 0.0006), math.radians(sx * tilt_deg * 0.45)),
                    inner_x, sy, 0.008,
                )
            )
            piezo_grilles.append(grille)
        # Top tensioned machined cross-collar cap
        tower_parts.append(
            _uv_brass(
                translate_mesh(_slim_box(0.048, 0.006, 0.098, 0.0008), tx_outer, 0.077, 0.0)
            )
        )

    # Upper & rear optical bridge housing framing the quartz chamber cleanly
    top_bridge = _uv_noir_ti(
        translate_mesh(make_chamfered_box(CHAMBER_W + 0.032, 0.016, 0.088, 0.0020, 0.0014, segments=2), 0.0, 0.069, 0.002)
    )
    rear_baffle = _uv_noir_ti(
        translate_mesh(make_beveled_box(CHAMBER_W + 0.020, CHAMBER_H + 0.016, 0.022, 0.0018, segments=2), 0.0, CHAMBER_CY, -0.020)
    )
    chamber_rim = _uv_noir_ti(
        make_recessed_bezel_rim(
            CHAMBER_W, CHAMBER_H, rim_w=0.0065, depth=0.0120,
            cx=CHAMBER_CX, cy=CHAMBER_CY, cz=0.0365, chamfer=0.0007,
        )
    )

    mesh_chassis = merge_meshes([*feet, baseplate, apron, *tower_parts, *piezo_grilles, top_bridge, rear_baffle, chamber_rim])

    # Laser collimation aperture slits on inner tower faces (emitter mesh strictly in jewel_led UV)
    mesh_emitter = merge_meshes([
        _uv_laser_emit(translate_mesh(_slim_box(0.0024, 0.0024, 0.014, 0.0002), sx * 0.133, ly, 0.028))
        for sx in (-1.0, 1.0)
        for ly in (0.006, 0.036)
    ])

    # Co-planar quartz optical chamber (Display_Chamber + Glass_Chamber, dot = 1.000000 > 0.999)
    pre_screen = translate_mesh(make_display_quad(CHAMBER_W, CHAMBER_H, 0.0345), CHAMBER_CX, CHAMBER_CY, 0.0)
    pre_glass = translate_mesh(
        remap_glass_safe_uv(make_display_quad(CHAMBER_W + 0.002, CHAMBER_H + 0.002, 0.0385)),
        CHAMBER_CX, CHAMBER_CY, 0.0,
    )

    # 4 x 56-segment solid machined brass micrometer vernier dials + harmonic toggle switch
    mesh_knob = merge_meshes([
        _uv_brass(make_diamond_cut_knob(radius=0.0098, depth=0.0156, radial_segs=56, chamfer=0.0005, knurl_amp=0.00034)),
        _uv_cyan_pip(translate_mesh(_slim_box(0.0015, 0.0048, 0.0012, 0.00015), 0.0, 0.0040, 0.0079)),
    ])
    mesh_switch = merge_meshes([
        _uv_brass(make_diamond_cut_knob(radius=0.0086, depth=0.0146, radial_segs=56, chamfer=0.0005, knurl_amp=0.00028)),
        _uv_cyan_pip(translate_mesh(_slim_box(0.0022, 0.0124, 0.0025, 0.00025), 0.0, 0.0, 0.0080)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("knob", mesh_knob),
        ("switch", mesh_switch),
        ("emitter", mesh_emitter),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"phys-ultrasonic-levitator/{nm}")

    verify_uv_and_tilt_hygiene(
        "phys-ultrasonic-levitator",
        [
            ("mesh_levitator_chassis", mesh_chassis, False),
            ("mesh_levitator_knob", mesh_knob, False),
            ("mesh_levitator_switch", mesh_switch, False),
            ("mesh_levitator_emitter", mesh_emitter, True),
            ("mesh_levitator_glass", pre_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_levitator_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_levitator_knob", mesh_knob, 0),
        GlbMeshSpec("mesh_levitator_switch", mesh_switch, 0),
        GlbMeshSpec("mesh_levitator_emitter", mesh_emitter, 0),
        GlbMeshSpec("mesh_levitator_display", pre_screen, 1),
        GlbMeshSpec("mesh_levitator_glass", pre_glass, 2),
    ]

    ctrl_z = FRONT_Z + 0.0136
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Levitator_Emitter", 3, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_Chamber", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Chamber", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_Phase", 1, (-0.042, -0.0548, ctrl_z)),
        GlbNodeSpec("Knob_LaserGain", 1, (0.016, -0.0548, ctrl_z)),
        GlbNodeSpec("Knob_Damping", 1, (0.074, -0.0548, ctrl_z)),
        GlbNodeSpec("Switch_Harmonic", 2, (0.132, -0.0548, ctrl_z)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "phys-ultrasonic-levitator")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"phys-ultrasonic-levitator instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "phys_ultrasonic_levitator.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] phys_ultrasonic_levitator.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_phys_ultrasonic_levitator()
