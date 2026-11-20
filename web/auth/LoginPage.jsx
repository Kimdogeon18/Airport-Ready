// 로그인 화면 예시. 디자인은 메인 화면 담당(김승환)과 맞춰서 바꾸면 된다.
import { useAuth } from "./AuthProvider";
import GoogleLoginButton from "./GoogleLoginButton";
import KakaoLoginButton from "./KakaoLoginButton";

export default function LoginPage({ onLoggedIn }) {
  const { user, loading, logout } = useAuth();

  if (loading) return <p>확인 중…</p>;

  if (user) {
    return (
      <div>
        <p>{user.display_name || user.email} 님, 로그인되어 있어요.</p>
        <button onClick={logout}>로그아웃</button>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 360, margin: "80px auto", textAlign: "center" }}>
      <h1>Airport Ready</h1>
      <p>구글 또는 카카오 계정으로 로그인하고 내 항공편과 알림을 저장하세요.</p>
      <div style={{ display: "inline-block", marginTop: 16 }}>
        <GoogleLoginButton onLoggedIn={onLoggedIn} />
      </div>
      <div style={{ marginTop: 12 }}>
        <KakaoLoginButton />
      </div>
      <p style={{ fontSize: 13, color: "#666", marginTop: 16 }}>
        구글로 로그인하면 Gmail로, 카카오로 로그인하면 카카오톡으로 출발·체크인 알림을 받아요.
      </p>
    </div>
  );
}
