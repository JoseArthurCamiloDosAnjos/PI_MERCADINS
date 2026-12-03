const express = require('express')
const cors    = require('cors')
require('dotenv').config()

const authRoutes             = require('./routes/authRoutes.js')
const marketRoutes           = require('./routes/marketRoutes.js')
const usuariosMercadosRoutes = require('./routes/usuariosMercadosRoutes.js')
const produtoRoutes          = require('./routes/produtoRoutes.js')
const categoriaRoutes        = require('./routes/categoriaRoutes.js')
const usuarioRoutes          = require('./routes/usuarioRoutes.js')
const carrinhoRoutes         = require('./routes/carrinhoRoutes.js')
const pedidoRoutes           = require('./routes/pedidoRoutes.js')
const depoimentoRoutes       = require('./routes/depoimentoRoutes.js')
const buscaRoutes            = require('./routes/buscaRoutes.js')
const adminRoutes            = require('./routes/adminRoutes.js')
const assinaturaRoutes       = require('./routes/assinaturaRoutes.js')
const enderecoRoutes         = require('./routes/enderecoRoutes.js')
const notificacaoRoutes      = require('./routes/notificacaoRoutes.js')
const { webhookAsaas }       = require('./controllers/assinaturaController.js')
const asaasService           = require('./services/asaasService.js')
const { conectar }           = require('./db/neon.js')
const { encerrarVencidas }   = require('./services/vigenciaService.js')

const app  = express()
const PORT = process.env.PORT || 3001
const isProduction = process.env.NODE_ENV === 'production' || !!process.env.RENDER

// Proxy reverso (Render/nginx): senão req.ip é o IP do proxy e o rate
// limiter compartilha a mesma conta para todos os usuários.
if (isProduction) {
  app.set('trust proxy', 1)
}

// Promessas rejeitadas sem catch não derrubam o processo (Node 22).
process.on('unhandledRejection', (motivo) => {
  console.error('unhandledRejection:', motivo);
});
process.on('uncaughtException', (erro) => {
  console.error('uncaughtException:', erro);
});

// ── HTTPS redirect ───────────────────────────────────────────────────────────
app.use((req, res, next) => {
  if (isProduction && req.headers['x-forwarded-proto'] !== 'https') {
    return res.redirect(301, `https://${req.headers.host}${req.url}`)
  }
  next()
})

// ── Security headers ─────────────────────────────────────────────────────────
app.use((_req, res, next) => {
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('X-XSS-Protection', '1; mode=block')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  // CSP: permite scripts/estilos do próprio domínio + inline (React) + domínios externos necessários
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://sandbox.asaas.com https://api-sandbox.asaas.com https://cdn.jsdelivr.net",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https://api-sandbox.asaas.com https://sandbox.asaas.com https://pi-mercadins.onrender.com https://mercadins.com.br https://www.mercadins.com.br",
    "frame-src https://sandbox.asaas.com https://api-sandbox.asaas.com",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self' https://sandbox.asaas.com"
  ].join('; ')
  res.setHeader('Content-Security-Policy', csp)
  next()
})

// ── CORS ─────────────────────────────────────────────────────────────────────
const envOrigins = process.env.ALLOWED_ORIGINS?.split(',').map(o => o.trim()).filter(Boolean) || []
const frontendUrl = process.env.FRONTEND_URL?.trim()

const allowedOrigins = [
  ...new Set([
    ...envOrigins,
    frontendUrl,
    'https://mercadins.com.br',
    'https://www.mercadins.com.br',
    ...(!isProduction ? ['http://localhost:5173', 'http://localhost:3001'] : []),
  ].filter(Boolean)),
]

