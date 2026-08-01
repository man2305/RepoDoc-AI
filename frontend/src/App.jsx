import { useState, useCallback, useEffect, useRef } from 'react'
import { useDropzone } from 'react-dropzone'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import DiffPreview from './components/DiffPreview'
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

const KeyIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4" />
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

const STORAGE_KEY = 'repodoc-readme'
const STORAGE_EXPIRY_MS = 6 * 60 * 1000

function loadSavedReadme() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const saved = JSON.parse(raw)
    if (Date.now() - saved.timestamp > STORAGE_EXPIRY_MS) {
      localStorage.removeItem(STORAGE_KEY)
      return null
    }
    return saved
  } catch {
    localStorage.removeItem(STORAGE_KEY)
    return null
  }
}

function App() {
  const [mode, setMode] = useState('url')
  const [githubUrl, setGithubUrl] = useState('')
  const [zipFile, setZipFile] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const saved = loadSavedReadme()
  const [result, setResult] = useState(saved ? { readme: saved.readme } : null)
  const [template, setTemplate] = useState('professional')
  const [progress, setProgress] = useState('')
  const [theme, setTheme] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('repodoc-theme') || 'light'
    }
    return 'light'
  })
  const [previewMode, setPreviewMode] = useState('rendered')
  const [editedReadme, setEditedReadme] = useState(saved ? saved.editedReadme || '' : '')
  const [pendingReadme, setPendingReadme] = useState('')
  const [oldReadmeForDiff, setOldReadmeForDiff] = useState('')
  const [copied, setCopied] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)
  const [chatMessages, setChatMessages] = useState([])
  const [chatInput, setChatInput] = useState('')
  const [chatLoading, setChatLoading] = useState(false)
  const [llmWarning, setLlmWarning] = useState('')
  const [quotaExhausted, setQuotaExhausted] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportState, setExportState] = useState({ token: '', owner: '', repo: '', branch: '' })
  const [exportLoading, setExportLoading] = useState(false)
  const [exportResult, setExportResult] = useState(null)
  const [exportError, setExportError] = useState('')
  const [aiOpen, setAiOpen] = useState(false)
  const [aiProvider, setAiProvider] = useState(() => {
    if (typeof window !== 'undefined') return localStorage.getItem('repodoc-ai-provider') || 'openrouter'
    return 'openrouter'
  })
  const [aiApiKey, setAiApiKey] = useState(() => {
    if (typeof window !== 'undefined') return localStorage.getItem('repodoc-ai-api-key') || ''
    return ''
  })
  const chatMessagesRef = useRef(null)

  useEffect(() => {
    if (chatMessagesRef.current) {
      chatMessagesRef.current.scrollTop = chatMessagesRef.current.scrollHeight
    }
  }, [chatMessages, chatLoading])

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('repodoc-theme', theme)
  }, [theme])

  useEffect(() => {
    localStorage.setItem('repodoc-ai-provider', aiProvider)
    localStorage.setItem('repodoc-ai-api-key', aiApiKey)
  }, [aiProvider, aiApiKey])

  const llmConfig = () => {
    const key = aiApiKey.trim()
    if (!key) return {}
    return { provider: aiProvider, apiKey: key }
  }

  useEffect(() => {
    if (result?.readme) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        readme: result.readme,
        editedReadme,
        timestamp: Date.now(),
      }))
    }
  }, [result, editedReadme])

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

    // Connect WebSocket for real progress updates
    const jobId = (crypto.randomUUID && crypto.randomUUID()) || `job-${Date.now()}`
    let ws = null
    try {
      const wsUrl = (API_BASE || window.location.origin).replace(/^http/, 'ws') + `/ws?jobId=${jobId}`
      ws = new WebSocket(wsUrl)
      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data)
          if (data.type === 'progress' && data.message) {
            setProgress(data.message)
          }
        } catch {}
      }
      ws.onerror = () => { ws = null }
    } catch {
      ws = null
    }

    try {
      let response
      if (mode === 'url') {
        if (!githubUrl.trim()) {
          throw new Error('Please enter a GitHub URL')
        }
        response = await fetch(`${API_BASE}/api/analyze`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ githubUrl: githubUrl.trim(), template, jobId, ...llmConfig() }),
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
        formData.append('jobId', jobId)
        if (aiApiKey.trim()) {
          formData.append('provider', aiProvider)
          formData.append('apiKey', aiApiKey.trim())
        }
        response = await fetch(`${API_BASE}/api/analyze`, {
          method: 'POST',
          body: formData,
          signal: controller.signal
        })
      }

      clearTimeout(timeoutId)

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || data.error || 'Analysis failed')
      }

      if (!data.success) {
        throw new Error(data.message || 'Analysis did not complete successfully')
      }

      setResult(data)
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
      if (ws) ws.close()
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
    setOldReadmeForDiff('')
    setChatOpen(false)
    setChatMessages([])
    setChatInput('')
    setLlmWarning('')
    setQuotaExhausted(false)
    setExportOpen(false)
    setExportResult(null)
    setExportError('')
    localStorage.removeItem(STORAGE_KEY)
  }

  const openExport = () => {
    setExportResult(null)
    setExportError('')
    setExportState({
      token: '',
      owner: '',
      repo: '',
      branch: '',
    })
    setExportOpen(true)
  }

  const handleExport = async () => {
    const { token, owner, repo, branch } = exportState
    if (!token || !owner || !repo) {
      setExportError('Token, owner, and repo are required.')
      return
    }
    const content = previewMode === 'edit' ? editedReadme : result?.readme
    if (!content) return

    setExportLoading(true)
    setExportError('')
    setExportResult(null)

    try {
      const response = await fetch(`${API_BASE}/api/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          owner: owner.trim(),
          repo: repo.trim(),
          readme: content,
          baseBranch: branch.trim(),
          commitMessage: 'docs: update README via RepoDoc AI',
        }),
      })
      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error || data.message || 'Export failed')
      }
      setExportResult(data)
    } catch (err) {
      setExportError(err.message)
    } finally {
      setExportLoading(false)
    }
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

    const streamId = Date.now()

    const updateStreamingMessage = (content) => {
      setChatMessages(prev => prev.map(m =>
        m.id === streamId ? { ...m, content } : m
      ))
    }

    try {
      const response = await fetch(`${API_BASE}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          readme: currentReadme,
          message: msg,
          fileContext: result?.analysis?.fileContext || {},
          ...llmConfig(),
        }),
      })

      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        throw new Error(data.message || data.error || 'Chat failed')
      }

      setChatMessages(prev => [...prev, {
        id: streamId,
        role: 'assistant',
        content: '',
        streaming: true,
      }])

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let content = ''
      let responseType = 'answer'
      let gotFinal = false

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })

        let idx
        while ((idx = buffer.indexOf('\n\n')) !== -1) {
          const event = buffer.slice(0, idx)
          buffer = buffer.slice(idx + 2)
          const line = event.trim()
          if (!line.startsWith('data:')) continue
          const payload = line.slice(5).trim()
          if (!payload) continue

          if (payload === '[DONE]') continue

          try {
            const data = JSON.parse(payload)

            if (data.type) {
              responseType = data.type
            }
            if (data.token) {
              content += data.token
              updateStreamingMessage(content)
            }
            if (data.error) {
              gotFinal = true
              updateStreamingMessage(`Error: ${data.error}`)
              break
            }
            if (data.final) {
              gotFinal = true
              const modified = data.final || content
              if (modified.length < 50 || !modified.includes('#')) {
                updateStreamingMessage('The AI returned an incomplete response. Please try again.')
              } else {
                setOldReadmeForDiff(currentReadme)
                setPendingReadme(modified)
                updateStreamingMessage('Here\'s the proposed change. Review the diff below, then Apply or Discard.')
                setChatMessages(prev => prev.map(m =>
                  m.id === streamId ? { ...m, hasPending: true, streaming: false } : m
                ))
                setPreviewMode('diff')
              }
            }
            if (data.done) {
              gotFinal = true
            }
          } catch {}
        }
        if (gotFinal) break
      }

      if (!gotFinal && responseType === 'answer' && content.trim()) {
        updateStreamingMessage(content)
      }
    } catch (err) {
      setChatMessages(prev => prev.map(m =>
        m.id === streamId ? { ...m, content: `Error: ${err.message}`, streaming: false } : m
      ).concat(prev.some(m => m.id === streamId) ? [] : [{ role: 'assistant', content: `Error: ${err.message}` }]))
    } finally {
      setChatLoading(false)
    }
  }

  const handleApplyPending = () => {
    setEditedReadme(pendingReadme)
    setPendingReadme('')
    setOldReadmeForDiff('')
    setPreviewMode('rendered')
    setChatMessages(prev => [...prev, { role: 'user', content: 'Applied' }])
  }

  const handleDiscardPending = () => {
    setPendingReadme('')
    setOldReadmeForDiff('')
    setPreviewMode('rendered')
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
              className={`key-btn ${aiApiKey.trim() ? 'has-key' : ''}`}
              onClick={() => setAiOpen(true)}
              aria-label="AI API key"
              title={aiApiKey.trim() ? 'Change AI API key' : 'Set your own AI API key (optional)'}
            >
              <KeyIcon />
            </button>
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
                    {pendingReadme && (
                      <button
                        className={`preview-toggle-btn ${previewMode === 'diff' ? 'active' : ''}`}
                        onClick={() => setPreviewMode('diff')}
                      >
                        Diff
                      </button>
                    )}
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
                  <button onClick={openExport} className="export-btn" title="Create a pull request with this README on GitHub">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="16 3 21 3 21 8" />
                      <line x1="4" y1="20" x2="20" y2="4" />
                      <polyline points="21 16 21 21 16 21" />
                      <line x1="15" y1="15" x2="21" y2="21" />
                      <line x1="4" y1="4" x2="9" y2="9" />
                    </svg>
                    Export to GitHub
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
                <div className="readme-preview">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{editedReadme || result.readme}</ReactMarkdown>
                </div>
              )}
              {previewMode === 'raw' && (
                <div className="readme-raw">
                  <pre><code>{editedReadme || result.readme}</code></pre>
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
              {previewMode === 'diff' && pendingReadme && (
                <DiffPreview
                  oldText={oldReadmeForDiff || editedReadme || result?.readme || ''}
                  newText={pendingReadme}
                />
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
                    <button className="quota-key-link" onClick={() => setAiOpen(true)}>Add your own API key</button>
                  </div>
                )}
                <div className="chat-messages" ref={chatMessagesRef}>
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
                    <div key={msg.id || i} className={`chat-message ${msg.role}`}>
                      <div className={`chat-bubble ${msg.streaming ? 'streaming' : ''}`}>
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                        {msg.streaming && <span className="stream-cursor"></span>}
                      </div>
                      {msg.hasPending && pendingReadme && (
                        <div className="pending-actions">
                          <button onClick={handleApplyPending} className="dot-btn dot-apply" title="Apply" />
                          <button onClick={handleDiscardPending} className="dot-btn dot-discard" title="Discard" />
                        </div>
                      )}
                    </div>
                  ))}
                  {chatLoading && !chatMessages.some(m => m.streaming) && (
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

      {exportOpen && (
        <div className="modal-overlay" onClick={() => !exportLoading && setExportOpen(false)}>
          <div className="export-modal" onClick={(e) => e.stopPropagation()}>
            <div className="export-modal-header">
              <h3>Export to GitHub</h3>
              <button
                className="export-modal-close"
                onClick={() => setExportOpen(false)}
                disabled={exportLoading}
              >
                &times;
              </button>
            </div>

            {exportResult ? (
              <div className="export-success">
                <p>README committed to branch <code>{exportResult.branch}</code>.</p>
                {exportResult.prUrl && (
                  <a href={exportResult.prUrl} target="_blank" rel="noreferrer" className="export-pr-link">
                    Open Pull Request
                  </a>
                )}
                <button className="export-modal-done" onClick={() => setExportOpen(false)}>
                  Done
                </button>
              </div>
            ) : (
              <>
                <p className="export-hint">
                  Enter a GitHub token with <code>repo</code> scope to create a pull request with this README.
                  Create one at <a href="https://github.com/settings/tokens" target="_blank" rel="noreferrer">github.com/settings/tokens</a>.
                </p>
                <input
                  type="password"
                  className="export-input"
                  placeholder="GitHub token (PAT)"
                  value={exportState.token}
                  onChange={(e) => setExportState(s => ({ ...s, token: e.target.value }))}
                />
                <div className="export-row">
                  <input
                    type="text"
                    className="export-input"
                    placeholder="Owner (user or org)"
                    value={exportState.owner}
                    onChange={(e) => setExportState(s => ({ ...s, owner: e.target.value }))}
                  />
                  <input
                    type="text"
                    className="export-input"
                    placeholder="Repo name"
                    value={exportState.repo}
                    onChange={(e) => setExportState(s => ({ ...s, repo: e.target.value }))}
                  />
                </div>
                <input
                  type="text"
                  className="export-input"
                  placeholder="Base branch (default: repo default)"
                  value={exportState.branch}
                  onChange={(e) => setExportState(s => ({ ...s, branch: e.target.value }))}
                />
                {exportError && <div className="export-error">{exportError}</div>}
                <button className="export-submit" onClick={handleExport} disabled={exportLoading}>
                  {exportLoading ? 'Creating pull request...' : 'Create Pull Request'}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {aiOpen && (
        <div className="modal-overlay" onClick={() => setAiOpen(false)}>
          <div className="export-modal" onClick={(e) => e.stopPropagation()}>
            <div className="export-modal-header">
              <h3>AI API Key (optional)</h3>
              <button
                className="export-modal-close"
                onClick={() => setAiOpen(false)}
              >
                &times;
              </button>
            </div>
            <p className="export-hint">
              Bring your own key to use your own AI quota. It is stored only in your browser
              (localStorage) and sent directly to the AI provider — it is never saved on our server.
            </p>
            <select
              className="export-input"
              value={aiProvider}
              onChange={(e) => setAiProvider(e.target.value)}
            >
              <option value="openrouter">OpenRouter</option>
              <option value="gemini">Google Gemini</option>
            </select>
            <input
              type="password"
              className="export-input"
              placeholder={`${aiProvider === 'openrouter' ? 'OpenRouter' : 'Google Gemini'} API key`}
              value={aiApiKey}
              onChange={(e) => setAiApiKey(e.target.value)}
            />
            {aiProvider === 'openrouter' ? (
              <p className="export-hint">
                Get a key at{' '}
                <a href="https://openrouter.ai/keys" target="_blank" rel="noreferrer">openrouter.ai/keys</a>
              </p>
            ) : (
              <p className="export-hint">
                Get a key at{' '}
                <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com/apikey</a>
              </p>
            )}
            <button className="export-submit" onClick={() => setAiOpen(false)}>
              {aiApiKey.trim() ? 'Save key' : 'Close'}
            </button>
          </div>
        </div>
      )}

      <footer className="footer">
        <p>RepoDoc AI &mdash; AI-powered documentation generation</p>
      </footer>
    </div>
  )
}

export default App
