import { useEffect, useMemo, useRef, useState } from 'react'
import * as Icons from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Transaction } from '../../dao/models/Transaction'
import type { Category } from '../../dao/models/Category'
import { TransactionType } from '../../dao/models/TransactionType'
import * as transactionRepository from '../../dao/service/TransactionDaoService'
import { formatAmount, formatDate } from '../../utils/Format'
import BottomSheet from '../../components/BottomSheet'
import { YearSelector } from './YearSelector'
import { TransactionDetailSheet } from './TransactionDetailSheet'
import './shared.css'
import './TopTransactionsSheet.css'

/**
 * Лист топ-10 самых крупных трат за год, с фильтром категорий.
 *
 * @param categories справочник категорий.
 * @param onClose обработчик закрытия листа.
 */
export function TopTransactionsSheet({ categories, onClose }: Readonly<{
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

  /**
   * Включить или скрыть категорию в фильтре топа.
   *
   * @param id идентификатор категории.
   */
  const toggleCategory = (id: string) =>
    setExcludedCategories(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })

  /**
   * Содержимое листа: загрузка, пустой год, все категории скрыты или список топ-10.
   */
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
