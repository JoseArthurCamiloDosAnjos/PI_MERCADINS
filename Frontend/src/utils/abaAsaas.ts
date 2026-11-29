// Referência da aba do checkout Asaas aberta em nova aba.
// Módulo compartilhado: o App.tsx abre, MeusPedidos fecha quando o pagamento
// é confirmado (a referência sobrevive ao unmount das rotas).
let janelaAsaas: Window | null = null;

function registrar(janela: Window): Window {
  try {
    janela.opener = null;
  } catch { /* cross-origin não permite — segue mesmo assim */ }
  janelaAsaas = janela;
  return janela;
}

export function abrirAbaAsaas(url: string): Window | null {
  const janela = window.open(url, '_blank');
  if (!janela) return null;
  return registrar(janela);
}

// Abre uma aba em branco JÁ NO CLIQUE (antes de qualquer await) para não ser
// bloqueada pelo popup blocker; depois use navegarAbaAsaas(url) quando a URL
// chegar do backend. A referência fica registrada para fechamento automático.
export function abrirAbaEmBranco(): Window | null {
  const janela = window.open('about:blank', '_blank');
  if (!janela) return null;
  return registrar(janela);
}

// Navega a aba registrada para o checkout. Retorna false se ela foi fechada
// ou se o popup foi bloqueado (nesse caso, use abrirAbaAsaas em seguida).
export function navegarAbaAsaas(url: string): boolean {
  if (!janelaAsaas || janelaAsaas.closed) return false;
  try {
    janelaAsaas.location.href = url;
    return true;
  } catch {
    return false;
  }
}

export function fecharAbaAsaas() {
  try {
    janelaAsaas?.close();
  } catch { /* aba já fechada pelo usuário */ }
  janelaAsaas = null;
}

export function temAbaAsaasAberta(): boolean {
  return janelaAsaas !== null && !janelaAsaas.closed;
}

// Distingue "abrimos uma aba e o usuário a fechou" de "nunca abrimos".
export function temAbaAsaasRegistrada(): boolean {
  return janelaAsaas !== null;
}
