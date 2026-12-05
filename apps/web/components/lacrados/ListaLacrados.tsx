'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ExternalLink, Package } from 'lucide-react';
import { brl, data, num, urlColecao } from '../../lib/formato';
import type { Lacrado } from '../../lib/tipos';
import { Atualizado } from '../Tempo';
import { Vazio } from '../ui';

export const TIPOS_LACRADO: Record<Lacrado['kind'], string> = {
  caixa: 'Caixa de booster', etb: 'Treinador Avançado (ETB)', blister: 'Blister', booster: 'Booster',
  box: 'Box e coleções', lata: 'Lata', outro: 'Outros',
};
const ORDEM_TIPOS: Lacrado['kind'][] = ['caixa', 'etb', 'blister', 'booster', 'box', 'lata', 'outro'];
// Liga sem prefixo no nome é o produto nacional; os importados vêm marcados (ING), (JAP)...
const ORIGENS = [
  ['br', 'Brasil', (l: Lacrado) => l.source === 'liga' && l.region === 'br'],
  ['importado', 'Importados na Liga', (l: Lacrado) => l.source === 'liga' && l.region !== 'br'],
  ['tcgplayer', 'EUA (TCGplayer)', (l: Lacrado) => l.source === 'tcgplayer'],
] as const;
// Kits com várias unidades vão para o fim do tipo: quem procura uma caixa quer ver a caixa avulsa primeiro.
const kit = (l: Lacrado) => Number(/^kit com/i.test(l.name));
const SEM_COLECAO = 'sem-colecao';
const NOME_SEM_COLECAO = 'Boxes com promo, latas e kits';
// Código do produto na Liga: maior é mais novo. Serve para ordenar o que não tem coleção.
const codigo = (l: Lacrado) => Number(l.id.split(':')[1]) || 0;
const inicio18 = new Date(Date.now() - 18 * 30.44 * 86400000).toISOString().slice(0, 10);
const REGIAO: Record<string, string> = { en: 'em inglês', ja: 'japonês', zh: 'chinês', ko: 'coreano' };

