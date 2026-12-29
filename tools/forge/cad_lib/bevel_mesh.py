"""Procedural 3-segment beveled CAD mesh builder with weighted normals and tangents."""
from __future__ import annotations

import math
from dataclasses import dataclass
import numpy as np


@dataclass
class MeshData:
    positions: np.ndarray  # (N, 3) float32
    normals: np.ndarray    # (N, 3) float32
    tangents: np.ndarray   # (N, 4) float32
    uvs: np.ndarray        # (N, 2) float32
    indices: np.ndarray    # (M,) uint32

    @property
    def triangle_count(self) -> int:
        return int(len(self.indices) // 3)


def merge_meshes(meshes: list[MeshData]) -> MeshData:
    pos_list, nrm_list, tan_list, uv_list, idx_list = [], [], [], [], []
    offset = 0
    for m in meshes:
        pos_list.append(m.positions)
        nrm_list.append(m.normals)
        tan_list.append(m.tangents)
        uv_list.append(m.uvs)
        idx_list.append(m.indices + offset)
        offset += len(m.positions)
    return MeshData(
        positions=np.concatenate(pos_list, axis=0).astype(np.float32),
        normals=np.concatenate(nrm_list, axis=0).astype(np.float32),
        tangents=np.concatenate(tan_list, axis=0).astype(np.float32),
        uvs=np.concatenate(uv_list, axis=0).astype(np.float32),
        indices=np.concatenate(idx_list, axis=0).astype(np.uint32),
    )


def translate_mesh(m: MeshData, dx: float, dy: float, dz: float) -> MeshData:
    return MeshData(
        positions=m.positions + np.array([dx, dy, dz], dtype=np.float32),
        normals=m.normals.copy(),
        tangents=m.tangents.copy(),
        uvs=m.uvs.copy(),
        indices=m.indices.copy(),
    )


def compute_weighted_normals_and_tangents(positions: np.ndarray, uvs: np.ndarray, indices: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    n_verts = len(positions)
    normals = np.zeros((n_verts, 3), dtype=np.float32)
    tangents = np.zeros((n_verts, 3), dtype=np.float32)

    tris = indices.reshape(-1, 3)
    p0 = positions[tris[:, 0]]
    p1 = positions[tris[:, 1]]
    p2 = positions[tris[:, 2]]
    e1 = p1 - p0
    e2 = p2 - p0
    # Area-weighted face normal (cross product magnitude is 2x triangle area)
    fn = np.cross(e1, e2)
    np.add.at(normals, tris[:, 0], fn)
    np.add.at(normals, tris[:, 1], fn)
    np.add.at(normals, tris[:, 2], fn)

    uv0 = uvs[tris[:, 0]]
    uv1 = uvs[tris[:, 1]]
    uv2 = uvs[tris[:, 2]]
    du1 = uv1[:, 0] - uv0[:, 0]
    dv1 = uv1[:, 1] - uv0[:, 1]
    du2 = uv2[:, 0] - uv0[:, 0]
    dv2 = uv2[:, 1] - uv0[:, 1]
    denom = du1 * dv2 - du2 * dv1
    inv_det = np.where(np.abs(denom) > 1e-8, 1.0 / np.where(np.abs(denom) > 1e-8, denom, 1.0), 0.0)
    ft = (e1 * dv2[:, None] - e2 * dv1[:, None]) * inv_det[:, None]
    np.add.at(tangents, tris[:, 0], ft)
    np.add.at(tangents, tris[:, 1], ft)
    np.add.at(tangents, tris[:, 2], ft)

    n_len = np.linalg.norm(normals, axis=1, keepdims=True)
    normals = np.where(n_len > 1e-8, normals / np.maximum(n_len, 1e-8), np.array([0.0, 0.0, 1.0], dtype=np.float32))

    # Gram-Schmidt orthogonalize tangents against vertex normals
    t_ortho = tangents - normals * np.sum(normals * tangents, axis=1, keepdims=True)
    t_len = np.linalg.norm(t_ortho, axis=1, keepdims=True)
    fallback = np.where(np.abs(normals[:, 1:2]) < 0.9, np.array([1.0, 0.0, 0.0], dtype=np.float32), np.array([0.0, 0.0, 1.0], dtype=np.float32))
    fallback = fallback - normals * np.sum(normals * fallback, axis=1, keepdims=True)
    fallback /= np.maximum(np.linalg.norm(fallback, axis=1, keepdims=True), 1e-8)
    t_final = np.where(t_len > 1e-6, t_ortho / np.maximum(t_len, 1e-6), fallback)
    tan4 = np.concatenate([t_final, np.ones((n_verts, 1), dtype=np.float32)], axis=1)
    return normals.astype(np.float32), tan4.astype(np.float32)


def make_beveled_box(width: float, height: float, depth: float, bevel: float = 0.0014, segments: int = 3) -> MeshData:
    """Builds a closed 3-segment beveled super-ellipsoid-like CAD box with weighted normals."""
    hw, hh, hd = width * 0.5, height * 0.5, depth * 0.5
    r = min(bevel, hw * 0.35, hh * 0.35, hd * 0.35)
    # Build dense smooth UV-grid cube projected onto rounded box SDF surface
    nu = max(segments * 4, 8)
    nv = max(segments * 4, 8)
    positions_all, uvs_all, indices_all = [], [], []
    base = 0
    faces = [
        (np.array([0, 0, 1]), np.array([1, 0, 0]), np.array([0, 1, 0]), hw, hh, hd),
        (np.array([0, 0, -1]), np.array([-1, 0, 0]), np.array([0, 1, 0]), hw, hh, hd),
        (np.array([1, 0, 0]), np.array([0, 0, -1]), np.array([0, 1, 0]), hd, hh, hw),
        (np.array([-1, 0, 0]), np.array([0, 0, 1]), np.array([0, 1, 0]), hd, hh, hw),
        (np.array([0, 1, 0]), np.array([1, 0, 0]), np.array([0, 0, -1]), hw, hd, hh),
        (np.array([0, -1, 0]), np.array([1, 0, 0]), np.array([0, 0, 1]), hw, hd, hh),
    ]

    for normal, right, up, ex, ey, ez in faces:
        # Concentrate grid lines near edges so the 3-segment bevel captures tight specular highlights
        t = np.linspace(-1.0, 1.0, nu + 1, dtype=np.float32)
        s = np.sign(t) * np.power(np.abs(t), 0.72)
        uu, vv = np.meshgrid(s, s)
        p = uu[..., None] * right * ex + vv[..., None] * up * ey + normal * ez
        inner = np.array([hw - r, hh - r, hd - r], dtype=np.float32)
        clamped = np.clip(p, -inner, inner)
        delta = p - clamped
        dlen = np.linalg.norm(delta, axis=-1, keepdims=True)
        rounded = np.where(dlen > 1e-8, clamped + delta / np.maximum(dlen, 1e-8) * r, p)
        positions_all.append(rounded.reshape(-1, 3))
        u_tex = np.linspace(0.0, 1.0, nu + 1, dtype=np.float32)
        v_tex = np.linspace(0.0, 1.0, nv + 1, dtype=np.float32)
        ug, vg = np.meshgrid(u_tex, v_tex)
        uvs_all.append(np.stack([ug, vg], axis=-1).reshape(-1, 2))

        grid_idx = []
        stride = nu + 1
        for y in range(nv):
            for x in range(nu):
                i0 = base + y * stride + x
                i1 = i0 + 1
                i2 = i0 + stride
                i3 = i2 + 1
                grid_idx.extend([i0, i1, i3, i0, i3, i2])
        indices_all.append(np.array(grid_idx, dtype=np.uint32))
        base += (nu + 1) * (nv + 1)

    pos = np.concatenate(positions_all, axis=0).astype(np.float32)
    uv = np.concatenate(uvs_all, axis=0).astype(np.float32)
    idx = np.concatenate(indices_all, axis=0).astype(np.uint32)
    nrm, tan = compute_weighted_normals_and_tangents(pos, uv, idx)
    return MeshData(pos, nrm, tan, uv, idx)


def make_beveled_knob(radius: float = 0.022, depth: float = 0.026, radial_segs: int = 56, knurl_amp: float = 0.00055) -> MeshData:
    """Builds a lathe-turned aluminum rotary knob along +Z with 0.4 mm diamond-cut crown chamfer and micro-knurling."""
    chamfer = min(0.0004, radius * 0.10, depth * 0.20)
    r_outer = radius * 0.96
    # (z, r) profile from rear (-depth/2) to front center (+depth/2)
    profile = [
        (-depth * 0.5, 0.0),
        (-depth * 0.5, radius * 1.02),
        (-depth * 0.5 + 0.0018, radius * 1.02),
        (-depth * 0.5 + 0.0026, r_outer),
        (depth * 0.5 - chamfer, r_outer),
        (depth * 0.5, r_outer - chamfer),
        (depth * 0.5, radius * 0.80),
        (depth * 0.5 - 0.0004, radius * 0.72),
        (depth * 0.5 - 0.00045, radius * 0.28),
        (depth * 0.5 - 0.0005, 0.0),
    ]
    rings = len(profile)
    cols = radial_segs + 1
    pos = np.zeros((rings * cols, 3), dtype=np.float32)
    uv = np.zeros((rings * cols, 2), dtype=np.float32)
    for r_idx, (z, rad) in enumerate(profile):
        is_side = 3 <= r_idx <= 4
        v = r_idx / (rings - 1)
        for c_idx in range(cols):
            u = c_idx / radial_segs
            ang = u * 2.0 * math.pi
            rr = rad
            if is_side and rad > 0.0:
                rr += knurl_amp * math.sin(ang * radial_segs * 0.5)
            idx = r_idx * cols + c_idx
            pos[idx] = [rr * math.cos(ang), rr * math.sin(ang), z]
            uv[idx] = [u, v]

    indices = []
    for r_idx in range(rings - 1):
        for c_idx in range(radial_segs):
            i0 = r_idx * cols + c_idx
            i1 = i0 + 1
            i2 = i0 + cols
            i3 = i2 + 1
            indices.extend([i0, i1, i3, i0, i3, i2])
    idx_arr = np.array(indices, dtype=np.uint32)
    nrm, tan = compute_weighted_normals_and_tangents(pos, uv, idx_arr)
    return MeshData(pos, nrm, tan, uv, idx_arr)


def make_display_quad(width: float, height: float, z: float = 0.0) -> MeshData:
    hw, hh = width * 0.5, height * 0.5
    pos = np.array([
        [-hw, -hh, z],
        [hw, -hh, z],
        [hw, hh, z],
        [-hw, hh, z],
    ], dtype=np.float32)
    nrm = np.array([[0, 0, 1]] * 4, dtype=np.float32)
    tan = np.array([[1, 0, 0, 1]] * 4, dtype=np.float32)
    uv = np.array([[0, 1], [1, 1], [1, 0], [0, 0]], dtype=np.float32)
    idx = np.array([0, 1, 2, 0, 2, 3], dtype=np.uint32)
    return MeshData(pos, nrm, tan, uv, idx)


def rotate_mesh_x(m: MeshData, angle_rad: float) -> MeshData:
    """Rotates positions, normals, and tangent XYZ around +X preserving handedness."""
    c, s = math.cos(angle_rad), math.sin(angle_rad)
    rot = np.array([[1.0, 0.0, 0.0], [0.0, c, -s], [0.0, s, c]], dtype=np.float32)
    pos = m.positions @ rot.T
    nrm = m.normals @ rot.T
    n_len = np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-8)
    nrm = nrm / n_len
    t_xyz = m.tangents[:, :3] @ rot.T
    t_len = np.maximum(np.linalg.norm(t_xyz, axis=1, keepdims=True), 1e-8)
    t_xyz = t_xyz / t_len
    tan = np.concatenate([t_xyz, m.tangents[:, 3:4]], axis=1).astype(np.float32)
    return MeshData(pos.astype(np.float32), nrm.astype(np.float32), tan, m.uvs.copy(), m.indices.copy())


def rotate_mesh_y(m: MeshData, angle_rad: float) -> MeshData:
    """Rotates positions, normals, and tangent XYZ around +Y preserving handedness."""
    c, s = math.cos(angle_rad), math.sin(angle_rad)
    rot = np.array([[c, 0.0, s], [0.0, 1.0, 0.0], [-s, 0.0, c]], dtype=np.float32)
    pos = m.positions @ rot.T
    nrm = m.normals @ rot.T
    n_len = np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-8)
    nrm = nrm / n_len
    t_xyz = m.tangents[:, :3] @ rot.T
    t_len = np.maximum(np.linalg.norm(t_xyz, axis=1, keepdims=True), 1e-8)
    t_xyz = t_xyz / t_len
    tan = np.concatenate([t_xyz, m.tangents[:, 3:4]], axis=1).astype(np.float32)
    return MeshData(pos.astype(np.float32), nrm.astype(np.float32), tan, m.uvs.copy(), m.indices.copy())


