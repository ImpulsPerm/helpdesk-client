import { useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent, ClipboardEvent, DragEvent } from 'react'

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} КБ`
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`
}

export function MessageComposer({
  text,
  files,
  busy,
  onChangeText,
  onAddFiles,
  onRemoveFile,
  onSend,
}: {
  text: string
  files: File[]
  busy: boolean
  onChangeText: (text: string) => void
  onAddFiles: (newFiles: File[]) => void
  onRemoveFile: (index: number) => void
  onSend: () => void
}) {
  const [isDragActive, setIsDragActive] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!busy && (text.trim() || files.length > 0)) {
      onSend()
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      if (!busy && (text.trim() || files.length > 0)) {
        onSend()
      }
    }
  }

  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const items = event.clipboardData?.items
    if (!items) return

    const pastedFiles: File[] = []
    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      if (item.kind === 'file') {
        const file = item.getAsFile()
        if (file) {
          // If unnamed screenshot from clipboard, give descriptive name
          const fileName = file.name === 'image.png'
            ? `screenshot_${new Date().toISOString().slice(11, 19).replace(/:/g, '-')}.png`
            : file.name
          const namedFile = new File([file], fileName, { type: file.type })
          pastedFiles.push(namedFile)
        }
      }
    }

    if (pastedFiles.length > 0) {
      onAddFiles(pastedFiles)
    }
  }

  function handleDragOver(event: DragEvent) {
    event.preventDefault()
    setIsDragActive(true)
  }

  function handleDragLeave(event: DragEvent) {
    event.preventDefault()
    setIsDragActive(false)
  }

  function handleDrop(event: DragEvent) {
    event.preventDefault()
    setIsDragActive(false)
    const droppedFiles = Array.from(event.dataTransfer?.files ?? [])
    if (droppedFiles.length > 0) {
      onAddFiles(droppedFiles)
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={`composer ${isDragActive ? 'drag-active' : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <textarea
        value={text}
        onChange={(e) => onChangeText(e.target.value)}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        placeholder="Напишите сообщение… (Enter — отправить, Shift+Enter — перенос, Ctrl+V — скриншот)"
        rows={2}
      />
      <div className="composer-actions">
        <label className="file-button" title="Прикрепить файл (до 25 МБ)">
          ＋
          <input
            ref={fileInputRef}
            type="file"
            multiple
            onChange={(e) => {
              const selected = Array.from(e.target.files ?? [])
              if (selected.length > 0) {
                onAddFiles(selected)
              }
              if (fileInputRef.current) fileInputRef.current.value = ''
            }}
          />
        </label>
        {files.length > 0 && (
          <div className="attached-files-list">
            {files.map((file, idx) => (
              <span key={`${file.name}-${idx}`} className="attached-file-pill">
                <span className="attached-file-name" title={file.name}>
                  {file.name}
                </span>
                <span className="attached-file-size">
                  {formatFileSize(file.size)}
                </span>
                <button
                  type="button"
                  className="remove-file-button"
                  onClick={() => onRemoveFile(idx)}
                  title="Удалить файл"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
        <button disabled={busy || (!text.trim() && files.length === 0)}>
          {busy ? '…' : 'Отправить'}
        </button>
      </div>
    </form>
  )
}
