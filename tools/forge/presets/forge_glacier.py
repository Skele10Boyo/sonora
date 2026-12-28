"""Standalone CAD forge script for Glacier: 64-Column 3D Sapphire-Ice Prism RTA Sculpture.

Forges `assets/models/glacier.glb` (460 x 170 x 35 mm acoustic gallery plinth):
- Machined silver-anodized & dark-basalt gallery plinth with sunken specular wet-slate trough.
- Engraved 20 Hz - 20 kHz front calibration bar + 3 knurled stainless knobs + 2 flush switches.
- 64 physical 3D beveled hexagonal frosted-sapphire prism columns (`Prism_00..63`) anchored at trough floor.
- 64 physical 3D diamond peak-hold crystal caps (`Cap_00..63`) arranged along a concave studio arc.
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

PLINTH_W = 0.460
PLINTH_D = 0.170
PLINTH_H = 0.035
TROUGH_FLOOR_Y = 0.011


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


# Strictly non-emissive UV regions (zero overlap with [0..0.12) and [0.30..0.44) at v in [0.88..0.97])
def _uv_basalt(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


def _uv_silver(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


def _uv_stainless(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.16, 0.905)


def _uv_dark_cap(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.50, 0.905)


def _uv_ice_accent(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.62, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.74, 0.905)


def _uv_gunmetal(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.86, 0.905)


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


def _bake_glacier_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.65 * _value_noise(uu, vv, 10, 220, 1101) + 0.35 * _value_noise(uu, vv, 48, 128, 1103)
    micro = _value_noise(uu, vv, 128, 128, 1109)

    # Top band [0..0.48]: dark anodized basalt calibration apron with engraved 20 Hz - 20 kHz ticks
    r = 0.095 + (micro - 0.5) * 0.015
    g = 0.108 + (micro - 0.5) * 0.016
    b = 0.130 + (micro - 0.5) * 0.020
    rough = np.clip(0.36 + (micro - 0.5) * 0.08, 0.24, 0.48)
    metal = np.full_like(uu, 0.72)
    ao = 0.90 + 0.10 * micro

    # Middle left [0.02..0.48, 0.52..0.86]: dark basalt matte anodized
    in_basalt = (vv >= 0.52) & (vv < 0.86) & (uu < 0.48)
    r = np.where(in_basalt, 0.082 + (micro - 0.5) * 0.018, r)
    g = np.where(in_basalt, 0.092 + (micro - 0.5) * 0.018, g)
    b = np.where(in_basalt, 0.112 + (micro - 0.5) * 0.020, b)
    rough = np.where(in_basalt, np.clip(0.46 + (micro - 0.5) * 0.10, 0.34, 0.60), rough)
    metal = np.where(in_basalt, 0.48, metal)

    # Middle right [0.50..0.98, 0.52..0.86]: machined brushed silver-anodized aluminum
    in_silver = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_silver, 0.68 + (streak - 0.5) * 0.07, r)
    g = np.where(in_silver, 0.73 + (streak - 0.5) * 0.07, g)
    b = np.where(in_silver, 0.79 + (streak - 0.5) * 0.08, b)
    rough = np.where(in_silver, np.clip(0.22 + (streak - 0.5) * 0.08, 0.14, 0.34), rough)
    metal = np.where(in_silver, 0.96, metal)

    # Safe auxiliary swatch band [0.89..0.96]
    in_sw = (vv >= 0.89) & (vv <= 0.96)
    swatches = [
        (0.14, 0.27, (0.78, 0.82, 0.88), 0.96, 0.18),  # knurled stainless steel
        (0.48, 0.59, (0.11, 0.13, 0.17), 0.55, 0.34),  # dark anodized cap
        (0.60, 0.71, (0.28, 0.72, 0.92), 0.35, 0.26),  # frosted ice indicator paint (non-emissive)
        (0.72, 0.83, (0.04, 0.045, 0.055), 0.04, 0.90),  # elastomer feet
        (0.84, 0.96, (0.22, 0.25, 0.30), 0.90, 0.32),  # gunmetal trim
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
    silver_ink = (224, 238, 250, 255)
    ice_ink = (118, 224, 255, 255)

    # Engraved 20 Hz - 20 kHz calibration scale along top strip (mapped to front calibration apron)
    def wx_to_px(x_m: float) -> float:
        return (0.04 + ((x_m + 0.230) / 0.460) * 0.92) * size

    draw.text((int(0.05 * size), int(0.05 * size)), "GLACIER 64  ·  SAPPHIRE-ICE PRISM RTA", fill=silver_ink, font=f_hdr)
    freq_labels = [
        (0.00, "20"), (0.14, "50"), (0.25, "100"), (0.39, "250"),
        (0.50, "500"), (0.61, "1k"), (0.71, "2k"), (0.82, "5k"),
        (0.91, "10k"), (1.00, "20k"),
    ]
    for frac, txt in freq_labels:
        xm = (frac - 0.5) * 0.396
        px = int(wx_to_px(xm))
        draw.line([(px, int(0.16 * size)), (px, int(0.21 * size))], fill=ice_ink, width=2)
        bb = f_sm.getbbox(txt)
        tw = bb[2] - bb[0]
        draw.text((px - tw // 2, int(0.22 * size)), txt, fill=silver_ink, font=f_sm)

    # Knob/button silkscreen labels along lower sub-strip (mapped to front control bezel)
    for label, xm in [
        ("TILT", -0.148),
        ("DECAY", -0.078),
        ("DISPERSE", -0.004),
        ("HOLD", 0.088),
        ("MODE", 0.148),
    ]:
        px = int(wx_to_px(xm))
        bb = f_sm.getbbox(label)
        tw = bb[2] - bb[0]
        draw.text((px - tw // 2, int(0.36 * size)), label, fill=ice_ink, font=f_sm)

    ar_png = _encode_png_bytes(np.array(img, dtype=np.uint8))
    nx, ny = _height_to_normal_rg(streak * 0.6 + micro * 0.4, 0.72)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_wet_slate(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.6 * _value_noise(uu, vv, 14, 14, 1117) + 0.4 * _value_noise(uu, vv, 48, 48, 1123)
    base = 0.024 + (n - 0.5) * 0.009
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.85, base * 1.02, base * 1.28, np.clip(0.09 + (n - 0.5) * 0.04, 0.05, 0.16))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.22), np.full_like(uu, 0.18), 0.92 + 0.08 * n)),
    )


def _bake_studio_desk(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.55 * _value_noise(uu, vv, 18, 18, 1129) + 0.45 * _value_noise(uu, vv, 64, 64, 1151)
    base = 0.040 + (n - 0.5) * 0.011
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.92, base * 0.98, base * 1.12, np.clip(0.84 + (n - 0.5) * 0.08, 0.72, 0.95))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.30), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def _make_hex_prism_unit_y() -> MeshData:
    """Closed 6-sided beveled acrylic prism along +Y with local y in [0..1] for clean base-anchored scaling."""
    # Profile ordered -Z -> +Z then rotated -90 deg around X so +Z becomes +Y (outward CCW preserved!)
    prof = [
        (0.0, 0.0),
        (0.0, 0.00205),
        (0.04, 0.00258),
        (0.96, 0.00258),
        (1.0, 0.00205),
        (1.0, 0.0),
    ]
    m = rotate_mesh_x(make_lathe_solid(prof, radial_segs=6), -math.pi * 0.5)
    # Assign clean vertical gradient v in [0.02..0.98] matching local Y height [0..1]
    u = np.clip(m.uvs[:, 0], 0.02, 0.98)
    v = np.clip(m.positions[:, 1], 0.02, 0.98)
    return MeshData(m.positions, m.normals, m.tangents, np.stack([u, v], axis=-1).astype(np.float32), m.indices)


def _make_diamond_cap() -> MeshData:
    """Crisp 6-sided bipyramid diamond peak-hold crystal cap centered around local y=0."""
    prof = [
        (-0.0032, 0.0),
        (0.0, 0.00285),
        (0.0036, 0.0),
    ]
    m = rotate_mesh_x(make_lathe_solid(prof, radial_segs=6), -math.pi * 0.5)
    u = np.clip(m.uvs[:, 0], 0.02, 0.98)
    v = np.clip((m.positions[:, 1] + 0.0032) / 0.0068, 0.04, 0.96)
    return MeshData(m.positions, m.normals, m.tangents, np.stack([u, v], axis=-1).astype(np.float32), m.indices)


def forge_glacier() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_glacier_atlas(1024)
    slate_ar, slate_nm = _bake_wet_slate(256)
    desk_ar, desk_nm = _bake_studio_desk(256)
    emit_ar = _utility_png(0.18, 0.72, 0.96, 0.14, 16)
    emit_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_glacier_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_obsidian_wet_slate", slate_ar, slate_nm, (1.0, 1.0, 1.0, 1.0), 0.18, 0.10),
        GlbMaterialSpec("mat_studio_slate", desk_ar, desk_nm, (1.0, 1.0, 1.0, 1.0), 0.05, 1.0),
        GlbMaterialSpec("mat_sculpture_emitter_glacier", emit_ar, emit_nm, (1.0, 1.0, 1.0, 1.0), 0.1, 0.14, (0.2, 0.8, 1.0)),
    ]

    def _apron_uv(m: MeshData, v0: float, v1: float) -> MeshData:
        p = remap_planar_uv_xy(m, -PLINTH_W * 0.5, PLINTH_W * 0.5, -0.025, 0.025)
        u = 0.04 + np.clip(p.uvs[:, 0], 0.0, 1.0) * 0.92
        v = v0 + np.clip(p.uvs[:, 1], 0.0, 1.0) * (v1 - v0)
        return MeshData(p.positions, p.normals, p.tangents, np.stack([u, v], axis=-1).astype(np.float32), p.indices)

    # Studio desk slab (UV strictly inside [0.04..0.84] x [0.04..0.84])
    desk = offset_scale_uv(
        translate_mesh(make_beveled_box(0.660, 0.020, 0.360, 0.0024, segments=2), 0.0, -0.015, -0.010),
        0.78, 0.78, 0.05, 0.05,
    )

    # Machined 460 x 170 x 35 mm gallery plinth framing the sunken wet-slate reflection trough
    base_floor = _uv_basalt(translate_mesh(make_beveled_box(PLINTH_W, 0.012, PLINTH_D, 0.0018, segments=2), 0.0, 0.006, 0.0))
    rear_wall = _uv_silver(translate_mesh(make_chamfered_box(PLINTH_W, 0.032, 0.032, 0.008, 0.0018, segments=2), 0.0, 0.019, -0.069))
    side_l = _uv_silver(translate_mesh(make_chamfered_box(0.022, 0.030, PLINTH_D, 0.005, 0.0016, segments=2), -0.219, 0.018, 0.0))
    side_r = _uv_silver(translate_mesh(make_chamfered_box(0.022, 0.030, PLINTH_D, 0.005, 0.0016, segments=2), 0.219, 0.018, 0.0))
    front_wall = _uv_basalt(translate_mesh(make_chamfered_box(PLINTH_W - 0.046, 0.022, 0.048, 0.010, 0.0015, segments=2), 0.0, 0.013, 0.061))
    # Front 20 Hz - 20 kHz engraved calibration bar (angled slightly up toward listener)
    cal_bar = _apron_uv(
        translate_mesh(rotate_mesh_x(make_chamfered_box(0.418, 0.016, 0.004, 0.0005, 0.0004, segments=1), math.radians(-52.0)), 0.0, 0.024, 0.049),
        0.04, 0.44,
    )
    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.036, 0.006, 0.030, 0.001, 0.001, segments=1), sx * 0.195, -0.002, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.062, 0.062)
    ]
    mesh_chassis = merge_meshes([base_floor, rear_wall, side_l, side_r, front_wall, cal_bar, *feet])

    # Sunken dark specular wet-slate reflection trough (y top at 0.012 m)
    mesh_trough = offset_scale_uv(
        translate_mesh(make_beveled_box(0.416, 0.006, 0.090, 0.0008, segments=1), 0.0, TROUGH_FLOOR_Y - 0.002, -0.008),
        0.78, 0.78, 0.05, 0.05,
    )

    # Knurled stainless steel trim knobs (Tilt, Decay, Dispersion)
    k_prof = [(-0.003, 0.0112), (0.003, 0.0112), (0.004, 0.0098), (0.011, 0.0094), (0.013, 0.0082), (0.013, 0.0)]
    mesh_knob = merge_meshes([
        _uv_stainless(make_lathe_solid(k_prof, radial_segs=28, knurl_amp=0.00028, knurl_r_range=(2, 3))),
        _uv_ice_accent(translate_mesh(_slim_box(0.0018, 0.0046, 0.0012, 0.00015), 0.0, 0.0042, 0.0132)),
    ])

    mesh_btn_hold = merge_meshes([
        _uv_dark_cap(_slim_box(0.032, 0.009, 0.0052, 0.0005)),
        _uv_ice_accent(translate_mesh(_slim_box(0.018, 0.0016, 0.0010, 0.00012), 0.0, 0.0018, 0.0028)),
    ])
    mesh_btn_mode = merge_meshes([
        _uv_gunmetal(_slim_box(0.032, 0.009, 0.0052, 0.0005)),
        _uv_stainless(translate_mesh(_slim_box(0.018, 0.0016, 0.0010, 0.00012), 0.0, 0.0018, 0.0028)),
    ])

    mesh_prism = _make_hex_prism_unit_y()
    mesh_cap = _make_diamond_cap()

    for nm, m in [
        ("chassis", mesh_chassis),
        ("trough", mesh_trough),
        ("desk", desk),
        ("knob", mesh_knob),
        ("btn_hold", mesh_btn_hold),
        ("btn_mode", mesh_btn_mode),
        ("prism", mesh_prism),
        ("cap", mesh_cap),
    ]:
        assert_ccw_outward(m, f"glacier/{nm}")

    verify_uv_and_tilt_hygiene(
        "glacier",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_wet_slate_trough", mesh_trough, False),
            ("mesh_stage_desk", desk, False),
            ("mesh_knob_stainless", mesh_knob, False),
            ("mesh_btn_hold", mesh_btn_hold, False),
            ("mesh_btn_mode", mesh_btn_mode, False),
        ],
        atlas_size=1024,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_wet_slate_trough", mesh_trough, 1),
        GlbMeshSpec("mesh_stage_desk", desk, 2),
        GlbMeshSpec("mesh_knob_stainless", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_hold", mesh_btn_hold, 0),
        GlbMeshSpec("mesh_btn_mode", mesh_btn_mode, 0),
        GlbMeshSpec("mesh_prism_hex", mesh_prism, 3),
        GlbMeshSpec("mesh_crystal_cap", mesh_cap, 3),
    ]

    # Front controls tilted slightly upward on front plinth apron
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Wet_Slate_Trough", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 2, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_GlacierTilt", 3, (-0.148, 0.015, 0.082)),
        GlbNodeSpec("Knob_GlacierDecay", 3, (-0.078, 0.015, 0.082)),
        GlbNodeSpec("Knob_GlacierDispersion", 3, (-0.004, 0.015, 0.082)),
        GlbNodeSpec("Button_GlacierHold", 4, (0.088, 0.015, 0.083)),
        GlbNodeSpec("Button_GlacierMode", 5, (0.148, 0.015, 0.083)),
    ]

    # 64 beveled hexagonal sapphire-ice prism columns + 64 diamond peak-hold caps on a concave studio arc
    for i in range(64):
        u = i / 63.0
        px = (u - 0.5) * 0.396
        pz = 0.008 - 0.030 * math.cos((u - 0.5) * math.pi)
        init_h = 0.022 + 0.042 * (0.5 + 0.5 * math.sin(u * 6.5))
        nodes.append(GlbNodeSpec(f"Prism_{i:02d}", 6, (px, TROUGH_FLOOR_Y, pz), scale=(1.0, init_h, 1.0)))
        nodes.append(GlbNodeSpec(f"Cap_{i:02d}", 7, (px, TROUGH_FLOOR_Y + init_h + 0.007, pz)))

    _assert_no_collider_overlap(meshes, nodes, "glacier")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"glacier instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "glacier.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] glacier.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_glacier()
