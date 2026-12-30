/* Texto curto do intervalo nos botões: "10 min", "4 d", "2,5 meses". Mesmas regras de IntervalLabel.java. */

/* Uma casa decimal com vírgula; inteiros ficam sem casa. Arredonda pelos dígitos escritos,
   como o BigDecimal do Java: toFixed daria 1,1 para 1.15. */
function decimal(value: number) {
  const [int, frac = ''] = String(value).split('.');
  const tenths = Number(int) * 10 + Number(frac[0] || 0) + (Number(frac[1] || 0) >= 5 ? 1 : 0);
  return String(tenths / 10).replace('.', ',');
}

export function daysLabel(days: number) {
  if (days < 30) return days + ' d';
  const months = days < 365;
  const n = decimal(days / (months ? 30 : 365));
  return n + (months ? (n === '1' ? ' mês' : ' meses') : n === '1' ? ' ano' : ' anos');
}

export function secondsLabel(seconds: number) {
  if (seconds < 3600) return Math.max(1, Math.round(seconds / 60)) + ' min';
  return seconds < 86400 ? decimal(seconds / 3600) + ' h' : daysLabel(Math.round(seconds / 86400));
}
