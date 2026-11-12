// 로그인 상태를 앱 전체에서 쓰게 해 주는 Provider (담당: 이윤성)
// 사용: <GoogleOAuthProvider clientId=...><AuthProvider><App/></AuthProvider></GoogleOAuthProvider>
//       const { user, loading, loginWithGoogle, logout } = useAuth();
import { createContext, useCallback, useContext, useEffect, useState } from "react";

// 개발 중에는 Vite proxy 로 /api → http://localhost:8000 을 넘기므로 빈 문자열이면 된다 (README 참고)
const API = import.meta.env.VITE_API_BASE ?? "";

const AuthContext = createContext(null);

async function call(path, options = {}) {
  // credentials: "include" 가 있어야 세션 쿠키(ar_session)를 주고받는다
  const res = await fetch(`${API}${path}`, { credentials: "include", ...options });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`${path} 실패 (${res.status}): ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null); // { user_id, auth_provider, email, display_name, notify_channel } 또는 null
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      setUser(await call("/api/auth/me"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // 구글 버튼이 준 credential(ID 토큰)을 백엔드에 보내 로그인한다
  const loginWithGoogle = useCallback(async (credential) => {
    const u = await call("/api/auth/google", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ credential }),
    });
    setUser(u);
    return u;
  }, []);

  const logout = useCallback(async () => {
    await call("/api/auth/logout", { method: "POST" });
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, loginWithGoogle, logout, refresh }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth 는 <AuthProvider> 안에서만 쓸 수 있습니다");
  return ctx;
}
