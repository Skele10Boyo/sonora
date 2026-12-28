"""Standalone CAD forge script for Melodic Bloom — 12-Tone x 7-Octave 84-Bin CQT Harmonic Rosette Dish.

Forges `assets/models/melodic-bloom.glb` (285 x 285 x 150 mm CNC champagne-silver optical dish):
- Tilted (-9 deg around X) circular CNC champagne-silver bezel dish (`RING_OUT_R = 0.1425 m`, `RING_IN_R = 0.114 m`)
  with flush tapered rear bowl (zero protruding rear tabs) and 12 subtle semitone index bosses at every 30 deg.
- Recessed dark-sapphire optical lens (`mesh_melodic_bloom_glass` UV-remapped into `[0.65..0.81] x [0.65..0.77]`)
  co-planar with `Display_MelodicBloom` (1024x1024 Rgba16Float).
- Smooth pedestal control apron (micro <= 0.03, roughness ~ 0.62, metallic ~ 0.22) carrying a 1:1 isotropic
  dielectric silkscreen strip (`>= 5.2 mm` clearance), 3 harmonic-symmetry tactile keys (`Button_BloomHold`,
  `Button_BloomSymmetry`, `Button_BloomOctave`), and 1 gain dial (`Knob_BloomGain`).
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
    make_lathe_solid,
    merge_meshes,
    offset_scale_uv,
    remap_planar_uv_xy,
    rotate_mesh_x,
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise
from cad_lib.uv_linter import verify_uv_and_tilt_hygiene

RING_OUT_R = 0.1425  # 285 mm OD
RING_IN_R = 0.1140   # 228 mm clear optical aperture
DISH_Y = 0.152
DISH_Z = -0.008
TILT_RAD = math.radians(-9.0)
PED_W = 0.256
PED_H = 0.052
PED_D = 0.146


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


def _uv_sapphire_base(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


def _uv_champagne(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


# Safe non-emissive auxiliary swatches strictly inside v in [0.905..0.945]
def _uv_dial_champagne(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.15, 0.905)


def _uv_emerald_ink(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.48, 0.905)


def _uv_dark_btn(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.60, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.72, 0.905)


def _uv_orchid_pip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.84, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0003) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _quat_x(rad: float) -> tuple[float, float, float, float]:
    return (math.sin(rad * 0.5), 0.0, 0.0, math.cos(rad * 0.5))


def _make_circular_disk(radius: float, z: float, segs: int = 72) -> MeshData:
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


def _make_dish_bezel(r_in: float, r_out: float, z_back: float, z_front: float, segs: int = 72) -> MeshData:
    """Closed CCW parabolic-chamfered optical dish ring around Z axis."""
    bv = min(0.0038, (r_out - r_in) * 0.24, (z_front - z_back) * 0.22)
    profile_zr = [
        (z_back, r_in + 0.006),
        (z_back, r_out - 0.012),
        (z_back + 0.014, r_out),
        (z_front - bv, r_out),
        (z_front, r_out - bv),
        (z_front, r_in + bv + 0.004),
        (z_front - 0.006, r_in),
        (z_back, r_in + 0.006),
    ]
    return make_lathe_solid(profile_zr, radial_segs=segs)


def _assert_no_collider_overlap(meshes: list[GlbMeshSpec], nodes: list[GlbNodeSpec], label: str) -> None:
    prefixes = ("Knob_", "Button_", "Fader_", "Touch_", "Cursor_Rule")
    aabbs: list[tuple[str, np.ndarray, np.ndarray]] = []
    for n in nodes:
        if not n.name.startswith(prefixes):
            continue
        pos = meshes[n.mesh_index].mesh.positions * np.array(n.scale, dtype=np.float32)
        pos = pos + np.array(n.translation, dtype=np.float32)
        aabbs.append((n.name, pos.min(axis=0) - 0.004, pos.max(axis=0) + 0.004))
    for i in range(len(aabbs)):
        na, mina, maxa = aabbs[i]
        for j in range(i + 1, len(aabbs)):
            nb, minb, maxb = aabbs[j]
            if np.all(mina < maxb) and np.all(maxa > minb):
                raise ValueError(f"{label}: 3D collider AABB overlap between {na} and {nb}")


def _bake_bloom_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.62 * _value_noise(uu, vv, 10, 280, 9401) + 0.38 * _value_noise(uu, vv, 46, 160, 9403)
    micro = _value_noise(uu, vv, 128, 128, 9407)

    # Top strip [vv < 0.48]: smooth dark-sapphire matte pedestal control apron (no mottling)
    r = 0.048 + (micro - 0.5) * 0.008
    g = 0.062 + (micro - 0.5) * 0.008
    b = 0.104 + (micro - 0.5) * 0.010
    rough = np.clip(0.62 + (micro - 0.5) * 0.03, 0.58, 0.66)
    metal = np.full_like(uu, 0.22)
    ao = 0.92 + 0.08 * micro

    # Middle left: dark sapphire-anodized pedestal & tapered rear dish shell
    in_sap = (vv >= 0.52) & (vv < 0.86) & (uu < 0.48)
    r = np.where(in_sap, 0.038 + (micro - 0.5) * 0.010, r)
    g = np.where(in_sap, 0.052 + (micro - 0.5) * 0.012, g)
    b = np.where(in_sap, 0.098 + (micro - 0.5) * 0.016, b)
    rough = np.where(in_sap, np.clip(0.32 + (micro - 0.5) * 0.06, 0.24, 0.40), rough)
    metal = np.where(in_sap, 0.78, metal)

    # Middle right: CNC champagne-silver dish frame & bosses
    in_ch = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_ch, 0.78 + (streak - 0.5) * 0.045, r)
    g = np.where(in_ch, 0.74 + (streak - 0.5) * 0.045, g)
    b = np.where(in_ch, 0.67 + (streak - 0.5) * 0.042, b)
    rough = np.where(in_ch, np.clip(0.22 + (streak - 0.5) * 0.06, 0.14, 0.30), rough)
    metal = np.where(in_ch, 0.96, metal)

    # Safe auxiliary swatch band [0.895..0.955]
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    swatches = [
        (0.14, 0.25, (0.78, 0.73, 0.64), 0.96, 0.19),  # CNC champagne-silver gain knob
        (0.47, 0.58, (0.14, 0.92, 0.66), 0.18, 0.28),  # emerald-iridescent key paint
        (0.59, 0.70, (0.06, 0.08, 0.13), 0.48, 0.38),  # dark sapphire tactile switch
        (0.71, 0.82, (0.028, 0.030, 0.040), 0.04, 0.90),  # elastomer feet
        (0.83, 0.94, (0.82, 0.38, 0.96), 0.20, 0.28),  # orchid-violet indicator pip
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    # 1:1 isotropic dielectric silkscreen strip (244 x 46 mm pedestal front face)
    strip_u_span = 0.94
    strip_w_m = 0.244
    strip_h_m = 0.046
    px_per_m = (strip_u_span * size) / strip_w_m
    iso_w = int(round(strip_u_span * size))
    iso_h = max(16, int(round(px_per_m * strip_h_m)))
    iso_img = Image.new("RGBA", (iso_w, iso_h), (0, 0, 0, 0))
    iso_draw = ImageDraw.Draw(iso_img)
    f_hdr = _load_font(12)
    f_lbl = _load_font(10)
    champ = (242, 232, 212, 255)
    emerald = (92, 244, 186, 255)
    orchid = (224, 142, 255, 255)

    def draw_iso(text: str, cx_m: float, cy_m: float, font: ImageFont.FreeTypeFont | ImageFont.ImageFont, fill: tuple[int, int, int, int]) -> None:
        bb = font.getbbox(text)
        tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
        tw_m, th_m = tw_px / px_per_m, th_px / px_per_m
        hw, hh = strip_w_m * 0.5, strip_h_m * 0.5
        if cx_m - tw_m * 0.5 + hw < 0.0052 or hw - (cx_m + tw_m * 0.5) < 0.0052:
            raise ValueError(f"melodic-bloom silkscreen '{text}' violates 5.2 mm horizontal margin")
        if cy_m - th_m * 0.5 + hh < 0.0052 or hh - (cy_m + th_m * 0.5) < 0.0052:
            raise ValueError(f"melodic-bloom silkscreen '{text}' violates 5.2 mm vertical margin")
        px = ((cx_m + hw) / strip_w_m) * iso_w - tw_px * 0.5 - bb[0]
        py = ((hh - cy_m) / strip_h_m) * iso_h - th_px * 0.5 - bb[1]
        iso_draw.text((px, py), text, fill=fill, font=font)

    draw_iso("MELODIC BLOOM  ·  84-BIN CQT ROSETTE", 0.0, 0.0145, f_hdr, champ)
    draw_iso("HOLD", -0.088, 0.0025, f_lbl, champ)
    draw_iso("SYMM", -0.032, 0.0025, f_lbl, emerald)
    draw_iso("OCTV", 0.024, 0.0025, f_lbl, orchid)
    draw_iso("GAIN", 0.086, 0.0025, f_lbl, champ)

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
    h_field = np.where(vv < 0.48, micro * 0.03 * (1.0 - a_ink_full), streak * 0.62 + micro * 0.38)
    nx, ny = _height_to_normal_rg(h_field, 0.50)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.55 * _value_noise(uu, vv, 14, 14, 9421) + 0.45 * _value_noise(uu, vv, 52, 52, 9427)
    base = 0.034 + (n - 0.5) * 0.009
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.94, base * 0.96, base * 1.06, np.clip(0.88 + (n - 0.5) * 0.08, 0.78, 0.96))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.25), np.full_like(uu, 0.04), 0.90 + 0.10 * n)),
    )


def forge_melodic_bloom() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_bloom_atlas(1024)
    bench_ar, bench_nm = _bake_studio_bench(256)
    disp_ar = _utility_png(0.006, 0.010, 0.024, 0.10, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.022, 0.036, 0.088, 0.11, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_melodic_bloom_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.04, 1.0),
        GlbMaterialSpec("mat_melodic_bloom_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.10, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_melodic_bloom_glass", glass_ar, glass_nm, (0.024, 0.038, 0.092, 0.11), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    plinth = offset_scale_uv(
        translate_mesh(make_beveled_box(0.460, 0.020, 0.300, 0.0022, segments=2), 0.0, -0.061, -0.010),
        0.78, 0.78, 0.05, 0.05,
    )

    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.032, 0.006, 0.026, 0.001, 0.0008, segments=1), sx * 0.098, -0.048, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.050, 0.040)
    ]
    pedestal = _uv_sapphire_base(translate_mesh(make_chamfered_box(PED_W, PED_H, PED_D, 0.004, 0.0016, segments=2), 0.0, -0.019, -0.004))
    ped_trim = _uv_champagne(translate_mesh(_slim_box(PED_W + 0.004, 0.004, PED_D + 0.004, 0.0004), 0.0, -0.042, -0.004))

    strip_u_span = 0.94
    iso_h = max(16, int(round((strip_u_span * 1024 / 0.244) * 0.046)))
    ped_face = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.244, 0.046, 0.0024, 0.0002), 0.0, -0.019, 0.0695),
            -0.122, 0.122, -0.042, 0.004,
        ),
        strip_u_span, iso_h / 1024.0, 0.03, 0.02,
    )

    # Flush rear cradle arms anchoring the tilted optical dish cleanly outside the optical aperture
    cradle = merge_meshes([
        _uv_champagne(translate_mesh(make_beveled_box(0.018, 0.096, 0.028, 0.002, segments=1), -0.132, 0.052, -0.036)),
        _uv_champagne(translate_mesh(make_beveled_box(0.018, 0.096, 0.028, 0.002, segments=1), 0.132, 0.052, -0.036)),
        _uv_sapphire_base(translate_mesh(make_beveled_box(0.246, 0.020, 0.034, 0.002, segments=1), 0.0, 0.012, -0.036)),
    ])

    # Circular CNC champagne-silver rosette dish (285 mm OD, flush tapered rear shell)
    outer_dish = _uv_champagne(_make_dish_bezel(RING_IN_R, RING_OUT_R, -0.044, 0.012, segs=72))
    rear_bowl = _uv_sapphire_base(make_lathe_solid([(-0.048, 0.0), (-0.048, RING_OUT_R - 0.020), (-0.042, RING_OUT_R - 0.012)], radial_segs=48))
    # 12 semitone pitch-class index bosses around the champagne bezel
    bosses = []
    for k in range(12):
        ang = math.radians(90.0 - k * 30.0)
        bx = (RING_IN_R + 0.0155) * math.cos(ang)
        by = (RING_IN_R + 0.0155) * math.sin(ang)
        uv_fn = _uv_emerald_ink if k in (0, 4, 7) else _uv_orchid_pip
        bosses.append(uv_fn(translate_mesh(_slim_box(0.0046, 0.0046, 0.0036, 0.0003), bx, by, 0.0132)))
    dish_local = merge_meshes([outer_dish, rear_bowl, *bosses])
    dish_tilted = translate_mesh(rotate_mesh_x(dish_local, TILT_RAD), 0.0, DISH_Y, DISH_Z)

    mesh_chassis = merge_meshes([*feet, pedestal, ped_trim, ped_face, cradle, dish_tilted])

    # Co-planar circular rosette display & recessed dark-sapphire optical glass ([0.65..0.81] x [0.65..0.77])
    pre_screen = _make_circular_disk(RING_IN_R, 0.0038, segs=72)
    pre_glass = offset_scale_uv(
        _normalize_uv(_make_circular_disk(RING_IN_R + 0.0004, 0.0068, segs=72)),
        0.16, 0.12, 0.65, 0.65,
    )

    k_prof = [(-0.002, 0.0096), (0.003, 0.0096), (0.004, 0.0088), (0.011, 0.0086), (0.0125, 0.0074), (0.0125, 0.0)]
    mesh_knob = merge_meshes([
        _uv_dial_champagne(make_lathe_solid(k_prof, radial_segs=32, knurl_amp=0.00024, knurl_r_range=(2, 3))),
        _uv_emerald_ink(translate_mesh(_slim_box(0.0014, 0.0038, 0.0010, 0.0001), 0.0, 0.0032, 0.0126)),
    ])
    mesh_btn = merge_meshes([
        _uv_dark_btn(_slim_box(0.020, 0.0086, 0.0048, 0.0004)),
        _uv_orchid_pip(translate_mesh(_slim_box(0.010, 0.0014, 0.0010, 0.0001), 0.0, 0.0018, 0.0025)),
    ])

    for nm, m in [
        ("chassis", mesh_chassis),
        ("plinth", plinth),
        ("knob", mesh_knob),
        ("btn", mesh_btn),
        ("screen", pre_screen),
        ("glass", pre_glass),
    ]:
        assert_ccw_outward(m, f"melodic-bloom/{nm}")

    verify_uv_and_tilt_hygiene(
        "melodic-bloom",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_studio_slate", plinth, False),
            ("mesh_knob_melodic_bloom", mesh_knob, False),
            ("mesh_btn_melodic_bloom", mesh_btn, False),
            ("mesh_melodic_bloom_glass", pre_glass, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_studio_slate", plinth, 1),
        GlbMeshSpec("mesh_knob_melodic_bloom", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_melodic_bloom", mesh_btn, 0),
        GlbMeshSpec("mesh_melodic_bloom_display", pre_screen, 2),
        GlbMeshSpec("mesh_melodic_bloom_glass", pre_glass, 3),
    ]

    q_tilt = _quat_x(TILT_RAD)
    ctrl_y = -0.0295
    ctrl_z = 0.0732
    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_MelodicBloom", 4, (0.0, DISH_Y, DISH_Z), rotation=q_tilt),
        GlbNodeSpec("Glass_MelodicBloom", 5, (0.0, DISH_Y, DISH_Z), rotation=q_tilt),
        GlbNodeSpec("Button_BloomHold", 3, (-0.088, ctrl_y, ctrl_z - 0.001)),
        GlbNodeSpec("Button_BloomSymmetry", 3, (-0.032, ctrl_y, ctrl_z - 0.001)),
        GlbNodeSpec("Button_BloomOctave", 3, (0.024, ctrl_y, ctrl_z - 0.001)),
        GlbNodeSpec("Knob_BloomGain", 2, (0.086, ctrl_y, ctrl_z)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "melodic-bloom")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"melodic-bloom instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "melodic-bloom.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] melodic-bloom.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_melodic_bloom()
