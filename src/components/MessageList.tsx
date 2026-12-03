import { useEffect, useRef, useState } from 'react'
import type { DragEvent } from 'react'
import type { HelpdeskFile, Message } from '../api'
import {
  fileUrl,
  formatFileSize,
  formatMessageDate,
  hasFileUrl,
  isPreviewable,
  renderMessageText,
} from '../utils/formatters'
import { DocumentIcon } from './DocumentIcon'
import { FilePreview } from './FilePreview'
import { MessageStatus } from './MessageStatus'

export function MessageList({
  messages,
  token,
  disabled = false,
  onPreviewFile,
  onDropFiles,
}: {
  messages: Message[]
  token?: string | null
  disabled?: boolean
  onPreviewFile: (file: HelpdeskFile) => void
  onDropFiles: (files: File[]) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const bottomAnchorRef = useRef<HTMLDivElement>(null)
  const [showScrollBottom, setShowScrollBottom] = useState(false)
  const [isDragActive, setIsDragActive] = useState(false)
  const isAutoScrollEnabledRef = useRef(true)
  const prevMessagesCountRef = useRef(0)
  const isInitialScrollDoneRef = useRef(false)
  const isSmoothScrollingRef = useRef(false)

  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    isAutoScrollEnabledRef.current = true
    setShowScrollBottom(false)
    const el = containerRef.current
    if (!el) return

    if (behavior === 'smooth') {
      isSmoothScrollingRef.current = true
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
      window.setTimeout(() => {
        isSmoothScrollingRef.current = false
      }, 350)
    } else {
      el.scrollTop = el.scrollHeight
    }
  }

  function handleScroll() {
    const el = containerRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    const isAtBottom = distanceFromBottom < 80

    isAutoScrollEnabledRef.current = isAtBottom
    setShowScrollBottom(!isAtBottom)
  }

  // Handle auto-scroll on new messages or initial load
  useEffect(() => {
    const el = containerRef.current
    if (!el || messages.length === 0) return

    const lastMessage = messages[messages.length - 1]
    const isOwnMessage =
      Boolean(lastMessage?.isSending) ||
      (!lastMessage?.isSupport && !lastMessage?.is_support)

    // 1. Initial load: instant snap without animation
    if (!isInitialScrollDoneRef.current) {
      isInitialScrollDoneRef.current = true
      isAutoScrollEnabledRef.current = true
      el.scrollTop = el.scrollHeight
      prevMessagesCountRef.current = messages.length
      requestAnimationFrame(() => {
        if (el) el.scrollTop = el.scrollHeight
      })
      return
    }

    // 2. Only scroll if new message was actually added
    const hasNewMessage = messages.length > prevMessagesCountRef.current
    prevMessagesCountRef.current = messages.length

    if (hasNewMessage && (isOwnMessage || isAutoScrollEnabledRef.current)) {
      scrollToBottom('smooth')
    }
  }, [messages])

  // Keep pinned to bottom on content resize (e.g. async image loading)
  useEffect(() => {
    const el = containerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return

    let prevScrollHeight = el.scrollHeight

    const observer = new ResizeObserver(() => {
      if (el.scrollHeight !== prevScrollHeight) {
        const heightDiff = el.scrollHeight - prevScrollHeight
        prevScrollHeight = el.scrollHeight

        // Only adjust if content grew, user is at bottom, and not currently smooth-scrolling
        if (
          isAutoScrollEnabledRef.current &&
          !isSmoothScrollingRef.current &&
          heightDiff > 0
        ) {
          const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
          if (distanceFromBottom < 100) {
            el.scrollTop = el.scrollHeight
          }
        }
      }
    })

    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  function handleDragOver(e: DragEvent) {
    e.preventDefault()
    if (disabled) return
    setIsDragActive(true)
  }

  function handleDragLeave(e: DragEvent) {
    e.preventDefault()
    setIsDragActive(false)
  }

  function handleDrop(e: DragEvent) {
    e.preventDefault()
    setIsDragActive(false)
    if (disabled) return
    const files = Array.from(e.dataTransfer?.files ?? [])
    if (files.length > 0) {
      onDropFiles(files)
    }
  }

  return (
    <div
      className={`messages ${isDragActive ? 'drag-active-zone' : ''}`}
      ref={containerRef}
      onScroll={handleScroll}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {isDragActive && (
        <div className="drag-overlay">
          <span>Перетащите файлы сюда для прикрепления</span>
        </div>
      )}

      {messages.length === 0 ? (
        <p className="muted empty-line">Сообщений пока нет</p>
      ) : (
        messages.map((message, index) => {
          const isSupport = Boolean(message.isSupport || message.is_support)
          const messageDate = message.date || message.created_date
          const formattedDate = formatMessageDate(messageDate)

          return (
            <article
              className={`message ${isSupport ? 'support' : 'client'} ${message.isSending ? 'sending' : ''}`}
              key={message.id ?? `msg-${index}`}
            >
              <p>{renderMessageText(message.text)}</p>
              {message.files?.length ? (
                <div className="attachments">
                  {message.files.map((file, fileIndex) => (
                    <button
                      className="attachment"
                      key={`${fileUrl(file) || file.original_name}-${fileIndex}`}
                      onClick={() => onPreviewFile(file)}
                      type="button"
                    >
                      {hasFileUrl(file) && isPreviewable(file) ? (
                        <FilePreview file={file} token={token} />
                      ) : (
                        <DocumentIcon mimeType={file.mime_type ?? ''} />
                      )}
                      <span className="attachment-info">
                        <strong>{file.original_name ?? 'Файл'}</strong>
                        <small>{formatFileSize(file.file_size)}</small>
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
              <div className="message-meta">
                {formattedDate && <time>{formattedDate}</time>}
                {!isSupport && <MessageStatus message={message} />}
              </div>
            </article>
          )
        })
      )}

      {showScrollBottom && (
        <button
          type="button"
          className="scroll-bottom-button"
          onClick={() => scrollToBottom('smooth')}
          title="К новым сообщениям"
        >
          ↓ Вниз
        </button>
      )}

      <div ref={bottomAnchorRef} style={{ height: 1, minHeight: 1, flexShrink: 0 }} />
    </div>
  )
}
