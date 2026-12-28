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


def make_beveled_knob(radius: float = 0.022, depth: float = 0.026, radial_segs: int = 36, knurl_amp: float = 0.00055) -> MeshData:
    """Builds a lathe-turned aluminum rotary knob along +Z with 3-segment front bevel and micro-knurling."""
    bevel = min(0.0014, radius * 0.14, depth * 0.25)
    # (z, r) profile from rear (-depth/2) to front center (+depth/2)
    profile = [
        (-depth * 0.5, 0.0),
        (-depth * 0.5, radius * 1.02),
        (-depth * 0.5 + 0.002, radius * 1.02),
        (-depth * 0.5 + 0.003, radius * 0.96),
        (depth * 0.5 - bevel, radius * 0.96),
        (depth * 0.5 - bevel * 0.55, radius * 0.94),
        (depth * 0.5 - bevel * 0.20, radius * 0.89),
        (depth * 0.5, radius * 0.82),
        (depth * 0.5 - 0.0005, radius * 0.30),
        (depth * 0.5 - 0.0008, 0.0),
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
