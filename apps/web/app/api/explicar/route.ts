import { z } from 'zod';
import { carregarCarta } from '../../../lib/dados';
import { explicar, iaLigada, limitado } from '../../../lib/ia';

const Pedido = z.object({ variante: z.string().min(3).max(120) });

export async function POST(pedido: Request) {
  if (!iaLigada()) return Response.json({ erro: 'A explicação por IA está desligada.' }, { status: 503 });
  const corpo = Pedido.safeParse(await pedido.json().catch(() => null));
  if (!corpo.success) return Response.json({ erro: 'Pedido inválido.' }, { status: 400 });
  if (limitado(pedido)) return Response.json({ erro: 'Muitos pedidos. Tente mais tarde.' }, { status: 429 });
  const { variante } = corpo.data;
  try {
    const dados = await carregarCarta(variante.split('|')[0]);
    const m = dados?.mercado.find(x => x.variant_id === variante);
    if (!dados || !m) return Response.json({ erro: 'Carta sem cotação.' }, { status: 404 });
    const texto = await explicar({
      carta: dados.carta.name, colecao: dados.carta.set_name, lancamento: dados.carta.release_date, fonte: m.source, preco_brl: m.price_brl,
      variacao_7_dias: m.change_7, variacao_30_dias: m.change_30, selo: m.level, motivos_do_selo: m.reasons, vendas_30_dias: m.sales_30,
      ultimos_30_dias: m.sparkline, internacional_brl: m.international_brl,
    });
    return texto ? Response.json({ texto }) : Response.json({ erro: 'A IA não gerou uma explicação.' }, { status: 422 });
  } catch {
    return Response.json({ erro: 'O provedor de IA não respondeu.' }, { status: 502 });
  }
}
