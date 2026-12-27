/* O dia de estudo no fuso da conta. Como no Anki, ele vira de madrugada (4h por padrão).
   Mesmas regras de StudyDay.java. */

const HOUR = 3600000, DAY = 24 * HOUR;

export const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

const formats = new Map<string, Intl.DateTimeFormat>();

/* diferença entre a hora local do fuso e o UTC naquele instante, em ms */
function offset(at: number, zone: string) {
  let f = formats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
    formats.set(zone, f);
  }
  const p: Record<string, number> = {};
  f.formatToParts(at).forEach((x) => { p[x.type] = Number(x.value); });
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000;
}

export class StudyDay {
  readonly today: string;
  readonly end: number; // quando o dia de estudo atual termina

  constructor(readonly now: number, readonly zone: string, readonly startHour: number) {
    this.today = this.dateOf(now);
    this.end = this.startOf(addDays(this.today, 1));
  }

  dateOf(at: number) {
    return new Date(at + offset(at, this.zone) - this.startHour * HOUR).toISOString().slice(0, 10);
  }

  /* No horário de verão, uma hora que não existe avança o tamanho do salto, e uma que
     se repete vale na primeira vez (o mesmo que o Java faz). */
  startOf(date: string) {
    const local = Date.parse(date) + this.startHour * HOUR;
    const before = offset(local - DAY, this.zone), after = offset(local + DAY, this.zone);
    const early = local - before, late = local - after;
    return offset(early, this.zone) !== before && offset(late, this.zone) === after ? late : early;
  }
}
