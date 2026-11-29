import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../../hooks/useToast';
import { removeEmojis, removeSpecialChars, removeSpecialCharsEmail, bloquearEspaco } from '../../hooks/useBlockEmojis';
import { api } from '../../services/api';
import ToastContainer from '../../components/Toast';
import AceiteTermos from '../../components/AceiteTermos/AceiteTermos';
import './RegistrarMercado.css';
import { useAuth } from '../../context/AuthContext';
import logoImg from '../../assets/logo.jpeg';
import { irParaInicio } from '../../utils/inicio';
import {
  obterEnderecoPorLocalizacao,
  ErroLocalizacao,
  localizacaoDisponivel,
} from '../../utils/geolocalizacao';
import {
  IconShoppingCart,
  IconStore,
  IconLeaf,
  IconSprout,
  IconBread,
  IconBottle,
  IconCutlery,
  IconTruck,
} from '../../components/Icons';

interface Form {
  nome: string;
  email: string;
  telefone: string;
  cnpj: string;
  descricao: string;
  cep: string;
  estado: string;
  cidade: string;
  bairro: string;
  rua: string;
}

const TIPOS_LOJA = [
  { id: 'mercado', nome: 'Mercado', icone: IconShoppingCart },
  { id: 'hortifruti', nome: 'Hortifruti', icone: IconLeaf },
  { id: 'acougue', nome: 'Açougue', icone: IconCutlery },
  { id: 'padaria', nome: 'Padaria', icone: IconBread },
  { id: 'bebidas', nome: 'Bebidas', icone: IconBottle },
  { id: 'organicos', nome: 'Orgânicos', icone: IconSprout },
  { id: 'conveniencia', nome: 'Conveniência', icone: IconStore },
];

const DIAS = [
  { id: '1', nome: 'Segunda' }, { id: '2', nome: 'Terça' }, { id: '3', nome: 'Quarta' },
  { id: '4', nome: 'Quinta' }, { id: '5', nome: 'Sexta' }, { id: '6', nome: 'Sábado' },
  { id: '0', nome: 'Domingo' },
];

function FieldIcon({ children }: { children: React.ReactNode }) {
  return <span className="field-icon-register">{children}</span>;
}

