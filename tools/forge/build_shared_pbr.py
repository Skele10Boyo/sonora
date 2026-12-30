#!/usr/bin/env python3
"""Builds Sonora Native shared HDR environment and 2-texture packed PBR material sets."""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools" / "forge"))

from cad_lib.pbr_baker import SHARED_MATERIAL_NAMES, bake_material_set, bake_studio_softbox_hdr

ASSETS_DIR = ROOT / "assets"
HDR_DIR = ASSETS_DIR / "hdr"
MAT_DIR = ASSETS_DIR / "materials"


def main() -> int:
    hdr_bytes = bake_studio_softbox_hdr(HDR_DIR / "studio_softbox_1k.hdr", 1024, 512)
    print(f"[FORGE] wrote assets/hdr/studio_softbox_1k.hdr ({hdr_bytes / 1024:.1f} KB)")

    for name in SHARED_MATERIAL_NAMES:
        ar, nm = bake_material_set(name, size=512)
        d = MAT_DIR / name
        d.mkdir(parents=True, exist_ok=True)
        (d / "albedo_rough.png").write_bytes(ar)
        (d / "normal_metal_ao.png").write_bytes(nm)
        print(f"[FORGE] material {name}: albedo_rough={len(ar)/1024:.1f}KB normal_metal_ao={len(nm)/1024:.1f}KB")

    total_bytes = sum(p.stat().st_size for p in ASSETS_DIR.rglob("*") if p.is_file())
    total_mb = total_bytes / (1024.0 * 1024.0)
    print(f"[FORGE] total assets/ size: {total_mb:.2f} MB (limit 12.00 MB)")
    if total_mb >= 12.0:
        print(f"[FAIL] assets/ exceeded 12.00 MB budget ({total_mb:.2f} MB)", file=sys.stderr)
        return 1
    print("[PASS] Shared HDR & PBR assets baked cleanly")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
