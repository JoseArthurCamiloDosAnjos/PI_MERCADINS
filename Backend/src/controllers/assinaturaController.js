const { conectar } = require('../db/neon');
const asaas = require('../services/asaasService');
const {
  CARENCIA_DIAS,
  proximaVigencia,
  encerrarVencidas,
  reativarMercados,
  resumoVigencia,
} = require('../services/vigenciaService');
const { LIMITES_PLANOS } = require('../utils/planos');
const { validarDadosMercado, criarMercadoCompleto } = require('./marketController');
const { MENSAGEM_ACEITE_OBRIGATORIO } = require('../utils/termos');
const { processarPagamentoPedido } = require('./pedidoController');

function infoPlano(assinatura) {
  const plano = asaas.obterPlano(assinatura.codigo_plano, assinatura.ciclo);
  if (plano) return plano;
  return {
    codigo: assinatura.codigo_plano,
    nome: LIMITES_PLANOS[assinatura.codigo_plano]?.nome || assinatura.codigo_plano,
    ciclo: assinatura.ciclo,
    valor: Number(assinatura.valor || 0),
  };
}

// Confere se o pagamento aprovado pertence EXATAMENTE à assinatura contratada
// (mesma subscription no Asaas e mesmo valor do plano). Pagamento divergente
// NUNCA ativa um plano diferente do contratado — vira log CRÍTICO.
function pagamentoConfereComAssinatura(assinatura, pagamento) {
  const motivos = [];

  const subPagamento = pagamento?.subscription || null;
  if (subPagamento && assinatura.asaas_subscription_id && subPagamento !== assinatura.asaas_subscription_id) {
    motivos.push(
      `subscription do pagamento (${subPagamento}) difere da assinatura (${assinatura.asaas_subscription_id})`
    );
  }

  const valorPago = Number(pagamento?.value);
  const valorContratado = Number(assinatura.valor);
  if (Number.isFinite(valorPago) && Number.isFinite(valorContratado) && Math.abs(valorPago - valorContratado) > 0.01) {
    motivos.push(
      `valor pago (R$ ${valorPago}) difere do contratado (R$ ${valorContratado}) para o plano "${assinatura.codigo_plano}"`
    );
  }

  return { ok: motivos.length === 0, motivos };
}

// Cria (ou recupera) o mercado da assinatura e grava assinaturas.id_mercado.
// PRÉ-REQUISITO: o chamador já está numa transação com a linha da assinatura
// travada (SELECT ... FOR UPDATE). Assim webhook, polling de minhaAssinatura e
// novo checkout disputando ao mesmo tempo só permitem UMA criação — os demais
// recebem o mercado já vinculado (nunca duplica cadastro).
async function vincularMercado(tx, sql, assinatura) {
  if (assinatura.id_mercado) {
    const [mercado] = await tx`
      SELECT * FROM mercados WHERE id_mercado = ${assinatura.id_mercado}
    `;
    return mercado || null;
  }
  if (!assinatura.dados_mercado) return null;

  const dados = typeof assinatura.dados_mercado === 'string'
    ? JSON.parse(assinatura.dados_mercado)
    : assinatura.dados_mercado;

  if (!Object.prototype.hasOwnProperty.call(LIMITES_PLANOS, assinatura.codigo_plano)) {
    throw new Error(
      `Plano "${assinatura.codigo_plano}" da assinatura ${assinatura.id} não é reconhecido — ` +
      'mercado NÃO criado para não ativar um plano errado.'
    );
  }

  const validacao = validarDadosMercado(dados);
  if (validacao.erro) {
    throw new Error(`Dados do mercado inválidos (assinatura ${assinatura.id}): ${validacao.erro}`);
  }
  // O plano do mercado vem SEMPRE do plano da assinatura confirmada — nunca de
  // valor herdado do JSON do checkout — para o contratado ser o ativado.
  validacao.dados.plano = assinatura.codigo_plano;

  // criarMercadoCompleto recebe o POOL (autocommit) de propósito: suas tarefas
  // em background (notificação, subconta Asaas, geocodificação) usam a própria
  // conexão e não podem herdar o client desta transação.
  const mercado = await criarMercadoCompleto(sql, assinatura.id_usuario, validacao.dados);

  const [vinculadas] = await tx`
    UPDATE assinaturas
    SET id_mercado = ${mercado.id_mercado}, atualizada_em = NOW()
    WHERE id = ${assinatura.id} AND id_mercado IS NULL
    RETURNING id
  `;

  if (vinculadas.length === 0) {
    const [oficial] = await tx`
      SELECT m.* FROM assinaturas a
      JOIN mercados m ON m.id_mercado = a.id_mercado
      WHERE a.id = ${assinatura.id}
    `;
    if (oficial) {
      console.warn(
        `[assinatura] assinatura ${assinatura.id}: vínculo já existia (mercado ${oficial.id_mercado}); ` +
        `mercado ${mercado.id_mercado} desta tentativa ficou sem vincular — revisar.`
      );
      return oficial;
    }
  }

  console.log(
    `[assinatura] mercado ${mercado.id_mercado} criado e vinculado — assinatura=${assinatura.id} ` +
    `usuario=${assinatura.id_usuario} plano=${assinatura.codigo_plano}`
  );
  return mercado;
}

