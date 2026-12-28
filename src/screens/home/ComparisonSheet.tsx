import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as Icons from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Transaction } from '../../dao/models/Transaction'
import type { Category } from '../../dao/models/Category'
import { TransactionType } from '../../dao/models/TransactionType'
import * as transactionRepository from '../../dao/service/TransactionDaoService'
import { formatDelta, formatDeltaPercent, formatRubles } from '../../utils/Format'
import BottomSheet from '../../components/BottomSheet'
import { MonthRangeSelector } from './MonthPicker'
import { YearSelector } from './YearSelector'
import './shared.css'
import './ComparisonSheet.css'

/**
 * Итоги периода: доходы, расходы и суммы по категориям.
 */
interface PeriodStats {
  /**
   * Сумма доходов.
   */
  income: number
  /**
   * Сумма расходов.
   */
  expense: number
  /**
   * Суммы операций по категориям: идентификатор категории → сумма.
   */
  byCategory: Map<string, number>
}

/**
 * Диапазон месяцев внутри одного года.
 */
interface MonthRange {
  /**
   * Первый месяц диапазона, 1–12.
   */
  from: number
  /**
   * Последний месяц диапазона, 1–12.
   */
  to: number
}

/**
 * Последний месяц, доступный для выбора при сравнении двух лет: будущие месяцы выбирать нельзя,
 * поэтому ограничение диктует более поздний из сравниваемых годов.
 *
 * @param yearA год периода А.
 * @param yearB год периода Б.
 * @returns последний доступный месяц, 1–12.
 */
function lastAvailableMonth(yearA: number, yearB: number): number {
  const now = new Date()
  return Math.max(yearA, yearB) === now.getFullYear() ? now.getMonth() + 1 : 12
}

/**
 * Подрезать диапазон месяцев, если конец выходит за последний доступный месяц.
 *
 * @param range текущий диапазон.
 * @param maxMonth последний доступный месяц.
 * @returns диапазон, укладывающийся в ограничение.
 */
function clampMonthRange(range: MonthRange, maxMonth: number): MonthRange {
  if (range.to <= maxMonth) return range
  return { from: Math.min(range.from, maxMonth), to: maxMonth }
}

/**
 * Посчитать доходы, расходы и суммы по категориям.
 *
 * @param txs транзакции периода.
 * @param categoryMap категории по идентификатору.
 * @returns итоги периода.
 */
function calcStats(txs: Transaction[], categoryMap: Map<string, Category>): PeriodStats {
  let income = 0, expense = 0
  const byCategory = new Map<string, number>()
  for (const tx of txs) {
    if (categoryMap.get(tx.categoryId)?.type === TransactionType.income) income += tx.amount
    else expense += tx.amount
    byCategory.set(tx.categoryId, (byCategory.get(tx.categoryId) ?? 0) + tx.amount)
  }
  return { income, expense, byCategory }
}

/**
 * Средние за месяц итоги периода.
 *
 * @param txs транзакции периода.
 * @param categoryMap категории по идентификатору.
 * @param monthCount число месяцев в диапазоне.
 * @returns итоги, деленные на число месяцев и округленные до рубля.
 */
function calcMonthlyAverageStats(txs: Transaction[], categoryMap: Map<string, Category>, monthCount: number): PeriodStats {
  const total = calcStats(txs, categoryMap)
  const byCategory = new Map<string, number>()
  for (const [categoryId, sum] of total.byCategory) byCategory.set(categoryId, Math.round(sum / monthCount))
  return {
    income: Math.round(total.income / monthCount),
    expense: Math.round(total.expense / monthCount),
    byCategory,
  }
}

/**
 * Как окрашивать изменение: «pos» — изменение в желаемую сторону, «neg» — в нежелательную,
 * null — изменения нет.
 *
 * @param delta разница «период Б минус период А».
 * @param positiveWhenHigher желаемым считается рост показателя (доходы), а не снижение (траты).
 * @returns знак окраски или null, если изменения нет.
 */
function deltaSign(delta: number, positiveWhenHigher: boolean): 'pos' | 'neg' | null {
  if (delta === 0) return null
  return delta > 0 === positiveWhenHigher ? 'pos' : 'neg'
}

/**
 * Карточка одной метрики сравнения. Нажатие раскрывает разбивку этой метрики по категориям.
 *
 * @param icon иконка метрики.
 * @param label подпись метрики.
 * @param labelA подпись периода А.
 * @param labelB подпись периода Б.
 * @param a средняя сумма периода А.
 * @param b средняя сумма периода Б.
 * @param positiveWhenHigher желаемым считается рост показателя.
 * @param onClick обработчик нажатия: открывает разбивку по категориям.
 */
