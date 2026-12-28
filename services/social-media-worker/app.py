import hashlib
import hmac
import os
import re
import subprocess
import tempfile
from pathlib import Path
from typing import Literal

import boto3
from botocore.config import Config
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field
from PIL import Image, ImageOps

app = FastAPI(title="ANAN Social Media Safety Worker", docs_url=None, redoc_url=None)
TOKEN = os.environ.get("SOCIAL_MEDIA_WORKER_TOKEN", "")
# Public bucket: approved media only. Private bucket: quarantine objects
# (KI-091 split). PRIVATE_S3_BUCKET unset falls back to the shared bucket,
# exactly the pre-split behaviour, so existing deployments keep working.
BUCKET = os.environ.get("AWS_S3_BUCKET", "")
PRIVATE_BUCKET = os.environ.get("PRIVATE_S3_BUCKET", "")
REGION = os.environ.get("AWS_REGION", "")
# S3-compatible endpoint (Cloudflare R2: https://<ACCOUNT_ID>.r2.cloudflarestorage.com
# with AWS_REGION=auto). Unset keeps real AWS S3 virtual-hosted addressing.
ENDPOINT_URL = os.environ.get("S3_ENDPOINT_URL", "").rstrip("/")
PRIVATE_ENDPOINT_URL = os.environ.get("PRIVATE_S3_ENDPOINT_URL", "").rstrip("/")


def private_bucket() -> str:
    return PRIVATE_BUCKET or BUCKET


def public_bucket() -> str:
    return BUCKET


def s3_client(visibility: str = "private", max_attempts: int = 3):
    """boto3 S3 client for one visibility, R2-aware like the API side:
    endpoint_url plus path-style addressing when an endpoint is set."""
    endpoint = (PRIVATE_ENDPOINT_URL or ENDPOINT_URL) if visibility == "private" else ENDPOINT_URL
    config = Config(
        signature_version="s3v4",
        retries={"max_attempts": max_attempts},
        **({"s3": {"addressing_style": "path"}} if endpoint else {}),
    )
    return boto3.client("s3", region_name=REGION, endpoint_url=endpoint or None, config=config)
MAX_IMAGE_BYTES = 10 * 1024 * 1024
MAX_VIDEO_BYTES = 100 * 1024 * 1024
MAX_IMAGE_PIXELS = 40_000_000
MAX_VIDEO_SECONDS = 120
KEY_RE = re.compile(r"^social/quarantine/[A-Za-z0-9_-]{1,100}/[0-9a-f-]{36}\.(jpg|png|webp|mp4|webm)$")

class ProcessRequest(BaseModel):
    storageKey: str = Field(min_length=1, max_length=512)
    mediaType: Literal["IMAGE", "VIDEO"]
    contentType: Literal["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm"]
    sizeBytes: int | None = Field(default=None, gt=0, le=MAX_VIDEO_BYTES)

def sha256_file(path: Path, chunk_size: int = 1024 * 1024) -> str:
    """Hash a media file incrementally to avoid loading it fully into memory."""
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(chunk_size), b""):
            digest.update(chunk)
    return digest.hexdigest()


def authorized(value: str | None) -> bool:
    return bool(TOKEN) and bool(value) and hmac.compare_digest(value, TOKEN)

def run(command: list[str], timeout: int = 90) -> subprocess.CompletedProcess:
    try:
        return subprocess.run(command, check=True, capture_output=True, timeout=timeout)
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired, FileNotFoundError) as exc:
        raise HTTPException(status_code=422, detail="Media safety processing failed closed.") from exc

@app.get("/health/ready")
def ready():
    if not TOKEN or not (BUCKET or PRIVATE_BUCKET) or not REGION:
        raise HTTPException(status_code=503, detail="Worker configuration is incomplete.")
    return {"status": "ready"}

@app.post("/preview")
def preview_media(body: ProcessRequest, x_worker_token: str | None = Header(default=None)):
    if not authorized(x_worker_token):
        raise HTTPException(status_code=401, detail="Unauthorized worker request.")
    if not private_bucket() or not REGION or not KEY_RE.fullmatch(body.storageKey):
        raise HTTPException(status_code=400, detail="Invalid quarantine key.")
    if body.storageKey.split("/")[1] != "quarantine":
        raise HTTPException(status_code=400, detail="Only quarantine objects may be previewed.")
    s3 = s3_client("private", max_attempts=2)
    try:
        s3.head_object(Bucket=private_bucket(), Key=body.storageKey)
        url = s3.generate_presigned_url("get_object", Params={"Bucket": private_bucket(), "Key": body.storageKey}, ExpiresIn=60)
    except Exception as exc:
        raise HTTPException(status_code=404, detail="Quarantined media is unavailable.") from exc
    return {"previewUrl": url, "expiresInSeconds": 60}

