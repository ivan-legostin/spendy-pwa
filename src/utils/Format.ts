import { TransactionType } from '../dao/models/TransactionType'

/**
 * Короткие названия месяцев для ячеек выбора месяца.
 */
export const MONTH_NAMES = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек']

/**
 * Сумма операции со знаком и символом рубля.
 *
 * Расход: `-1 234 ₽`. Доход: `+1 234 ₽`.
 *
 * @param amount сумма операции.
 * @param type тип операции: расход или доход.
 * @returns отформатированная сумма.
 */
export function formatAmount(amount: number, type: TransactionType): string {
  const formatted = amount.toLocaleString('ru-RU')
  return type === TransactionType.expense ? `-${formatted} ₽` : `+${formatted} ₽`
}

/**
 * Компактное представление суммы для тесных мест (ячейка month-picker).
 * Например: 12 345 → «12к», 1 234 567 → «1,2м».
 *
 * @param value сумма.
 * @returns компактная запись суммы.
 */
export function formatCompactAmount(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace('.', ',')}м`
  if (value >= 10_000) return `${Math.round(value / 1000)}к`
  if (value >= 1_000) return `${(value / 1000).toFixed(1).replace('.', ',')}к`
  return value.toLocaleString('ru-RU')
}

/**
 * Дата операции для заголовка группы в списке.
 *
 * @param timestamp момент операции в миллисекундах.
 * @returns дата вида «28 декабря».
 */
export function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString('ru-RU', {
    day: 'numeric', month: 'long',
  })
}

/**
 * Короткая подпись диапазона месяцев, например «Янв — Авг».
 *
 * @param fromMonth первый месяц диапазона, 1–12.
 * @param toMonth последний месяц диапазона, 1–12.
 * @returns подпись одного месяца или диапазона.
 */
export function formatMonthRangeLabel(fromMonth: number, toMonth: number): string {
  if (fromMonth === toMonth) return MONTH_NAMES[fromMonth - 1]
  return `${MONTH_NAMES[fromMonth - 1]} — ${MONTH_NAMES[toMonth - 1]}`
}

/**
 * Подпись периода из года и месяца.
 *
 * Для одного месяца — «янв. 2026», для диапазона — «янв. 2025 — авг. 2025».
 *
 * @param fromYear год начала периода.
 * @param fromMonth месяц начала периода, 1–12.
 * @param toYear год конца периода.
 * @param toMonth месяц конца периода, 1–12.
 * @returns подпись периода.
 */
export function formatPeriodLabel(fromYear: number, fromMonth: number, toYear: number, toMonth: number): string {
  const from = new Date(fromYear, fromMonth - 1, 1).toLocaleDateString('ru-RU', { month: 'short', year: 'numeric' })
  if (fromYear === toYear && fromMonth === toMonth) return from
  const to = new Date(toYear, toMonth - 1, 1).toLocaleDateString('ru-RU', { month: 'short', year: 'numeric' })
  return `${from} — ${to}`
}

/**
 * Изменение суммы между периодами А и Б.
 *
 * Если дельта нулевая — «—». Если сумма периода А нулевая — только сумма со знаком.
 * Иначе сумма и процент, например «+1 200 ₽ / +18%».
 *
 * @param a сумма периода А.
 * @param b сумма периода Б.
 * @returns подпись изменения.
 */
export function formatDelta(a: number, b: number): string {
  const delta = b - a
  if (delta === 0) return '—'
  const sign = delta > 0 ? '+' : '−'
  const abs = Math.abs(delta).toLocaleString('ru-RU')
  if (a === 0) return `${sign}${abs} ₽`
  const pct = Math.round(Math.abs(delta / a) * 100)
  return `${sign}${abs} ₽ / ${sign}${pct}%`
}

/**
 * Изменение в процентах от периода А со знаком, например «+18%».
 * Возвращает null, если в периоде А сумма нулевая: считать проценты не от чего.
 *
 * @param a сумма периода А.
 * @param b сумма периода Б.
 * @returns процент со знаком или null.
 */
export function formatDeltaPercent(a: number, b: number): string | null {
  if (a === 0) return null
  const delta = b - a
  const sign = delta > 0 ? '+' : '−'
  return `${sign}${Math.round(Math.abs(delta / a) * 100)}%`
}

/**
 * Сумма с разделителями разрядов и символом рубля, без знака операции.
 *
 * @param value сумма.
 * @returns строка вида «1 234 ₽».
 */
export function formatRubles(value: number): string {
  return `${value.toLocaleString('ru-RU')} ₽`
}
