"""Bespoke 3D CAD Forge for the 1992 Technics SH-GE90 24-Band VFD Digital Sound Processor.

Dimensions: 430 x 92 x 290 mm dark metallic charcoal-umber (#272322) curved-top fascia.
Features: gently arched extruded upper bezel profile (distinct from Sony flat 45-deg chamfers),
gold Technics / DIGITAL SOUND PROCESSOR SH-GE90 silkscreen legends, recessed 1280x256
24-band smoked-glass VFD window, large circular thumb-indented JOG shuttle wheel (`Knob_Jog`),
and sculpted DSP / EQ mode keys.
"""
from __future__ import annotations

import io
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


def _load_font(px: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for path in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ):
        if Path(path).exists():
            return ImageFont.truetype(path, px)
    return ImageFont.load_default()


def _bake_technics_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    # 430 x 92 mm charcoal-umber (#272322) metallic fascia
    wx = uu * 0.430 - 0.215
    wy = 0.046 - (vv / 0.5) * 0.092

    streak = 0.58 * _value_noise(uu, vv, 12, 512, 1009) + 0.42 * _value_noise(uu, vv, 36, 512, 1013)
    micro = _value_noise(uu, vv, 128, 128, 1019)
    h_metal = streak * 0.85 + micro * 0.15

    # Warm charcoal-umber anodized tone (#272322 lifted gently for studio specular clarity)
    base_l = 0.168 + (streak - 0.5) * 0.032 + (micro - 0.5) * 0.008
    r = base_l * 1.12
    g = base_l * 1.00
    b = base_l * 0.96
    rough = np.clip(0.30 + (streak - 0.5) * 0.11, 0.19, 0.44)
    metal = np.full_like(uu, 0.88)
    ao = 0.92 + 0.08 * micro

    d_vfd = _rounded_rect_sdf(wx, wy, -0.018, 0.003, 0.109, 0.025, 0.003)
    ao *= np.where(d_vfd > 0.0, 0.44 + 0.56 * np.clip(d_vfd / 0.010, 0.0, 1.0), 0.34)

    d_jog = np.sqrt((wx - 0.158) ** 2 + (wy - 0.001) ** 2) - 0.027
    ao *= np.where(d_jog > 0.0, 0.46 + 0.54 * np.clip(d_jog / 0.010, 0.0, 1.0), 0.34)

    edge_x = np.minimum(uu, 1.0 - uu)
    edge_y = np.minimum(vv / 0.5, 1.0 - vv / 0.5)
    ao *= 0.80 + 0.20 * np.clip(np.minimum(edge_x, edge_y) / 0.025, 0.0, 1.0)

    bot = vv >= 0.5
    fbm = 0.55 * _value_noise(uu, vv, 24, 24, 1021) + 0.30 * _value_noise(uu, vv, 64, 64, 1031) + 0.15 * micro
    sl = 0.054 + (fbm - 0.5) * 0.012
    r = np.where(bot, sl * 1.04, r)
    g = np.where(bot, sl * 0.99, g)
    b = np.where(bot, sl * 0.96, b)
    rough = np.where(bot, np.clip(0.88 + (fbm - 0.5) * 0.08, 0.80, 0.96), rough)
    metal = np.where(bot, 0.05, metal)
    ao = np.where(bot, 0.88 + 0.12 * fbm, ao)
    h_all = np.where(bot, fbm * 0.25, h_metal)

    # Mip-padded auxiliary islands strictly inside vv in [0.89..0.96]
    jewel_isl = (uu >= 0.01) & (uu < 0.11) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(jewel_isl, 0.22, r)
    g = np.where(jewel_isl, 0.90, g)
    b = np.where(jewel_isl, 1.00, b)
    rough = np.where(jewel_isl, 0.08, rough)
    metal = np.where(jewel_isl, 0.0, metal)
    ao = np.where(jewel_isl, 1.0, ao)

    gold_isl = (uu >= 0.15) & (uu < 0.27) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(gold_isl, 0.86 + (streak - 0.5) * 0.04, r)
    g = np.where(gold_isl, 0.72 + (streak - 0.5) * 0.04, g)
    b = np.where(gold_isl, 0.44 + (streak - 0.5) * 0.03, b)
    rough = np.where(gold_isl, 0.20, rough)
    metal = np.where(gold_isl, 0.95, metal)
    ao = np.where(gold_isl, 0.96, ao)

    coral_isl = (uu >= 0.31) & (uu < 0.43) & (vv >= 0.89) & (vv < 0.96)
    r = np.where(coral_isl, 1.0, r)
    g = np.where(coral_isl, 0.29, g)
    b = np.where(coral_isl, 0.15, b)
    rough = np.where(coral_isl, 0.06, rough)
    metal = np.where(coral_isl, 0.0, metal)
    ao = np.where(coral_isl, 1.0, ao)

    ar_arr = _pack_rgba8(r, g, b, rough)
    img = Image.fromarray(ar_arr, mode="RGBA")
    draw = ImageDraw.Draw(img)
    f_brand = _load_font(22)
    f_sm = _load_font(12)
    f_tiny = _load_font(9)

    def wx_to_px(x_m: float) -> int:
        return int(round(((x_m + 0.215) / 0.430) * size))

    def wy_to_py(y_m: float) -> int:
        return int(round(((0.046 - y_m) / 0.092) * (size * 0.5)))

    gold = (224, 188, 118, 82)
    cream = (222, 212, 198, 92)
    draw.text((wx_to_px(-0.200), wy_to_py(0.041)), "Technics", fill=gold, font=f_brand)
    draw.text((wx_to_px(-0.072), wy_to_py(0.038)), "DIGITAL SOUND PROCESSOR  SH-GE90", fill=cream, font=f_sm)
    draw.text((wx_to_px(0.146), wy_to_py(0.038)), "JOG", fill=gold, font=f_sm)
    draw.text((wx_to_px(0.100), wy_to_py(0.026)), "FLAT", fill=cream, font=f_tiny)
    draw.text((wx_to_px(0.100), wy_to_py(-0.004)), "MEM1", fill=cream, font=f_tiny)

    buf = io.BytesIO()
    img.save(buf, format="PNG", compress_level=6)
    nx, ny = _height_to_normal_rg(h_all, 0.46)
    return buf.getvalue(), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0005) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.08, 0.05, 0.02, 0.90)


