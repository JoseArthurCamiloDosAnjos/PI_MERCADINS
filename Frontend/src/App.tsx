import { useState, useEffect, lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useParams, useNavigate, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { ThemeProvider } from './context/ThemeContext'
import { api } from './services/api'
import LoadingOverlay from './components/LoadingOverlay'
import ControleRotas from './components/ControleRotas'
import ErrorBoundary from './components/ErrorBoundary'
import ProtectedRoute from './components/ProtectedRoute'
import { useCarrinho } from './hooks/useCarrinho'
import { useToast } from './hooks/useToast'
import ToastContainer from './components/Toast'
import CookieBanner from './components/CookieBanner/CookieBanner'
import { type EnderecoEntrega, carregarEndereco, salvarEndereco, limparEnderecoSalvo, formatarEndereco, ENDERECO_VAZIO } from './utils/endereco'
import { abrirAbaEmBranco, abrirAbaAsaas, navegarAbaAsaas, fecharAbaAsaas } from './utils/abaAsaas'

const Login = lazy(() => import('./pages/Login/Login'))
const PaginaNaoEncontrada = lazy(() => import('./pages/PaginaNaoEncontrada/PaginaNaoEncontrada'))
const Register = lazy(() => import('./pages/Register/Register'))
const PerfilUsuario = lazy(() => import('./pages/PerfilUsuario/PerfilUsuario'))
const Favoritos = lazy(() => import('./pages/Favoritos/Favoritos'))
const Mapa = lazy(() => import('./pages/Mapa/Mapa'))
const PerfilVendedor = lazy(() => import('./pages/PerfilVendedor/PerfilVendedor'))
const GerenciamentoMercado = lazy(() => import('./pages/GerenciamentoMercado/GerenciamentoMercado'))
const RedefinirSenha = lazy(() => import('./pages/RedefinirSenha/RedefinirSenha'))
const VerificarEmail = lazy(() => import('./pages/VerificarEmail/VerificarEmail'))
const RegistrarMercado = lazy(() => import('./pages/RegistrarMercado/RegistrarMercado'))
const MercadinsPromos = lazy(() => import('./pages/MercadinsPromo/MercadinsPromo'))
const SelecionarPlano = lazy(() => import('./pages/SelecionarPlano/SelecionarPlano'))
const Vitrine = lazy(() => import('./pages/Vitrine/Vitrine'))
const VitrineCliente = lazy(() => import('./pages/VitrineCliente/VitrineCliente'))
const ProdutoTelaContainer = lazy(() => import('./pages/ProdutoTela/ProdutoTelaContainer'))
const CartScreen = lazy(() => import('./pages/Carrinho/Cart'))
const CarrinhoGenerico = lazy(() => import('./pages/Carrinho/CarrinhoGenerico'))
const MeusPedidos = lazy(() => import('./pages/MeusPedidos/MeusPedidos'))
const Administrador = lazy(() => import('./pages/Adimin/adiministrador'))
const MenuPrincipal = lazy(() => import('./pages/MenuPrincipal/MenuPrincipal'))

const Sobre = lazy(() => import('./pages/Institucional/Sobre'))
const ComoFunciona = lazy(() => import('./pages/Institucional/ComoFunciona'))
const MercadosParceiros = lazy(() => import('./pages/Institucional/MercadosParceiros'))
const Atendimento = lazy(() => import('./pages/Institucional/Atendimento'))
const Termos = lazy(() => import('./pages/Institucional/Termos'))
const Privacidade = lazy(() => import('./pages/Institucional/Privacidade'))
const Cookies = lazy(() => import('./pages/Institucional/Cookies'))
// ─── Wrapper: resolve slug -> mercadoId e renderiza a vitrine do cliente ───────

function VitrineClienteWrapper() {
  const { slug } = useParams<{ slug: string }>()
  const navigate = useNavigate()
  const [mercadoId, setMercadoId] = useState<number | null>(null)
  const [carregando, setCarregando] = useState(true)

  useEffect(() => {
    if (!slug) {
      navigate('/', { replace: true })
      return
    }
    let mounted = true
    api.buscarMercadoPorSlug(slug)
      .then(data => {
        if (mounted) setMercadoId(data.mercado.id_mercado)
      })
      .catch(() => {
        if (mounted) navigate('/', { replace: true })
      })
      .finally(() => {
        if (mounted) setCarregando(false)
      })
    return () => { mounted = false }
  }, [slug, navigate])

  // Always show loading overlay while resolving - never return null
  // to prevent flash of 404 page
  if (carregando || !mercadoId) {
    return <LoadingOverlay mensagem="Carregando..." />
  }
  return <VitrineCliente mercadoId={mercadoId} slug={slug} onVoltar={() => navigate('/')} />
}

// ─── Wrapper: resolve slug -> mercadoId e renderiza a tela cheia do produto ────

function ProdutoTelaWrapper() {
  const { slug, categoriaSlug, produtoSlug } = useParams<{ slug: string; categoriaSlug: string; produtoSlug: string }>()
  const navigate = useNavigate()
  const [mercadoId, setMercadoId] = useState<number | null>(null)
  const [categoriaId, setCategoriaId] = useState<number | null>(null)
  const [produtoId, setProdutoId] = useState<number | null>(null)
  const [categoriaSlugResolvido, setCategoriaSlugResolvido] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(true)

  useEffect(() => {
    if (!slug || !categoriaSlug || !produtoSlug) {
      navigate('/')
      return
    }
    api.buscarMercadoPorSlug(slug)
      .then(async (data) => {
        const mercadoId = data.mercado.id_mercado
        setMercadoId(mercadoId)
        
        // Resolver categoria por slug
        const categorias = await api.listarCategorias(mercadoId)
        const categoria = categorias.find((c: { slug?: string }) => c.slug === categoriaSlug)
        if (!categoria) {
          navigate('/')
          return
        }
        setCategoriaId(categoria.id)
        setCategoriaSlugResolvido(categoria.slug ?? null)
        
        // Resolver produto por slug
        const produtos = await api.listarProdutos(mercadoId, categoria.id)
        const produto = produtos.find((p: { slug?: string }) => p.slug === produtoSlug)
        if (!produto) {
          navigate('/')
          return
        }
        setProdutoId(produto.id_produto)
      })
      .catch(() => navigate('/'))
      .finally(() => setCarregando(false))
  }, [slug, categoriaSlug, produtoSlug, navigate])

  // Always show loading overlay while resolving - never return null
  // to prevent flash of 404 page
  if (carregando || !mercadoId || !categoriaId || !produtoId) {
    return <LoadingOverlay mensagem="Carregando..." />
  }

  return (
    <ProdutoTelaContainer
      mercadoId={mercadoId}
      categoriaId={categoriaId}
      produtoId={produtoId}
      onVoltar={() => navigate(-1)}
      onAbrirCarrinho={() => navigate(`/${slug}/carrinho`)}
      onAbrirProduto={(prod: { slug?: string }) => {
        if (prod.slug && categoriaSlugResolvido) {
          navigate(`/${slug}/produto/${categoriaSlugResolvido}/${prod.slug}`);
        }
      }}
    />
  )
}

// ─── Wrapper: resolve slug -> mercadoId e renderiza a tela de carrinho ───────

function itensParaCupom(
  itens: { produto: { id_produto?: unknown; id_categoria?: unknown; preco?: unknown }; quantidade?: unknown }[]
) {
  return itens.map(item => ({
    id_produto: Number(item.produto.id_produto),
    id_categoria: Number(item.produto.id_categoria),
    preco: Number(item.produto.preco ?? 0),
    quantidade: Number(item.quantidade),
  }))
}

const chaveEscolhas = (mercadoId: number) => `carrinho_escolhas_${mercadoId}`;

function carregarEscolhas(mercadoId: number): { tipoEntrega?: 'entrega' | 'retirada'; cupom?: string; agendamento?: string } {
  try {
    const raw = localStorage.getItem(chaveEscolhas(mercadoId));
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function salvarEscolhas(mercadoId: number, escolhas: { tipoEntrega?: 'entrega' | 'retirada'; cupom?: string; agendamento?: string }) {
  try {
    localStorage.setItem(chaveEscolhas(mercadoId), JSON.stringify(escolhas));
  } catch { /* falha ignorada */ }
}

function CartWrapper() {
  const { slug } = useParams<{ slug: string }>()
  const navigate = useNavigate()
  const { usuario } = useAuth()
  const [mercadoId, setMercadoId] = useState<number | null>(null)
  const [mercadoNome, setMercadoNome] = useState<string>('')
  const [mercadoLocal, setMercadoLocal] = useState<string>('')
  const [taxaEntrega, setTaxaEntrega] = useState<number>(0)
  const [pedidoMinimo, setPedidoMinimo] = useState<number>(0)
  const [ofereceEntrega, setOfereceEntrega] = useState<boolean>(true)
  const [ofereceRetirada, setOfereceRetirada] = useState<boolean>(true)
  const [horarioMercado, setHorarioMercado] = useState<string | null>(null)
  const [tipoEntrega, setTipoEntrega] = useState<'entrega' | 'retirada'>('entrega')
  const [cupom, setCupom] = useState<{ codigo: string; desconto: number } | null>(null)
  const [verificandoCupom, setVerificandoCupom] = useState(false)
  const [agendamento, setAgendamento] = useState('')
  const [formaPagamento, setFormaPagamento] = useState<'presencial' | 'cartao' | 'boleto'>('presencial')
  const [carregando, setCarregando] = useState(true)
  const [finalizando, setFinalizando] = useState(false)
  const [observacao, setObservacao] = useState('')
  const [endereco, setEndereco] = useState<EnderecoEntrega>(() =>
    usuario ? carregarEndereco() : { ...ENDERECO_VAZIO }
  )

  useEffect(() => {
    if (!usuario) limparEnderecoSalvo()
  }, [usuario])

  const { toasts, showToast, dismissToast } = useToast()
  const carrinho = useCarrinho(mercadoId ?? 0)
  const subtotalItens = carrinho.itens.reduce(
    (s, i) => s + Number(i.produto.preco ?? 0) * i.quantidade, 0
  )
  const [cupomRestaurado, setCupomRestaurado] = useState<string | null>(null)

  useEffect(() => {
    if (!slug) {
      navigate('/')
      return
    }
    api.buscarMercadoPorSlug(slug)
      .then(data => {
        const m = data.mercado
        setMercadoId(m.id_mercado)
        setMercadoNome(m.nome)
        setMercadoLocal([m.cidade, m.estado].filter(Boolean).join(' · '))
        setTaxaEntrega(Number(m.taxa_entrega) || 0)
        setPedidoMinimo(Number(m.pedido_minimo) || 0)
        setOfereceEntrega(m.oferece_entrega !== false)
        setOfereceRetirada(m.oferece_retirada !== false)
        setHorarioMercado(typeof m.horario === 'string' ? m.horario : null)

        const salvas = carregarEscolhas(m.id_mercado)
        if (salvas.agendamento) setAgendamento(salvas.agendamento)
        if (salvas.cupom) setCupomRestaurado(salvas.cupom)
        if (m.oferece_entrega === false && m.oferece_retirada !== false) {
          setTipoEntrega('retirada')
        } else if (salvas.tipoEntrega) {
          if (salvas.tipoEntrega === 'entrega' && m.oferece_entrega !== false) setTipoEntrega('entrega')
          if (salvas.tipoEntrega === 'retirada' && m.oferece_retirada !== false) setTipoEntrega('retirada')
        }
      })
      .catch(() => navigate('/'))
      .finally(() => setCarregando(false))
  }, [slug, navigate])

  useEffect(() => {
    if (!mercadoId || !cupomRestaurado || cupom || subtotalItens <= 0) return
    let vivo = true
    api.validarCupom(mercadoId, cupomRestaurado, subtotalItens, itensParaCupom(carrinho.itens))
      .then(resultado => {
        if (vivo) setCupom({ codigo: resultado.codigo, desconto: Number(resultado.desconto) })
      })
      .catch(() => {
        if (vivo && mercadoId) salvarEscolhas(mercadoId, { ...carregarEscolhas(mercadoId), cupom: undefined })
      })
      .finally(() => { if (vivo) setCupomRestaurado(null) })
    return () => { vivo = false }
  }, [mercadoId, cupomRestaurado, cupom, subtotalItens, carrinho.itens])

  useEffect(() => {
    if (!mercadoId) return
    salvarEscolhas(mercadoId, {
      tipoEntrega,
      cupom: cupom?.codigo,
      agendamento,
    })
  }, [mercadoId, tipoEntrega, cupom, agendamento])

  useEffect(() => {
    if (usuario) salvarEndereco(endereco)
  }, [endereco, usuario])

  const soEntrega = ofereceEntrega && !ofereceRetirada
  const soRetirada = !ofereceEntrega && ofereceRetirada
  const tipoEfetivo: 'entrega' | 'retirada' = soRetirada
    ? 'retirada'
    : soEntrega
      ? 'entrega'
      : tipoEntrega

  const itensConvertidos = carrinho.itens.map(item => ({
    id: String(item.produto.id_produto),
    name: item.produto.nome,
    category: String(item.produto.id_categoria),
    unitPrice: Number(item.produto.preco ?? 0),
    quantity: item.quantidade,
    imageUrl: item.produto.imagem ?? item.produto.imagens?.[0] ?? '',
    estoque: item.produto.estoque,
  }))

  const subtotal = itensConvertidos.reduce((s, i) => s + i.unitPrice * i.quantity, 0)

  async function handleAplicarCupom(codigo: string) {
    if (!mercadoId) return
    setVerificandoCupom(true)
    try {
      const resultado = await api.validarCupom(mercadoId, codigo, subtotal, itensParaCupom(carrinho.itens))
      setCupom({ codigo: resultado.codigo, desconto: Number(resultado.desconto) })
      showToast('sucesso', `Cupom ${resultado.codigo} aplicado: ${Number(resultado.desconto).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} de desconto.`)
    } catch (e: unknown) {
      showToast('erro', e instanceof Error ? e.message : 'Cupom inválido.')
    } finally {
      setVerificandoCupom(false)
    }
  }

  async function handleCheckout() {
    if (!mercadoId) return
    if (!ofereceEntrega && !ofereceRetirada) {
      showToast('erro', 'Esta loja não configurou entrega nem retirada.')
      return
    }
    if (!localStorage.getItem('token')) {
      showToast('erro', 'Faça login para finalizar o pedido. Seus itens ficam salvos no carrinho.')
      sessionStorage.setItem('posLoginDestino', window.location.pathname)
      setTimeout(() => navigate('/auth'), 1600)
      return
    }
    // Pagamento online abre em NOVA ABA: a aba em branco nasce já no clique
    // (evita popup blocker) e só navega quando o Asaas devolver a URL.
    const ehPagamentoOnline = formaPagamento === 'cartao' || formaPagamento === 'boleto'
    const abaEmBranco = ehPagamentoOnline ? abrirAbaEmBranco() : null
    setFinalizando(true)
    try {
      const resposta = await api.criarPedido(mercadoId, {
        itens: carrinho.itens.map(i => ({ id_produto: i.produto.id_produto, quantidade: i.quantidade })),
        observacao: observacao.trim() || undefined,
        tipo_entrega: tipoEfetivo,
        endereco_entrega: tipoEfetivo === 'entrega' ? formatarEndereco(endereco) : undefined,
        cupom: cupom?.codigo || undefined,
        agendamento: agendamento || undefined,
        forma_pagamento: formaPagamento,
      })
      const idPedido = resposta.pedido?.id
      const urlPagamento = resposta.pagamento?.urlPagamento

      if (ehPagamentoOnline && urlPagamento) {
        carrinho.limpar()
        setObservacao('')
        setCupom(null)
        setAgendamento('')
        if (mercadoId) salvarEscolhas(mercadoId, { tipoEntrega: tipoEfetivo })
        // A página original segue para o detalhe do pedido, que acompanha o
        // status (webhook do Asaas) e fecha a aba do pagamento ao confirmar.
        if (!navegarAbaAsaas(urlPagamento)) {
          abrirAbaAsaas(urlPagamento) // popup bloqueado/aba fechada: nova tentativa
        }
        navigate(idPedido ? `/pedidos/${idPedido}` : '/pedidos')
        return
      }

      if (abaEmBranco) fecharAbaAsaas() // sem URL de pagamento: fecha a aba em branco

      carrinho.limpar()
      setObservacao('')
      setCupom(null)
      setAgendamento('')
      if (mercadoId) salvarEscolhas(mercadoId, { tipoEntrega: tipoEfetivo })
      showToast('sucesso', 'Pedido enviado com sucesso!')
      navigate(idPedido ? `/pedidos/${idPedido}` : '/pedidos')
    } catch (e: unknown) {
      if (abaEmBranco) fecharAbaAsaas() // falhou o pedido: não deixa aba em branco aberta
      showToast('erro', e instanceof Error ? e.message : 'Erro ao enviar pedido.')
    } finally {
      setFinalizando(false)
    }
  }

  // Always show loading overlay while resolving - never return null
  // to prevent flash of 404 page
  if (carregando || !mercadoId) {
    return <LoadingOverlay mensagem="Carregando..." />
  }

  return (
    <>
      <CartScreen
        storeName={mercadoNome}
        storeLocation={mercadoLocal}
        initialItems={itensConvertidos}
        onBack={() => navigate(`/${slug}`)}
        onCheckout={handleCheckout}
        finalizando={finalizando}
        observacao={observacao}
        onObservacaoChange={setObservacao}
        onUpdateQuantity={(id, delta) => carrinho.alterarQuantidade(Number(id), delta)}
        onRemoveItem={(id) => carrinho.remover(Number(id))}
        onClearCart={() => carrinho.limpar()}
        taxaEntrega={taxaEntrega}
        pedidoMinimo={pedidoMinimo}
        ofereceEntrega={ofereceEntrega}
        ofereceRetirada={ofereceRetirada}
        horario={horarioMercado}
        tipoEntrega={tipoEntrega}
        onTipoEntregaChange={setTipoEntrega}
        cupom={cupom}
        verificandoCupom={verificandoCupom}
        onAplicarCupom={handleAplicarCupom}
        onRemoverCupom={() => setCupom(null)}
        agendamento={agendamento}
        onAgendamentoChange={setAgendamento}
        endereco={endereco}
        onEnderecoChange={setEndereco}
        formaPagamento={formaPagamento}
        onFormaPagamentoChange={setFormaPagamento}
      />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  )
}

// ─── Wrapper: resolve mercadoId da URL e renderiza o gerenciamento ────────────

function GerenciamentoMercadoWrapper() {
  const { mercadoId } = useParams<{ mercadoId: string }>()
  const navigate = useNavigate()
  const id = Number(mercadoId)

  useEffect(() => {
    if (!id || Number.isNaN(id)) navigate('/vendedor')
  }, [id, navigate])

  if (!id || Number.isNaN(id)) return null

  return (
    <GerenciamentoMercado
      mercadoId={id}
      onVoltar={() => navigate('/vendedor')}
      onAbrirVitrine={() => navigate(`/vendedor/mercado/${id}/vitrine`)}
    />
  )
}

// ─── Wrapper: resolve mercadoId da URL e renderiza a vitrine do vendedor ──────

function VitrineVendedorWrapper() {
  const { mercadoId } = useParams<{ mercadoId: string }>()
  const navigate = useNavigate()
  const id = Number(mercadoId)

  useEffect(() => {
    if (!id || Number.isNaN(id)) navigate('/vendedor')
  }, [id, navigate])

  if (!id || Number.isNaN(id)) return null

  return <Vitrine mercadoId={id} onVoltar={() => navigate(`/vendedor/mercado/${id}`)} />
}

// ─── Rotas ──────────────────────────────────────────────────────────────────

function Rotas() {
  const { usuario, carregando, temMercado } = useAuth()
  const location = useLocation()
  const posLoginDestino = typeof window !== 'undefined'
    ? sessionStorage.getItem('posLoginDestino')
    : null
  const destino = usuario ? (posLoginDestino ?? '/') : '/auth'

  if (carregando) return <LoadingOverlay mensagem="Carregando..." />

  return (
    <Suspense fallback={<LoadingOverlay mensagem="Carregando..." />}>
      <div className="pagina-transicao" key={location.pathname}>
        <Routes>
          <Route path="/"                  element={<MenuPrincipal/>} />
          <Route path="/promocional"       element={<MercadinsPromos />}/>
          <Route path="/sobre"             element={<Sobre />} />
          <Route path="/como-funciona"     element={<ComoFunciona />} />
          <Route path="/mercados-parceiros" element={<MercadosParceiros />} />
          <Route path="/atendimento"       element={<Atendimento />} />
          <Route path="/termos"            element={<Termos />} />
          <Route path="/privacidade"       element={<Privacidade />} />
          <Route path="/cookies"           element={<Cookies />} />
          <Route path="/auth"              element={!usuario ? <Login />    : <Navigate to={destino} />} />
          <Route path="/login"             element={!usuario ? <Login />    : <Navigate to={destino} />} />
          <Route path="/auth/login"        element={!usuario ? <Login />    : <Navigate to={destino} />} />
          <Route path="/auth/register"     element={!usuario ? <Register /> : <Navigate to={destino} />} />
          <Route path="/register"          element={!usuario ? <Register /> : <Navigate to={destino} />} />
          <Route path="/redefinir-senha"   element={<RedefinirSenha />} />
          <Route path="/verificar-email"   element={<VerificarEmail />} />
          <Route path="/perfil"            element={<ProtectedRoute><PerfilUsuario /></ProtectedRoute>} />
          <Route path="/favoritos"         element={<ProtectedRoute><Favoritos /></ProtectedRoute>} />
          <Route path="/mapa"              element={<Mapa />} />
          <Route path="/pedidos"           element={<ProtectedRoute><MeusPedidos /></ProtectedRoute>} />
          <Route path="/pedidos/:pedidoId" element={<ProtectedRoute><MeusPedidos /></ProtectedRoute>} />
          <Route path="/vendedor"          element={<ProtectedRoute condition={temMercado} fallbackPath="/perfil"><PerfilVendedor /></ProtectedRoute>} />
          <Route path="/vendedor/mercado/:mercadoId"         element={<ProtectedRoute condition={temMercado} fallbackPath="/perfil"><GerenciamentoMercadoWrapper /></ProtectedRoute>} />
          <Route path="/vendedor/mercado/:mercadoId/vitrine" element={<ProtectedRoute condition={temMercado} fallbackPath="/perfil"><VitrineVendedorWrapper /></ProtectedRoute>} />
          <Route path="/registrar-mercado" element={<ProtectedRoute><RegistrarMercado /></ProtectedRoute>} />
          <Route path="/planos"            element={<SelecionarPlano />} />
          <Route path="/carrinho"                              element={<CarrinhoGenerico />} />
          <Route path="/:slug"                                    element={<VitrineClienteWrapper />} />
          <Route path="/:slug/carrinho"                           element={<CartWrapper />} />
          <Route path="/:slug/produto/:categoriaSlug/:produtoSlug" element={<ProdutoTelaWrapper />} />
          <Route path="/admin"             element={<ProtectedRoute condition={usuario?.is_admin} fallbackPath="/"><Administrador /></ProtectedRoute>} />
          <Route path="*"                  element={<PaginaNaoEncontrada />} />
        </Routes>
      </div>
    </Suspense>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ThemeProvider>
          <ControleRotas />
          <ErrorBoundary>
            <Rotas />
          </ErrorBoundary>
          <CookieBanner />
        </ThemeProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}