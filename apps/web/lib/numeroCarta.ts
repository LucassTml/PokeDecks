/** Extrai "199/165" do texto lido pela câmera. Descarta leituras impossíveis, como denominador muito curto. */
export function extrairNumero(texto: string): string | null {
  for (const a of texto.replace(/[|\\]/g, '/').matchAll(/(?<!\d)(\d{1,4})\s*\/\s*(\d{2,3})(?!\d)/g)) {
    // A letra da regulação costuma ser lida como um dígito grudado: em 6001/165 valem os três últimos.
    const lido = a[1].slice(-3), numero = Number(lido), total = Number(a[2]);
    if (numero > 0 && total >= 10 && numero <= total + 150) return `${lido}/${a[2]}`;
  }
  return null;
}