// Cria/recupera o mercado da assinatura com trava na linha (FOR UPDATE):
// webhook, polling e checkout podem disputar — só um cria; os demais recebem o
// mercado já vinculado. Uso com o POOL (não com um tx em andamento).
async function criarMercadoDaAssinatura(sql, assinatura) {
  return sql.transaction(async (tx) => {
    const [atual] = await tx`
      SELECT * FROM assinaturas WHERE id = ${assinatura.id} FOR UPDATE
    `;
    if (!atual) return null;
    return vincularMercado(tx, sql, atual);
  });
}

async function registrarFatura(sql, assinatura, pagamento) {
  const statusPagamento = pagamento.status || 'PENDING';
  const metodo = pagamento.billingType || '';
  const vencimento = pagamento.dueDate || null;
  const pagoEm = pagamento.paymentDate || null;
  const valor = pagamento.value != null ? Number(pagamento.value).toFixed(2) : null;
  const ehPago = asaas.pagamentoPago(statusPagamento);
  const pagoEmFinal = ehPago ? (pagoEm || new Date().toISOString().slice(0, 10)) : null;

  // Upsert por asaas_payment_id (UNIQUE): webhooks repetidos atualizam a MESMA
  // linha em vez de duplicar ou explodir com violação de chave. O id_assinatura
  // original é preservado — o pagamento continua vinculado à assinatura em que
  // foi registrado.
  await sql`
    INSERT INTO pagamentos (id_assinatura, asaas_payment_id, valor, status, metodo, vencimento, pago_em)
    VALUES (
      ${assinatura.id}, ${pagamento.id}, ${valor}, ${statusPagamento}, ${metodo}, ${vencimento}, ${pagoEmFinal}
    )
    ON CONFLICT (asaas_payment_id) DO UPDATE SET
      status = EXCLUDED.status,
      metodo = EXCLUDED.metodo,
      vencimento = COALESCE(EXCLUDED.vencimento, pagamentos.vencimento),
      pago_em = COALESCE(EXCLUDED.pago_em, pagamentos.pago_em)
  `;
}

