// Model and colour of a product, so colours of the same model can be shown together.
const colours: Record<string, string> = {
  white: '白色', black: '黑色', gray: '灰色', grey: '灰色', silver: '银色', blue: '蓝色', pink: '粉色', green: '绿色', red: '红色', gold: '金色',
  'weiß': '白色', weiss: '白色', schwarz: '黑色', grau: '灰色', silber: '银色', blau: '蓝色', rosa: '粉色',
  blanco: '白色', blanca: '白色', negro: '黑色', negra: '黑色', gris: '灰色', plateado: '银色', plata: '银色', azul: '蓝色', verde: '绿色', rojo: '红色', dorado: '金色',
  'ホワイト': '白色', '白': '白色', 'ブラック': '黑色', '黒': '黑色', 'グレー': '灰色', 'シルバー': '银色', 'ブルー': '蓝色', 'ピンク': '粉色', 'グリーン': '绿色', 'レッド': '红色', 'ゴールド': '金色',
};
const brands = /^(?:ILIFE|EASINE|アイライフ\s*\(ILIFE\)|ILIFE\s*アイライフ)\s+/i;
const suffixes = '(?:Pro|Plus|Max|Ultra|Lite|Mini|Air|SE)';

// "ILIFE V5s Max Robot Vacuum…" -> "V5s Max"; "" when the title has no model code.
export function modelFromTitle(title: string) {
  const rest = title.trim().replace(brands, '');
  const match = rest.match(new RegExp(`^([A-Z]{1,3}\\d{1,5}[a-z]?)((?:\\s+${suffixes})*)(?=[\\s,]|$)`));
  return match ? `${match[1]}${match[2]}` : '';
}
const colourName = (word: string) => colours[word.trim().toLowerCase()] ?? '';
// The last comma-separated part or last word of the title, when it is a colour.
export function colorFromTitle(title: string) {
  const parts = title.split(',').map(p => p.trim()).filter(Boolean);
  const last = parts.at(-1) ?? '';
  return colourName(last) || colourName(last.split(/\s+/).at(-1) ?? '');
}
// Review variant label such as "Color: Black" / "Farbe: Schwarz" / "色: ホワイト".
export function colorFromVariant(variant: string) {
  const match = variant.match(/(?:Colou?r|Farbe|色)\s*[:：]\s*([^|·]+)/i);
  if (!match) return '';
  const value = match[1].trim();
  return colourName(value) || value;
}
