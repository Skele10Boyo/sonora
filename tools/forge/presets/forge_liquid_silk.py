"""Procedural CAD forge for `liquid-silk` — 3D CNC Billet Stainless-Steel Liquid-Mercury Meniscus Trough.

Envelope: 440 x 150 x 48 mm open brushed stainless-steel acoustic reflection basin with 14 perimeter
hex bolts, overhead studio softbox strip bar, knurled VISCOSITY & TENSION dials, and 64 tightly-packed
seamless 3D specular liquid-chrome meniscus wave ribs (`Rib_00..Rib_63`, metallic=1.0, roughness=0.04).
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

BASIN_W = 0.440
BASIN_H = 0.048
BASIN_D = 0.150
TROUGH_FLOOR_Y = 0.012
APRON_TILT_RAD = math.radians(-58.0)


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


def _uv_stainless(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


def _uv_dark_trough(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


# Safe auxiliary swatches inside v in [0.905..0.945]
def _uv_knurl_ss(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.15, 0.905)


def _uv_chrome_bolt(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.48, 0.905)


def _uv_dark_cap(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.60, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.72, 0.905)


def _uv_cyan_pip(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.84, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0003) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _make_meniscus_rib(width: float = 0.00602, depth: float = 0.080, height: float = 1.0, segs_z: int = 8) -> MeshData:
    """Closed smooth rounded-crest 3D mercury meniscus rib seated at y=0 extending to y=height.

    Curved top crown and soft side shoulders create a continuous seamless liquid-chrome wave
    surface when 64 instances are packed at 5.88 mm center-to-center pitch.
    """
    # Cross-section profile in (x, y) around perimeter (CCW viewed from +Z)
    prof_xy: list[tuple[float, float]] = [(-width * 0.5, 0.0)]
    nx_top = 8
    for i in range(nx_top + 1):
        t = i / nx_top
        ang = t * math.pi  # 0..pi across crest
        px = -width * 0.5 * math.cos(ang)
        py = height * (0.72 + 0.28 * math.sin(ang))
        prof_xy.append((px, py))
    prof_xy.append((width * 0.5, 0.0))
    n_p = len(prof_xy)

    zs = np.linspace(-depth * 0.5, depth * 0.5, segs_z + 1, dtype=np.float32)
    pos_list = []
    uv_list = []
    idx_list = []
    base = 0

    # Extruded curved body along Z with rounded longitudinal meniscus taper near front/back walls
    for iz, zv in enumerate(zs):
        uz = iz / segs_z
        # Subtle meniscus crown dip at basin walls for realistic surface tension
        wall_env = 0.86 + 0.14 * math.sin(uz * math.pi)
        for ip, (px, py) in enumerate(prof_xy):
            pos_list.append([px, py * wall_env, float(zv)])
            u_tex = 0.05 + 0.90 * uz
            v_tex = 0.05 + 0.77 * (py / max(height, 1e-6))
            uv_list.append([u_tex, v_tex])

    for iz in range(segs_z):
        for ip in range(n_p):
            ip_n = (ip + 1) % n_p
            i0 = base + iz * n_p + ip
            i1 = base + iz * n_p + ip_n
            i2 = base + (iz + 1) * n_p + ip
            i3 = base + (iz + 1) * n_p + ip_n
            # Check winding for outward normal: along Z step is +Z, profile goes CCW (-X->+Y->+X->0)
            idx_list.extend([i0, i2, i3, i0, i3, i1])

    # Front (+Z) and rear (-Z) end caps
    for z_val, out_z in ((depth * 0.5, 1.0), (-depth * 0.5, -1.0)):
        c_idx = len(pos_list)
        cy = height * 0.45
        pos_list.append([0.0, cy, z_val])
        uv_list.append([0.50, 0.38])
        for ip, (px, py) in enumerate(prof_xy):
            pos_list.append([px, py * 0.86, z_val])
            uv_list.append([0.50 + px / max(width, 1e-6) * 0.30, 0.05 + 0.77 * (py / max(height, 1e-6))])
        for ip in range(n_p):
            a = c_idx + 1 + ip
            b = c_idx + 1 + ((ip + 1) % n_p)
            pa = np.array(pos_list[c_idx])
            pb = np.array(pos_list[a])
            pc = np.array(pos_list[b])
            fn = np.cross(pb - pa, pc - pa)
            if fn[2] * out_z >= 0.0:
                idx_list.extend([c_idx, a, b])
            else:
                idx_list.extend([c_idx, b, a])

    pos = np.array(pos_list, dtype=np.float32)
    uv = np.array(uv_list, dtype=np.float32)
    idx = np.array(idx_list, dtype=np.uint32)
    nrm, tan = compute_weighted_normals_and_tangents(pos, uv, idx)
    return MeshData(pos, nrm, tan, uv, idx)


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


def _bake_liquid_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.65 * _value_noise(uu, vv, 10, 280, 4201) + 0.35 * _value_noise(uu, vv, 44, 160, 4203)
    micro = _value_noise(uu, vv, 128, 128, 4207)

    # Top strip [v in 0..0.48]: satin gunmetal control apron (dielectric-leaning so white etching pops)
    r = 0.095 + (streak - 0.5) * 0.020
    g = 0.105 + (streak - 0.5) * 0.020
    b = 0.125 + (streak - 0.5) * 0.024
    rough = np.clip(0.46 + (streak - 0.5) * 0.08, 0.36, 0.56)
    metal = np.full_like(uu, 0.36)
    ao = 0.90 + 0.10 * micro

    # Middle left: dark-chrome recessed basin floor & inner walls
    in_tr = (vv >= 0.52) & (vv < 0.86) & (uu < 0.48)
    r = np.where(in_tr, 0.055 + (micro - 0.5) * 0.014, r)
    g = np.where(in_tr, 0.060 + (micro - 0.5) * 0.014, g)
    b = np.where(in_tr, 0.072 + (micro - 0.5) * 0.016, b)
    rough = np.where(in_tr, np.clip(0.14 + (micro - 0.5) * 0.04, 0.08, 0.22), rough)
    metal = np.where(in_tr, 0.92, metal)

    # Middle right: CNC billet brushed stainless steel flanges
    in_ss = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_ss, 0.72 + (streak - 0.5) * 0.065, r)
    g = np.where(in_ss, 0.74 + (streak - 0.5) * 0.065, g)
    b = np.where(in_ss, 0.78 + (streak - 0.5) * 0.070, b)
    rough = np.where(in_ss, np.clip(0.20 + (streak - 0.5) * 0.07, 0.13, 0.30), rough)
    metal = np.where(in_ss, 0.98, metal)

    # Safe auxiliary swatch band [0.895..0.955]
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    swatches = [
        (0.14, 0.25, (0.80, 0.83, 0.87), 0.98, 0.16),  # knurled stainless dial
        (0.47, 0.58, (0.88, 0.91, 0.95), 0.99, 0.14),  # polished hex bolts
        (0.59, 0.70, (0.12, 0.14, 0.17), 0.65, 0.32),  # dark anodized cap
        (0.71, 0.82, (0.035, 0.040, 0.048), 0.04, 0.90),  # elastomer feet
        (0.83, 0.94, (0.20, 0.76, 0.92), 0.30, 0.22),  # cool cyan indicator paint
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    # Draw isotropic (physically square) silkscreen onto a proportional apron canvas (440 x 30 mm)
    px_per_m = (0.92 * size) / 0.440
    iso_w = int(round(0.92 * size))
    iso_h = max(20, int(round(px_per_m * 0.030)))
    iso_img = Image.new("RGBA", (iso_w, iso_h), (0, 0, 0, 0))
    iso_draw = ImageDraw.Draw(iso_img)
    f_hdr = _load_font(10)
    f_sm = _load_font(11)
    f_tk = _load_font(9)
    ink = (238, 244, 252, 255)
    cyan = (116, 224, 246, 255)

    def x_to_ix(x_m: float) -> float:
        return ((x_m + 0.220) / 0.440) * iso_w

    def y_to_iy(y_m: float) -> float:
        return ((0.035 - y_m) / 0.030) * iso_h

    def draw_iso(text: str, cx_m: float, cy_m: float, font: ImageFont.FreeTypeFont | ImageFont.ImageFont, fill: tuple[int, int, int, int]) -> None:
        bb = font.getbbox(text)
        tw_px, th_px = bb[2] - bb[0], bb[3] - bb[1]
        iso_draw.text((x_to_ix(cx_m) - tw_px * 0.5 - bb[0], y_to_iy(cy_m) - th_px * 0.5 - bb[1]), text, fill=fill, font=font)

    # Top calibration edge above knobs (y=0.0295..0.032) + side frequency marks
    draw_iso("LIQUID SILK  ·  MERCURY MENISCUS", 0.0, 0.0305, f_hdr, cyan)
    for frac, txt in [(0.00, "20"), (0.26, "100"), (0.50, "500"), (0.72, "2k"), (0.92, "10k"), (1.00, "20k")]:
        xm = (frac - 0.5) * 0.370
        ix = x_to_ix(xm)
        iso_draw.line([(ix, y_to_iy(0.0345)), (ix, y_to_iy(0.0320))], fill=ink, width=2)
        if frac in (0.00, 1.00):
            draw_iso(txt, xm, 0.0265, f_tk, ink)

    # Horizontally offset beside each control (knobs at -0.142, -0.052; buttons at 0.072, 0.142)
    draw_iso("VISC", -0.180, 0.017, f_sm, ink)
    draw_iso("TENSION", -0.097, 0.017, f_sm, ink)
    draw_iso("HOLD", 0.032, 0.017, f_sm, cyan)
    draw_iso("DAMP", 0.182, 0.017, f_sm, cyan)

    # Composite 1:1 isotropic silkscreen (zero vertical oversampling -> eliminates mipmap blur)
    ink_np = np.array(iso_img, dtype=np.float32) / 255.0
    x0_i, y0_i = int(round(0.04 * size)), int(round(0.02 * size))
    x1_i, y1_i = x0_i + ink_np.shape[1], y0_i + ink_np.shape[0]
    a_ink = ink_np[..., 3]
    r[y0_i:y1_i, x0_i:x1_i] = r[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + ink_np[..., 0] * a_ink
    g[y0_i:y1_i, x0_i:x1_i] = g[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + ink_np[..., 1] * a_ink
    b[y0_i:y1_i, x0_i:x1_i] = b[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + ink_np[..., 2] * a_ink
    metal[y0_i:y1_i, x0_i:x1_i] = metal[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + 0.03 * a_ink
    rough[y0_i:y1_i, x0_i:x1_i] = rough[y0_i:y1_i, x0_i:x1_i] * (1.0 - a_ink) + 0.65 * a_ink

    ar_png = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    nx, ny = _height_to_normal_rg(streak * 0.65 + micro * 0.35, 0.58)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.55 * _value_noise(uu, vv, 14, 14, 4211) + 0.45 * _value_noise(uu, vv, 52, 52, 4217)
    base = 0.036 + (n - 0.5) * 0.010
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.94, base * 0.97, base * 1.04, np.clip(0.84 + (n - 0.5) * 0.08, 0.72, 0.94))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.24), np.full_like(uu, 0.08), 0.90 + 0.10 * n)),
    )


def forge_liquid_silk() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_liquid_atlas(1024)
    bench_ar, bench_nm = _bake_studio_bench(256)
    merc_ar = _utility_png(0.86, 0.88, 0.91, 0.04, 32)
    merc_nm = _utility_png(0.5, 0.5, 1.0, 1.0, 32)
    softbox_ar = _utility_png(0.95, 0.97, 1.00, 0.16, 16)
    softbox_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_liquid_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.08, 1.0),
        GlbMaterialSpec("mat_liquid_mercury", merc_ar, merc_nm, (0.94, 0.96, 0.99, 1.0), 1.0, 0.04),
        GlbMaterialSpec("mat_backlit_softbox", softbox_ar, softbox_nm, (0.96, 0.98, 1.00, 1.0), 0.0, 0.16, (0.85, 0.92, 1.02)),
    ]

    plinth = offset_scale_uv(
        translate_mesh(make_beveled_box(0.580, 0.020, 0.310, 0.0022, segments=2), 0.0, -0.012, 0.0),
        0.78, 0.78, 0.05, 0.05,
    )

    # CNC billet brushed stainless open acoustic reflection basin (440 x 48 x 150 mm)
    floor_plate = _uv_dark_trough(translate_mesh(make_beveled_box(BASIN_W - 0.020, 0.014, BASIN_D - 0.020, 0.0018, segments=1), 0.0, 0.006, -0.002))
    wall_rear = _uv_stainless(translate_mesh(make_chamfered_box(BASIN_W, BASIN_H, 0.024, 0.003, 0.0016, segments=2), 0.0, 0.024, -0.063))
    wall_front = _uv_stainless(translate_mesh(make_chamfered_box(BASIN_W, 0.032, 0.036, 0.006, 0.0015, segments=2), 0.0, 0.016, 0.057))
    wall_left = _uv_stainless(translate_mesh(make_chamfered_box(0.030, 0.036, BASIN_D, 0.003, 0.0015, segments=2), -0.205, 0.018, 0.0))
    wall_right = _uv_stainless(translate_mesh(make_chamfered_box(0.030, 0.036, BASIN_D, 0.003, 0.0015, segments=2), 0.205, 0.018, 0.0))
    feet = [
        _uv_rubber(translate_mesh(make_beveled_box(0.034, 0.005, 0.028, 0.001, segments=1), sx * 0.184, -0.0015, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.052, 0.052)
    ]

    # Front engraved stainless calibration apron
    apron = offset_scale_uv(
        remap_planar_uv_xy(
            translate_mesh(_slim_box(0.416, 0.030, 0.003, 0.0003), 0.0, 0.020, 0.0745),
            -0.220, 0.220, 0.005, 0.035,
        ),
        0.92, max(20, int(round((0.92 * 1024 / 0.440) * 0.030))) / 1024.0, 0.04, 0.02,
    )

    # 14 hex socket perimeter bolts along rear & side stainless flanges
    bolts = []
    for bx in np.linspace(-0.186, 0.186, 8):
        bolts.append(_uv_chrome_bolt(translate_mesh(_slim_box(0.006, 0.003, 0.006, 0.0005), float(bx), 0.0485, -0.062)))
    for sx in (-1.0, 1.0):
        for bz in (-0.028, 0.004, 0.036):
            bolts.append(_uv_chrome_bolt(translate_mesh(_slim_box(0.006, 0.003, 0.006, 0.0005), sx * 0.205, 0.0365, bz)))

    mesh_chassis = merge_meshes([floor_plate, wall_rear, wall_front, wall_left, wall_right, *feet, apron, *bolts])

    # Overhead/rear studio softbox strip bar mounted on anodized rear stanchions
    softbox_bar = offset_scale_uv(
        translate_mesh(_slim_box(0.392, 0.004, 0.012, 0.0004), 0.0, 0.0485, -0.049),
        0.78, 0.78, 0.05, 0.05,
    )

    # Knurled stainless VISCOSITY / TENSION dials + tactile switches on front apron
    k_prof = [(-0.002, 0.0102), (0.003, 0.0102), (0.004, 0.0090), (0.010, 0.0088), (0.0115, 0.0078), (0.0115, 0.0)]
    mesh_knob = merge_meshes([
        _uv_knurl_ss(make_lathe_solid(k_prof, radial_segs=32, knurl_amp=0.00026, knurl_r_range=(2, 3))),
        _uv_cyan_pip(translate_mesh(_slim_box(0.0014, 0.0040, 0.0011, 0.00012), 0.0, 0.0036, 0.0116)),
    ])
    mesh_btn = merge_meshes([
        _uv_dark_cap(_slim_box(0.026, 0.0082, 0.0042, 0.0004)),
        _uv_cyan_pip(translate_mesh(_slim_box(0.012, 0.0013, 0.0010, 0.00012), 0.0, 0.0018, 0.0022)),
    ])

    # 64 tightly-packed seamless 3D liquid-mercury meniscus wave ribs
    mesh_rib = _make_meniscus_rib(width=0.00602, depth=0.080, height=1.0, segs_z=8)

    for nm, m in [("chassis", mesh_chassis), ("plinth", plinth), ("softbox", softbox_bar), ("knob", mesh_knob), ("btn", mesh_btn), ("rib", mesh_rib)]:
        assert_ccw_outward(m, f"liquid-silk/{nm}")

    verify_uv_and_tilt_hygiene(
        "liquid-silk",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_stage_desk", plinth, False),
            ("mesh_knob_ss", mesh_knob, False),
            ("mesh_btn_ls", mesh_btn, False),
            ("mesh_mercury_rib", mesh_rib, False),
        ],
        atlas_size=1024,
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_stage_desk", plinth, 1),
        GlbMeshSpec("mesh_mercury_rib", mesh_rib, 2),
        GlbMeshSpec("mesh_softbox_bar", softbox_bar, 3),
        GlbMeshSpec("mesh_knob_ss", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_ls", mesh_btn, 0),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Softbox_Strip", 3, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_LiquidViscosity", 4, (-0.142, 0.017, 0.078)),
        GlbNodeSpec("Knob_LiquidTension", 4, (-0.052, 0.017, 0.078)),
        GlbNodeSpec("Button_LiquidHold", 5, (0.072, 0.017, 0.077)),
        GlbNodeSpec("Button_LiquidMode", 5, (0.142, 0.017, 0.077)),
    ]

    # 64 ribs across [-0.185 .. +0.185] m (pitch = 5.87 mm <= 6.02 mm rib width -> gap-free meniscus!)
    for i in range(64):
        u = i / 63.0
        px = (u - 0.5) * 0.370
        init_h = 0.016 + 0.026 * (0.5 + 0.5 * math.sin(u * 5.8))
        nodes.append(GlbNodeSpec(f"Rib_{i:02d}", 2, (px, TROUGH_FLOOR_Y, -0.004), scale=(1.0, init_h, 1.0)))

    _assert_no_collider_overlap(meshes, nodes, "liquid-silk")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"liquid-silk instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "liquid-silk.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] liquid-silk.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_liquid_silk()