// Confirma a assinatura e cria/atualiza o mercado. Transação com FOR UPDATE:
// confirmações simultâneas (webhook + polling) são serializadas e o mercado é
// criado uma única vez. Recusa pagamentos de assinaturas canceladas ou com
// valor/subscription divergentes do contratado (log CRÍTICO, nada é alterado).
// Retorna true = confirmada; false = retida para análise manual.
async function confirmarAssinatura(sql, assinatura, pagamento) {
  return sql.transaction(async (tx) => {
    const [atual] = await tx`
      SELECT * FROM assinaturas WHERE id = ${assinatura.id} FOR UPDATE
    `;
    if (!atual) {
      console.error(
        `[assinatura] CRÍTICO — confirmação ignorada: assinatura ${assinatura.id} não existe mais ` +
        `(usuario=${assinatura.id_usuario}, pagamento=${pagamento?.id || 's/n'}).`
      );
      return false;
    }

    if (atual.status === 'cancelada') {
      console.error(
        `[assinatura] CRÍTICO — pagamento ${pagamento?.id || 's/n'} aprovado para a assinatura ${atual.id} ` +
        `CANCELADA (usuario=${atual.id_usuario}, plano=${atual.codigo_plano}, valor=${pagamento?.value ?? 's/n'}). ` +
        'NÃO foi ativada — ativar poderia trocar o plano já contratado pelo usuário. Revisão manual necessária.'
      );
      return false;
    }

    const confere = pagamentoConfereComAssinatura(atual, pagamento);
    if (!confere.ok) {
      console.error(
        `[assinatura] CRÍTICO — pagamento ${pagamento?.id || 's/n'} aprovado NÃO ativou a assinatura ${atual.id} ` +
        `(usuario=${atual.id_usuario}, plano contratado=${atual.codigo_plano}): ${confere.motivos.join(' | ')}. ` +
        'Pagamento retido para análise manual (nenhum dado alterado).'
      );
      return false;
    }

    const statusAntes = atual.status;
    const base = pagamento.paymentDate || pagamento.dueDate || null;
    const proximo = pagamento.nextPaymentDate || proximaVigencia(atual.ciclo, base);

    await tx`
      UPDATE assinaturas
      SET status = 'ativa',
          proximo_pagamento = COALESCE(${proximo}, proximo_pagamento),
          atualizada_em = NOW()
      WHERE id = ${atual.id} AND status <> 'cancelada'
      RETURNING id
    `;

    if (!atual.id_mercado && atual.dados_mercado) {
      await vincularMercado(tx, sql, atual);
    } else if (atual.id_mercado && atual.codigo_plano) {
      if (Object.prototype.hasOwnProperty.call(LIMITES_PLANOS, atual.codigo_plano)) {
        // Upgrade/alteração de plano: sincroniza o plano do mercado já existente
        // com o plano da assinatura confirmada (ex.: basico → profissional).
        await tx`
          UPDATE mercados
          SET plano = ${atual.codigo_plano}
          WHERE id_mercado = ${atual.id_mercado}
            AND plano IS DISTINCT FROM ${atual.codigo_plano}
        `;
      } else {
        console.error(
          `[assinatura] CRÍTICO — codigo_plano desconhecido "${atual.codigo_plano}" na assinatura ${atual.id}; ` +
          'plano do mercado NÃO alterado.'
        );
      }
    }

    await reativarMercados(tx, atual);

    console.log(
      `[assinatura] CONFIRMADA assinatura=${atual.id} usuario=${atual.id_usuario} ` +
      `plano=${atual.codigo_plano} ciclo=${atual.ciclo} status_antes=${statusAntes} ` +
      `pagamento=${pagamento?.id || 's/n'} valor=${pagamento?.value ?? 's/n'}`
    );
    return true;
  });
}

async function sincronizarComAsaas(sql, assinatura) {
  if (!assinatura.asaas_subscription_id) return { confirmado: false, pagamento: null };
  if (assinatura.status === 'ativa') return { confirmado: true, pagamento: null };
  if (!['pendente', 'inadimplente'].includes(assinatura.status)) {
    return { confirmado: false, pagamento: null };
  }

  const cobrancas = await asaas.buscarPagamentosAssinatura(assinatura.asaas_subscription_id);

  const confirmada = cobrancas.find((p) => asaas.pagamentoPago(p.status));
  if (confirmada) {
    await registrarFatura(sql, assinatura, confirmada);
    const ok = await confirmarAssinatura(sql, assinatura, confirmada);
    if (!ok) {
      console.error(
        `[sync] assinatura ${assinatura.id}: pagamento ${confirmada.id} pago no Asaas mas a confirmação ` +
        'foi retida (ver logs CRÍTICOS acima) — assinatura segue pendente.'
      );
    }
    return { confirmado: ok, pagamento: confirmada };
  }

  const pendente = cobrancas.find((p) => p.status === 'PENDING') || cobrancas[0] || null;
  if (pendente) await registrarFatura(sql, assinatura, pendente);
  return { confirmado: false, pagamento: pendente };
}

