import { createClient } from '@supabase/supabase-js';

const noNavegador = typeof window !== 'undefined';
// Na rede local o navegador fala com o banco pelo próprio site (/supabase), e só a porta do site fica aberta.
const pelaRede = process.env.NEXT_PUBLIC_SUPABASE_PELO_SITE === '1';
const url = noNavegador && pelaRede ? `${window.location.origin}/supabase` : process.env.NEXT_PUBLIC_SUPABASE_URL;
const chave = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !chave) throw new Error('Defina NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY (npm run db:env).');

// No servidor lê só dados públicos; no navegador guarda a sessão do usuário. A RLS protege os dados nos dois casos.
export const db = createClient(url, chave, {
  auth: { persistSession: noNavegador, autoRefreshToken: noNavegador, detectSessionInUrl: noNavegador, flowType: 'implicit' },
});

/** Executa uma consulta e transforma o erro do banco em exceção. */
export async function ler<T>(consulta: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await consulta;
  if (error) throw new Error(error.message);
  return data as T;
}
