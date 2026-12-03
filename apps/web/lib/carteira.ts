// Posições pelo custo médio, como numa corretora. O banco confere o saldo; aqui só se calcula o que é exibido.
import type { Mercado, Transacao } from './tipos';

export interface Posicao {
  chave: string; variante: string; condicao: string; graduadora: string; nota: string;
  quantidade: number; custo: number; realizado: number; primeira: string;
}
export type Base = 'media' | 'minimo' | 'justo';

export function posicoes(lancamentos: Transacao[]): Posicao[] {
  const mapa = new Map<string, Posicao>();
  const ordenados = [...lancamentos].sort((a, b) =>
    a.day.localeCompare(b.day) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  for (const t of ordenados) {
    if (!Number.isInteger(t.quantity) || t.quantity <= 0 || !Number.isFinite(t.unit_brl) || t.unit_brl < 0) throw new Error('Quantidade ou preço inválido.');
    const chave = JSON.stringify([t.variant_id, t.condition, t.grader, t.grade]);
    const p = mapa.get(chave) ?? { chave, variante: t.variant_id, condicao: t.condition, graduadora: t.grader, nota: t.grade, quantidade: 0, custo: 0, realizado: 0, primeira: t.day };
    if (t.kind === 'buy') {
      p.quantidade += t.quantity;
      p.custo += t.quantity * t.unit_brl;
    } else {
      if (p.quantidade < t.quantity) throw new Error('A saída excede o saldo nessa data e condição.');
      const base = (p.custo * t.quantity) / p.quantidade;
      p.realizado += t.quantity * t.unit_brl - base;
      p.custo -= base;
      p.quantidade -= t.quantity;
    }
    mapa.set(chave, p);
  }
  return [...mapa.values()];
}

export function cotacao(m: Mercado | undefined, base: Base): number | null {
  if (!m) return null;
  if (base === 'minimo') return m.source === 'liga' ? m.liga_min_brl ?? m.price_brl : m.min_brl ?? m.price_brl;
  if (base === 'justo') return m.fair_brl ?? null;
  return m.price_brl;
}

export interface Resumo { valor: number; custo: number; custoSemPreco: number; semPreco: number; realizado: number; naoConfiavel: number }
export function resumir(lista: Posicao[], mercado: Map<string, Mercado>, base: Base): Resumo {
  const r: Resumo = { valor: 0, custo: 0, custoSemPreco: 0, semPreco: 0, realizado: 0, naoConfiavel: 0 };
  for (const p of lista) {
    r.realizado += p.realizado;
    if (!p.quantidade) continue;
    // Carta graduada não tem cotação comparável: entra no custo, nunca no valor estimado.
    const m = mercado.get(p.variante);
    const preco = p.graduadora ? null : cotacao(m, base);
    if (preco == null) {
      r.semPreco += p.quantidade;
      r.custoSemPreco += p.custo;
      continue;
    }
    r.valor += preco * p.quantidade;
    r.custo += p.custo;
    if (m?.level === 'Não confiável') r.naoConfiavel += preco * p.quantidade;
  }
  return r;
}

export const realizadoAte = (lancamentos: Transacao[], dia: string) =>
  posicoes(lancamentos.filter(t => t.day <= dia)).reduce((s, p) => s + p.realizado, 0);

/** Ganho entre a última data e N dias antes: sem contar o que foi aportado e somando o que foi realizado em vendas. */
export function variacao(dias: { day: string; value: number; cost: number }[], n: number, lancamentos: Transacao[]): { valor: number; pct: number | null } | null {
  const ultimo = dias.at(-1);
  if (!ultimo) return null;
  const alvo = new Date(`${ultimo.day}T12:00:00Z`);
  alvo.setUTCDate(alvo.getUTCDate() - n);
  const antes = dias.filter(d => d.day <= alvo.toISOString().slice(0, 10)).at(-1);
  if (!antes) return null;
  const realizado = realizadoAte(lancamentos, ultimo.day) - realizadoAte(lancamentos, antes.day);
  const valor = ultimo.value - ultimo.cost - (antes.value - antes.cost) + realizado;
  return { valor, pct: antes.value > 0 ? valor / antes.value : null };
}
