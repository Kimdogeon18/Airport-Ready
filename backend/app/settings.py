"""
설정 값 읽기. backend/.env(각자 DB 주소 등) → API_ENV_FILE 이 가리키는 파일 → 팀 공용 backend/api.env 순서.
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
