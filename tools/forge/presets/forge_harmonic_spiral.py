"""Standalone CAD forge script for Circular CNC Optical-Glass Constant-Q Harmonic Pitch Spiral.

Forges `assets/models/harmonic-spiral.glb` (260 x 260 x 190 mm tilted circular optical bench turret):
- Heavy black-anodized baseplate + twin machined brass/gunmetal trunnion uprights & lock wheels.
- Circular black-anodized aluminum turret barrel (216 mm OD) tilted at 62 deg from horizontal (-28 deg X).
- True 64-segment circular 1:1 AR sapphire glass display disk (radius 86 mm) + 12 outer clock ticks.
- Front tilted apron (-25 deg X): 3 machined rotary trim knobs (`Knob_SpiralGain`, `Knob_SpiralTilt`,
  `Knob_SpiralLink`) + `Button_SpiralLock` with zero collider overlap.
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tools" / "forge"))

from cad_lib.bevel_mesh import (
    MeshData,
    assert_ccw_outward,
    compute_weighted_normals_and_tangents,
    make_beveled_box,
    make_chamfered_box,
    make_lathe_solid,
    merge_meshes,
    offset_scale_uv,
    rotate_mesh_x,
    rotate_mesh_y,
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

TURRET_TILT = math.radians(-28.0)  # 62 deg from horizontal
TURRET_Y = 0.036
TURRET_Z = -0.012
DISK_R = 0.086

APRON_TILT = math.radians(-25.0)
APRON_Y = -0.072
APRON_Z = 0.056


def _utility_png(r: float, g: float, b: float, a: float, size: int = 16) -> bytes:
    arr = np.zeros((size, size, 4), dtype=np.uint8)
    arr[..., 0] = int(round(r * 255))
    arr[..., 1] = int(round(g * 255))
    arr[..., 2] = int(round(b * 255))
    arr[..., 3] = int(round(a * 255))
    return _encode_png_bytes(arr)


def _normalize_uv(m: MeshData) -> MeshData:
    uv = m.uvs.copy()
    u_min, u_max = float(uv[:, 0].min()), float(uv[:, 0].max())
    v_min, v_max = float(uv[:, 1].min()), float(uv[:, 1].max())
    uv[:, 0] = (uv[:, 0] - u_min) / max(u_max - u_min, 1e-6)
    uv[:, 1] = (uv[:, 1] - v_min) / max(v_max - v_min, 1e-6)
    return MeshData(m.positions.copy(), m.normals.copy(), m.tangents.copy(), uv, m.indices.copy())


def _uv_patch(m: MeshData, su: float, sv: float, ou: float, ov: float) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), su, sv, ou, ov)


def _uv_black_cnc(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.42, 0.30, 0.025, 0.54)


def _uv_gunmetal(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.42, 0.30, 0.545, 0.54)


# Utility swatch strips inside vv in [0.90..0.95]
def _uv_brass(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.055, 0.04, 0.135, 0.905)


def _uv_cyan_idx(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.330, 0.905)


def _uv_gold_tick(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.075, 0.04, 0.208, 0.905)


def _uv_dark_cap(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.745, 0.905)


def _uv_recess(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.505, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.625, 0.905)


def _make_circular_disk(radius: float, z: float, segs: int = 64) -> MeshData:
    """Closed-edge circular +Z display disk with exact 1:1 padded radial UV mapping."""
    pos = np.zeros((segs + 1, 3), dtype=np.float32)
    uv = np.zeros((segs + 1, 2), dtype=np.float32)
    pos[0] = [0.0, 0.0, z]
    uv[0] = [0.5, 0.5]
    for i in range(segs):
        ang = (i / segs) * 2.0 * math.pi
        x = radius * math.cos(ang)
        y = radius * math.sin(ang)
        pos[i + 1] = [x, y, z]
        uv[i + 1] = [
            0.5 + (x / (2.0 * radius)) * 0.984,
            0.5 - (y / (2.0 * radius)) * 0.984,
        ]
    indices = []
    for i in range(segs):
        i_next = 1 + ((i + 1) % segs)
        indices.extend([0, i + 1, i_next])
    idx = np.array(indices, dtype=np.uint32)
    nrm, tan = compute_weighted_normals_and_tangents(pos, uv, idx)
    return MeshData(pos, nrm, tan, uv, idx)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0003) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _apron_pos(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
    c, s = math.cos(APRON_TILT), math.sin(APRON_TILT)
    return (lx, APRON_Y + c * ly - s * lz, APRON_Z + s * ly + c * lz)


def _quat_x(rad: float) -> tuple[float, float, float, float]:
    return (math.sin(rad * 0.5), 0.0, 0.0, math.cos(rad * 0.5))


def _quat_to_mat3(q: tuple[float, float, float, float] | None) -> np.ndarray:
    if q is None:
        return np.eye(3, dtype=np.float32)
    x, y, z, w = q
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ], dtype=np.float32)


def _assert_no_collider_overlap(meshes: list[GlbMeshSpec], nodes: list[GlbNodeSpec], label: str) -> None:
    prefixes = ("Knob_", "Button_", "Fader_", "Touch_")
    aabbs: list[tuple[str, np.ndarray, np.ndarray]] = []
    for n in nodes:
        if not n.name.startswith(prefixes):
            continue
        rot = _quat_to_mat3(n.rotation)
        pos = (meshes[n.mesh_index].mesh.positions * np.array(n.scale, dtype=np.float32)) @ rot.T
        pos = pos + np.array(n.translation, dtype=np.float32)
        aabbs.append((n.name, pos.min(axis=0) - 0.004, pos.max(axis=0) + 0.004))
    for i in range(len(aabbs)):
        na, mina, maxa = aabbs[i]
        for j in range(i + 1, len(aabbs)):
            nb, minb, maxb = aabbs[j]
            if np.all(mina < maxb) and np.all(maxa > minb):
                raise ValueError(f"{label}: 3D collider AABB overlap between {na} and {nb}")


def _bake_optical_atlas(size: int = 512) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.65 * _value_noise(uu, vv, 10, 160, 601) + 0.35 * _value_noise(uu, vv, 48, 48, 607)
    fine = _value_noise(uu, vv, 96, 96, 613)

    # Anodized black CNC aluminum base
    r = 0.070 + (streak - 0.5) * 0.016
    g = 0.076 + (streak - 0.5) * 0.018
    b = 0.090 + (streak - 0.5) * 0.020
    rough = np.clip(0.28 + (streak - 0.5) * 0.09, 0.18, 0.40)
    metal = np.full_like(uu, 0.90)
    ao = 0.90 + 0.10 * fine

    # Gunmetal trunnion patch (right half)
    in_gun = (vv >= 0.50) & (vv < 0.87) & (uu >= 0.50)
    r = np.where(in_gun, 0.24 + (streak - 0.5) * 0.028, r)
    g = np.where(in_gun, 0.26 + (streak - 0.5) * 0.028, g)
    b = np.where(in_gun, 0.30 + (streak - 0.5) * 0.032, b)
    rough = np.where(in_gun, 0.26, rough)
    metal = np.where(in_gun, 0.94, metal)

    in_sw = (vv >= 0.89) & (vv <= 0.96)
    swatches = [
        (0.132, 0.194, (0.78, 0.62, 0.28), 0.96, 0.20),  # machined brass (safe non-emissive)
        (0.204, 0.288, (0.94, 0.78, 0.34), 0.94, 0.18),  # gold clock tick (<= 0.288 safe)
        (0.315, 0.425, (0.18, 0.90, 0.82), 0.15, 0.20),  # cyan-emerald indicator (emissive UV zone)
        (0.495, 0.595, (0.03, 0.04, 0.06), 0.22, 0.56),  # inner optical recess
        (0.615, 0.715, (0.045, 0.048, 0.055), 0.04, 0.90),  # elastomer feet
        (0.735, 0.835, (0.11, 0.12, 0.14), 0.68, 0.32),  # dark knurled cap (non-emissive)
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    nx, ny = _height_to_normal_rg(streak * 0.75 + fine * 0.25, 0.85)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _bake_slate_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.55 * _value_noise(uu, vv, 18, 18, 617) + 0.45 * _value_noise(uu, vv, 64, 64, 631)
    base = 0.044 + (n - 0.5) * 0.011
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.93, base * 0.97, base * 1.08, np.clip(0.89 + (n - 0.5) * 0.08, 0.8, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.30), np.full_like(uu, 0.03), 0.90 + 0.10 * n)),
    )


def forge_harmonic_spiral() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_optical_atlas(512)
    bench_ar, bench_nm = _bake_slate_bench(256)
    disp_ar = _utility_png(0.02, 0.04, 0.07, 0.16, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.03, 0.08, 0.12, 0.14, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_optical_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.05, 1.0),
        GlbMaterialSpec("mat_spiral_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.15, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_ar_glass", glass_ar, glass_nm, (0.03, 0.08, 0.13, 0.14), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    plinth = clamp_non_emissive_uv(translate_mesh(make_beveled_box(0.460, 0.020, 0.360, 0.0022, segments=2), 0.0, -0.104, -0.015))

    # Heavy weighted black-anodized baseplate (256 x 24 x 190 mm)
    baseplate = _uv_black_cnc(translate_mesh(make_beveled_box(0.256, 0.024, 0.190, 0.0028, segments=2), 0.0, -0.082, -0.012))
    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.032, 0.008, 0.032, 0.001, 0.001, segments=1), sx * 0.104, -0.092, fz))
        for sx in (-1.0, 1.0)
        for fz in (0.056, -0.080)
    ]

    # Twin machined brass/gunmetal trunnion uprights & side lock wheels
    trunnions = []
    for sx in (-1.0, 1.0):
        trunnions.append(_uv_gunmetal(translate_mesh(
            make_chamfered_box(0.018, 0.128, 0.058, 0.008, 0.002, segments=2),
            sx * 0.118, -0.010, -0.012,
        )))
        # Side pivot axle & knurled brass lock wheel
        axle = rotate_mesh_y(make_lathe_solid([(0.0, 0.016), (0.012, 0.016), (0.014, 0.014), (0.014, 0.0)], radial_segs=56, knurl_amp=0.00035, knurl_r_range=(0, 1)), sx * math.pi * 0.5)
        trunnions.append(_uv_brass(translate_mesh(axle, sx * 0.126, TURRET_Y, TURRET_Z)))

    # Angled front control apron bar (-25 deg X)
    apron = translate_mesh(
        rotate_mesh_x(_uv_black_cnc(make_chamfered_box(0.244, 0.038, 0.028, 0.003, 0.0012, segments=2)), APRON_TILT),
        0.0, APRON_Y, APRON_Z,
    )

    # Circular optical turret barrel (216 mm OD, 52 mm depth) tilted at 62 deg from horizontal
    barrel_outer = _uv_black_cnc(make_lathe_solid([
        (-0.028, 0.0),
        (-0.028, 0.098),
        (-0.024, 0.106),
        (0.014, 0.108),
        (0.0202, 0.104),
        (0.0202, 0.088),
        (0.012, 0.088),
    ], radial_segs=64))
    aperture_bezel = _uv_brass(make_lathe_solid([
        (0.014, 0.0885),
        (0.025, 0.0885),
        (0.027, 0.094),
        (0.027, 0.101),
        (0.022, 0.104),
        (0.022, 0.099),
    ], radial_segs=64))
    inner_recess = _uv_recess(make_lathe_solid([
        (0.014, 0.0862),
        (0.024, 0.0862),
        (0.024, 0.0885),
        (0.014, 0.0885),
    ], radial_segs=64))
    # 12 radial outer clock index ticks matching the 12 pitch classes (C..B)
    ticks = []
    em_ticks = []
    for k in range(12):
        ang = (k / 12.0) * 2.0 * math.pi
        tx = 0.0955 * math.sin(ang)
        ty = 0.0955 * math.cos(ang)
        t = _slim_box(0.0024, 0.0024, 0.0020, 0.0002)
        if k == 0:
            em_ticks.append(_uv_cyan_idx(translate_mesh(t, tx, ty, 0.0276)))
        else:
            ticks.append(_uv_gold_tick(translate_mesh(t, tx, ty, 0.0276)))
    turret = translate_mesh(rotate_mesh_x(merge_meshes([barrel_outer, aperture_bezel, inner_recess, *ticks]), TURRET_TILT), 0.0, TURRET_Y, TURRET_Z)
    mesh_accent_emitter = translate_mesh(rotate_mesh_x(merge_meshes(em_ticks), TURRET_TILT), 0.0, TURRET_Y, TURRET_Z)
    assert_ccw_outward(mesh_accent_emitter, "harmonic-spiral/mesh_accent_emitter")

    mesh_chassis = merge_meshes([baseplate, *feet, *trunnions, apron, turret])
    assert_ccw_outward(mesh_chassis, "harmonic-spiral/mesh_chassis")

    # Reusable machined trim knob built in local +Z space
    knob_trim = merge_meshes([
        _uv_dark_cap(make_lathe_solid([(-0.003, 0.0105), (0.010, 0.0102), (0.012, 0.0088), (0.012, 0.0)], radial_segs=56, knurl_amp=0.00025, knurl_r_range=(0, 1))),
        _uv_brass(translate_mesh(make_lathe_solid([(0.0116, 0.0068), (0.0130, 0.0068), (0.0130, 0.0)], radial_segs=56), 0.0, 0.0, 0.0)),
        _uv_cyan_idx(translate_mesh(_slim_box(0.0018, 0.0046, 0.0014, 0.00015), 0.0, 0.0044, 0.0132)),
    ])
    btn_lock = merge_meshes([
        _uv_dark_cap(_slim_box(0.018, 0.010, 0.0055, 0.0006)),
        _uv_cyan_idx(translate_mesh(_slim_box(0.011, 0.0018, 0.0012, 0.00015), 0.0, 0.0026, 0.0028)),
    ])

    mesh_display = translate_mesh(rotate_mesh_x(_make_circular_disk(DISK_R, 0.0195, segs=64), TURRET_TILT), 0.0, TURRET_Y, TURRET_Z)
    pre_tilt_screen = _make_circular_disk(DISK_R, 0.0195, segs=64)
    pre_tilt_glass = remap_glass_safe_uv(_make_circular_disk(DISK_R + 0.0015, 0.0235, segs=64))
    mesh_glass = translate_mesh(rotate_mesh_x(pre_tilt_glass, TURRET_TILT), 0.0, TURRET_Y, TURRET_Z)

    for nm, m in [("plinth", plinth), ("knob", knob_trim), ("btn_lock", btn_lock), ("display", mesh_display), ("glass", mesh_glass)]:
        assert_ccw_outward(m, f"harmonic-spiral/{nm}")

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_plinth", plinth, 1),
        GlbMeshSpec("mesh_knob_trim_cap", knob_trim, 0),
        GlbMeshSpec("mesh_btn_lock_cap", btn_lock, 0),
        GlbMeshSpec("mesh_spiral_display", mesh_display, 2),
        GlbMeshSpec("mesh_ar_glass", mesh_glass, 3),
        GlbMeshSpec("mesh_accent_emitter", mesh_accent_emitter, 0),
    ]

    aq = _quat_x(APRON_TILT)
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Accent_Emitter", 6, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_HarmonicSpiral", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_AR_Screen", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_SpiralGain", 2, _apron_pos(-0.068, 0.0, 0.0175), rotation=aq),
        GlbNodeSpec("Knob_SpiralTilt", 2, _apron_pos(-0.016, 0.0, 0.0175), rotation=aq),
        GlbNodeSpec("Knob_SpiralLink", 2, _apron_pos(0.036, 0.0, 0.0175), rotation=aq),
        GlbNodeSpec("Button_SpiralLock", 3, _apron_pos(0.088, 0.0, 0.0165), rotation=aq),
    ]

    verify_uv_and_tilt_hygiene(
        "harmonic-spiral",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_plinth", plinth, False),
            ("mesh_accent_emitter", mesh_accent_emitter, True),
            ("mesh_ar_glass", mesh_glass, False),
        ],
        pre_tilt_screen=pre_tilt_screen,
        pre_tilt_glass=pre_tilt_glass,
    )
    _assert_no_collider_overlap(meshes, nodes, "harmonic-spiral")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"harmonic-spiral instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "harmonic-spiral.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] harmonic-spiral.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_harmonic_spiral()
