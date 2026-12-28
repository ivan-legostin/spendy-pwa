import './shared.css'

/**
 * Переключатель года: стрелки и текущее значение.
 * Вперед дальше текущего календарного года перейти нельзя.
 *
 * @param year выбранный год.
 * @param onChange обработчик смены года.
 */
export function YearSelector({ year, onChange }: Readonly<{ year: number; onChange: (year: number) => void }>) {
  const maxYear = new Date().getFullYear()
  return (
    <div className="year-selector">
      <button type="button" className="year-selector__arrow" onClick={() => onChange(year - 1)}>‹</button>
      <span className="year-selector__label">{year}</span>
      <button type="button" className="year-selector__arrow" disabled={year >= maxYear} onClick={() => onChange(year + 1)}>›</button>
    </div>
  )
}
