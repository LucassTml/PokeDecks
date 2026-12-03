import { Osso } from '../components/ui';
export default function Carregando() {
  return <div className="page" aria-busy="true" aria-label="Carregando"><Osso className="mb-6 h-9 w-56" /><div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">{Array.from({ length: 10 }, (_, i) => <Osso key={i} className="aspect-[63/88]" />)}</div></div>;
}
