"""Bespoke 3D CAD Forge for the 1993 Sony STR-D1011S Audio/Video Control Center.

Dimensions: 430 x 155 x 355 mm (matte charcoal-black #191a1d 1993 Hi-Fi fascia with
soft-radiused upper edge profile, louvred rear metal hood, twin-row sculpted rectangular
direct-input selector keys VIDEO 1-3 / LD / CD / TAPE / TUNER / PHONO with inset red/amber
LED pips, motorized Master Volume cylinder with red pointer LED, recessed BASS/TREBLE/BALANCE
trim knobs, DBFB/SURROUND/BYPASS buttons, and central beveled smoked VFD pane).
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


def _utility_png(r: float, g: float, b: float, a: float, size: int = 16) -> bytes:
    arr = np.zeros((size, size, 4), dtype=np.uint8)
    arr[..., 0] = int(round(r * 255))
    arr[..., 1] = int(round(g * 255))
    arr[..., 2] = int(round(b * 255))
    arr[..., 3] = int(round(a * 255))
    return _encode_png_bytes(arr)


def _rounded_rect_sdf(x: np.ndarray, y: np.ndarray, cx: float, cy: float, hw: float, hh: float, r: float) -> np.ndarray:
    qx = np.abs(x - cx) - (hw - r)
    qy = np.abs(y - cy) - (hh - r)
    outside = np.sqrt(np.maximum(qx, 0.0) ** 2 + np.maximum(qy, 0.0) ** 2)
    inside = np.minimum(np.maximum(qx, qy), 0.0)
    return outside + inside - r


def _make_soft_radius_fascia(width: float, height: float, depth: float, top_radius: float = 0.011) -> MeshData:
    """Custom 1993 Sony Hi-Fi fascia with a multi-segment soft-radiused upper front edge."""
    hw, hh, hd = width * 0.5, height * 0.5, depth * 0.5
    r = min(top_radius, height * 0.25, depth * 0.72)

    poly_zy: list[tuple[float, float]] = [(-hd, -hh), (hd, -hh)]
    arc_steps = 6
    for i in range(arc_steps + 1):
        ang = (i / arc_steps) * (math.pi * 0.5)
        poly_zy.append((hd - r + r * math.cos(ang), hh - r + r * math.sin(ang)))
    poly_zy.append((-hd, hh))

    n_e = len(poly_zy)
    cy = sum(p[1] for p in poly_zy) / n_e
    cz = sum(p[0] for p in poly_zy) / n_e

    pos_all, uv_all, idx_all = [], [], []
    base = 0
    x_stations = [-hw, -hw + 0.0014, 0.0, hw - 0.0014, hw]
    x_scales = [0.992, 1.0, 1.0, 1.0, 0.992]

    for ei in range(n_e):
        p0 = np.array(poly_zy[ei], dtype=np.float32)
        p1 = np.array(poly_zy[(ei + 1) % n_e], dtype=np.float32)
        t_vals = np.array([0.0, 0.5, 1.0], dtype=np.float32)
        pg = np.zeros((3, len(x_stations), 3), dtype=np.float32)
        ug = np.zeros((3, len(x_stations), 2), dtype=np.float32)
        for ti, tv in enumerate(t_vals):
            zy = p0 * (1.0 - tv) + p1 * tv
            for xi, (xv, sc) in enumerate(zip(x_stations, x_scales)):
                pg[ti, xi] = [xv, (zy[1] - cy) * sc + cy, (zy[0] - cz) * sc + cz]
                ug[ti, xi] = [(xv + hw) / max(width, 1e-6), tv]
        pos_all.append(pg.reshape(-1, 3))
        uv_all.append(ug.reshape(-1, 2))
        gidx = []
        nu_p = len(x_stations)
        for y in range(2):
            for x in range(nu_p - 1):
                i0 = base + y * nu_p + x
                i1 = i0 + 1
                i2 = i0 + nu_p
                i3 = i2 + 1
                gidx.extend([i0, i1, i3, i0, i3, i2])
        idx_all.append(np.array(gidx, dtype=np.uint32))
        base += 3 * nu_p

    for x_val, out_x in [(hw, 1.0), (-hw, -1.0)]:
        pts = [[x_val, (p[1] - cy) * 0.992 + cy, (p[0] - cz) * 0.992 + cz] for p in poly_zy]
        verts = np.array([[x_val, cy, cz]] + pts, dtype=np.float32)
        u_cap = np.clip((verts[:, 2] + hd) / max(depth, 1e-6), 0.0, 1.0)
        v_cap = np.clip(1.0 - (verts[:, 1] + hh) / max(height, 1e-6), 0.0, 1.0)
        uvs = np.stack([u_cap, v_cap], axis=-1).astype(np.float32)
        tris = []
        for i in range(n_e):
            a = base + 1 + i
            b_i = base + 1 + ((i + 1) % n_e)
            fn = np.cross(verts[1 + i] - verts[0], verts[1 + ((i + 1) % n_e)] - verts[0])
            if fn[0] * out_x >= 0.0:
                tris.extend([base, a, b_i])
            else:
                tris.extend([base, b_i, a])
        pos_all.append(verts)
        uv_all.append(uvs)
        idx_all.append(np.array(tris, dtype=np.uint32))
        base += len(verts)

    pos = np.concatenate(pos_all, axis=0).astype(np.float32)
    uv = np.concatenate(uv_all, axis=0).astype(np.float32)
    idx = np.concatenate(idx_all, axis=0).astype(np.uint32)
    nrm, tan = compute_weighted_normals_and_tangents(pos, uv, idx)
    return MeshData(pos, nrm, tan, uv, idx)


def _bake_str_d1011s_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    # Top half [v in 0..0.5]: 430 x 155 mm matte charcoal-black #191a1d fascia
    wx = uu * 0.430 - 0.215
    wy = 0.0775 - (vv / 0.5) * 0.155

    streak = 0.54 * _value_noise(uu, vv, 14, 512, 503) + 0.46 * _value_noise(uu, vv, 48, 256, 509)
    micro = _value_noise(uu, vv, 128, 128, 521)
    h_metal = streak * 0.72 + micro * 0.28

    base_l = 0.135 + (streak - 0.5) * 0.026 + (micro - 0.5) * 0.012
    r = base_l * 0.96
    g = base_l * 0.98
    b = base_l * 1.08
    rough = np.clip(0.38 + (micro - 0.5) * 0.12, 0.26, 0.52)  # matte charcoal-black
    metal = np.full_like(uu, 0.78)
    ao = 0.92 + 0.08 * micro

    # Recessed VFD window pocket AO
    d_vfd = _rounded_rect_sdf(wx, wy, -0.048, 0.024, 0.104, 0.029, 0.004)
    ao *= np.where(d_vfd > 0.0, 0.45 + 0.55 * np.clip(d_vfd / 0.011, 0.0, 1.0), 0.34)

    # Master Volume cavity AO
    d_vol = np.sqrt((wx - 0.156) ** 2 + (wy + 0.004) ** 2) - 0.0265
    ao *= np.where(d_vol > 0.0, 0.44 + 0.56 * np.clip(d_vol / 0.011, 0.0, 1.0), 0.32)

    # Tone/balance trim knob wells AO + subtle silkscreen arcs
    for kx in (-0.156, -0.112, -0.068):
        dk = np.sqrt((wx - kx) ** 2 + (wy + 0.052) ** 2) - 0.012
        ao *= np.where(dk > 0.0, 0.54 + 0.46 * np.clip(dk / 0.006, 0.0, 1.0), 0.42)
        dr = np.sqrt((wx - kx) ** 2 + (wy + 0.052) ** 2)
        arc = (np.abs(dr - 0.0145) < 0.0005) & (wy > -0.058) & (vv < 0.5)
        r = np.where(arc, 0.68, r)
        g = np.where(arc, 0.70, g)
        b = np.where(arc, 0.72, b)
        metal = np.where(arc, 0.12, metal)

    # Sculpted direct-input twin-row well AO
    for row_y in (-0.024, -0.049):
        for col_x in (0.004, 0.035, 0.066, 0.097):
            dk = _rounded_rect_sdf(wx, wy, col_x, row_y, 0.0125, 0.007, 0.0012)
            ao *= np.where(dk > 0.0, 0.60 + 0.40 * np.clip(dk / 0.004, 0.0, 1.0), 0.46)

    # Subtle silver hairline separator rule above controls
    rule = (np.abs(wy + 0.008) < 0.0006) & (wx > -0.198) & (wx < 0.114) & (vv < 0.5)
    r = np.where(rule, 0.58, r)
    g = np.where(rule, 0.60, g)
    b = np.where(rule, 0.64, b)
    metal = np.where(rule, 0.65, metal)

    edge_x = np.minimum(uu, 1.0 - uu)
    edge_y = np.minimum(vv / 0.5, 1.0 - vv / 0.5)
    ao *= 0.80 + 0.20 * np.clip(np.minimum(edge_x, edge_y) / 0.025, 0.0, 1.0)

    # Bottom half: dark Nextel hood + slate plinth + dedicated LED islands
    bot = vv >= 0.5
    fbm = 0.55 * _value_noise(uu, vv, 24, 24, 523) + 0.30 * _value_noise(uu, vv, 64, 64, 541) + 0.15 * micro
    sl = 0.056 + (fbm - 0.5) * 0.012
    r = np.where(bot, sl * 0.96, r)
    g = np.where(bot, sl * 0.98, g)
    b = np.where(bot, sl * 1.06, b)
    rough = np.where(bot, np.clip(0.86 + (fbm - 0.5) * 0.08, 0.78, 0.96), rough)
    metal = np.where(bot, 0.06, metal)
    ao = np.where(bot, 0.88 + 0.12 * fbm, ao)
    h_all = np.where(bot, fbm * 0.28, h_metal)

    # [0.00..0.12, 0.89..0.96]: Reserved strictly for active tactile button LED jewel (green/cyan)
    jewel_isl = (uu >= 0.01) & (uu < 0.11) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(jewel_isl, 0.22, r)
    g = np.where(jewel_isl, 0.94, g)
    b = np.where(jewel_isl, 0.74, b)
    rough = np.where(jewel_isl, 0.08, rough)
    metal = np.where(jewel_isl, 0.0, metal)
    ao = np.where(jewel_isl, 1.0, ao)

    # [0.30..0.44, 0.89..0.96]: Bright red/amber LED pip & volume pointer island (AMBER_UV)
    red_isl = (uu >= 0.31) & (uu < 0.43) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(red_isl, 1.0, r)
    g = np.where(red_isl, 0.18, g)
    b = np.where(red_isl, 0.09, b)
    rough = np.where(red_isl, 0.06, rough)
    metal = np.where(red_isl, 0.0, metal)
    ao = np.where(red_isl, 1.0, ao)

    # [0.48..0.62, 0.89..0.96]: Non-emissive silver-chrome accent ring island (safe clear of AMBER_UV)
    chr_isl = (uu >= 0.48) & (uu < 0.62) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(chr_isl, 0.78, r)
    g = np.where(chr_isl, 0.80, g)
    b = np.where(chr_isl, 0.84, b)
    rough = np.where(chr_isl, 0.20, rough)
    metal = np.where(chr_isl, 0.95, metal)
    ao = np.where(chr_isl, 0.96, ao)

    nx, ny = _height_to_normal_rg(h_all, 0.45)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0004) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.08, 0.05, 0.02, 0.90)


def _uv_red_led(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.05, 0.32, 0.90)


def _uv_chrome(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.05, 0.50, 0.90)


def _uv_slate(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.32, 0.30, 0.65, 0.54)


def forge_hw_sony_str_d1011s() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_str_d1011s_atlas(1024)
    disp_ar = _utility_png(0.04, 0.06, 0.07, 0.22, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.03, 0.05, 0.24, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_str_d1011s_charcoal", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 0.92, 1.0),
        GlbMaterialSpec("mat_vfd_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.20, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_smoked_glass", glass_ar, glass_nm, (0.03, 0.05, 0.06, 0.24), 0.0, 0.05, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # Exact 430 x 155 x 355 mm matte charcoal-black 1993 Sony Hi-Fi enclosure
    fascia = _make_soft_radius_fascia(0.430, 0.155, 0.022, top_radius=0.011)
    fascia = offset_scale_uv(remap_planar_uv_xy(fascia, -0.215, 0.215, -0.0775, 0.0775), 0.984, 0.476, 0.008, 0.012)

    # Central beveled smoked VFD bezel pocket with 0.4 mm diamond-cut specular chamfer rim
    vfd_back = _uv_slate(translate_mesh(_slim_box(0.200, 0.053, 0.0012, 0.0002), -0.048, 0.024, 0.0112))
    vfd_rim = _uv_slate(
        make_recessed_bezel_rim(0.201, 0.053, rim_w=0.0045, depth=0.0055, cx=-0.048, cy=0.024, cz=0.0132, chamfer=0.0004)
    )

    # Rear receiver hood (22 + 333 = 355 mm total depth) with top cooling louver ribs
    rear_body = _uv_slate(translate_mesh(make_beveled_box(0.422, 0.145, 0.333, 0.0022, segments=2), 0.0, -0.003, -0.1775))
    louvers = [
        _uv_slate(translate_mesh(_slim_box(0.320, 0.0022, 0.009, 0.0004), 0.0, 0.0705, -0.08 - i * 0.024))
        for i in range(6)
    ]

    foot_prof = [(-0.009, 0.0), (-0.009, 0.021), (-0.005, 0.022), (0.005, 0.022), (0.009, 0.019), (0.009, 0.0)]
    foot_b = _uv_slate(rotate_mesh_x(make_lathe_solid(foot_prof, radial_segs=48), math.pi * 0.5))
    feet = [translate_mesh(foot_b, fx, -0.0815, fz) for fx in (-0.168, 0.168) for fz in (-0.044, -0.290)]
    plinth = _uv_slate(translate_mesh(make_beveled_box(0.760, 0.024, 0.555, 0.0025, segments=2), 0.0, -0.1025, -0.162))

    # Chrome headphone collar (48-seg)
    hp = _uv_chrome(
        translate_mesh(
            make_lathe_solid(
                [(-0.0025, 0.0038), (-0.0025, 0.0074), (0.0012, 0.0074), (0.0026, 0.0066), (0.0026, 0.0031), (-0.0020, 0.0031)],
                radial_segs=48,
            ),
            -0.188,
            -0.052,
            0.0132,
        )
    )
    mesh_chassis = merge_meshes([fascia, vfd_back, vfd_rim, rear_body, *louvers, plinth, *feet, hp])

    # Motorized Master Volume cylinder (Ø 48 mm x 26 mm, 60-seg + 0.4 mm crown chamfer) with bored red pointer LED
    vol_body = _uv_slate(
        make_lathe_solid(
            [
                (-0.013, 0.0),
                (-0.013, 0.0252),
                (-0.010, 0.0252),
                (-0.008, 0.0240),
                (0.0095, 0.0238),
                (0.0126, 0.0234),
                (0.0130, 0.0230),
                (0.0130, 0.0170),
                (0.0126, 0.0),
            ],
            radial_segs=60,
            knurl_amp=0.0004,
            knurl_r_range=(3, 4),
        )
    )
    vol_led = _uv_red_led(translate_mesh(_slim_box(0.0028, 0.0088, 0.0022, 0.0003), 0.0, 0.0145, 0.0128))
    mesh_vol = merge_meshes([vol_body, vol_led])

    # Recessed BASS / TREBLE / BALANCE trim knobs (instanced 3x, 48-seg + 0.4 mm chamfer)
    trim_body = _uv_slate(
        make_lathe_solid(
            [
                (-0.0085, 0.0),
                (-0.0085, 0.0105),
                (-0.0055, 0.0100),
                (0.006, 0.0096),
                (0.0081, 0.0092),
                (0.0085, 0.0088),
                (0.0085, 0.0),
            ],
            radial_segs=48,
            knurl_amp=0.00025,
            knurl_r_range=(2, 3),
        )
    )
    trim_pip = _uv_chrome(translate_mesh(_slim_box(0.0014, 0.0044, 0.0012, 0.0002), 0.0, 0.0042, 0.0084))
    mesh_trim_knob = merge_meshes([trim_body, trim_pip])

    # Twin-row sculpted rectangular direct-input selector keys with inset red/amber LED pip (instanced 8x)
    key_body = _uv_slate(rotate_mesh_x(make_chamfered_box(0.022, 0.0105, 0.0095, 0.0020, 0.0004, segments=1), -0.10))
    key_pip = _uv_red_led(translate_mesh(_slim_box(0.0048, 0.0015, 0.0015, 0.0002), 0.0, 0.0030, 0.0048))
    mesh_input_key = merge_meshes([key_body, key_pip])

    # Tactile DBFB / SURROUND / BYPASS buttons with green/cyan active LED jewel (instanced 3x)
    btn_body = _uv_slate(make_chamfered_box(0.032, 0.0110, 0.0095, 0.0014, 0.0004, segments=1))
    btn_jewel = _uv_jewel(translate_mesh(_slim_box(0.0062, 0.0016, 0.0016, 0.0002), 0.0, 0.0026, 0.0049))
    mesh_btn = merge_meshes([btn_body, btn_jewel])

    mesh_vfd = make_display_quad(0.196, 0.049, 0.0)
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.204, 0.056, 0.0))

    verify_uv_and_tilt_hygiene(
        "hw-sony-str-d1011s",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("vol_body", vol_body, False),
            ("vol_led", vol_led, True),
            ("mesh_trim_knob", mesh_trim_knob, False),
            ("key_body", key_body, False),
            ("key_pip", key_pip, True),
            ("btn_body", btn_body, False),
            ("btn_jewel", btn_jewel, True),
            ("mesh_vfd_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_vfd, -0.048, 0.024, 0.0124),
        pre_tilt_glass=translate_mesh(mesh_glass, -0.048, 0.024, 0.0150),
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_master_volume_emitter", mesh_vol, 0),
        GlbMeshSpec("mesh_trim_knob", mesh_trim_knob, 0),
        GlbMeshSpec("mesh_input_key_cap", mesh_input_key, 0),
        GlbMeshSpec("mesh_tactile_btn_cap", mesh_btn, 0),
        GlbMeshSpec("mesh_vfd_display", mesh_vfd, 1),
        GlbMeshSpec("mesh_vfd_glass", mesh_glass, 2),
    ]
    for ms in meshes:
        assert_ccw_outward(ms.mesh, f"hw-sony-str-d1011s/{ms.name}")

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_Volume", 1, (0.156, -0.004, 0.024)),
        GlbNodeSpec("Knob_Bass", 2, (-0.156, -0.052, 0.0195)),
        GlbNodeSpec("Knob_Treble", 2, (-0.112, -0.052, 0.0195)),
        GlbNodeSpec("Knob_Balance", 2, (-0.068, -0.052, 0.0195)),
        GlbNodeSpec("Button_Dbfb", 4, (-0.152, -0.020, 0.014)),
        GlbNodeSpec("Button_Surround", 4, (-0.106, -0.020, 0.014)),
        GlbNodeSpec("Button_Bypass", 4, (-0.060, -0.020, 0.014)),
        GlbNodeSpec("Display_VFD", 5, (-0.048, 0.024, 0.0124)),
        GlbNodeSpec("Glass_VFD_Pane", 6, (-0.048, 0.024, 0.0150)),
    ]

    # Twin-row 8 direct-input selector keys: VIDEO 1-3, LD, CD, TAPE, TUNER, PHONO
    for row_i, ry in enumerate((-0.024, -0.049)):
        for col_i, cx in enumerate((0.004, 0.035, 0.066, 0.097)):
            idx = row_i * 4 + col_i + 1
            nodes.append(GlbNodeSpec(f"InputKey_{idx:02d}", 3, (cx, ry, 0.0142)))

    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"hw-sony-str-d1011s instanced triangles {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "hw-sony-str-d1011s.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] hw-sony-str-d1011s.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_hw_sony_str_d1011s()
