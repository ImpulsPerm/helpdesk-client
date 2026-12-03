import { documentLabels } from '../utils/formatters'

export function DocumentIcon({ mimeType, large = false }: { mimeType: string; large?: boolean }) {
  const label = documentLabels[mimeType] ?? 'ФАЙЛ'
  return (
    <span className={`document-icon ${large ? 'large' : ''}`} aria-label={label}>
      {label}
    </span>
  )
}
