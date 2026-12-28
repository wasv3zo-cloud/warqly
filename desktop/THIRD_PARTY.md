# Third-party software in Warqly

Warqly itself is licensed under AGPL-3.0 (see `LICENSE`). Its installer also carries the programs and
libraries below, unmodified. Python packages keep their own licence files inside
`resources/runtime/Lib/site-packages`; Electron's and Chromium's are in `LICENSE.electron.txt` and
`LICENSES.chromium.html`.

## Programs

| Component | Version | Licence | Source |
|---|---|---|---|
| Electron (with Chromium and Node.js) | 45.8.2 | MIT and others | https://github.com/electron/electron |
| Python | 3.12 | PSF-2.0 | https://github.com/python/cpython |
| Ghostscript | 10.08.0 | AGPL-3.0-or-later | https://github.com/ArtifexSoftware/ghostpdl |
| Tesseract OCR and its `ara`, `eng`, `osd` data | 5.5 | Apache-2.0 | https://github.com/tesseract-ocr/tesseract |

## Python packages

| Package | Version | Licence |
|---|---|---|
| PyMuPDF (with MuPDF) | 1.28.2 | AGPL-3.0 — source: https://github.com/pymupdf/PyMuPDF, https://github.com/ArtifexSoftware/mupdf |
| pikepdf (with qpdf) | 10.18.0 | MPL-2.0 (qpdf: Apache-2.0) — source: https://github.com/pikepdf/pikepdf, https://github.com/qpdf/qpdf |
| FastAPI, annotated-doc, Pydantic, pydantic-core, typing-inspection, AnyIO, h11, annotated-types | see `*.dist-info` | MIT |
| Starlette, Uvicorn, Click, idna, lxml | see `*.dist-info` | BSD-3-Clause |
| SQLAlchemy, openpyxl, et-xmlfile, python-docx, python-pptx, comtypes | see `*.dist-info` | MIT |
| XlsxWriter | 3.2.0 | BSD-2-Clause |
| Pillow | 13.0.0 | MIT-CMU |
| pillow-heif | 1.9.0 | BSD-3-Clause (its Windows build carries libheif and libde265, LGPL-3.0, and x265, GPL-2.0) |
| python-multipart | 0.0.37 | Apache-2.0 |
| packaging | 26.3 | Apache-2.0 or BSD-2-Clause |
| greenlet | 3.5.6 | MIT and PSF-2.0 |
| typing-extensions | 4.16.0 | PSF-2.0 |

## Native libraries (from conda-forge builds)

| Library | Licence |
|---|---|
| Leptonica, OpenJPEG, LZ4 | BSD-2-Clause |
| libwebp, libssh2, libarchive, Zstandard | BSD |
| OpenSSL 3, Lerc | Apache-2.0 |
| curl, libxml2, Expat, libffi, giflib, libdeflate, libpsl, MIT Kerberos | MIT or MIT-style |
| libjpeg-turbo | IJG, BSD-3-Clause and zlib |
| libpng, zlib | libpng, zlib |
| libtiff | libtiff (MIT-style) |
| ICU | Unicode-3.0 |
| liblzma (XZ) | 0BSD |
| bzip2 | bzip2-1.0.6 |
| GNU libiconv | LGPL-2.1-or-later — source: https://www.gnu.org/software/libiconv/ |
| LZO | GPL-2.0-or-later — source: https://www.oberhumer.com/opensource/lzo/ |
| SQLite | public domain |
| Tcl/Tk | TCL |
| Microsoft Visual C++ runtime | Microsoft redistributable terms |

## Interface

| Package | Licence |
|---|---|
| Next.js, React, pdf-lib, fontkit, JSZip | MIT |
| pdf.js | Apache-2.0 |
| IBM Plex Sans Arabic, Reem Kufi (fonts) | OFL-1.1 |
