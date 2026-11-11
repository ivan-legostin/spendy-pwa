import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react'
import { PieChart, Pie, ResponsiveContainer, BarChart, Bar, XAxis, LabelList, ReferenceLine } from 'recharts'
import * as Icons from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Transaction } from '../dao/models/Transaction'
import type { Category } from '../dao/models/Category'
import { TransactionType } from '../dao/models/TransactionType'
import * as categoryRepository from '../dao/service/CategoryDaoService'
import * as transactionRepository from '../dao/service/TransactionDaoService'
import * as transactionService from '../service/TransactionService'
import { averageByCategory, calcMonthSums, buildMonthlyDynamicsSeries, type CategoryMonthAverage, type MonthlyDynamicsPoint } from '../utils/MonthlyStats'
import CurrentYearDataContext, { useCurrentYearData } from '../context/CurrentYearDataContext'
import { getAppliedChangesVersion, subscribeToAppliedChanges } from '../changelog/AppliedChangesNotifier'
import { exchangeQuietly } from '../changelog/ExchangeScheduler'
import { usePullToRefresh } from '../hooks/usePullToRefresh'
import BottomSheet, { type BottomSheetHandle } from '../components/BottomSheet'
import './HomeScreen.css'

function formatAmount(amount: number, type: TransactionType): string {
  const formatted = amount.toLocaleString('ru-RU')
  return type === TransactionType.expense ? `-${formatted} ₽` : `+${formatted} ₽`
}

/**
 * Компактное представление суммы для тесных мест (ячейка month-picker).
 * Например: 12 345 → «12к», 1 234 567 → «1,2м».
 */
