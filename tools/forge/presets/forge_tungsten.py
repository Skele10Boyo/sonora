"""Standalone CAD forge script for Tungsten: 48-Tube Borosilicate Vacuum-Filament Blackbody RTA.

Forges `assets/models/tungsten.glb` (450 x 180 x 155 mm two-tier staggered laboratory rack):
- Heavy brushed dark-bronze & gunmetal two-tier staggered rack bridge with engraved brass Hz dividers.
- Front rotary `Knob_FilamentBias`, `Knob_CoolingTau`, and switches `Button_TungstenHold` / `Button_TungstenRange`.
- 48 physical 3D cylindrical borosilicate glass vacuum tubes (`Tube_00..47`) in machined brass collars (`Collar_00..47`),
  topped with silvered barium-getter domes (`Getter_00..47`) and internal glowing tungsten cores (`Filament_00..47`).
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tools" / "forge"))

from cad_lib import verify_uv_and_tilt_hygiene
from cad_lib.bevel_mesh import (
    MeshData,
    assert_ccw_outward,
    make_beveled_box,
    make_chamfered_box,
    make_lathe_solid,
    merge_meshes,
    offset_scale_uv,
    remap_planar_uv_xy,
    rotate_mesh_x,
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise

RACK_W = 0.450
RACK_D = 0.180
TIER0_Y = 0.032
TIER0_Z = 0.022
TIER1_Y = 0.058
TIER1_Z = -0.024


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


def _uv_bronze(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


def _uv_gunmetal(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


# Safe non-emissive auxiliary swatches (zero vertices in [0..0.12) or [0.30..0.44))
def _uv_brass(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.09, 0.04, 0.16, 0.905)


def _uv_getter_silver(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.49, 0.905)


def _uv_dark_cap(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.61, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.73, 0.905)


def _uv_copper_accent(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.85, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0004) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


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


def _bake_tungsten_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.65 * _value_noise(uu, vv, 10, 220, 1201) + 0.35 * _value_noise(uu, vv, 48, 128, 1213)
    micro = _value_noise(uu, vv, 128, 128, 1217)

    # Top strip [0..0.48]: dark brushed bronze faceplate with engraved brass Hz dividers
    r = 0.145 + (streak - 0.5) * 0.025
    g = 0.105 + (streak - 0.5) * 0.020
    b = 0.072 + (streak - 0.5) * 0.015
    rough = np.clip(0.32 + (streak - 0.5) * 0.09, 0.20, 0.44)
    metal = np.full_like(uu, 0.90)
    ao = 0.90 + 0.10 * micro

    in_bronze = (vv >= 0.52) & (vv < 0.86) & (uu < 0.48)
    r = np.where(in_bronze, 0.16 + (streak - 0.5) * 0.030, r)
    g = np.where(in_bronze, 0.115 + (streak - 0.5) * 0.022, g)
    b = np.where(in_bronze, 0.078 + (streak - 0.5) * 0.016, b)
    rough = np.where(in_bronze, np.clip(0.34 + (streak - 0.5) * 0.10, 0.22, 0.46), rough)
    metal = np.where(in_bronze, 0.92, metal)

    in_gun = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_gun, 0.19 + (streak - 0.5) * 0.028, r)
    g = np.where(in_gun, 0.20 + (streak - 0.5) * 0.028, g)
    b = np.where(in_gun, 0.22 + (streak - 0.5) * 0.030, b)
    rough = np.where(in_gun, np.clip(0.38 + (micro - 0.5) * 0.08, 0.26, 0.50), rough)
    metal = np.where(in_gun, 0.88, metal)

    in_sw = (vv >= 0.89) & (vv <= 0.96)
    swatches = [
        (0.14, 0.28, (0.82, 0.64, 0.30), 0.97, 0.18),  # machined brass collars
        (0.47, 0.59, (0.76, 0.78, 0.82), 0.98, 0.10),  # silvered barium-getter dome
        (0.60, 0.71, (0.10, 0.09, 0.08), 0.42, 0.38),  # dark bakelite knob cap
        (0.72, 0.83, (0.045, 0.042, 0.040), 0.04, 0.90),  # elastomer feet
        (0.84, 0.96, (0.68, 0.36, 0.16), 0.92, 0.24),  # copper indicator accent
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    img = Image.fromarray(_pack_rgba8(r, g, b, rough), mode="RGBA")
    draw = ImageDraw.Draw(img)
    f_hdr = _load_font(12)
    f_sm = _load_font(10)
    brass_ink = (232, 192, 114, 255)
    cream = (242, 230, 206, 255)

    def wx_to_px(x_m: float) -> float:
        return (0.04 + ((x_m + RACK_W * 0.5) / RACK_W) * 0.92) * size

    draw.text((int(0.45 * size), int(0.06 * size)), "TUNGSTEN 48  ·  BLACKBODY VACUUM RTA", fill=brass_ink, font=f_hdr)
    for frac, txt in [(0.0, "20"), (0.18, "63"), (0.34, "160"), (0.50, "500"), (0.66, "1.6k"), (0.82, "5k"), (1.0, "20k")]:
        xm = (frac - 0.5) * 0.392
        px = int(wx_to_px(xm))
        draw.line([(px, int(0.16 * size)), (px, int(0.22 * size))], fill=brass_ink, width=2)
        bb = f_sm.getbbox(txt)
        draw.text((px - (bb[2] - bb[0]) // 2, int(0.23 * size)), txt, fill=cream, font=f_sm)

    for label, xm in [("BIAS", -0.105), ("TAU", -0.002), ("HOLD", 0.088), ("RANGE", 0.155)]:
        px = int(wx_to_px(xm))
        bb = f_sm.getbbox(label)
        draw.text((px - (bb[2] - bb[0]) // 2, int(0.36 * size)), label, fill=brass_ink, font=f_sm)

    ar_png = _encode_png_bytes(np.array(img, dtype=np.uint8))
    nx, ny = _height_to_normal_rg(streak * 0.65 + micro * 0.35, 0.78)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.55 * _value_noise(uu, vv, 16, 16, 1223) + 0.45 * _value_noise(uu, vv, 56, 56, 1229)
    base = 0.044 + (n - 0.5) * 0.012
    return (
        _encode_png_bytes(_pack_rgba8(base * 1.06, base * 0.96, base * 0.88, np.clip(0.86 + (n - 0.5) * 0.08, 0.76, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.32), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def forge_tungsten() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_tungsten_atlas(1024)
    bench_ar, bench_nm = _bake_studio_bench(256)
    emit_ar = _utility_png(1.0, 0.62, 0.18, 0.18, 16)
    emit_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.86, 0.88, 0.92, 0.16, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_tungsten_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.05, 1.0),
        GlbMaterialSpec("mat_sculpture_emitter_tungsten", emit_ar, emit_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.22, (1.0, 0.65, 0.2)),
        GlbMaterialSpec("mat_borosilicate_glass", glass_ar, glass_nm, (0.85, 0.88, 0.92, 0.18), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    def _apron_uv(m: MeshData, v0: float, v1: float) -> MeshData:
        p = remap_planar_uv_xy(m, -RACK_W * 0.5, RACK_W * 0.5, -0.022, 0.022)
        u = 0.04 + np.clip(p.uvs[:, 0], 0.0, 1.0) * 0.92
        v = v0 + np.clip(p.uvs[:, 1], 0.0, 1.0) * (v1 - v0)
        return MeshData(p.positions, p.normals, p.tangents, np.stack([u, v], axis=-1).astype(np.float32), p.indices)

    desk = offset_scale_uv(
        translate_mesh(make_beveled_box(0.660, 0.020, 0.360, 0.0024, segments=2), 0.0, -0.015, -0.015),
        0.78, 0.78, 0.05, 0.05,
    )

    # Heavy brushed dark-bronze & gunmetal two-tier staggered laboratory rack (450 x 180 x 155 mm)
    lower_deck = _uv_bronze(translate_mesh(make_beveled_box(RACK_W, 0.030, 0.120, 0.0022, segments=2), 0.0, 0.017, 0.024))
    upper_deck = _uv_gunmetal(translate_mesh(make_beveled_box(RACK_W - 0.008, 0.056, 0.072, 0.0022, segments=2), 0.0, 0.030, -0.046))
    cheek_l = _uv_gunmetal(translate_mesh(make_chamfered_box(0.018, 0.068, RACK_D, 0.018, 0.0018, segments=2), -0.222, 0.034, -0.004))
    cheek_r = _uv_gunmetal(translate_mesh(make_chamfered_box(0.018, 0.068, RACK_D, 0.018, 0.0018, segments=2), 0.222, 0.034, -0.004))
    front_plate = _apron_uv(
        translate_mesh(make_chamfered_box(RACK_W - 0.016, 0.030, 0.006, 0.0006, 0.0004, segments=1), 0.0, 0.017, 0.085),
        0.04, 0.44,
    )
    # Engraved brass Hz divider rails separating front/rear tiers
    div_brass_a = _uv_brass(translate_mesh(_slim_box(0.418, 0.0032, 0.004, 0.0003), 0.0, 0.0335, 0.046))
    div_brass_b = _uv_brass(translate_mesh(_slim_box(0.418, 0.0032, 0.004, 0.0003), 0.0, 0.0595, 0.000))
    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.036, 0.006, 0.032, 0.001, 0.001, segments=1), sx * 0.192, -0.002, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.062, 0.058)
    ]
    mesh_chassis = merge_meshes([lower_deck, upper_deck, cheek_l, cheek_r, front_plate, div_brass_a, div_brass_b, *feet])

    # Brass socket collar (radial_segs=10 -> 4*10*2 = 80? Keep 3 rings = 60 tris)
    collar_prof = [(0.0, 0.0074), (0.006, 0.0074), (0.010, 0.0066), (0.011, 0.0056)]
    mesh_collar = _uv_brass(rotate_mesh_x(make_lathe_solid(collar_prof, radial_segs=10), -math.pi * 0.5))

    # Internal vertical glowing tungsten core (radial_segs=6 -> 3*6*2 = 36 tris)
    fil_prof = [(0.010, 0.0), (0.012, 0.0017), (0.060, 0.0017), (0.063, 0.0)]
    mesh_fil_raw = rotate_mesh_x(make_lathe_solid(fil_prof, radial_segs=6), -math.pi * 0.5)
    fu = np.clip(mesh_fil_raw.uvs[:, 0], 0.02, 0.98)
    fv = np.clip((mesh_fil_raw.positions[:, 1] - 0.010) / 0.053, 0.02, 0.98)
    mesh_filament = MeshData(mesh_fil_raw.positions, mesh_fil_raw.normals, mesh_fil_raw.tangents, np.stack([fu, fv], axis=-1).astype(np.float32), mesh_fil_raw.indices)

    # Top silvered barium-getter dome inside tube crown (radial_segs=8 -> 2*8*2 = 32 tris)
    get_prof = [(0.067, 0.0058), (0.072, 0.0044), (0.075, 0.0)]
    mesh_getter = _uv_getter_silver(rotate_mesh_x(make_lathe_solid(get_prof, radial_segs=8), -math.pi * 0.5))

    # Cylindrical borosilicate glass vacuum tube envelope (radial_segs=12, 5 rings -> 4*12*2 = 96 tris)
    tube_prof = [
        (0.008, 0.0066),
        (0.064, 0.0066),
        (0.072, 0.0058),
        (0.077, 0.0028),
        (0.080, 0.0),
    ]
    mesh_tube = offset_scale_uv(
        rotate_mesh_x(make_lathe_solid(tube_prof, radial_segs=12), -math.pi * 0.5),
        0.78, 0.78, 0.05, 0.05,
    )

    k_prof = [(-0.003, 0.0118), (0.003, 0.0118), (0.005, 0.0102), (0.012, 0.0098), (0.014, 0.0084), (0.014, 0.0)]
    mesh_knob = merge_meshes([
        _uv_dark_cap(make_lathe_solid(k_prof, radial_segs=28, knurl_amp=0.00030, knurl_r_range=(2, 3))),
        _uv_brass(translate_mesh(make_lathe_solid([(0.0136, 0.0068), (0.0148, 0.0068), (0.0148, 0.0)], radial_segs=24), 0.0, 0.0, 0.0)),
        _uv_copper_accent(translate_mesh(_slim_box(0.0020, 0.0044, 0.0012, 0.00015), 0.0, 0.0040, 0.0150)),
    ])
    mesh_btn = merge_meshes([
        _uv_dark_cap(_slim_box(0.032, 0.010, 0.0054, 0.0005)),
        _uv_brass(translate_mesh(_slim_box(0.018, 0.0016, 0.0010, 0.00012), 0.0, 0.0018, 0.0029)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("desk", desk),
        ("collar", mesh_collar),
        ("filament", mesh_filament),
        ("getter", mesh_getter),
        ("tube", mesh_tube),
        ("knob", mesh_knob),
        ("btn", mesh_btn),
    ]:
        assert_ccw_outward(m, f"tungsten/{nm}")

    verify_uv_and_tilt_hygiene(
        "tungsten",
        [
            ("mesh_rack_chassis", mesh_chassis, False),
            ("mesh_stage_desk", desk, False),
            ("mesh_brass_collar", mesh_collar, False),
            ("mesh_getter_dome", mesh_getter, False),
            ("mesh_knob_brass", mesh_knob, False),
            ("mesh_btn_lab", mesh_btn, False),
        ],
        atlas_size=1024,
    )

    meshes = [
        GlbMeshSpec("mesh_rack_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_stage_desk", desk, 1),
        GlbMeshSpec("mesh_brass_collar", mesh_collar, 0),
        GlbMeshSpec("mesh_getter_dome", mesh_getter, 0),
        GlbMeshSpec("mesh_knob_brass", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_lab", mesh_btn, 0),
        GlbMeshSpec("mesh_filament_core", mesh_filament, 2),
        GlbMeshSpec("mesh_borosilicate_tube", mesh_tube, 3),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_FilamentBias", 4, (-0.145, 0.017, 0.088)),
        GlbNodeSpec("Knob_CoolingTau", 4, (-0.042, 0.017, 0.088)),
        GlbNodeSpec("Button_TungstenHold", 5, (0.088, 0.017, 0.088)),
        GlbNodeSpec("Button_TungstenRange", 5, (0.155, 0.017, 0.088)),
    ]

    # 48 staggered two-tier vacuum tubes (even indices front tier, odd indices rear elevated tier)
    for i in range(48):
        tier = i & 1
        col_i = i // 2
        u = col_i / 23.0
        tx = (u - 0.5) * 0.388 + (0.004 if tier == 1 else -0.004)
        ty = TIER1_Y if tier == 1 else TIER0_Y
        tz = TIER1_Z if tier == 1 else TIER0_Z
        nodes.append(GlbNodeSpec(f"Collar_{i:02d}", 2, (tx, ty, tz)))
        nodes.append(GlbNodeSpec(f"Getter_{i:02d}", 3, (tx, ty, tz)))
        nodes.append(GlbNodeSpec(f"Filament_{i:02d}", 6, (tx, ty, tz)))
        nodes.append(GlbNodeSpec(f"Tube_{i:02d}", 7, (tx, ty, tz)))

    _assert_no_collider_overlap(meshes, nodes, "tungsten")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"tungsten instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "tungsten.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] tungsten.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_tungsten()
