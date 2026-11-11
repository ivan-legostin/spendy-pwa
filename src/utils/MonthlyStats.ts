import type { Transaction } from '../dao/models/Transaction'
import type { Category } from '../dao/models/Category'
import { TransactionType } from '../dao/models/TransactionType'

/**
 * Суммы доходов и расходов за один месяц.
 */
export interface MonthSums {
  income: number
  expense: number
}

/**
 * Посчитать суммы доходов и расходов по каждому месяцу указанного года.
 *
 * @param transactions транзакции; операции других лет игнорируются.
 * @param categoryMap категории по идентификатору (для определения типа операции).
 * @param year год, за который считаются суммы, например 2026.
 * @returns карта «номер месяца (1–12) → суммы доходов и расходов».
 */
export function calcMonthSums(transactions: Transaction[], categoryMap: Map<string, Category>, year: number): Map<number, MonthSums> {
  const sums = new Map<number, MonthSums>()
  for (const tx of transactions) {
    const date = new Date(tx.date)
    if (date.getUTCFullYear() !== year) continue
    const month = date.getUTCMonth() + 1
    let entry = sums.get(month)
    if (!entry) {
      entry = { income: 0, expense: 0 }
      sums.set(month, entry)
    }
    if (categoryMap.get(tx.categoryId)?.type === TransactionType.income) entry.income += tx.amount
    else entry.expense += tx.amount
  }
  return sums
}

/**
 * Точка помесячной динамики: итоги одного месяца.
 */
export interface MonthlyDynamicsPoint {
  /** Год месяца (например, 2026). */
  year: number
  /** Номер месяца, 1–12. */
  month: number
  /** Сумма доходов за месяц. */
  income: number
  /** Сумма расходов за месяц. */
  expense: number
  /** Прибыль за месяц: доход минус расход (может быть отрицательной). */
  profit: number
}

/**
 * Построить непрерывный помесячный ряд итогов по всей истории транзакций.
 *
 * Ряд идёт от самого раннего месяца с операциями до самого позднего включительно;
 * месяцы без операций заполняются нулями, чтобы на графике не было разрывов по времени.
 *
 * @param transactions все транзакции.
 * @param categoryMap категории по идентификатору (для определения типа операции).
 * @returns упорядоченный по времени массив помесячных итогов; пустой, если транзакций нет.
 */
export function buildMonthlyDynamicsSeries(
  transactions: Transaction[],
  categoryMap: Map<string, Category>,
): MonthlyDynamicsPoint[] {
  if (transactions.length === 0) return []

  // Порядковый номер месяца (год * 12 + индекс месяца) удобен и для суммирования,
  // и для заполнения пропусков сплошным диапазоном.
  const sumsByOrdinal = new Map<number, MonthSums>()
  let minOrdinal = Infinity
  let maxOrdinal = -Infinity

  for (const tx of transactions) {
    const date = new Date(tx.date)
    const ordinal = date.getUTCFullYear() * 12 + date.getUTCMonth()
    let entry = sumsByOrdinal.get(ordinal)
    if (!entry) {
      entry = { income: 0, expense: 0 }
      sumsByOrdinal.set(ordinal, entry)
    }
    if (categoryMap.get(tx.categoryId)?.type === TransactionType.income) entry.income += tx.amount
    else entry.expense += tx.amount
    if (ordinal < minOrdinal) minOrdinal = ordinal
    if (ordinal > maxOrdinal) maxOrdinal = ordinal
  }

  const series: MonthlyDynamicsPoint[] = []
  for (let ordinal = minOrdinal; ordinal <= maxOrdinal; ordinal++) {
    const sums = sumsByOrdinal.get(ordinal)
    const income = sums?.income ?? 0
    const expense = sums?.expense ?? 0
    series.push({
      year: Math.floor(ordinal / 12),
      month: (ordinal % 12) + 1,
      income,
      expense,
      profit: income - expense,
    })
  }
  return series
}

/**
 * Средняя сумма одной категории за месяц видимого окна.
 */
export interface CategoryMonthAverage {
  categoryId: string
  /** Средняя сумма за месяц, округленная до рубля. */
  average: number
}

/**
 * Средние за месяц суммы категорий выбранного типа по заданным месяцам.
 *
 * Делитель — число месяцев окна, включая месяцы без операций.
 * Суммы округляются до рубля так, чтобы в сумме дать то же среднее, что и итог окна.
 * Категории с нулевым средним в результат не попадают. Порядок — от большей суммы к меньшей.
 *
 * @param transactions операции; месяцы вне окна игнорируются.
 * @param categoryMap категории по идентификатору. Операция без категории считается расходом.
 * @param months месяцы окна; номер месяца 1–12.
 * @param type тип операций, по которому строится разбивка.
 */
export function averageByCategory(
  transactions: Transaction[],
  categoryMap: Map<string, Category>,
  months: ReadonlyArray<{ year: number; month: number }>,
  type: TransactionType,
): CategoryMonthAverage[] {
  const monthCount = months.length
  if (monthCount === 0) return []

  const ordinals = new Set(months.map(month => month.year * 12 + (month.month - 1)))
  const sums = new Map<string, number>()
  for (const tx of transactions) {
    const date = new Date(tx.date)
    const ordinal = date.getUTCFullYear() * 12 + date.getUTCMonth()
    if (!ordinals.has(ordinal)) continue
    const txType = categoryMap.get(tx.categoryId)?.type ?? TransactionType.expense
    if (txType !== type) continue
    sums.set(tx.categoryId, (sums.get(tx.categoryId) ?? 0) + tx.amount)
  }

  // Черновик округления: целая часть среднего и дробный остаток для распределения рублей.
  const drafts: { categoryId: string; sum: number; average: number; fraction: number }[] = []
  let total = 0
  for (const [categoryId, sum] of sums) {
    if (sum <= 0) continue
    total += sum
    const exact = sum / monthCount
    const average = Math.floor(exact)
    drafts.push({ categoryId, sum, average, fraction: exact - average })
  }

  let remainder = Math.round(total / monthCount) - drafts.reduce((acc, draft) => acc + draft.average, 0)
  // Больший дробный остаток получает лишний рубль; при нехватке рубль снимается с меньшего остатка.
  drafts.sort((a, b) => b.fraction - a.fraction || b.sum - a.sum)
  if (remainder > 0) {
    for (const draft of drafts) {
      if (remainder <= 0) break
      draft.average += 1
      remainder -= 1
    }
  } else {
    for (let i = drafts.length - 1; i >= 0 && remainder < 0; i--) {
      const draft = drafts[i]
      if (draft.average <= 0) continue
      draft.average -= 1
      remainder += 1
    }
  }

  return drafts
    .filter(draft => draft.average > 0)
    .map(draft => ({ categoryId: draft.categoryId, average: draft.average }))
    .sort((a, b) => b.average - a.average)
}
