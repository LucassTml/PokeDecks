'use client';
import { useMemo, useState } from 'react';
import { BadgeCheck, Camera, ExternalLink, Store } from 'lucide-react';
import { brl, decimal, NOME_CONDICAO } from '../../lib/formato';
import type { AnuncioLiga, LeituraAnuncios } from '../../lib/tipos';
import { Tempo } from '../Tempo';
import { Titulo } from '../ui';

const ESTADOS = ['M', 'NM', 'SP', 'MP', 'HP', 'D'];
const SIGLA_IDIOMA: Record<string, string> = { pt: 'PT', ja: 'JP' };
const PASSO = 12;

/** Anúncios da Liga um a um (todos os acabamentos da impressão), do mais barato ao mais caro, com filtro de estado e idioma. */
export function AnunciosLiga({ anuncios, leituras, idioma, url }: { anuncios: AnuncioLiga[]; leituras: LeituraAnuncios[]; idioma: string; url: string | null }) {
  const leitura = leituras[0];
  const [estado, setEstado] = useState('');
  const [soIdioma, setSoIdioma] = useState(true);
  const [limite, setLimite] = useState(PASSO);
  const sigla = SIGLA_IDIOMA[idioma] ?? '';
  const lista = useMemo(() => anuncios.filter(a => (!estado || a.condition === estado) && (!soIdioma || a.language === sigla)), [anuncios, estado, soIdioma, sigla]);
  const estados = ESTADOS.filter(e => anuncios.some(a => a.condition === e && (!soIdioma || a.language === sigla)));
  if (!leitura) return null;
  return (
    <section aria-labelledby="t-anuncios" className="panel overflow-hidden">
      <div className="flex flex-col gap-3 p-4 pb-3 sm:p-5 sm:pb-3">
        <Titulo id="t-anuncios" ajuda="Cada anúncio de loja da página da carta na Liga, na última leitura (pela fila ou pelo botão de captura). Inclui todos os acabamentos da impressão; leilões ficam de fora."
          acao={<span className="fine">{leitura.origin === 'captura' ? 'Capturado' : 'Lido'} <Tempo valor={leitura.captured_at} /></span>}>Anúncios na Liga</Titulo>
        <div className="flex flex-wrap gap-2">
          <div role="group" aria-label="Estado" className="flex flex-wrap gap-1.5">
            <button type="button" className="chip !text-xs" aria-pressed={estado === ''} onClick={() => setEstado('')}>Todos</button>
            {estados.map(e => <button key={e} type="button" className="chip !text-xs" aria-pressed={estado === e} onClick={() => setEstado(e)} title={NOME_CONDICAO[e]}>{e}</button>)}
          </div>
          {sigla && <button type="button" className="chip !text-xs" aria-pressed={soIdioma} onClick={() => setSoIdioma(!soIdioma)}>Só em {idioma === 'pt' ? 'português' : 'japonês'}</button>}
        </div>
      </div>
      {lista.length ? (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Anúncios na Liga">
          <table className="tabela">
            <thead><tr><th className="num">Preço</th><th>Estado</th><th>Idioma</th><th>Acabamento</th><th>Loja</th></tr></thead>
            <tbody>{lista.slice(0, limite).map((a, i) => (
              <tr key={`${a.store_id}-${a.price}-${i}`}>
                <td className="num font-medium">{brl(a.price)}</td>
                <td title={NOME_CONDICAO[a.condition]}>{a.condition}{a.graded && <span className="ml-1 text-xs text-ink-3">graduada</span>}</td>
                <td>{a.language}</td>
                <td className="whitespace-nowrap">{a.finish}{a.photo && <Camera size={13} aria-label="com foto" className="ml-1 inline text-ink-3" />}</td>
                <td>
                  <span className="flex items-center gap-1 font-medium">{a.store ?? 'Loja'}{a.physical && <Store size={13} aria-label="tem loja física" className="text-ink-3" />}</span>
                  <span className="block text-xs text-ink-3">{[a.city, a.uf].filter(Boolean).join(' · ')}{a.rating != null && <> · <BadgeCheck size={11} aria-hidden className="inline" /> {decimal(a.rating, 1)}</>}</span>
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <p className="sub px-4 pb-4 sm:px-5">Nenhum anúncio com esses filtros na última leitura.</p>}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
        <span className="fine">
          {lista.length > limite ? <button type="button" className="link" onClick={() => setLimite(limite + 50)}>Mostrar mais ({lista.length - limite})</button> : `${lista.length} anúncio${lista.length === 1 ? '' : 's'}`}
          {leitura.hidden > 0 && ` · ${leitura.hidden} com o preço escondido pela Liga, só visível lá`}
        </span>
        {url && <a className="link inline-flex items-center gap-1 text-sm" href={url} target="_blank" rel="noopener noreferrer">Ver na Liga<ExternalLink size={13} aria-hidden /></a>}
      </div>
    </section>
  );
}
