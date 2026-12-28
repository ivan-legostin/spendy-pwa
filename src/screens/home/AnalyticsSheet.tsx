import { useState, type ReactNode } from 'react'
import * as Icons from 'lucide-react'
import type { Category } from '../../dao/models/Category'
import BottomSheet from '../../components/BottomSheet'
import { ComparisonSheet } from './ComparisonSheet'
import { TopTransactionsSheet } from './TopTransactionsSheet'
import { MonthlyDynamicsSheet } from './MonthlyDynamicsSheet'
import './AnalyticsSheet.css'

/**
 * Карточка пункта меню аналитики: иконка, заголовок, подзаголовок.
 *
 * @param icon иконка пункта.
 * @param title заголовок.
 * @param subtitle краткое описание.
 * @param onClick обработчик нажатия: открывает соответствующий лист.
 */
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

/**
 * Меню аналитики: сравнение периодов, топ трат и динамика по месяцам.
 *
 * @param categories справочник категорий.
 * @param onClose обработчик закрытия меню.
 */
export function AnalyticsSheet({ categories, onClose }: Readonly<{ categories: Category[]; onClose: () => void }>) {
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
