"""외부 API 공통: 키 읽기, 공공데이터포털 호출, 응답에서 item 목록 꺼내기."""
import os
from pathlib import Path

import requests
from dotenv import load_dotenv

BACKEND = Path(__file__).resolve().parents[2]
load_dotenv(BACKEND / ".env")
# API 키: API_ENV_FILE 이 가리키는 파일 → 없으면 저장소에 있는 팀 공용 backend/api.env
load_dotenv(os.getenv("API_ENV_FILE") or BACKEND / "api.env", override=False)

TIMEOUT = 15


class ExternalApiError(RuntimeError):
    """외부 API 가 실패했을 때. 메시지에 키는 넣지 않는다."""


def key(name: str) -> str:
    value = os.getenv(name, "").strip()
    if not value:
        raise ExternalApiError(f"{name} 키가 비어 있습니다 (API_ENV_FILE 또는 .env 확인)")
    return value


def data_go_kr(url: str, key_name: str, params: dict | None = None, num_of_rows: int = 100, page_no: int = 1) -> dict:
    """공공데이터포털 API 를 JSON 으로 호출하고 body 를 돌려준다.

    data.go.kr 은 승인 안 된 키에도 200 이나 403 을 주고 본문에 오류를 담기도 해서 resultCode 까지 확인한다.
    """
    k = key(key_name)
    query = {"serviceKey": k, "type": "json", "numOfRows": num_of_rows, "pageNo": page_no, **(params or {})}
    try:
        r = requests.get(url, params=query, timeout=TIMEOUT)
    except requests.RequestException as e:
        raise ExternalApiError(f"{url} 연결 실패: {type(e).__name__}") from None
    text = r.text.replace(k, "***")
    if "OpenAPI_ServiceResponse" in text or r.status_code != 200:
        raise ExternalApiError(f"{url} 오류 {r.status_code}: {text[:200]}")
    data = r.json()["response"]
    if data["header"]["resultCode"] != "00":
        raise ExternalApiError(f"{url} 오류 {data['header']}")
    return data["body"]


def items(body: dict) -> list[dict]:
    """body.items 가 list 이거나 {"item": list|dict} 이거나 빈 문자열인 경우를 모두 list 로 맞춘다."""
    it = body.get("items")
    if isinstance(it, dict):
        it = it.get("item")
    if isinstance(it, dict):
        return [it]
    return it or []


def all_pages(url: str, key_name: str, params: dict | None = None, page_size: int = 100, max_pages: int = 30) -> list[dict]:
    """totalCount 만큼 페이지를 넘기며 모두 가져온다.

    한국공항공사(B551178)는 numOfRows 가 100 을 넘으면 HTTP_ERROR 를 준다. 인천공항은 크게 받으면 시간 초과(503)가 나기 쉽다.
    호출 수가 개발계정 일일 한도(API 마다 1,000~10,000)를 쓰므로 되도록 필터 파라미터로 줄여서 부른다.
    """
    out, page = [], 1
    while page <= max_pages:
        body = data_go_kr(url, key_name, params, num_of_rows=page_size, page_no=page)
        got = items(body)
        out += got
        if not got or len(out) >= int(body.get("totalCount") or 0):
            break
        page += 1
    return out
