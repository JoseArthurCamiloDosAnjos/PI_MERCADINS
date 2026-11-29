import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../services/api';
import LoadingOverlay from '../../components/LoadingOverlay';
import './CarrinhoGenerico.css';

interface MercadoCarrinho {
  id_mercado: number;
  nome: string;
  slug: string;
  foto_perfil?: string;
  cor_base?: string;
  cidade?: string;
  estado?: string;
  totalItens: number;
  totalValor: number;
}

export default function CarrinhoGenerico() {
  const navigate = useNavigate();
  const [mercados, setMercados] = useState<MercadoCarrinho[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    async function resolverCarrinhoAtivo() {
      try {
        // 1. Verificar localStorage para carrinhos salvos
        const carrinhosLocais: Record<string, unknown[]> = {};
        for (let i = 0; i < localStorage.length; i++) {
          const chave = localStorage.key(i);
          if (chave?.startsWith('carrinho_')) {
            const mercadoId = chave.replace('carrinho_', '');
            try {
              const itens = JSON.parse(localStorage.getItem(chave) ?? '[]');
              if (Array.isArray(itens) && itens.length > 0) {
                carrinhosLocais[mercadoId] = itens;
              }
            } catch {
              // ignora parse errors
            }
          }
        }

        const mercadoIds = Object.keys(carrinhosLocais).map(Number).filter(id => id > 0);
        
        if (mercadoIds.length === 0) {
          // Nenhum carrinho local - redirecionar para home
          navigate('/');
          return;
        }

        // 2. Buscar dados dos mercados
        const mercadosData = await Promise.all(
          mercadoIds.map(async (id) => {
            try {
              const res = await api.buscarMercado(id);
              const m = res.mercado;
              const itens = carrinhosLocais[id] as Array<{
                produto: { preco?: number; id_produto?: number };
                quantidade: number;
              }>;
              const totalItens = itens.reduce((s, i) => s + (i.quantidade ?? 0), 0);
              const totalValor = itens.reduce(
                (s, i) => s + Number(i.produto.preco ?? 0) * (i.quantidade ?? 0),
                0
              );
              return {
                id_mercado: m.id_mercado,
                nome: m.nome,
                slug: m.slug,
                foto_perfil: m.foto_perfil,
                cor_base: m.cor_base,
                cidade: m.cidade,
                estado: m.estado,
                totalItens,
                totalValor,
              } as MercadoCarrinho;
            } catch {
              return null;
            }
          })
        );

        const validos = mercadosData.filter((m): m is MercadoCarrinho => m !== null);
        
        if (validos.length === 0) {
          navigate('/');
          return;
        }

        // 3. Se há apenas um carrinho, redirecionar direto
        if (validos.length === 1) {
          navigate(`/${validos[0].slug}/carrinho`);
          return;
        }

        // 4. Múltiplos carrinhos - mostrar seleção
        setMercados(validos.sort((a, b) => b.totalItens - a.totalItens));
      } catch {
        setErro('Erro ao carregar carrinhos');
      } finally {
        setCarregando(false);
      }
    }

    resolverCarrinhoAtivo();
  }, [navigate]);

  if (carregando) {
    return <LoadingOverlay mensagem="Carregando carrinhos..." />;
  }

  if (erro || mercados.length === 0) {
    return (
      <div className="carrinho-generico-vazio">
        <div className="carrinho-generico-icone">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="9" cy="21" r="1" />
            <circle cx="20" cy="21" r="1" />
            <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
          </svg>
        </div>
        <h2>Nenhum carrinho ativo</h2>
        <p>Você não tem itens salvos em nenhum mercado.</p>
        <button className="btn-primario" onClick={() => navigate('/')}>
          Ir para a home
        </button>
      </div>
    );
  }

  return (
    <section className="carrinho-generico">
      <div className="carrinho-generico-container">
        <header className="carrinho-generico-header">
          <h1>Seus carrinhos ativos</h1>
          <p>Você tem itens em {mercados.length} mercado{mercados.length !== 1 ? 's' : ''}. Escolha qual deseja acessar:</p>
        </header>

        <div className="carrinho-generico-lista" role="list">
          {mercados.map((mercado) => (
            <article 
              key={mercado.id_mercado} 
              className="carrinho-generico-card"
              role="listitem"
            >
              <div 
                className="carrinho-generico-card-imagem"
                style={mercado.cor_base ? { backgroundColor: mercado.cor_base } : undefined}
              >
                {mercado.foto_perfil ? (
                  <img src={mercado.foto_perfil} alt={mercado.nome} />
                ) : (
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="9" cy="21" r="1" />
                    <circle cx="20" cy="21" r="1" />
                    <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
                  </svg>
                )}
              </div>

              <div className="carrinho-generico-card-info">
                <h3>{mercado.nome}</h3>
                <p className="carrinho-generico-card-local">
                  {mercado.cidade}{mercado.estado ? ` - ${mercado.estado}` : ''}
                </p>
                <div className="carrinho-generico-card-resumo">
                  <span>{mercado.totalItens} item{mercado.totalItens !== 1 ? 's' : ''}</span>
                  <strong>R$ {mercado.totalValor.toFixed(2).replace('.', ',')}</strong>
                </div>
              </div>

              <button
                className="carrinho-generico-card-botao"
                onClick={() => navigate(`/${mercado.slug}/carrinho`)}
              >
                Acessar carrinho
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="5" y1="12" x2="19" y2="12" />
                  <polyline points="12 5 19 12 12 19" />
                </svg>
              </button>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}