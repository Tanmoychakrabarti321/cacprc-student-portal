import os
import uuid

import cloudinary
import cloudinary.uploader
from fastapi import HTTPException, UploadFile

MAX_UPLOAD_BYTES = 10 * 1024 * 1024
MAX_PROFILE_IMAGE_BYTES = 5 * 1024 * 1024
ALLOWED_TYPES = {
    "application/pdf": ("pdf", "raw"),
    "image/jpeg": ("jpg", "image"),
    "image/png": ("png", "image"),
}


async def read_profile_image(upload: UploadFile) -> tuple[bytes, str]:
    file_type = upload.content_type or ""
    if file_type not in {"image/jpeg", "image/png"}:
        raise HTTPException(status_code=415, detail="Only JPEG and PNG images are accepted.")

    content = await upload.read(MAX_PROFILE_IMAGE_BYTES + 1)
    if len(content) > MAX_PROFILE_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Images must be 5 MB or smaller.")

    valid_signature = (
        file_type == "image/jpeg" and content.startswith(b"\xff\xd8\xff")
    ) or (
        file_type == "image/png" and content.startswith(b"\x89PNG\r\n\x1a\n")
    )
    if not valid_signature:
        raise HTTPException(status_code=415, detail="The image content does not match its file type.")
    return content, file_type


async def store_upload(upload: UploadFile, folder: str) -> dict[str, str]:
    if not os.getenv("CLOUDINARY_URL"):
        raise HTTPException(status_code=503, detail="File uploads are not configured yet.")

    file_type = upload.content_type or ""
    if file_type not in ALLOWED_TYPES:
        raise HTTPException(status_code=415, detail="Only PDF, JPEG, and PNG files are accepted.")

    content = await upload.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Files must be 10 MB or smaller.")

    valid_signature = (
        file_type == "application/pdf" and content.startswith(b"%PDF-")
    ) or (
        file_type == "image/jpeg" and content.startswith(b"\xff\xd8\xff")
    ) or (
        file_type == "image/png" and content.startswith(b"\x89PNG\r\n\x1a\n")
    )
    if not valid_signature:
        raise HTTPException(status_code=415, detail="The file content does not match its file type.")

    extension, resource_type = ALLOWED_TYPES[file_type]
    cloudinary.config(secure=True)
    result = cloudinary.uploader.upload(
        content,
        resource_type=resource_type,
        folder=f"cacprc/{folder}",
        public_id=f"{uuid.uuid4().hex}.{extension}",
        overwrite=False,
    )
    return {
        "file_url": result["secure_url"],
        "public_id": result["public_id"],
        "resource_type": resource_type,
    }
