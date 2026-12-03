export type Language = 'pt'|'ja';
export type Price = {source:string; variant:string; currency:string; amount:number; brl:number; minBrl:number|null; maxBrl:number|null; updatedAt:string; rate:number; rateDate:string; avg7Brl?:number|null; avg30Brl?:number|null; metric?:string};
export type Card = {id:string;tcgId:string;setId:string;name:string;language:Language;number:string;rarity:string|null;rarityRank:number;types:string[];illustrator:string|null;image:string|null;imageLanguage?:string;variants:string[];prices:Price[];dexIds?:number[]};
export type CardSet = {id:string;tcgId:string;name:string;language:Language;series:string;releaseDate:string;total:number;official:number;logo:string|null;liga_url?:string};
export type Catalog = {updatedAt:string;cards:Card[];sets:CardSet[];rates:{date:string;currency:string;rate:number}[]};
export type Mapping = {externalId:string;url:string};
export type Entry = {id:string;variant_id:string;kind:'buy'|'sell';quantity:number;unit_brl:number;day:string;condition:string;store:string;notes:string;created_at:string};
export type Point = {day:string;value:number|null;cost?:number;min?:number|null;max?:number|null;sales?:number|null};
export type Score = {score:number;level:string;reasons:string[];partial:boolean};
export type Market = {history:Record<string,Record<string,Point[]>>;scores:Record<string,Record<string,Score>>;mappings:Record<string,string>;coverage?:{mapped:number;total:number};jobs:{job:string;started_at:string;status:string;error?:string|null;counts?:Record<string,number>}[]};
export const emptyMarket:Market={history:{},scores:{},mappings:{},jobs:[]};
export const featured=['pt:sv03.5-199','pt:sv08-238','pt:sv03.5-166','pt:sv03.5-170','pt:sv03.5-173','pt:sv03.5-202','pt:sv03.5-198','pt:sv03.5-168','pt:30th-149'];
export const brl=(n:number|null|undefined)=>n==null?'Sem cotação':n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
export const integer=(n:number)=>n.toLocaleString('pt-BR');
export const localDate=(s:string|null|undefined)=>s?new Date(s.length===10?s+'T12:00:00':s).toLocaleDateString('pt-BR'):'Data indisponível';
export const localTime=(s:string)=>new Date(s).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'});
export const norm=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
export const lang=(s:string)=>s==='pt'?'PT-BR':'JP';
export const variantId=(id:string,finish:string)=>id+'|'+finish;
export const cardUrl=(id:string)=>'/carta/?id='+encodeURIComponent(id);
export const setUrl=(id:string)=>'/colecao/?id='+encodeURIComponent(id);
export const ligaSearch=(name:string)=>'https://www.ligapokemon.com.br/?view=cards/search&card='+encodeURIComponent(name);
export function reference(card:Card,finish?:string){const prices=card.prices.filter(p=>!finish||p.variant===finish);return prices.find(p=>p.source==='Liga')||prices.find(p=>p.source==='Cardmarket')||prices[0];}
export function curated(cards:Card[]) {
 const index=new Map(cards.map(c=>[c.id,c])); const chosen=featured.flatMap(id=>index.has(id)?[index.get(id)!]:[]);
 return [...chosen,...cards.filter(c=>!featured.includes(c.id))];
}
export function findCards(catalog:Catalog, query:string) {
 const tokens=norm(query).split(/\s+/).filter(Boolean);
 const sets=new Map(catalog.sets.map(s=>[s.id,s]));
 return catalog.cards.filter(c=>{const s=sets.get(c.setId);const text=norm([c.name,c.number,c.number+'/'+s?.official,s?.name,c.tcgId].join(' '));return tokens.every(t=>text.includes(t))});
}
export function ledger(entries:Entry[]) {
 const positions=new Map<string,{variant:string;condition:string;quantity:number;cost:number;realized:number}>();
 for(const e of [...entries].sort((a,b)=>a.day.localeCompare(b.day)||a.created_at.localeCompare(b.created_at)||a.id.localeCompare(b.id))){
  if(!Number.isInteger(e.quantity)||e.quantity<=0||!Number.isFinite(e.unit_brl)||e.unit_brl<0)throw Error('Quantidade ou preço inválido.');
  const key=JSON.stringify([e.variant_id,e.condition]);
  const pos=positions.get(key)||{variant:e.variant_id,condition:e.condition,quantity:0,cost:0,realized:0};
  if(e.kind==='buy'){pos.quantity+=e.quantity;pos.cost+=e.quantity*e.unit_brl}
  else {if(pos.quantity<e.quantity) throw Error('A venda excede seu saldo nessa data e condição.');const basis=pos.cost*e.quantity/pos.quantity;pos.realized+=e.quantity*e.unit_brl-basis;pos.cost-=basis;pos.quantity-=e.quantity}
  positions.set(key,pos);
 }
 return [...positions.values()];
}

