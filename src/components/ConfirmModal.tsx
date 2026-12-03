export function ConfirmModal({
  title,
  message,
  confirmText = 'Подтвердить',
  cancelText = 'Отмена',
  danger = false,
  onConfirm,
  onCancel,
}: {
  title: string
  message: string
  confirmText?: string
  cancelText?: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <div className="preview-backdrop" role="presentation" onClick={onCancel}>
      <section
        className="card confirm-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="confirm-modal-header">
          <h3>{title}</h3>
          <button type="button" className="preview-close" onClick={onCancel} aria-label="Закрыть">
            ×
          </button>
        </header>
        <p className="confirm-modal-body">{message}</p>
        <footer className="confirm-modal-footer">
          <button type="button" className="secondary-button" onClick={onCancel}>
            {cancelText}
          </button>
          <button
            type="button"
            className={danger ? 'danger-button' : 'primary-button'}
            onClick={onConfirm}
          >
            {confirmText}
          </button>
        </footer>
      </section>
    </div>
  )
}
