// 로그인해야 볼 수 있는 화면을 감싼다. 로그인 안 했으면 로그인 화면을 대신 보여 준다.
// 예: <RequireLogin><MyTripsPage/></RequireLogin>
import { useAuth } from "./AuthProvider";
import LoginPage from "./LoginPage";

export default function RequireLogin({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <p>확인 중…</p>;
  return user ? children : <LoginPage />;
}
