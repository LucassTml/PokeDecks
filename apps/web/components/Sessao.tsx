'use client';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import { db } from '../lib/supabase';

interface Sessao { usuario: User | null; carregando: boolean; admin: boolean }
const Contexto = createContext<Sessao>({ usuario: null, carregando: true, admin: false });
export const useSessao = () => useContext(Contexto);

export function ProvedorSessao({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<User | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    db.auth.getSession().then(({ data }) => { setUsuario(data.session?.user ?? null); setCarregando(false); });
    const { data } = db.auth.onAuthStateChange((_evento, sessao) => setUsuario(sessao?.user ?? null));
    return () => data.subscription.unsubscribe();
  }, []);
  const id = usuario?.id;
  useEffect(() => {
    let vivo = true;
    setAdmin(false);
    if (id) db.rpc('is_admin').then(({ data }) => { if (vivo) setAdmin(data === true); });
    return () => { vivo = false; };
  }, [id]);
  const valor = useMemo(() => ({ usuario, carregando, admin }), [usuario, carregando, admin]);
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}
