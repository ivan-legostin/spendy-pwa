import { useRef, useState, type FormEvent } from 'react'
import * as Icons from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Transaction } from '../../dao/models/Transaction'
import type { Category } from '../../dao/models/Category'
import { TransactionType } from '../../dao/models/TransactionType'
import * as transactionService from '../../service/TransactionService'
import { formatAmount } from '../../utils/Format'
import { localDateKey } from '../../utils/CalendarDate'
import BottomSheet, { type BottomSheetHandle } from '../../components/BottomSheet'
import './shared.css'
import './TransactionDetailSheet.css'

/**
 * Лист правки операции: сумма, дата, категория и заметка.
 *
 * @param transaction операция, которую редактируют.
 * @param categories справочник категорий для выбора.
 * @param onClose обработчик закрытия без сохранения.
 * @param onSave обработчик после успешного сохранения.
 */
function EditTransactionSheet({ transaction, categories, onClose, onSave }: Readonly<{
  transaction: Transaction
  categories: Category[]
  onClose: () => void
  onSave: (tx: Transaction) => void
}>) {
  const sheetRef = useRef<BottomSheetHandle>(null)
  const [amount, setAmount] = useState(String(transaction.amount))
  const [date, setDate] = useState(localDateKey(transaction.date))
  const [categoryId, setCategoryId] = useState(transaction.categoryId)
  const [note, setNote] = useState(transaction.note)

  /**
   * Сохранить правку в БД и отдать обновленную операцию наружу.
   *
   * @param e событие отправки формы.
   */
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

/**
 * Лист деталей операции: просмотр, переход к правке и удаление.
 *
 * @param transaction операция.
 * @param category категория операции; undefined, если категорию уже удалили.
 * @param categories справочник категорий для формы правки.
 * @param onClose обработчик закрытия листа.
 * @param onDeleted обработчик после удаления, получает идентификатор операции.
 * @param onUpdated обработчик после сохранения правки.
 */
export function TransactionDetailSheet({ transaction, category, categories, onClose, onDeleted, onUpdated }: Readonly<{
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

  /**
   * Удалить операцию из БД, сообщить родителю и закрыть лист.
   */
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
