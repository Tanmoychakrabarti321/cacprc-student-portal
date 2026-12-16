import hashlib
import hmac
import os
from datetime import datetime, timedelta, timezone

from dotenv import load_dotenv
from jose import JWTError, jwt
from pwdlib import PasswordHash

load_dotenv()

JWT_SECRET = os.getenv("JWT_SECRET")
if not JWT_SECRET or len(JWT_SECRET) < 32 or JWT_SECRET == "replace-with-a-long-random-secret":
    raise RuntimeError("Set JWT_SECRET to a unique random value of at least 32 characters in .env.")

JWT_ALGORITHM = "HS256"
PASSWORD_HASHER = PasswordHash.recommended()


def hash_password(password: str) -> str:
    return PASSWORD_HASHER.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    return PASSWORD_HASHER.verify(password, password_hash)


def hash_aadhaar_number(aadhaar_number: str) -> str:
    return hmac.new(
        JWT_SECRET.encode("utf-8"),
        b"student-aadhaar:" + aadhaar_number.encode("ascii"),
        hashlib.sha256,
    ).hexdigest()


def create_access_token(user_id: int) -> str:
    expires = datetime.now(timezone.utc) + timedelta(minutes=int(os.getenv("JWT_EXPIRE_MINUTES", "60")))
    return jwt.encode({"sub": str(user_id), "exp": expires}, JWT_SECRET, algorithm=JWT_ALGORITHM)


def decode_access_token(token: str) -> int | None:
    try:
        subject = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM]).get("sub")
        return int(subject) if subject else None
    except (JWTError, ValueError):
        return None