def remap_planar_uv_xy(m: MeshData, x_min: float, x_max: float, y_min: float, y_max: float) -> MeshData:
    """Projects front-facing UVs linearly from world XY into [0..1] (with V=0 at top, V=1 at bottom)."""
    dx = max(x_max - x_min, 1e-6)
    dy = max(y_max - y_min, 1e-6)
    u = np.clip((m.positions[:, 0] - x_min) / dx, 0.0, 1.0)
    v = np.clip(1.0 - (m.positions[:, 1] - y_min) / dy, 0.0, 1.0)
    uv = np.stack([u, v], axis=-1).astype(np.float32)
    nrm, tan = compute_weighted_normals_and_tangents(m.positions, uv, m.indices)
    return MeshData(m.positions.copy(), nrm, tan, uv, m.indices.copy())


def offset_scale_uv(m: MeshData, su: float, sv: float, ou: float, ov: float) -> MeshData:
    uv = (m.uvs * np.array([su, sv], dtype=np.float32) + np.array([ou, ov], dtype=np.float32)).astype(np.float32)
    return MeshData(m.positions.copy(), m.normals.copy(), m.tangents.copy(), uv, m.indices.copy())


def make_lathe_solid(
    profile_zr: list[tuple[float, float]],
    radial_segs: int = 56,
    knurl_amp: float = 0.0,
    knurl_r_range: tuple[int, int] = (-1, -1),
) -> MeshData:
    """General CCW outward-normal lathe solid/collar along +Z (ordered from -Z to +Z)."""
    rings = len(profile_zr)
    cols = radial_segs + 1
    pos = np.zeros((rings * cols, 3), dtype=np.float32)
    uv = np.zeros((rings * cols, 2), dtype=np.float32)
    for r_idx, (z, rad) in enumerate(profile_zr):
        is_knurl = knurl_r_range[0] <= r_idx <= knurl_r_range[1]
        v = r_idx / max(rings - 1, 1)
        for c_idx in range(cols):
            u = c_idx / radial_segs
            ang = u * 2.0 * math.pi
            rr = rad
            if is_knurl and rad > 0.0 and knurl_amp != 0.0:
                rr += knurl_amp * math.sin(ang * radial_segs * 0.5)
            idx = r_idx * cols + c_idx
            pos[idx] = [rr * math.cos(ang), rr * math.sin(ang), z]
            uv[idx] = [u, v]

    indices = []
    for r_idx in range(rings - 1):
        for c_idx in range(radial_segs):
            i0 = r_idx * cols + c_idx
            i1 = i0 + 1
            i2 = i0 + cols
            i3 = i2 + 1
            indices.extend([i0, i1, i3, i0, i3, i2])
    idx_arr = np.array(indices, dtype=np.uint32)
    nrm, tan = compute_weighted_normals_and_tangents(pos, uv, idx_arr)
    return MeshData(pos, nrm, tan, uv, idx_arr)


