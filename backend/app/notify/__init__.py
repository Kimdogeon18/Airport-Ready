"""
출발·체크인 알림 (담당: 이윤성). 로그인 방식에 따라 자동으로 전달 방식을 고른다.

    구글로 로그인 → Gmail (구글이 확인한 이메일 주소)
    카카오로 로그인 → 카카오톡 '나에게 보내기' (로그인 때 받은 talk_message 동의)

| 파일 | 내용 |
|---|---|
| senders.py | 실제 보내기: send_email (SMTP), send_kakao (카카오톡), send_to_user (자동 선택) |
| messages.py | 알림 종류별 제목·본문 만들기 |
| dispatcher.py | 보낼 때가 된 알림 찾아서 보내고 결과 저장 (중복 발송 방지) |
| router.py | 알림 신청·조회·변경·해제·테스트 발송 API (/api/notifications) |

정기 실행: python scripts/send_due_notifications.py --loop   (1분마다 확인)
"""
