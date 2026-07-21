import { useState, useCallback, useEffect } from 'react'
import { useDropzone } from 'react-dropzone'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import './App.css'

const ANALYZE_TIMEOUT = 180000
const API_BASE = import.meta.env.VITE_API_URL || ''

const Logo = ({ className }) => (
  <svg className={className} viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect width="32" height="32" rx="8" fill="currentColor" opacity="0.1" />
    <path d="M8 10C8 8.89543 8.89543 8 10 8H14L16 10H22C23.1046 10 24 10.8954 24 12V22C24 23.1046 23.1046 24 22 24H10C8.89543 24 8 23.1046 8 22V10Z" fill="currentColor" opacity="0.2" />
    <path d="M12 15H20M12 18H17" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <circle cx="22" cy="22" r="5" fill="currentColor" />
    <path d="M20.5 22H23.5M22 20.5V23.5" stroke="white" strokeWidth="1.2" strokeLinecap="round" />
  </svg>
)

const SunIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="5" />
    <line x1="12" y1="1" x2="12" y2="3" />
    <line x1="12" y1="21" x2="12" y2="23" />
    <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
    <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
    <line x1="1" y1="12" x2="3" y2="12" />
    <line x1="21" y1="12" x2="23" y2="12" />
    <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
    <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
  </svg>
)

const MoonIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  </svg>
)

const UploadIcon = () => (
  <svg className="dropzone-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="17 8 12 3 7 8" />
    <line x1="12" y1="3" x2="12" y2="15" />
  </svg>
)

const FileIcon = () => (
  <svg className="file-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
    <line x1="16" y1="13" x2="8" y2="13" />
    <line x1="16" y1="17" x2="8" y2="17" />
  </svg>
)

const DownloadIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </svg>
)

const ChatIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </svg>
)

function computeDiff(oldText, newText) {
  const oldLines = oldText.split('\n')
  const newLines = newText.split('\n')
  const result = []
  const maxLen = Math.max(oldLines.length, newLines.length)

  let i = 0, j = 0
  while (i < oldLines.length || j < newLines.length) {
    if (i < oldLines.length && j < newLines.length && oldLines[i] === newLines[j]) {
      result.push({ type: 'same', text: newLines[j] })
      i++; j++
    } else if (j < newLines.length && (i >= oldLines.length || !oldLines.includes(newLines[j]))) {
      result.push({ type: 'add', text: newLines[j] })
      j++
    } else if (i < oldLines.length && (j >= newLines.length || !newLines.includes(oldLines[i]))) {
      result.push({ type: 'remove', text: oldLines[i] })
      i++
    } else {
      result.push({ type: 'remove', text: oldLines[i] })
      result.push({ type: 'add', text: newLines[j] })
      i++; j++
    }
  }
  return result
}

function DiffPreview({ oldText, newText }) {
  const diff = computeDiff(oldText, newText)
  return (
    <div className="diff-preview">
      {diff.map((line, i) => (
        <div key={i} className={`diff-line diff-${line.type}`}>
          <span className="diff-marker">
            {line.type === 'add' ? '+' : line.type === 'remove' ? '-' : '\u00A0'}
          </span>
          <span className="diff-text">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{line.text || '\u00A0'}</ReactMarkdown>
          </span>
        </div>
      ))}
    </div>
  )
}

