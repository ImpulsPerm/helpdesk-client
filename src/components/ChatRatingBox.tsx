import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError, rateChat } from '../api'
import type { Chat } from '../api'

const RATING_LABELS: Record<number, string> = {
  1: 'Очень плохо',
  2: 'Плохо',
  3: 'Нормально',
  4: 'Хорошо',
  5: 'Отлично',
}

function formatClosedDate(iso?: string | null): string {
  if (!iso) return ''
  const parsed = Date.parse(iso)
  if (Number.isNaN(parsed)) return ''
  return new Date(parsed).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function ChatRatingBox({
  chat,
  onRated,
  onReloadChat,
}: {
  chat: Chat
  onRated: (updatedChat: Chat) => void
  onReloadChat: () => Promise<void> | void
}) {
  const [rating, setRating] = useState<number>(0)
  const [hoveredRating, setHoveredRating] = useState<number>(0)
  const [comment, setComment] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [alreadyRated, setAlreadyRated] = useState(false)
  const submittingRef = useRef(false)

  const activeRating = hoveredRating || rating
  const closedAtLabel = formatClosedDate(chat.closed_at)
  const existingRating = chat.csat_rating

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (submittingRef.current || submitting || existingRating != null || alreadyRated) return
    if (rating < 1 || rating > 5) {
      setError('Пожалуйста, выберите оценку от 1 до 5 звёзд.')
      return
    }

    submittingRef.current = true
    setSubmitting(true)
    setError('')

    try {
      const updated = await rateChat(chat.id, {
        rating,
        comment: comment.trim() || undefined,
      })
      onRated(updated)
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) {
        setAlreadyRated(true)
        setError('')
        await onReloadChat()
      } else {
        setError(cause instanceof Error ? cause.message : 'Не удалось отправить оценку')
      }
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  return (
    <section className="closed-panel" aria-label="Статус закрытого обращения">
      <div className="closed-banner">
        <span className="closed-badge">Обращение закрыто</span>
        {closedAtLabel && <span className="closed-date">{closedAtLabel}</span>}
      </div>

      {existingRating != null ? (
        <div className="csat-confirmed">
          <div className="csat-confirmed-header">
            <div className="csat-stars-readonly" aria-label={`Ваша оценка: ${existingRating} из 5`}>
              {[1, 2, 3, 4, 5].map((star) => (
                <span key={star} className={`csat-star-static ${star <= existingRating ? 'filled' : ''}`}>
                  ★
                </span>
              ))}
              <span className="csat-score">{existingRating}/5</span>
            </div>
            <span className="csat-thanks">Спасибо за вашу оценку!</span>
          </div>
          {chat.csat_comment && <p className="csat-confirmed-comment">«{chat.csat_comment}»</p>}
        </div>
      ) : alreadyRated ? (
        <div className="csat-confirmed">
          <span className="csat-thanks">Оценка уже отправлена. Спасибо!</span>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="csat-form">
          <div className="csat-form-header">
            <span className="csat-title">Оцените качество обслуживания</span>
            {activeRating > 0 && <span className="csat-rating-hint">{RATING_LABELS[activeRating]}</span>}
          </div>

          <div
            className="csat-stars"
            role="radiogroup"
            aria-label="Оценка качества обслуживания от 1 до 5"
            onMouseLeave={() => setHoveredRating(0)}
          >
            {[1, 2, 3, 4, 5].map((star) => {
              const isSelected = rating === star
              const isFilled = star <= activeRating
              return (
                <button
                  key={star}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  aria-label={`Оценка ${star} из 5 (${RATING_LABELS[star]})`}
                  className={`csat-star-button ${isFilled ? 'filled' : ''}`}
                  disabled={submitting}
                  onMouseEnter={() => setHoveredRating(star)}
                  onClick={() => {
                    setRating(star)
                    if (error) setError('')
                  }}
                >
                  ★
                </button>
              )
            })}
          </div>

          <div className="csat-comment-wrap">
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Комментарий (необязательно)"
              maxLength={2000}
              rows={2}
              disabled={submitting}
              className="csat-comment-input"
            />
            {comment.length > 0 && <span className="csat-char-count">{comment.length} / 2000</span>}
          </div>

          {error && <p className="error csat-error">{error}</p>}

          <div className="csat-actions">
            <button type="submit" disabled={submitting || rating < 1} className="csat-submit-button">
              {submitting ? 'Отправка…' : 'Отправить оценку'}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
