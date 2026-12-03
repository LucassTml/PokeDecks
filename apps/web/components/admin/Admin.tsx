'use client';
import { useState } from 'react';
import { Cadastro } from './Cadastro';
import { Coletores } from './Coletores';
import { Equivalentes } from './Equivalentes';
import { Myp } from './Myp';
import { Referencias } from './Referencias';
import { Vinculos } from './Vinculos';

const ABAS = [
  ['coletores', 'Coletores', Coletores], ['vinculos', 'Vínculos da Liga', Vinculos], ['myp', 'MYP Cards', Myp], ['equivalentes', 'Equivalentes JP', Equivalentes],
  ['cadastro', 'Cadastro manual', Cadastro], ['referencias', 'Chances, calendário e pesos', Referencias],
] as const;

export function Admin() {
  const [aba, setAba] = useState<string>('coletores');
  const Painel = ABAS.find(a => a[0] === aba)![2];
  return (
    <>
      <div role="tablist" aria-label="Áreas do admin" className="mb-5 flex flex-wrap gap-2">{ABAS.map(([id, nome]) => <button key={id} type="button" role="tab" id={`adm-${id}`} aria-controls="adm-painel" aria-selected={aba === id} className="chip" onClick={() => setAba(id)}>{nome}</button>)}</div>
      <div role="tabpanel" id="adm-painel" aria-labelledby={`adm-${aba}`}><Painel /></div>
    </>
  );
}
