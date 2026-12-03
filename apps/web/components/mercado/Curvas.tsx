'use client';
import { useEffect, useMemo, useState } from 'react';
import { decimal, num, raridade, somarDias } from '../../lib/formato';
import { db } from '../../lib/supabase';
import { Grafico, type Serie } from '../Grafico';
import { Osso } from '../ui';

interface Linha { language: string; rarity: string; day_offset: number; median_ratio: number; p25: number; p75: number; sample: number; sets: number }
const vezes = (n: number) => `${decimal(n, 2)}×`;

export function Curvas() {
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [idioma, setIdioma] = useState('pt');
  const [escolha, setEscolha] = useState('');
  useEffect(() => {
    db.from('launch_curves').select('*').order('day_offset').limit(5000).then(({ data }) => setLinhas((data ?? []) as Linha[]));
  }, []);
  const raridades = useMemo(() => [...new Set((linhas ?? []).filter(l => l.language === idioma).map(l => l.rarity))].sort((a, b) => raridade(a).localeCompare(raridade(b), 'pt-BR')), [linhas, idioma]);
  const atual = raridades.includes(escolha) ? escolha : raridades[0];
  const desta = useMemo(() => (linhas ?? []).filter(l => l.language === idioma && l.rarity === atual), [linhas, idioma, atual]);
  // O gráfico usa datas fictícias a partir de 2000-01-01 só como eixo de dias corridos.
  const serie: Serie[] = useMemo(() => [{ id: 'curva', rotulo: 'Mediana', cor: '--accent', faixa: true, pontos: desta.map(l => ({ day: somarDias('2000-01-01', l.day_offset), valor: l.median_ratio, min: l.p25, max: l.p75 })) }], [desta]);
  if (!linhas) return <Osso className="h-64" />;
  if (!linhas.length) return <p className="sub panel p-4">A curva precisa do histórico de pelo menos duas coleções por raridade. Ela aparece depois que o histórico for importado.</p>;
  const fim = desta.at(-1);
  return (
    <div className="panel p-4 sm:p-5">
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <label className="label">Mercado<select className="field" value={idioma} onChange={e => setIdioma(e.target.value)}><option value="pt">Internacional (cartas também em PT)</option><option value="ja">Japonês</option></select></label>
        <label className="label">Raridade<select className="field" value={atual ?? ''} onChange={e => setEscolha(e.target.value)}>{raridades.map(r => <option key={r} value={r}>{raridade(r)}</option>)}</select></label>
      </div>
      {desta.length > 1 ? <Grafico series={serie} formato={vezes} formatoEixo={vezes} altura={240} rotulo="Curva de preço depois do lançamento" eixoDias="2000-01-01" /> : <p className="sub">Sem amostra suficiente para esta raridade.</p>}
      {fim && <p className="sub mt-3">Até o dia {fim.day_offset}, a mediana ficou em {vezes(fim.median_ratio)} do preço inicial; metade das cartas ficou entre {vezes(fim.p25)} e {vezes(fim.p75)}.</p>}
      {fim && <p className="fine mt-1">Amostra: {num(fim.sample)} cartas de {fim.sets} coleções. Preço TCGplayer em dólar. É histórico, não previsão.</p>}
    </div>
  );
}