// Em desenvolvimento, aceita também origins da rede local (IPs privados) para
// permitir testar o site de outros dispositivos na mesma rede sem configurar
// ALLOWED_ORIGINS (o IP pode mudar a cada DHCP). Em produção, nunca.
function ehOrigemRedeLocal(origin) {
  if (isProduction) return false
  try {
    const { protocol, hostname } = new URL(origin)
    if (protocol !== 'http:') return false
    if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]') return true
    const partes = hostname.split('.')
    if (partes.length !== 4 || partes.some((p) => !/^\d{1,3}$/.test(p))) return false
    const [a, b] = partes.map(Number)
    if (partes.some((p) => Number(p) > 255)) return false
    return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)
  } catch {
    return false
  }
}

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin) || ehOrigemRedeLocal(origin)) {
      callback(null, true)
    } else {
      console.error(`CORS bloqueado: ${origin}`)
      callback(new Error('Origem não permitida pelo CORS'))
    }
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  exposedHeaders: ['X-Total-Count'],
  credentials: true,
  maxAge: 86400,
}))

// ── Body parsers ─────────────────────────────────────────────────────────────
app.use(express.json({ limit: '10mb' }))

// ── Health check ─────────────────────────────────────────────────────────────
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})

// ── security.txt (RFC 9116) ──────────────────────────────────────────────────
app.get('/.well-known/security.txt', (_req, res) => {
  res.type('text/plain').send(
    'Contact: mailto:seguranca@mercadins.com.br\n' +
    'Contact: https://mercadins.com.br/atendimento\n' +
    'Expires: 2027-11-28T00:00:00.000Z\n' +
    'Preferred-Languages: pt-BR, en\n' +
    'Canonical: https://mercadins.com.br/.well-known/security.txt\n' +
    'Policy: https://mercadins.com.br/privacidade\n' +
    'Hiring: https://mercadins.com.br/promocional#planos\n'
  )
})
app.get('/security.txt', (_req, res) => {
  res.redirect(301, '/.well-known/security.txt')
})

// ── DB connection test (sem auth) ────────────────────────────────────────────
app.get('/api/health/db', async (_req, res) => {
  try {
    const { conectar } = require('./db/neon.js')
    const sql = await conectar()
    const result = await sql`SELECT NOW() as agora, version() as versao`
    const eventos = await sql`SELECT count(*) as total FROM asaas_eventos`
    res.json({ 
      status: 'ok', 
      timestamp: new Date().toISOString(),
      db: result[0],
      asaas_eventos_count: eventos[0]?.total || 0
    })
  } catch (err) {
    console.error('ERRO /api/health/db:', err)
    res.status(500).json({ 
      erro: 'Falha na conexão com banco', 
      detalhe: err.message,
      stack: err.stack 
    })
  }
})

// ── API routes ───────────────────────────────────────────────────────────────
app.use('/api/auth',              authRoutes)
app.use('/api/mercados',          marketRoutes)
app.use('/api/usuarios-mercados', usuariosMercadosRoutes)
app.use('/api/usuario',           usuarioRoutes)
app.use('/api/carrinho',          carrinhoRoutes)
app.use('/api/pedidos',           pedidoRoutes)
app.use('/api/depoimentos',       depoimentoRoutes)
app.use('/api/busca',            buscaRoutes)

app.use('/api/admin',              adminRoutes)

app.use('/api/mercados/:mercadoId/categorias',                          categoriaRoutes)
app.use('/api/mercados/:mercadoId/categorias/:categoriaId/produtos',    produtoRoutes)

app.use('/api/assinaturas',        assinaturaRoutes)
app.use('/api/enderecos',          enderecoRoutes)
app.use('/api/notificacoes',       notificacaoRoutes)
app.use('/api/upload',             require('./routes/uploadRoutes.js'))
app.use('/api/catalogo',           require('./routes/catalogoRoutes.js'))
app.use('/api/imagens',            require('./routes/imagemRoutes.js'))
app.post('/api/webhooks/asaas',    webhookAsaas)

