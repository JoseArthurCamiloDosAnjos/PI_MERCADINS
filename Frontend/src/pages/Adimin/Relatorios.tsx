import { useState, useEffect, useCallback, type ReactNode } from 'react'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts'
import { api } from '../../services/api'
import { IconStore, IconShoppingCart, IconReceipt, IconTruck, IconCreditCard } from '../../components/Icons'

interface MetricasRelatorio {
  totalMercados: number
  pedidosConcluidos: number
  pedidosMes: number
  entregasConcluidas: number
  receitaTotal: number
}

interface PeriodoItem {
  mes: string
  total: number
}

interface TipoItem {
  tipo: string
  total: number
}

interface StatusItem {
  status: string
  total: number
}

interface RelatorioData {
  metricas: MetricasRelatorio
  pedidosPorPeriodo: PeriodoItem[]
  mercadosPorTipo: TipoItem[]
  entregasPorTipo: StatusItem[]
}

const PERIODO_OPTIONS = [
  { value: 'tudo', label: 'Tudo' },
  { value: 'dia', label: 'Escolher dia' },
  { value: 'mes', label: 'Escolher mês' },
  { value: 'ano', label: 'Escolher ano' },
]

const STATUS_COR: Record<string, string> = {
  entregue: '#22c55e',
  caminho: '#f59e0b',
  preparo: '#4a7fd4',
  novo: '#8b5cf6',
  cancelado: '#ef4444',
}

const METRICAS_CONFIG: { key: keyof MetricasRelatorio; label: string; color: string; icon: ReactNode; moeda?: boolean }[] = [
  { key: 'totalMercados', label: 'Total de mercados', color: '#4a7fd4', icon: <IconStore size={22} /> },
  { key: 'pedidosConcluidos', label: 'Pedidos concluídos', color: '#22c55e', icon: <IconShoppingCart size={22} /> },
  { key: 'pedidosMes', label: 'Pedidos no mês', color: '#f59e0b', icon: <IconReceipt size={22} /> },
  { key: 'entregasConcluidas', label: 'Entregas concluídas', color: '#06b6d4', icon: <IconTruck size={22} /> },
  { key: 'receitaTotal', label: 'Receita total', color: '#8b5cf6', icon: <IconCreditCard size={22} />, moeda: true },
]

export default function Relatorios() {
  const [dados, setDados] = useState<RelatorioData | null>(null)
  const [periodo, setPeriodo] = useState('tudo')
  const [dataInicio, setDataInicio] = useState('')
  const [loading, setLoading] = useState(true)

  const carregar = useCallback(() => {
    const params = new URLSearchParams()
    params.set('periodo', periodo)
    if (dataInicio) params.set('data_inicio', dataInicio)
    api.adminRelatorios(params.toString())
      .then(setDados)
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [periodo, dataInicio])

  useEffect(() => {
    carregar()
  }, [carregar])

  function handleAplicar(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    carregar()
  }

  function formatarContagem(v: number | string) {
    return Math.round(Number(v) || 0).toLocaleString('pt-BR')
  }

  function formatarMoeda(v: number | string) {
    return (Number(v) || 0).toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  }

  if (loading && !dados) {
    return (
      <div className="adm-loading-grid">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="adm-skeleton-card" />
        ))}
      </div>
    )
  }

  if (!dados) return <p className="adm-erro">Erro ao carregar relatorios</p>

  return (
    <div className="adm-relatorios">
      <form className="adm-filtros" onSubmit={handleAplicar}>
        <div className="adm-filtro-botoes">
          {PERIODO_OPTIONS.map(opt => (
            <button
              key={opt.value}
              type="button"
              className={`adm-filtro-btn${periodo === opt.value ? ' active' : ''}`}
              onClick={() => setPeriodo(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {periodo !== 'tudo' && (
          <input
            type={periodo === 'ano' ? 'number' : periodo === 'mes' ? 'month' : 'date'}
            className="adm-filtro-data"
            value={dataInicio}
            onChange={e => setDataInicio(e.target.value)}
            placeholder={periodo === 'ano' ? 'AAAA' : undefined}
          />
        )}
        <button type="submit" className="adm-btn-aplicar">Aplicar filtros</button>
      </form>

      <div className="adm-stats-grid">
        {METRICAS_CONFIG.map(({ key, label, color, icon, moeda }) => (
          <div key={key} className="adm-stat-card" style={{ borderTopColor: color }}>
            <div className="adm-stat-icon" style={{ color }}>{icon}</div>
            <div className="adm-stat-info">
              <span className="adm-stat-val">
                {moeda ? `R$ ${formatarMoeda(dados.metricas[key])}` : formatarContagem(dados.metricas[key])}
              </span>
              <span className="adm-stat-lbl">{label}</span>
            </div>
          </div>
        ))}
      </div>

      <div className="adm-charts-col">
        {dados.pedidosPorPeriodo.length > 0 ? (
          <div className="adm-chart-box">
            <h3>Pedidos por Periodo</h3>
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={dados.pedidosPorPeriodo} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="var(--azul-borda)" />
                <XAxis type="number" stroke="var(--cinza-texto)" fontSize={12} />
                <YAxis dataKey="mes" type="category" stroke="var(--cinza-texto)" fontSize={12} width={60} />
                <Tooltip
                  contentStyle={{ background: 'var(--azul-card)', border: '1px solid var(--azul-borda)', borderRadius: 8 }}
                  labelStyle={{ color: 'var(--branco)' }}
                />
                <Bar dataKey="total" fill="#4a7fd4" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="adm-chart-box">
            <h3>Pedidos por Periodo</h3>
            <p className="adm-empty">Nenhum pedido no período selecionado.</p>
          </div>
        )}

        {dados.mercadosPorTipo.length > 0 ? (
          <div className="adm-chart-box">
            <h3>Mercados por Tipo</h3>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={dados.mercadosPorTipo} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="var(--azul-borda)" />
                <XAxis type="number" stroke="var(--cinza-texto)" fontSize={12} />
                <YAxis dataKey="tipo" type="category" stroke="var(--cinza-texto)" fontSize={12} width={80} />
                <Tooltip
                  contentStyle={{ background: 'var(--azul-card)', border: '1px solid var(--azul-borda)', borderRadius: 8 }}
                  labelStyle={{ color: 'var(--branco)' }}
                />
                <Bar dataKey="total" fill="#f59e0b" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="adm-chart-box">
            <h3>Mercados por Tipo</h3>
            <p className="adm-empty">Nenhum dado de mercado disponível.</p>
          </div>
        )}

        {dados.entregasPorTipo.length > 0 ? (
          <div className="adm-chart-box">
            <h3>Entregas por Tipo</h3>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={dados.entregasPorTipo} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="var(--azul-borda)" />
                <XAxis type="number" stroke="var(--cinza-texto)" fontSize={12} />
                <YAxis dataKey="status" type="category" stroke="var(--cinza-texto)" fontSize={12} width={80} />
                <Tooltip
                  contentStyle={{ background: 'var(--azul-card)', border: '1px solid var(--azul-borda)', borderRadius: 8 }}
                  labelStyle={{ color: 'var(--branco)' }}
                />
                <Bar dataKey="total" radius={[0, 4, 4, 0]}>
                  {dados.entregasPorTipo.map((entry, i) => (
                    <Cell key={i} fill={STATUS_COR[entry.status] ?? '#888'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="adm-chart-box">
            <h3>Entregas por Tipo</h3>
            <p className="adm-empty">Nenhum dado de entrega disponível.</p>
          </div>
        )}
      </div>
    </div>
  )
}
