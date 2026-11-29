//  029 — Unicidade de CNPJ e e-mail em mercados (anti cadastro duplicado)
//
// O application-check (SELECT + INSERT) tinha janela de corrida: dois
// cadastros simultâneos do mesmo CNPJ/e-mail passavam e geravam mercados
// duplicados. O índice único fecha essa janela; em corrida, o perdedor
// reutiliza o mercado que já existe (ver criarMercadoCompleto → 23505).
//
// Soft-fail de propósito: se o banco já tiver duplicatas legadas, o índice
// não é criado e um aviso é emitido — a migração NÃO pode impedir o boot do
// servidor. Deduplicate manualmente e crie o índice para ativar a proteção.

module.exports = {
  id: '029_unicidade_mercados',
  descricao: 'Índices únicos de CNPJ e e-mail em mercados (anti-duplicidade)',

  async up(sql) {
    try {
      await sql`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_mercados_cnpj
        ON mercados (cnpj) WHERE cnpj IS NOT NULL AND cnpj <> ''
      `;
      console.log('[029] Índice uq_mercados_cnpj criado (CNPJ de mercado é único).');
    } catch (erro) {
      console.warn(
        '[029] ATENÇÃO — índice uq_mercados_cnpj NÃO criado: ' +
        `${erro.message}. Deduplicate os mercados com CNPJ repetido e crie o índice manualmente.`
      );
    }

    try {
      await sql`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_mercados_email
        ON mercados (LOWER(email)) WHERE email IS NOT NULL AND email <> ''
      `;
      console.log('[029] Índice uq_mercados_email criado (e-mail de mercado é único).');
    } catch (erro) {
      console.warn(
        '[029] ATENÇÃO — índice uq_mercados_email NÃO criado: ' +
        `${erro.message}. Deduplicate os mercados com e-mail repetido e crie o índice manualmente.`
      );
    }

    // Upsert das faturas (registrarFatura usa ON CONFLICT (asaas_payment_id)):
    // garante a constraint UNIQUE mesmo em bancos legados criados por versões
    // antigas da migração 009. Soft-fail: duplicatas antigas são reportadas
    // para deduplicação manual em vez de impedir o boot.
    try {
      await sql`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_pagamentos_asaas_payment_id
        ON pagamentos (asaas_payment_id)
      `;
      console.log('[029] Índice uq_pagamentos_asaas_payment_id OK (upsert de faturas habilitado).');
    } catch (erro) {
      console.warn(
        '[029] ATENÇÃO — índice uq_pagamentos_asaas_payment_id NÃO criado: ' +
        `${erro.message}. Deduplicate pagamentos com asaas_payment_id repetido e crie o índice manualmente ` +
        '(sem ele, o upsert de faturas do webhook vai falhar).'
      );
    }
  },
};
