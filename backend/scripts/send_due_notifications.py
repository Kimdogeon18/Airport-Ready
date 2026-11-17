"""
보낼 때가 된 알림을 보낸다.

    cd backend
    python scripts/send_due_notifications.py          # 한 번 확인하고 끝 (크론·Render Cron Job 용)
    python scripts/send_due_notifications.py --loop   # 1분마다 계속 확인 (개발용)
"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.database import SessionLocal  # noqa: E402
from app.notify.dispatcher import run_due  # noqa: E402


def once():
    with SessionLocal() as db:
        stats = run_due(db)
    if any(stats.values()):
        print(time.strftime("%H:%M:%S"), stats, flush=True)
    return stats


if __name__ == "__main__":
    if "--loop" in sys.argv:
        print("알림 발송 대기 중 (1분마다 확인, 끝내려면 Ctrl+C)", flush=True)
        while True:
            once()
            time.sleep(60)
    else:
        print(once())
