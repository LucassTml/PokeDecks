'use client';
import { Botao, Vazio } from '../components/ui';
export default function Erro({ reset }: { reset: () => void }) {
  return <div className="page"><h1 className="h1 mb-4">Algo não carregou</h1><Vazio titulo="Os dados não puderam ser lidos agora" texto="O banco pode estar indisponível. Tente de novo em instantes."><Botao onClick={reset}>Tentar de novo</Botao></Vazio></div>;
}
