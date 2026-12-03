import type { Metadata } from 'next';
import { Carteira } from '../../components/carteira/Carteira';
import { Protegida } from '../../components/Protegida';

export const metadata: Metadata = { title: 'Minha carteira' };
export default function Pagina() {
  return <div className="page"><h1 className="h1 mb-5">Minha carteira</h1><Protegida texto="Registre o que você tem e quanto pagou para acompanhar quanto vale hoje."><Carteira /></Protegida></div>;
}
