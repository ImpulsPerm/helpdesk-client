import type { Chat } from '../api'
import type { ConnectionStatus } from '../hooks/useChatWebSocket'

export function ChatHeader({
  chat,
  connectionStatus = 'connected',
  notificationError,
  busy,
  onOpenCloseConfirm,
  onLogout,
}: {
  chat: Chat | null
  connectionStatus?: ConnectionStatus
  notificationError?: string
  busy: boolean
  onOpenCloseConfirm: () => void
  onLogout: () => void
}) {
  const statusLabel =
    connectionStatus === 'connected'
      ? 'Поддержка онлайн'
      : connectionStatus === 'connecting'
        ? 'Подключение…'
        : 'Нет связи'

  return (
    <header className="widget-header">
      <div>
        <div className="brand">
          <span className="brand-mark">?</span>
          <span>Helpdesk</span>
        </div>
        <p className="muted status-line" title={`Статус подключения: ${statusLabel}`}>
          <span className={`status-dot ${connectionStatus}`} />
          <span>{statusLabel}</span>
        </p>
        {notificationError && <p className="error">{notificationError}</p>}
      </div>
      <div className="header-actions">
        {chat && (
          <span
            className={`status ${chat.is_open === false ? 'closed' : chat.is_work ? 'working' : ''}`}
          >
            {chat.is_open === false ? 'Закрыт' : chat.is_work ? 'В работе' : 'Открыт'}
          </span>
        )}
        {chat && chat.is_open !== false && (
          <button
            type="button"
            className="close-chat-button"
            onClick={onOpenCloseConfirm}
            disabled={busy}
            title="Завершить обращение"
          >
            Закрыть чат
          </button>
        )}
        <button className="logout-button" onClick={onLogout}>
          Выйти
        </button>
      </div>
    </header>
  )
}
