import * as Icons from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Transaction } from '../../dao/models/Transaction'
import type { Category } from '../../dao/models/Category'
import { TransactionType } from '../../dao/models/TransactionType'
import { formatAmount } from '../../utils/Format'
import './shared.css'

/**
 * Элемент транзакции в списке операций.
 *
 * @param transaction модель транзакции из БД.
 * @param category модель категории из БД.
 * @param onClick обработчик нажатия на элемент.
 */
export function TransactionItem({ transaction, category, onClick }: Readonly<{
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
