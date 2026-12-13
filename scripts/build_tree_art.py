"""Convert PoE2 passive tree artwork (WebP sprite sheets, or zstd-compressed DDS texture arrays) for the web UI.

    uv run --no-project --with zstandard --with texture2ddecoder --with pillow \
        python scripts/build_tree_art.py --out tree-art

Reads src/TreeData/<version>/tree.lua and writes ``<out>/<version>/manifest.json`` plus one WebP sprite sheet per
small atlas or one WebP per image for large ones. Two source formats:

- ``ddsCoords`` (0.5 and older): atlas file -> {asset name: layer index, or {x, y, w, h, layer} for images padded
  inside their layer}.
- ``spriteCoords`` (1.0 on, GGG's official export): sheet file -> {asset name: {x, y, w, h}}. Sprites are regrouped
  by size so the output looks the same to the web UI. Greyed "skills-disabled" icons are made from the colour ones,
  and socketed jewels, which 1.0 ships no art for, come from the 0.5 atlas.

Only images referenced by tree.lua are converted. Defaults to the latest tree version.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import struct
import sys
from pathlib import Path

import texture2ddecoder
import zstandard
from PIL import Image, ImageEnhance

DXGI_BC1 = (70, 71, 72)
DXGI_BC7 = (97, 98, 99)
DXGI_RGBA = (27, 28, 29)
SHEET_MAX_SIDE = 256  # layers up to this size are packed into a sprite sheet
MAX_FILE_SIDE = 2048  # larger layers are downscaled (PoB draws them at 2x anyway)

ATLAS_RE = re.compile(r'^\t\t\["(.+?)"\]=\{\s*$')
NAME = r'(?:\["(.+?)"\]|([A-Za-z_][A-Za-z0-9_]*))'
ENTRY_RE = re.compile(r"^\t\t\t" + NAME + r"=(\d+),?\s*$")
RECT_START_RE = re.compile(r"^\t\t\t" + NAME + r"=\{\s*$")
RECT_VALUE_RE = re.compile(r"^\t\t\t\t\[\d\]=(\d+),?\s*$")

SPRITE_VALUE_RE = re.compile(r"^\t\t\t\t([hwxy])=(\d+),?\s*$")
# Class and ascendancy backgrounds: image name, then the class name at the end of the same block.
IMAGE_RE = re.compile(r'^\t+image="(.+?)",?\s*$')
CLASS_NAME_RE = re.compile(r'^\t+name="(.+?)",?\s*$')

# 1.0 dropped the socketed jewel sprites; the 0.5 ones still match the jewels' base types and unique names.
JEWEL_ATLAS = ("0_5", "jewel-sockets_160_164_BC7.dds.zst")
DISABLED_SATURATION, DISABLED_BRIGHTNESS = 0.15, 0.55

Rect = tuple[int, int, int, int]


def lua_section(tree_lua: Path, key: str) -> list[str]:
    """Lines of one top-level table of tree.lua."""
    lines: list[str] = []
    inside = False
    with tree_lua.open(encoding="utf-8") as f:
        for line in f:
            if not inside:
                inside = line.startswith(f"\t{key}={{")
            elif line.startswith("\t}"):
                break
            else:
                lines.append(line)
    return lines


def parse_sprite_coords(tree_lua: Path) -> dict[str, dict[str, Rect]]:
    """Sheet file -> {asset name: (x, y, w, h)}."""
    coords: dict[str, dict[str, Rect]] = {}
    sheet = name = None
    values: dict[str, int] = {}
    for line in lua_section(tree_lua, "spriteCoords"):
        if m := ATLAS_RE.match(line):
            sheet = m.group(1)
            coords[sheet] = {}
        elif m := RECT_START_RE.match(line):
            name, values = m.group(1) or m.group(2), {}
        elif m := SPRITE_VALUE_RE.match(line):
            values[m.group(1)] = int(m.group(2))
        elif line.startswith("\t\t\t}") and sheet and name:
            coords[sheet][name] = (values["x"], values["y"], values["w"], values["h"])
            name = None
    return coords


def class_images(tree_lua: Path) -> dict[str, str]:
    """Class or ascendancy name -> background asset name ("Titan" -> "classWarrior:Class1")."""
    names: dict[str, str] = {}
    image: str | None = None
    class_image: str | None = None
    for line in lua_section(tree_lua, "classes"):
        depth = len(line) - len(line.lstrip("\t"))
        if m := IMAGE_RE.match(line):
            if depth > 4:
                image = m.group(1)
            else:
                class_image = m.group(1)
        elif m := CLASS_NAME_RE.match(line):
            found = image if depth > 3 else class_image
            if found:
                names[m.group(1)] = found
    return names


def parse_dds_coords(tree_lua: Path) -> tuple[dict[str, dict[str, int]], dict[str, set[Rect]]]:
    """Asset layers per atlas, plus the crop rectangles (x, y, w, h) of entries in the padded format."""
    coords: dict[str, dict[str, int]] = {}
    rects: dict[str, set[Rect]] = {}
    inside = False
    atlas: str | None = None
    rect_name: str | None = None
    values: list[int] = []
    with tree_lua.open(encoding="utf-8") as f:
        for line in f:
            if not inside:
                inside = line.startswith("\tddsCoords={")
                continue
            if line.startswith("\t}"):
                break
            if rect_name is not None:
                if m := RECT_VALUE_RE.match(line):
                    values.append(int(m.group(1)))
                elif line.startswith("\t\t\t}") and atlas is not None:
                    x, y, w, h, layer = values
                    coords[atlas][rect_name] = layer
                    rects.setdefault(atlas, set()).add((x, y, w, h))
                    rect_name = None
            elif m := ATLAS_RE.match(line):
                atlas = m.group(1)
                coords.setdefault(atlas, {})
            elif atlas is not None and (m := ENTRY_RE.match(line)):
                coords[atlas][m.group(1) or m.group(2)] = int(m.group(3))
            elif atlas is not None and (m := RECT_START_RE.match(line)):
                rect_name, values = m.group(1) or m.group(2), []
    return coords, rects


def latest_version(root: Path) -> str:
    text = (root / "src" / "GameVersions.lua").read_text(encoding="utf-8")
    versions = re.search(r"treeVersionList\s*=\s*\{([^}]*)\}", text)
    if not versions:
        sys.exit("treeVersionList not found in GameVersions.lua")
    return re.findall(r'"([^"]+)"', versions.group(1))[-1]


def mip_bytes(w: int, h: int, dxgi: int) -> int:
    if dxgi in DXGI_RGBA:
        return w * h * 4
    block = 8 if dxgi in DXGI_BC1 else 16
    return max(1, (w + 3) // 4) * max(1, (h + 3) // 4) * block


def read_layers(path: Path, wanted: set[int] | None) -> tuple[int, int, dict[int, Image.Image]]:
    raw = zstandard.ZstdDecompressor().stream_reader(path.open("rb")).read()
    if raw[:4] != b"DDS ":
        raise ValueError(f"{path.name}: not a DDS file")
    height, width = struct.unpack_from("<2I", raw, 12)
    mips = max(1, struct.unpack_from("<I", raw, 28)[0])
    if raw[84:88] != b"DX10":
        raise ValueError(f"{path.name}: expected a DX10 texture array")
    dxgi, _, _, layers, _ = struct.unpack_from("<5I", raw, 128)
    offset = 148
    slice_size = sum(mip_bytes(max(1, width >> m), max(1, height >> m), dxgi) for m in range(mips))
    top = mip_bytes(width, height, dxgi)
    images: dict[int, Image.Image] = {}
    for layer in range(layers):
        index = layer + 1  # ddsCoords is 1-based
        if wanted is None or index in wanted:
            data = raw[offset : offset + top]
            if dxgi in DXGI_BC1:
                rgba = Image.frombytes(
                    "RGBA", (width, height), texture2ddecoder.decode_bc1(data, width, height), "raw", "BGRA"
                )
            elif dxgi in DXGI_BC7:
                rgba = Image.frombytes(
                    "RGBA", (width, height), texture2ddecoder.decode_bc7(data, width, height), "raw", "BGRA"
                )
            elif dxgi in DXGI_RGBA:
                rgba = Image.frombytes("RGBA", (width, height), data)
            else:
                raise ValueError(f"{path.name}: unsupported DXGI format {dxgi}")
            images[index] = rgba
        offset += slice_size
    return width, height, images


def write_atlas(dest: Path, atlas_id: str, w: int, h: int, images: dict[int, Image.Image], small: bool) -> dict:
    """Write one atlas (1-based images of the same size) as a sheet or as files; returns its manifest entry."""
    if small:
        count = max(images)
        cols = math.ceil(math.sqrt(count))
        sheet = Image.new("RGBA", (cols * w, math.ceil(count / cols) * h))
        for index, img in images.items():
            sheet.paste(img, (((index - 1) % cols) * w, ((index - 1) // cols) * h))
        sheet.save(dest / f"{atlas_id}.webp", "WEBP", quality=92, method=4)
        return {"w": w, "h": h, "kind": "sheet", "cols": cols}
    (dest / atlas_id).mkdir(exist_ok=True)
    for index, img in images.items():
        if max(w, h) > MAX_FILE_SIDE:
            f = MAX_FILE_SIDE / max(w, h)
            img = img.resize((round(w * f), round(h * f)), Image.LANCZOS)
        img.save(dest / atlas_id / f"{index}.webp", "WEBP", quality=85, method=2)
    return {"w": w, "h": h, "kind": "files"}


def greyed(img: Image.Image) -> Image.Image:
    grey = ImageEnhance.Color(img).enhance(DISABLED_SATURATION)
    return ImageEnhance.Brightness(grey).enhance(DISABLED_BRIGHTNESS)


def convert_sprites(
    tree_dir: Path,
    dest: Path,
    coords: dict[str, dict[str, Rect]],
    atlases: dict[str, dict],
    names: dict[str, list[list]],
) -> None:
    for file, entries in sorted(coords.items()):
        if not entries:
            continue
        sheet = Image.open(tree_dir / file).convert("RGBA")
        by_size: dict[tuple[int, int], list[str]] = {}
        for name, (_, _, w, h) in sorted(entries.items()):
            by_size.setdefault((w, h), []).append(name)
        for (w, h), group in by_size.items():
            images: dict[int, Image.Image] = {}
            for index, name in enumerate(group, 1):
                x, y, _, _ = entries[name]
                images[index] = sheet.crop((x, y, x + w, y + h))
            small = max(w, h) <= SHEET_MAX_SIDE and file != "background.webp"  # the tiled background stays a file
            variants = [(file.removesuffix(".webp"), images)]
            if file == "skills.webp":
                variants.append(("skills-disabled", {index: greyed(img) for index, img in images.items()}))
            for stem, art in variants:
                atlas_id = f"{stem}_{w}_{h}"
                atlases[atlas_id] = write_atlas(dest, atlas_id, w, h, art, small)
                for index, name in enumerate(group, 1):
                    names.setdefault(name, []).append([atlas_id, index])
                print(f"  {atlas_id}: {len(group)} assets, {atlases[atlas_id]['kind']}")


def convert_version(root: Path, version: str, out: Path) -> None:
    tree_dir = root / "src" / "TreeData" / version
    tree_lua = tree_dir / "tree.lua"
    coords, rects = parse_dds_coords(tree_lua)
    coords = {file: entries for file, entries in coords.items() if entries}
    sprites = parse_sprite_coords(tree_lua)
    if not coords and not sprites:
        sys.exit(f"No ddsCoords or spriteCoords in {tree_lua}")
    dest = out / version
    dest.mkdir(parents=True, exist_ok=True)
    atlases: dict[str, dict] = {}
    names: dict[str, list[list]] = {}
    convert_sprites(tree_dir, dest, sprites, atlases, names)
    if sprites:
        jewel_version, jewel_file = JEWEL_ATLAS
        jewel_dir = root / "src" / "TreeData" / jewel_version
        jewel_coords, jewel_rects = parse_dds_coords(jewel_dir / "tree.lua")
        convert_dds(jewel_dir, dest, {jewel_file: jewel_coords[jewel_file]}, jewel_rects, atlases, names)
    convert_dds(tree_dir, dest, coords, rects, atlases, names)
    # "Classes<name>" is how the 0.5 tree named class art, and how the web UI looks up the backdrop.
    for name, image in class_images(tree_lua).items():
        if image in names:
            names.setdefault(f"Classes{name}", names[image])
    manifest = {"version": version, "atlases": atlases, "names": names}
    (dest / "manifest.json").write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")


def convert_dds(
    tree_dir: Path,
    dest: Path,
    coords: dict[str, dict[str, int]],
    rects: dict[str, set[Rect]],
    atlases: dict[str, dict],
    names: dict[str, list[list]],
) -> None:
    for file, entries in sorted(coords.items()):
        src = tree_dir / file
        if not src.is_file():
            print(f"  missing {file}, skipped", file=sys.stderr)
            continue
        atlas_id = file.removesuffix(".dds.zst")
        small = max(int(n) for n in re.findall(r"_(\d+)_(\d+)_", file)[0]) <= SHEET_MAX_SIDE
        w, h, images = read_layers(src, None if small else set(entries.values()))
        # Padded atlases put every image at the same spot in its layer; crop so the web UI sees plain layers.
        if crop := rects.get(file):
            if len(crop) > 1:
                sys.exit(f"{file}: assets use different crop rectangles {sorted(crop)}; not supported")
            x, y, cw, ch = next(iter(crop))
            images = {index: img.crop((x, y, x + cw, y + ch)) for index, img in images.items()}
            w, h = cw, ch
        info = write_atlas(dest, atlas_id, w, h, images, small)
        atlases[atlas_id] = info
        for name, index in entries.items():
            names.setdefault(name, []).append([atlas_id, index])
        print(f"  {atlas_id}: {len(entries)} assets, {w}x{h}, {info['kind']}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1], help="Repository root")
    parser.add_argument("--out", type=Path, default=None, help="Output directory (default: <root>/tree-art)")
    parser.add_argument("--versions", nargs="*", help="Tree versions to convert (default: latest)")
    args = parser.parse_args()
    out = args.out or args.root / "tree-art"
    for version in args.versions or [latest_version(args.root)]:
        print(f"Tree {version}:")
        convert_version(args.root, version, out)


if __name__ == "__main__":
    main()
