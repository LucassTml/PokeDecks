/** Extrai "199/165" do texto lido pela câmera. Descarta leituras impossíveis, como denominador muito curto. */
export function extrairNumero(texto: string): string | null {
  for (const a of texto.replace(/[|\\]/g, '/').matchAll(/(?<!\d)(\d{1,3})\s*\/\s*(\d{2,3})(?!\d)/g)) {
    const numero = Number(a[1]), total = Number(a[2]);
    if (numero > 0 && total >= 10 && numero <= total + 150) return `${a[1]}/${a[2]}`;
  }
  return null;
}
