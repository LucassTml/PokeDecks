'use client';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {createContext,useCallback,useContext,useEffect,useMemo,useRef,useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {Activity,Layers3,LayoutDashboard,Wallet,Search,Moon,Sun,UserRound,Menu,X,Command,PanelLeftClose,SlidersHorizontal,LibraryBig,ChevronRight,LogOut} from 'lucide-react';
import {Catalog,Market,Mapping,cardUrl,setUrl,emptyMarket,findCards,norm,lang} from '../lib/model';
import {db} from '../lib/db';
import {Button} from './ui/button';

type State={catalog:Catalog;market:Market;myp:Record<string,Mapping>;user:User|null;admin:boolean;account:()=>void;reload:()=>void};
const AppContext=createContext<State|null>(null);
export const useApp=()=>useContext(AppContext)!;
export function CardArt({src,name,className='',eager=false}:{src:string|null;name:string;className?:string;eager?:boolean}){
 const [failed,setFailed]=useState<string|null>(null);
 if(!src||failed===src) return <span className={'art-empty '+className} role="img" aria-label={'Imagem indisponível de '+name}><Layers3/><small>Imagem indisponível</small></span>;
 return <img src={src} alt={name} className={className} loading={eager?'eager':'lazy'} decoding="async" onError={()=>setFailed(src)}/>;
}
export function Dialog({title,close,children}:{title:string;close:()=>void;children:React.ReactNode}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const modal=ref.current;modal?.showModal();return()=>modal?.close()},[]);
 return <dialog ref={ref} onCancel={close} onClick={e=>{if(e.target===ref.current)close()}} aria-label={title}><div className="dialog-inner"><div className="row between"><h2>{title}</h2><button className="icon-btn" aria-label="Fechar" onClick={close}><X/></button></div>{children}</div></dialog>
}
function Account({user,close}:{user:User|null;close:()=>void}){
 const [email,setEmail]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 return <Dialog title={user?'Minha conta':'Minha carteira'} close={close}>{user?<><p>{user.email}</p><Button onClick={async()=>{await db?.auth.signOut();close()}}><LogOut size={16}/>Sair</Button></>:db?<form className="form" onSubmit={async e=>{e.preventDefault();setBusy(true);const {error}=await db!.auth.signInWithOtp({email,options:{emailRedirectTo:location.origin+'/carteira/'}});setMessage(error?error.message:'Confira seu e-mail para entrar.');setBusy(false)}}><label>E-mail<input required type="email" value={email} onChange={e=>setEmail(e.target.value)}/></label><Button disabled={busy}>Receber link de acesso</Button><p role="status">{message}</p></form>:<><p>Você pode registrar compras e vendas neste navegador. A carteira local fica salva neste dispositivo.</p><Button asChild><a href="/carteira/">Abrir carteira local</a></Button></>}</Dialog>
}
const nav=[{href:'/',name:'Visão geral',icon:LayoutDashboard},{href:'/catalogo/',name:'Catálogo de cartas',icon:LibraryBig},{href:'/colecoes/',name:'Coleções',icon:Layers3},{href:'/carteira/',name:'Minha carteira',icon:Wallet}];
export function Shell({children}:{children:React.ReactNode}){
 const path=usePathname(),input=useRef<HTMLInputElement>(null),searchBox=useRef<HTMLFormElement>(null);
 const [catalog,setCatalog]=useState<Catalog|null>(null),[market,setMarket]=useState<Market>(emptyMarket),[myp,setMyp]=useState<Record<string,Mapping>>({}),[error,setError]=useState(''),[loadId,setLoadId]=useState(0);
 const [user,setUser]=useState<User|null>(null),[admin,setAdmin]=useState(false),[account,setAccount]=useState(false),[menu,setMenu]=useState(false),[dark,setDark]=useState(false),[query,setQuery]=useState(''),[focused,setFocused]=useState(false);
 const reload=useCallback(()=>setLoadId(n=>n+1),[]);
 useEffect(()=>{let active=true;setError('');
  async function read(file:string){const res=await fetch('/data/'+file+'.json');if(!res.ok)throw Error('Falha ao abrir '+file);return res.json()}
  Promise.all([read('catalog'),read('market'),read('myp')]).then(([c,m,y])=>{if(active){setCatalog(c);setMarket(m);setMyp(y)}}).catch(()=>active&&setError('O catálogo está indisponível. Tente carregar novamente.'));
  return()=>{active=false};
 },[loadId]);
 useEffect(()=>{if(!db)return;const client=db;client.auth.getSession().then(({data})=>setUser(data.session?.user||null));const {data}=client.auth.onAuthStateChange((_,session)=>setUser(session?.user||null));return()=>data.subscription.unsubscribe()},[]);
 useEffect(()=>{let ok=true;setAdmin(false);if(user&&db)db.rpc('is_admin').then(({data})=>{if(ok)setAdmin(data===true)});return()=>{ok=false}},[user]);
 useEffect(()=>{setDark(document.documentElement.dataset.theme==='dark');const handle=(e:KeyboardEvent)=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();input.current?.focus()}if(e.key==='Escape'){setFocused(false);setMenu(false)}};const outside=(e:PointerEvent)=>{if(!searchBox.current?.contains(e.target as Node))setFocused(false)};window.addEventListener('keydown',handle);document.addEventListener('pointerdown',outside);return()=>{window.removeEventListener('keydown',handle);document.removeEventListener('pointerdown',outside)}},[]);
 useEffect(()=>{setMenu(false);setFocused(false);setQuery('');},[path]);
 const hits=useMemo(()=>catalog&&query.trim()?findCards(catalog,query).slice(0,6):[],[catalog,query]);
 const setHits=catalog&&query.trim()?catalog.sets.filter(s=>norm(s.name).includes(norm(query))).slice(0,2):[];
 function toggleTheme(){const t=!dark;setDark(t);document.documentElement.dataset.theme=t?'dark':'light';localStorage.setItem('pokedecks.theme',t?'dark':'light')}
 return <><a className="skip" href="#conteudo">Ir para o conteúdo</a>{menu&&<button className="menu-shade" aria-label="Fechar menu" onClick={()=>setMenu(false)}/>}
 <aside className={menu?'sidebar open':'sidebar'}><Link className="brand" href="/"><span className="brand-mark"><Layers3 size={26} strokeWidth={2.2}/></span>Poke<span className="brand-thin">Decks</span></Link><button className="mobile-close icon-btn" aria-label="Fechar navegação" onClick={()=>setMenu(false)}><PanelLeftClose/></button>
 <nav aria-label="Navegação principal"><small>NAVEGAÇÃO</small>{nav.map(({href,name,icon:Icon})=>{const active=path===href||(href==='/catalogo/'&&path==='/carta/')||(href==='/colecoes/'&&path==='/colecao/');return <Link key={href} className={active?'nav-item active':'nav-item'} aria-current={active?'page':undefined} href={href}><Icon size={19}/>{name}</Link>})}</nav>
 <div className="sidebar-bottom"><Link href="/admin/" className={'nav-item '+(path==='/admin/'?'active':'')}><Activity size={18}/>{admin?'Administração':'Status das fontes'}</Link><button className="theme" onClick={toggleTheme}>{dark?<Sun size={17}/>:<Moon size={17}/>}Modo {dark?'claro':'escuro'}<span className={'switch '+(dark?'on':'')}><i/></span></button></div></aside>
 <div className="workspace"><header className="topbar"><button className="mobile-open icon-btn" aria-label="Abrir navegação" onClick={()=>setMenu(true)}><Menu/></button><form className="topsearch" ref={searchBox} action="/catalogo/"><Search size={18}/><input ref={input} name="q" value={query} autoComplete="off" aria-label="Buscar cartas e coleções" placeholder="Buscar carta, número ou coleção..." onFocus={()=>setFocused(true)} onChange={e=>{setQuery(e.target.value);setFocused(true)}}/><kbd>Ctrl K</kbd>{focused&&query&&<div className="suggestions">{setHits.map(s=><a key={s.id} href={setUrl(s.id)}><Layers3 size={18}/><span>{s.name}<small>Coleção · {lang(s.language)}</small></span></a>)}{hits.map(c=><a key={c.id} href={cardUrl(c.id)}><CardArt src={c.image} name={c.name}/><span>{c.name}<small>#{c.number} · {lang(c.language)}</small></span></a>)}<button>Ver resultados para “{query}” <ChevronRight size={14}/></button></div>}</form><button className="account-btn" onClick={()=>setAccount(true)}><UserRound size={17}/><span>{user?'Minha conta':'Conta'}</span></button></header>
 <main id="conteudo">{catalog?<AppContext.Provider value={{catalog,market,myp,user,admin,account:()=>setAccount(true),reload}}>{children}</AppContext.Provider>:error?<div className="panel"><p role="alert">{error}</p><Button onClick={reload}>Tentar novamente</Button></div>:<div aria-label="Carregando catálogo" className="skeleton"><i/><b/><b/></div>}</main>
 <footer><strong>PokeDecks</strong><span>Preços informativos. Sem afiliação com The Pokémon Company, Nintendo ou Liga Pokémon.</span></footer></div>{account&&<Account user={user} close={()=>setAccount(false)}/>}</>
}

