import type { Metadata } from 'next';
import { Scanner } from '../../components/Scanner';

export const metadata: Metadata = { title: 'Escanear carta', description: 'Lê o número impresso na carta pela câmera.' };
export default function Pagina() {
  return <div className="page max-w-2xl"><h1 className="h1 mb-1">Escanear carta</h1><p className="sub mb-5">Aponte para o número no canto inferior da carta (por exemplo, 199/165). A leitura acontece no seu aparelho: nenhuma imagem é enviada.</p><Scanner /></div>;
}
