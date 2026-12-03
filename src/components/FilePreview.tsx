import { useEffect, useState } from 'react'
import type { HelpdeskFile } from '../api'
import {
  fileUrl,
  imageMimeTypes,
  videoMimeTypes,
} from '../utils/formatters'
import { DocumentIcon } from './DocumentIcon'

export function FilePreview({
  file,
  token,
  expanded = false,
}: {
  file: HelpdeskFile
  token?: string | null
  expanded?: boolean
}) {
  const [resourceUrl, setResourceUrl] = useState('')
  const [loadError, setLoadError] = useState('')
  const mimeType = file.mime_type ?? ''

  useEffect(() => {
    if (!file.image_url && !file.file_url && !file.fileUrl) return
    let objectUrl = ''
    const sourceUrl = fileUrl(file)
    fetch(sourceUrl, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(mimeType ? { 'Content-Type': mimeType } : {}),
      },
    })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.blob()
      })
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob)
        setResourceUrl(objectUrl)
      })
      .catch((cause) =>
        setLoadError(cause instanceof Error ? cause.message : 'Не удалось загрузить файл'),
      )
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [file, mimeType, token])

  if (loadError) return <span className="file-icon" title={loadError}>!</span>
  if (!resourceUrl) return <span className="file-icon">…</span>

  if (expanded) {
    if (imageMimeTypes.has(mimeType)) {
      return (
        <img
          className="preview-image"
          src={resourceUrl}
          alt={file.original_name ?? 'Изображение'}
        />
      )
    }
    if (videoMimeTypes.has(mimeType)) {
      return (
        <video
          className="preview-video"
          src={resourceUrl}
          controls
          preload="metadata"
        />
      )
    }
    if (mimeType === 'application/pdf') {
      return (
        <div className="preview-expanded-container">
          <div className="preview-toolbar">
            <a
              className="preview-tab-link"
              href={resourceUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Открыть в новой вкладке ↗
            </a>
          </div>
          <iframe
            className="preview-document"
            src={resourceUrl}
            title={file.original_name ?? 'PDF'}
          />
        </div>
      )
    }
    if (mimeType === 'text/plain' || mimeType === 'application/rtf') {
      return (
        <div className="preview-expanded-container">
          <div className="preview-toolbar">
            <a
              className="preview-tab-link"
              href={resourceUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Открыть в новой вкладке ↗
            </a>
          </div>
          <iframe
            className="preview-document text-document"
            src={resourceUrl}
            title={file.original_name ?? 'Текстовый документ'}
          />
        </div>
      )
    }
    return (
      <div className="preview-non-image">
        <DocumentIcon mimeType={mimeType} large />
        <p className="muted">Предпросмотр недоступен для этого типа файла.</p>
        <a
          className="preview-tab-link"
          href={resourceUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          Открыть в новой вкладке ↗
        </a>
      </div>
    )
  }

  // Compact inside messages list (48x48)
  if (imageMimeTypes.has(mimeType)) {
    return (
      <img
        className="attachment-preview"
        src={resourceUrl}
        alt={file.original_name ?? 'Изображение'}
      />
    )
  }
  return <DocumentIcon mimeType={mimeType} />
}
