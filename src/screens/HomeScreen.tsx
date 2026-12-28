import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import * as Icons from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Transaction } from '../dao/models/Transaction'
import type { Category } from '../dao/models/Category'
import { TransactionType } from '../dao/models/TransactionType'
import * as categoryRepository from '../dao/service/CategoryDaoService'
import * as transactionRepository from '../dao/service/TransactionDaoService'
import { formatAmount, formatDate } from '../utils/Format'
import CurrentYearDataContext from '../context/CurrentYearDataContext'
import { getAppliedChangesVersion, subscribeToAppliedChanges } from '../changelog/AppliedChangesNotifier'
import { exchangeQuietly } from '../changelog/ExchangeScheduler'
import { usePullToRefresh } from '../hooks/usePullToRefresh'
import BottomSheet from '../components/BottomSheet'
import { YearSelector } from './home/YearSelector'
import { TransactionItem } from './home/TransactionItem'
import { TransactionDetailSheet } from './home/TransactionDetailSheet'
import { CategoryBreakdownSheet } from './home/CategoryBreakdownSheet'
import { MonthlyDynamicsSheet } from './home/MonthlyDynamicsSheet'
import { ComparisonSheet } from './home/ComparisonSheet'
import './HomeScreen.css'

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
