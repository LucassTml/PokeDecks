import { describe, expect, it } from 'vitest';
import { extrairNumero } from '../lib/numeroCarta';

describe('extrairNumero', () => {
  it('lê o número no formato impresso', () => {
    expect(extrairNumero('001/165 02023/')).toBe('001/165');
    expect(extrairNumero('215 / 203')).toBe('215/203');
    expect(extrairNumero('12|108')).toBe('12/108');
  });
  it('descarta a letra da regulação grudada no número', () => {
    expect(extrairNumero('1199/165')).toBe('199/165');
    expect(extrairNumero('6001/165 02023/')).toBe('001/165');
  });
  it('recusa leituras impossíveis', () => {
    expect(extrairNumero('')).toBeNull();
    expect(extrairNumero('3/5')).toBeNull();
    expect(extrairNumero('999/165')).toBeNull();
    expect(extrairNumero('0/165')).toBeNull();
    expect(extrairNumero('1 679976587 02023/')).toBeNull();
  });
});