@app.post("/process")
def process_media(body: ProcessRequest, x_worker_token: str | None = Header(default=None)):
    if not authorized(x_worker_token):
        raise HTTPException(status_code=401, detail="Unauthorized worker request.")
    if not private_bucket() or not public_bucket() or not REGION or not KEY_RE.fullmatch(body.storageKey):
        raise HTTPException(status_code=400, detail="Invalid storage configuration or quarantine key.")
    expected = {"IMAGE": {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"},
                "VIDEO": {"video/mp4": ".mp4", "video/webm": ".webm"}}
    if expected[body.mediaType].get(body.contentType) != Path(body.storageKey).suffix:
        raise HTTPException(status_code=400, detail="Media type and extension mismatch.")
    limit = MAX_IMAGE_BYTES if body.mediaType == "IMAGE" else MAX_VIDEO_BYTES
    if body.sizeBytes is not None and body.sizeBytes > limit:
        raise HTTPException(status_code=413, detail="Media exceeds its allowed size.")

    # Quarantine bytes are read from the private bucket; the sanitized
    # approved object is promoted into the public bucket.
    s3 = s3_client("private", max_attempts=3)
    s3_public = s3_client("public", max_attempts=3)
    with tempfile.TemporaryDirectory(prefix="anan-social-") as directory:
        source = Path(directory) / ("source" + Path(body.storageKey).suffix)
        output = Path(directory) / ("safe.jpg" if body.mediaType == "IMAGE" else "safe.mp4")
        try:
            s3.download_file(private_bucket(), body.storageKey, str(source))
        except Exception as exc:
            raise HTTPException(status_code=503, detail="Could not retrieve quarantined media.") from exc
        if (body.sizeBytes is not None and source.stat().st_size != body.sizeBytes) or source.stat().st_size > limit:
            raise HTTPException(status_code=422, detail="Stored media size does not match upload metadata.")

        # Malware scanner must be installed and have signatures; scanner errors block publishing.
        scan = run(["clamscan", "--no-summary", str(source)], timeout=120)
        if scan.returncode != 0:
            raise HTTPException(status_code=422, detail="Media failed malware scanning.")

        if body.mediaType == "IMAGE":
            try:
                with Image.open(source) as image:
                    image.verify()
                with Image.open(source) as image:
                    if image.width * image.height > MAX_IMAGE_PIXELS:
                        raise HTTPException(status_code=422, detail="Image dimensions exceed safety limits.")
                    image = ImageOps.exif_transpose(image).convert("RGB")
                    image.thumbnail((4096, 4096))
                    image.save(output, format="JPEG", quality=88, optimize=True, progressive=True)
            except HTTPException:
                raise
            except Exception as exc:
                raise HTTPException(status_code=422, detail="Image decode or sanitization failed.") from exc
            output_type = "image/jpeg"
            extension = ".jpg"
        else:
            probe = run(["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=codec_type,codec_name,width,height", "-of", "json", str(source)], timeout=30)
            import json
            metadata = json.loads(probe.stdout.decode("utf-8"))
            duration = float(metadata.get("format", {}).get("duration", 0))
            video_streams = [s for s in metadata.get("streams", []) if s.get("codec_type") == "video"]
            if not video_streams or duration <= 0 or duration > MAX_VIDEO_SECONDS:
                raise HTTPException(status_code=422, detail="Video duration or stream is not supported.")
            width, height = int(video_streams[0].get("width", 0)), int(video_streams[0].get("height", 0))
            if width < 1 or height < 1 or width * height > MAX_IMAGE_PIXELS:
                raise HTTPException(status_code=422, detail="Video dimensions exceed safety limits.")
            run(["ffmpeg", "-nostdin", "-v", "error", "-i", str(source), "-map", "0:v:0", "-map", "0:a:0?", "-t", str(MAX_VIDEO_SECONDS), "-vf", "scale='min(1920,iw)':-2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "25", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "-y", str(output)], timeout=240)
            output_type = "video/mp4"
            extension = ".mp4"

        if not output.exists() or output.stat().st_size == 0:
            raise HTTPException(status_code=422, detail="Sanitized media output is empty.")
        digest = sha256_file(output)
        approved_key = f"social/approved/{hashlib.sha256(body.storageKey.encode()).hexdigest()}{extension}"
        try:
            s3_public.upload_file(str(output), public_bucket(), approved_key, ExtraArgs={"ContentType": output_type, "Metadata": {"sha256": digest, "pipeline": "anan-social-v1"}})
            head = s3_public.head_object(Bucket=public_bucket(), Key=approved_key)
            if int(head.get("ContentLength", 0)) != output.stat().st_size or head.get("ContentType") != output_type:
                s3_public.delete_object(Bucket=public_bucket(), Key=approved_key)
                raise HTTPException(status_code=503, detail="Approved media verification failed.")
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=503, detail="Could not safely promote processed media.") from exc
        return {"storageKey": approved_key, "contentType": output_type, "sizeBytes": output.stat().st_size, "sha256": digest, "pipelineVersion": "anan-social-v1"}