function ComparisonMetric({ icon, label, labelA, labelB, a, b, positiveWhenHigher, onClick }: Readonly<{
  icon: ReactNode
  label: string
  labelA: string
  labelB: string
  a: number
  b: number
  positiveWhenHigher: boolean
  onClick: () => void
}>) {
  const sign = deltaSign(b - a, positiveWhenHigher)
  const deltaClass = sign ? ` comparison-metric__delta--${sign}` : ''
  return (
    <button type="button" className="comparison-metric" onClick={onClick}>
      <div className="comparison-metric__header">
        <div className="comparison-metric__label-wrap">
          <div className="comparison-metric__icon">{icon}</div>
          <span className="comparison-metric__label">{label}</span>
        </div>
        <span className={`comparison-metric__delta${deltaClass}`}>{formatDelta(a, b)}</span>
        <Icons.ChevronRight size={16} className="comparison-metric__chevron" />
      </div>
      <div className="comparison-metric__period-row">
        <span className="comparison-metric__period-label">{labelA}</span>
        <span className="comparison-metric__value">{a.toLocaleString('ru-RU')} ₽</span>
      </div>
      <div className="comparison-metric__period-row">
        <span className="comparison-metric__period-label">{labelB}</span>
        <span className="comparison-metric__value">{b.toLocaleString('ru-RU')} ₽</span>
      </div>
    </button>
  )
}

/**
 * Сравнение одной категории: средние за месяц суммы в обоих периодах.
 */
interface CategoryComparison {
  /**
   * Идентификатор категории.
   */
  categoryId: string
  /**
   * Категория из справочника; undefined, если её уже удалили, а операции остались.
   */
  category: Category | undefined
  /**
   * Средняя сумма периода А.
   */
  a: number
  /**
   * Средняя сумма периода Б.
   */
  b: number
}

/**
 * Собрать сравнение по категориям выбранного типа.
 *
 * Берётся объединение категорий обоих периодов, чтобы были видны и появившиеся, и исчезнувшие.
 * Порядок — от наибольшего изменения к наименьшему: сверху то, что сильнее всего развело периоды.
 *
 * @param statsA средние показатели периода А.
 * @param statsB средние показатели периода Б.
 * @param categoryMap категории по идентификатору.
 * @param type тип операций.
 * @returns строки сравнения, отсортированные по величине изменения.
 */
function buildCategoryComparisons(
  statsA: PeriodStats,
  statsB: PeriodStats,
  categoryMap: Map<string, Category>,
  type: TransactionType,
): CategoryComparison[] {
  const rows: CategoryComparison[] = []
  for (const categoryId of new Set([...statsA.byCategory.keys(), ...statsB.byCategory.keys()])) {
    const category = categoryMap.get(categoryId)
    if ((category?.type ?? TransactionType.expense) !== type) continue
    const a = statsA.byCategory.get(categoryId) ?? 0
    const b = statsB.byCategory.get(categoryId) ?? 0
    if (a === 0 && b === 0) continue
    rows.push({ categoryId, category, a, b })
  }
  return rows.sort((x, y) => Math.abs(y.b - y.a) - Math.abs(x.b - x.a))
}

/**
 * Строка одного периода внутри карточки категории: подпись года, полоса и сумма.
 *
 * @param label подпись периода (год).
 * @param value средняя за месяц сумма по категории за этот период.
 * @param scale максимум по всем категориям — общая шкала, чтобы полосы разных карточек были сравнимы.
 * @param sign направление изменения по категории: задаёт цвет обеих полос карточки.
 * @param muted строка периода А: приглушена, чтобы актуальный период читался первым.
 * @param animationDelay задержка появления полосы: строки «прорастают» каскадом сверху вниз.
 */
function CategoryComparisonBar({ label, value, scale, sign, muted, animationDelay }: Readonly<{
  label: string
  value: number
  scale: number
  sign: 'pos' | 'neg'
  muted: boolean
  animationDelay: string
}>) {
  // Совсем мелкие суммы всё равно должны быть видны полоской, а не исчезать в ноль.
  const widthPercent = value > 0 && scale > 0 ? Math.max((value / scale) * 100, 2) : 0
  return (
    <div className={`comparison-cat__bar-row${muted ? ' comparison-cat__bar-row--muted' : ''}`}>
      <span className="comparison-cat__bar-label">{label}</span>
      <div className="comparison-cat__track">
        <div
          className={`comparison-cat__fill comparison-cat__fill--${sign}`}
          style={{ width: `${widthPercent}%`, animationDelay }}
        />
      </div>
      <span className="comparison-cat__amount">{value > 0 ? formatRubles(value) : '—'}</span>
    </div>
  )
}

