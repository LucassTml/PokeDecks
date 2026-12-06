import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Captura } from '../../components/captura/Captura';

export const metadata: Metadata = { title: 'Capturar da Liga e do MYP', robots: { index: false } };

export default function Pagina() {
  return <div className="page max-w-3xl"><Suspense><Captura /></Suspense></div>;
}
