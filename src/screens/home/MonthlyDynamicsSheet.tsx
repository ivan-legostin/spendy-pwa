import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { BarChart, Bar, XAxis, LabelList, ReferenceLine } from 'recharts'
import * as Icons from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Transaction } from '../../dao/models/Transaction'
import type { Category } from '../../dao/models/Category'
import { TransactionType } from '../../dao/models/TransactionType'
import * as transactionRepository from '../../dao/service/TransactionDaoService'
import { averageByCategory, buildMonthlyDynamicsSeries, type CategoryMonthAverage, type MonthlyDynamicsPoint } from '../../utils/MonthlyStats'
import { MONTH_NAMES, formatCompactAmount, formatPeriodLabel, formatRubles } from '../../utils/Format'
import BottomSheet from '../../components/BottomSheet'
import './shared.css'
import './MonthlyDynamicsSheet.css'

/**
 * Метрика помесячной динамики, выбираемая переключателем.
 */
type DynamicsMetric = 'income' | 'profit' | 'expense'

/**
 * Цвет дохода и положительной прибыли.
 */
const INCOME_COLOR = '#4ade80'

/**
 * Цвет расхода и отрицательной прибыли.
 */
const EXPENSE_COLOR = '#94a3b8'

/**
 * Порядок и подписи переключателя метрик (как на превью: Доход · Прибыль · Расход).
 */
const DYNAMICS_METRICS: ReadonlyArray<{ metric: DynamicsMetric; label: string }> = [
  { metric: 'income', label: 'Доход' },
  { metric: 'expense', label: 'Расход' },
  { metric: 'profit', label: 'Прибыль' },
]

/**
 * Сколько месяцев должно помещаться на экране одновременно — задаёт ширину столбца от ширины контейнера.
 */
const VISIBLE_MONTHS_COUNT = 12

/**
 * Ширина столбца-месяца до первого измерения контейнера.
 */
const MONTH_COLUMN_WIDTH_FALLBACK = 46

/**
 * Горизонтальные поля области построения BarChart — нужны для расчёта видимых месяцев.
 */
const DYNAMICS_MARGIN_X = 12

/**
 * Цвет столбца для выбранной метрики: доход и положительная прибыль зелёные, остальное нейтральное.
 *
 * @param metric выбранная метрика графика.
 * @param value значение столбца; для прибыли знак задает цвет.
 * @returns цвет столбца.
 */
function dynamicsBarColor(metric: DynamicsMetric, value: number): string {
  if (metric === 'income') return INCOME_COLOR
  if (metric === 'expense') return EXPENSE_COLOR
  return value >= 0 ? INCOME_COLOR : EXPENSE_COLOR
}

/**
 * Подпись оси X: сокращённый месяц, а под январём — год (ориентир при прокрутке по годам).
 *
 * @param x координата тика по горизонтали.
 * @param y координата тика по вертикали.
 * @param index индекс точки ряда.
 * @param series помесячный ряд, из которого берется подпись.
 */
function DynamicsMonthTick({ x, y, index, series }: Readonly<{
  x?: number | string
  y?: number | string
  index?: number
  series: MonthlyDynamicsPoint[]
}>) {
  const point = index != null ? series[index] : undefined
  if (!point || x == null || y == null) return null
  return (
    <g transform={`translate(${x},${y})`}>
      <text x={0} y={0} dy={12} textAnchor="middle" fontSize={11} fill="#8e8e93">
        {MONTH_NAMES[point.month - 1]}
      </text>
      {point.month === 1 && (
        <text x={0} y={0} dy={26} textAnchor="middle" fontSize={10} fill="#5a5a5e">
          {point.year}
        </text>
      )}
    </g>
  )
}

/**
 * Разбивка среднего за месяц по категориям: иконка, сумма, доля и полоса доли.
 * Доля считается от показанного среднего, поэтому строки объясняют именно эту цифру.
 *
 * @param rows средние суммы категорий за месяц.
 * @param total среднее за месяц, от которого считается доля.
 * @param categoryMap категории по идентификатору.
 * @param type тип операций: задает цвет суммы.
 */