function formatCompactAmount(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace('.', ',')}м`
  if (value >= 10_000) return `${Math.round(value / 1000)}к`
  if (value >= 1_000) return `${(value / 1000).toFixed(1).replace('.', ',')}к`
  return value.toLocaleString('ru-RU')
}

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString('ru-RU', {
    day: 'numeric', month: 'long',
  })
}


/**
 * Элемент с суммой расходов и доходов.
 * @param income сумма доходов.
 * @param spent сумма расходов.
 * @param onExpenseClick обработчик нажатия на плитку трат.
 * @param onIncomeClick обработчик нажатия на плитку доходов.
 */
function SummaryCard({ income, spent, onExpenseClick, onIncomeClick }: Readonly<{
  income: number
  spent: number
  onExpenseClick: () => void
  onIncomeClick: () => void
}>) {
  return (
    <div className="summary-card">
      <button type="button" className="summary-card__tile summary-card__tile--clickable" onClick={onExpenseClick}>
        <span className="summary-card__value">{spent.toLocaleString('ru-RU')} ₽</span>
        <div className="summary-card__footer">
          <span className="summary-card__label">Траты</span>
          <Icons.ChevronRight size={14} className="summary-card__chevron" />
        </div>
      </button>
      <button type="button" className="summary-card__tile summary-card__tile--clickable" onClick={onIncomeClick}>
        <span className="summary-card__value">{income.toLocaleString('ru-RU')} ₽</span>
        <div className="summary-card__footer">
          <span className="summary-card__label">Доходы</span>
          <Icons.ChevronRight size={14} className="summary-card__chevron" />
        </div>
      </button>
    </div>
  )
}

const MONTH_NAMES = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек']

/**
 * Транзакции за указанный год: текущий год берётся из общих данных, остальные годы догружаются.
 */
function useYearTransactions(year: number): Transaction[] {
  const { year: currentYear, transactions: currentYearTransactions } = useCurrentYearData()
  const [otherYearTransactions, setOtherYearTransactions] = useState<Transaction[]>([])

  const isCurrentYear = year === currentYear
  useEffect(() => {
    if (isCurrentYear) return
    let cancelled = false
    transactionRepository.findAllByPeriod(year, 1, year, 12).then(txs => {
      if (!cancelled) setOtherYearTransactions(txs)
    })
    return () => { cancelled = true }
  }, [year, isCurrentYear])

  return isCurrentYear ? currentYearTransactions : otherYearTransactions
}

function MonthPickerSheet({ year, month, type, onClose, onChange }: Readonly<{
  year: number
  month: number
  /** Если задан, в ячейках показываются суммы только этого типа операций; иначе — и доходы, и расходы. */
  type?: TransactionType
  onClose: () => void
  onChange: (year: number, month: number) => void
}>) {
  const now = new Date()
  const [pickerYear, setPickerYear] = useState(year)
  const { categories } = useCurrentYearData()
  const yearTransactions = useYearTransactions(pickerYear)
  const categoryMap = useMemo(() => new Map(categories.map(c => [c.id, c])), [categories])
  const monthSums = useMemo(() => calcMonthSums(yearTransactions, categoryMap, pickerYear), [yearTransactions, categoryMap, pickerYear])

  return (
    <BottomSheet withBackdrop zIndex={120} ariaLabel="Выбор месяца" onClose={onClose} className="month-picker-sheet">
      <div className="month-picker__header">
        <button type="button" className="month-picker__arrow" onClick={() => setPickerYear(y => y - 1)}>‹</button>
        <span className="month-picker__year">{pickerYear}</span>
        <button
          type="button"
          className="month-picker__arrow"
          onClick={() => setPickerYear(y => y + 1)}
          disabled={pickerYear >= now.getFullYear()}
        >›</button>
      </div>
      <div className="month-picker__grid">
        {MONTH_NAMES.map((name, i) => {
          const m = i + 1
          const isSelected = pickerYear === year && m === month
          const isDisabled = pickerYear > now.getFullYear() || (pickerYear === now.getFullYear() && m > now.getMonth() + 1)
          const sums = monthSums.get(m)
          const showIncome = sums && sums.income > 0 && type !== TransactionType.expense
          const showExpense = sums && sums.expense > 0 && type !== TransactionType.income
          return (
            <button
              key={m}
              type="button"
              className={`month-picker__cell${isSelected ? ' month-picker__cell--selected' : ''}`}
              disabled={isDisabled}
              onClick={() => { onChange(pickerYear, m); onClose() }}
            >
              <span className="month-picker__cell-name">{name}</span>
              {(showIncome || showExpense) && (
                <span className="month-picker__cell-sums">
                  {showIncome && (
                      <span className="month-picker__cell-sum month-picker__cell-sum--income">+{formatCompactAmount(sums.income)}</span>
                  )}
                  {showExpense && (
                    <span className="month-picker__cell-sum month-picker__cell-sum--expense">−{formatCompactAmount(sums.expense)}</span>
                  )}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </BottomSheet>
  )
}

function MonthSelector({ year, month, type, onChange }: Readonly<{
  year: number
  month: number
  /** Тип операций, суммы которых показывать в пикере. Если не задан — показываются и доходы, и расходы. */
  type?: TransactionType
  onChange: (year: number, month: number) => void
}>) {
  const [open, setOpen] = useState(false)
  const label = new Date(year, month - 1, 1).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })

  return (
    <>
      <button type="button" className="month-selector" onClick={() => setOpen(true)}>
        <span className="month-selector__label">{label}</span>
        <Icons.ChevronDown size={14} className="month-selector__chevron" />
      </button>
      {open && (
        <MonthPickerSheet
          year={year}
          month={month}
          type={type}
          onClose={() => setOpen(false)}
          onChange={onChange}
        />
      )}
    </>
  )
}

/**
 * Выбор диапазона месяцев: первый тап задаёт один край диапазона, второй — противоположный.
 * Порядок тапов не важен, поэтому нарушить условие «начало ≤ конец» невозможно.
 */
function MonthRangePickerSheet({ fromMonth, toMonth, sumsYear, maxMonth, onClose, onChange }: Readonly<{
  fromMonth: number
  toMonth: number
  /** Год, суммы которого показываются в ячейках. */
  sumsYear: number
  /** Последний доступный месяц: для текущего года — текущий месяц, иначе декабрь. */
  maxMonth: number
  onClose: () => void
  onChange: (fromMonth: number, toMonth: number) => void
}>) {
  const [anchorMonth, setAnchorMonth] = useState<number | null>(null)
  const { categories } = useCurrentYearData()
  const yearTransactions = useYearTransactions(sumsYear)
  const categoryMap = useMemo(() => new Map(categories.map(c => [c.id, c])), [categories])
  const monthSums = useMemo(() => calcMonthSums(yearTransactions, categoryMap, sumsYear), [yearTransactions, categoryMap, sumsYear])

  // Пока выбран только первый край, подсвечиваем его одного — иначе показываем сохранённый диапазон.
  const highlightFrom = anchorMonth ?? fromMonth
  const highlightTo = anchorMonth ?? toMonth

  function handleMonthClick(month: number) {
    if (anchorMonth === null) {
      setAnchorMonth(month)
      return
    }
    onChange(Math.min(anchorMonth, month), Math.max(anchorMonth, month))
    onClose()
  }

  return (
    <BottomSheet withBackdrop zIndex={120} ariaLabel="Выбор диапазона месяцев" onClose={onClose} className="month-picker-sheet">
      <div className="month-picker__header">
        <span className="month-picker__year">
          {anchorMonth === null ? `Суммы за ${sumsYear}` : 'Выберите второй месяц'}
        </span>
      </div>
      <div className="month-picker__grid">
        {MONTH_NAMES.map((name, i) => {
          const m = i + 1
          const isEdge = m === highlightFrom || m === highlightTo
          const isInside = m > highlightFrom && m < highlightTo
          const sums = monthSums.get(m)
          let rangeClass = ''
          if (isEdge) rangeClass = ' month-picker__cell--selected'
          else if (isInside) rangeClass = ' month-picker__cell--in-range'
          return (
            <button
              key={m}
              type="button"
              className={`month-picker__cell${rangeClass}`}
              disabled={m > maxMonth}
              onClick={() => handleMonthClick(m)}
            >
              <span className="month-picker__cell-name">{name}</span>
              {sums && (sums.income > 0 || sums.expense > 0) && (
                <span className="month-picker__cell-sums">
                  {sums.income > 0 && (
                    <span className="month-picker__cell-sum month-picker__cell-sum--income">+{formatCompactAmount(sums.income)}</span>
                  )}
                  {sums.expense > 0 && (
                    <span className="month-picker__cell-sum month-picker__cell-sum--expense">−{formatCompactAmount(sums.expense)}</span>
                  )}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </BottomSheet>
  )
}

/** Короткая подпись диапазона месяцев, например «Янв — Авг». */
function formatMonthRangeLabel(fromMonth: number, toMonth: number): string {
  if (fromMonth === toMonth) return MONTH_NAMES[fromMonth - 1]
  return `${MONTH_NAMES[fromMonth - 1]} — ${MONTH_NAMES[toMonth - 1]}`
}

function MonthRangeSelector({ fromMonth, toMonth, sumsYear, maxMonth, onChange }: Readonly<{
  fromMonth: number
  toMonth: number
  sumsYear: number
  maxMonth: number
  onChange: (fromMonth: number, toMonth: number) => void
}>) {
  const [open, setOpen] = useState(false)
  const label = formatMonthRangeLabel(fromMonth, toMonth)

  return (
    <>
      <button type="button" className="month-selector" onClick={() => setOpen(true)}>
        <span className="month-selector__label">{label}</span>
        <Icons.ChevronDown size={14} className="month-selector__chevron" />
      </button>
      {open && (
        <MonthRangePickerSheet
          fromMonth={fromMonth}
          toMonth={toMonth}
          sumsYear={sumsYear}
          maxMonth={maxMonth}
          onClose={() => setOpen(false)}
          onChange={onChange}
        />
      )}
    </>
  )
}

/**
 * Элемент транзакции в списке операций.
 *
 * @param transaction модель транзакции из БД.
 * @param category модель категории из БД.
 * @param onClick обработчик нажатия на элемент.
 */
function TransactionItem({ transaction, category, onClick }: Readonly<{
  transaction: Transaction
  category: Category | undefined
  onClick?: () => void
}>) {
  const Icon = (Icons[category?.icon as keyof typeof Icons] as LucideIcon | undefined) ?? Icons.CreditCard
  const type = category?.type ?? TransactionType.expense

  return (
    <button
      type="button"
      className={`transaction-item${onClick ? ' transaction-item--clickable' : ''}`}
      onClick={onClick}
    >
      <div className="transaction-item__icon">
        <Icon size={24}/>
      </div>
      <div className="transaction-item__info">
        <span className="transaction-item__title">{category?.title ?? '—'}</span>
        <span className="transaction-item__category">{transaction.note}</span>
      </div>
      <div className="transaction-item__right">
        <span className={`transaction-item__amount transaction-item__amount--${type}`}>{formatAmount(transaction.amount, type)}</span>
      </div>
    </button>
  )
}

function EditTransactionSheet({ transaction, categories, onClose, onSave }: Readonly<{
  transaction: Transaction
  categories: Category[]
  onClose: () => void
  onSave: (tx: Transaction) => void
}>) {
  const sheetRef = useRef<BottomSheetHandle>(null)
  const [amount, setAmount] = useState(String(transaction.amount))
  const [date, setDate] = useState(new Date(transaction.date).toLocaleDateString('en-CA'))
  const [categoryId, setCategoryId] = useState(transaction.categoryId)
  const [note, setNote] = useState(transaction.note)

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const updated: Transaction = { ...transaction, amount: Number(amount), date: new Date(date + 'T00:00:00.000Z').getTime(), categoryId, note }
    await transactionService.save(updated)
    onSave(updated)
  }

  return (
    <>
      <div aria-hidden="true" className="tx-sheet-overlay tx-sheet-overlay--top" onClick={() => sheetRef.current?.close()} />
      <BottomSheet ref={sheetRef} withBackdrop zIndex={104} ariaLabel="Редактировать операцию" onClose={onClose} className="edit-tx-sheet">
      <form className="edit-tx-sheet__form" onSubmit={handleSubmit}>
        <h2 className="edit-tx-sheet__title">Редактировать</h2>
        <div className="edit-tx-sheet__field">
          <label className="edit-tx-sheet__label" htmlFor="edit-amount">Сумма</label>
          <input
            id="edit-amount"
            className="edit-tx-sheet__input"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            value={amount}
            onChange={e => setAmount(e.target.value)}
            required
          />
        </div>
        <div className="edit-tx-sheet__field">
          <label className="edit-tx-sheet__label" htmlFor="edit-date">Дата</label>
          <input
            id="edit-date"
            className="edit-tx-sheet__input"
            type="date"
            value={date}
            onChange={e => setDate(e.target.value)}
            required
          />
        </div>
        <div className="edit-tx-sheet__field">
          <label className="edit-tx-sheet__label" htmlFor="edit-category">Категория</label>
          <select
            id="edit-category"
            className="edit-tx-sheet__input"
            value={categoryId}
            onChange={e => setCategoryId(e.target.value)}
          >
            {categories.map(cat => (
              <option key={cat.id} value={cat.id}>{cat.title}</option>
            ))}
          </select>
        </div>
        <div className="edit-tx-sheet__field">
          <label className="edit-tx-sheet__label" htmlFor="edit-note">Заметка</label>
          <input
            id="edit-note"
            className="edit-tx-sheet__input"
            type="text"
            value={note}
            onChange={e => setNote(e.target.value)}
          />
        </div>
        <div className="edit-tx-sheet__footer">
          <button type="button" className="edit-tx-sheet__btn edit-tx-sheet__btn--cancel" onClick={onClose}>
            Отмена
          </button>
          <button type="submit" className="edit-tx-sheet__btn edit-tx-sheet__btn--save">
            Сохранить
          </button>
        </div>
      </form>
      </BottomSheet>
    </>
  )
}

function TransactionDetailSheet({ transaction, category, categories, onClose, onDeleted, onUpdated }: Readonly<{
  transaction: Transaction
  category: Category | undefined
  categories: Category[]
  onClose: () => void
  onDeleted: (id: string) => void
  onUpdated: (tx: Transaction) => void
}>) {
  const [isEditing, setIsEditing] = useState(false)

  const Icon = (Icons[category?.icon as keyof typeof Icons] as LucideIcon | undefined) ?? Icons.CreditCard
  const type = category?.type ?? TransactionType.expense

  const handleDelete = async () => {
    await transactionService.deleteById(transaction.id)
    onDeleted(transaction.id)
    onClose()
  }

  return (
    <>
      <BottomSheet withBackdrop zIndex={102} ariaLabel="Детали операции" onClose={onClose} className="tx-detail-sheet">
        <div className="tx-detail-sheet__content">
          <div className="tx-detail-sheet__header">
            <div className="transaction-item__icon">
              <Icon size={24} />
            </div>
            <div className="tx-detail-sheet__header-info">
              <span className="tx-detail-sheet__category">{category?.title ?? '—'}</span>
              {transaction.note && (
                <span className="tx-detail-sheet__note">{transaction.note}</span>
              )}
            </div>
            <span className={`tx-detail-sheet__amount tx-detail-sheet__amount--${type}`}>
              {formatAmount(transaction.amount, type)}
            </span>
          </div>
          <div className="tx-detail-sheet__actions">
            <button className="tx-detail-sheet__btn tx-detail-sheet__btn--edit" onClick={() => setIsEditing(true)}>
              Редактировать
            </button>
            <button className="tx-detail-sheet__btn tx-detail-sheet__btn--delete" onClick={handleDelete}>
              Удалить
            </button>
          </div>
        </div>
      </BottomSheet>
      {isEditing && (
        <EditTransactionSheet
          transaction={transaction}
          categories={categories}
          onClose={() => setIsEditing(false)}
          onSave={(updated) => {
            onUpdated(updated)
            onClose()
          }}
        />
      )}
    </>
  )
}


function CategoryBreakdownSheet({ type, categories, onClose, onDeleted, onUpdated }: Readonly<{
  type: TransactionType
  categories: Category[]
  onClose: () => void
  onDeleted: (id: string) => void
  onUpdated: (tx: Transaction) => void
}>) {
  const now = new Date()
  const [selectedYear, setSelectedYear] = useState(now.getFullYear())
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1)
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null)
  const [activeCategory, setActiveCategory] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const categoryRefs = useRef(new Map<string, HTMLDivElement>())

  const categoryMap = new Map(categories.map(c => [c.id, c]))

  useEffect(() => {
    setLoading(true)
    transactionRepository.findAllByMonth(selectedYear, selectedMonth).then(txs => {
      setTransactions(txs)
      setLoading(false)
    })
  }, [selectedYear, selectedMonth])

  const filtered = transactions.filter(tx => categoryMap.get(tx.categoryId)?.type === type)

  const grouped = new Map<string, { category: Category | undefined; txs: Transaction[] }>()
  for (const tx of filtered) {
    if (!grouped.has(tx.categoryId)) {
      grouped.set(tx.categoryId, { category: categoryMap.get(tx.categoryId), txs: [] })
    }
    grouped.get(tx.categoryId)!.txs.push(tx)
  }

  const groupedEntries = [...grouped.entries()]
    .sort((a, b) =>
      b[1].txs.reduce((s, t) => s + t.amount, 0) - a[1].txs.reduce((s, t) => s + t.amount, 0)
    )

  const total = filtered.reduce((s, t) => s + t.amount, 0)

  const chartData = groupedEntries.map(([catId, { category, txs }]) => ({
    name: category?.title ?? '—',
    value: txs.reduce((s, t) => s + t.amount, 0),
    categoryId: catId,
    fill: category?.colorHex ?? '#2D7FF9',
  }))

  const scrollToCategory = (categoryId: string) => {
    categoryRefs.current.get(categoryId)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    setActiveCategory(categoryId)
    setTimeout(() => setActiveCategory(id => id === categoryId ? null : id), 1500)
  }

  const title = type === TransactionType.expense ? 'Траты' : 'Доходы'

  const categoriesSection = (
    <div className="breakdown-sheet__categories">
      {groupedEntries.map(([catId, { category, txs }]) => {
        const catTotal = txs.reduce((s, t) => s + t.amount, 0)
        const Icon = (Icons[category?.icon as keyof typeof Icons] as LucideIcon | undefined) ?? Icons.CreditCard
        return (
          <div
            key={catId}
            className={`breakdown-cat${activeCategory === catId ? ' breakdown-cat--active' : ''}`}
            ref={el => { if (el) categoryRefs.current.set(catId, el); else categoryRefs.current.delete(catId) }}
          >
            <div className="breakdown-cat__header">
              <div className="breakdown-cat__icon">
                <Icon size={18} />
              </div>
              <span className="breakdown-cat__name">{category?.title ?? '—'}</span>
              <span className={`breakdown-cat__total breakdown-cat__total--${type}`}>
                {formatAmount(catTotal, type)}
              </span>
            </div>
            {[...txs].sort((a, b) => b.date - a.date).map(tx => (
              <button
                key={tx.id}
                type="button"
                className="breakdown-tx-item"
                onClick={() => setSelectedTx(tx)}
              >
                <div className="breakdown-tx-item__left">
                  <span className="breakdown-tx-item__date">{formatDate(tx.date)}</span>
                  {tx.note && <span className="breakdown-tx-item__note">{tx.note}</span>}
                </div>
                <span className={`breakdown-tx-item__amount breakdown-tx-item__amount--${type}`}>
                  {formatAmount(tx.amount, type)}
                </span>
              </button>
            ))}
          </div>
        )
      })}
    </div>
  )

  const renderContent = () => {
    if (loading) {
      return (
        <div className="breakdown-sheet__loading">
          <Icons.Loader2 size={24} className="breakdown-sheet__spinner" />
        </div>
      )
    }
    if (chartData.length === 0) {
      return <div className="breakdown-sheet__empty">Нет операций за этот период</div>
    }
    return (
      <>
        <div className="breakdown-sheet__chart">
          <div className="breakdown-sheet__donut-wrap">
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie
                  data={chartData}
                  dataKey="value"
                  innerRadius={70}
                  outerRadius={100}
                  paddingAngle={2}
                  startAngle={90}
                  endAngle={-270}
                  onClick={(_, index) => scrollToCategory(chartData[index].categoryId)}
                  cursor="pointer"
                  strokeWidth={0}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="breakdown-sheet__donut-center" aria-hidden="true">
              <span className="breakdown-sheet__donut-total">{total.toLocaleString('ru-RU')} ₽</span>
              <span className="breakdown-sheet__donut-label">{title.toLowerCase()}</span>
            </div>
          </div>
          <div className="breakdown-sheet__legend">
            {chartData.map(entry => (
              <button
                key={entry.categoryId}
                type="button"
                className="breakdown-sheet__legend-item"
                onClick={() => scrollToCategory(entry.categoryId)}
              >
                <span className="breakdown-sheet__legend-dot" style={{ background: entry.fill }} />
                <span className="breakdown-sheet__legend-name">{entry.name}</span>
                <span className="breakdown-sheet__legend-pct">
                  {total > 0 ? Math.round((entry.value / total) * 100) : 0}%
                </span>
              </button>
            ))}
          </div>
        </div>
        {categoriesSection}
      </>
    )
  }

  return (
    <>
      <BottomSheet withBackdrop ariaLabel={title} onClose={onClose} scrollableRef={listRef} className="breakdown-sheet">
        <div className="breakdown-sheet__header">
          <h2 className="breakdown-sheet__title">{title}</h2>
          <MonthSelector
            year={selectedYear}
            month={selectedMonth}
            type={type}
            onChange={(y, m) => { setSelectedYear(y); setSelectedMonth(m) }}
          />
        </div>
        <div className="breakdown-sheet__scroll" ref={listRef} data-scroll="true">
          {renderContent()}
        </div>
      </BottomSheet>
      {selectedTx && (
        <TransactionDetailSheet
          transaction={selectedTx}
          category={categoryMap.get(selectedTx.categoryId)}
          categories={categories}
          onClose={() => setSelectedTx(null)}
          onDeleted={id => {
            setTransactions(prev => prev.filter(tx => tx.id !== id))
            setSelectedTx(null)
            onDeleted(id)
          }}
          onUpdated={tx => {
            setTransactions(prev => prev.map(t => t.id === tx.id ? tx : t))
            setSelectedTx(null)
            onUpdated(tx)
          }}
        />
      )}
    </>
  )
}

interface PeriodStats {
  income: number
  expense: number
  /** Суммы операций по категориям: идентификатор категории → сумма. */
  byCategory: Map<string, number>
}

interface MonthRange {
  from: number
  to: number
}

/**
 * Последний месяц, доступный для выбора при сравнении двух лет: будущие месяцы выбирать нельзя,
 * поэтому ограничение диктует более поздний из сравниваемых годов.
 */
function lastAvailableMonth(yearA: number, yearB: number): number {
  const now = new Date()
  return Math.max(yearA, yearB) === now.getFullYear() ? now.getMonth() + 1 : 12
}

function clampMonthRange(range: MonthRange, maxMonth: number): MonthRange {
  if (range.to <= maxMonth) return range
  return { from: Math.min(range.from, maxMonth), to: maxMonth }
}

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

function formatPeriodLabel(fromYear: number, fromMonth: number, toYear: number, toMonth: number): string {
  const from = new Date(fromYear, fromMonth - 1, 1).toLocaleDateString('ru-RU', { month: 'short', year: 'numeric' })
  if (fromYear === toYear && fromMonth === toMonth) return from
  const to = new Date(toYear, toMonth - 1, 1).toLocaleDateString('ru-RU', { month: 'short', year: 'numeric' })
  return `${from} — ${to}`
}

function formatDelta(a: number, b: number): string {
  const delta = b - a
  if (delta === 0) return '—'
  const sign = delta > 0 ? '+' : '−'
  const abs = Math.abs(delta).toLocaleString('ru-RU')
  if (a === 0) return `${sign}${abs} ₽`
  const pct = Math.round(Math.abs(delta / a) * 100)
  return `${sign}${abs} ₽ / ${sign}${pct}%`
}

/**
 * Как окрашивать изменение: «pos» — изменение в желаемую сторону, «neg» — в нежелательную,
 * null — изменения нет.
 *
 * @param delta разница «период Б минус период А».
 * @param positiveWhenHigher желаемым считается рост показателя (доходы), а не снижение (траты).
 */
function deltaSign(delta: number, positiveWhenHigher: boolean): 'pos' | 'neg' | null {
  if (delta === 0) return null
  return delta > 0 === positiveWhenHigher ? 'pos' : 'neg'
}

/**
 * Изменение в процентах от периода А со знаком, например «+18%».
 * Возвращает null, если в периоде А сумма нулевая: считать проценты не от чего.
 */
function formatDeltaPercent(a: number, b: number): string | null {
  if (a === 0) return null
  const delta = b - a
  const sign = delta > 0 ? '+' : '−'
  return `${sign}${Math.round(Math.abs(delta / a) * 100)}%`
}

function formatRubles(value: number): string {
  return `${value.toLocaleString('ru-RU')} ₽`
}

/**
 * Карточка одной метрики сравнения. Нажатие раскрывает разбивку этой метрики по категориям.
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

/** Сравнение одной категории: средние за месяц суммы в обоих периодах. */
interface CategoryComparison {
  categoryId: string
  /** Категория из справочника; undefined, если её уже удалили, а операции остались. */
  category: Category | undefined
  a: number
  b: number
}

/**
 * Собрать сравнение по категориям выбранного типа.
 *
 * Берётся объединение категорий обоих периодов, чтобы были видны и появившиеся, и исчезнувшие.
 * Порядок — от наибольшего изменения к наименьшему: сверху то, что сильнее всего развело периоды.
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

function CategoryComparisonCard({ row, scale, labelA, labelB, positiveWhenHigher, index }: Readonly<{
  row: CategoryComparison
  scale: number
  labelA: string
  labelB: string
  positiveWhenHigher: boolean
  /** Позиция в списке: задаёт каскад анимации полос. */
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
 * @param periodLabel диапазон месяцев, за который считались средние.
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

function AnalyticsBlockCard({ icon, title, subtitle, onClick }: Readonly<{
  icon: ReactNode
  title: string
  subtitle: string
  onClick: () => void
}>) {
  return (
    <button type="button" className="analytics-block" onClick={onClick}>
      <div className="analytics-block__icon">{icon}</div>
      <div className="analytics-block__info">
        <span className="analytics-block__title">{title}</span>
        <span className="analytics-block__subtitle">{subtitle}</span>
      </div>
      <Icons.ChevronRight size={18} className="analytics-block__chevron" />
    </button>
  )
}

function ComparisonSheet({ categories, onClose }: Readonly<{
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

  // Переход на текущий год может сделать часть выбранных месяцев будущими — подрезаем диапазон.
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

function YearSelector({ year, onChange }: Readonly<{ year: number; onChange: (year: number) => void }>) {
  const maxYear = new Date().getFullYear()
  return (
    <div className="year-selector">
      <button type="button" className="year-selector__arrow" onClick={() => onChange(year - 1)}>‹</button>
      <span className="year-selector__label">{year}</span>
      <button type="button" className="year-selector__arrow" disabled={year >= maxYear} onClick={() => onChange(year + 1)}>›</button>
    </div>
  )
}

function TopTransactionsSheet({ categories, onClose }: Readonly<{
  categories: Category[]
  onClose: () => void
}>) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [year, setYear] = useState(new Date().getFullYear())
  const [allExpenses, setAllExpenses] = useState<Transaction[]>([])
  const [excludedCategories, setExcludedCategories] = useState<Set<string>>(new Set())
  const [filterOpen, setFilterOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null)
  const categoryMap = useMemo(() => new Map(categories.map(c => [c.id, c])), [categories])

  useEffect(() => {
    setLoading(true)
    setExcludedCategories(new Set())
    transactionRepository.findAllByPeriod(year, 1, year, 12).then(txs => {
      setAllExpenses(txs.filter(tx => categoryMap.get(tx.categoryId)?.type === TransactionType.expense))
      setLoading(false)
    })
  }, [year, categoryMap])

  const availableCategories = useMemo(() => {
    const seen = new Set<string>()
    const result: Category[] = []
    for (const tx of allExpenses) {
      if (!seen.has(tx.categoryId)) {
        seen.add(tx.categoryId)
        const cat = categoryMap.get(tx.categoryId)
        if (cat) result.push(cat)
      }
    }
    return result
  }, [allExpenses, categoryMap])

  const topTransactions = useMemo(() =>
    allExpenses
      .filter(tx => !excludedCategories.has(tx.categoryId))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 10),
    [allExpenses, excludedCategories]
  )

  const toggleCategory = (id: string) =>
    setExcludedCategories(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })

  const renderContent = () => {
    if (loading) {
      return (
        <div className="comparison-sheet__loading">
          <Icons.Loader2 size={24} className="breakdown-sheet__spinner" />
        </div>
      )
    }
    if (allExpenses.length === 0) {
      return <div className="breakdown-sheet__empty">Нет операций за этот период</div>
    }
    if (topTransactions.length === 0) {
      return <div className="breakdown-sheet__empty">Все категории скрыты фильтром</div>
    }
    return (
      <div className="top-tx-list" ref={scrollRef} data-scroll="true">
        {topTransactions.map((tx, i) => {
          const category = categoryMap.get(tx.categoryId)
          const Icon = (Icons[category?.icon as keyof typeof Icons] as LucideIcon | undefined) ?? Icons.CreditCard
          const type = category?.type ?? TransactionType.expense
          return (
            <button key={tx.id} type="button" className="top-tx-item" onClick={() => setSelectedTx(tx)}>
              <span className="top-tx-item__rank">#{i + 1}</span>
              <div className="top-tx-item__icon">
                <Icon size={20} />
              </div>
              <div className="top-tx-item__info">
                <span className="top-tx-item__category">{category?.title ?? '—'}</span>
                {tx.note && <span className="top-tx-item__note">{tx.note}</span>}
              </div>
              <div className="top-tx-item__right">
                <span className={`top-tx-item__amount top-tx-item__amount--${type}`}>
                  {formatAmount(tx.amount, type)}
                </span>
                <span className="top-tx-item__date">{formatDate(tx.date)}</span>
              </div>
            </button>
          )
        })}
      </div>
    )
  }

  return (
    <>
      <BottomSheet withBackdrop zIndex={102} ariaLabel="Топ 10 трат" onClose={onClose} scrollableRef={scrollRef} className="top-tx-sheet">
        <div className="top-tx-sheet__header">
          <h2 className="top-tx-sheet__title">Топ 10 трат</h2>
          <div className="top-tx-sheet__controls">
            <YearSelector year={year} onChange={setYear} />
            <div className="top-tx-filter-wrap">
              {availableCategories.length > 0 && (
                <button
                  type="button"
                  className={`top-tx-filter-btn${excludedCategories.size > 0 ? ' top-tx-filter-btn--active' : ''}`}
                  onClick={() => setFilterOpen(o => !o)}
                >
                  <Icons.SlidersHorizontal size={15} />
                  {excludedCategories.size > 0 && (
                    <span className="top-tx-filter-badge">
                      {availableCategories.length - excludedCategories.size}/{availableCategories.length}
                    </span>
                  )}
                </button>
              )}
              {filterOpen && (
                <>
                  <div aria-hidden="true" className="top-tx-dropdown-overlay" onClick={() => setFilterOpen(false)} />
                  <div className="top-tx-dropdown">
                    {availableCategories.map(cat => {
                      const Icon = (Icons[cat.icon as keyof typeof Icons] as LucideIcon | undefined) ?? Icons.CreditCard
                      const isActive = !excludedCategories.has(cat.id)
                      return (
                        <button key={cat.id} type="button" className="top-tx-dropdown-item" onClick={() => toggleCategory(cat.id)}>
                          <Icon size={15} />
                          <span className="top-tx-dropdown-item__name">{cat.title}</span>
                          {isActive && <Icons.Check size={15} className="top-tx-dropdown-item__check" />}
                        </button>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
        {renderContent()}
      </BottomSheet>
      {selectedTx && (
        <TransactionDetailSheet
          transaction={selectedTx}
          category={categoryMap.get(selectedTx.categoryId)}
          categories={categories}
          onClose={() => setSelectedTx(null)}
          onDeleted={id => {
            setAllExpenses(prev => prev.filter(tx => tx.id !== id))
            setSelectedTx(null)
          }}
          onUpdated={tx => {
            setAllExpenses(prev => prev.map(t => t.id === tx.id ? tx : t))
            setSelectedTx(null)
          }}
        />
      )}
    </>
  )
}

/** Метрика помесячной динамики, выбираемая переключателем. */
type DynamicsMetric = 'income' | 'profit' | 'expense'

const INCOME_COLOR = '#4ade80'
const EXPENSE_COLOR = '#94a3b8'

/** Порядок и подписи переключателя метрик (как на превью: Доход · Прибыль · Расход). */
const DYNAMICS_METRICS: ReadonlyArray<{ metric: DynamicsMetric; label: string }> = [
  { metric: 'income', label: 'Доход' },
  { metric: 'expense', label: 'Расход' },
  { metric: 'profit', label: 'Прибыль' },
]

/** Сколько месяцев должно помещаться на экране одновременно — задаёт ширину столбца от ширины контейнера. */
const VISIBLE_MONTHS_COUNT = 12

/** Ширина столбца-месяца до первого измерения контейнера. */
const MONTH_COLUMN_WIDTH_FALLBACK = 46

/** Горизонтальные поля области построения BarChart — нужны для расчёта видимых месяцев. */
const DYNAMICS_MARGIN_X = 12

/** Цвет столбца для выбранной метрики: доход и положительная прибыль зелёные, остальное нейтральное. */
function dynamicsBarColor(metric: DynamicsMetric, value: number): string {
  if (metric === 'income') return INCOME_COLOR
  if (metric === 'expense') return EXPENSE_COLOR
  return value >= 0 ? INCOME_COLOR : EXPENSE_COLOR
}

/**
 * Подпись оси X: сокращённый месяц, а под январём — год (ориентир при прокрутке по годам).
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
 */
function MonthlyDynamicsSheet({ categories, onClose }: Readonly<{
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

  // Определить, какие месяцы сейчас в видимой части графика, по позиции прокрутки.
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

function AnalyticsSheet({ categories, onClose }: Readonly<{ categories: Category[]; onClose: () => void }>) {
  const [comparisonOpen, setComparisonOpen] = useState(false)
  const [topTransactionsOpen, setTopTransactionsOpen] = useState(false)
  const [dynamicsOpen, setDynamicsOpen] = useState(false)
  return (
    <>
      <BottomSheet withBackdrop ariaLabel="Аналитика" onClose={onClose} className="analytics-sheet">
        <h2 className="analytics-sheet__title">Аналитика</h2>
        <AnalyticsBlockCard
          icon={<Icons.ArrowLeftRight size={20} />}
          title="Сравнение периодов"
          subtitle="Сравните доходы и расходы за два периода"
          onClick={() => setComparisonOpen(true)}
        />
        <AnalyticsBlockCard
          icon={<Icons.Trophy size={20} />}
          title="Топ трат"
          subtitle="Самые крупные расходы за год"
          onClick={() => setTopTransactionsOpen(true)}
        />
        <AnalyticsBlockCard
          icon={<Icons.LineChart size={20} />}
          title="Динамика по месяцам"
          subtitle="Доходы, расходы и прибыль во времени"
          onClick={() => setDynamicsOpen(true)}
        />
      </BottomSheet>
      {comparisonOpen && (
        <ComparisonSheet categories={categories} onClose={() => setComparisonOpen(false)} />
      )}
      {topTransactionsOpen && (
        <TopTransactionsSheet categories={categories} onClose={() => setTopTransactionsOpen(false)} />
      )}
      {dynamicsOpen && (
        <MonthlyDynamicsSheet categories={categories} onClose={() => setDynamicsOpen(false)} />
      )}
    </>
  )
}

/**
 * Главный экран приложения.
 */
export default function HomeScreen() {
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null)
  const [openSheet, setOpenSheet] = useState<TransactionType | null>(null)
  const [analyticsOpen, setAnalyticsOpen] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [scrollTopState, setScrollTopState] = useState<'hidden' | 'visible' | 'hiding'>('hidden')

  const handleScroll = () => {
    const scrolled = (scrollRef.current?.scrollTop ?? 0) > 300
    setScrollTopState(prev => {
      if (scrolled && prev === 'hidden') return 'visible'
      if (!scrolled && prev === 'visible') return 'hiding'
      return prev
    })
  }

  useEffect(() => {
    if (scrollTopState !== 'hiding') return
    const t = setTimeout(() => setScrollTopState('hidden'), 200)
    return () => clearTimeout(t)
  }, [scrollTopState])

  const now = new Date()
  const currentYear = now.getFullYear()
  const currentMonth = now.getMonth() + 1

  // Список показывает два месяца, поэтому в январе догружаем ещё и декабрь прошлого года.
  const loadFromYear = currentMonth === 1 ? currentYear - 1 : currentYear
  const loadFromMonth = currentMonth === 1 ? 12 : 1

  // Обмен может пройти в фоне, пока экран открыт: тогда счётчик меняется и данные перечитываются.
  const appliedChangesVersion = useSyncExternalStore(subscribeToAppliedChanges, getAppliedChangesVersion)

  const pullToRefresh = usePullToRefresh(scrollRef, exchangeQuietly)
  const pullIconClassName = [
    'home__pull-icon',
    pullToRefresh.isReadyToRefresh ? 'home__pull-icon--ready' : '',
    pullToRefresh.isRefreshing ? 'home__pull-icon--spinning' : '',
  ].filter(Boolean).join(' ')

  useEffect(() => {
    Promise.all([
      transactionRepository.findAllByPeriod(loadFromYear, loadFromMonth, currentYear, 12),
      categoryRepository.findAll(),
    ]).then(([txs, cats]) => {
      setTransactions(txs)
      setCategories(cats)
    })
  }, [currentYear, loadFromYear, loadFromMonth, appliedChangesVersion])

  const categoryMap = new Map(categories.map(c => [c.id, c]))

  // Summary считается за текущий месяц, а список показывает скользящее окно из двух
  // месяцев — текущего и прошлого, — чтобы в первые дни нового месяца он не был пустым.
  // Date.UTC сам переносит месяц через границу года: (2026, -1) → декабрь 2025.
  const currentMonthStart = Date.UTC(currentYear, currentMonth - 1, 1)
  const previousMonthStart = Date.UTC(currentYear, currentMonth - 2, 1)
  const nextMonthStart = Date.UTC(currentYear, currentMonth, 1)

  const monthTransactions = transactions.filter(tx => tx.date >= currentMonthStart && tx.date < nextMonthStart)
  const listTransactions = transactions.filter(tx => tx.date >= previousMonthStart && tx.date < nextMonthStart)

  const yearData = useMemo(
    () => ({ year: currentYear, transactions, categories }),
    [currentYear, transactions, categories],
  )

  const totalIncome = monthTransactions
    .filter(tx => categoryMap.get(tx.categoryId)?.type === TransactionType.income)
    .reduce((sum, tx) => sum + tx.amount, 0)

  const totalSpent = monthTransactions
    .filter(tx => categoryMap.get(tx.categoryId)?.type === TransactionType.expense)
    .reduce((sum, tx) => sum + tx.amount, 0)

  const sorted = [...listTransactions].sort((a, b) => b.date - a.date)

  const todayKey = new Date().toLocaleDateString('en-CA')
  const yesterdayKey = new Date(Date.now() - 86_400_000).toLocaleDateString('en-CA')

  const grouped = new Map<string, Transaction[]>()
  for (const tx of sorted) {
    const key = new Date(tx.date).toLocaleDateString('en-CA')
    if (!grouped.has(key)) grouped.set(key, [])
    grouped.get(key)!.push(tx)
  }

  const formatDayTotal = (txs: Transaction[]) => {
    const net = txs.reduce((sum, tx) => {
      const type = categoryMap.get(tx.categoryId)?.type ?? TransactionType.expense
      return type === TransactionType.income ? sum + tx.amount : sum - tx.amount
    }, 0)
    const sign = net >= 0 ? '+' : '−'
    return `${sign}${Math.abs(net).toLocaleString('ru-RU')} ₽`
  }

  const getDayLabel = (dateKey: string, timestamp: number) => {
    if (dateKey === todayKey) return 'Сегодня'
    if (dateKey === yesterdayKey) return 'Вчера'
    return formatDate(timestamp)
  }

  const handleDeleted = (id: string) => setTransactions(prev => prev.filter(tx => tx.id !== id))
  const handleUpdated = (updated: Transaction) => setTransactions(prev => prev.map(tx => tx.id === updated.id ? updated : tx))

  return (
    <CurrentYearDataContext.Provider value={yearData}>
    <div className="home">
      <div className="home__header">
        <h1 className="home__title">Главная</h1>
        <button type="button" className="home__analytics-btn" aria-label="Аналитика" onClick={() => setAnalyticsOpen(true)}>
          <Icons.BarChart2 size={22} />
        </button>
      </div>
      <SummaryCard
        income={totalIncome}
        spent={totalSpent}
        onExpenseClick={() => setOpenSheet(TransactionType.expense)}
        onIncomeClick={() => setOpenSheet(TransactionType.income)}
      />
      <div
        className="home__pull"
        style={{ height: pullToRefresh.pullDistance, transition: pullToRefresh.isPulling ? 'none' : undefined }}
      >
        <Icons.RefreshCw size={22} strokeWidth={2.5} className={pullIconClassName} />
      </div>
      <div
        className="home__tx-scroll"
        data-scroll="true"
        ref={scrollRef}
        onScroll={handleScroll}
        onTouchStart={pullToRefresh.handleTouchStart}
        onTouchEnd={pullToRefresh.handleTouchEnd}
      >
        <div className="home__transactions">
          {[...grouped.entries()].map(([dateKey, txs]) => (
            <div key={dateKey} className="tx-group">
              <div className="tx-group__header">
                <span className="tx-group__date">{getDayLabel(dateKey, txs[0].date)}</span>
                <span className="tx-group__total">{formatDayTotal(txs)}</span>
              </div>
              {txs.map(tx => (
                <TransactionItem
                  key={tx.id}
                  transaction={tx}
                  category={categoryMap.get(tx.categoryId)}
                  onClick={() => setSelectedTx(tx)}
                />
              ))}
            </div>
          ))}
        </div>
      </div>

      {openSheet !== null && (
        <CategoryBreakdownSheet
          type={openSheet}
          categories={categories}
          onClose={() => setOpenSheet(null)}
          onDeleted={handleDeleted}
          onUpdated={handleUpdated}
        />
      )}

      {analyticsOpen && (
        <AnalyticsSheet categories={categories} onClose={() => setAnalyticsOpen(false)} />
      )}

      {scrollTopState !== 'hidden' && (
        <button
          type="button"
          className={`scroll-top-btn${scrollTopState === 'hiding' ? ' scroll-top-btn--hiding' : ''}`}
          aria-label="Наверх"
          onClick={() => scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
        >
          <Icons.ChevronUp size={20} />
        </button>
      )}

      {selectedTx && openSheet === null && (
        <TransactionDetailSheet
          transaction={selectedTx}
          category={categoryMap.get(selectedTx.categoryId)}
          categories={categories}
          onClose={() => setSelectedTx(null)}
          onDeleted={handleDeleted}
          onUpdated={handleUpdated}
        />
      )}
    </div>
    </CurrentYearDataContext.Provider>
  )
}
