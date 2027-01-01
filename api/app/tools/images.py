"""Images → PDF: phone photos stand upright, iPhone photos (HEIC) open, and photographed paper can be made clean."""
from __future__ import annotations

import io
from pathlib import Path
from typing import Literal

import pymupdf
from PIL import Image, ImageChops, ImageFilter, ImageMath, ImageOps
from pillow_heif import register_heif_opener
from pydantic import BaseModel, ConfigDict, Field

from .base import ServerTool, ToolUserError

register_heif_opener()

A4 = (595.0, 842.0)
CLEAN_SIDE = 3508  # A4 at 300 dpi: more only makes the file bigger


class ImagesOptions(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    page_size: Literal["a4", "fit"] = Field(default="a4", alias="pageSize")
    margin: int = Field(default=20, ge=0, le=100)
    clean: bool = False


def cleaned(im: Image.Image) -> Image.Image:
    """White paper, without the shadow of the hand or the lamp. Colours stay, and so does faint pencil."""
    im = im.convert("RGB")
    im.thumbnail((CLEAN_SIDE, CLEAN_SIDE), Image.LANCZOS)
    # The paper alone: writing is closed over, while the edges of a shadow stay where they are. Dividing by it
    # evens the light out. The floor keeps a picture or a black heading from being taken for a deep shadow.
    small = im.copy()
    small.thumbnail((200, 200), Image.BOX)  # one size for every photo, so 9 below is always about a line of writing
    paper = small.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.MinFilter(9)).filter(ImageFilter.GaussianBlur(2))
    floor = max(paper.convert("L").getextrema()) * 35 // 100
    # The floor leans with the shadow's own colour, or a deep warm shadow would leave the paper yellow; a strong
    # colour is a picture's, and stays.
    light = ImageChops.lighter(ImageChops.lighter(*paper.split()[:2]), paper.getchannel("B"))
    lean = lambda ops: ops["max"](ops["band"], ops["max"](floor * ops["band"] / ops["max"](ops["light"], 1), floor * 7 / 10))
    paper = Image.merge("RGB", [ImageMath.lambda_eval(lean, band=b, light=light).convert("L") for b in paper.split()])
    paper = paper.resize(im.size, Image.BICUBIC)
    even = lambda ops: ops["ink"] * 255 / ops["max"](ops["paper"], 1)
    bands = [ImageMath.lambda_eval(even, ink=a, paper=b).convert("L") for a, b in zip(im.split(), paper.split())]
    dark, white = 30, 247  # whiter than 247 of 255 is paper; lower would wipe light pencil
    return Image.merge("RGB", bands).point(lambda v: max(0, min(255, round((v - dark) * 255 / (white - dark)))))


def _picture(path: Path, clean: bool) -> tuple[bytes, int, int]:
    """The picture as it is seen, ready to be put in a PDF."""
    try:
        with Image.open(path) as im:
            turned = im.getexif().get(0x0112, 1) != 1
            if im.format in ("JPEG", "PNG") and not clean and not turned:
                im.load()  # a damaged file fails here
                return path.read_bytes(), im.width, im.height  # untouched, so nothing is lost
            seen = ImageOps.exif_transpose(im)
            keep = im.format == "PNG"
            seen = cleaned(seen) if clean else seen
            out = io.BytesIO()
            if keep and not clean:
                seen.save(out, "PNG")
            else:
                seen.convert("RGB").save(out, "JPEG", quality=85 if clean else 95, subsampling=0)
            return out.getvalue(), seen.width, seen.height
    except Exception as exc:
        raise ToolUserError("wrongType") from exc


def run(inputs: list[Path], workdir: Path, opts: ImagesOptions) -> list[Path]:
    dest = workdir / ("images.pdf" if len(inputs) > 1 else f"{inputs[0].stem}.pdf")
    m = opts.margin
    with pymupdf.open() as doc:
        for path in inputs:
            data, w, h = _picture(path, opts.clean)
            if opts.page_size == "fit":
                size = (w + 2 * m, h + 2 * m)
            else:
                size = A4[::-1] if w > h else A4
            page = doc.new_page(width=size[0], height=size[1])
            k = min((size[0] - 2 * m) / w, (size[1] - 2 * m) / h, 1)  # small pictures are not blown up
            x, y = (size[0] - w * k) / 2, (size[1] - h * k) / 2
            page.insert_image(pymupdf.Rect(x, y, x + w * k, y + h * k), stream=data)
        doc.save(dest, garbage=3, deflate=True)
    return [dest]


tool = ServerTool(
    slug="jpg-to-pdf",
    extensions=(".jpg", ".jpeg", ".png", ".heic", ".heif"),
    max_files=100,
    max_mb=50,
    options=ImagesOptions,
    run=run,  # type: ignore[arg-type]
    is_available=lambda: True,
)
