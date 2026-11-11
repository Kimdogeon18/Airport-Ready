import Panel from '../components/Panel.jsx'

export default function Login() {
  return (
    <Panel title="계정 로그인">
      <div className="login-fields">
        <label>
          이메일
          <input type="email" autoComplete="email" />
        </label>
        <label>
          비밀번호
          <input type="password" autoComplete="current-password" />
        </label>
        <button className="button" type="button" disabled>로그인</button>
        <button className="button secondary" type="button" disabled>Google 계정으로 로그인</button>
        <p className="field-help">계정 로그인 기능은 준비 중이에요.</p>
      </div>
    </Panel>
  )
}
