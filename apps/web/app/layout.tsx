import type {Metadata} from 'next';
import '@fontsource-variable/inter/latin.css';
import './style.css';
import {Shell} from '../components/Shell';
export const metadata:Metadata={title:{default:'PokeDecks · Visão geral',template:'%s · PokeDecks'},description:'Catálogo, cotações e carteira de cartas Pokémon TCG em português e japonês.'};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="pt-BR" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{__html:"try {document.documentElement.dataset.theme=localStorage.getItem('pokedecks.theme')||'light'} catch {}"}}/></head><body><Shell>{children}</Shell></body></html>}

