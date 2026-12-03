import { ExternalLink } from 'lucide-react';
import { valorDoBooster, type Chance, type RaridadeColecao } from '../../lib/analise';
import { brl, data, decimal, FONTES, raridade } from '../../lib/formato';
import { Tempo } from '../Tempo';
import { Metrica, Titulo } from '../ui';

export interface Lacrado { id: string; name: string; kind: 'booster' | 'caixa' | 'etb' | 'outro'; packs: number | null; url: string | null; source: string; captured_at: string; currency: string; price: number; brl: number }
const TIPOS = { booster: 'Booster', caixa: 'Caixa de boosters', etb: 'Coleção Treinador Avançado', outro: 'Outro' };

export function Booster({ chances, raridades, lacrados }: { colecao: string; chances: Chance[]; raridades: RaridadeColecao[]; lacrados: Lacrado[] }) {
  const porBooster = lacrados.filter(l => l.packs).map(l => ({ ...l, unidade: l.brl / l.packs! })).sort((a, b) => a.unidade - b.unidade);
  const ev = chances.length ? valorDoBooster(chances, raridades) : null;
  const barato = porBooster[0];
  return (
    <section aria-labelledby="t-booster" className="mt-12">
      <Titulo id="t-booster" ajuda="Valor esperado de um booster: soma, para cada raridade, da quantidade média de cartas por booster vezes o preço médio das cartas daquela raridade. As chances são estimativas, com fonte citada.">Vale abrir booster?</Titulo>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="panel p-4 sm:p-5">
          {ev ? (
            <>
              <div className="grid grid-cols-2 gap-4">
                <Metrica rotulo="Valor esperado do booster" detalhe={ev.semPreco ? `${ev.semPreco} raridades sem cotação ficaram de fora` : undefined}>{brl(ev.total)}</Metrica>
                <Metrica rotulo="Booster mais barato" detalhe={barato ? `${TIPOS[barato.kind]} · ${FONTES[barato.source]}` : undefined}>{brl(barato?.unidade)}</Metrica>
              </div>
              {barato && <p className="mt-3 text-sm">{ev.total >= barato.unidade ? 'Pelas médias, o conteúdo vale mais que o booster.' : 'Pelas médias, o conteúdo vale menos que o booster.'} A maioria dos boosters fica abaixo da média, porque poucas cartas concentram o valor.</p>}
              <table className="tabela mt-3"><thead><tr><th>Raridade</th><th className="num">Por booster</th><th className="num">Preço médio</th><th className="num">Parcela</th></tr></thead>
                <tbody>{ev.partes.map(p => <tr key={p.rarity}><td>{raridade(p.rarity)}<a href={p.source_url} target="_blank" rel="noopener noreferrer" className="link block text-xs">{p.source_note}</a></td><td className="num">{decimal(p.chance, 3)}</td><td className="num">{brl(p.media, '–')}</td><td className="num">{brl(p.valor, '–')}</td></tr>)}</tbody></table>
              <p className="fine mt-2">Estimativa. Chances atualizadas em {data(chances[0].updated_at)}.</p>
            </>
          ) : <p className="sub">Não há chances de raridade cadastradas com fonte para esta coleção, então o valor esperado não é calculado. O cadastro é feito no admin e exige a fonte.</p>}
        </div>
        <div className="panel overflow-hidden">
          <h3 className="px-4 pt-4 text-sm font-medium sm:px-5">Produtos lacrados</h3>
          {lacrados.length ? (
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Produtos lacrados">
              <table className="tabela mt-2"><thead><tr><th>Produto</th><th className="num">Preço</th><th className="num">Por booster</th></tr></thead>
                <tbody>{lacrados.map(l => (
                  <tr key={l.id}><td className="min-w-40">{l.url ? <a className="link inline-flex items-center gap-1" href={l.url} target="_blank" rel="noopener noreferrer">{l.name}<ExternalLink size={13} aria-hidden /></a> : l.name}<span className="fine block">{TIPOS[l.kind]} · {FONTES[l.source]} · <Tempo valor={l.captured_at} /></span></td>
                    <td className="num">{brl(l.brl)}</td><td className="num">{l.packs ? brl(l.brl / l.packs) : '–'}</td></tr>
                ))}</tbody></table>
              <p className="fine p-4">Preço internacional do produto em inglês ou japonês, convertido pela PTAX, sem frete e impostos.</p>
            </div>
          ) : <p className="sub p-4 sm:px-5">Nenhum produto lacrado cotado para esta coleção.</p>}
        </div>
      </div>
    </section>
  );
}
