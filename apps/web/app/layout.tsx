import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/inter';
import './globals.css';
import { Casca } from '../components/Casca';

export const metadata: Metadata = {
  title: { default: 'PokeDecks · Preços de cartas Pokémon em reais', template: '%s · PokeDecks' },
  description: 'Catálogo, histórico de preços, selo de confiabilidade e carteira de cartas Pokémon TCG em português e japonês.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: [{ media: '(prefers-color-scheme: light)', color: '#ffffff' }, { media: '(prefers-color-scheme: dark)', color: '#16181c' }] };

// Aplica o tema salvo (ou o do sistema) antes da primeira pintura, para não piscar.
const TEMA = `try{document.documentElement.dataset.theme=localStorage.getItem('pokedecks.tema')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')}catch(e){}`;

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" data-theme="light" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: TEMA }} /></head>
      <body><Casca>{children}</Casca></body>
    </html>
  );
}
