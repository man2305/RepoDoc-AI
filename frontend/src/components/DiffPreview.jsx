import { useMemo } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { computeDiff } from '../utils/diff'

export default function DiffPreview({ oldText, newText }) {
  const diff = useMemo(() => computeDiff(oldText, newText), [oldText, newText])

  const stats = useMemo(() => {
    let added = 0, removed = 0
    for (const d of diff) {
      if (d.type === 'added') added++
      if (d.type === 'removed') removed++
    }
    return { added, removed }
  }, [diff])

  return (
    <div className="diff-preview">
      <div className="diff-header">
        <span className="diff-title">Changes</span>
        <div className="diff-stats">
          {stats.added > 0 && <span className="diff-stat diff-added">+{stats.added}</span>}
          {stats.removed > 0 && <span className="diff-stat diff-removed">-{stats.removed}</span>}
        </div>
      </div>
      <div className="diff-body">
        {diff.map((d, i) => (
          <div key={i} className={`diff-line diff-${d.type}`}>
            <span className="diff-gutter">
              {d.type === 'added' ? '+' : d.type === 'removed' ? '-' : '\u00a0'}
            </span>
            <span className="diff-content">
              {d.type === 'unchanged' ? (
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{d.value || '\u00a0'}</ReactMarkdown>
              ) : (
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{d.value || '\u00a0'}</ReactMarkdown>
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