export default function RegistrarMercado() {
  const navigate = useNavigate();
  const { refreshMercados } = useAuth();
  const { toasts, showToast, dismissToast } = useToast();
  const [salvando, setSalvando] = useState(false);
  const [buscandoCep, setBuscandoCep] = useState(false);
  const [localizando, setLocalizando] = useState(false);
  const [categorias, setCategorias] = useState<string[]>([]);
  // O retorno do Asaas NÃO vem de callback.successUrl (redirecionamento
  // instável): esta flag apenas retoma a tela de status nesta aba. A
  // confirmação real sempre vem do backend (webhook + polling de minhaAssinatura).
  const [aguardandoPagamento, setAguardandoPagamento] = useState(
    () => localStorage.getItem('aguardandoPagamento') === '1'
  );
  const [urlPagamento, setUrlPagamento] = useState<string | null>(null);
  const [statusAtual, setStatusAtual] = useState<'pendente' | 'ativa' | 'erro' | null>(null);
  // 'aba' = usuário fechou a aba do Asaas sem confirmar;
  // 'cobranca' = o Asaas recusou/expirou a cobrança (FAILED/EXPIRED/DELETED).
  const [naoConcluido, setNaoConcluido] = useState<'aba' | 'cobranca' | null>(null);
  const janelaAsaasRef = useRef<Window | null>(null);

  function fecharAbaAsaas() {
    try { janelaAsaasRef.current?.close(); } catch { /* aba já fechada */ }
    janelaAsaasRef.current = null;
  }

  // Abre o checkout do Asaas em NOVA ABA e guarda a referência para:
  //  • fechá-la sozinha quando o backend confirmar o pagamento;
  //  • detectar se o usuário a fechou sem pagar (nunca vira "aprovado").
  function abrirCheckout() {
    if (!urlPagamento) return;
    const aba = window.open(urlPagamento, '_blank');
    if (aba) janelaAsaasRef.current = aba;
    setNaoConcluido(null);
    setStatusAtual('pendente');
  }

  function alternarCategoria(id: string) {
    setCategorias(atual =>
      atual.includes(id) ? atual.filter(c => c !== id) : [...atual, id]
    );
  }

  const [horario, setHorario] = useState<Record<string, [string, string] | null>>({
    '1': ['08:00', '18:00'], '2': ['08:00', '18:00'], '3': ['08:00', '18:00'],
    '4': ['08:00', '18:00'], '5': ['08:00', '18:00'],
  });

  function alternarDia(dia: string) {
    setHorario(h => ({ ...h, [dia]: h[dia] ? null : ['08:00', '18:00'] }));
  }

  function setHora(dia: string, campo: 0 | 1, valor: string) {
    setHorario(h => {
      const faixa = h[dia] ?? ['08:00', '18:00'];
      const nova: [string, string] = [faixa[0], faixa[1]];
      nova[campo] = valor;
      return { ...h, [dia]: nova };
    });
  }

  const [planoSelecionado, setPlanoSelecionado] = useState<{ id?: string; nome: string; cobranca: string } | null>(() => {
    try {
      const salvo = localStorage.getItem('planoSelecionado');
      return salvo ? JSON.parse(salvo) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    function atualizarPlano() {
      try {
        const salvo = localStorage.getItem('planoSelecionado');
        setPlanoSelecionado(salvo ? JSON.parse(salvo) : null);
      } catch {
        setPlanoSelecionado(null);
      }
    }
    atualizarPlano();
    window.addEventListener('storage', atualizarPlano);
    return () => window.removeEventListener('storage', atualizarPlano);
  }, []);

  // Só os códigos comerciais são aceitos pelo checkout. Qualquer valor
  // diferente (armazenamento corrompido/antigo) NÃO cai silenciosamente no
  // plano "basico": o usuário volta para a escolha de planos.
  const planoId = ['basico', 'profissional'].includes(planoSelecionado?.id ?? '')
    ? planoSelecionado!.id!
    : null;

  // Sem plano escolhido não há o que cobrar: volta para a seleção de planos
  // em vez de usar silenciosamente o plano padrão (basico → R$ 79).
  useEffect(() => {
    if (!aguardandoPagamento && (!planoSelecionado || !planoId)) {
      navigate('/planos', { replace: true });
    }
  }, [aguardandoPagamento, planoSelecionado, planoId, navigate]);

  const [form, setForm] = useState<Form>({
    nome: '', email: '', telefone: '', cnpj: '', descricao: '',
    cep: '', estado: '', cidade: '', bairro: '', rua: '',
  });
  const [wallet, setWallet] = useState('');

  const [formEntrega, setFormEntrega] = useState({
    entrega: true,
    retirada: true,
    taxa: '',
    minimo: '',
  });

  const [aceite, setAceite] = useState(false);
  const [erroAceite, setErroAceite] = useState('');

  function dadosEntrega() {
    const valor = (v: string) => {
      const n = Number(String(v).replace(',', '.'));
      return Number.isFinite(n) && n > 0 ? n : 0;
    };
    return {
      taxa_entrega: formEntrega.entrega ? valor(formEntrega.taxa) : 0,
      pedido_minimo: formEntrega.entrega ? valor(formEntrega.minimo) : 0,
      oferece_entrega: formEntrega.entrega,
      oferece_retirada: formEntrega.retirada,
    };
  }

  function set(campo: keyof Form, valor: string) {
    setForm(f => ({ ...f, [campo]: valor }));
  }

  function formatarCNPJ(v: string) {
    return v.replace(/\D/g, '')
      .replace(/(\d{2})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1/$2')
      .replace(/(\d{4})(\d{1,2})$/, '$1-$2')
      .slice(0, 18);
  }

  function formatarTelefone(v: string) {
    return v.replace(/\D/g, '')
      .replace(/(\d{2})(\d)/, '($1) $2')
      .replace(/(\d{5})(\d{4})$/, '$1-$2')
      .slice(0, 15);
  }

  function formatarCEP(v: string) {
    return v.replace(/\D/g, '')
      .replace(/(\d{5})(\d)/, '$1-$2')
      .slice(0, 9);
  }

  const enderecoPeloCep = useRef(false);

  const buscarCEP = useCallback(async (auto = false) => {
    const cep = form.cep.replace(/\D/g, '');
    if (cep.length !== 8) {
      if (!auto) showToast('erro', 'CEP deve ter 8 dígitos.');
      return;
    }
    setBuscandoCep(true);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
      const data = await res.json();
      if (data.erro) return showToast('erro', 'CEP não encontrado.');
      setForm(f => ({
        ...f,
        estado: data.uf,
        cidade: data.localidade,
        bairro: data.bairro,
        rua: data.logradouro,
      }));
      enderecoPeloCep.current = true;
      showToast('sucesso', 'Endereço preenchido automaticamente!');
    } catch {
      showToast('erro', 'Erro ao buscar CEP.');
    } finally {
      setBuscandoCep(false);
    }
  }, [form.cep, showToast]);

  const cepJaBuscado = useRef<string | null>(form.cep.replace(/\D/g, '') || null);
  useEffect(() => {
    const digitos = form.cep.replace(/\D/g, '');
    if (digitos.length !== 8 || digitos === cepJaBuscado.current) return;
    cepJaBuscado.current = digitos;
    void buscarCEP(true);
  }, [form.cep, buscarCEP]);

  async function usarLocalizacao() {
    if (localizando) return;
    setLocalizando(true);
    try {
      const achado = await obterEnderecoPorLocalizacao();
      const cepFormatado = achado.cep ? formatarCEP(achado.cep) : '';
      setForm((atual) => ({
        ...atual,
        cep: cepFormatado || atual.cep,
        estado: achado.estado || atual.estado,
        cidade: achado.cidade || atual.cidade,
        bairro: achado.bairro || atual.bairro,
        rua: achado.rua || atual.rua,
      }));
      if (achado.cep) {
        cepJaBuscado.current = achado.cep.replace(/\D/g, '');
      }
      enderecoPeloCep.current = true;
      showToast(
        'sucesso',
        'Endereço aproximado preenchido pela localização. Confira o número.'
      );
    } catch (erro) {
      showToast(
        'erro',
        erro instanceof ErroLocalizacao
          ? erro.message
          : 'Não foi possível usar sua localização agora. Digite o CEP manualmente.'
      );
    } finally {
      setLocalizando(false);
    }
  }

  function horarioEnvioLocal() {
    return Object.fromEntries(
      Object.entries(horario).filter(([, faixa]) => faixa !== null) as [string, [string, string]][]
    );
  }

  async function criarCheckout() {
    // Sem plano válido não há o que cobrar: não envia "basico" por engano —
    // volta para a escolha de planos (defesa extra do efeito acima).
    if (!planoId) {
      showToast('erro', 'Plano não identificado. Escolha um plano para continuar.');
      navigate('/planos');
      return;
    }

    // Abre a aba em branco JÁ NO CLIQUE (antes de qualquer await) para não
    // ser bloqueada pelo popup blocker; ela só navega quando o Asaas devolver
    // a URL. Em caso de falha, a aba em branco é fechada.
    const aba = window.open('about:blank', '_blank');

    let checkout: Awaited<ReturnType<typeof api.criarCheckout>>;
    try {
      checkout = await api.criarCheckout({
        codigo_plano: planoId,
        ciclo: planoSelecionado?.cobranca === 'anual' ? 'anual' : 'mensal',
        mercado: {
          nome: form.nome,
          email: form.email,
          telefone: form.telefone.replace(/\D/g, ''),
          cnpj: form.cnpj.replace(/\D/g, ''),
          descricao: form.descricao.trim(),
          cep: form.cep.replace(/\D/g, ''),
          estado: form.estado,
          cidade: form.cidade,
          bairro: form.bairro,
          rua: form.rua,
          plano: planoId,
          categorias,
          horario: horarioEnvioLocal(),
          ...dadosEntrega(),
          aceite_termos: aceite,
          asaas_wallet_id: wallet.trim() || null,
        },
      });
    } catch (erro) {
      try { aba?.close(); } catch { /* aba já fechada */ }
      throw erro;
    }

    if (!checkout?.urlCheckout) {
      try { aba?.close(); } catch { /* aba já fechada */ }
      if (checkout?.mercado) {
        localStorage.removeItem('aguardandoPagamento');
        showToast('sucesso', checkout.mensagem || 'Sua loja já está ativa.');
        await refreshMercados();
        const idM = checkout.mercado.id_mercado;
        setTimeout(() => navigate(idM ? `/vendedor/mercado/${idM}` : '/vendedor'), 1200);
        return;
      }
      throw new Error(checkout?.mensagem || checkout?.erro || 'Link de pagamento não recebido.');
    }
    localStorage.setItem('aguardandoPagamento', '1');
    setUrlPagamento(checkout.urlCheckout);
    setStatusAtual('pendente');
    setNaoConcluido(null);
    setAguardandoPagamento(true);

    // A página original NUNCA sai da tela: o pagamento roda na nova aba e o
    // status é atualizado aqui por polling do backend (webhook do Asaas).
    if (aba && !aba.closed) {
      aba.location.href = checkout.urlCheckout;
      janelaAsaasRef.current = aba;
    } else {
      janelaAsaasRef.current = null;
      // Popup bloqueado/fechado: urlPagamento fica salva e o botão
      // "Ir para o pagamento" da tela de status abre a aba na próxima ação.
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.nome || !form.email || !form.telefone || !form.cnpj || !form.cep || !form.estado || !form.cidade || !form.bairro || !form.rua)
      return showToast('erro', 'Preencha todos os campos.');

    if (categorias.length === 0)
      return showToast('erro', 'Escolha ao menos um tipo de loja.');

    if (!formEntrega.entrega && !formEntrega.retirada)
      return showToast('erro', 'Escolha entrega, retirada ou as duas formas.');

    if (!aceite) {
      setErroAceite(
        'Para continuar, marque a caixa confirmando que leu e aceita os Termos de Uso e a Política de Privacidade.'
      );
      return showToast(
        'erro',
        'É necessário aceitar os Termos de Uso e a Política de Privacidade.'
      );
    }
    setErroAceite('');

    const horarioEnvio = horarioEnvioLocal();
    const diaRuim = Object.values(horarioEnvio).find(f => !f[0] || !f[1] || f[0] === f[1]);
    if (diaRuim)
      return showToast('erro', 'Confira o horário: abertura e fechamento precisam ser diferentes.');

    if (wallet.trim() && !/^[A-Za-z0-9_-]{4,64}$/.test(wallet.trim()))
      return showToast('erro', 'Wallet ID do Asaas inválido (confira o valor no painel do Asaas).');

    const token = localStorage.getItem('token');
    if (!token) return showToast('erro', 'Sessão expirada. Faça login novamente.');

    setSalvando(true);
    try {
      await criarCheckout();
    } catch (e: unknown) {
      showToast('erro', e instanceof Error ? e.message : 'Erro ao cadastrar.');
    } finally {
      setSalvando(false);
    }
  }

  // ── Verificação de pagamento (fonte única de verdade) ──────────────────────
  // O status vem SEMPRE do backend: o webhook do Asaas confirma a cobrança e
  // minhaAssinatura faz o sync de segurança. Fechar a aba nunca aprova nada.
  const emCursoRef = useRef(false);
  const verificarPagamento = useCallback(async (feedback = false) => {
    if (emCursoRef.current) return;
    emCursoRef.current = true;
    try {
      const r = await api.minhaAssinatura();
      if (r?.assinatura?.status === 'ativa') {
        fecharAbaAsaas();
        localStorage.removeItem('aguardandoPagamento');
        setNaoConcluido(null);
        setStatusAtual('ativa');
        showToast('sucesso', 'Pagamento confirmado! Mercado criado.');
        await refreshMercados();
        const idMercado = r.assinatura.id_mercado ?? r.mercado?.id_mercado;
        setTimeout(() => {
          navigate(idMercado ? `/vendedor/mercado/${idMercado}` : '/vendedor');
        }, 1200);
      } else if (r?.assinatura?.status === 'pendente') {
        setStatusAtual('pendente');
        setUrlPagamento(r.urlPagamento || null);
        const cobrancaFalhou = ['FAILED', 'DELETED', 'EXPIRED']
          .includes(String(r.pagamento_asaas?.status ?? ''));
        setNaoConcluido(atual => (cobrancaFalhou ? 'cobranca' : atual));
        if (feedback) {
          showToast(
            cobrancaFalhou ? 'erro' : 'info',
            cobrancaFalhou
              ? 'O pagamento não foi concluído (recusado ou expirado). Tente pagar novamente.'
              : r.pagamento_asaas?.status === 'PENDING'
                ? 'Pagamento identificado no Asaas, aguardando a confirmação do banco. Tente novamente em instantes.'
                : 'Pagamento ainda não confirmado. Tente novamente em instantes.'
          );
        }
      } else {
        localStorage.removeItem('aguardandoPagamento');
        setAguardandoPagamento(false);
        setStatusAtual(null);
        setNaoConcluido(null);
      }
    } catch {
      setStatusAtual('erro');
    } finally {
      emCursoRef.current = false;
    }
  }, [navigate, refreshMercados, showToast]);

  // Polling da tela "Aguardando pagamento".
  // queueMicrotask evita "setState synchronously within an effect" (lint).
  useEffect(() => {
    if (!aguardandoPagamento) return;
    queueMicrotask(() => { void verificarPagamento(); });
    const intervalo = setInterval(() => { void verificarPagamento(); }, 5000);
    return () => clearInterval(intervalo);
  }, [aguardandoPagamento, verificarPagamento]);

  // Monitora a aba do Asaas: fechada sem confirmação → avisa o usuário e
  // libera "tentar novamente". O fechamento NUNCA é tratado como pagamento
  // aprovado — só o backend (webhook) define isso.
  useEffect(() => {
    if (!aguardandoPagamento || statusAtual !== 'pendente' || naoConcluido) return;
    const monitor = setInterval(() => {
      const aba = janelaAsaasRef.current;
      if (aba && aba.closed) {
        janelaAsaasRef.current = null;
        setNaoConcluido('aba');
      }
    }, 1000);
    return () => clearInterval(monitor);
  }, [aguardandoPagamento, statusAtual, naoConcluido]);

  // Comunicação segura entre abas do Mercadins (evento storage do mesmo
  // origin): se outra aba concluiu o pagamento, esta re-verifica no backend.
  useEffect(() => {
    function aoMudarStorage(e: StorageEvent) {
      if (e.key === 'aguardandoPagamento' && e.newValue === null) {
        void verificarPagamento();
      }
    }
    window.addEventListener('storage', aoMudarStorage);
    return () => window.removeEventListener('storage', aoMudarStorage);
  }, [verificarPagamento]);

  // ── Tela de status (aguardando pagamento) ────────────────────────────────
  if (aguardandoPagamento) {
    return (
      <div className="register-page rmc-page">
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        <div className="left">
          <div className="left-bg" />
          <div className="circle circle-1" />
          <div className="circle circle-2" />
          <div className="circle circle-3" />
          <div className="logo-wrap">
            <img className="logo-img" src={logoImg} alt="Mercadins"
              title="Voltar ao início"
              onClick={irParaInicio}
              onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
            <span className="logo-tagline">Seu mercado inteligente</span>
          </div>
        </div>
        <div className="right">
          <div className="form-card rm-status-card">
            <h1>Aguardando pagamento</h1>
            <p className="rm-status-sub">
              O checkout do Asaas foi aberto em outra aba — esta página fica
              aberta e atualiza sozinha. Quando o pagamento for confirmado, a
              aba do Asaas é fechada automaticamente e seu mercado é criado.
            </p>

            {urlPagamento && statusAtual !== 'ativa' && (
              <div className="rm-status-acoes">
                <button className="btn btn-primary" onClick={abrirCheckout}>
                  <IconShoppingCart size={16} />
                  {naoConcluido ? 'Tentar pagar novamente' : 'Ir para o pagamento'}
                </button>
                <p className="rm-status-dica">
                  O pagamento acontece em uma nova aba do navegador. Se o
                  navegador bloquear a abertura, clique no botão acima.
                </p>
              </div>
            )}

            {statusAtual === 'pendente' && naoConcluido && (
              <p className="rm-status-erro" role="alert">
                {naoConcluido === 'aba'
                  ? 'A aba de pagamento foi fechada antes da confirmação. Se você já pagou, clique em "Já paguei"; caso contrário, tente pagar novamente.'
                  : 'O pagamento não foi concluído (recusado ou expirado). Você pode tentar pagar novamente.'}
              </p>
            )}

            {statusAtual === 'pendente' && (
              <div className="rm-status-acoes">
                <button
                  className="btn btn-secondary"
                  onClick={() => { void verificarPagamento(true); }}
                >
                  Já paguei — atualizar status
                </button>
                <button
                  className="btn btn-outline"
                  onClick={() => {
                    fecharAbaAsaas();
                    localStorage.removeItem('aguardandoPagamento');
                    setAguardandoPagamento(false);
                    setStatusAtual(null);
                    setNaoConcluido(null);
                  }}
                >
                  Cancelar e voltar ao formulário
                </button>
              </div>
            )}

            {statusAtual === 'ativa' && (
              <p className="rm-status-ok">Pagamento confirmado! Redirecionando para o gerenciador do mercado…</p>
            )}

            {statusAtual === 'erro' && (
              <div className="rm-status-acoes">
                <p className="rm-status-erro">Não foi possível verificar o status do pagamento.</p>
                <button className="btn btn-secondary" onClick={() => window.location.reload()}>
                  Tentar novamente
                </button>
                <button
                  className="btn btn-outline"
                  onClick={() => {
                    localStorage.removeItem('aguardandoPagamento');
                    setAguardandoPagamento(false);
                    setStatusAtual(null);
                    setNaoConcluido(null);
                  }}
                >
                  Voltar ao formulário
                </button>
              </div>
            )}

            {!statusAtual && (
              <p className="rm-status-carregando">Verificando status do pagamento…</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── Formulário de cadastro ───────────────────────────────────────────────
  return (
    <div className="register-page rmc-page">
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />

      <div className="left">
        <div className="left-bg" />
        <div className="circle circle-1" />
        <div className="circle circle-2" />
        <div className="circle circle-3" />
        <button className="btn-back" aria-label="Voltar" onClick={() => navigate(-1)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <div className="logo-wrap">
          <img className="logo-img" src={logoImg} alt="Mercadins"
            title="Voltar ao início"
            onClick={irParaInicio}
            onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
          <span className="logo-tagline">Seu mercado inteligente</span>
        </div>
      </div>

      <div className="right">
        <div className="form-card">
          <div className="form-header">
            <h1>Seu mercado<br />começa aqui!</h1>
            <p>Preencha os dados do seu estabelecimento.</p>
            {planoSelecionado && (
              <span className="rm-plano-chip">
                Plano {planoSelecionado.nome}
                <small> · {planoSelecionado.cobranca === 'anual' ? 'cobrança anual' : 'cobrança mensal'}</small>
              </span>
            )}
          </div>

          <form onSubmit={handleSubmit} noValidate>

            <p className="rm-section-label">Dados do Mercado</p>

            <div className="field">
              <input placeholder="Nome do mercado" value={form.nome}
                onChange={e => set('nome', removeSpecialChars(removeEmojis(e.target.value)))} />
              <FieldIcon>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>
                </svg>
              </FieldIcon>
            </div>

            <div className="field">
              <input placeholder="E-mail do mercado" type="email" value={form.email}
                onKeyDown={bloquearEspaco}
                onChange={e => set('email', removeSpecialCharsEmail(removeEmojis(e.target.value)))} />
              <FieldIcon>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/>
                </svg>
              </FieldIcon>
            </div>

            <div className="rm-grid">
              <div className="field">
                <input placeholder="Telefone" value={form.telefone}
                  onChange={e => set('telefone', formatarTelefone(e.target.value))} />
                <FieldIcon>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.61 3.4 2 2 0 0 1 3.6 1.22h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.78a16 16 0 0 0 6.29 6.29l.97-.91a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/>
                  </svg>
                </FieldIcon>
              </div>

              <div className="field">
                <input placeholder="CNPJ" value={form.cnpj}
                  onChange={e => set('cnpj', formatarCNPJ(e.target.value))} />
                <FieldIcon>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/>
                  </svg>
                </FieldIcon>
              </div>
            </div>

            <p className="rm-section-label">Descrição</p>

            <div className="rm-desc-wrap">
              <textarea
                className="rm-textarea"
                placeholder="Conte um pouco sobre o seu mercado: especialidades, horário de atendimento, diferenciais..."
                value={form.descricao}
                rows={3}
                maxLength={300}
                onChange={e => set('descricao', removeEmojis(e.target.value))}
              />
              <span className={`rm-char-count ${form.descricao.length >= 300 ? 'is-full' : ''}`}>
                {form.descricao.length}/300
              </span>
            </div>

            <p className="rm-section-label">
              Tipos de loja <small>escolha quantos quiser</small>
            </p>

            <div className="rm-categorias">
              {TIPOS_LOJA.map(tipo => {
                const ativa = categorias.includes(tipo.id);
                return (
                  <button
                    key={tipo.id}
                    type="button"
                    className={`rm-categoria-chip${ativa ? ' rm-categoria-chip--ativa' : ''}`}
                    aria-pressed={ativa}
                    onClick={() => alternarCategoria(tipo.id)}
                  >
                    <span aria-hidden="true"><tipo.icone size={17} /></span>
                    {tipo.nome}
                  </button>
                );
              })}
            </div>

            <p className="rm-section-label">Horário de funcionamento</p>

            <div className="rm-horario">
              {DIAS.map(dia => {
                const aberto = !!horario[dia.id];
                const faixa = horario[dia.id] ?? ['08:00', '18:00'];
                return (
                  <div key={dia.id} className={`rm-horario-dia${aberto ? ' aberto' : ''}`}>
                    <label className="rm-horario-dia-nome">
                      <input type="checkbox" checked={aberto} onChange={() => alternarDia(dia.id)} />
                      {dia.nome}
                    </label>
                    {aberto ? (
                      <div className="rm-horario-horas">
                        <input type="time" value={faixa[0]} aria-label={`Abertura ${dia.nome}`}
                          onChange={e => setHora(dia.id, 0, e.target.value)} />
                        <span>às</span>
                        <input type="time" value={faixa[1]} aria-label={`Fechamento ${dia.nome}`}
                          onChange={e => setHora(dia.id, 1, e.target.value)} />
                      </div>
                    ) : (
                      <span className="rm-horario-fechado">fechado</span>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="rm-horario-dica">
              Fechar depois da meia-noite? Marque a hora de fechar menor que a de abrir
              (ex.: abre 18:00, fecha 02:00).
            </p>

            <p className="rm-section-label">
              Recebimento das vendas <small>opcional</small>
            </p>

            <div className="field">
              <input
                placeholder="Wallet ID do Asaas (para receber direto)"
                value={wallet}
                maxLength={64}
                onChange={e => setWallet(e.target.value.trim())}
              />
              <FieldIcon>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="6" width="20" height="14" rx="2"/><path d="M2 10h20"/><circle cx="17" cy="15" r="1"/>
                </svg>
              </FieldIcon>
            </div>
            <p className="rm-horario-dica">
              Com o wallet, o cartão dos pedidos online cai direto na sua conta Asaas
              (100% para você, sem comissão). Sem wallet, criamos uma conta Asaas para você
              automaticamente no cadastro — a chave vem por e-mail do Asaas.
            </p>

            <p className="rm-section-label">Endereço</p>

            <div className="rm-cep-row">
              <div className="field">
                <input placeholder="CEP" value={form.cep}
                  onChange={e => {
                    const cep = formatarCEP(e.target.value);
                    set('cep', cep);
                    if (cep === '' && enderecoPeloCep.current) {
                      enderecoPeloCep.current = false;
                      setForm(f => ({ ...f, estado: '', cidade: '', bairro: '', rua: '' }));
                    }
                  }} />
                <FieldIcon>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>
                  </svg>
                </FieldIcon>
              </div>
              <button type="button" className="rm-cep-btn" onClick={() => buscarCEP()} disabled={buscandoCep}>
                {buscandoCep ? '...' : 'Buscar'}
              </button>
            </div>

            {localizacaoDisponivel() && (
              <button
                type="button"
                className="rm-localizacao-btn"
                onClick={usarLocalizacao}
                disabled={localizando}
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="7" />
                  <circle cx="12" cy="12" r="2.5" />
                  <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
                </svg>
                {localizando ? 'Buscando sua localização...' : 'Usar minha localização'}
              </button>
            )}

            <div className="rm-grid">
              <div className="field">
                <input placeholder="Estado (UF)" value={form.estado}
                  onChange={e => set('estado', removeSpecialChars(removeEmojis(e.target.value)))} maxLength={2} />
                <FieldIcon>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polygon points="3 11 22 2 13 21 11 13 3 11"/>
                  </svg>
                </FieldIcon>
              </div>

              <div className="field">
                <input placeholder="Cidade" value={form.cidade}
                  onChange={e => set('cidade', removeSpecialChars(removeEmojis(e.target.value)))} />
                <FieldIcon>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/>
                  </svg>
                </FieldIcon>
              </div>

              <div className="field">
                <input placeholder="Bairro" value={form.bairro}
                  onChange={e => set('bairro', removeSpecialChars(removeEmojis(e.target.value)))} />
                <FieldIcon>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
                  </svg>
                </FieldIcon>
              </div>

              <div className="field">
                <input placeholder="Rua" value={form.rua}
                  onChange={e => set('rua', removeSpecialChars(removeEmojis(e.target.value)))} />
                <FieldIcon>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/>
                  </svg>
                </FieldIcon>
              </div>
            </div>

            <p className="rm-section-label">Entrega e retirada</p>
            <p className="rm-entrega-ajuda">
              Nem todo mercado precisa oferecer entrega. Marque como o cliente
              pode receber os pedidos; é possível mudar depois no painel do
              mercado.
            </p>

            <div className="rm-entrega-opcoes">
              <label className={`rm-entrega-opcao ${formEntrega.entrega ? 'is-ativa' : ''}`}>
                <input
                  type="checkbox"
                  checked={formEntrega.entrega}
                  onChange={e => setFormEntrega(x => ({ ...x, entrega: e.target.checked }))}
                />
                <span className="rm-entrega-icone"><IconTruck size={18} /></span>
                <span className="rm-entrega-texto">
                  <strong>Ofereço entrega</strong>
                  <small>Levamos até o cliente</small>
                </span>
              </label>

              <label className={`rm-entrega-opcao ${formEntrega.retirada ? 'is-ativa' : ''}`}>
                <input
                  type="checkbox"
                  checked={formEntrega.retirada}
                  onChange={e => setFormEntrega(x => ({ ...x, retirada: e.target.checked }))}
                />
                <span className="rm-entrega-icone"><IconStore size={18} /></span>
                <span className="rm-entrega-texto">
                  <strong>Ofereço retirada</strong>
                  <small>O cliente busca na loja</small>
                </span>
              </label>
            </div>

            <p className="rm-entrega-resumo" role="status">
              {formEntrega.entrega && formEntrega.retirada
                ? 'O cliente poderá escolher entre receber em casa ou retirar na loja.'
                : formEntrega.entrega
                  ? 'O cliente verá apenas a opção de entrega. A retirada não aparecerá.'
                  : formEntrega.retirada
                    ? 'O cliente verá apenas a opção de retirada na loja. A entrega não aparecerá.'
                    : 'Marque pelo menos uma forma de recebimento para continuar.'}
            </p>

            {formEntrega.entrega && (
              <div className="rm-grid rm-entrega-campos">
                <div className="field">
                  <input
                    aria-label="Taxa de entrega em reais"
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    placeholder="Taxa de entrega (R$)"
                    value={formEntrega.taxa}
                    onChange={e => setFormEntrega(x => ({ ...x, taxa: e.target.value }))}
                  />
                  <FieldIcon><span className="rm-moeda">R$</span></FieldIcon>
                </div>

                <div className="field">
                  <input
                    aria-label="Pedido mínimo para entrega em reais"
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    placeholder="Pedido mínimo (R$)"
                    value={formEntrega.minimo}
                    onChange={e => setFormEntrega(x => ({ ...x, minimo: e.target.value }))}
                  />
                  <FieldIcon><span className="rm-moeda">R$</span></FieldIcon>
                </div>

                <small className="rm-ajuda rm-full">
                  Deixe 0 na taxa para não cobrar a entrega e 0 no mínimo para
                  não exigir valor mínimo.
                </small>
              </div>
            )}

            <AceiteTermos
              marcado={aceite}
              onChange={(valor) => {
                setAceite(valor);
                if (valor) setErroAceite('');
              }}
              erro={erroAceite}
              contexto="mercado"
            />

            <button type="submit" className="btn btn-primary" disabled={salvando}>
              {salvando ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" style={{ animation: 'spin 0.8s linear infinite' }}>
                  <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
                </svg>
              ) : <><IconShoppingCart size={16} /> Ir para pagamento</>}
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