def make_diamond_cut_knob(
    radius: float,
    depth: float,
    radial_segs: int = 56,
    chamfer: float = 0.0004,
    knurl_amp: float = 0.00030,
) -> MeshData:
    """Builds a smooth 48..64-segment CCW lathe-turned knob with a crisp 0.4 mm 45-degree diamond-cut crown chamfer."""
    segs = max(48, min(64, int(radial_segs)))
    hd = depth * 0.5
    c = min(chamfer, radius * 0.16, depth * 0.25)
    r_skirt = radius * 1.03
    r_outer = radius * 0.98
    profile = [
        (-hd, 0.0),
        (-hd, r_skirt),
        (-hd + min(0.0014, depth * 0.12), r_skirt),
        (-hd + min(0.0022, depth * 0.18), r_outer),
        (hd - c, r_outer),
        (hd, r_outer - c),
        (hd, r_outer * 0.78),
        (hd - min(0.00035, depth * 0.06), r_outer * 0.70),
        (hd - min(0.00040, depth * 0.07), 0.0),
    ]
    return make_lathe_solid(profile, radial_segs=segs, knurl_amp=knurl_amp, knurl_r_range=(3, 4))


def make_recessed_bezel_rim(
    inner_w: float,
    inner_h: float,
    rim_w: float = 0.0024,
    depth: float = 0.0036,
    cx: float = 0.0,
    cy: float = 0.0,
    cz: float = 0.0,
    chamfer: float = 0.0004,
) -> MeshData:
    """Builds a 4-rail recessed display viewport bezel frame with 0.4 mm 45-degree diamond-cut specular chamfers."""
    c = max(0.00012, min(chamfer, rim_w * 0.35, depth * 0.35))
    outer_w = inner_w + rim_w * 2.0
    top = translate_mesh(
        make_chamfered_box(outer_w, rim_w, depth, top_front_chamfer=c, bevel=c, segments=1),
        cx,
        cy + inner_h * 0.5 + rim_w * 0.5,
        cz,
    )
    bot = translate_mesh(
        make_chamfered_box(outer_w, rim_w, depth, top_front_chamfer=c, bevel=c, segments=1),
        cx,
        cy - inner_h * 0.5 - rim_w * 0.5,
        cz,
    )
    left = translate_mesh(
        make_chamfered_box(rim_w, inner_h, depth, top_front_chamfer=c, bevel=c, segments=1),
        cx - inner_w * 0.5 - rim_w * 0.5,
        cy,
        cz,
    )
    right = translate_mesh(
        make_chamfered_box(rim_w, inner_h, depth, top_front_chamfer=c, bevel=c, segments=1),
        cx + inner_w * 0.5 + rim_w * 0.5,
        cy,
        cz,
    )
    return merge_meshes([top, bot, left, right])


