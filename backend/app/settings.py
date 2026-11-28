"""
설정 값 읽기. 프로세스 환경 변수 → backend/.env → API_ENV_FILE 지정 경로 또는 로컬 backend/api.env 순서.
먼저 읽은 값이 우선이다(override=False).
"""
import os
from pathlib import Path

from dotenv import load_dotenv

BACKEND = Path(__file__).resolve().parent.parent
load_dotenv(BACKEND / ".env")
load_dotenv(os.getenv("API_ENV_FILE") or BACKEND / "api.env", override=False)


def get(name: str, default: str = "") -> str:
    return os.getenv(name, default).strip()


def secure_cookies() -> bool:
    return get("COOKIE_SECURE") == "1" or get("FRONTEND_URL").lower().startswith("https://")