function App() {
  const [mode, setMode] = useState('url')
  const [githubUrl, setGithubUrl] = useState('')
  const [zipFile, setZipFile] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [result, setResult] = useState(null)
  const [template, setTemplate] = useState('professional')
  const [progress, setProgress] = useState('')
  const [theme, setTheme] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('repodoc-theme') || 'light'
    }
    return 'light'
  })
  const [previewMode, setPreviewMode] = useState('rendered')
  const [editedReadme, setEditedReadme] = useState('')
  const [pendingReadme, setPendingReadme] = useState('')
  const [copied, setCopied] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)
  const [chatMessages, setChatMessages] = useState([])
  const [chatInput, setChatInput] = useState('')
  const [chatLoading, setChatLoading] = useState(false)
  const [llmWarning, setLlmWarning] = useState('')
  const [quotaExhausted, setQuotaExhausted] = useState(false)
  const [originalReadme, setOriginalReadme] = useState('')

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('repodoc-theme', theme)
  }, [theme])

  const toggleTheme = () => {
    setTheme(prev => prev === 'light' ? 'dark' : 'light')
  }

  const onDrop = useCallback((acceptedFiles) => {
    if (acceptedFiles.length > 0) {
      setZipFile(acceptedFiles[0])
      setError(null)
    }
  }, [])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'application/zip': ['.zip'],
      'application/x-zip-compressed': ['.zip']
    },
    maxFiles: 1,
    maxSize: 50 * 1024 * 1024
  })

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError(null)
    setResult(null)
    setLoading(true)
    setProgress('Connecting to server...')

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), ANALYZE_TIMEOUT)

    try {
      let response
      const steps = [
        'Connecting to server...',
        'Cloning repository...',
        'Analyzing code structure...',
        'Detecting tech stack...',
        'Scanning API routes...',
        'Scanning environment variables...',
        'Generating README...'
      ]
      let stepIndex = 1
      const stepInterval = setInterval(() => {
        if (stepIndex < steps.length) {
          setProgress(steps[stepIndex])
          stepIndex++
        }
      }, 15000)

      if (mode === 'url') {
        if (!githubUrl.trim()) {
          throw new Error('Please enter a GitHub URL')
        }
        response = await fetch(`${API_BASE}/api/analyze`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ githubUrl: githubUrl.trim(), template }),
          signal: controller.signal
        })
      } else {
        if (!zipFile) {
          throw new Error('Please select a ZIP file')
        }
        setProgress('Uploading ZIP file...')
        const formData = new FormData()
        formData.append('repo', zipFile)
        formData.append('template', template)
        response = await fetch(`${API_BASE}/api/analyze`, {
          method: 'POST',
          body: formData,
          signal: controller.signal
        })
      }

      clearInterval(stepInterval)
      clearTimeout(timeoutId)

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || data.error || 'Analysis failed')
      }

      if (!data.success) {
        throw new Error(data.message || 'Analysis did not complete successfully')
      }

      setResult(data)
      setOriginalReadme(data.readme)
      if (data.llmError) {
        setLlmWarning(data.llmError)
        setQuotaExhausted(true)
      }
    } catch (err) {
      if (err.name === 'AbortError') {
        setError('Request timed out. The repository might be too large. Try a smaller repository.')
      } else if (err.message === 'Failed to fetch') {
        setError('Cannot connect to backend server. Make sure the backend is running on port 3001.')
      } else {
        setError(err.message)
      }
    } finally {
      clearTimeout(timeoutId)
      setLoading(false)
      setProgress('')
    }
  }

  const handleDownload = () => {
    const content = previewMode === 'edit' ? editedReadme : result?.readme
    if (!content) return
    const blob = new Blob([content], { type: 'text/markdown' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'README.md'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  const handleReset = () => {
    setGithubUrl('')
    setZipFile(null)
    setError(null)
    setResult(null)
    setProgress('')
    setPreviewMode('rendered')
    setEditedReadme('')
    setPendingReadme('')
    setChatOpen(false)
    setChatMessages([])
    setChatInput('')
    setLlmWarning('')
    setQuotaExhausted(false)
  }

  const handleChatSend = async () => {
    const msg = chatInput.trim()
    if (!msg || chatLoading) return

    const currentReadme = editedReadme || result?.readme
    if (!currentReadme) return

    const userMessage = { role: 'user', content: msg }
    setChatMessages(prev => [...prev, userMessage])
    setChatInput('')
    setChatLoading(true)

    try {
      const response = await fetch(`${API_BASE}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ readme: currentReadme, message: msg }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || data.error || 'Chat failed')
      }

      const isFallback = data.readme && (
        data.readme.includes('AI is temporarily unavailable') ||
        data.readme.includes('For richer answers') ||
        data.readme.includes('API limits')
      )
      if (isFallback) {
        setQuotaExhausted(true)
      }

      if (data.type === 'answer') {
        setChatMessages(prev => [...prev, { role: 'assistant', content: data.readme }])
      } else {
        setPendingReadme(data.readme)
        setChatMessages(prev => [...prev, {
          role: 'assistant',
          content: 'Here\'s the proposed change. Review the preview, then click Apply to accept or Discard to reject.',
          hasPending: true,
        }])
        setPreviewMode('rendered')
      }
    } catch (err) {
      setChatMessages(prev => [...prev, { role: 'assistant', content: `Error: ${err.message}` }])
    } finally {
      setChatLoading(false)
    }
  }

  const handleApplyPending = () => {
    setOriginalReadme(pendingReadme)
    setEditedReadme(pendingReadme)
    setPendingReadme('')
    setChatMessages(prev => [...prev, { role: 'user', content: 'Applied' }])
  }

  const handleDiscardPending = () => {
    setPendingReadme('')
    setChatMessages(prev => [...prev, { role: 'user', content: 'Discarded' }])
  }

  const handleCopy = async () => {
    const content = previewMode === 'edit' ? editedReadme : result?.readme
    if (!content) return
    try {
      await navigator.clipboard.writeText(content)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      const textarea = document.createElement('textarea')
      textarea.value = content
      document.body.appendChild(textarea)
      textarea.select()
      document.execCommand('copy')
      document.body.removeChild(textarea)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  const handlePreviewModeChange = (mode) => {
    if (mode === 'edit' && previewMode !== 'edit') {
      setEditedReadme(result?.readme || '')
    }
    setPreviewMode(mode)
  }

  return (
    <div className="app">
      <nav className="navbar">
        <div className="navbar-inner">
          <a href="/" className="navbar-brand">
            <Logo className="navbar-logo" />
            <span className="navbar-title">RepoDoc AI</span>
          </a>
          <div className="navbar-actions">
            <button
              className="theme-toggle"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
              title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
            >
              {theme === 'light' ? <MoonIcon /> : <SunIcon />}
            </button>
          </div>
        </div>
      </nav>

      <section className="hero">
        <h1>Generate README Documentation</h1>
        <p>AI-powered documentation generation from any GitHub repository or codebase.</p>
      </section>

      <main className={`main ${result ? 'main-result' : ''}`}>
        {!result ? (
          <form onSubmit={handleSubmit} className="input-form">
            <div className="mode-toggle">
              <button
                type="button"
                className={`mode-btn ${mode === 'url' ? 'active' : ''}`}
                onClick={() => setMode('url')}
              >
                GitHub URL
              </button>
              <button
                type="button"
                className={`mode-btn ${mode === 'zip' ? 'active' : ''}`}
                onClick={() => setMode('zip')}
              >
                Upload ZIP
              </button>
            </div>

            {mode === 'url' ? (
              <div className="input-group">
                <input
                  type="text"
                  value={githubUrl}
                  onChange={(e) => setGithubUrl(e.target.value)}
                  placeholder="https://github.com/owner/repo"
                  className="url-input"
                  disabled={loading}
                />
              </div>
            ) : (
              <div
                {...getRootProps()}
                className={`dropzone ${isDragActive ? 'active' : ''} ${zipFile ? 'has-file' : ''}`}
              >
                <input {...getInputProps()} />
                {zipFile ? (
                  <div className="file-info">
                    <FileIcon />
                    <div>
                      <div className="file-name">{zipFile.name}</div>
                      <div className="file-size">{(zipFile.size / 1024 / 1024).toFixed(2)} MB</div>
                    </div>
                    <button
                      type="button"
                      className="remove-file"
                      onClick={(e) => {
                        e.stopPropagation()
                        setZipFile(null)
                      }}
                    >
                      &times;
                    </button>
                  </div>
                ) : (
                  <div className="dropzone-content">
                    <UploadIcon />
                    <p className="dropzone-text">Drag & drop a ZIP file here, or click to select</p>
                    <p className="dropzone-hint">Maximum file size: 50 MB</p>
                  </div>
                )}
              </div>
            )}

            <div className="template-select">
              <label>Template</label>
              <select
                value={template}
                onChange={(e) => setTemplate(e.target.value)}
                disabled={loading}
              >
                <option value="professional">Professional</option>
                <option value="opensource">Open Source</option>
                <option value="minimal">Minimal</option>
              </select>
            </div>

            {error && (
              <div className="error-message">
                <span className="error-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="15" y1="9" x2="9" y2="15" />
                    <line x1="9" y1="9" x2="15" y2="15" />
                  </svg>
                </span>
                <span>{error}</span>
              </div>
            )}

            {loading && progress && (
              <div className="progress-message">
                <span className="spinner"></span>
                <span>{progress}</span>
              </div>
            )}

            <button
              type="submit"
              className="submit-btn"
              disabled={loading || (mode === 'url' && !githubUrl.trim()) || (mode === 'zip' && !zipFile)}
            >
              {loading ? (
                <>
                  <span className="spinner spinner-dark"></span>
                  Analyzing...
                </>
              ) : (
                'Generate README'
              )}
            </button>
          </form>
        ) : (
          <div className={`result-layout ${chatOpen ? 'chat-open' : ''}`}>
            <div className="result-container">
              <div className="result-header">
                <div className="result-header-left">
                  <h2>Generated README</h2>
                  <div className="preview-toggle">
                    <button
                      className={`preview-toggle-btn ${previewMode === 'rendered' ? 'active' : ''}`}
                      onClick={() => handlePreviewModeChange('rendered')}
                    >
                      Preview
                    </button>
                    <button
                      className={`preview-toggle-btn ${previewMode === 'raw' ? 'active' : ''}`}
                      onClick={() => handlePreviewModeChange('raw')}
                    >
                      Raw
                    </button>
                    <button
                      className={`preview-toggle-btn ${previewMode === 'edit' ? 'active' : ''}`}
                      onClick={() => handlePreviewModeChange('edit')}
                    >
                      Edit
                    </button>
                  </div>
                </div>
                <div className="result-actions">
                  <button
                    onClick={() => setChatOpen(prev => !prev)}
                    className={`chat-toggle-btn ${chatOpen ? 'active' : ''}`}
                  >
                    <ChatIcon />
                    Chat
                  </button>
                  <button onClick={handleCopy} className="copy-btn">
                    {copied ? (
                      <>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                        Copied
                      </>
                    ) : (
                      <>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                        </svg>
                        Copy
                      </>
                    )}
                  </button>
                  <button onClick={handleDownload} className="download-btn">
                    <DownloadIcon />
                    Download .md
                  </button>
                  <button onClick={handleReset} className="reset-btn">
                    New Analysis
                  </button>
              </div>
            </div>

            {llmWarning && (
              <div className="llm-warning">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
                {llmWarning}
              </div>
            )}

            {previewMode === 'rendered' && (
                <div className={`readme-preview ${pendingReadme ? 'pending-preview' : ''}`}>
                  {pendingReadme ? (
                    <DiffPreview oldText={originalReadme} newText={pendingReadme} />
                  ) : (
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{editedReadme || result.readme}</ReactMarkdown>
                  )}
                </div>
              )}
              {previewMode === 'raw' && (
                <div className={`readme-raw ${pendingReadme ? 'pending-preview' : ''}`}>
                  {pendingReadme ? (
                    <DiffPreview oldText={originalReadme} newText={pendingReadme} />
                  ) : (
                    <pre><code>{editedReadme || result.readme}</code></pre>
                  )}
                </div>
              )}
              {previewMode === 'edit' && (
                <div className="readme-editor">
                  <textarea
                    value={pendingReadme || editedReadme}
                    onChange={(e) => {
                      if (pendingReadme) {
                        setPendingReadme(e.target.value)
                      } else {
                        setEditedReadme(e.target.value)
                      }
                    }}
                    spellCheck={false}
                  />
                </div>
              )}
            </div>

            {chatOpen && (
              <div className="chat-panel">
                <div className="chat-header">
                  <ChatIcon />
                  <span>Modify README</span>
                </div>
                {quotaExhausted && (
                  <div className="chat-quota-warning">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                      <line x1="12" y1="9" x2="12" y2="13" />
                      <line x1="12" y1="17" x2="12.01" y2="17" />
                    </svg>
                    <span>AI quota exhausted. Using limited offline mode. Full AI returns tomorrow.</span>
                  </div>
                )}
                <div className="chat-messages">
                  {chatMessages.length === 0 && (
                    <div className="chat-empty">
                      <p>{quotaExhausted ? 'Offline commands available:' : 'Ask me to modify the README'}</p>
                      <div className="chat-suggestions">
                        {quotaExhausted ? (
                          <>
                            <button onClick={() => { setChatInput('What sections are in this README?') }}>List sections</button>
                            <button onClick={() => { setChatInput('Add a badges section at the top') }}>Add badges</button>
                            <button onClick={() => { setChatInput('Remove the License section') }}>Remove section</button>
                            <button onClick={() => { setChatInput('Put Features before Overview') }}>Reorder sections</button>
                            <button onClick={() => { setChatInput("Replace 'Project' with 'My App'") }}>Replace text</button>
                            <button onClick={() => { setChatInput('Make it shorter') }}>Shorten</button>
                            <button onClick={() => { setChatInput('Add a section called Deployment Guide') }}>Add section</button>
                            <button onClick={() => { setChatInput('Expand the Features section') }}>Expand section</button>
                          </>
                        ) : (
                          <>
                            <button onClick={() => { setChatInput('What sections are in this README?') }}>List sections</button>
                            <button onClick={() => { setChatInput('What tech stack is used?') }}>Tech stack?</button>
                            <button onClick={() => { setChatInput('Rewrite the overview to be more professional') }}>Rewrite overview</button>
                            <button onClick={() => { setChatInput('Add a badges section at the top') }}>Add badges</button>
                            <button onClick={() => { setChatInput('Make it shorter and more concise') }}>Shorten</button>
                            <button onClick={() => { setChatInput('Add a section called Deployment Guide') }}>Add section</button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                  {chatMessages.map((msg, i) => (
                    <div key={i} className={`chat-message ${msg.role}`}>
                      <div className="chat-bubble">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                      </div>
                      {msg.hasPending && pendingReadme && (
                        <div className="pending-actions">
                          <button onClick={handleApplyPending} className="dot-btn dot-apply" title="Apply" />
                          <button onClick={handleDiscardPending} className="dot-btn dot-discard" title="Discard" />
                        </div>
                      )}
                    </div>
                  ))}
                  {chatLoading && (
                    <div className="chat-message assistant">
                      <div className="chat-bubble typing">
                        <span className="dot"></span>
                        <span className="dot"></span>
                        <span className="dot"></span>
                      </div>
                    </div>
                  )}
                </div>
                <div className="chat-input-row">
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleChatSend() } }}
                    placeholder="e.g. Add a MIT license badge..."
                    disabled={chatLoading}
                  />
                  <button onClick={handleChatSend} disabled={chatLoading || !chatInput.trim()} className="chat-send-btn">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="22" y1="2" x2="11" y2="13" />
                      <polygon points="22 2 15 22 11 13 2 9 22 2" />
                    </svg>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      <footer className="footer">
        <p>RepoDoc AI &mdash; AI-powered documentation generation</p>
      </footer>
    </div>
  )
}

export default App