/**
 * Карточка сравнения одной категории: шапка с дельтой и две полосы периодов.
 *
 * @param row строка сравнения категории.
 * @param scale общая шкала полос.
 * @param labelA подпись периода А.
 * @param labelB подпись периода Б.
 * @param positiveWhenHigher желаемым считается рост показателя.
 * @param index позиция в списке: задаёт каскад анимации полос.
 */
function CategoryComparisonCard({ row, scale, labelA, labelB, positiveWhenHigher, index }: Readonly<{
  row: CategoryComparison
  scale: number
  labelA: string
  labelB: string
  positiveWhenHigher: boolean
  /**
   * Позиция в списке: задаёт каскад анимации полос.
   */
  index: number
}>) {
  const Icon = (Icons[row.category?.icon as keyof typeof Icons] as LucideIcon | undefined) ?? Icons.CreditCard
  const delta = row.b - row.a
  // Карточка окрашена только по итогу изменения: зелёная, если стало лучше, иначе нейтральная.
  const sign = deltaSign(delta, positiveWhenHigher) ?? 'neg'
  const percent = formatDeltaPercent(row.a, row.b)
  // Каскад не должен растягиваться бесконечно: у дальних карточек полосы появляются сразу.
  const animationDelay = `${Math.min(index * 40, 320)}ms`

  return (
    <div className="comparison-cat">
      <div className="comparison-cat__header">
        <div className="comparison-cat__icon">
          <Icon size={15} />
        </div>
        <span className="comparison-cat__name">{row.category?.title ?? '—'}</span>
        <span className={`comparison-cat__delta comparison-cat__delta--${sign}`}>
          {delta === 0 ? 'без изменений' : `${delta > 0 ? '+' : '−'}${formatRubles(Math.abs(delta))}`}
          <span className="comparison-cat__delta-pct">{percent ?? 'новая'}</span>
        </span>
      </div>
      <div className="comparison-cat__bars">
        <CategoryComparisonBar label={labelA} value={row.a} scale={scale} sign={sign} muted animationDelay={animationDelay} />
        <CategoryComparisonBar label={labelB} value={row.b} scale={scale} sign={sign} muted={false} animationDelay={animationDelay} />
      </div>
    </div>
  )
}

/**
 * Разбивка одной метрики сравнения по категориям: отдельный лист поверх сравнения периодов.
 *
 * @param type тип операций, по которому построена разбивка.
 * @param statsA средние за месяц показатели периода А.
 * @param statsB средние за месяц показатели периода Б.
 * @param categoryMap категории по идентификатору.
 * @param labelA подпись периода А (год).
 * @param labelB подпись периода Б (год).
 * @param onClose обработчик закрытия листа.
 */
function CategoryComparisonSheet({ type, statsA, statsB, categoryMap, labelA, labelB, onClose }: Readonly<{
  type: TransactionType
  statsA: PeriodStats
  statsB: PeriodStats
  categoryMap: Map<string, Category>
  labelA: string
  labelB: string
  onClose: () => void
}>) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const rows = useMemo(
    () => buildCategoryComparisons(statsA, statsB, categoryMap, type),
    [statsA, statsB, categoryMap, type],
  )
  // Общая шкала по всем категориям: полосы разных карточек сравнимы между собой.
  const scale = rows.reduce((max, row) => Math.max(max, row.a, row.b), 0)
  const title = type === TransactionType.expense ? 'Траты по категориям' : 'Доходы по категориям'

  return (
    <BottomSheet withBackdrop zIndex={110} ariaLabel={title} onClose={onClose} scrollableRef={scrollRef} className="comparison-sheet">
      <div className="comparison-sheet__header">
        <h2 className="comparison-sheet__title">{title}</h2>
      </div>
      <div className="comparison-sheet__scroll" ref={scrollRef} data-scroll="true">
        {rows.length === 0 && <div className="breakdown-sheet__empty">Нет операций за оба периода</div>}
        <div className="comparison-categories">
          {rows.map((row, index) => (
            <CategoryComparisonCard
              key={row.categoryId}
              row={row}
              scale={scale}
              labelA={labelA}
              labelB={labelB}
              positiveWhenHigher={type === TransactionType.income}
              index={index}
            />
          ))}
        </div>
      </div>
    </BottomSheet>
  )
}

/**
 * Лист сравнения двух периодов: выбор годов и диапазона месяцев, средние доходы и траты.
 *
 * @param categories справочник категорий.
 * @param onClose обработчик закрытия листа.
 */
