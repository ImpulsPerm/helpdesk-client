import type { ReactNode } from 'react'
import { API_BASE_URL, BACKEND_BASE_URL } from '../api'
import type { HelpdeskFile } from '../api'

export const imageMimeTypes = new Set([
  'image/jpg',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/bmp',
  'image/svg+xml',
])

export const videoMimeTypes = new Set([
  'video/mp4',
  'video/mpeg',
  'video/ogg',
  'video/webm',
  'video/quicktime',
  'video/x-msvideo',
  'video/x-matroska',
  'video/mp2t',
])

export const documentMimeTypes = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'application/rtf',
])

export const documentLabels: Record<string, string> = {
  'application/vnd.ms-excel': 'XLS',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'XLSX',
  'application/vnd.ms-powerpoint': 'PPT',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'PPTX',
  'application/msword': 'DOC',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOCX',
  'application/pdf': 'PDF',
  'application/rtf': 'RTF',
  'text/plain': 'TXT',
}

export function isPreviewable(file: HelpdeskFile) {
  const mime = file.mime_type ?? ''
  return imageMimeTypes.has(mime) || videoMimeTypes.has(mime) || documentMimeTypes.has(mime)
}

export function hasFileUrl(file: HelpdeskFile) {
  return Boolean(file.image_url ?? file.file_url ?? file.fileUrl)
}

export function fileUrl(file: HelpdeskFile) {
  const source = file.image_url ?? file.file_url ?? file.fileUrl
  if (!source) return ''
  if (/^https?:\/\//i.test(source)) {
    const absoluteUrl = new URL(source)
    const backendUrl = new URL(BACKEND_BASE_URL)
    if (absoluteUrl.host === backendUrl.host) {
      const path = absoluteUrl.pathname.replace(/^\/+/, '')
      const cleanPath = path.startsWith('bc/') ? path.slice(3) : path
      const targetPath = cleanPath.startsWith('api/files/') ? cleanPath : `api/files/${cleanPath}`
      return API_BASE_URL ? `${API_BASE_URL}/${targetPath}${absoluteUrl.search}` : `/${targetPath}${absoluteUrl.search}`
    }
    return source
  }
  const path = source.replace(/^\/+/, '')
  const cleanPath = path.startsWith('bc/') ? path.slice(3) : path
  const targetPath = cleanPath.startsWith('api/files/') ? cleanPath : `api/files/${cleanPath}`
  return API_BASE_URL ? `${API_BASE_URL}/${targetPath}` : `/${targetPath}`
}

export function formatFileSize(size?: number) {
  if (!size) return ''
  if (size < 1024) return `${size} Б`
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} КБ`
  return `${(size / (1024 * 1024)).toFixed(1)} МБ`
}

export function formatMessageDate(dateStr?: string): string {
  if (!dateStr) return ''
  const date = new Date(dateStr)
  if (Number.isNaN(date.getTime())) return ''

  const now = new Date()
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear()

  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  const isYesterday =
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear()

  const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  if (isToday) {
    return timeStr
  }
  if (isYesterday) {
    return `Вчера, ${timeStr}`
  }

  const isCurrentYear = date.getFullYear() === now.getFullYear()
  const monthNames = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
  const day = date.getDate()
  const month = monthNames[date.getMonth()]

  if (isCurrentYear) {
    return `${day} ${month}, ${timeStr}`
  }
  return `${day} ${month} ${date.getFullYear()}, ${timeStr}`
}

export async function downloadFile(file: HelpdeskFile, token?: string | null) {
  try {
    const sourceUrl = fileUrl(file)
    const response = await fetch(sourceUrl, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const blob = await response.blob()
    const objectUrl = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = file.original_name || 'file'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    setTimeout(() => URL.revokeObjectURL(objectUrl), 2000)
  } catch {
    const fallbackLink = document.createElement('a')
    fallbackLink.href = fileUrl(file)
    fallbackLink.download = file.original_name || 'file'
    fallbackLink.target = '_blank'
    document.body.appendChild(fallbackLink)
    fallbackLink.click()
    document.body.removeChild(fallbackLink)
  }
}

export function renderMessageText(content: string): ReactNode {
  const urlRegex = /(https?:\/\/[^\s<]+|www\.[^\s<]+)/gi
  const parts = content.split(urlRegex)
  return parts.map((part, index) => {
    if (part.match(urlRegex)) {
      const href = part.toLowerCase().startsWith('www.') ? `https://${part}` : part
      return (
        <a
          key={index}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="message-link"
          onClick={(e) => e.stopPropagation()}
        >
          {part}
        </a>
      )
    }
    return part
  })
}