// ── Imagens locais (pasta Backend/imagens/) ──────────────────────────────────
const { RAIZ_IMAGENS, CATEGORIAS } = require('./middleware/upload.js')
const { middlewareThumbSobDemanda } = require('./utils/thumbs.js')
app.use('/imagens', middlewareThumbSobDemanda(RAIZ_IMAGENS, CATEGORIAS))
app.use('/imagens', express.static(RAIZ_IMAGENS, {
  maxAge: '7d',
  fallthrough: true,
}))

// ── Diagnóstico de pagamento (admin; sem segredos) ───────────────────────────
let saudeCache = { em: 0, teste: null }

app.get(
  '/api/saude/pagamentos',
  require('./middleware/authMiddleware'),
  require('./middleware/adminMiddleware'),
  async (_req, res) => {
    const agora = Date.now()
    if (!saudeCache.teste || agora - saudeCache.em > 30_000) {
      saudeCache = { em: agora, teste: await asaasService.verificarChave() }
    }
    const tokensWebhook = String(process.env.ASAAS_WEBHOOK_TOKEN || '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)

    res.json({
      ambiente: isProduction ? 'producao' : 'desenvolvimento',
      banco: process.env.DB_PROVIDER || 'auto',
      asaas: {
        ambiente: asaasService.ambienteAsaas(),
        url_usada: asaasService.baseUrlAsaas(),
        url_producao: !!process.env.Assas_API_URL_Producao,
        url_sandbox: !!process.env.Assas_API_URL_Sandbox,
        chave_api: Boolean(asaasService.chaveApi()),
        chave_fonte: asaasService.fonteChave(),
        chave_sandbox: Boolean(process.env.Assas_API_KEY_Sandbox || process.env.Assas_API_KEY),
        chave_producao: Boolean(process.env.Assas_API_KEY_Producao || process.env.Assas_API_KEY),
        chave_status: saudeCache.teste.status,
        chave_detalhe: saudeCache.teste.erro || null,
        webhook_token: tokensWebhook.length > 0,
        webhook_tokens: tokensWebhook.length,
      },
      frontend_url: process.env.FRONTEND_URL || null,
    })
  },
)

// ── Sitemap dinâmico (SEO - C6): páginas institucionais + vitrines ativas ─────
app.use('/',                   require('./routes/sitemapRoutes'))

// ── 404 para rotas de API não encontradas ─────────────────────────────────────
app.use('/api', (_req, res) => {
  res.status(404).json({ erro: 'Rota da API não encontrada' })
})

// ── 404: qualquer rota que não seja API ───────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ erro: 'Rota não encontrada. Esta é apenas a API.' })
})

// ── Error handler ────────────────────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  console.error('Erro:', err.message)
  if (err.message === 'Origem não permitida pelo CORS') {
    return res.status(403).json({ erro: 'Origem não permitida pelo CORS' })
  }
  res.status(500).json({ erro: 'Erro interno do servidor' })
})

app.listen(PORT, () => {
  console.log(`Backend rodando na porta ${PORT} [${isProduction ? 'produção' : 'desenvolvimento'}]`)
  checarVigencia()
  asaasService.verificarConexao().then((resultado) => {
    if (!resultado.ok) {
      console.error(
        `Asaas: conexão FALHOU — ambiente ${resultado.ambiente} (${resultado.url}) com ${resultado.fonte || 'nenhuma chave'}: ${resultado.erro}`
      )
    }
  })
})
      


// ── Vigência das assinaturas ──────────────────────────────────────────────────
async function checarVigencia() {
  try {
    const sql = await conectar()
    const encerradas = await encerrarVencidas(sql)
    if (encerradas.length > 0) {
      const suspensos = encerradas.reduce((t, a) => t + (a.mercados_suspensos || 0), 0)
      console.log(
        `Vigência: ${encerradas.length} assinatura(s) vencida(s), ${suspensos} mercado(s) suspenso(s)`
      )
    }
  } catch (err) {
    console.error('Erro na verificação de vigência das assinaturas:', err.message)
  }
}

setInterval(checarVigencia, 60 * 60 * 1000)
