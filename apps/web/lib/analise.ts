// Contas exibidas nas páginas. Recebem dados prontos do banco e não estimam preço.
export interface PontoCurva { day_offset: number; median_ratio: number; p25: number; p75: number; sample: number; sets: number }

/** "Espere para comprar": compara o dia atual da coleção com a curva mediana das coleções anteriores. */
export function expectativa(curva: PontoCurva[], lancamento: string | null, hoje: string) {
  if (!lancamento || curva.length < 2) return null;
  const idade = Math.round((Date.parse(hoje) - Date.parse(lancamento)) / 86400000);
  if (idade < 0 || idade > 90) return null;
  const perto = (dia: number) => curva.reduce((a, b) => (Math.abs(b.day_offset - dia) < Math.abs(a.day_offset - dia) ? b : a));
  const agora = perto(idade), depois = perto(Math.max(60, idade + 30));
  if (depois.day_offset <= agora.day_offset || Math.abs(agora.day_offset - idade) > 10) return null;
  const relativo = (r: number) => r / agora.median_ratio - 1;
  return { idade, dia: depois.day_offset, mediana: relativo(depois.median_ratio), baixo: relativo(depois.p25), alto: relativo(depois.p75), amostra: depois.sample, colecoes: depois.sets };
}

export interface Chance { rarity: string; chance: number; source_url: string; source_note: string; updated_at: string }
export interface RaridadeColecao { rarity: string; rank: number; cards: number; priced: number; avg_brl: number | null; total_brl: number | null }

/** Valor esperado do booster. `chance` é a quantidade média de cartas da raridade por booster, com fonte citada. */
export function valorDoBooster(chances: Chance[], raridades: RaridadeColecao[]) {
  const partes = chances.map(c => {
    const r = raridades.find(x => x.rarity === c.rarity);
    return { ...c, media: r?.avg_brl ?? null, valor: r?.avg_brl == null ? null : r.avg_brl * c.chance };
  });
  return { partes, total: partes.reduce((s, p) => s + (p.valor ?? 0), 0), semPreco: partes.filter(p => p.valor == null).length };
}