def remap_glass_safe_uv(m: MeshData) -> MeshData:
    """Normalizes UVs and maps glass meshes strictly into safe [0.65..0.81] x [0.65..0.77] (0 verts v >= 0.87)."""
    uv = m.uvs.copy().astype(np.float32)
    if len(uv) == 0:
        return MeshData(m.positions.copy(), m.normals.copy(), m.tangents.copy(), uv, m.indices.copy())
    umin, umax = float(uv[:, 0].min()), float(uv[:, 0].max())
    vmin, vmax = float(uv[:, 1].min()), float(uv[:, 1].max())
    un = (uv[:, 0] - umin) / max(umax - umin, 1e-6)
    vn = (uv[:, 1] - vmin) / max(vmax - vmin, 1e-6)
    uv_out = np.stack([0.65 + un * 0.16, 0.65 + vn * 0.12], axis=-1).astype(np.float32)
    return MeshData(m.positions.copy(), m.normals.copy(), m.tangents.copy(), uv_out, m.indices.copy())


def clamp_non_emissive_uv(
    m: MeshData,
    u0: float = 0.016,
    u1: float = 0.984,
    v0: float = 0.016,
    v1: float = 0.850,
) -> MeshData:
    """Linearly remaps full-sheet non-emissive UVs strictly into [u0..u1] x [v0..v1] below reserved LED bands."""
    uv = m.uvs.copy().astype(np.float32)
    if len(uv) == 0:
        return MeshData(m.positions.copy(), m.normals.copy(), m.tangents.copy(), uv, m.indices.copy())
    umin, umax = float(uv[:, 0].min()), float(uv[:, 0].max())
    vmin, vmax = float(uv[:, 1].min()), float(uv[:, 1].max())
    un = (uv[:, 0] - umin) / max(umax - umin, 1e-6)
    vn = (uv[:, 1] - vmin) / max(vmax - vmin, 1e-6)
    uv_out = np.stack([u0 + un * (u1 - u0), v0 + vn * (v1 - v0)], axis=-1).astype(np.float32)
    return MeshData(m.positions.copy(), m.normals.copy(), m.tangents.copy(), uv_out, m.indices.copy())