// O checkout é aberto em NOVA ABA pelo frontend. O retorno NÃO depende do
// callback.successUrl do Asaas (redirecionamento instável): a confirmação vem
// do webhook Asaas (token) reforçada pelo polling de minhaAssinatura.
const criarCheckout = async (req, res) => {
  const id_usuario = req.usuarioId;
  const { codigo_plano, ciclo, mercado } = req.body;

  if (!codigo_plano || !['basico', 'profissional'].includes(codigo_plano)) {
    return res.status(400).json({ erro: 'Plano inválido.' });
  }
  if (!ciclo || !['mensal', 'anual'].includes(ciclo)) {
    return res.status(400).json({ erro: 'Ciclo de cobrança inválido.' });
  }
  if (!mercado || typeof mercado !== 'object') {
    return res.status(400).json({ erro: 'Dados do mercado ausentes.' });
  }

  const cicloDb = ciclo === 'anual' ? 'ANUAL' : 'MENSAL';
  const plano = asaas.obterPlano(codigo_plano, cicloDb);
  if (!plano) {
    return res.status(400).json({ erro: 'Plano não encontrado.' });
  }

  try {
    const sql = await conectar();

    if (mercado.aceite_termos !== true) {
      return res.status(400).json({ erro: MENSAGEM_ACEITE_OBRIGATORIO });
    }

    const validacao = validarDadosMercado({
      ...mercado,
      plano: codigo_plano,
      termos_ip: req.ip,
    });
    if (validacao.erro) {
      return res.status(400).json({ erro: validacao.erro });
    }

    console.log(
      `[checkout] usuario=${id_usuario} plano=${plano.codigo} (${plano.nome}) ` +
      `ciclo=${cicloDb} valor=${plano.valor} cnpj=${validacao.dados.cnpj}`
    );

    // Transação + trava por usuário: cliques duplos ou abas concorrentes do
    // MESMO usuário são serializados — nunca duas assinaturas (duas cobranças)
    // para o mesmo checkout. As chamadas à API do Asaas acontecem dentro da
    // trava de propósito: um checkout por usuário por vez.
    const resultado = await sql.transaction(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(hashtext(${'checkout:' + id_usuario}))`;

      const [assinaturaExistente] = await tx`
        SELECT * FROM assinaturas
        WHERE id_usuario = ${id_usuario}
          AND status IN ('pendente', 'ativa', 'inadimplente')
        ORDER BY id DESC
        LIMIT 1
      `;

      if (assinaturaExistente) {
        let jaTemLoja = false;
        if (assinaturaExistente.id_mercado) {
          const [mercadoJaExiste] = await tx`
            SELECT * FROM mercados WHERE id_mercado = ${assinaturaExistente.id_mercado}
          `;
          jaTemLoja = !!mercadoJaExiste;
        }

        if (!jaTemLoja) {
          // A assinatura pendente pode já ter sido PAGA no Asaas antes desta
          // nova tentativa (a linha ainda diz "pendente"). Sincroniza ANTES de
          // decidir cancelar/retomar para nunca cancelar uma assinatura paga.
          if (assinaturaExistente.status === 'pendente' && assinaturaExistente.asaas_subscription_id) {
            try {
              const sincronia = await sincronizarComAsaas(sql, assinaturaExistente);
              if (sincronia.confirmado) {
                const [paga] = await tx`
                  SELECT * FROM assinaturas WHERE id = ${assinaturaExistente.id}
                `;
                const mercadoRecuperado = paga ? await criarMercadoDaAssinatura(sql, paga) : null;
                console.log(
                  `[checkout] usuario=${id_usuario}: assinatura ${assinaturaExistente.id} já paga no Asaas — ` +
                  'loja recuperada sem nova cobrança.'
                );
                return {
                  status: 200,
                  corpo: {
                    mensagem: 'Pagamento já confirmado: sua loja foi criada.',
                    status: 'ativa',
                    mercado: mercadoRecuperado || undefined,
                  },
                };
              }
            } catch (eSync) {
              console.error(
                `[checkout] sincronização prévia da assinatura ${assinaturaExistente.id} falhou ` +
                `(${eSync.message}) — seguindo o fluxo normal.`
              );
            }
          }

          if (assinaturaExistente.status !== 'pendente') {
            try {
              const mercadoRecuperado = await criarMercadoDaAssinatura(sql, assinaturaExistente);
              if (mercadoRecuperado) {
                return {
                  status: 200,
                  corpo: {
                    mensagem: 'Pagamento já confirmado: sua loja foi criada.',
                    status: 'ativa',
                    mercado: mercadoRecuperado,
                  },
                };
              }
            } catch (eRec) {
              console.error(`ERRO criarCheckout (recuperar loja da assinatura ${assinaturaExistente.id}):`, eRec.message);
            }
            return {
              status: 409,
              corpo: {
                erro: 'Seu pagamento já foi confirmado, mas a loja ainda não pôde ser criada. Abra a tela de Assinaturas e tente novamente.',
                status: assinaturaExistente.status,
              },
            };
          }

          let mesmoFormulario = false;
          if (assinaturaExistente.asaas_subscription_id) {
            // Compara sem termos_ip (muda de rede para rede): sem isso, toda
            // nova tentativa de mesmo formulário cancelaria a assinatura antiga.
            const [igual] = await tx`
              SELECT 1 FROM assinaturas
              WHERE id = ${assinaturaExistente.id}
                AND codigo_plano = ${plano.codigo}
                AND ciclo = ${cicloDb}
                AND (dados_mercado - 'termos_ip') = (${JSON.stringify(validacao.dados)}::jsonb - 'termos_ip')
            `;
            mesmoFormulario = !!igual;
          }

          if (mesmoFormulario) {
            let faturaRetomada = null;
            try {
              faturaRetomada = await asaas.buscarFaturaAssinatura(assinaturaExistente.asaas_subscription_id);
            } catch { /* falha ignorada */ }

            if (faturaRetomada?.invoiceUrl) {
              console.log(`[checkout] retomada ${assinaturaExistente.id} → fatura ${faturaRetomada.id}`);
              return {
                status: 200,
                corpo: {
                  mensagem: 'Você já possui uma assinatura pendente. Retome o pagamento.',
                  status: assinaturaExistente.status,
                  idAssinatura: assinaturaExistente.id,
                  urlCheckout: faturaRetomada.invoiceUrl,
                },
              };
            }
          }

          console.log(
            `[checkout] usuario=${id_usuario}: descartando assinatura pendente ${assinaturaExistente.id} ` +
            `(plano=${assinaturaExistente.codigo_plano}) — plano/formulário diferente da nova escolha.`
          );
          if (assinaturaExistente.asaas_subscription_id) {
            try {
              await asaas.cancelarAssinatura(assinaturaExistente.asaas_subscription_id);
            } catch (eCancel) {
              console.warn(
                `[checkout] falha ao cancelar assinatura Asaas ${assinaturaExistente.asaas_subscription_id}: ${eCancel.message}`
              );
            }
          }
          await tx`
            UPDATE assinaturas
            SET status = 'cancelada', atualizada_em = NOW()
            WHERE id = ${assinaturaExistente.id}
          `;
        }
      }

      const [usuario] = await tx`
        SELECT nome, email, cpf, telefone FROM usuarios WHERE id_usuario = ${id_usuario}
      `;
      if (!usuario) {
        return { status: 404, corpo: { erro: 'Usuário não encontrado.' } };
      }

      const customer = await asaas.criarCustomer({
        nome: usuario.nome,
        email: usuario.email,
        cpfCnpj: usuario.cpf || undefined,
        mobilePhone: usuario.telefone || undefined,
      });
      const customerId = customer.id;

      // Sem callback.successUrl: a aba do Asaas é aberta pelo frontend e o
      // retorno é dado pelo webhook + polling (nunca pelo fechamento da aba).
      const assinaturaAsaas = await asaas.criarAssinatura({
        customerId,
        valor: plano.valor,
        ciclo: cicloDb,
        descricao: `Plano ${plano.nome} Mercadins — ${cicloDb === 'ANUAL' ? 'anual' : 'mensal'}`,
        billingType: 'UNDEFINED',
      });

      const fatura = await asaas.buscarFaturaAssinatura(assinaturaAsaas.id);
      console.log(`[checkout] assinatura ${assinaturaAsaas.id} → fatura ${fatura?.id || 'não achou'} (${fatura?.invoiceUrl || 'sem url'})`);
      const urlCheckout = fatura?.invoiceUrl || null;

      const [assinatura] = await tx`
        INSERT INTO assinaturas (
          id_usuario, id_mercado, codigo_plano, ciclo, valor,
          asaas_customer_id, asaas_subscription_id, status, proximo_pagamento, dados_mercado
        ) VALUES (
          ${id_usuario},
          null,
          ${plano.codigo}, ${cicloDb}, ${plano.valor.toFixed(2)},
          ${customerId}, ${assinaturaAsaas.id}, 'pendente', ${assinaturaAsaas.nextDueDate || null},
          ${JSON.stringify(validacao.dados)}
        )
        RETURNING *
      `;

      console.log(
        `[checkout] assinatura local ${assinatura.id} criada — usuario=${id_usuario} ` +
        `plano=${plano.codigo} (${plano.nome}) ciclo=${cicloDb} valor=${plano.valor} ` +
        `asaas_subscription=${assinaturaAsaas.id}`
      );

      return {
        status: 201,
        corpo: {
          mensagem: 'Assinatura criada. Finalize o pagamento para ativar.',
          idAssinatura: assinatura.id,
          urlCheckout,
        },
      };
    });

    res.status(resultado.status).json(resultado.corpo);
  } catch (err) {
    console.error(`ERRO criarCheckout (usuario=${id_usuario}, plano=${codigo_plano}):`, err);
    res.status(err.status || 500).json({ erro: err.message || 'Não foi possível iniciar o checkout.' });
  }
};

const minhaAssinatura = async (req, res) => {
  const id_usuario = req.usuarioId;
  try {
    const sql = await conectar();

    await encerrarVencidas(sql);

    let lista = await sql`
      SELECT * FROM assinaturas
      WHERE id_usuario = ${id_usuario}
      ORDER BY id DESC
    `;
    if (lista.length === 0) {
      return res.json({ assinatura: null, assinaturas: [], pagamentos: [] });
    }

    let pagamentoAsaas = null;
    let confirmouAlguma = false;
    for (const item of lista) {
      if (!['pendente', 'inadimplente'].includes(item.status)) continue;
      try {
        const sincronia = await sincronizarComAsaas(sql, item);
        if (item.id === lista[0].id) pagamentoAsaas = sincronia.pagamento || null;
        if (sincronia.confirmado) confirmouAlguma = true;
      } catch (eSync) {
        console.error(`ERRO minhaAssinatura (sincronizar Asaas #${item.id}):`, eSync.message);
      }
    }
    if (confirmouAlguma) {
      lista = await sql`
        SELECT * FROM assinaturas
        WHERE id_usuario = ${id_usuario}
        ORDER BY id DESC
      `;
    }
    const assinatura = lista[0];

    const vigencia = resumoVigencia(assinatura);

    let mercadoRecuperado = null;
    for (const item of lista) {
      if (item.status !== 'ativa' || item.id_mercado || !item.dados_mercado) continue;
      try {
        const criado = await criarMercadoDaAssinatura(sql, item);
        if (criado) {
          item.id_mercado = criado.id_mercado;
          if (item.id === assinatura.id) mercadoRecuperado = criado;
        }
      } catch (eRec) {
        console.error(`ERRO minhaAssinatura (recuperar mercado #${item.id}):`, eRec);
      }
    }

    let mercado_status = null;
    if (assinatura.id_mercado) {
      const [mercadoDaAssinatura] = await sql`
        SELECT id_mercado, nome, status, suspenso_em
        FROM mercados WHERE id_mercado = ${assinatura.id_mercado}
      `;
      mercado_status = mercadoDaAssinatura || null;
    }

    for (const item of lista) {
      item.url_pagamento = null;
      if (item.status === 'pendente' && item.asaas_subscription_id) {
        try {
          item.url_pagamento = await asaas.buscarUrlPagamento(item.asaas_subscription_id);
        } catch (eUrl) {
          console.error(`ERRO minhaAssinatura (buscar URL #${item.id}):`, eUrl);
        }
      }
    }
    const urlPagamento = assinatura.url_pagamento || null;

    let pagamentos = [];
    try {
      pagamentos = await sql`
        SELECT id, asaas_payment_id, valor, status, metodo, vencimento, pago_em, criado_em
        FROM pagamentos
        WHERE id_assinatura = ${assinatura.id}
        ORDER BY id DESC
        LIMIT 12
      `;
    } catch (ePag) {
      console.error('ERRO minhaAssinatura (listar pagamentos):', ePag);
    }

    const mercadosPorId = new Map();
    for (const idMerc of new Set(lista.map((a) => a.id_mercado).filter(Boolean))) {
      try {
        const [merc] = await sql`
          SELECT id_mercado, nome, status, suspenso_em
          FROM mercados WHERE id_mercado = ${idMerc}
        `;
        if (merc) mercadosPorId.set(idMerc, merc);
      } catch (eMerc) {
        console.error('ERRO minhaAssinatura (buscar mercado vinculado):', eMerc);
      }
    }

    const assinaturas = lista.map((item) => {
      const vig = resumoVigencia(item);
      return {
        id: item.id,
        status: item.status,
        codigo_plano: item.codigo_plano,
        ciclo: item.ciclo,
        valor: item.valor,
        plano: infoPlano(item),
        proximo_pagamento: item.proximo_pagamento,
        validade_ate: vig.validade_ate,
        dias_restantes: vig.dias_restantes,
        mercado: item.id_mercado ? mercadosPorId.get(item.id_mercado) || null : null,
        url_pagamento: item.url_pagamento || null,
        criada_em: item.criada_em,
      };
    });

    res.json({
      assinatura,
      assinaturas,
      plano: infoPlano(assinatura),
      validade_ate: vigencia.validade_ate,
      dias_restantes: vigencia.dias_restantes,
      carencia_dias: CARENCIA_DIAS,
      mercado_status,
      pagamento_asaas: pagamentoAsaas
        ? {
            id: pagamentoAsaas.id,
            status: pagamentoAsaas.status,
            vencimento: pagamentoAsaas.dueDate || null,
            valor: pagamentoAsaas.value ?? null,
          }
        : null,
      pagamentos,
      urlPagamento,
      mercado: mercadoRecuperado || undefined,
    });
  } catch (err) {
    console.error('ERRO minhaAssinatura:', err);
    res.status(500).json({ erro: 'Não foi possível carregar a assinatura.' });
  }
};

