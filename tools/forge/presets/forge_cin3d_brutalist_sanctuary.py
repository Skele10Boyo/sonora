"""CAD Forge Archetype 2: Tadao Ando Board-Formed Concrete Light Sanctuary.

Forges `assets/models/cin3d-brutalist-sanctuary.glb` (<= 9,000 .glb tris, 3 meshes / .glb DC,
leaving 3 draw calls for obsidian water + 7 volumetric 34-deg beams + 3,000 instanced dust motes).
Texture VRAM budget: 1K albedo_rough (5.33 MB mipped) + 2K board-formed normal_metal_ao
(21.33 MB mipped) + 256 obsidian slate (0.67 MB mipped) ≈ 27.33 MB (<= 35 MB budget).
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tools" / "forge"))

from cad_lib.bevel_mesh import (
    assert_ccw_outward,
    clamp_non_emissive_uv,
    make_battered_slab,
    make_beveled_box,
    merge_meshes,
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise
from cad_lib.uv_linter import verify_uv_and_tilt_hygiene


def _bake_board_formed_concrete_2k(ar_size: int = 1024, nm_size: int = 2048) -> tuple[bytes, bytes]:
    """Bakes Tadao Ando cedar-plank board-formed concrete:
    - 1K albedo_rough.png (sRGB concrete mineral tones + roughness)
    - 2K normal_metal_ao.png (2048x2048 cedar woodgrain normal + 12mm expansion joints +
      conical tie-hole AO dimples + panel corner cavity AO).
    """
    # Normal + AO at 2048x2048 (2K)
    lin = np.linspace(0.0, 1.0, nm_size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    # 8 horizontal cedar plank courses per 1.8m formwork panel
    plank_idx = np.floor(vv * 8.0)
    plank_local = (vv * 8.0) - plank_idx
    plank_seam = (plank_local < 0.025) | (plank_local > 0.975)

    # 12 mm expansion joints (panel grid = 1x2 across texture -> sharp V-groove)
    panel_x = np.abs(uu - 0.5)
    panel_y = np.abs(vv - 0.5)
    exp_joint = (uu < 0.008) | (uu > 0.992) | (vv < 0.008) | (vv > 0.992) | (panel_x < 0.004) | (panel_y < 0.004)

    # Cedar-plank woodgrain normal fiber streaks along horizontal U
    grain_fine = _value_noise(uu, vv, 16, 512, 211)
    grain_ring = 0.5 + 0.5 * np.sin((plank_local * 3.8 + _value_noise(uu, vv, 6, 32, 223) * 1.4 + plank_idx * 1.7) * 2.0 * math.pi)
    pores = _value_noise(uu, vv, 256, 64, 227)
    plank_offset = ((np.sin(plank_idx * 12.9898) * 43758.5453) % 1.0) * 0.25

    h = (grain_ring * 0.48 + grain_fine * 0.34 + pores * 0.18 + plank_offset)
    h = np.where(plank_seam, h - 0.42, h)
    h = np.where(exp_joint, -0.75, h)

    # Form-tie cone holes (3 columns x 2 rows per panel, classic Tadao Ando 6-hole grid)
    tie_ao = np.ones_like(uu)
    for tx in (0.166, 0.500, 0.833):
        for ty in (0.25, 0.75):
            # Subtle offset away from center expansion joint
            ux = tx if abs(tx - 0.5) > 0.05 else 0.500
            if ux == 0.500:
                continue
            d = np.sqrt((uu - ux) ** 2 + (vv - ty) ** 2)
            cone = np.clip(1.0 - d / 0.017, 0.0, 1.0)
            h -= cone * cone * 0.85
            tie_ao *= np.where(d < 0.018, 0.28 + 0.72 * np.clip(d / 0.018, 0.0, 1.0), 1.0)

    # Extra architectural corner holes near 0.08 / 0.92
    for tx in (0.08, 0.42, 0.58, 0.92):
        for ty in (0.16, 0.84):
            d = np.sqrt((uu - tx) ** 2 + (vv - ty) ** 2)
            cone = np.clip(1.0 - d / 0.014, 0.0, 1.0)
            h -= cone * cone * 0.80
            tie_ao *= np.where(d < 0.016, 0.30 + 0.70 * np.clip(d / 0.016, 0.0, 1.0), 1.0)

    # Panel edge & seam cavity AO
    ao = (0.86 + 0.14 * grain_fine) * tie_ao
    ao = np.where(plank_seam, ao * 0.72, ao)
    ao = np.where(exp_joint, ao * 0.45, ao)
    metal = np.zeros_like(uu)
    nx, ny = _height_to_normal_rg(h, 2.8)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))

    # Albedo + roughness at 1024x1024 (1K)
    lin_a = np.linspace(0.0, 1.0, ar_size, endpoint=False, dtype=np.float32)
    ua, va = np.meshgrid(lin_a, lin_a)
    pidx_a = np.floor(va * 8.0)
    ploc_a = (va * 8.0) - pidx_a
    pvar = ((np.sin(pidx_a * 41.31) * 19234.12) % 1.0) * 0.05
    fbm_a = 0.6 * _value_noise(ua, va, 24, 24, 233) + 0.4 * _value_noise(ua, va, 96, 32, 239)
    seam_a = (ploc_a < 0.025) | (ploc_a > 0.975)
    joint_a = (ua < 0.008) | (ua > 0.992) | (va < 0.008) | (va > 0.992) | (np.abs(ua - 0.5) < 0.004) | (np.abs(va - 0.5) < 0.004)

    base = 0.36 + (fbm_a - 0.5) * 0.09 + pvar
    base = np.where(seam_a, base - 0.07, base)
    base = np.where(joint_a, base - 0.14, base)
    r = base * 0.99
    g = base * 0.985
    b = base * 0.97
    rough = np.clip(0.80 + (fbm_a - 0.5) * 0.14 + np.where(joint_a, 0.12, 0.0), 0.66, 0.96)
    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    return ar_png, nm_png


def _bake_obsidian_slate(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    fbm = 0.65 * _value_noise(uu, vv, 12, 12, 251) + 0.35 * _value_noise(uu, vv, 36, 36, 257)
    base = 0.032 + (fbm - 0.5) * 0.014
    r, g, b = base * 0.90, base * 0.96, base * 1.12
    rough = np.clip(0.24 + (fbm - 0.5) * 0.10, 0.12, 0.38)
    metal = np.full_like(uu, 0.12)
    ao = 0.85 + 0.15 * fbm
    nx, ny = _height_to_normal_rg(fbm, 1.4)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _box_simple(w: float, h: float, d: float, tx: float = 0.0, ty: float = 0.0, tz: float = 0.0) -> MeshData:
    return translate_mesh(make_battered_slab(w, w, h, d, 0.0, bevel=0.0, segments=1), tx, ty, tz)


def forge_cin3d_brutalist_sanctuary() -> tuple[int, int]:
    conc_ar, conc_nm = _bake_board_formed_concrete_2k(ar_size=1024, nm_size=2048)
    slate_ar, slate_nm = _bake_obsidian_slate(size=256)

    materials = [
        GlbMaterialSpec("mat_board_formed_concrete", conc_ar, conc_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 1.0),
        GlbMaterialSpec("mat_obsidian_slate", slate_ar, slate_nm, (1.0, 1.0, 1.0, 1.0), 0.12, 0.88),
    ]

    # Mesh 0: Rigid battered monolithic board-formed concrete walls + coffered ceiling with 7 parallel slits
    # Clear nave: X in [-4.55 .. +4.55], Y in [0.0 .. 4.50], Z in [-7.2 .. +5.8]
    left_wall = translate_mesh(make_battered_slab(0.75, 0.45, 5.20, 13.8, x_batter_top=0.14, bevel=0.02, segments=2), -4.92, 2.30, -0.70)
    rear_wall_l = translate_mesh(make_battered_slab(4.10, 3.92, 5.20, 0.65, x_batter_top=0.0, bevel=0.02, segments=2), -2.55, 2.30, -7.45)
    rear_wall_r = translate_mesh(make_battered_slab(4.10, 3.92, 5.20, 0.65, x_batter_top=0.0, bevel=0.02, segments=2), 2.55, 2.30, -7.45)
    rear_alcove_back = _box_simple(2.40, 5.20, 0.45, 0.0, 2.30, -8.10)
    rear_lintel = _box_simple(1.80, 1.25, 0.65, 0.0, 4.28, -7.45)
    rear_plinth = _box_simple(1.80, 0.72, 0.65, 0.0, 0.06, -7.45)
    rear_cross_bar = _box_simple(1.80, 0.28, 0.50, 0.0, 2.45, -7.42)

    # 8 transverse coffered ceiling beams framing 7 parallel light-slits at z_k = -5.1 + k * 1.35
    slit_zs = [-5.1 + k * 1.35 for k in range(7)]
    slit_w = 0.28
    beam_parts = []
    # Front/back boundary ceiling slabs + 6 interior transverse ribs
    for k in range(8):
        if k == 0:
            z0, z1 = -7.60, slit_zs[0] - slit_w * 0.5
        elif k == 7:
            z0, z1 = slit_zs[6] + slit_w * 0.5, 5.80
        else:
            z0, z1 = slit_zs[k - 1] + slit_w * 0.5, slit_zs[k] - slit_w * 0.5
        zc = 0.5 * (z0 + z1)
        zd = z1 - z0
        # Full-depth main coffer slab with stepped underside rib
        beam_parts.append(_box_simple(10.6, 0.44, zd, 0.0, 4.74, zc))
        beam_parts.append(_box_simple(9.8, 0.26, max(zd - 0.14, 0.30), 0.0, 4.44, zc))

    # Side ceiling headers blocking outside light beyond slit X span [-3.4 .. +1.2]
    beam_parts.append(_box_simple(2.2, 0.46, 13.4, -4.5, 4.73, -0.9))
    beam_parts.append(_box_simple(4.8, 0.46, 13.4, 3.60, 4.73, -0.9))
    # Distant right enclosure wall behind the open colonnade piers (clear of askew camera at x=+2.22)
    right_outer_wall = _box_simple(0.55, 5.20, 14.0, 5.65, 2.30, -0.70)

    mesh_walls = merge_meshes([left_wall, right_outer_wall, rear_wall_l, rear_wall_r, rear_alcove_back, rear_lintel, rear_plinth, rear_cross_bar, *beam_parts])

    # Mesh 1: Stepped concrete colonnade ribs & flanking walkways around the central sunken basin
    ribs = []
    for k in range(8):
        rz = -5.78 + k * 1.35
        # Left stepped colonnade pilasters catching the 34° golden sunbeams
        ribs.append(_box_simple(0.42, 4.58, 0.34, -4.18, 2.26, rz))
        ribs.append(_box_simple(0.22, 4.30, 0.56, -4.40, 2.12, rz))
        # Distant right architectural colonnade piers (spaced far out at x=+4.85 to keep askew camera completely clear!)
        if k < 6:
            ribs.append(_box_simple(0.38, 4.58, 0.34, 4.85, 2.26, rz))

    # Concrete floor walkways surrounding central sunken reflection basin (x in [-2.1..+2.1], z in [-6.4..+3.2])
    walk_l = _box_simple(3.15, 0.34, 13.6, -3.68, -0.17, -0.80)
    walk_r = _box_simple(3.15, 0.34, 13.6, 3.68, -0.17, -0.80)
    walk_back = _box_simple(4.24, 0.34, 1.30, 0.0, -0.17, -7.05)
    walk_front = _box_simple(4.24, 0.34, 2.80, 0.0, -0.17, 4.60)
    # Stepped basin coping curb (subtle shadow reveal around water perimeter)
    curb_l = _box_simple(0.22, 0.08, 9.75, -2.14, 0.02, -1.60)
    curb_r = _box_simple(0.22, 0.08, 9.75, 2.14, 0.02, -1.60)
    curb_b = _box_simple(4.50, 0.08, 0.22, 0.0, 0.02, -6.44)
    mesh_colonnade = merge_meshes([*ribs, walk_l, walk_r, walk_back, walk_front, curb_l, curb_r, curb_b])

    # Mesh 2: Obsidian basin floor bed + dark architectural steel slit liners
    basin_bed = _box_simple(4.30, 0.16, 9.70, 0.0, -0.26, -1.60)
    slit_liners = []
    for sz in slit_zs:
        slit_liners.append(_box_simple(4.65, 0.14, 0.04, -1.10, 4.55, sz - slit_w * 0.5))
        slit_liners.append(_box_simple(4.65, 0.14, 0.04, -1.10, 4.55, sz + slit_w * 0.5))
    mesh_basin = merge_meshes([basin_bed, *slit_liners])

    mesh_walls = clamp_non_emissive_uv(mesh_walls, 0.016, 0.984, 0.016, 0.850)
    mesh_colonnade = clamp_non_emissive_uv(mesh_colonnade, 0.016, 0.984, 0.016, 0.850)
    mesh_basin = clamp_non_emissive_uv(mesh_basin, 0.016, 0.984, 0.016, 0.850)

    meshes = [
        GlbMeshSpec("Sanctuary_Monolith_Walls", mesh_walls, 0),
        GlbMeshSpec("Sanctuary_Colonnade_And_Walkways", mesh_colonnade, 0),
        GlbMeshSpec("Sanctuary_Obsidian_Basin_Bed", mesh_basin, 1),
    ]
    for ms in meshes:
        assert_ccw_outward(ms.mesh, f"cin3d-brutalist-sanctuary/{ms.name}")

    verify_uv_and_tilt_hygiene(
        "cin3d-brutalist-sanctuary",
        [(ms.name, ms.mesh, False) for ms in meshes],
    )

    nodes = [
        GlbNodeSpec("Sanctuary_Monolith_Walls", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Sanctuary_Colonnade_And_Walkways", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Sanctuary_Obsidian_Basin_Bed", 2, (0.0, 0.0, 0.0)),
    ]

    total_tris = sum(ms.mesh.triangle_count for ms in meshes)
    if total_tris > 8_800:
        raise ValueError(f"cin3d-brutalist-sanctuary .glb tris {total_tris} > 8,800")

    out_path = ROOT / "assets" / "models" / "cin3d-brutalist-sanctuary.glb"
    _t, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] cin3d-brutalist-sanctuary.glb: tris={total_tris} (<=8800), dc={len(meshes)} (<=3), size={file_bytes/1024:.1f}KB")
    return total_tris, file_bytes


if __name__ == "__main__":
    forge_cin3d_brutalist_sanctuary()
