import type { Message } from '../api'

export function MessageStatus({ message }: { message: Message }) {
  if (message.isSending) {
    return (
      <span className="status-indicator sending" title="Отправляется…" aria-label="Отправляется">
        🕒
      </span>
    )
  }

  const isRead = Boolean(message.is_read || message.isRead)

  if (isRead) {
    return (
      <span className="status-indicator read" title="Прочитано" aria-label="Прочитано">
        <svg
          className="status-icon"
          width="16"
          height="11"
          viewBox="0 0 16 11"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M1 5.5L4 8.5L10.5 1.5"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M5.5 5.5L8.5 8.5L15 1.5"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    )
  }

  return (
    <span className="status-indicator delivered" title="Доставлено" aria-label="Доставлено">
      <svg
        className="status-icon"
        width="11"
        height="11"
        viewBox="0 0 11 11"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M1 5.5L4 8.5L10 1.5"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  )
}
