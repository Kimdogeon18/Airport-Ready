// 카카오 로그인 버튼. 카카오 로그인 페이지로 이동했다가 서버(/api/auth/kakao/callback)를 거쳐 지금 화면으로 돌아온다.
// 카카오로 로그인한 사용자는 알림을 카카오톡 '나에게 보내기'로 받는다 (구글 로그인은 Gmail).
const API = import.meta.env.VITE_API_BASE ?? "";

export default function KakaoLoginButton({ next }) {
  const back = next ?? window.location.pathname;
  return (
    <a
      href={`${API}/api/auth/kakao/login?next=${encodeURIComponent(back)}`}
      style={{ display: "inline-block", background: "#FEE500", color: "#191919", borderRadius: 6,
               padding: "10px 16px", fontWeight: 600, textDecoration: "none" }}
    >
      카카오로 로그인
    </a>
  );
}
