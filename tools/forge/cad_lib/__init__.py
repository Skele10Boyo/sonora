"""Sonora Native deterministic CAD & 2-texture PBR Forge library."""
from .bevel_mesh import (
    clamp_non_emissive_uv,
    make_diamond_cut_knob,
    make_recessed_bezel_rim,
    remap_glass_safe_uv,
)
from .uv_linter import RESERVED_EMISSIVE_RECTS, verify_uv_and_tilt_hygiene

__all__ = [
    "RESERVED_EMISSIVE_RECTS",
    "verify_uv_and_tilt_hygiene",
    "make_diamond_cut_knob",
    "make_recessed_bezel_rim",
    "remap_glass_safe_uv",
    "clamp_non_emissive_uv",
]