def _uv_gold(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.05, 0.16, 0.90)


def _uv_coral(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.10, 0.05, 0.32, 0.90)


def _uv_slate(m: MeshData) -> MeshData:
    return offset_scale_uv(m, 0.46, 0.30, 0.48, 0.54)


def _make_extruded_zy_polygon(width: float, poly_zy: list[tuple[float, float]]) -> MeshData:
    """Extrudes a CCW (z, y) side profile along X in [-width/2, +width/2] with outward CCW normals."""
    hw = width * 0.5
    n_edges = len(poly_zy)
    cy = sum(p[1] for p in poly_zy) / n_edges
    cz = sum(p[0] for p in poly_zy) / n_edges
    positions_all, uvs_all, indices_all = [], [], []
    base = 0
    x_stations = [-hw, -hw + 0.0014, 0.0, hw - 0.0014, hw]
    x_scales = [0.992, 1.0, 1.0, 1.0, 0.992]
    for e_idx in range(n_edges):
        p0 = np.array(poly_zy[e_idx], dtype=np.float32)
        p1 = np.array(poly_zy[(e_idx + 1) % n_edges], dtype=np.float32)
        t_vals = np.array([0.0, 0.5, 1.0], dtype=np.float32)
        p_grid = np.zeros((3, len(x_stations), 3), dtype=np.float32)
        uv_grid = np.zeros((3, len(x_stations), 2), dtype=np.float32)
        for ti, tv in enumerate(t_vals):
            zy = p0 * (1.0 - tv) + p1 * tv
            for xi, (xv, sc) in enumerate(zip(x_stations, x_scales)):
                p_grid[ti, xi] = [xv, (zy[1] - cy) * sc + cy, (zy[0] - cz) * sc + cz]
                uv_grid[ti, xi] = [(xv + hw) / max(width, 1e-6), tv]
        # Outward check against centroid
        mid_zy = 0.5 * (p0 + p1)
        out_dir = np.array([0.0, mid_zy[1] - cy, mid_zy[0] - cz], dtype=np.float32)
        eu = p_grid[0, 1] - p_grid[0, 0]
        ev = p_grid[1, 0] - p_grid[0, 0]
        flip = float(np.dot(np.cross(eu, ev), out_dir)) < 0.0
        positions_all.append(p_grid.reshape(-1, 3))
        uvs_all.append(uv_grid.reshape(-1, 2))
        stride = len(x_stations)
        tris = []
        for y in range(2):
            for x in range(stride - 1):
                i0 = base + y * stride + x
                i1 = i0 + 1
                i2 = i0 + stride
                i3 = i2 + 1
                if not flip:
                    tris.extend([i0, i1, i3, i0, i3, i2])
                else:
                    tris.extend([i0, i3, i1, i0, i2, i3])
        indices_all.append(np.array(tris, dtype=np.uint32))
        base += 3 * stride

    for x_val, out_x in ((hw, 1.0), (-hw, -1.0)):
        pts = [[x_val, (p[1] - cy) * 0.992 + cy, (p[0] - cz) * 0.992 + cz] for p in poly_zy]
        verts = np.array([[x_val, cy, cz]] + pts, dtype=np.float32)
        uvs_c = np.stack([(verts[:, 2] + 0.015) / 0.030, 0.5 - (verts[:, 1] / 0.092)], axis=-1).astype(np.float32)
        tris = []
        for i in range(n_edges):
            a = base + 1 + i
            b = base + 1 + ((i + 1) % n_edges)
            pa, pb, pc = verts[0], verts[1 + i], verts[1 + ((i + 1) % n_edges)]
            if np.cross(pb - pa, pc - pa)[0] * out_x >= 0.0:
                tris.extend([base, a, b])
            else:
                tris.extend([base, b, a])
        positions_all.append(verts)
        uvs_all.append(uvs_c)
        indices_all.append(np.array(tris, dtype=np.uint32))
        base += len(verts)

    pos = np.concatenate(positions_all, axis=0).astype(np.float32)
    uv = np.concatenate(uvs_all, axis=0).astype(np.float32)
    idx = np.concatenate(indices_all, axis=0).astype(np.uint32)
    nrm, tan = compute_weighted_normals_and_tangents(pos, uv, idx)
    return MeshData(pos, nrm, tan, uv, idx)


