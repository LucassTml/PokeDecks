'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { db } from '../../lib/supabase';
import { useSessao } from '../Sessao';
import { Botao, Osso } from '../ui';
import { Perfil } from './Perfil';

const GOOGLE = process.env.NEXT_PUBLIC_GOOGLE_LOGIN === '1';
/** Só caminhos internos: evita redirecionar para outro site depois do login. */
export const destinoSeguro = (v: string | null) => (v && /^\/(?![/\\])/.test(v) ? v : '/carteira');
const MENSAGENS: [RegExp, string][] = [
  [/invalid login/i, 'E-mail ou senha incorretos.'], [/not confirmed/i, 'Confirme seu e-mail antes de entrar.'], [/already registered/i, 'Este e-mail já tem conta. Entre com a senha.'],
  [/password should/i, 'A senha precisa ter pelo menos 8 caracteres.'], [/rate limit|security purposes/i, 'Muitas tentativas. Aguarde um minuto.'], [/expired|invalid token|otp/i, 'Código inválido ou vencido.'],
];
const traduzir = (m: string) => MENSAGENS.find(([r]) => r.test(m))?.[1] ?? 'Não foi possível concluir. Tente de novo.';

export function Conta() {
  const { usuario, carregando } = useSessao();
  const rota = useRouter();
  const voltar = useSearchParams().get('voltar');
  useEffect(() => { if (usuario && voltar) rota.replace(destinoSeguro(voltar)); }, [usuario, voltar, rota]);
  if (carregando) return <Osso className="h-72" />;
  return usuario ? <Perfil /> : <Entrar />;
}

function Entrar() {
  const [modo, setModo] = useState<'entrar' | 'criar' | 'codigo' | 'verificar'>('entrar');
  const [email, setEmail] = useState('');
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const senha = String(f.get('senha') ?? '');
    setErro(''); setAviso(''); setEnviando(true);
    const volta = { emailRedirectTo: `${location.origin}/conta` };
    const { error, data } = modo === 'entrar' ? await db.auth.signInWithPassword({ email, password: senha })
      : modo === 'criar' ? await db.auth.signUp({ email, password: senha, options: volta })
      : modo === 'codigo' ? await db.auth.signInWithOtp({ email, options: { ...volta, shouldCreateUser: false } })
      : await db.auth.verifyOtp({ email, token: String(f.get('codigo')).trim(), type: 'email' });
    setEnviando(false);
    if (error) { setErro(traduzir(error.message)); return; }
    if (modo === 'criar' && !data.session) setAviso('Enviamos um link de confirmação para o seu e-mail.');
    if (modo === 'codigo') { setAviso('Se houver conta com este e-mail, o código chega em instantes.'); setModo('verificar'); }
  }
  async function google() {
    const { error } = await db.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${location.origin}/conta` } });
    if (error) setErro(traduzir(error.message));
  }
  const titulo = { entrar: 'Entrar', criar: 'Criar conta', codigo: 'Entrar com código', verificar: 'Digite o código' }[modo];
  return (
    <>
      <h1 className="h1 mb-2">{titulo}</h1>
      <p className="sub mb-6">Para guardar sua carteira, desejos e alertas. Seus dados são privados por padrão.</p>
      <form onSubmit={enviar} className="panel grid gap-4 p-5">
        <label className="label">E-mail<input type="email" autoComplete="email" required className="field" value={email} onChange={e => setEmail(e.target.value)} readOnly={modo === 'verificar'} /></label>
        {(modo === 'entrar' || modo === 'criar') && <label className="label">Senha<input name="senha" type="password" required minLength={8} autoComplete={modo === 'criar' ? 'new-password' : 'current-password'} className="field" /></label>}
        {modo === 'verificar' && <label className="label">Código recebido<input name="codigo" inputMode="numeric" autoComplete="one-time-code" required className="field" /></label>}
        {erro && <p role="alert" className="text-sm text-bad">{erro}</p>}
        {aviso && <p role="status" className="text-sm text-ink-2">{aviso}</p>}
        <Botao type="submit" disabled={enviando}>{enviando ? 'Aguarde…' : modo === 'codigo' ? 'Enviar código' : titulo}</Botao>
        {GOOGLE && <Botao tipo="secundario" onClick={google}>Entrar com Google</Botao>}
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {modo !== 'entrar' && <button type="button" className="link min-h-9" onClick={() => setModo('entrar')}>Entrar com senha</button>}
          {modo !== 'criar' && <button type="button" className="link min-h-9" onClick={() => setModo('criar')}>Criar conta</button>}
          {modo !== 'codigo' && modo !== 'verificar' && <button type="button" className="link min-h-9" onClick={() => setModo('codigo')}>Receber código por e-mail</button>}
        </div>
      </form>
    </>
  );
}
