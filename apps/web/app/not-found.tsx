import Link from 'next/link';
import { botao, Vazio } from '../components/ui';
export default function NaoEncontrada() {
  return <div className="page"><h1 className="h1 mb-4">Página não encontrada</h1><Vazio titulo="Não encontramos este endereço" texto="A carta ou coleção pode ter mudado de identificador."><Link className={botao()} href="/colecoes">Ver coleções</Link></Vazio></div>;
}
