'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useSessao } from './Sessao';
import { botao, Osso, Vazio } from './ui';

/** Páginas do usuário: pede login antes de mostrar o conteúdo. A proteção real dos dados é a RLS do banco. */
export function Protegida({ texto, children, somenteAdmin = false }: { texto: string; children: ReactNode; somenteAdmin?: boolean }) {
  const { usuario, carregando, admin } = useSessao();
  const rota = usePathname();
  if (carregando) return <div className="flex flex-col gap-4" aria-busy="true"><Osso className="h-28" /><Osso className="h-72" /></div>;
  if (!usuario) return <Vazio titulo="Entre para continuar" texto={texto}><Link href={`/conta?voltar=${encodeURIComponent(rota)}`} className={botao()}>Entrar ou criar conta</Link></Vazio>;
  if (somenteAdmin && !admin) return <Vazio titulo="Acesso restrito" texto="Esta área é só para administradores."><Link href="/" className={botao({ tipo: 'secundario' })}>Voltar ao início</Link></Vazio>;
  return <>{children}</>;
}
