import { useState } from "react";
import { useAuth } from "../../context/AuthContext";
import "./Login.css";
import "../common/Modais.css";
import { useNavigate } from "react-router-dom";
import EsqueciSenhaModal from "../../components/EsqueciSenhaModal";
import { useToast } from '../../hooks/useToast';
import { LIMITS, bloquearEspaco, sanitizeEmail, sanitizePassword } from '../../hooks/useBlockEmojis';
import ToastContainer from '../../components/Toast';
import logoImg from "../../assets/logo.jpeg";
import logo2Img from "../../assets/logo2.png";
import { irParaInicio } from "../../utils/inicio";

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const { toasts, showToast, dismissToast } = useToast();

  const [form, setForm] = useState({ email: "", senha: "" });
  const [showSenha, setShowSenha] = useState(false);
  const [showEsqueciModal, setShowEsqueciModal] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [erros, setErros] = useState({ email: "", senha: "" });

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const { name, value } = e.target;
    const filtered = name === "senha" ? sanitizePassword(value) : sanitizeEmail(value);
    setForm((prev) => ({ ...prev, [name]: filtered }));
  }

  function irParaDestino() {
    const destino = sessionStorage.getItem("posLoginDestino");
    sessionStorage.removeItem("posLoginDestino");
    navigate(destino || "/");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErros({ email: "", senha: "" });
    let valido = true;
    if (!form.email) { setErros(e => ({ ...e, email: "E-mail é obrigatório" })); valido = false; }
    if (!form.senha) { setErros(e => ({ ...e, senha: "Senha é obrigatória" })); valido = false; }
    if (!valido) return;

    setCarregando(true);
    try {
      const { usuario, is_admin_login } = await login(form.email, form.senha);
      if (is_admin_login) {
        localStorage.setItem('is_admin_login', 'true');
      } else {
        localStorage.removeItem('is_admin_login');
      }
      showToast("sucesso", `Bem-vindo(a) de volta, ${usuario?.nome ?? ""}!`);
      setTimeout(irParaDestino, 1500);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      showToast("erro", msg || "E-mail ou senha incorretos.");
    } finally {
      setCarregando(false);
    }
  }

  return (
    <div className="login-page">
      {showEsqueciModal && (
        <EsqueciSenhaModal onClose={() => setShowEsqueciModal(false)} />
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />

      <div className="left">
        <div className="left-bg" />
        <div className="circle circle-1" />
        <div className="circle circle-2" />
        <div className="circle circle-3" />
        <button className="btn-back" aria-label="Voltar" onClick={() => navigate(-1)}>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <div className="logo-wrap">
          <img
            className="logo-img"
            src={logoImg}
            alt="Logo do Mercadins"
            title="Voltar ao início"
            onClick={irParaInicio}
          />
          <span className="logo-tagline">Seu mercado inteligente</span>
        </div>
      </div>

      <div className="right">
        <div className="form-card">
          <div className="mobile-logo">
            <img className="mobile-logo-img" src={logo2Img} alt="Mercadins"
              title="Voltar ao início" onClick={irParaInicio} />
          </div>
          <div className="form-header">
            <h1>
              Bem-vindo<br />de volta!
            </h1>
            <p>Acesse a sua conta abaixo.</p>
          </div>

          <form onSubmit={handleSubmit} noValidate>
            <div className="field">
              <input
                type="email"
                name="email"
                placeholder="E-mail:"
                autoComplete="email"
                maxLength={LIMITS.email}
                onKeyDown={bloquearEspaco}
                value={form.email}
                onChange={handleChange}
                required
                aria-invalid={!!erros.email}
                aria-describedby={erros.email ? "email-error" : undefined}
              />
              {erros.email && <span id="email-error" className="field-error" role="alert">{erros.email}</span>}
              <span className="field-icon-login">
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                  <polyline points="22,6 12,13 2,6" />
                </svg>
              </span>
            </div>

            <div className="field">
              <input
                type={showSenha ? "text" : "password"}
                name="senha"
                placeholder="Senha:"
                autoComplete="current-password"
                maxLength={LIMITS.senha}
                onKeyDown={bloquearEspaco}
                value={form.senha}
                onChange={handleChange}
                required
                aria-invalid={!!erros.senha}
                aria-describedby={erros.senha ? "senha-error" : undefined}
              />
              {erros.senha && <span id="senha-error" className="field-error" role="alert">{erros.senha}</span>}
              <span className="field-icon-login">
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              </span>
              <button
                type="button"
                className="toggle-senha"
                aria-label={showSenha ? 'Ocultar senha' : 'Mostrar senha'}
                onClick={() => setShowSenha((v) => !v)}
              >
                {showSenha ? (
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                    <line x1="1" y1="1" x2="23" y2="23" />
                  </svg>
                ) : (
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
            </div>

            <button
              type="button"
              className="forgot"
              onClick={() => setShowEsqueciModal(true)}
            >
              Esqueci minha senha
            </button>

            <button type="submit" className="btn btn-secondary" disabled={carregando}>
              {carregando ? (
                <span className="login-spinner" />
              ) : (
                "Login"
              )}
            </button>

            <div className="divider">ou</div>

            <button
              type="button"
              className="btn btn-primary"
              onClick={() => navigate("/auth/register")}
            >
              Cadastrar-se
            </button>
          </form>

          <div className="badge">
            <span />
            Conexão segura e criptografada
          </div>
        </div>
      </div>
    </div>
  );
}