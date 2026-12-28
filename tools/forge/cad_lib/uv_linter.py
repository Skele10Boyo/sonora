"""Automated UV emissive-band, auxiliary mip-gutter, and tilted screen/glass alignment linter."""
from __future__ import annotations

import numpy as np

from .bevel_mesh import MeshData

# pbr.wgsl reserved emissive UV patches:
#   cyan/jewel LED: u in [0.0, 0.12), v in (0.88, 0.97)
#   amber/status LED: u in [0.30, 0.44), v in (0.88, 0.97)
RESERVED_EMISSIVE_RECTS: tuple[tuple[str, float, float, float, float], ...] = (
    ("jewel_led", 0.0, 0.12, 0.88, 0.97),
    ("amber_led", 0.30, 0.44, 0.88, 0.97),
)


def _rect_intersects(
    umin: np.ndarray,
    umax: np.ndarray,
    vmin: np.ndarray,
    vmax: np.ndarray,
    ru0: float,
    ru1: float,
    rv0: float,
    rv1: float,
) -> np.ndarray:
    return (umin < ru1) & (umax > ru0) & (vmin < rv1) & (vmax > rv0)


def verify_uv_and_tilt_hygiene(
    preset_id: str,
    tagged_submeshes: list[tuple[str, MeshData, bool]],
    atlas_size: int = 1024,
    pre_tilt_screen: MeshData | None = None,
    pre_tilt_glass: MeshData | None = None,
) -> None:
    """Enforces Wave 09/10 visual-audit catches as hard build-time gates:
    1. Non-emissive sub-meshes must place 0 vertices AND 0 triangle UV AABBs inside
       pbr.wgsl's reserved emissive UV patches.
    2. Auxiliary UV swatch islands (v >= 0.87) must remain inside v in [0.89..0.96] and
       maintain >= 8 px mip-wrap clearance from u = 0/1 (and reserved zones for non-emitters).
    3. Tilted pre-rotation screen and glass quads must share exact XY local origin within 1e-5 m
       with z_glass > z_screen + 0.0005 m.
    """
    gutter = 8.0 / float(atlas_size)

    for label, mesh, is_emitter in tagged_submeshes:
        if len(mesh.uvs) == 0:
            continue
        u = mesh.uvs[:, 0]
        v = mesh.uvs[:, 1]
        if not is_emitter:
            for rname, ru0, ru1, rv0, rv1 in RESERVED_EMISSIVE_RECTS:
                # Vertex check (matching exact pbr.wgsl inequalities with strict boundaries)
                if rname == "jewel_led":
                    vert_hit = (u < ru1) & (v > rv0) & (v < rv1)
                else:
                    vert_hit = (u >= ru0) & (u < ru1) & (v > rv0) & (v < rv1)
                if np.any(vert_hit):
                    raise ValueError(
                        f"{preset_id}/{label}: {int(np.sum(vert_hit))} non-emissive vertices inside "
                        f"reserved {rname} UV patch [{ru0}..{ru1}] x [{rv0}..{rv1}]"
                    )
                # Triangle 2D UV bounding-box check catches full [0..1] faces interpolated across LED bands
                tris = mesh.indices.reshape(-1, 3)
                tu = u[tris]
                tv = v[tris]
                tri_hit = _rect_intersects(
                    tu.min(axis=1),
                    tu.max(axis=1),
                    tv.min(axis=1),
                    tv.max(axis=1),
                    ru0,
                    ru1,
                    rv0,
                    rv1,
                )
                if np.any(tri_hit):
                    raise ValueError(
                        f"{preset_id}/{label}: {int(np.sum(tri_hit))} non-emissive triangles have UV AABBs "
                        f"intersecting reserved {rname} UV patch [{ru0}..{ru1}] x [{rv0}..{rv1}]"
                    )

        # Auxiliary swatch band mip-wrap & gutter clearance check
        sw_mask = v >= 0.87
        if np.any(sw_mask):
            sw_u = u[sw_mask]
            sw_v = v[sw_mask]
            vmin = float(sw_v.min())
            vmax = float(sw_v.max())
            if vmin < 0.89 - 1e-4 or vmax > 0.96 + 1e-4:
                raise ValueError(
                    f"{preset_id}/{label}: auxiliary swatch v range [{vmin:.4f}..{vmax:.4f}] "
                    f"exceeds safe [0.8900..0.9600] band"
                )
            umin = float(sw_u.min())
            umax = float(sw_u.max())
            if umin < gutter - 1e-5 or umax > 1.0 - gutter + 1e-5:
                raise ValueError(
                    f"{preset_id}/{label}: auxiliary swatch u range [{umin:.4f}..{umax:.4f}] "
                    f"violates >= 8px ({gutter:.5f}) mip-wrap clearance"
                )
            if not is_emitter:
                for rname, ru0, ru1, _rv0, _rv1 in RESERVED_EMISSIVE_RECTS:
                    near = (sw_u > ru0 - gutter) & (sw_u < ru1 + gutter)
                    if np.any(near):
                        raise ValueError(
                            f"{preset_id}/{label}: non-emissive swatch within >= 8px ({gutter:.5f}) "
                            f"of reserved {rname} band [{ru0}..{ru1}]"
                        )

    if pre_tilt_screen is not None and pre_tilt_glass is not None:
        sp = pre_tilt_screen.positions
        gp = pre_tilt_glass.positions
        scx, scy = float(sp[:, 0].mean()), float(sp[:, 1].mean())
        gcx, gcy = float(gp[:, 0].mean()), float(gp[:, 1].mean())
        if abs(scx - gcx) > 1.0e-5 or abs(scy - gcy) > 1.0e-5:
            raise ValueError(
                f"{preset_id}: pre-tilt screen/glass XY origin mismatch "
                f"screen=({scx:.6f},{scy:.6f}) glass=({gcx:.6f},{gcy:.6f})"
            )
        sz = float(sp[:, 2].max())
        gz = float(gp[:, 2].min())
        if gz <= sz + 0.0005:
            raise ValueError(
                f"{preset_id}: pre-tilt glass z={gz:.6f} must exceed screen z={sz:.6f} + 0.0005 m"
            )