function DynamicsCategoryList({ rows, total, categoryMap, type }: Readonly<{
  rows: CategoryMonthAverage[]
  total: number
  categoryMap: Map<string, Category>
  type: TransactionType
}>) {
  return (
    <div className="dynamics-average__list">
      {rows.map(row => {
        const category = categoryMap.get(row.categoryId)
        const Icon = (Icons[category?.icon as keyof typeof Icons] as LucideIcon | undefined) ?? Icons.CreditCard
        const share = total > 0 ? Math.round((row.average / total) * 100) : 0
        const width = total > 0 ? Math.max((row.average / total) * 100, 2) : 0
        return (
          <div key={row.categoryId} className="dynamics-average__row">
            <div className="dynamics-average__row-head">
              <div className="dynamics-average__icon">
                <Icon size={15} />
              </div>
              <span className="dynamics-average__name">{category?.title ?? '—'}</span>
              <span className={`dynamics-average__amount dynamics-average__amount--${type}`}>
                {formatRubles(row.average)}
              </span>
              <span className="dynamics-average__pct">{share === 0 && row.average > 0 ? '<1%' : `${share}%`}</span>
            </div>
            <div className="dynamics-average__track">
              <div className="dynamics-average__fill" style={{ width: `${width}%` }} />
            </div>
          </div>
        )
      })}
    </div>
  )
}

/**
 * Помесячная динамика доходов, расходов и прибыли по всей истории операций.
 * Одна метрика за раз (переключатель), столбцы по месяцам с горизонтальной прокруткой.
 * Под графиком — среднее за видимое окно; для дохода и расхода оно разложено по категориям.
 *
 * @param categories справочник категорий.
 * @param onClose обработчик закрытия листа.
 */
