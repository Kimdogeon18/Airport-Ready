# 로그인 화면 모듈 (React) — 구글 · 카카오

담당: 이윤성. 통합(김승환)할 때 이 폴더를 React 앱의 `src/auth/` 로 복사해서 쓴다.

| 파일 | 내용 |
|---|---|
| `AuthProvider.jsx` | 로그인 상태(`useAuth()` → `user`, `loading`, `loginWithGoogle`, `logout`) |
| `GoogleLoginButton.jsx` | 구글 로그인 버튼 (Google Identity Services) → 알림은 Gmail |
| `KakaoLoginButton.jsx` | 카카오 로그인 버튼 (서버로 이동했다가 돌아옴) → 알림은 카카오톡 |
| `LoginPage.jsx` | 로그인 화면 예시 |
| `RequireLogin.jsx` | 로그인해야 보이는 화면 감싸기 |

## 붙이는 방법

1. 설치: `npm install @react-oauth/google`
2. `.env` (React 앱 폴더): `VITE_GOOGLE_CLIENT_ID=...apps.googleusercontent.com` (backend/api.env 의 GOOGLE_CLIENT_ID 와 같은 값)
3. `main.jsx`:
   ```jsx
   import { GoogleOAuthProvider } from "@react-oauth/google";
   import { AuthProvider } from "./auth/AuthProvider";

   <GoogleOAuthProvider clientId={import.meta.env.VITE_GOOGLE_CLIENT_ID}>
     <AuthProvider>
       <App />
     </AuthProvider>
   </GoogleOAuthProvider>
   ```
4. `vite.config.js` — API 를 같은 주소처럼 보이게 해서 쿠키 문제를 없앤다:
   ```js
   export default defineConfig({
     plugins: [react()],
     server: { proxy: { "/api": "http://localhost:8000" } },
   });
   ```
5. 화면에서: `const { user } = useAuth();` → `user?.display_name`, `user?.notify_channel`("email"·"kakao")
6. 카카오 로그인 실패 시 돌아온 주소에 `?login_error=...` 가 붙는다. 로그인 화면에서 보여 주면 된다.

## 백엔드

`backend/app/auth/` — `POST /api/auth/google`, `GET /api/auth/kakao/login`, `GET /api/auth/me`, `POST /api/auth/logout`.
알림 API 는 `backend/app/notify/` (`/api/notifications`).
통합 main.py 에 `app.include_router(auth_router)`, `app.include_router(notify_router)` (`from app.notify.router import router as notify_router`) 두 줄. 다른 기능 API 에서 로그인 사용자가 필요하면 `Depends(current_user)`.

## 구글 콘솔 설정 (OAuth 클라이언트 ID, 웹 애플리케이션)

승인된 자바스크립트 원본: `http://localhost:5173`, `http://localhost:8000`(테스트 페이지), 배포 후 Render 주소
