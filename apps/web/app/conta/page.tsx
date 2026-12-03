import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Conta } from '../../components/conta/Conta';
import { Osso } from '../../components/ui';
export const metadata: Metadata = { title: 'Minha conta' };
export default function Pagina() { return <div className="page max-w-xl"><Suspense fallback={<Osso className="h-72" />}><Conta /></Suspense></div>; }
