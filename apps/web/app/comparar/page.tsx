import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Comparador } from '../../components/Comparador';
import { Osso } from '../../components/ui';

export const metadata: Metadata = { title: 'Comparar cartas', description: 'Preço, histórico e selo de duas cartas lado a lado.' };
export default function Pagina() {
  return <div className="page"><h1 className="h1 mb-6">Comparar cartas</h1><Suspense fallback={<Osso className="h-96" />}><Comparador /></Suspense></div>;
}
