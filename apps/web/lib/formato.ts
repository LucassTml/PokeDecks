// Formatação em pt-BR e pequenos rótulos usados em todo o site.
const FUSO = 'America/Sao_Paulo';
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const curta = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const inteiro = new Intl.NumberFormat('pt-BR');

export const brl = (n: number | null | undefined, vazio = 'Sem cotação') => (n == null ? vazio : moeda.format(n));
export const brlCurto = (n: number) => (Math.abs(n) >= 1000 ? curta.format(n) : moeda.format(n));
export const num = (n: number) => inteiro.format(n);
export const decimal = (n: number, casas = 1) => n.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
export const pct = (n: number | null | undefined, casas = 1) =>
  n == null ? '–' : `${n > 0 ? '+' : ''}${decimal(n * 100, casas)}%`;

export function data(valor: string | null | undefined): string {
  if (!valor) return 'Data indisponível';
  return new Date(valor.length === 10 ? `${valor}T12:00:00Z` : valor).toLocaleDateString('pt-BR', { timeZone: FUSO });
}
export const dataHora = (valor: string) =>
  new Date(valor).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: FUSO });

export function haQuanto(valor: string, agora = Date.now()): string {
  const min = Math.max(0, Math.round((agora - new Date(valor).getTime()) / 60000));
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `há ${h} h`;
  const d = Math.round(h / 24);
  return d < 60 ? `há ${d} dias` : `em ${data(valor)}`;
}
export const hoje = () => new Date().toLocaleDateString('sv-SE', { timeZone: FUSO });

export const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
export const IDIOMAS: Record<string, string> = { pt: 'PT-BR', ja: 'JP' };
export const FONTES: Record<string, string> = {
  liga: 'Liga', tcgplayer: 'TCGplayer', cardmarket: 'Cardmarket', yuyutei: 'Yuyu-tei (Japão)', internacional: 'Internacional', myp_cards: 'MYP Cards',
};
export const TIPOS_PRECO: Record<string, string> = { pedido: 'preço pedido', vendido: 'preço vendido', referencia: 'referência de mercado' };
/** A Liga publica só a faixa de unidades vendidas: o banco guarda o piso dela (1 significa menos de 5). */
/** Período da média vendida que cada fonte publica junto das leituras. */
export const JANELA_VENDIDO: Record<string, string> = { liga: 'média de 3 meses', cardmarket: 'média de 30 dias' };
export const faixaVendas = (piso: number) => (piso < 5 ? 'menos de 5 vendas em 3 meses' : `mais de ${num(piso)} vendas em 3 meses`);
export const CONDICOES = ['M', 'NM', 'SP', 'MP', 'HP', 'D'] as const;
export const NOME_CONDICAO: Record<string, string> = {
  M: 'Mint', NM: 'Quase nova', SP: 'Pouco usada', MP: 'Usada', HP: 'Muito usada', D: 'Danificada', unspecified: 'Não informada',
};
const ACABAMENTOS: Record<string, string> = {
  normal: 'Normal', holo: 'Holo', reverse: 'Reverse holo', firstedition: '1ª edição', wpromo: 'Promo W', '1st edition holo': '1ª edição holo',
};
export const acabamento = (f: string) => f.split(' · ').map((p, i) => (i ? p : ACABAMENTOS[p] ?? p)).join(' · ');
export const numeroImpresso = (numero: string, oficial: number | null) => (oficial ? `${numero}/${String(oficial).padStart(3, '0')}` : numero);

/** No endereço o identificador usa hífen (pt-sv03.5-199): dois-pontos não servem em nome de arquivo do cache. */
const rota = (id: string) => encodeURIComponent(id.replace(':', '-'));
export const idDaRota = (v: string) => decodificar(v).replace(/^(pt|ja)[-:]/, '$1:');
export const urlCarta = (id: string, variante?: string | null) =>
  `/carta/${rota(id)}${variante ? `?v=${encodeURIComponent(variante.split('|').slice(1).join('|'))}` : ''}`;
