"""Deterministic Radiance HDR studio softbox and 2-texture packed PBR baker."""
from __future__ import annotations

import io
import math
from pathlib import Path
import numpy as np
from PIL import Image


def _hash2d(ix: np.ndarray, iy: np.ndarray, seed: int) -> np.ndarray:
    n = (ix.astype(np.int64) * 374761393 + iy.astype(np.int64) * 668265263 + seed * 1442695041) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    n = n ^ (n >> 16)
    return (n.astype(np.float32) / 4294967295.0)


def _value_noise(u: np.ndarray, v: np.ndarray, freq_u: int, freq_v: int, seed: int) -> np.ndarray:
    x = u * freq_u
    y = v * freq_v
    ix = np.floor(x).astype(np.int32)
    iy = np.floor(y).astype(np.int32)
    fx = x - ix
    fy = y - iy
    sx = fx * fx * (3.0 - 2.0 * fx)
    sy = fy * fy * (3.0 - 2.0 * fy)
    ix0 = ix % freq_u
    iy0 = iy % freq_v
    ix1 = (ix0 + 1) % freq_u
    iy1 = (iy0 + 1) % freq_v
    v00 = _hash2d(ix0, iy0, seed)
    v10 = _hash2d(ix1, iy0, seed)
    v01 = _hash2d(ix0, iy1, seed)
    v11 = _hash2d(ix1, iy1, seed)
    a = v00 + (v10 - v00) * sx
    b = v01 + (v11 - v01) * sx
    return a + (b - a) * sy


def _height_to_normal_rg(height: np.ndarray, strength: float) -> tuple[np.ndarray, np.ndarray]:
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * strength
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * strength
    nx = -dx
    ny = -dy
    nz = np.ones_like(height)
    inv_len = 1.0 / np.sqrt(np.maximum(nx * nx + ny * ny + nz * nz, 1e-8))
    return (nx * inv_len * 0.5 + 0.5), (ny * inv_len * 0.5 + 0.5)


def _pack_rgba8(r: np.ndarray, g: np.ndarray, b: np.ndarray, a: np.ndarray) -> np.ndarray:
    out = np.stack([r, g, b, a], axis=-1)
    return np.clip(out * 255.0 + 0.5, 0.0, 255.0).astype(np.uint8)


