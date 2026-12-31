/**
 * Календарная дата в локальном часовом поясе устройства, формат YYYY-MM-DD.
 *
 * @param value момент времени; по умолчанию — сейчас.
 * @returns строка вида «2027-01-01».
 */
export function localDateKey(value: Date | number = new Date()): string {
  return new Date(value).toLocaleDateString('en-CA')
}

/**
 * Начало календарного месяца в локальном часовом поясе.
 *
 * month нумеруется с 1. Значения 0 и 13 переносятся на соседний год,
 * как у конструктора Date: (2027, 0) → декабрь 2026.
 *
 * @param year год.
 * @param month номер месяца, обычно 1–12.
 * @returns timestamp полуночи первого дня месяца.
 */
export function startOfLocalMonth(year: number, month: number): number {
  return new Date(year, month - 1, 1).getTime()
}

/**
 * Начало календарного дня в локальном часовом поясе.
 *
 * day может выходить за длину месяца: конструктор Date переносит дату дальше.
 *
 * @param year год.
 * @param month номер месяца (1–12).
 * @param day число месяца.
 * @returns timestamp полуночи этого дня.
 */
export function startOfLocalDay(year: number, month: number, day: number): number {
  return new Date(year, month - 1, day).getTime()
}
