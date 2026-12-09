FROM python:3.12-slim

# Ghostscript (compression), LibreOffice (Office → PDF), Tesseract with Arabic (OCR)
# and Arabic-capable fonts
# so converted documents keep their Arabic text.
RUN apt-get update && apt-get install -y --no-install-recommends \
        ghostscript libreoffice-writer libreoffice-impress libreoffice-calc \
        tesseract-ocr tesseract-ocr-ara tesseract-ocr-eng \
        fonts-noto-core fonts-noto-ui-core fonts-dejavu fonts-liberation2 fonts-kacst \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt requirements-prod.txt ./
RUN pip install --no-cache-dir -r requirements-prod.txt
COPY app ./app

# Run as an unprivileged user: the API handles untrusted uploads.
RUN useradd --create-home waraqa && mkdir -p /data && chown waraqa /data
USER waraqa
ENV DATA_DIR=/data

EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
