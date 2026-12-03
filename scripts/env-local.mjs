// Gera .env (workers) e apps/web/.env.local a partir do Supabase local. Não sobrescreve valores seus.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const saida = execFileSync('npx', ['supabase', 'status', '-o', 'env', '--workdir', 'db'], { encoding: 'utf8', shell: process.platform === 'win32' });
const status = Object.fromEntries([...saida.matchAll(/^([A-Z_]+)="?([^"\r\n]*)"?/gm)].map(m => [m[1], m[2]]));
function completar(arquivo, valores) {
  const atual = existsSync(arquivo) ? readFileSync(arquivo, 'utf8') : '';
  const novas = Object.entries(valores).filter(([k]) => !new RegExp(`^${k}=.+`, 'm').test(atual)).map(([k, v]) => `${k}=${v}`);
  if (novas.length) writeFileSync(arquivo, (atual && !atual.endsWith('\n') ? atual + '\n' : atual) + novas.join('\n') + '\n');
  console.log(arquivo, novas.length ? `${novas.length} valores adicionados` : 'já configurado');
}
completar('.env', { DATABASE_URL: status.DB_URL, SMTP_HOST: '127.0.0.1', SMTP_PORT: '54325', SITE_URL: 'http://127.0.0.1:3000' });
completar('apps/web/.env.local', { NEXT_PUBLIC_SUPABASE_URL: status.API_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: status.ANON_KEY });
