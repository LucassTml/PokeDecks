import path from 'node:path';

const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
// Rede local: o site repassa ao banco só o que o navegador usa. A administração do login fica de fora.
const pelaRede = process.env.NEXT_PUBLIC_SUPABASE_PELO_SITE === '1';
const ROTAS_LOGIN = 'token|otp|verify|user|logout|signup|recover|resend|settings';
// Só o quadro do MYP Cards é externo; nenhum script de terceiros roda na página.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://assets.tcgdex.net https://tcgplayer-cdn.tcgplayer.com https://repositorio.sbrauble.com https://images.scrydex.com https://images.pokemontcg.io",
  "font-src 'self' data:",
  `connect-src 'self' data: ${supabase}`,
  "worker-src 'self' blob:",
  'frame-src https://mypcards.com',
  "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "object-src 'none'",
].join('; ');

/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  poweredByHeader: false,
  images: { unoptimized: true },
  experimental: { cpus: 4 },
  turbopack: { root: path.join(import.meta.dirname, '../..') },
  outputFileTracingRoot: path.join(import.meta.dirname, '../..'),
  async rewrites() {
    if (!pelaRede) return [];
    return [
      { source: '/supabase/rest/v1/:caminho*', destination: `${supabase}/rest/v1/:caminho*` },
      { source: `/supabase/auth/v1/:rota(${ROTAS_LOGIN})`, destination: `${supabase}/auth/v1/:rota` },
    ];
  },
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'Content-Security-Policy', value: csp },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
    ] }];
  },
};
