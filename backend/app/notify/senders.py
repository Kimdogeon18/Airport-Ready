"""
알림 실제 전달.

Gmail (구글 로그인 사용자)
  보내는 계정은 팀 공용 Gmail 하나. 그 계정에서 2단계 인증을 켜고 '앱 비밀번호'를 만들어 api.env 에 넣는다.
  MAIL_USERNAME=보내는계정@gmail.com, MAIL_PASSWORD=앱 비밀번호 16자리, (선택) MAIL_FROM_NAME=Airport Ready

카카오톡 (카카오 로그인 사용자)
  카카오톡 '나에게 보내기' https://kapi.kakao.com/v2/api/talk/memo/default/send
  메시지 안 링크는 카카오 개발자 콘솔 > 플랫폼 > Web 에 등록한 도메인만 열린다 (FRONTEND_URL 의 도메인 등록).
"""
import json
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr

import requests
from sqlalchemy.orm import Session

from app import settings
from app.auth import kakao
from app.auth.service import AuthError
from app.models import User

KAKAO_MEMO = "https://kapi.kakao.com/v2/api/talk/memo/default/send"
TIMEOUT = 15


class SendError(Exception):
    """전달 실패. 메시지에 비밀값(토큰·비밀번호)은 넣지 않는다."""


def channel_for(user: User) -> str | None:
    """로그인 방식으로 전달 방식을 정한다. 보낼 수단이 없으면 None."""
    if user.auth_provider == "kakao":
        return "kakao" if user.kakao_token and user.kakao_token.can_send_talk() else None
    return "email" if user.email and settings.get("MAIL_USERNAME") and settings.get("MAIL_PASSWORD") else None


def send_email(to: str, subject: str, body: str, link: str | None = None) -> str:
    username, password = settings.get("MAIL_USERNAME"), settings.get("MAIL_PASSWORD")
    if not username or not password:
        raise SendError("MAIL_USERNAME / MAIL_PASSWORD 가 설정되지 않았습니다 (backend/api.env)")
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = formataddr((settings.get("MAIL_FROM_NAME", "Airport Ready"), username))
    msg["To"] = to
    msg.set_content(body + (f"\n\n자세히 보기: {link}" if link else "") + "\n\n- Airport Ready")
    host = settings.get("MAIL_SMTP_HOST", "smtp.gmail.com")
    port = int(settings.get("MAIL_SMTP_PORT", "587"))
    try:
        with smtplib.SMTP(host, port, timeout=TIMEOUT) as s:
            s.starttls(context=ssl.create_default_context())
            s.login(username, password)
            s.send_message(msg)
    except smtplib.SMTPAuthenticationError:
        raise SendError("메일 로그인 실패 (앱 비밀번호 확인)") from None
    except (smtplib.SMTPException, OSError) as e:
        raise SendError(f"메일 전송 실패: {type(e).__name__}") from None
    return f"메일 전송: {to}"


def send_kakao(db: Session, user: User, title: str, body: str, link: str | None = None) -> str:
    token = user.kakao_token
    if token is None or not token.can_send_talk():
        raise SendError("카카오톡 메시지 전송 동의가 없습니다 (카카오로 다시 로그인 필요)")
    web = link or settings.get("FRONTEND_URL", "http://localhost:5173")
    text = f"{title}\n\n{body}"
    template = {"object_type": "text", "text": text[:200], "button_title": "자세히 보기",
                "link": {"web_url": web, "mobile_web_url": web}}

    def post(access: str) -> requests.Response:
        return requests.post(KAKAO_MEMO, headers={"Authorization": f"Bearer {access}"},
                             data={"template_object": json.dumps(template, ensure_ascii=False)}, timeout=TIMEOUT)

    try:
        r = post(kakao.valid_access_token(db, token))
        if r.status_code == 401:  # 만료됐거나 해제됨 → 한 번만 갱신해서 다시
            kakao.refresh(token)
            db.commit()
            r = post(token.access_token)
    except AuthError as e:
        raise SendError(str(e)) from None
    except requests.RequestException as e:
        raise SendError(f"카카오 연결 실패: {type(e).__name__}") from None
    if r.status_code != 200 or r.json().get("result_code") != 0:
        code = r.json().get("code") if r.headers.get("content-type", "").startswith("application/json") else None
        if code == -501:
            raise SendError("카카오톡에서 이 계정의 메시지 발송을 허용하지 않았어요. "
                            "휴대폰 카카오톡에서 사용하는 계정과 카카오톡 이용 상태를 확인해 주세요. (-501)")
        raise SendError(f"카카오톡 전송 실패 ({r.status_code}, code {code})")
    return "카카오톡 나에게 보내기 성공"


def send_to_user(db: Session, user: User, title: str, body: str, link: str | None = None) -> tuple[str, str]:
    """로그인 방식에 맞는 수단으로 보낸다. (전달 방식, 결과 메시지)를 돌려주고 실패하면 SendError."""
    ch = channel_for(user)
    if ch == "kakao":
        return ch, send_kakao(db, user, title, body, link)
    if ch == "email":
        return ch, send_email(user.email, title, body, link)
    raise SendError("알림을 받을 수단이 없습니다 (이메일 또는 카카오톡 동의 필요)")
