import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ExternalLink } from 'lucide-react';
import { Booster, type Lacrado } from '../../../components/colecao/Booster';
import { GradeColecao } from '../../../components/colecao/GradeColecao';
import { Progresso } from '../../../components/colecao/Progresso';
import { Atualizado } from '../../../components/Tempo';
import { botao, Metrica } from '../../../components/ui';
import type { Chance, RaridadeColecao } from '../../../lib/analise';
import { cartasDaColecao, colecao } from '../../../lib/dados';
import { brl, data, decodificar, IDIOMAS, num } from '../../../lib/formato';
import { db, ler } from '../../../lib/supabase';

export const revalidate = 900;
export const generateStaticParams = () => [];
type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await colecao(decodificar((await params).id));
  return c ? { title: `${c.name} (${IDIOMAS[c.language]})`, description: `${num(c.cards)} cartas de ${c.name}, com preço em reais, selo de confiabilidade e valor total.` } : { title: 'Coleção não encontrada' };
}

export default async function Pagina({ params }: Props) {
  const id = decodificar((await params).id);
  const c = await colecao(id);
  if (!c) notFound();
  const [cartas, lacrados, chances, raridades] = await Promise.all([
    cartasDaColecao(id),
    ler<Lacrado[]>(db.from('latest_sealed').select('*').eq('set_id', id).order('brl')),
    ler<Chance[]>(db.from('pull_rates').select('*').eq('set_id', id)),
    ler<RaridadeColecao[]>(db.from('set_rarities').select('*').eq('set_id', id).order('rank', { ascending: false })),
  ]);
  const liga = c.liga_url ?? `https://www.ligapokemon.com.br/?view=cards/search&card=${encodeURIComponent(c.liga_code ? `ed=${c.liga_code}` : c.name_en ?? c.name)}`;
  return (
    <div className="page">
      <nav aria-label="Caminho" className="fine mb-4"><Link className="hover:text-ink" href="/colecoes">Coleções</Link> / <span className="text-ink-2">{c.name}</span></nav>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="h1">{c.name}</h1>
          <p className="sub mt-1">{[c.series, IDIOMAS[c.language], c.release_date && `lançada em ${data(c.release_date)}`].filter(Boolean).join(' · ')}</p>
        </div>
        <a href={liga} target="_blank" rel="noopener noreferrer" className={botao({ tipo: 'secundario' })}>Ver coleção na Liga<ExternalLink size={15} aria-hidden /></a>
      </div>
      <div className="panel mt-5 grid grid-cols-2 gap-4 p-4 sm:grid-cols-4 sm:p-5">
        <Metrica rotulo="Valor da coleção" ajuda="Soma do preço principal de uma unidade de cada carta, na variante principal. Cartas sem cotação ficam de fora." detalhe={`${num(c.priced)} de ${num(c.cards)} cartas cotadas`}>{brl(c.value_brl)}</Metrica>
        <Metrica rotulo="Cartas" detalhe={c.official ? `${num(c.official)} na numeração oficial` : undefined}>{num(c.cards)}</Metrica>
        <Metrica rotulo="Em preço não confiável" ajuda="Parte do valor que vem de cartas com selo Não confiável.">{brl(c.unreliable_brl ?? (c.value_brl == null ? null : 0), '–')}</Metrica>
        <Metrica rotulo="Última leitura"><span className="text-sm font-normal">{c.updated_prices ? <Atualizado fonte="mais recente" valor={c.updated_prices} /> : 'Sem leitura'}</span></Metrica>
      </div>
      <Progresso colecao={id} nome={c.name} raridades={raridades.map(r => r.rarity)} />
      <GradeColecao cartas={cartas} raridades={raridades} />
      <Booster colecao={id} chances={chances} raridades={raridades} lacrados={lacrados} />
    </div>
  );
}