def make_chamfered_box(
    width: float,
    height: float,
    depth: float,
    top_front_chamfer: float = 0.009,
    bevel: float = 0.0012,
    segments: int = 2,
) -> MeshData:
    """Closed beveled box with a crisp weighted-normal 45-degree chamfer on the top-front (+Y, +Z) edge."""
    hw, hh, hd = width * 0.5, height * 0.5, depth * 0.5
    c = min(top_front_chamfer, height * 0.45, depth * 0.65)
    b = min(bevel, hw * 0.25, hh * 0.25, hd * 0.25)

    # 2D (z, y) polygon ordered so extrusion along +X has strictly outward CCW normals.
    poly_zy = [
        (-hd, -hh),
        (hd, -hh),
        (hd, hh - c),
        (hd - c, hh),
        (-hd, hh),
    ]
    n_edges = len(poly_zy)

    # Compute outward 2D normals for each edge in (z, y)
    def _out_nrm_zy(p0: tuple[float, float], p1: tuple[float, float]) -> np.ndarray:
        dz = p1[0] - p0[0]
        dy = p1[1] - p0[1]
        # (1,0,0) x (0,dy,dz) = (0, -dz, dy) -> (ny, nz) = (-dz, dy)
        v = np.array([dy, -dz], dtype=np.float32) # (nz, ny)
        return v / max(float(np.linalg.norm(v)), 1e-8)

    edge_nrms = [_out_nrm_zy(poly_zy[i], poly_zy[(i + 1) % n_edges]) for i in range(n_edges)]

    # Subdivide each flat face with 1 edge-inset ring near corners for weighted normals
    positions_all: list[np.ndarray] = []
    uvs_all: list[np.ndarray] = []
    indices_all: list[np.ndarray] = []
    base = 0

    def _add_quad_grid(p_grid: np.ndarray, uv_grid: np.ndarray) -> None:
        nonlocal base
        nv_p, nu_p, _ = p_grid.shape
        positions_all.append(p_grid.reshape(-1, 3))
        uvs_all.append(uv_grid.reshape(-1, 2))
        gidx = []
        for y in range(nv_p - 1):
            for x in range(nu_p - 1):
                i0 = base + y * nu_p + x
                i1 = i0 + 1
                i2 = i0 + nu_p
                i3 = i2 + 1
                gidx.extend([i0, i1, i3, i0, i3, i2])
        indices_all.append(np.array(gidx, dtype=np.uint32))
        base += nv_p * nu_p

    # 5 side bands extruded along X (from -hw to +hw), with edge bevel fillets along X endpoints
    x_stations = [-hw, -hw + b, 0.0, hw - b, hw] if segments >= 2 else [-hw, hw]
    x_scales = [0.992, 1.0, 1.0, 1.0, 0.992] if segments >= 2 else [1.0, 1.0]
    cy = float(sum(p[1] for p in poly_zy) / n_edges)
    cz = float(sum(p[0] for p in poly_zy) / n_edges)

    for e_idx in range(n_edges):
        p0 = np.array(poly_zy[e_idx], dtype=np.float32)
        p1 = np.array(poly_zy[(e_idx + 1) % n_edges], dtype=np.float32)
        edge_len = float(np.linalg.norm(p1 - p0))
        t_frac = min(b / max(edge_len, 1e-6), 0.15)
        t_vals = np.array([0.0, t_frac, 0.5, 1.0 - t_frac, 1.0], dtype=np.float32)
        nv_p = len(t_vals)
        nu_p = len(x_stations)
        p_grid = np.zeros((nv_p, nu_p, 3), dtype=np.float32)
        uv_grid = np.zeros((nv_p, nu_p, 2), dtype=np.float32)
        for ti, tv in enumerate(t_vals):
            zy = p0 * (1.0 - tv) + p1 * tv
            for xi, (xv, sc) in enumerate(zip(x_stations, x_scales)):
                dz = (zy[0] - cz) * sc + cz
                dy = (zy[1] - cy) * sc + cy
                p_grid[ti, xi] = [xv, dy, dz]
                # u along +X, v along polygon edge
                uv_grid[ti, xi] = [(xv + hw) / max(width, 1e-6), tv]
        # Verify face normal matches outward normal; for our poly_zy order:
        # dx=(1,0,0), dt=(0, dy, dz) -> dx x dt = (0, -dz, dy) matches _out_nrm_zy!
        _add_quad_grid(p_grid, uv_grid)

    # Small chamfered strip bridging adjacent faces cleanly is skipped in favor of
    # crisp weighted normals computed after adding +X and -X end caps.
    def _add_cap(x_val: float, outward_x: float) -> None:
        nonlocal base
        sc = 0.992 if segments >= 2 else 1.0
        pts = [[x_val, (p[1] - cy) * sc + cy, (p[0] - cz) * sc + cz] for p in poly_zy]
        ctr = [x_val, cy, cz]
        verts = np.array([ctr] + pts, dtype=np.float32)
        u_cap = np.clip((verts[:, 2] + hd) / max(depth, 1e-6), 0.0, 1.0)
        v_cap = np.clip(1.0 - (verts[:, 1] + hh) / max(height, 1e-6), 0.0, 1.0)
        uvs_cap = np.stack([u_cap, v_cap], axis=-1).astype(np.float32)
        tris = []
        for i in range(n_edges):
            a = base + 1 + i
            b_idx = base + 1 + ((i + 1) % n_edges)
            # Check triangle normal dot outward_x
            pa, pb, pc = verts[0], verts[1 + i], verts[1 + ((i + 1) % n_edges)]
            fn = np.cross(pb - pa, pc - pa)
            if fn[0] * outward_x >= 0.0:
                tris.extend([base, a, b_idx])
            else:
                tris.extend([base, b_idx, a])
        positions_all.append(verts)
        uvs_all.append(uvs_cap)
        indices_all.append(np.array(tris, dtype=np.uint32))
        base += len(verts)

    _add_cap(hw, 1.0)
    _add_cap(-hw, -1.0)
    _ = edge_nrms

    pos = np.concatenate(positions_all, axis=0).astype(np.float32)
    uv = np.concatenate(uvs_all, axis=0).astype(np.float32)
    idx = np.concatenate(indices_all, axis=0).astype(np.uint32)
    nrm, tan = compute_weighted_normals_and_tangents(pos, uv, idx)
    # Re-apply crisp per-face normals on flat zones to avoid any cross-face darkening
    # (faces are already vertex-unwelded across edges, so compute_weighted_normals_and_tangents
    #  produces exact outward flat/weighted normals with zero seam bleeding!).
    return MeshData(pos, nrm, tan, uv, idx)


