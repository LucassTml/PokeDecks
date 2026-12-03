'use client';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { ExternalLink } from 'lucide-react';
import { db } from '../../lib/supabase';
import { useSessao } from '../Sessao';
import { Botao, Osso, Titulo } from '../ui';

interface Dados { slug: string | null; display_name: string | null; is_public: boolean; show_values: boolean; email_alerts: boolean; telegram_chat_id: string | null }
const VAPID = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

export function Perfil() {
  const { usuario, admin } = useSessao();
  const [d, setD] = useState<Dados | null>(null);
  const [aviso, setAviso] = useState('');
  const [push, setPush] = useState<'indisponivel' | 'ligado' | 'desligado'>('indisponivel');
  useEffect(() => {
    db.from('profiles').select('slug,display_name,is_public,show_values,email_alerts,telegram_chat_id').eq('user_id', usuario!.id).maybeSingle().then(({ data }) => setD(data as Dados | null));
    if (VAPID && 'serviceWorker' in navigator && 'PushManager' in window) navigator.serviceWorker.getRegistration('/sw.js').then(async r => setPush(await r?.pushManager.getSubscription() ? 'ligado' : 'desligado'), () => setPush('desligado'));
  }, [usuario]);
  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!d) return;
    const { error } = await db.from('profiles').update({ ...d, slug: d.slug?.trim().toLowerCase() || null, display_name: d.display_name?.trim() || null, telegram_chat_id: d.telegram_chat_id?.trim() || null, updated_at: new Date().toISOString() }).eq('user_id', usuario!.id);
    setAviso(!error ? 'Alterações salvas.' : error.code === '23505' ? 'Este endereço já está em uso.' : error.code === '23514' ? 'O endereço usa de 3 a 30 letras minúsculas, números ou hífen.' : 'Não foi possível salvar.');
  }
  async function alternarPush() {
    try {
      if (push === 'ligado') {
        const s = await (await navigator.serviceWorker.getRegistration('/sw.js'))?.pushManager.getSubscription();
        if (s) { await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint); await s.unsubscribe(); }
        setPush('desligado');
        return;
      }
      if (await Notification.requestPermission() !== 'granted') { setAviso('O navegador não autorizou notificações.'); return; }
      const r = await navigator.serviceWorker.register('/sw.js');
      const s = (await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: VAPID! })).toJSON();
      const { error } = await db.from('push_subscriptions').upsert({ endpoint: s.endpoint, user_id: usuario!.id, p256dh: s.keys!.p256dh, auth: s.keys!.auth });
      if (error) throw error;
      setPush('ligado');
    } catch { setAviso('Não foi possível alterar as notificações.'); }
  }
  if (!d) return <Osso className="h-72" />;
  const marcar = (k: 'is_public' | 'show_values' | 'email_alerts', rotulo: string, desligado = false) => (
    <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="size-4 accent-[var(--accent)]" checked={d[k]} disabled={desligado} onChange={e => setD({ ...d, [k]: e.target.checked })} />{rotulo}</label>
  );
  return (
    <>
      <h1 className="h1 mb-1">Minha conta</h1>
      <p className="sub mb-6">{usuario!.email}</p>
      <form onSubmit={salvar} className="flex flex-col gap-6">
        <section className="panel grid gap-4 p-5" aria-labelledby="t-perfil">
          <Titulo id="t-perfil" ajuda="Sua carteira é privada. O perfil público mostra só as cartas que você tem; os valores aparecem apenas se você permitir.">Perfil público</Titulo>
          <label className="label">Nome exibido<input className="field" maxLength={60} value={d.display_name ?? ''} onChange={e => setD({ ...d, display_name: e.target.value })} /></label>
          <label className="label">Endereço do perfil<input className="field" maxLength={30} pattern="[a-z0-9][a-z0-9\-]{2,29}" title="De 3 a 30 letras minúsculas, números ou hífen" placeholder="minha-colecao" value={d.slug ?? ''} onChange={e => setD({ ...d, slug: e.target.value })} /></label>
          {marcar('is_public', 'Deixar meu perfil público', !d.slug)}{marcar('show_values', 'Mostrar valores no perfil', !d.is_public)}
          {d.is_public && d.slug && <Link className="link inline-flex items-center gap-1 text-sm" href={`/perfil/${d.slug}`}>Ver perfil público<ExternalLink size={14} aria-hidden /></Link>}
        </section>
        <section className="panel grid gap-3 p-5" aria-labelledby="t-avisos">
          <Titulo id="t-avisos">Avisos</Titulo>
          {marcar('email_alerts', 'Receber alertas por e-mail')}
          <label className="label">ID do chat no Telegram (opcional)<input className="field" inputMode="numeric" pattern="-?\d{4,20}" title="Só números" value={d.telegram_chat_id ?? ''} onChange={e => setD({ ...d, telegram_chat_id: e.target.value })} /></label>
          <p className="fine">O Telegram só funciona quando o servidor tem um bot configurado e você já iniciou uma conversa com ele.</p>
          {push === 'indisponivel' ? <p className="fine">Notificações do navegador: desligadas neste servidor.</p> : <div><Botao tipo="secundario" onClick={alternarPush}>{push === 'ligado' ? 'Desligar' : 'Ligar'} notificações do navegador</Botao></div>}
        </section>
        <div className="flex flex-wrap items-center gap-3"><Botao type="submit">Salvar</Botao><p role="status" className="sub">{aviso}</p></div>
      </form>
      <div className="mt-8 flex flex-wrap gap-2 border-t border-line pt-5">
        {admin && <Link className="link inline-flex min-h-10 items-center px-2 text-sm" href="/admin">Painel admin</Link>}
        <Botao tipo="discreto" onClick={() => db.auth.signOut({ scope: 'local' })}>Sair</Botao>
      </div>
    </>
  );
}