export const urlColecao = (id: string) => `/colecao/${rota(id)}`;
/** Busca na Liga. Com o código da coleção ("nome ed=CÓDIGO"), a Liga traz só as impressões daquela coleção, em geral uma só. */
export const buscaLiga = (nome: string, colecao?: string | null) =>
  `https://www.ligapokemon.com.br/?view=cards/search&card=${encodeURIComponent(colecao ? `${nome} ed=${colecao}` : nome)}`;
const TCGPLAYER = 'https://tcgplayer-cdn.tcgplayer.com/product/';
const SCRYDEX = 'https://images.scrydex.com/';
/** Endereço da imagem: base do TCGdex (que recebe o tamanho), ou de reserva: produto do TCGplayer ou carta do pokemontcg.io. */
export const imagem = (base: string | null, tamanho: 'low' | 'high' = 'low') =>
  !base ? null
    : base.startsWith(TCGPLAYER) ? `${base}_${tamanho === 'high' ? '400w' : '200w'}.jpg`
    : base.startsWith(SCRYDEX) ? `${base}/${tamanho === 'high' ? 'large' : 'small'}`
    : `${base}/${tamanho}.webp`;
/** De onde veio a imagem de reserva, para a página da carta avisar. */
export const ORIGEM_IMAGEM: Record<string, string> = {
  tcgdex_en: 'Imagem da carta em inglês: o TCGdex não tem a foto desta impressão.',
  tcgplayer: 'Imagem do produto no TCGplayer: o TCGdex não tem a foto desta impressão.',
  pokemontcg: 'Imagem da carta em inglês (pokemontcg.io): o TCGdex não tem a foto desta impressão.',
};

// O catálogo japonês traz as raridades em inglês.
const RARIDADES: Record<string, string> = {
  Common: 'Comum', Uncommon: 'Incomum', Rare: 'Rara', 'Double rare': 'Rara Dupla', 'Triple Rare': 'Rara Tripla', 'Illustration rare': 'Ilustração Rara',
  'Special illustration rare': 'Ilustração Rara Especial', 'Ultra Rare': 'Ultra Rara', 'Hyper rare': 'Hiper Rara', 'Mega Hyper Rare': 'Mega Hiper Rara',
  'Secret Rare': 'Rara Secreta', 'Rare Secreta': 'Rara Secreta', 'Shiny rare': 'Rara Brilhante', 'Shiny rara': 'Rara Brilhante', 'Shiny Ultra Rare': 'Ultra Rara Brilhante', 'Character Rare': 'Rara de Personagem',
  'Character Super Rare': 'Super Rara de Personagem', 'Holo Rare': 'Rara Holo', 'Radiant Rare': 'Rara Radiante', 'ACE SPEC Rare': 'ACE SPEC Rara',
  'ACE SPEC Raro': 'ACE SPEC Rara', 'Mega Hiper Raro': 'Mega Hiper Rara', 'Black White Rare': 'Rara Preto e Branco', 'Classic Collection': 'Coleção Clássica', 'Pikachu Rare': 'Rara Pikachu',
  'Futuristic Rare': 'Rara Futurista', 'RGB Rare': 'Rara RGB', 'Mega Attack Rare': 'Rara Ataque Mega',
};
export const raridade = (r: string | null | undefined) => (r ? RARIDADES[r] ?? r : 'Raridade não informada');
/** Nome legível da condição gravada na leitura; "·EN" indica anúncio da carta em inglês na mesma página. */
export function condicao(c: string): string {
  const [estado, idioma] = c.split('·');
  return `${NOME_CONDICAO[estado] ?? estado}${estado in NOME_CONDICAO && estado !== 'unspecified' ? ` (${estado})` : ''}${idioma === 'EN' ? ' · em inglês' : ''}`;
}
export const somarDias = (dia: string, n: number) => {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const decodificar = (v: string) => { try { return decodeURIComponent(v); } catch { return v; } };