const cancelarAssinatura = async (req, res) => {
  const id_usuario = req.usuarioId;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ erro: 'Assinatura inválida.' });
  }

  try {
    const sql = await conectar();

    const [assinatura] = await sql`
      SELECT * FROM assinaturas WHERE id = ${id} AND id_usuario = ${id_usuario}
    `;
    if (!assinatura) {
      return res.status(404).json({ erro: 'Assinatura não encontrada.' });
    }
    if (assinatura.status === 'cancelada') {
      return res.status(400).json({ erro: 'Assinatura já cancelada.' });
    }

    if (assinatura.asaas_subscription_id) {
      await asaas.cancelarAssinatura(assinatura.asaas_subscription_id);
    }

    await sql`
      UPDATE assinaturas
      SET status = 'cancelada', atualizada_em = NOW()
      WHERE id = ${id}
    `;

    res.json({ mensagem: 'Assinatura cancelada com sucesso.' });
  } catch (err) {
    console.error('ERRO cancelarAssinatura:', err);
    res.status(500).json({ erro: err.message || 'Não foi possível cancelar a assinatura.' });
  }
};

const webhookAsaas = async (req, res) => {
  let eventId = null;
  try {
    // ── 1. Autenticação ────────────────────────────────────────────────────────
    const tokensAceitos = String(process.env.ASAAS_WEBHOOK_TOKEN || '')
      .split(',')
      .map((token) => token.trim())
      .filter(Boolean);
    const tokenRecebido = String(
      req.headers['asaas-access-token'] || req.headers['webhook-security-token'] || ''
    ).trim();

    if (tokensAceitos.length === 0) {
      console.warn('webhookAsaas: ASAAS_WEBHOOK_TOKEN ausente — rejeitando eventos (fail-closed).');
      return res.status(401).json({ erro: 'Webhook não configurado (ASAAS_WEBHOOK_TOKEN ausente).' });
    }
    if (!tokenRecebido || !tokensAceitos.includes(tokenRecebido)) {
      return res.status(401).json({ erro: 'Token de webhook inválido.' });
    }

    const evento = req.body?.event;
    eventId = req.body?.id;
    const pagamento = req.body?.payment;
    const subscriptionNoPayload = req.body?.subscription?.id || null;

    if (!evento || !eventId || (!pagamento?.id && !subscriptionNoPayload)) {
      return res.status(400).json({ erro: 'Payload de webhook inválido (event/id/payment ausentes).' });
    }

    if (pagamento && req.body.additionalInfo && typeof req.body.additionalInfo === 'object') {
      pagamento.additionalInfo = req.body.additionalInfo;
    }

    const sql = await conectar();

    // ── 2.1 Idempotência por ID do EVENTO (gate de 1ª camada) ────────────────
    // Só um evento DONE é ignorado. Um evento PENDING significa falha anterior
    // no meio do processamento OU entrega concorrente: NESTE caso reprocessamos
    // (o processamento é idempotente — trava na assinatura + upsert da fatura).
    // Antes, qualquer repetição recebia 200 silencioso SEM processar, o que
    // perdia pagamentos confirmados → mercado nunca era criado.
    let eventoPersistido = false;
    try {
      const linhas = await sql`
        INSERT INTO asaas_eventos (asaas_event_id, evento, payload, status)
        VALUES (${eventId}, ${evento}, ${JSON.stringify(req.body)}::jsonb, 'PENDING')
        ON CONFLICT (asaas_event_id) DO NOTHING
        RETURNING id
      `;
      eventoPersistido = linhas.length > 0;
    } catch (erroTabela) {
      console.error(
        'webhookAsaas: tabela asaas_eventos indisponível — processando sem gate de evento (' +
        `${erroTabela.message}). Aplicar migração 023.`
      );
      eventoPersistido = true;
    }

    if (!eventoPersistido) {
      let statusEvento = null;
      try {
        const [existente] = await sql`
          SELECT status FROM asaas_eventos WHERE asaas_event_id = ${eventId} LIMIT 1
        `;
        statusEvento = existente?.status || null;
      } catch (errSelect) {
        console.error('webhookAsaas: erro ao checar evento duplicado:', errSelect.message);
      }

      if (statusEvento === 'DONE') {
        return res.status(200).json({ recebido: true, duplicado: true });
      }

      console.warn(
        `webhookAsaas: evento ${eventId} (${evento}) já estava ${statusEvento || 'desconhecido'} — ` +
        'reprocessando (falha anterior ou entrega concorrente).'
      );
      try {
        await sql`
          UPDATE asaas_eventos SET atualizado_em = NOW() WHERE asaas_event_id = ${eventId}
        `;
      } catch { /* melhor esforço */ }
      eventoPersistido = true;
    }

    // ── 2.2 Lógica principal do webhook ──────────────────────────────────────
    let statusApi = null;
    if (pagamento?.id) {
      const fonte = await asaas.buscarPagamento(pagamento.id);
      if (!fonte) {
        throw Object.assign(new Error('Pagamento não encontrado na API do Asaas.'), { status: 404 });
      }
      statusApi = fonte.status;
      Object.assign(pagamento, fonte);
    }

    // ── B3: pagamento de PEDIDO (cartão da compra de produtos) ───────────────
    const refExterna = pagamento?.externalReference || '';
    if (String(refExterna).startsWith('pedido:')) {
      const resultado = await processarPagamentoPedido(sql, evento, pagamento);
      await marcarEventoComoDone(sql, eventId);
      return res.status(200).json(resultado);
    }

    const subscriptionId = pagamento?.subscription || subscriptionNoPayload;
    const [assinatura] = subscriptionId
      ? await sql`SELECT * FROM assinaturas WHERE asaas_subscription_id = ${subscriptionId} LIMIT 1`
      : [];

    if (!assinatura) {
      await marcarEventoComoDone(sql, eventId);
      return res.status(200).json({ ignorado: true });
    }

    if (pagamento?.id) {
      await registrarFatura(sql, assinatura, pagamento);
    }

    // ── Máquina de estados (helper em asaasService) ─────────────────────────
    if (pagamento?.id && statusApi) {
      const classe = asaas.classificarStatusAsaas(statusApi);
      if (classe === 'pago_aprovado' || classe === 'pago_liquidado') {
        await confirmarAssinatura(sql, assinatura, pagamento);
      } else if (classe === 'vencido') {
        await sql`
          UPDATE assinaturas
          SET status = 'inadimplente', atualizada_em = NOW()
          WHERE id = ${assinatura.id} AND status != 'cancelada'
        `;
      } else if (classe === 'estorno_concluido') {
        console.error(
          `CRÍTICO — Assinatura ${assinatura.id}: pagamento ${pagamento.id} ESTORNADO/CHARGEBACK (${statusApi}). ` +
          'Reavaliar status da assinatura manualmente.'
        );
      } else if (classe === 'estorno_solicitado') {
        console.warn(
          `Assinatura ${assinatura.id}: estorno SOLICITADO (${statusApi}) — aguardando REFUNDED.`
        );
      }
    } else if (evento === 'SUBSCRIPTION_DELETED') {
      await sql`
        UPDATE assinaturas
        SET status = 'cancelada', atualizada_em = NOW()
        WHERE id = ${assinatura.id}
      `;
    }

    await marcarEventoComoDone(sql, eventId);
    return res.status(200).json({ recebido: true });
  } catch (err) {
    console.error(`ERRO webhookAsaas (evento ${eventId || 'desconhecido'}):`, err);
    return res.status(500).json({ erro: 'Erro ao processar webhook.', detalhe: err.message, stack: err.stack });
  }
};

async function marcarEventoComoDone(sql, eventId) {
  try {
    await sql`
      UPDATE asaas_eventos
      SET status = 'DONE', atualizado_em = NOW()
      WHERE asaas_event_id = ${eventId}
    `;
  } catch (erro) {
    console.error(`webhookAsaas: falha ao marcar evento ${eventId} como DONE:`, erro.message);
  }
}

module.exports = { criarCheckout, minhaAssinatura, cancelarAssinatura, webhookAsaas };