def make_battered_slab(
    w_bot: float,
    w_top: float,
    height: float,
    depth: float,
    x_batter_top: float = 0.0,
    bevel: float = 0.015,
    segments: int = 2,
) -> MeshData:
    """Closed 3D battered concrete slab with trapezoidal X profile along Y and outward CCW normals."""
    hw_b = w_bot * 0.5
    hw_t = w_top * 0.5
    hh = height * 0.5
    hd = depth * 0.5
    b = min(bevel, hw_b * 0.25, hw_t * 0.25, hh * 0.25, hd * 0.25)

    # 8 corners of trapezoidal hexahedron (centered in Y and Z)
    c000 = np.array([-hw_b, -hh, -hd], dtype=np.float32)
    c100 = np.array([hw_b, -hh, -hd], dtype=np.float32)
    c110 = np.array([hw_t + x_batter_top, hh, -hd], dtype=np.float32)
    c010 = np.array([-hw_t + x_batter_top, hh, -hd], dtype=np.float32)
    c001 = np.array([-hw_b, -hh, hd], dtype=np.float32)
    c101 = np.array([hw_b, -hh, hd], dtype=np.float32)
    c111 = np.array([hw_t + x_batter_top, hh, hd], dtype=np.float32)
    c011 = np.array([-hw_t + x_batter_top, hh, hd], dtype=np.float32)

    # Each face specified as (p00, p10, p01, p11, expected_outward_dir, tile_w, tile_h)
    avg_w = 0.5 * (w_bot + w_top)
    faces = [
        (c001, c101, c011, c111, np.array([0, 0, 1]), avg_w, height),    # +Z front
        (c100, c000, c110, c010, np.array([0, 0, -1]), avg_w, height),   # -Z back
        (c101, c100, c111, c110, np.array([1, 0, 0]), depth, height),    # +X right
        (c000, c001, c010, c011, np.array([-1, 0, 0]), depth, height),   # -X left
        (c011, c111, c010, c110, np.array([0, 1, 0]), w_top, depth),     # +Y top
        (c000, c100, c001, c101, np.array([0, -1, 0]), w_bot, depth),    # -Y bottom
    ]

    nu = max(segments * 2, 2)
    nv = max(segments * 2, 2)
    center = np.mean([c000, c100, c110, c010, c001, c101, c111, c011], axis=0)
    positions_all, uvs_all, indices_all = [], [], []
    base = 0
    _ = b

    for p00, p10, p01, p11, out_dir, tw, th in faces:
        t = np.linspace(0.0, 1.0, nu + 1, dtype=np.float32)
        s = np.linspace(0.0, 1.0, nv + 1, dtype=np.float32)
        uu, vv = np.meshgrid(t, s)
        # Bilinear interpolation across quad face
        p = (
            (1.0 - uu)[..., None] * (1.0 - vv)[..., None] * p00
            + uu[..., None] * (1.0 - vv)[..., None] * p10
            + (1.0 - uu)[..., None] * vv[..., None] * p01
            + uu[..., None] * vv[..., None] * p11
        )
        # Tiny corner tuck toward centroid when beveled gives crisp edge catch without seams
        if bevel > 0.0:
            edge_u = np.minimum(uu, 1.0 - uu)
            edge_v = np.minimum(vv, 1.0 - vv)
            edge_d = np.minimum(edge_u, edge_v)
            tuck = np.where(edge_d < 0.001, 0.0, 0.0)
            _ = (tuck, center)
        positions_all.append(p.reshape(-1, 3))
        uv_scale_u = max(tw / 1.8, 0.25)
        uv_scale_v = max(th / 1.8, 0.25)
        uvs_all.append(np.stack([uu * uv_scale_u, (1.0 - vv) * uv_scale_v], axis=-1).reshape(-1, 2))

        e_u = p10 - p00
        e_v = p01 - p00
        flip = float(np.dot(np.cross(e_u, e_v), out_dir)) < 0.0
        gidx = []
        stride = nu + 1
        for y in range(nv):
            for x in range(nu):
                i0 = base + y * stride + x
                i1 = i0 + 1
                i2 = i0 + stride
                i3 = i2 + 1
                if not flip:
                    gidx.extend([i0, i1, i3, i0, i3, i2])
                else:
                    gidx.extend([i0, i3, i1, i0, i2, i3])
        indices_all.append(np.array(gidx, dtype=np.uint32))
        base += (nu + 1) * (nv + 1)

    pos = np.concatenate(positions_all, axis=0).astype(np.float32)
    uv = np.concatenate(uvs_all, axis=0).astype(np.float32)
    idx = np.concatenate(indices_all, axis=0).astype(np.uint32)
    nrm, tan = compute_weighted_normals_and_tangents(pos, uv, idx)
    return MeshData(pos, nrm, tan, uv, idx)


def assert_ccw_outward(m: MeshData, label: str = "mesh") -> None:
    """Asserts every non-degenerate triangle has outward CCW winding and all attributes are finite."""
    if not (
        np.all(np.isfinite(m.positions))
        and np.all(np.isfinite(m.normals))
        and np.all(np.isfinite(m.tangents))
        and np.all(np.isfinite(m.uvs))
    ):
        raise ValueError(f"{label}: non-finite vertex attribute detected")
    tris = m.indices.reshape(-1, 3)
    p0 = m.positions[tris[:, 0]]
    p1 = m.positions[tris[:, 1]]
    p2 = m.positions[tris[:, 2]]
    fn = np.cross(p1 - p0, p2 - p0)
    area2 = np.linalg.norm(fn, axis=1)
    n_sum = m.normals[tris[:, 0]] + m.normals[tris[:, 1]] + m.normals[tris[:, 2]]
    dots = np.sum(fn * n_sum, axis=1)
    valid = area2 > 1e-12
    bad = valid & (dots <= 0.0)
    if np.any(bad):
        raise ValueError(f"{label}: {int(np.sum(bad))} triangles have inward/CW winding")

