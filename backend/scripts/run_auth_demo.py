"""
로그인(구글·카카오)과 알림을 따로 띄워 보는 테스트 서버 (통합 전 확인용).
실제 서버는 김승환 통합 main.py 에서 include_router 로 붙인다.

    cd backend
    python scripts/run_auth_demo.py
    → 브라우저에서 http://localhost:8000/auth-demo

테스트용 설정(backend/api.env):
  GOOGLE_CLIENT_ID (구글 콘솔 '승인된 자바스크립트 원본'에 http://localhost:8000)
  KAKAO_REDIRECT_URI=http://localhost:8000/api/auth/kakao/callback (카카오 콘솔 Redirect URI 에도 등록)
  FRONTEND_URL=http://localhost:8000/auth-demo  (카카오 로그인 후 돌아올 화면)
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import uvicorn  # noqa: E402
from fastapi import FastAPI  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.responses import HTMLResponse  # noqa: E402

from fastapi.staticfiles import StaticFiles  # noqa: E402

from app import settings  # noqa: E402
from app.auth import router as auth_router  # noqa: E402
from app.notify.router import router as notify_router  # noqa: E402
from app.seatmap import router as seatmap_router  # noqa: E402

app = FastAPI(title="Airport Ready - 로그인·알림·좌석맵 테스트")
# React 개발 서버(Vite 5173 / CRA 3000)에서 쿠키를 주고받으려면 credentials 허용 + 정확한 origin 이 필요하다
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://localhost:3000"],
                   allow_credentials=True, allow_methods=["*"], allow_headers=["*"])
app.include_router(auth_router)
app.include_router(notify_router)
app.include_router(seatmap_router)

# 좌석맵 React 컴포넌트를 빌드 없이 확인하는 페이지 (/seatmap-demo). React 앱이 생기면 거기서 import 해서 쓴다.
WEB = Path(__file__).resolve().parents[2] / "web"
app.mount("/web", StaticFiles(directory=WEB), name="web")
SEATMAP_PAGE = """<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>좌석맵 테스트</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/web/seatmap/SeatMap.css">
<style>body{font-family:system-ui,sans-serif;margin:0} button[aria-pressed=true]{background:#f2b705}</style>
<script src="https://cdnjs.cloudflare.com/ajax/libs/react/18.3.1/umd/react.production.min.js"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/react-dom/18.3.1/umd/react-dom.production.min.js"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/babel-standalone/7.26.4/babel.min.js"></script>
</head><body><div id="root">불러오는 중…</div>
<script>
// web/seatmap 의 JSX 를 그대로 읽어 import/export 만 걷어내고 브라우저에서 변환해 실행한다 (확인용)
(async () => {
  const strip = (s) => s.replace(/^import .*$/gm, "").replace(/import\\.meta\\.env\\.VITE_API_BASE \\?\\? ""/g, '""')
    .replace(/^export default function/gm, "function").replace(/^export (function|const)/gm, "$1")
    .replace(/^const API = /gm, "var API = ");  // 두 파일을 이어 붙이므로 같은 이름 상수는 var 로
  const files = await Promise.all(["SeatMap.jsx", "SeatMapDemo.jsx"].map((f) => fetch("/web/seatmap/" + f).then((r) => r.text())));
  const code = "const { useEffect, useState } = React;\\n" + files.map(strip).join("\\n") +
    "\\nReactDOM.createRoot(document.getElementById('root')).render(React.createElement(SeatMapDemo));";
  new Function(Babel.transform(code, { presets: ["react"] }).code)();
})().catch((e) => { document.getElementById("root").textContent = "오류: " + e; console.error(e); });
</script></body></html>"""


@app.get("/seatmap-demo", response_class=HTMLResponse)
def seatmap_demo():
    return SEATMAP_PAGE

PAGE = """<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>로그인·알림 테스트</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<script src="https://accounts.google.com/gsi/client" async defer></script>
<style>body{font-family:system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 16px}
pre{background:#f3f3f3;padding:12px;border-radius:8px;white-space:pre-wrap}
.kakao{background:#FEE500;color:#191919;border:0;border-radius:6px;padding:10px 16px;font-weight:600;cursor:pointer;text-decoration:none;display:inline-block}
section{margin:20px 0}</style>
</head><body>
<h1>Airport Ready 로그인·알림 테스트</h1>
<p id="status">확인 중…</p>
<section>
  <div id="g_id_onload" data-client_id="__CLIENT_ID__" data-callback="onGoogle" data-auto_prompt="false"></div>
  <div class="g_id_signin" data-type="standard" data-locale="ko"></div>
</section>
<section><a class="kakao" href="/api/auth/kakao/login?next=/auth-demo">카카오로 로그인</a></section>
<section><button onclick="testNotify()">나에게 테스트 알림 보내기</button> <button onclick="logout()">로그아웃</button></section>
<pre id="out"></pre>
<script>
const out = (t) => document.getElementById('out').textContent = t;
async function show(){ const r = await fetch('/api/auth/me'); const d = r.ok ? await r.json() : null;
  document.getElementById('status').textContent = d
    ? `로그인됨: ${d.display_name || ''} (${d.auth_provider}) · 알림 수단: ${d.notify_channel === 'kakao' ? '카카오톡' : d.notify_channel === 'email' ? 'Gmail ' + d.email : '없음'}`
    : '로그인 안 됨';
  const err = new URLSearchParams(location.search).get('login_error'); if (err) out(err); }
async function onGoogle(resp){ const r = await fetch('/api/auth/google', {method:'POST', headers:{'Content-Type':'application/json'},
  body: JSON.stringify({credential: resp.credential})}); if(!r.ok) out(await r.text()); show(); }
async function testNotify(){ const r = await fetch('/api/notifications/test', {method:'POST'}); out(JSON.stringify(await r.json(), null, 2)); }
async function logout(){ await fetch('/api/auth/logout', {method:'POST'}); show(); out(''); }
show();
</script></body></html>"""


@app.get("/auth-demo", response_class=HTMLResponse)
def demo():
    return PAGE.replace("__CLIENT_ID__", settings.get("GOOGLE_CLIENT_ID") or "")


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000)
