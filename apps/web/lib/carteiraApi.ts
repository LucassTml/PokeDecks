// Gravações do usuário. Todas passam pela RLS ou por funções do banco que conferem o saldo.
import type { Transacao } from './tipos';
import { db } from './supabase';

export type NovoLancamento = Omit<Transacao, 'created_at'>;

/** O identificador nasce no navegador: reenviar o mesmo lote não duplica nada. */
export async function registrar(itens: NovoLancamento[]): Promise<number> {
  let total = 0;
  for (let i = 0; i < itens.length; i += 500) {
    const { data, error } = await db.rpc('record_transactions', { p_items: itens.slice(i, i + 500) });
    if (error) throw new Error(error.message);
    total += data as number;
  }
  return total;
}
export async function excluir(id: string): Promise<void> {
  const { error } = await db.rpc('delete_transaction', { p_id: id });
  if (error) throw new Error(error.message);
}
export async function exigir<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data;
}
