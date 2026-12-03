import Link from 'next/link';
import type { CartaLista } from '../../lib/tipos';
import { GradeCartas } from '../Cartas';
import { botao, Vazio } from '../ui';

export function ResultadosBusca({ cartas, pagina, temMais, parametros }: { cartas: CartaLista[]; pagina: number; temMais: boolean; parametros: Record<string, string | undefined> }) {
  const ir = (n: number) => `/buscar?${new URLSearchParams(Object.entries({ ...parametros, pagina: String(n) }).filter((e): e is [string, string] => Boolean(e[1])))}`;
  if (!cartas.length) return <Vazio titulo="Nenhuma carta encontrada" texto="Confira a grafia, use o número impresso (199/165) ou retire algum filtro."><Link className={botao({ tipo: 'secundario' })} href="/buscar">Limpar busca</Link></Vazio>;
  return (
    <>
      <GradeCartas cartas={cartas} mostrarColecao />
      <nav aria-label="Páginas" className="mt-8 flex items-center justify-center gap-3">
        {pagina > 1 && <Link className={botao({ tipo: 'secundario' })} href={ir(pagina - 1)}>Anterior</Link>}
        <span className="fine">Página {pagina}</span>
        {temMais && <Link className={botao({ tipo: 'secundario' })} href={ir(pagina + 1)}>Próxima</Link>}
      </nav>
    </>
  );
}
