"""Standalone CAD forge script for Prism Silk: Museum Optical Vitrine & Dispersive Ribbon Chamber.

Forges `assets/models/prism-silk.glb` (430 x 185 x 115 mm optical chamber):
- Black-anodized machined optical plinth supporting a beveled clear-borosilicate glass vitrine.
- Polished specular chrome internal end-mirrors flanking the wide optical ribbon chamber.
- Three brushed-chrome dispersion dials (`Knob_SilkDispersion`, `Knob_SilkDamping`, `Knob_SilkBloom`)
  plus flush `Button_SilkHold` / `Button_SilkMode` switches on the front plinth apron.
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
    make_beveled_box,
    make_chamfered_box,
    make_display_quad,
    make_lathe_solid,
    merge_meshes,
    offset_scale_uv,
    remap_planar_uv_xy,
    translate_mesh,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise

VIT_W = 0.430
VIT_D = 0.185
VIT_H = 0.115
SCR_CX = 0.0
SCR_CY = 0.068
SCR_W = 0.366
SCR_H = 0.122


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


def _uv_anodized(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.04, 0.54)


def _uv_mirror_chrome(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.40, 0.28, 0.54, 0.54)


def _uv_chrome_dial(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.09, 0.04, 0.16, 0.905)


def _uv_dark_cap(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.49, 0.905)


def _uv_prism_badge(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.61, 0.905)


def _uv_rubber(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.73, 0.905)


def _uv_satin_trim(m: MeshData) -> MeshData:
    return _uv_patch(m, 0.08, 0.04, 0.85, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0004) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _assert_no_collider_overlap(meshes: list[GlbMeshSpec], nodes: list[GlbNodeSpec], label: str) -> None:
    prefixes = ("Knob_", "Button_", "Fader_", "Touch_")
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


def _bake_silk_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    streak = 0.65 * _value_noise(uu, vv, 10, 220, 1401) + 0.35 * _value_noise(uu, vv, 48, 128, 1409)
    micro = _value_noise(uu, vv, 128, 128, 1423)

    # Black-anodized plinth face & top label band
    r = 0.055 + (streak - 0.5) * 0.012
    g = 0.058 + (streak - 0.5) * 0.012
    b = 0.070 + (streak - 0.5) * 0.014
    rough = np.clip(0.28 + (streak - 0.5) * 0.08, 0.16, 0.38)
    metal = np.full_like(uu, 0.90)
    ao = 0.92 + 0.08 * micro

    # Middle right: polished specular chrome internal end-mirrors
    in_mir = (vv >= 0.52) & (vv < 0.86) & (uu >= 0.50)
    r = np.where(in_mir, 0.84 + (micro - 0.5) * 0.03, r)
    g = np.where(in_mir, 0.87 + (micro - 0.5) * 0.03, g)
    b = np.where(in_mir, 0.92 + (micro - 0.5) * 0.03, b)
    rough = np.where(in_mir, np.full_like(uu, 0.07), rough)
    metal = np.where(in_mir, 0.99, metal)

    in_sw = (vv >= 0.89) & (vv <= 0.96)
    swatches = [
        (0.14, 0.28, (0.78, 0.82, 0.88), 0.97, 0.16),  # brushed chrome dials
        (0.47, 0.59, (0.08, 0.09, 0.11), 0.56, 0.34),  # dark anodized switch cap
        (0.59, 0.71, (0.58, 0.72, 0.96), 0.32, 0.26),  # subtle iridescent enamel
        (0.71, 0.83, (0.04, 0.044, 0.052), 0.04, 0.90),  # elastomer feet
        (0.83, 0.96, (0.48, 0.52, 0.60), 0.94, 0.22),  # satin trim
    ]
    for u0, u1, (cr, cg, cb), cm, cro in swatches:
        m = in_sw & (uu >= u0) & (uu <= u1)
        r = np.where(m, cr, r)
        g = np.where(m, cg, g)
        b = np.where(m, cb, b)
        metal = np.where(m, cm, metal)
        rough = np.where(m, cro, rough)

    img = Image.fromarray(_pack_rgba8(r, g, b, rough), mode="RGBA")
    draw = ImageDraw.Draw(img)
    f_hdr = _load_font(12)
    f_sm = _load_font(9)
    silver = (228, 236, 248, 255)
    opal = (168, 214, 255, 255)

    def wx_to_px(x_m: float) -> float:
        return (0.04 + ((x_m + VIT_W * 0.5) / VIT_W) * 0.92) * size

    draw.text((int(0.58 * size), int(0.06 * size)), "PRISM SILK  ·  VITRINE", fill=silver, font=f_hdr)
    for label, xm in [
        ("DISPERSE", -0.148),
        ("DAMPING", -0.072),
        ("REFLECT", 0.004),
        ("HOLD", 0.094),
        ("MODE", 0.156),
    ]:
        px = int(wx_to_px(xm))
        bb = f_sm.getbbox(label)
        draw.text((px - (bb[2] - bb[0]) // 2, int(0.32 * size)), label, fill=opal, font=f_sm)

    ar_png = _encode_png_bytes(np.array(img, dtype=np.uint8))
    nx, ny = _height_to_normal_rg(streak * 0.55 + micro * 0.45, 0.55)
    nm_png = _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))
    return ar_png, nm_png


def _bake_studio_bench(size: int = 256) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)
    n = 0.56 * _value_noise(uu, vv, 16, 16, 1429) + 0.44 * _value_noise(uu, vv, 64, 64, 1433)
    base = 0.040 + (n - 0.5) * 0.011
    return (
        _encode_png_bytes(_pack_rgba8(base * 0.92, base * 0.96, base * 1.10, np.clip(0.82 + (n - 0.5) * 0.08, 0.72, 0.95))),
        _encode_png_bytes(_pack_rgba8(*_height_to_normal_rg(n, 0.28), np.full_like(uu, 0.05), 0.90 + 0.10 * n)),
    )


def forge_prism_silk() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_silk_atlas(1024)
    bench_ar, bench_nm = _bake_studio_bench(256)
    disp_ar = _utility_png(0.015, 0.020, 0.038, 0.14, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.75, 0.88, 1.0, 0.16, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_prism_silk_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_studio_slate", bench_ar, bench_nm, (1.0, 1.0, 1.0, 1.0), 0.06, 1.0),
        GlbMaterialSpec("mat_prism_silk_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.12, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_borosilicate_glass", glass_ar, glass_nm, (0.72, 0.86, 1.0, 0.12), 0.0, 0.03, (0.0, 0.0, 0.0), "BLEND"),
    ]

    def _apron_uv(m: MeshData) -> MeshData:
        p = remap_planar_uv_xy(m, -VIT_W * 0.5, VIT_W * 0.5, -0.020, 0.020)
        u = 0.04 + np.clip(p.uvs[:, 0], 0.0, 1.0) * 0.92
        v = 0.04 + np.clip(p.uvs[:, 1], 0.0, 1.0) * 0.40
        return MeshData(p.positions, p.normals, p.tangents, np.stack([u, v], axis=-1).astype(np.float32), p.indices)

    desk = offset_scale_uv(
        translate_mesh(make_beveled_box(0.620, 0.020, 0.360, 0.0024, segments=2), 0.0, -0.015, -0.010),
        0.78, 0.78, 0.05, 0.05,
    )

    # Tabletop optical plinth + frame pillars + polished chrome internal end-mirrors
    plinth_base = _uv_anodized(translate_mesh(make_beveled_box(VIT_W, 0.028, VIT_D, 0.0024, segments=2), 0.0, 0.014, 0.0))
    front_apron = _apron_uv(translate_mesh(_slim_box(VIT_W - 0.014, 0.022, 0.005, 0.0005), 0.0, 0.014, VIT_D * 0.5 - 0.001))
    rear_wall = _uv_anodized(translate_mesh(make_chamfered_box(VIT_W - 0.012, VIT_H, 0.018, 0.003, 0.0015, segments=2), 0.0, 0.082, -0.058))
    top_cap = _uv_anodized(translate_mesh(make_chamfered_box(VIT_W, 0.012, 0.130, 0.003, 0.0014, segments=2), 0.0, 0.136, -0.004))
    pillar_l = _uv_anodized(translate_mesh(make_chamfered_box(0.022, VIT_H, 0.128, 0.0025, 0.0014, segments=2), -0.204, 0.082, -0.004))
    pillar_r = _uv_anodized(translate_mesh(make_chamfered_box(0.022, VIT_H, 0.128, 0.0025, 0.0014, segments=2), 0.204, 0.082, -0.004))
    # Specular internal end-mirrors visible sharply in askew views
    mir_l = _uv_mirror_chrome(translate_mesh(_slim_box(0.006, 0.104, 0.102, 0.0004), -0.190, 0.080, -0.002))
    mir_r = _uv_mirror_chrome(translate_mesh(_slim_box(0.006, 0.104, 0.102, 0.0004), 0.190, 0.080, -0.002))
    # Optical rail base lip beneath screen
    bottom_rail = _uv_satin_trim(translate_mesh(_slim_box(VIT_W - 0.036, 0.004, 0.016, 0.0004), 0.0, 0.029, 0.050))
    feet = [
        _uv_rubber(translate_mesh(make_chamfered_box(0.036, 0.006, 0.030, 0.001, 0.001, segments=1), sx * 0.180, -0.002, fz))
        for sx in (-1.0, 1.0)
        for fz in (-0.068, 0.064)
    ]
    mesh_vitrine_frame = merge_meshes([plinth_base, front_apron, rear_wall, top_cap, pillar_l, pillar_r, mir_l, mir_r, bottom_rail, *feet])

    # Three brushed-chrome dispersion dials + flush switches
    k_prof = [(-0.003, 0.0110), (0.003, 0.0110), (0.004, 0.0096), (0.012, 0.0092), (0.014, 0.0080), (0.014, 0.0)]
    mesh_knob = merge_meshes([
        _uv_chrome_dial(make_lathe_solid(k_prof, radial_segs=30, knurl_amp=0.00026, knurl_r_range=(2, 3))),
        _uv_dark_cap(translate_mesh(_slim_box(0.0018, 0.0044, 0.0012, 0.00015), 0.0, 0.0040, 0.0142)),
    ])
    mesh_btn = merge_meshes([
        _uv_dark_cap(_slim_box(0.032, 0.0092, 0.0050, 0.00045)),
        _uv_prism_badge(translate_mesh(_slim_box(0.018, 0.0015, 0.0010, 0.00012), 0.0, 0.0018, 0.0026)),
    ])

    # Aligned optical silk plane & clear-borosilicate vitrine front glass
    pre_screen = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W, SCR_H, 0.022), 0.984, 0.968, 0.008, 0.016),
        SCR_CX, 0.080, 0.0,
    )
    pre_glass = translate_mesh(
        offset_scale_uv(make_display_quad(SCR_W + 0.008, SCR_H + 0.006, 0.056), 0.78, 0.78, 0.05, 0.05),
        SCR_CX, 0.080, 0.0,
    )

    for nm, m in [("frame", mesh_vitrine_frame), ("desk", desk), ("knob", mesh_knob), ("btn", mesh_btn), ("screen", pre_screen), ("glass", pre_glass)]:
        assert_ccw_outward(m, f"prism-silk/{nm}")

    verify_uv_and_tilt_hygiene(
        "prism-silk",
        [
            ("mesh_vitrine_frame", mesh_vitrine_frame, False),
            ("mesh_stage_desk", desk, False),
            ("mesh_knob_chrome", mesh_knob, False),
            ("mesh_btn_flush", mesh_btn, False),
        ],
        atlas_size=1024,
        pre_tilt_screen=pre_screen,
        pre_tilt_glass=pre_glass,
    )

    meshes = [
        GlbMeshSpec("mesh_vitrine_frame", mesh_vitrine_frame, 0),
        GlbMeshSpec("mesh_stage_desk", desk, 1),
        GlbMeshSpec("mesh_knob_chrome", mesh_knob, 0),
        GlbMeshSpec("mesh_btn_flush", mesh_btn, 0),
        GlbMeshSpec("mesh_prism_silk_display", pre_screen, 2),
        GlbMeshSpec("mesh_borosilicate_glass", pre_glass, 3),
    ]

    nodes = [
        GlbNodeSpec("Chassis_Main", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Stage_Plinth", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_PrismSilk", 4, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Glass_Vitrine_Front", 5, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Knob_SilkDispersion", 2, (-0.148, 0.015, 0.095)),
        GlbNodeSpec("Knob_SilkDamping", 2, (-0.072, 0.015, 0.095)),
        GlbNodeSpec("Knob_SilkBloom", 2, (0.004, 0.015, 0.095)),
        GlbNodeSpec("Button_SilkHold", 3, (0.094, 0.015, 0.095)),
        GlbNodeSpec("Button_SilkMode", 3, (0.156, 0.015, 0.095)),
    ]

    _assert_no_collider_overlap(meshes, nodes, "prism-silk")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 22_000:
        raise ValueError(f"prism-silk instanced tris {total_inst_tris} > 22,000")

    out_path = ROOT / "assets" / "models" / "prism-silk.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] prism-silk.glb: inst_tris={total_inst_tris} (<=22000), dc={len(meshes)} (<=15), size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_prism_silk()
