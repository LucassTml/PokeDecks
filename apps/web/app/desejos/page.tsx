import type { Metadata } from 'next';
import { Desejos } from '../../components/desejos/Desejos';
import { Protegida } from '../../components/Protegida';

export const metadata: Metadata = { title: 'Desejos e alertas' };
export default function Pagina() {
  return <div className="page"><h1 className="h1 mb-5">Desejos e alertas</h1><Protegida texto="Guarde as cartas que você quer e receba um aviso quando o preço chegar onde você espera."><Desejos /></Protegida></div>;
}
