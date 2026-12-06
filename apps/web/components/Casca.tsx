'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { BarChart3, Bookmark, CalendarDays, GitCompareArrows, Heart, House, LayoutGrid, Menu, Moon, Package, ScanLine, Settings2, ShoppingCart, Sun, UserRound, Wallet, X } from 'lucide-react';
import { Busca } from './Busca';
import { ProvedorSessao, useSessao } from './Sessao';

const PRINCIPAL = [
  { href: '/', nome: 'Início', icone: House }, { href: '/colecoes', nome: 'Coleções', icone: LayoutGrid },
  { href: '/mercado', nome: 'Mercado', icone: BarChart3 }, { href: '/carteira', nome: 'Carteira', icone: Wallet },
];
const EXTRA = [
  { href: '/lacrados', nome: 'Lacrados', icone: Package }, { href: '/comprar', nome: 'Comprar', icone: ShoppingCart }, { href: '/desejos', nome: 'Desejos', icone: Heart }, { href: '/calendario', nome: 'Calendário', icone: CalendarDays },
  { href: '/comparar', nome: 'Comparar', icone: GitCompareArrows }, { href: '/scanner', nome: 'Escanear carta', icone: ScanLine },
];
const ativa = (rota: string, href: string) => href === '/' ? rota === '/' : rota.startsWith(href)
  || (href === '/colecoes' && (rota.startsWith('/colecao') || rota.startsWith('/carta') || rota.startsWith('/pokemon') || rota.startsWith('/ilustrador')));

function Tema() {
  const [escuro, setEscuro] = useState(false);
  useEffect(() => setEscuro(document.documentElement.dataset.theme === 'dark'), []);
  function trocar() {
    const novo = escuro ? 'light' : 'dark';
    document.documentElement.dataset.theme = novo;
    localStorage.setItem('pokedecks.tema', novo);
    window.dispatchEvent(new Event('pokedecks:tema'));
    setEscuro(!escuro);
  }
  return (
    <button type="button" onClick={trocar} aria-label={`Usar tema ${escuro ? 'claro' : 'escuro'}`} className="inline-flex size-11 items-center justify-center rounded-lg text-ink-2 hover:bg-muted hover:text-ink">
      {escuro ? <Sun size={19} aria-hidden /> : <Moon size={19} aria-hidden />}
    </button>
  );
}

function Moldura({ children }: { children: ReactNode }) {
  const rota = usePathname();
  const { usuario, admin } = useSessao();
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [rota]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, []);
  const extras = [...EXTRA, ...(admin ? [{ href: '/capturar', nome: 'Capturar da Liga', icone: Bookmark }, { href: '/admin', nome: 'Admin', icone: Settings2 }] : [])];
  const marca = (href: string, base: string) => `${base} ${ativa(rota, href) ? 'text-accent' : 'text-ink-2 hover:text-ink'}`;
  return (
    <>
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2">Ir para o conteúdo</a>
      <header className="sticky top-0 z-30 border-b border-line bg-surface">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2 text-lg font-semibold tracking-tight" aria-label="PokeDecks, página inicial">
            <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden><rect x="3" y="5" width="11" height="15" rx="2" fill="none" stroke="var(--accent)" strokeWidth="2" /><rect x="10" y="3" width="11" height="15" rx="2" fill="var(--accent)" /></svg>
            <span className="hidden sm:inline">PokeDecks</span>
          </Link>
          <nav aria-label="Principal" className="ml-2 hidden items-center gap-1 lg:flex">
            {PRINCIPAL.slice(1).concat(EXTRA.slice(0, 2)).map(i => <Link key={i.href} href={i.href} aria-current={ativa(rota, i.href) ? 'page' : undefined} className={marca(i.href, 'rounded-lg px-3 py-2 text-sm font-medium')}>{i.nome}</Link>)}
          </nav>
          <div className="ml-auto hidden w-full max-w-xs md:block">{rota !== '/' && <Busca />}</div>
          <div className="ml-auto flex items-center md:ml-0">
            <Tema />
            <Link href="/conta" aria-label={usuario ? 'Minha conta' : 'Entrar'} className="inline-flex size-11 items-center justify-center rounded-lg text-ink-2 hover:bg-muted hover:text-ink"><UserRound size={19} aria-hidden className={usuario ? 'text-accent' : ''} /></Link>
            <button type="button" aria-label={menu ? 'Fechar menu' : 'Abrir menu'} aria-expanded={menu} aria-controls="menu" onClick={() => setMenu(!menu)} className="inline-flex size-11 items-center justify-center rounded-lg text-ink-2 hover:bg-muted hover:text-ink">{menu ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />}</button>
          </div>
        </div>
        {rota !== '/' && <div className="border-t border-line px-4 py-2 md:hidden"><Busca /></div>}
        <nav id="menu" aria-label="Mais páginas" hidden={!menu} className="absolute right-0 top-full w-full border-b border-line bg-surface p-2 shadow-sm sm:right-4 sm:w-64 sm:rounded-b-xl sm:border">
          {menu && [...PRINCIPAL, ...extras].map(({ href, nome, icone: Icone }) => (
            <Link key={href} href={href} aria-current={ativa(rota, href) ? 'page' : undefined} className={marca(href, 'flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium hover:bg-muted')}><Icone size={18} aria-hidden />{nome}</Link>
          ))}
        </nav>
      </header>
      <main id="conteudo" className="min-h-[70dvh] pb-4">{children}</main>
      <footer className="border-t border-line bg-surface pb-24 lg:pb-0">
        <div className="mx-auto max-w-6xl px-4 py-8 text-xs leading-relaxed text-ink-3 sm:px-6">
          <p className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2"><Link className="hover:text-ink" href="/fontes">Fontes e metodologia</Link><Link className="hover:text-ink" href="/calendario">Calendário</Link><Link className="hover:text-ink" href="/comparar">Comparar cartas</Link></p>
          <p>O PokeDecks não tem afiliação com The Pokémon Company, Nintendo ou Liga Pokémon. Os preços são informativos e não são oferta de compra ou venda.</p>
        </div>
      </footer>
      <nav aria-label="Atalhos" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
        {[...PRINCIPAL, EXTRA[1]].map(({ href, nome, icone: Icone }) => (
          <Link key={href} href={href} aria-current={ativa(rota, href) ? 'page' : undefined} className={marca(href, 'flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium')}><Icone size={20} aria-hidden />{nome}</Link>
        ))}
      </nav>
    </>
  );
}

export const Casca = ({ children }: { children: ReactNode }) => <ProvedorSessao><Moldura>{children}</Moldura></ProvedorSessao>;