export function MonthlyDynamicsSheet({ categories, onClose }: Readonly<{
  categories: Category[]
  onClose: () => void
}>) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const [metric, setMetric] = useState<DynamicsMetric>('income')
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [series, setSeries] = useState<MonthlyDynamicsPoint[]>([])
  const [loading, setLoading] = useState(true)
  const [containerWidth, setContainerWidth] = useState(0)
  const [visibleRange, setVisibleRange] = useState<{ start: number; end: number } | null>(null)

  const categoryMap = useMemo(() => new Map(categories.map(c => [c.id, c])), [categories])

  useEffect(() => {
    setLoading(true)
    transactionRepository.findAll().then(txs => {
      setTransactions(txs)
      setSeries(buildMonthlyDynamicsSeries(txs, categoryMap))
      setLoading(false)
    })
  }, [categoryMap])

  useLayoutEffect(() => {
    if (scrollRef.current) setContainerWidth(scrollRef.current.clientWidth)
  }, [loading])

  // Ширина столбца подобрана так, чтобы на экране помещалось VISIBLE_MONTHS_COUNT месяцев.
  const monthColumnWidth = containerWidth > 0 ? containerWidth / VISIBLE_MONTHS_COUNT : MONTH_COLUMN_WIDTH_FALLBACK

  // Ширина графика: минимум по ширине контейнера, иначе — по числу месяцев (чтобы включалась прокрутка).
  // Поля добавляются сверх колонок (а не вычитаются из них), чтобы bandWidth совпал с monthColumnWidth —
  // иначе во вьюпорт влезает 12 с хвостиком band'ов и в видимое окно ошибочно попадает 13-й месяц.
  const chartWidth = Math.max(containerWidth, series.length * monthColumnWidth + DYNAMICS_MARGIN_X * 2)

  // Ширина одного столбца внутри области построения BarChart — совпадает с шагом scroll-snap точек.
  const bandWidth = series.length > 0 ? (chartWidth - DYNAMICS_MARGIN_X * 2) / series.length : 0

  /**
   * Определить, какие месяцы сейчас в видимой части графика, по позиции прокрутки.
   */
  const updateVisibleRange = useCallback(() => {
    const el = scrollRef.current
    if (!el || series.length === 0 || bandWidth <= 0) return
    // Число видимых месяцев — жёсткая константа, а не замер пикселей: окно всегда ровно 12 при любой
    // ширине экрана (или меньше, если месяцев меньше 12). Так «13-й» месяц не проскочит из-за округления.
    const count = Math.min(VISIBLE_MONTHS_COUNT, series.length)
    // Из прокрутки берём только левый месяц. scroll-snap всегда останавливает на границе столбца,
    // поэтому round точно попадает в индекс; clamp удерживает окно в пределах данных у правого края.
    const maxStart = series.length - count
    const start = Math.min(maxStart, Math.max(0, Math.round((el.scrollLeft - DYNAMICS_MARGIN_X) / bandWidth)))
    setVisibleRange({ start, end: start + count - 1 })
  }, [series.length, bandWidth])

  // При открытии/смене данных проматываем к последним месяцам и пересчитываем видимое окно.
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollLeft = el.scrollWidth
    updateVisibleRange()
  }, [updateVisibleRange, loading])

  // Сводка считается только по месяцам в видимой части графика — иначе за годы среднее размывается.
  const visible = visibleRange ? series.slice(visibleRange.start, visibleRange.end + 1) : series
  const categoryType = metric === 'income' ? TransactionType.income : TransactionType.expense
  const categoryRows = metric === 'profit'
    ? []
    : averageByCategory(transactions, categoryMap, visible, categoryType)
  const profitTotal = visible.reduce((sum, point) => sum + point.profit, 0)
  const average = metric === 'profit'
    ? (visible.length > 0 ? Math.round(profitTotal / visible.length) : 0)
    : categoryRows.reduce((sum, row) => sum + row.average, 0)
  const averageSign = average < 0 ? '−' : ''
  const rangeLabel = visible.length > 0
    ? formatPeriodLabel(visible[0].year, visible[0].month, visible[visible.length - 1].year, visible[visible.length - 1].month)
    : ''

  // Данные графика: цвет столбца хранится прямо в точке (recharts берёт его из поля fill).
  const chartData = useMemo(
    () => series.map(point => ({ ...point, fill: dynamicsBarColor(metric, point[metric]) })),
    [series, metric],
  )

  const chart = (
    <div
      className="dynamics-chart-scroll"
      ref={scrollRef}
      data-scroll="true"
      onScroll={updateVisibleRange}
      // Касания графика не всплывают до BottomSheet, иначе его drag-to-close рвет горизонтальную прокрутку.
      onTouchStart={e => e.stopPropagation()}
    >
      {/* Невидимые точки привязки: scroll-snap всегда останавливает прокрутку на границе месяца, без половинчатых столбцов. */}
      {bandWidth > 0 && series.map((point, i) => (
        <div
          key={`${point.year}-${point.month}`}
          className="dynamics-chart-snap-point"
          style={{ left: DYNAMICS_MARGIN_X + i * bandWidth, width: bandWidth }}
        />
      ))}
      <BarChart
        width={chartWidth}
        height={240}
        data={chartData}
        margin={{ top: 20, right: DYNAMICS_MARGIN_X, left: DYNAMICS_MARGIN_X, bottom: 8 }}
        barCategoryGap="25%"
      >
        <XAxis
          dataKey={(point: MonthlyDynamicsPoint) => `${point.year}-${point.month}`}
          interval={0}
          height={34}
          tickLine={false}
          axisLine={{ stroke: '#3a3a3c' }}
          tick={<DynamicsMonthTick series={series} />}
        />
        <ReferenceLine y={0} stroke="#3a3a3c" />
        <Bar dataKey={metric} radius={[4, 4, 0, 0]} isAnimationActive={false}>
          <LabelList
            dataKey={metric}
            position="top"
            fontSize={10}
            fill="#8e8e93"
            formatter={value => {
              const n = Number(value)
              return Number.isFinite(n) && n !== 0 ? formatCompactAmount(Math.abs(n)) : ''
            }}
          />
        </Bar>
      </BarChart>
    </div>
  )

  return (
    <BottomSheet withBackdrop zIndex={102} ariaLabel="Динамика по месяцам" onClose={onClose} scrollableRef={bodyRef} className="dynamics-sheet">
      <div className="dynamics-sheet__header">
        <h2 className="dynamics-sheet__title">Динамика по месяцам</h2>
      </div>
      <div className="dynamics-toggle">
        {DYNAMICS_METRICS.map(({ metric: m, label }) => (
          <button
            key={m}
            type="button"
            className={`dynamics-toggle__btn${metric === m ? ' dynamics-toggle__btn--active' : ''}`}
            onClick={() => setMetric(m)}
          >
            {label}
          </button>
        ))}
      </div>
      {loading && (
        <div className="dynamics-sheet__body">
          <div className="comparison-sheet__loading">
            <Icons.Loader2 size={24} className="breakdown-sheet__spinner" />
          </div>
        </div>
      )}
      {!loading && series.length === 0 && (
        <div className="dynamics-sheet__body">
          <div className="breakdown-sheet__empty">Пока нет операций</div>
        </div>
      )}
      {!loading && series.length > 0 && (
        <>
          {chart}
          <div className="dynamics-sheet__body" ref={bodyRef} data-scroll="true">
            <div className="dynamics-average">
              {rangeLabel && <span className="dynamics-average__range">{rangeLabel}</span>}
              <div className="dynamics-average__header">
                <span className="dynamics-average__label">В среднем за месяц</span>
                <span className="dynamics-average__value">{averageSign}{formatRubles(Math.abs(average))}</span>
              </div>
              {metric !== 'profit' && categoryRows.length > 0 && (
                <DynamicsCategoryList rows={categoryRows} total={average} categoryMap={categoryMap} type={categoryType} />
              )}
            </div>
          </div>
        </>
      )}
    </BottomSheet>
  )
}
