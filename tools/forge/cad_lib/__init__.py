"""Sonora Native deterministic CAD & 2-texture PBR Forge library."""
from .uv_linter import RESERVED_EMISSIVE_RECTS, verify_uv_and_tilt_hygiene

__all__ = ["RESERVED_EMISSIVE_RECTS", "verify_uv_and_tilt_hygiene"]
