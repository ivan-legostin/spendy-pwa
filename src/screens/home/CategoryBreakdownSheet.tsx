import { useEffect, useRef, useState } from 'react'
import { PieChart, Pie, ResponsiveContainer } from 'recharts'
import * as Icons from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Transaction } from '../../dao/models/Transaction'
import type { Category } from '../../dao/models/Category'
import { TransactionType } from '../../dao/models/TransactionType'
import * as transactionRepository from '../../dao/service/TransactionDaoService'
import { formatAmount, formatDate } from '../../utils/Format'
import BottomSheet from '../../components/BottomSheet'
import { MonthSelector } from './MonthPicker'
import { TransactionDetailSheet } from './TransactionDetailSheet'
import './shared.css'
import './CategoryBreakdownSheet.css'

/**
 * Лист разбивки месяца по категориям: donut, легенда и список операций.
 *
 * @param type тип операций: траты или доходы.
 * @param categories справочник категорий.
 * @param onClose обработчик закрытия листа.
 * @param onDeleted обработчик после удаления операции.
 * @param onUpdated обработчик после правки операции.
 */
export function CategoryBreakdownSheet({ type, categories, onClose, onDeleted, onUpdated }: Readonly<{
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

  /**
   * Прокрутить список к категории и на короткое время подсветить ее блок.
   *
   * @param categoryId идентификатор категории.
   */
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

  /**
   * Содержимое листа: загрузка, пустой период или график со списком категорий.
   */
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
                  isAnimationActive={false}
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
