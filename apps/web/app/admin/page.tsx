import type { Metadata } from 'next';
import { Admin } from '../../components/admin/Admin';
import { Protegida } from '../../components/Protegida';

export const metadata: Metadata = { title: 'Admin', robots: { index: false } };
export default function Pagina() {
  return <div className="page"><h1 className="h1 mb-5">Admin</h1><Protegida somenteAdmin texto="Esta área é só para administradores."><Admin /></Protegida></div>;
}