export function ComparisonSheet({ categories, onClose }: Readonly<{
  categories: Category[]
  onClose: () => void
}>) {
  const now = new Date()
  const scrollRef = useRef<HTMLDivElement>(null)
  const [yearA, setYearA] = useState(now.getFullYear() - 1)
  const [yearB, setYearB] = useState(now.getFullYear())
  // Диапазон месяцев общий для обоих периодов: так они всегда одной длины и среднее сравнимо.
  const [months, setMonths] = useState<MonthRange>({ from: 1, to: now.getMonth() + 1 })
  const [statsA, setStatsA] = useState<PeriodStats | null>(null)
  const [statsB, setStatsB] = useState<PeriodStats | null>(null)
  const [loading, setLoading] = useState(true)
  // Тип операций, разбивка по категориям которого открыта поверх сравнения; null — лист закрыт.
  const [categoryType, setCategoryType] = useState<TransactionType | null>(null)
  const categoryMap = useMemo(() => new Map(categories.map(c => [c.id, c])), [categories])

  const maxMonth = lastAvailableMonth(yearA, yearB)
  const monthCount = months.to - months.from + 1

  useEffect(() => {
    setLoading(true)
    Promise.all([
      transactionRepository.findAllByPeriod(yearA, months.from, yearA, months.to),
      transactionRepository.findAllByPeriod(yearB, months.from, yearB, months.to),
    ]).then(([txsA, txsB]) => {
      setStatsA(calcMonthlyAverageStats(txsA, categoryMap, monthCount))
      setStatsB(calcMonthlyAverageStats(txsB, categoryMap, monthCount))
      setLoading(false)
    })
  }, [yearA, yearB, months, monthCount, categoryMap])

  /**
   * Сменить год периода и подрезать диапазон месяцев, если часть месяцев стала будущей.
   *
   * @param setYear сеттер года изменяемого периода.
   * @param year новый год.
   * @param otherYear год второго периода: нужен, чтобы вычислить последний доступный месяц.
   */
  function changeYear(setYear: (year: number) => void, year: number, otherYear: number) {
    setYear(year)
    setMonths(range => clampMonthRange(range, lastAvailableMonth(year, otherYear)))
  }

  return (
    <>
      <BottomSheet withBackdrop zIndex={102} ariaLabel="Сравнение периодов" onClose={onClose} scrollableRef={scrollRef} className="comparison-sheet">
        <div className="comparison-sheet__header">
          <h2 className="comparison-sheet__title">Сравнение периодов</h2>
        </div>
        <div className="comparison-sheet__scroll" ref={scrollRef} data-scroll="true">
          <div className="comparison-periods">
            <div className="comparison-period-card comparison-period-card--row">
              <span className="comparison-period-card__label">Период А</span>
              <YearSelector year={yearA} onChange={year => changeYear(setYearA, year, yearB)} />
            </div>
            <div className="comparison-period-card comparison-period-card--row">
              <span className="comparison-period-card__label">Период Б</span>
              <YearSelector year={yearB} onChange={year => changeYear(setYearB, year, yearA)} />
            </div>
            <div className="comparison-period-card comparison-period-card--row">
              <span className="comparison-period-card__label">Месяцы</span>
              <MonthRangeSelector
                fromMonth={months.from}
                toMonth={months.to}
                sumsYear={yearB}
                maxMonth={maxMonth}
                onChange={(from, to) => setMonths({ from, to })}
              />
            </div>
          </div>
          {loading && (
            <div className="comparison-sheet__loading">
              <Icons.Loader2 size={24} className="breakdown-sheet__spinner" />
            </div>
          )}
          {!loading && statsA && statsB && (
            <div className="comparison-results">
              <ComparisonMetric icon={<Icons.TrendingUp size={16} />} label="Доходы / мес." labelA={String(yearA)} labelB={String(yearB)} a={statsA.income} b={statsB.income} positiveWhenHigher={true} onClick={() => setCategoryType(TransactionType.income)} />
              <ComparisonMetric icon={<Icons.TrendingDown size={16} />} label="Траты / мес." labelA={String(yearA)} labelB={String(yearB)} a={statsA.expense} b={statsB.expense} positiveWhenHigher={false} onClick={() => setCategoryType(TransactionType.expense)} />
            </div>
          )}
        </div>
      </BottomSheet>
      {categoryType !== null && statsA && statsB && (
        <CategoryComparisonSheet
          type={categoryType}
          statsA={statsA}
          statsB={statsB}
          categoryMap={categoryMap}
          labelA={String(yearA)}
          labelB={String(yearB)}
          onClose={() => setCategoryType(null)}
        />
      )}
    </>
  )
}
