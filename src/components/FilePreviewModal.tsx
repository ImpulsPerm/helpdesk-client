import { useState } from 'react'
import type { HelpdeskFile } from '../api'
import { downloadFile, formatFileSize, hasFileUrl, isPreviewable } from '../utils/formatters'
import { DocumentIcon } from './DocumentIcon'
import { FilePreview } from './FilePreview'

export function FilePreviewModal({
  file,
  token,
  onClose,
}: {
  file: HelpdeskFile
  token?: string | null
  onClose: () => void
}) {
  const [isMaximized, setIsMaximized] = useState(false)

  return (
    <div className="preview-backdrop" role="presentation" onClick={onClose}>
      <section
        className={`preview-modal ${isMaximized ? 'maximized' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={file.original_name ?? 'Предпросмотр файла'}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="preview-modal-header">
          <div className="preview-title-group">
            <strong>{file.original_name ?? 'Файл'}</strong>
            {file.file_size ? (
              <small className="muted">{formatFileSize(file.file_size)}</small>
            ) : null}
          </div>
          <div className="preview-modal-actions">
            <button
              type="button"
              className="preview-action-btn"
              onClick={() => setIsMaximized((prev) => !prev)}
              title={isMaximized ? 'Уменьшить окно' : 'Развернуть на весь экран'}
            >
              {isMaximized ? '⤓ Окно' : '⤢ Во весь экран'}
            </button>
            <button
              type="button"
              className="preview-action-btn download-action"
              onClick={() => void downloadFile(file, token)}
              title="Скачать файл"
            >
              ⬇ Скачать
            </button>
            <button
              type="button"
              className="preview-close"
              onClick={onClose}
              aria-label="Закрыть"
            >
              ×
            </button>
          </div>
        </header>

        <div className="preview-modal-body">
          {hasFileUrl(file) && isPreviewable(file) ? (
            <FilePreview file={file} token={token} expanded />
          ) : (
            <div className="preview-non-image">
              <DocumentIcon mimeType={file.mime_type ?? ''} large />
              <p className="muted">Предпросмотр недоступен для этого типа файла.</p>
            </div>
          )}
        </div>

        <footer className="preview-modal-footer">
          <button
            type="button"
            className="download-button"
            onClick={() => void downloadFile(file, token)}
          >
            Скачать файл
          </button>
        </footer>
      </section>
    </div>
  )
}
