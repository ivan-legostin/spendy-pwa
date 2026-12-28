import { useEffect, useMemo, useState } from 'react'
import * as Icons from 'lucide-react'
import type { Transaction } from '../../dao/models/Transaction'
import { TransactionType } from '../../dao/models/TransactionType'
import * as transactionRepository from '../../dao/service/TransactionDaoService'
import { calcMonthSums } from '../../utils/MonthlyStats'
import { MONTH_NAMES, formatCompactAmount, formatMonthRangeLabel } from '../../utils/Format'
import { useCurrentYearData } from '../../context/CurrentYearDataContext'
import BottomSheet from '../../components/BottomSheet'
import './shared.css'
import './MonthPicker.css'

/**
 * Транзакции за указанный год: текущий год берётся из общих данных, остальные годы догружаются.
 *
 * @param year год, транзакции которого нужны.
 * @returns транзакции выбранного года.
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

/**
 * Лист выбора одного месяца: сетка месяцев с суммами и переключение года.
 *
 * @param year выбранный год.
 * @param month выбранный месяц, 1–12.
 * @param type если задан, в ячейках показываются суммы только этого типа операций; иначе — и доходы, и расходы.
 * @param onClose обработчик закрытия листа.
 * @param onChange обработчик выбора года и месяца.
 */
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

/**
 * Кнопка с подписью месяца и года. По нажатию открывает лист выбора месяца.
 *
 * @param year выбранный год.
 * @param month выбранный месяц, 1–12.
 * @param type тип операций, суммы которых показывать в пикере. Если не задан — показываются и доходы, и расходы.
 * @param onChange обработчик выбора года и месяца.
 */
export function MonthSelector({ year, month, type, onChange }: Readonly<{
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
 *
 * @param fromMonth начало сохраненного диапазона, 1–12.
 * @param toMonth конец сохраненного диапазона, 1–12.
 * @param sumsYear год, суммы которого показываются в ячейках.
 * @param maxMonth последний доступный месяц: для текущего года — текущий месяц, иначе декабрь.
 * @param onClose обработчик закрытия листа.
 * @param onChange обработчик выбора диапазона.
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

  /**
   * Первый тап запоминает край диапазона, второй закрывает лист и отдает упорядоченный диапазон.
   *
   * @param month месяц, по которому нажали, 1–12.
   */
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

/**
 * Кнопка с короткой подписью диапазона месяцев. По нажатию открывает лист выбора диапазона.
 *
 * @param fromMonth начало диапазона, 1–12.
 * @param toMonth конец диапазона, 1–12.
 * @param sumsYear год, суммы которого показываются в ячейках пикера.
 * @param maxMonth последний доступный месяц.
 * @param onChange обработчик выбора диапазона.
 */
export function MonthRangeSelector({ fromMonth, toMonth, sumsYear, maxMonth, onChange }: Readonly<{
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