def _encode_png_bytes(arr: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(arr, mode="RGBA").save(buf, format="PNG", compress_level=6)
    return buf.getvalue()


def bake_studio_softbox_hdr(out_path: Path, width: int = 1024, height: int = 512) -> int:
    """Writes a linear Radiance RGBE studio softbox equirectangular HDR environment."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    u = (np.arange(width, dtype=np.float32) + 0.5) / width
    v = (np.arange(height, dtype=np.float32) + 0.5) / height
    uu, vv = np.meshgrid(u, v)

    theta = vv * math.pi  # 0 zenith, pi nadir
    phi = uu * 2.0 * math.pi - math.pi
    dx = np.sin(theta) * np.sin(phi)
    dy = np.cos(theta)
    dz = np.sin(theta) * np.cos(phi)

    # Dark anodized cyclorama base with subtle horizon gradient
    rgb = np.zeros((height, width, 3), dtype=np.float32)
    horizon = np.exp(-np.abs(dy) * 5.0)
    rgb[..., 0] = 0.045 + 0.08 * horizon
    rgb[..., 1] = 0.050 + 0.09 * horizon
    rgb[..., 2] = 0.062 + 0.11 * horizon

    # Overhead rectangular studio softbox
    top_box = np.clip((dy - 0.52) / 0.16, 0.0, 1.0)
    top_box *= np.exp(-(dx * dx) / 0.34 - (dz * dz) / 0.42)
    rgb += top_box[..., None] * np.array([6.5, 6.2, 5.9], dtype=np.float32)

    # Warm right key strip light
    key_dir = np.array([0.74, 0.36, 0.56], dtype=np.float32)
    key_dir /= np.linalg.norm(key_dir)
    key_dot = np.clip(dx * key_dir[0] + dy * key_dir[1] + dz * key_dir[2], 0.0, 1.0)
    key = np.power(key_dot, 14.0) * 5.2 + np.power(key_dot, 96.0) * 14.0
    rgb += key[..., None] * np.array([1.08, 0.96, 0.84], dtype=np.float32)

    # Cool left rim strip light
    rim_dir = np.array([-0.82, 0.24, -0.52], dtype=np.float32)
    rim_dir /= np.linalg.norm(rim_dir)
    rim_dot = np.clip(dx * rim_dir[0] + dy * rim_dir[1] + dz * rim_dir[2], 0.0, 1.0)
    rim = np.power(rim_dot, 18.0) * 3.8 + np.power(rim_dot, 72.0) * 7.5
    rgb += rim[..., None] * np.array([0.62, 0.86, 1.15], dtype=np.float32)

    # Front brushed-faceplate highlight bar
    front_bar = np.exp(-((dy - 0.18) ** 2) / 0.012) * np.clip(dz, 0.0, 1.0) ** 4.0
    rgb += front_bar[..., None] * np.array([2.2, 2.3, 2.5], dtype=np.float32)

    # Subtle floor bounce
    floor = np.clip(-dy, 0.0, 1.0)
    rgb = rgb * (1.0 - 0.65 * floor[..., None]) + floor[..., None] * np.array([0.025, 0.028, 0.032], dtype=np.float32)

    # Encode uncompressed Radiance RGBE
    max_c = np.max(rgb, axis=-1)
    rgbe = np.zeros((height, width, 4), dtype=np.uint8)
    nz = max_c > 1e-32
    mant, exp = np.frexp(np.where(nz, max_c, 1.0))
    scale = mant * 256.0 / np.where(nz, max_c, 1.0)
    rgbe[..., 0] = np.where(nz, np.clip(rgb[..., 0] * scale, 0, 255), 0).astype(np.uint8)
    rgbe[..., 1] = np.where(nz, np.clip(rgb[..., 1] * scale, 0, 255), 0).astype(np.uint8)
    rgbe[..., 2] = np.where(nz, np.clip(rgb[..., 2] * scale, 0, 255), 0).astype(np.uint8)
    rgbe[..., 3] = np.where(nz, np.clip(exp + 128, 0, 255), 0).astype(np.uint8)

    header = f"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y {height} +X {width}\n".encode("ascii")
    payload = header + rgbe.tobytes()
    out_path.write_bytes(payload)
    return len(payload)


def bake_material_set(name: str, size: int = 512) -> tuple[bytes, bytes]:
    """Bakes a deterministic 2-texture channel-packed PBR pair:
    - albedo_rough.png: RGB BaseColor (sRGB), A Roughness (linear)
    - normal_metal_ao.png: RG Normal XY (linear), B Metallic (linear), A Baked Cavity AO (linear)
    """
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    # Subtle shared cavity border AO so recessed edges look grounded without runtime GTAO
    edge = np.minimum(np.minimum(uu, 1.0 - uu), np.minimum(vv, 1.0 - vv))
    cavity = np.clip(edge / 0.08, 0.0, 1.0)
    base_ao = 0.86 + 0.14 * (cavity * cavity * (3.0 - 2.0 * cavity))

    if name == "champagne_es_aluminum":
        # Fine horizontal brushed champagne gold anodized ES aluminum
        streak = 0.55 * _value_noise(uu, vv, 8, 256, 11) + 0.45 * _value_noise(uu, vv, 24, 512 if size >= 512 else 256, 17)
        micro = _value_noise(uu, vv, 64, 64, 23)
        h = streak * 0.8 + micro * 0.2
        r = 0.78 + (streak - 0.5) * 0.08
        g = 0.71 + (streak - 0.5) * 0.07
        b = 0.56 + (streak - 0.5) * 0.06
        rough = np.clip(0.24 + (streak - 0.5) * 0.10, 0.14, 0.38)
        metal = np.full_like(uu, 0.96)
        ao = base_ao * (0.94 + 0.06 * micro)
        nx, ny = _height_to_normal_rg(h, 1.35)
    elif name == "satin_black_hairline_aluminum":
        streak = 0.6 * _value_noise(uu, vv, 10, 256, 31) + 0.4 * _value_noise(uu, vv, 32, 256, 37)
        micro = _value_noise(uu, vv, 64, 64, 41)
        h = streak * 0.85 + micro * 0.15
        base = 0.12 + (streak - 0.5) * 0.035
        r, g, b = base, base * 1.02, base * 1.07
        rough = np.clip(0.30 + (streak - 0.5) * 0.12, 0.18, 0.44)
        metal = np.full_like(uu, 0.92)
        ao = base_ao * (0.92 + 0.08 * micro)
        nx, ny = _height_to_normal_rg(h, 1.65)
    elif name == "honduras_rosewood":
        warp = _value_noise(uu, vv, 6, 4, 53) * 0.18 + _value_noise(uu, vv, 12, 8, 59) * 0.06
        rings = 0.5 + 0.5 * np.sin((vv * 16.0 + warp * 9.0 + uu * 1.5) * 2.0 * math.pi)
        pores = _value_noise(uu, vv, 128, 16, 61)
        grain = np.power(rings, 0.72) * 0.78 + pores * 0.22
        r = 0.22 + 0.26 * grain
        g = 0.09 + 0.11 * grain
        b = 0.045 + 0.045 * grain
        rough = np.clip(0.18 + 0.14 * (1.0 - pores), 0.12, 0.36)
        metal = np.full_like(uu, 0.0)
        ao = base_ao * (0.85 + 0.15 * pores)
        nx, ny = _height_to_normal_rg(grain * 0.6 + pores * 0.4, 2.2)
    elif name == "dark_nextel_enamel":
        pebble = 0.55 * _value_noise(uu, vv, 128, 128, 71) + 0.45 * _value_noise(uu, vv, 64, 64, 73)
        base = 0.085 + (pebble - 0.5) * 0.025
        r, g, b = base, base * 1.03, base * 1.08
        rough = np.clip(0.66 + (pebble - 0.5) * 0.14, 0.52, 0.80)
        metal = np.full_like(uu, 0.06)
        ao = base_ao * (0.90 + 0.10 * pebble)
        nx, ny = _height_to_normal_rg(pebble, 2.4)
    elif name == "board_formed_concrete":
        plank = (np.sin(vv * 8.0 * 2.0 * math.pi) > 0.96).astype(np.float32)
        fbm = 0.55 * _value_noise(uu, vv, 16, 16, 83) + 0.30 * _value_noise(uu, vv, 48, 48, 89) + 0.15 * _value_noise(uu, vv, 128, 128, 97)
        h = fbm * 0.8 - plank * 0.4
        base = 0.24 + (fbm - 0.5) * 0.11 - plank * 0.08
        r, g, b = base * 0.99, base, base * 1.02
        rough = np.clip(0.84 + (fbm - 0.5) * 0.12, 0.70, 0.96)
        metal = np.full_like(uu, 0.0)
        ao = base_ao * (0.82 + 0.18 * fbm) * (1.0 - 0.35 * plank)
        nx, ny = _height_to_normal_rg(h, 3.0)
    elif name == "woven_fr4_pcb":
        weave = (0.5 + 0.5 * np.sin(uu * 64.0 * 2.0 * math.pi)) * (0.5 + 0.5 * np.sin(vv * 64.0 * 2.0 * math.pi))
        trace = ((np.abs(((uu * 16.0) % 1.0) - 0.5) < 0.06) | (np.abs(((vv * 16.0) % 1.0) - 0.5) < 0.05)).astype(np.float32)
        h = weave * 0.4 + trace * 0.35
        r = 0.03 + 0.06 * weave + 0.16 * trace * 0.4
        g = 0.20 + 0.10 * weave + 0.26 * trace * 0.4
        b = 0.10 + 0.05 * weave + 0.06 * trace * 0.4
        rough = np.clip(0.46 - 0.16 * trace + 0.08 * weave, 0.24, 0.62)
        metal = np.clip(trace * 0.55, 0.0, 0.65)
        ao = base_ao * (0.90 + 0.10 * weave)
        nx, ny = _height_to_normal_rg(h, 2.2)
    else:
        raise ValueError(f"Unknown material set: {name}")

    albedo_rough = _encode_png_bytes(_pack_rgba8(r, g, b, rough))
    normal_metal_ao = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return albedo_rough, normal_metal_ao


SHARED_MATERIAL_NAMES = (
    "champagne_es_aluminum",
    "satin_black_hairline_aluminum",
    "honduras_rosewood",
    "dark_nextel_enamel",
    "board_formed_concrete",
    "woven_fr4_pcb",
)
