// 구글 로그인 버튼 (Google Identity Services, @react-oauth/google 사용)
import { GoogleLogin } from "@react-oauth/google";
import { useState } from "react";
import { useAuth } from "./AuthProvider";

export default function GoogleLoginButton({ onLoggedIn }) {
  const { loginWithGoogle } = useAuth();
  const [error, setError] = useState("");

  return (
    <div>
      <GoogleLogin
        locale="ko"
        onSuccess={async ({ credential }) => {
          setError("");
          try {
            const user = await loginWithGoogle(credential);
            onLoggedIn?.(user);
          } catch (e) {
            setError("로그인에 실패했어요. 잠시 후 다시 시도해 주세요.");
            console.error(e);
          }
        }}
        onError={() => setError("구글 로그인 창에서 문제가 생겼어요.")}
      />
      {error && <p role="alert" style={{ color: "#c0392b", marginTop: 8 }}>{error}</p>}
    </div>
  );
}
