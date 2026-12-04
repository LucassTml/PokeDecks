import type { Metadata } from 'next';
import { MeusDesejos } from '../../components/comprar/MeusDesejos';
import { GradeGuia, REFERENCIAS } from '../../components/comprar/Guia';
import { ListaOportunidades } from '../../components/mercado/Oportunidades';
import { Titulo } from '../../components/ui';
import { CAMPOS_GUIA } from '../../lib/dados';
import { data, decimal, num } from '../../lib/formato';
import { db, ler } from '../../lib/supabase';
import type { GuiaCompra, Oportunidade } from '../../lib/tipos';

export const revalidate = 900;
export const metadata: Metadata = { title: 'O que comprar', description: 'Preço bom para comprar as cartas que você quer, boas compras agora e coleções novas.' };

const contar = async (coluna: string) => (await db.from('buy_guides').select('variant_id', { count: 'exact', head: true }).not(coluna, 'is', null)).count ?? 0;

export default async function Pagina() {
  const [compras, novas, comReferencia, comPreco] = await Promise.all([
    ler<Oportunidade[]>(db.from('opportunity_list').select('*').in('opportunity', ['compra', 'queda_liga']).neq('level', 'Não confiável').order('discount', { ascending: false }).limit(30)),
    // Cartas de centavos não ajudam a decidir a compra: a grade mostra a partir de R$ 10.
    ler<GuiaCompra[]>(db.from('buy_list').select(`${CAMPOS_GUIA},release_date`).not('launch_day', 'is', null).gte('current_brl', 10)
      .neq('level', 'Não confiável').order('release_date', { ascending: false }).order('current_brl', { ascending: false }).limit(400)),
    contar('reference_kind'), contar('current_brl'),
  ]);
  const exemplo = novas.find(g => g.good_brl && g.reference_brl);
  const desconto = exemplo ? decimal((1 - exemplo.good_brl! / exemplo.reference_brl!) * 100, 0) : null;
  const colecoes = [...Map.groupBy(novas, g => g.set_id).values()];

  return (
    <div className="page flex flex-col gap-12">
      <div>
        <h1 className="h1">O que comprar</h1>
        <p className="sub mt-1 max-w-3xl">Preço bom é {desconto ? `${desconto}% abaixo` : 'bem abaixo'} de uma referência brasileira: a {REFERENCIAS.vendas_3m}, o {REFERENCIAS.justo_vendas} ou a {REFERENCIAS.mediana_30}. O preço internacional não entra, porque a carta em português costuma custar mais aqui do que a em inglês lá fora. Os valores são informativos e não são recomendação de investimento.</p>
        <p className="fine mt-2">Hoje {num(comReferencia)} de {num(comPreco)} cartas com preço na Liga já têm referência brasileira. O número cresce a cada leitura.</p>
      </div>

      <section aria-labelledby="t-meus"><Titulo id="t-meus" ajuda="As cartas da sua lista de desejos, com o preço até onde vale comprar. As da lista ganham prioridade na leitura da Liga.">Cartas que você quer</Titulo>
        <MeusDesejos /></section>

      <section aria-labelledby="t-agora"><Titulo id="t-agora" ajuda="Menor preço quase nova abaixo do preço justo com vendas mínimas, ou média dos anúncios na Liga bem abaixo da própria mediana de 30 dias. Selo Não confiável fica de fora.">Boas compras agora</Titulo>
        <ListaOportunidades itens={compras} vazio="Nenhuma carta atende aos critérios agora. A lista precisa de vendas publicadas pela Liga ou de pelo menos 3 dias de leituras da carta; com o PokeDecks ligado, ela começa a se formar em poucos dias." /></section>

      <section aria-labelledby="t-novas"><Titulo id="t-novas" ajuda="Coleções lançadas há até 120 dias. A curva vem da variação mediana das coleções anteriores, por raridade, depois do lançamento.">Coleções novas</Titulo>
        {colecoes.length ? colecoes.map(itens => {
          const primeiro = itens[0], esperar = itens.filter(g => g.wait).length;
          const ordem = [...itens].sort((a, b) => Number(b.status === 'bom') - Number(a.status === 'bom') || (b.current_brl ?? 0) - (a.current_brl ?? 0)).slice(0, 12);
          return (
            <div key={primeiro.set_id} className="mb-10">
              <h3 className="text-base font-semibold">{primeiro.set_name}</h3>
              <p className="sub mb-4">Lançada em {data(primeiro.release_date)}, há {primeiro.launch_day} dias. {esperar ? `${num(esperar)} das ${num(itens.length)} cartas a partir de R$ 10 ainda costumam cair, pela curva das coleções anteriores.` : 'Pela curva das coleções anteriores, as cartas a partir de R$ 10 já estão perto do patamar ou não têm curva.'}</p>
              <GradeGuia itens={ordem} />
            </div>
          );
        }) : <p className="sub panel p-4">Nenhuma coleção lançada nos últimos 120 dias com cartas a partir de R$ 10 na Liga.</p>}
      </section>
    </div>
  );
}