def forge_technics_vfd() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_technics_atlas(1024)
    disp_ar = _utility_png(0.04, 0.06, 0.08, 0.22, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.02, 0.04, 0.06, 0.24, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_technics_chassis", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_technics_gold", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 0.86),
        GlbMaterialSpec("mat_vfd_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.20, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_smoked_glass", glass_ar, glass_nm, (0.03, 0.05, 0.07, 0.24), 0.0, 0.05, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # Distinct gently arched curved-top upper bezel profile (ZY cross section extruded along X = 430 mm)
    poly_zy = [
        (-0.010, -0.046),
        (0.010, -0.046),
        (0.011, -0.038),
        (0.011, 0.024),
        (0.0102, 0.032),
        (0.0080, 0.0385),
        (0.0044, 0.0432),
        (-0.0005, 0.0456),
        (-0.0058, 0.0460),
        (-0.010, 0.0456),
    ]
    fascia = _make_extruded_zy_polygon(0.430, poly_zy)
    fascia = offset_scale_uv(remap_planar_uv_xy(fascia, -0.215, 0.215, -0.046, 0.046), 0.984, 0.476, 0.008, 0.012)

    # Central recessed 1280x256 VFD pocket (214 x 46 mm) with 0.4 mm diamond-cut specular chamfer rim
    vfd_back = _uv_slate(translate_mesh(_slim_box(0.218, 0.048, 0.0012, 0.0002), -0.018, 0.003, 0.0108))
    vfd_rim = _uv_slate(
        make_recessed_bezel_rim(0.218, 0.046, rim_w=0.0040, depth=0.0048, cx=-0.018, cy=0.003, cz=0.0122, chamfer=0.0004)
    )

    # Rear chassis (20 + 270 = 290 mm total depth)
    rear_body = _uv_slate(translate_mesh(make_beveled_box(0.424, 0.088, 0.270, 0.0018, segments=2), 0.0, -0.002, -0.144))
    foot_b = _uv_slate(rotate_mesh_x(make_lathe_solid([(-0.006, 0.0), (-0.006, 0.019), (0.006, 0.019), (0.006, 0.0)], radial_segs=48), math.pi * 0.5))
    feet = [translate_mesh(foot_b, fx, -0.049, fz) for fx in (-0.172, 0.172) for fz in (-0.040, -0.240)]
    plinth = _uv_slate(translate_mesh(make_beveled_box(0.760, 0.022, 0.500, 0.0025, segments=2), 0.0, -0.066, -0.135))
    mesh_chassis = merge_meshes([fascia, vfd_back, vfd_rim, rear_body, plinth, *feet])

    # Gold trim: subtle bottom rule, front foot rings (48-seg), JOG collar ring (56-seg)
    rule_b = _uv_gold(translate_mesh(_slim_box(0.410, 0.0014, 0.0014, 0.0002), 0.0, -0.039, 0.0114))
    jog_ring = _uv_gold(translate_mesh(make_lathe_solid([(-0.002, 0.0255), (-0.002, 0.0272), (0.0025, 0.0272), (0.0025, 0.0255)], radial_segs=56), 0.158, 0.001, 0.0124))
    ring_b = _uv_gold(rotate_mesh_x(make_lathe_solid([(-0.0016, 0.0195), (-0.0016, 0.0208), (0.0016, 0.0208), (0.0016, 0.0195)], radial_segs=48), math.pi * 0.5))
    f_rings = [translate_mesh(ring_b, fx, -0.050, -0.040) for fx in (-0.172, 0.172)]
    mesh_gold = merge_meshes([rule_b, jog_ring, *f_rings])

    # Large circular thumb-indented JOG shuttle wheel (Ø 50 mm, 60-seg + 0.4 mm crown chamfer) with off-center tactile dimple ring (48-seg)
    jog_body = _uv_slate(
        make_lathe_solid(
            [(-0.012, 0.0), (-0.012, 0.025), (0.008, 0.025), (0.0116, 0.0246), (0.012, 0.0242), (0.012, 0.018), (0.0115, 0.0)],
            radial_segs=60,
            knurl_amp=0.00035,
            knurl_r_range=(1, 2),
        )
    )
    dimple_bezel = _uv_gold(translate_mesh(make_lathe_solid([(-0.0012, 0.0038), (-0.0012, 0.0068), (0.0014, 0.0068), (0.0014, 0.0038)], radial_segs=48), 0.0, 0.012, 0.0118))
    dimple_pip = _uv_coral(translate_mesh(_slim_box(0.003, 0.003, 0.0014, 0.0002), 0.0, 0.012, 0.0120))
    mesh_jog = merge_meshes([jog_body, dimple_bezel, dimple_pip])

    # Sculpted DSP / EQ mode keys (instanced 8x)
    key_body = _uv_slate(make_chamfered_box(0.016, 0.0068, 0.0078, 0.0009, 0.0004, segments=1))
    key_jewel = _uv_jewel(translate_mesh(_slim_box(0.0046, 0.0013, 0.0012, 0.0001), 0.0, 0.0018, 0.0040))
    mesh_key = merge_meshes([key_body, key_jewel])

    mesh_vfd = make_display_quad(0.212, 0.044, 0.0)
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.220, 0.050, 0.0))

    verify_uv_and_tilt_hygiene(
        "technics-vfd",
        [
            ("mesh_chassis", mesh_chassis, False),
            ("mesh_gold_trim", mesh_gold, False),
            ("jog_body", merge_meshes([jog_body, dimple_bezel]), False),
            ("dimple_pip", dimple_pip, True),
            ("key_body", key_body, False),
            ("key_jewel", key_jewel, True),
            ("mesh_vfd_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_vfd, -0.018, 0.003, 0.0120),
        pre_tilt_glass=translate_mesh(mesh_glass, -0.018, 0.003, 0.0142),
    )

    meshes = [
        GlbMeshSpec("mesh_chassis", mesh_chassis, 0),
        GlbMeshSpec("mesh_gold_trim", mesh_gold, 1),
        GlbMeshSpec("mesh_jog_wheel_cap", mesh_jog, 0),
        GlbMeshSpec("mesh_mode_key_cap", mesh_key, 0),
        GlbMeshSpec("mesh_vfd_display", mesh_vfd, 2),
        GlbMeshSpec("mesh_vfd_glass", mesh_glass, 3),
    ]
    for ms in meshes:
        assert_ccw_outward(ms.mesh, f"technics-vfd/{ms.name}")

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Gold_Trim", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_Jog", 2, (0.158, 0.001, 0.022)),
        GlbNodeSpec("Display_VFD", 4, (-0.018, 0.003, 0.0120)),
        GlbNodeSpec("Glass_VFD_Pane", 5, (-0.018, 0.003, 0.0142)),
    ]

    # Non-overlapping DSP / EQ keys (pitch >= 32mm X, 19mm Y)
    keys = [
        ("Button_Bypass", -0.186, 0.020),
        ("Button_Surround", -0.154, 0.020),
        ("Button_Hall", -0.186, 0.001),
        ("Button_Stadium", -0.154, 0.001),
        ("Button_Jazz", -0.186, -0.018),
        ("Button_Vocal", -0.154, -0.018),
        ("Button_Flat", 0.110, 0.015),
        ("Button_Memory_1", 0.110, -0.015),
    ]
    for name, kx, ky in keys:
        nodes.append(GlbNodeSpec(name, 3, (kx, ky, 0.0140)))

    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"technics-vfd instanced tris {total_inst_tris} > 22,000")
    out_path = ROOT / "assets" / "models" / "technics-vfd.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] technics-vfd.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_technics_vfd()
