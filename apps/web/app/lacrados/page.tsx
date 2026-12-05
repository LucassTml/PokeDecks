import type { Metadata } from 'next';
import { ListaLacrados } from '../../components/lacrados/ListaLacrados';
import { lacradosNovos } from '../../lib/dados';

export const revalidate = 900;
export const metadata: Metadata = {
  title: 'Lacrados',
  description: 'Caixas de booster, Treinador Avançado (ETB), blisters, boosters e boxes das coleções novas em português, com o preço dos anúncios na Liga.',
};

export default async function Pagina() {
  const itens = await lacradosNovos(60, true);
  return (
    <div className="page">
      <h1 className="h1">Lacrados</h1>
      <p className="sub mb-6 mt-1 max-w-2xl">Caixas de booster, Treinador Avançado, blisters, boosters e boxes das coleções em português dos últimos 5 anos, mais os boxes com carta promocional, latas e kits. O preço é dos anúncios na Liga: o menor, para quem quer comprar agora, e o médio.</p>
      <ListaLacrados itens={itens} />
    </div>
  );
}