/** Lacrados agrupados por coleção, das mais novas para as mais antigas, com filtro de origem e tipo. */
export function ListaLacrados({ itens, origemInicial = 'br' }: { itens: Lacrado[]; origemInicial?: (typeof ORIGENS)[number][0] }) {
  const [origem, setOrigem] = useState<string>(origemInicial);
  const [tipo, setTipo] = useState<Lacrado['kind'] | ''>('');
  const [colecao, setColecao] = useState('');
  const daOrigem = useMemo(() => itens.filter(ORIGENS.find(o => o[0] === origem)![2]), [itens, origem]);
  const tipos = useMemo(() => ORDEM_TIPOS.filter(t => daOrigem.some(l => l.kind === t)), [daOrigem]);
  const grupos = useMemo(() => {
    const mapa = new Map<string, Lacrado[]>();
    for (const l of daOrigem) {
      const chave = l.set_id ?? SEM_COLECAO;
      if ((!tipo || l.kind === tipo) && (!colecao || chave === colecao)) mapa.set(chave, [...(mapa.get(chave) ?? []), l]);
    }
    const lista = [...mapa.values()].map(g => g.sort((a, b) => ORDEM_TIPOS.indexOf(a.kind) - ORDEM_TIPOS.indexOf(b.kind) || kit(a) - kit(b)
      || (a.set_id ? (b.min_brl ?? b.brl) - (a.min_brl ?? a.brl) : codigo(b) - codigo(a))));
    // Os sem coleção no nome (boxes com promo, latas, kits) entram depois das coleções do último ano e meio.
    const corte = lista.findIndex(g => g[0].set_id && (g[0].release_date ?? '') < inicio18);
    const sem = lista.findIndex(g => !g[0].set_id);
    if (sem >= 0 && corte >= 0 && sem > corte) lista.splice(corte, 0, ...lista.splice(sem, 1));
    return lista;
  }, [daOrigem, tipo, colecao]);
  const colecoes = useMemo(() => {
    const vistas = new Map<string, string>();
    for (const l of daOrigem) vistas.set(l.set_id ?? SEM_COLECAO, l.set_name ?? NOME_SEM_COLECAO);
    return [...vistas];
  }, [daOrigem]);

  return (
    <>
      <div className="mb-6 flex flex-col gap-3">
        <div role="group" aria-label="Origem" className="flex flex-wrap gap-2">
          {ORIGENS.map(([valor, nome, filtro]) => (
            <button key={valor} type="button" className="chip min-h-11" aria-pressed={origem === valor} onClick={() => { setOrigem(valor); setTipo(''); setColecao(''); }}>
              {nome}<span className="text-xs text-ink-3">{num(itens.filter(filtro).length)}</span>
            </button>
          ))}
        </div>
        {colecoes.length > 1 && (
          <label className="label max-w-sm">Coleção
            <select className="field" value={colecao} onChange={e => setColecao(e.target.value)}>
              <option value="">Todas ({num(colecoes.length)})</option>
              {colecoes.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
            </select>
          </label>
        )}
        {tipos.length > 1 && (
          <div role="group" aria-label="Tipo de produto" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
            <button type="button" className="chip" aria-pressed={tipo === ''} onClick={() => setTipo('')}>Todos</button>
            {tipos.map(t => <button key={t} type="button" className="chip" aria-pressed={tipo === t} onClick={() => setTipo(t)}>{TIPOS_LACRADO[t]}</button>)}
          </div>
        )}
      </div>
      {grupos.length === 0 && (
        <Vazio titulo="Nenhum lacrado com esses filtros"
          texto={origem === 'tcgplayer' ? 'O TCGplayer ainda não publicou produtos destas coleções.' : 'A fila da Liga busca os lacrados de cada coleção nova a cada dois dias. Os preços aparecem aqui conforme as buscas acontecem.'} />
      )}
      <div className="flex flex-col gap-8">
        {grupos.map(lista => <Grupo key={lista[0].set_id ?? SEM_COLECAO} lista={lista} />)}
      </div>
    </>
  );
}

function Grupo({ lista }: { lista: Lacrado[] }) {
  const c = lista[0];
  const id = `t-${c.set_id ?? SEM_COLECAO}`;
  return (
    <section aria-labelledby={id}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={id} className="h2">{c.set_id ? <Link href={urlColecao(c.set_id)} className="hover:underline">{c.set_name}</Link> : NOME_SEM_COLECAO}</h2>
        <span className="fine">{c.release_date ? `Lançada em ${data(c.release_date)}` : !c.set_id ? 'Produtos sem a coleção no nome, os mais novos primeiro' : ''}</span>
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {lista.map(l => <li key={l.id} className="min-w-0"><CartaoLacrado l={l} /></li>)}
      </ul>
    </section>
  );
}

export function CartaoLacrado({ l, mostrarColecao = false }: { l: Lacrado; mostrarColecao?: boolean }) {
  const [semImagem, setSemImagem] = useState(!l.image);
  const conteudo = (
    <>
      <span className="flex aspect-square items-center justify-center overflow-hidden rounded-lg bg-muted">
        {semImagem
          ? <Package size={36} aria-hidden className="text-ink-3" />
          // eslint-disable-next-line @next/next/no-img-element
          : <img src={l.source === 'liga' ? `/lacrados/imagem/${encodeURIComponent(l.id)}` : l.image!} alt="" loading="lazy" decoding="async" onError={() => setSemImagem(true)} className="size-full object-contain p-2" />}
      </span>
      <span className="mt-2 block text-xs text-ink-3">{TIPOS_LACRADO[l.kind]}{l.source === 'liga' && REGIAO[l.region] ? ` · ${REGIAO[l.region]}` : ''}{mostrarColecao && l.set_name ? ` · ${l.set_name}` : ''}</span>
      <span className="line-clamp-2 text-sm font-medium group-hover:underline">{l.name}</span>
      <span className="mt-1.5 block">
        {l.source === 'liga' && l.min_brl != null
          ? <><span className="text-xs text-ink-2">a partir de </span><span className="font-semibold">{brl(l.min_brl)}</span>{l.max_brl != null && <span className="block text-xs text-ink-3">médio {brl(l.brl)}</span>}</>
          : <><span className="font-semibold">{brl(l.brl)}</span><span className="block text-xs text-ink-3">preço de mercado nos EUA</span></>}
      </span>
      <span className="mt-1 flex items-center gap-1 text-xs"><Atualizado fonte={l.source} valor={l.captured_at} />{l.url && <ExternalLink size={12} aria-hidden className="text-ink-3" />}</span>
    </>
  );
  return l.url
    ? <a href={l.url} target="_blank" rel="noopener noreferrer" className="panel group block h-full p-3 hover:border-line-strong">{conteudo}</a>
    : <div className="panel h-full p-3">{conteudo}</div>;
}
