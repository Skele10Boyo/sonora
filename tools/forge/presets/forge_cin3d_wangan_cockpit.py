"""Standalone CAD forge script for 1990s JDM Wangan Tunnel Cockpit & Double-DIN VFD Spectrum Deck.

Budget: strictly <= 10,000 GLB tris and <= 8 GLB meshes so combined cockpit + Shuto tunnel stays
well below 18,000 tris and <= 12 draw calls.

Physical realism:
- Analog twin-dial gauge cluster (Speedometer 0..180 km/h, Tachometer 0..9k RPM) uses
  `mat_gauge_backlit` with subdued amber backlighting (`ZERO` audio modulation!) and physical
  needles locked rock-steady at `112 km/h` / `3,100 RPM` highway cruise.
- Diegetic audio focus: prominent center-console Double-DIN 16-Band Cyan/Coral VFD spectrum deck
  with interactive raycast `Button_Dbfb`, `Button_Surround`, `Button_Eq`, and `Knob_Volume`.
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
    make_chamfered_box,
    make_display_quad,
    make_lathe_solid,
    merge_meshes,
    offset_scale_uv,
    rotate_mesh_x,
    translate_mesh,
)
from cad_lib import (
    clamp_non_emissive_uv,
    make_recessed_bezel_rim,
    remap_glass_safe_uv,
    verify_uv_and_tilt_hygiene,
)
from cad_lib.glb_exporter import GlbMaterialSpec, GlbMeshSpec, GlbNodeSpec, write_glb
from cad_lib.pbr_baker import _encode_png_bytes, _height_to_normal_rg, _pack_rgba8, _value_noise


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
    u_min, u_max = float(uv[:, 0].min()), float(uv[:, 0].max())
    v_min, v_max = float(uv[:, 1].min()), float(uv[:, 1].max())
    uv[:, 0] = (uv[:, 0] - u_min) / max(u_max - u_min, 1e-6)
    uv[:, 1] = (uv[:, 1] - v_min) / max(v_max - v_min, 1e-6)
    return MeshData(m.positions.copy(), m.normals.copy(), m.tangents.copy(), uv, m.indices.copy())


def _uv_dash(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.44, 0.44, 0.02, 0.02)


def _uv_leather(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.44, 0.44, 0.52, 0.02)


def _uv_jewel(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.075, 0.04, 0.02, 0.905)


def _uv_titanium(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.14, 0.04, 0.505, 0.905)


def _uv_dark_metal(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.14, 0.04, 0.685, 0.905)


def _uv_amber_led(m: MeshData) -> MeshData:
    return offset_scale_uv(_normalize_uv(m), 0.09, 0.04, 0.325, 0.905)


def _slim_box(w: float, h: float, d: float, bevel: float = 0.0005) -> MeshData:
    return make_chamfered_box(w, h, d, top_front_chamfer=bevel, bevel=bevel, segments=1)


def _rotate_z(m: MeshData, ang: float) -> MeshData:
    c, s = math.cos(ang), math.sin(ang)
    rot = np.array([[c, -s, 0.0], [s, c, 0.0], [0.0, 0.0, 1.0]], dtype=np.float32)
    pos = m.positions @ rot.T
    nrm = m.normals @ rot.T
    nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-8)
    tx = m.tangents[:, :3] @ rot.T
    tx /= np.maximum(np.linalg.norm(tx, axis=1, keepdims=True), 1e-8)
    tan = np.concatenate([tx, m.tangents[:, 3:4]], axis=1).astype(np.float32)
    return MeshData(pos.astype(np.float32), nrm.astype(np.float32), tan, m.uvs.copy(), m.indices.copy())


def _make_torus(major_r: float, minor_r: float, major_segs: int = 36, minor_segs: int = 12) -> MeshData:
    """Closed CCW outward steering wheel torus in XY plane centered at origin."""
    verts = []
    uvs = []
    for i in range(major_segs + 1):
        u = i / major_segs
        theta = u * 2.0 * math.pi
        ct, st = math.cos(theta), math.sin(theta)
        for j in range(minor_segs + 1):
            v = j / minor_segs
            phi = v * 2.0 * math.pi
            cp, sp = math.cos(phi), math.sin(phi)
            rr = major_r + minor_r * cp
            verts.append([rr * ct, rr * st, minor_r * sp])
            uvs.append([u, v])
    pos = np.array(verts, dtype=np.float32)
    uv = np.array(uvs, dtype=np.float32)
    idx = []
    stride = minor_segs + 1
    for i in range(major_segs):
        for j in range(minor_segs):
            i0 = i * stride + j
            i1 = i0 + 1
            i2 = (i + 1) * stride + j
            i3 = i2 + 1
            idx.extend([i0, i2, i3, i0, i3, i1])
    idx_arr = np.array(idx, dtype=np.uint32)
    nrm, tan = compute_weighted_normals_and_tangents(pos, uv, idx_arr)
    return MeshData(pos, nrm, tan, uv, idx_arr)


def _assert_no_collider_overlap(meshes: list[GlbMeshSpec], nodes: list[GlbNodeSpec], label: str) -> None:
    prefixes = ("Knob_", "Button_", "Fader_", "Touch_")
    aabbs: list[tuple[str, np.ndarray, np.ndarray]] = []
    for n in nodes:
        if not n.name.startswith(prefixes):
            continue
        pos = (
            meshes[n.mesh_index].mesh.positions * np.array(n.scale, dtype=np.float32)
            + np.array(n.translation, dtype=np.float32)
        )
        aabbs.append((n.name, pos.min(axis=0) - 0.004, pos.max(axis=0) + 0.004))
    for i in range(len(aabbs)):
        na, mina, maxa = aabbs[i]
        for j in range(i + 1, len(aabbs)):
            nb, minb, maxb = aabbs[j]
            if np.all(mina < maxb) and np.all(maxa > minb):
                raise ValueError(f"{label}: 3D collider AABB overlap between {na} and {nb}")


def _bake_cockpit_atlas(size: int = 1024) -> tuple[bytes, bytes]:
    lin = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(lin, lin)

    grain = 0.54 * _value_noise(uu, vv, 96, 96, 9201) + 0.30 * _value_noise(uu, vv, 192, 192, 9203) + 0.16 * _value_noise(uu, vv, 320, 320, 9209)
    brush = 0.55 * _value_noise(uu, vv, 10, 480, 9221) + 0.45 * _value_noise(uu, vv, 30, 480, 9227)

    # Default dashboard soft-touch dark charcoal vinyl
    base = 0.042 + grain * 0.024
    r, g, b = base * 0.96, base * 0.98, base * 1.05
    rough = np.clip(0.76 + (grain - 0.5) * 0.12, 0.60, 0.90)
    metal = np.full_like(uu, 0.04)
    ao = 0.92 + 0.08 * grain

    # Right upper quadrant: perforated dark sports leather for wheel rim & shift boot
    is_lth = (uu >= 0.50) & (vv < 0.48)
    r = np.where(is_lth, 0.052 + grain * 0.028, r)
    g = np.where(is_lth, 0.050 + grain * 0.025, g)
    b = np.where(is_lth, 0.054 + grain * 0.025, b)
    rough = np.where(is_lth, 0.52, rough)
    metal = np.where(is_lth, 0.08, metal)

    # Swatch strip vv in [0.895..0.955] (>= 8px gutter)
    in_sw = (vv >= 0.895) & (vv <= 0.955)
    in_jw = in_sw & (uu >= 0.015) & (uu <= 0.105)
    r = np.where(in_jw, 0.12, r)
    g = np.where(in_jw, 0.96, g)
    b = np.where(in_jw, 0.78, b)
    rough = np.where(in_jw, 0.22, rough)
    metal = np.where(in_jw, 0.06, metal)

    in_am = in_sw & (uu >= 0.305) & (uu <= 0.435)
    r = np.where(in_am, 0.96, r)
    g = np.where(in_am, 0.48, g)
    b = np.where(in_am, 0.10, b)
    rough = np.where(in_am, 0.20, rough)
    metal = np.where(in_am, 0.04, metal)

    in_ti = in_sw & (uu >= 0.495) & (uu <= 0.655)
    tv = 0.34 + (brush - 0.5) * 0.06
    r = np.where(in_ti, tv * 0.96, r)
    g = np.where(in_ti, tv * 0.99, g)
    b = np.where(in_ti, tv * 1.06, b)
    rough = np.where(in_ti, 0.24, rough)
    metal = np.where(in_ti, 0.92, metal)

    in_dk = in_sw & (uu >= 0.675) & (uu <= 0.845)
    dv = 0.11 + (brush - 0.5) * 0.02
    r = np.where(in_dk, dv, r)
    g = np.where(in_dk, dv * 1.02, g)
    b = np.where(in_dk, dv * 1.06, b)
    rough = np.where(in_dk, 0.34, rough)
    metal = np.where(in_dk, 0.82, metal)

    nx, ny = _height_to_normal_rg(grain * 0.75 + brush * 0.25, 0.42)
    return _encode_png_bytes(_pack_rgba8(r, g, b, rough)), _encode_png_bytes(_pack_rgba8(nx, ny, metal, ao))


def _bake_gauge_cluster_png(w: int = 512, h: int = 256) -> tuple[bytes, bytes]:
    """Subdued amber-backlit 1990s JDM analog gauges LOCKED at rock-steady 112 km/h & 3,100 RPM."""
    img = Image.new("RGBA", (w, h), (6, 7, 10, 255))
    draw = ImageDraw.Draw(img)
    f_num = _load_font(16)
    f_sm = _load_font(12)
    amber = (242, 134, 34, 255)
    amber_dim = (138, 72, 18, 255)
    red_zone = (232, 42, 34, 255)
    needle_col = (255, 118, 28, 255)

    def draw_dial(cx: int, cy: int, rad: int, max_val: float, major_step: float, needle_val: float, label: str, red_from: float | None = None) -> None:
        draw.ellipse((cx - rad - 4, cy - rad - 4, cx + rad + 4, cy + rad + 4), outline=amber_dim, width=3)
        draw.ellipse((cx - rad, cy - rad, cx + rad, cy + rad), fill=(8, 7, 10, 255), outline=(44, 38, 36, 255), width=2)
        n_ticks = 36
        for i in range(n_ticks + 1):
            frac = i / n_ticks
            ang_deg = 225.0 - frac * 270.0
            rad_a = math.radians(ang_deg)
            val = frac * max_val
            is_major = (i % 4) == 0
            r_in = rad - (16 if is_major else 9)
            r_out = rad - 3
            col = red_zone if (red_from is not None and val >= red_from) else amber
            draw.line(
                (cx + math.cos(rad_a) * r_in, cy - math.sin(rad_a) * r_in, cx + math.cos(rad_a) * r_out, cy - math.sin(rad_a) * r_out),
                fill=col,
                width=3 if is_major else 1,
            )
            if is_major:
                txt = str(int(round(val / (1000.0 if max_val > 500 else 1.0))))
                tx = cx + math.cos(rad_a) * (rad - 30)
                ty = cy - math.sin(rad_a) * (rad - 30)
                bb = f_num.getbbox(txt)
                draw.text((tx - (bb[2] - bb[0]) * 0.5, ty - (bb[3] - bb[1]) * 0.5 - 2), txt, fill=col, font=f_num)

        bb = f_sm.getbbox(label)
        draw.text((cx - (bb[2] - bb[0]) * 0.5, cy + 28), label, fill=amber, font=f_sm)

        # Rock-steady physical cruise needle
        n_frac = needle_val / max_val
        n_ang = math.radians(225.0 - n_frac * 270.0)
        draw.line(
            (cx - math.cos(n_ang) * 14, cy + math.sin(n_ang) * 14, cx + math.cos(n_ang) * (rad - 12), cy - math.sin(n_ang) * (rad - 12)),
            fill=needle_col,
            width=4,
        )
        draw.ellipse((cx - 8, cy - 8, cx + 8, cy + 8), fill=(32, 26, 24, 255), outline=amber_dim, width=2)

    draw_dial(142, 134, 96, 180.0, 20.0, 112.0, "112 km/h")
    draw_dial(370, 134, 96, 9000.0, 1000.0, 3100.0, "3100 r/min", red_from=7500.0)

    # Small calm center odometer band "112 CRUISE"
    draw.rectangle((216, 198, 296, 222), fill=(18, 12, 8, 255), outline=amber_dim, width=1)
    draw.text((224, 203), "WANGAN", fill=amber, font=f_sm)

    buf = io.BytesIO()
    img.save(buf, format="PNG", compress_level=6)
    nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    return buf.getvalue(), nm


def forge_cin3d_wangan_cockpit() -> tuple[int, int]:
    atlas_ar, atlas_nm = _bake_cockpit_atlas(1024)
    gauge_ar, gauge_nm = _bake_gauge_cluster_png(512, 256)
    disp_ar = _utility_png(0.004, 0.009, 0.014, 0.12, 16)
    disp_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)
    glass_ar = _utility_png(0.01, 0.02, 0.03, 0.14, 16)
    glass_nm = _utility_png(0.5, 0.5, 0.0, 1.0, 16)

    materials = [
        GlbMaterialSpec("mat_cockpit_atlas", atlas_ar, atlas_nm, (1.0, 1.0, 1.0, 1.0), 1.0, 1.0),
        GlbMaterialSpec("mat_trim_metal", atlas_ar, atlas_nm, (0.96, 0.98, 1.0, 1.0), 0.92, 0.25),
        GlbMaterialSpec("mat_gauge_backlit", gauge_ar, gauge_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.35, (0.85, 0.44, 0.12)),
        GlbMaterialSpec("mat_vfd_display", disp_ar, disp_nm, (1.0, 1.0, 1.0, 1.0), 0.0, 0.12, (1.0, 1.0, 1.0)),
        GlbMaterialSpec("mat_optical_glass", glass_ar, glass_nm, (0.01, 0.02, 0.03, 0.12), 0.0, 0.02, (0.0, 0.0, 0.0), "BLEND"),
    ]

    # Asymmetric JDM coupe dashboard + center waterfall + wide firewall/floor + A-pillars + roof visor
    dash_top = _uv_dash(translate_mesh(make_chamfered_box(1.96, 0.052, 0.30, top_front_chamfer=0.012, bevel=0.008, segments=2), 0.0, 0.042, -0.095))
    dash_lower = _uv_dash(translate_mesh(make_chamfered_box(1.96, 0.34, 0.22, top_front_chamfer=0.010, bevel=0.006, segments=2), 0.0, -0.15, -0.075))
    cabin_floor = _uv_dash(translate_mesh(_slim_box(2.40, 0.08, 1.30, 0.008), 0.0, -0.34, 0.16))
    door_wall_l = _uv_dash(translate_mesh(_slim_box(0.12, 0.50, 1.15, 0.010), -0.82, -0.11, 0.24))
    door_wall_r = _uv_dash(translate_mesh(_slim_box(0.12, 0.50, 1.15, 0.010), 0.82, -0.11, 0.24))

    # Driver instrument binnacle hood framing the exposed amber-backlit twin-dial gauges at z=+0.068
    driver_hood = _uv_dash(translate_mesh(make_chamfered_box(0.326, 0.026, 0.16, top_front_chamfer=0.010, bevel=0.006, segments=2), 0.245, 0.146, 0.005))
    hood_side_l = _uv_dash(translate_mesh(make_chamfered_box(0.026, 0.098, 0.15, top_front_chamfer=0.005, bevel=0.004, segments=1), 0.095, 0.092, 0.005))
    hood_side_r = _uv_dash(translate_mesh(make_chamfered_box(0.026, 0.098, 0.15, top_front_chamfer=0.005, bevel=0.004, segments=1), 0.395, 0.092, 0.005))
    hood_back = _uv_dash(translate_mesh(_slim_box(0.300, 0.096, 0.016, 0.002), 0.245, 0.092, 0.056))

    # A-pillars & upper windshield header (wide & high so tripod & askew never clip!)
    pillar_l = _uv_dash(translate_mesh(rotate_mesh_x(_slim_box(0.092, 0.64, 0.082, 0.008), 0.62), -0.665, 0.260, -0.075))
    pillar_r = _uv_dash(translate_mesh(rotate_mesh_x(_slim_box(0.092, 0.64, 0.082, 0.008), 0.62), 0.665, 0.260, -0.075))
    roof_hdr = _uv_dash(translate_mesh(_slim_box(1.56, 0.056, 0.12, 0.010), 0.0, 0.495, 0.05))
    mirror_stem = _uv_dark_metal(translate_mesh(_slim_box(0.014, 0.058, 0.014, 0.002), -0.02, 0.445, -0.03))
    mirror_body = _uv_dark_metal(translate_mesh(_slim_box(0.148, 0.044, 0.022, 0.004), -0.02, 0.412, -0.02))

    # Center waterfall console framing Double-DIN deck + lower shift console tunnel
    console_box = _uv_dash(translate_mesh(make_chamfered_box(0.240, 0.220, 0.160, top_front_chamfer=0.010, bevel=0.006, segments=2), -0.075, -0.036, -0.022))
    tunnel_base = _uv_leather(translate_mesh(make_chamfered_box(0.236, 0.14, 0.46, top_front_chamfer=0.008, bevel=0.006, segments=2), -0.075, -0.245, 0.18))
    shift_bezel = _uv_titanium(translate_mesh(_slim_box(0.124, 0.012, 0.156, 0.0025), -0.075, -0.174, 0.185))
    shift_boot = _uv_leather(translate_mesh(rotate_mesh_x(make_lathe_solid([(0.0, 0.042), (0.045, 0.014), (0.068, 0.009)], radial_segs=18), -math.pi * 0.5), -0.075, -0.170, 0.185))
    shift_knob = _uv_leather(translate_mesh(rotate_mesh_x(make_lathe_solid([(-0.022, 0.010), (-0.010, 0.018), (0.010, 0.020), (0.022, 0.012), (0.026, 0.0)], radial_segs=20), -math.pi * 0.5), -0.075, -0.098, 0.185))

    # Brushed titanium 2-DIN bezel framing the prominent 148 x 66 mm VFD deck at (-0.075, -0.007, 0.060)
    bz_t = _uv_titanium(translate_mesh(_slim_box(0.184, 0.011, 0.010, 0.0012), -0.075, 0.032, 0.059))
    bz_b = _uv_titanium(translate_mesh(_slim_box(0.184, 0.028, 0.010, 0.0012), -0.075, -0.055, 0.059))
    bz_l = _uv_titanium(translate_mesh(_slim_box(0.018, 0.068, 0.010, 0.0012), -0.158, -0.007, 0.059))
    bz_r = _uv_titanium(translate_mesh(_slim_box(0.018, 0.068, 0.010, 0.0012), 0.008, -0.007, 0.059))

    # Steering column shroud aligned beneath raised wheel hub
    col_shroud = _uv_dash(translate_mesh(make_chamfered_box(0.078, 0.062, 0.18, top_front_chamfer=0.012, bevel=0.008, segments=2), 0.245, -0.002, 0.098))

    mesh_cockpit = merge_meshes([
        dash_top, dash_lower, cabin_floor, door_wall_l, door_wall_r,
        driver_hood, hood_side_l, hood_side_r, hood_back,
        pillar_l, pillar_r, roof_hdr, mirror_stem, mirror_body,
        console_box, tunnel_base, shift_bezel, shift_boot, shift_knob,
        bz_t, bz_b, bz_l, bz_r, col_shroud,
    ])
    assert_ccw_outward(mesh_cockpit, "cin3d-wangan-cockpit/mesh_cockpit")

    # Leather-wrapped 3-spoke JDM sports steering wheel framing the 112 km/h & 3,100 RPM dials cleanly
    rim = _uv_leather(_make_torus(0.148, 0.0120, major_segs=40, minor_segs=12))
    hub = _uv_leather(make_lathe_solid([(-0.018, 0.032), (0.016, 0.032), (0.022, 0.025), (0.024, 0.0)], radial_segs=20))
    spoke_l = _uv_titanium(translate_mesh(_slim_box(0.120, 0.021, 0.009, 0.002), -0.084, -0.012, -0.003))
    spoke_r = _uv_titanium(translate_mesh(_slim_box(0.120, 0.021, 0.009, 0.002), 0.084, -0.012, -0.003))
    spoke_b = _uv_titanium(translate_mesh(_slim_box(0.024, 0.120, 0.009, 0.002), 0.0, -0.084, -0.003))
    # Flush cylindrical brushed-titanium 12 o'clock center band (rotate lathe Z-axis -> X-axis, det=+1)
    marker_band = make_lathe_solid([(-0.0038, 0.0123), (0.0038, 0.0123)], radial_segs=14)
    mp = marker_band.positions.copy()
    mn = marker_band.normals.copy()
    mt = marker_band.tangents.copy()
    mp_rot = np.stack([mp[:, 2], mp[:, 1], -mp[:, 0]], axis=-1)
    mn_rot = np.stack([mn[:, 2], mn[:, 1], -mn[:, 0]], axis=-1)
    mt_rot = np.stack([mt[:, 2], mt[:, 1], -mt[:, 0], mt[:, 3]], axis=-1)
    top_marker = _uv_titanium(translate_mesh(
        MeshData(mp_rot, mn_rot, mt_rot, marker_band.uvs.copy(), marker_band.indices.copy()),
        0.0, 0.148, 0.0,
    ))
    mesh_wheel = translate_mesh(rotate_mesh_x(merge_meshes([rim, hub, spoke_l, spoke_r, spoke_b, top_marker]), -0.22), 0.245, 0.008, 0.195)
    assert_ccw_outward(mesh_wheel, "cin3d-wangan-cockpit/mesh_wheel")

    # Calm amber-backlit twin-dial instrument face (112 km/h & 3,100 RPM, ZERO audio modulation)
    mesh_gauges = translate_mesh(make_display_quad(0.268, 0.092, 0.0), 0.245, 0.091, 0.068)
    assert_ccw_outward(mesh_gauges, "cin3d-wangan-cockpit/mesh_gauges")

    # Interactive 2-DIN VFD deck controls
    b_body = _uv_dark_metal(_slim_box(0.022, 0.0085, 0.006, 0.0007))
    b_jwl = _uv_jewel(translate_mesh(_slim_box(0.014, 0.0016, 0.0012, 0.0002), 0.0, 0.0024, 0.0032))
    mesh_btn = merge_meshes([b_body, b_jwl])
    assert_ccw_outward(mesh_btn, "cin3d-wangan-cockpit/mesh_btn")

    k_prof = [(-0.005, 0.0095), (0.005, 0.0095), (0.007, 0.0082), (0.0072, 0.0040), (0.0068, 0.0)]
    k_body = _uv_dark_metal(make_lathe_solid(k_prof, radial_segs=56, knurl_amp=0.00018, knurl_r_range=(0, 1)))
    k_pip = _uv_jewel(translate_mesh(_slim_box(0.0016, 0.0030, 0.0012, 0.0001), 0.0, 0.0056, 0.0074))
    mesh_knob = merge_meshes([k_body, k_pip])
    assert_ccw_outward(mesh_knob, "cin3d-wangan-cockpit/mesh_knob")

    # Prominent center-console Double-DIN 16-Band Cyan/Coral VFD quad (148 x 66 mm)
    mesh_vfd = offset_scale_uv(make_display_quad(0.148, 0.066, 0.0), 0.984, 0.968, 0.008, 0.016)
    mesh_glass = remap_glass_safe_uv(make_display_quad(0.150, 0.068, 0.0))
    assert_ccw_outward(mesh_vfd, "cin3d-wangan-cockpit/mesh_vfd")
    assert_ccw_outward(mesh_glass, "cin3d-wangan-cockpit/mesh_glass")

    meshes = [
        GlbMeshSpec("mesh_cockpit", mesh_cockpit, 0),
        GlbMeshSpec("mesh_wheel", mesh_wheel, 1),
        GlbMeshSpec("mesh_gauges_backlit_emitter", mesh_gauges, 2),
        GlbMeshSpec("mesh_btn_cap", mesh_btn, 1),
        GlbMeshSpec("mesh_knob_cap", mesh_knob, 1),
        GlbMeshSpec("mesh_vfd_2din", mesh_vfd, 3),
        GlbMeshSpec("mesh_optical_glass", mesh_glass, 4),
    ]

    nodes = [
        GlbNodeSpec("Cockpit_Interior", 0, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Steering_Wheel", 1, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Gauges_Cruise_112kmh", 2, (0.0, 0.0, 0.0)),
        GlbNodeSpec("Display_VFD", 5, (-0.075, -0.007, 0.060)),
        GlbNodeSpec("Glass_Front_Pane", 6, (-0.075, -0.007, 0.0635)),
        GlbNodeSpec("Button_Dbfb", 3, (-0.138, -0.054, 0.0655)),
        GlbNodeSpec("Button_Surround", 3, (-0.098, -0.054, 0.0655)),
        GlbNodeSpec("Button_Eq", 3, (-0.058, -0.054, 0.0655)),
        GlbNodeSpec("Knob_Volume", 4, (0.002, -0.052, 0.0685)),
    ]

    verify_uv_and_tilt_hygiene(
        "cin3d-wangan-cockpit",
        [
            ("mesh_cockpit", mesh_cockpit, False),
            ("mesh_wheel", mesh_wheel, False),
            ("k_body", k_body, False),
            ("k_pip", k_pip, True),
            ("mesh_optical_glass", mesh_glass, False),
        ],
        pre_tilt_screen=translate_mesh(mesh_vfd, -0.075, -0.007, 0.060),
        pre_tilt_glass=translate_mesh(mesh_glass, -0.075, -0.007, 0.0635),
    )
    _assert_no_collider_overlap(meshes, nodes, "cin3d-wangan-cockpit")
    mesh_tris = [ms.mesh.triangle_count for ms in meshes]
    total_inst_tris = sum(mesh_tris[n.mesh_index] for n in nodes)
    if total_inst_tris > 12_500:
        raise ValueError(f"cin3d-wangan-cockpit GLB instanced tris {total_inst_tris} > 12,500")
    out_path = ROOT / "assets" / "models" / "cin3d-wangan-cockpit.glb"
    _raw_tris, file_bytes = write_glb(out_path, materials, meshes, nodes)
    print(f"[FORGE] cin3d-wangan-cockpit.glb: inst_tris={total_inst_tris}, dc={len(meshes)}, size={file_bytes/1024:.1f}KB")
    return total_inst_tris, file_bytes


if __name__ == "__main__":
    forge_cin3d_wangan_cockpit()
