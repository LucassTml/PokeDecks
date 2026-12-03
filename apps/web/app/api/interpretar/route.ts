import { z } from 'zod';
import { iaLigada, interpretar, limitado } from '../../../lib/ia';
import { semAcento } from '../../../lib/formato';
import { db, ler } from '../../../lib/supabase';

const Pedido = z.object({ texto: z.string().trim().min(3).max(200) });

export async function POST(pedido: Request) {
  if (!iaLigada()) return Response.json({ erro: 'A busca por frase está desligada: falta a chave do provedor de IA.' }, { status: 503 });
  const corpo = Pedido.safeParse(await pedido.json().catch(() => null));
  if (!corpo.success) return Response.json({ erro: 'Escreva um pedido de até 200 caracteres.' }, { status: 400 });
  if (limitado(pedido)) return Response.json({ erro: 'Muitos pedidos. Tente mais tarde.' }, { status: 429 });
  try {
    const facetas = await ler<{ value: string }[]>(db.from('card_facets').select('value').eq('kind', 'raridade'));
    const raridades = [...new Set(facetas.map(f => f.value))];
    const f = await interpretar(corpo.data.texto, raridades);
    if (!f) return Response.json({ erro: 'Não entendi o pedido. Use os filtros.' }, { status: 422 });
    const params = new URLSearchParams();
    if (f.q) params.set('q', f.q);
    if (f.idioma) params.set('idioma', f.idioma);
    if (raridades.includes(f.raridade)) params.set('raridade', f.raridade);
    if (f.minimo != null && f.minimo >= 0) params.set('min', String(f.minimo));
    if (f.maximo != null && f.maximo > 0) params.set('max', String(f.maximo));
    if (f.ordem !== 'relevancia') params.set('ordem', f.ordem);
    if (f.colecao) {
      const sets = await ler<{ id: string; name: string; name_en: string | null; language: string }[]>(db.from('sets').select('id,name,name_en,language').limit(1000));
      const alvo = semAcento(f.colecao);
      const achada = sets.filter(s => !f.idioma || s.language === f.idioma).find(s => semAcento(s.name) === alvo || semAcento(s.name_en ?? '') === alvo)
        ?? sets.find(s => semAcento(s.name).includes(alvo) || semAcento(s.name_en ?? '').includes(alvo));
      if (achada) params.set('colecao', achada.id);
    }
    return Response.json({ busca: params.toString() });
  } catch {
    return Response.json({ erro: 'O provedor de IA não respondeu. Use os filtros.' }, { status: 502 });
  }
}
