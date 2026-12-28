"""Pure-Python binary glTF 2.0 (.glb) writer embedding packed PBR PNGs and node transforms."""
from __future__ import annotations

import json
import struct
from dataclasses import dataclass
from pathlib import Path
import numpy as np

from .bevel_mesh import MeshData


@dataclass
class GlbMaterialSpec:
    name: str
    albedo_rough_png: bytes
    normal_metal_ao_png: bytes
    base_color_factor: tuple[float, float, float, float] = (1.0, 1.0, 1.0, 1.0)
    metallic_factor: float = 1.0
    roughness_factor: float = 1.0
    emissive_factor: tuple[float, float, float] = (0.0, 0.0, 0.0)
    alpha_mode: str = "OPAQUE"


@dataclass
class GlbNodeSpec:
    name: str
    mesh_index: int
    translation: tuple[float, float, float] = (0.0, 0.0, 0.0)
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0)
    rotation: tuple[float, float, float, float] | None = None


@dataclass
class GlbMeshSpec:
    name: str
    mesh: MeshData
    material_index: int


def _pad4(b: bytearray) -> None:
    rem = len(b) & 3
    if rem:
        b.extend(b"\x00" * (4 - rem))


def write_glb(
    out_path: Path,
    materials: list[GlbMaterialSpec],
    meshes: list[GlbMeshSpec],
    nodes: list[GlbNodeSpec],
) -> tuple[int, int]:
    """Writes a self-contained glTF 2.0 binary `.glb` returning `(triangle_count, file_bytes)`."""
    bin_buf = bytearray()
    buffer_views: list[dict] = []
    accessors: list[dict] = []
    images: list[dict] = []
    textures: list[dict] = []
    gltf_materials: list[dict] = []
    seen_pngs: dict[bytes, int] = {}

    def push_view(raw: bytes, target: int | None = None) -> int:
        _pad4(bin_buf)
        offset = len(bin_buf)
        bin_buf.extend(raw)
        bv: dict = {"buffer": 0, "byteOffset": offset, "byteLength": len(raw)}
        if target is not None:
            bv["target"] = target
        buffer_views.append(bv)
        return len(buffer_views) - 1

    def intern_png(png_bytes: bytes, label: str) -> int:
        existing = seen_pngs.get(png_bytes)
        if existing is not None:
            return existing
        bv = push_view(png_bytes)
        img_idx = len(images)
        images.append({"bufferView": bv, "mimeType": "image/png", "name": label})
        tex_idx = len(textures)
        textures.append({"source": img_idx})
        seen_pngs[png_bytes] = tex_idx
        return tex_idx

    # Images, textures & materials (deduplicated by exact PNG bytes)
    for mat in materials:
        tex_ar = intern_png(mat.albedo_rough_png, f"{mat.name}_albedo_rough")
        tex_nm = intern_png(mat.normal_metal_ao_png, f"{mat.name}_normal_metal_ao")

        gmat: dict = {
            "name": mat.name,
            "pbrMetallicRoughness": {
                "baseColorFactor": list(mat.base_color_factor),
                "baseColorTexture": {"index": tex_ar},
                "metallicFactor": mat.metallic_factor,
                "roughnessFactor": mat.roughness_factor,
            },
            "normalTexture": {"index": tex_nm},
            "occlusionTexture": {"index": tex_nm},
            "emissiveFactor": list(mat.emissive_factor),
            "alphaMode": mat.alpha_mode,
        }
        gltf_materials.append(gmat)

    # Meshes & accessors
    gltf_meshes: list[dict] = []
    total_tris = 0
    for ms in meshes:
        md = ms.mesh
        total_tris += md.triangle_count

        pos_bv = push_view(md.positions.astype(np.float32).tobytes(), 34962)
        p_min = md.positions.min(axis=0).astype(float).tolist()
        p_max = md.positions.max(axis=0).astype(float).tolist()
        pos_acc = len(accessors)
        accessors.append({
            "bufferView": pos_bv,
            "componentType": 5126,
            "count": int(len(md.positions)),
            "type": "VEC3",
            "min": p_min,
            "max": p_max,
        })

        nrm_bv = push_view(md.normals.astype(np.float32).tobytes(), 34962)
        nrm_acc = len(accessors)
        accessors.append({
            "bufferView": nrm_bv,
            "componentType": 5126,
            "count": int(len(md.normals)),
            "type": "VEC3",
        })

        tan_bv = push_view(md.tangents.astype(np.float32).tobytes(), 34962)
        tan_acc = len(accessors)
        accessors.append({
            "bufferView": tan_bv,
            "componentType": 5126,
            "count": int(len(md.tangents)),
            "type": "VEC4",
        })

        uv_bv = push_view(md.uvs.astype(np.float32).tobytes(), 34962)
        uv_acc = len(accessors)
        accessors.append({
            "bufferView": uv_bv,
            "componentType": 5126,
            "count": int(len(md.uvs)),
            "type": "VEC2",
        })

        idx_bv = push_view(md.indices.astype(np.uint32).tobytes(), 34963)
        idx_acc = len(accessors)
        accessors.append({
            "bufferView": idx_bv,
            "componentType": 5125,
            "count": int(len(md.indices)),
            "type": "SCALAR",
        })

        gltf_meshes.append({
            "name": ms.name,
            "primitives": [{
                "attributes": {
                    "POSITION": pos_acc,
                    "NORMAL": nrm_acc,
                    "TANGENT": tan_acc,
                    "TEXCOORD_0": uv_acc,
                },
                "indices": idx_acc,
                "material": ms.material_index,
                "mode": 4,
            }],
        })

    gltf_nodes = []
    for n in nodes:
        nd: dict = {
            "name": n.name,
            "mesh": n.mesh_index,
            "translation": list(n.translation),
            "scale": list(n.scale),
        }
        if n.rotation is not None:
            nd["rotation"] = list(n.rotation)
        gltf_nodes.append(nd)

    _pad4(bin_buf)
    doc = {
        "asset": {"version": "2.0", "generator": "Sonora Native CAD Forge 1.0"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(gltf_nodes)))}],
        "nodes": gltf_nodes,
        "meshes": gltf_meshes,
        "materials": gltf_materials,
        "textures": textures,
        "images": images,
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_buf)}],
    }

    json_bytes = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) & 3:
        json_bytes += b" "

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_buf)
    header = struct.pack("<III", 0x46546C67, 2, total_len)
    json_hdr = struct.pack("<II", len(json_bytes), 0x4E4F534A)
    bin_hdr = struct.pack("<II", len(bin_buf), 0x004E4942)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    data = header + json_hdr + json_bytes + bin_hdr + bytes(bin_buf)
    out_path.write_bytes(data)
    return total_tris, len(data)
