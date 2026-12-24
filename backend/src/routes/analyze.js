/**
 * Analyze Routes
 * POST /api/analyze — accepts GitHub URL or ZIP upload for full documentation generation
 */

const express = require('express');
const multer = require('multer');
const fs = require('fs');
const { body, validationResult } = require('express-validator');
const path = require('path');

const router = express.Router();

const MAX_SIZE_MB = parseInt(process.env.MAX_UPLOAD_SIZE_MB) || 50;
const MAX_SIZE_BYTES = MAX_SIZE_MB * 1024 * 1024;

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, path.join(__dirname, '../../temp/uploads'));
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, uniqueSuffix + '-' + file.originalname);
  }
});

const fileFilter = (req, file, cb) => {
  if (file.mimetype === 'application/zip' ||
      file.mimetype === 'application/x-zip-compressed' ||
      file.mimetype === 'application/octet-stream' ||
      file.originalname.endsWith('.zip')) {
    cb(null, true);
  } else {
    cb(new Error('Only ZIP files are allowed'), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: MAX_SIZE_BYTES }
});

/**
 * Validates a GitHub URL format
 * @param {string} url - The URL to validate
 * @returns {boolean} true if valid GitHub URL
 */
function isValidGitHubUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' &&
           parsed.host === 'github.com' &&
           !parsed.username && !parsed.password &&
           !parsed.search && !parsed.hash &&
           /^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?\/?$/.test(parsed.pathname);
  } catch {
    return false;
  }
}

/**
 * POST /api/analyze
 * Accepts JSON body with { githubUrl, template } or multipart form with ZIP file
 * Runs full analysis pipeline and returns generated README
 */
router.post('/analyze',
  (req, res, next) => {
    if (req.headers['content-type']?.includes('multipart/form-data')) {
      upload.single('repo')(req, res, (err) => {
        if (err) {
          if (err instanceof multer.MulterError) {
            if (err.code === 'LIMIT_FILE_SIZE') {
              return res.status(413).json({
                error: 'File too large',
                message: `Maximum file size is ${process.env.MAX_UPLOAD_SIZE_MB || 50}MB`
              });
            }
            return res.status(400).json({
              error: 'Upload error',
              message: err.message
            });
          }
          return res.status(400).json({
            error: 'Invalid file',
            message: err.message
          });
        }
        next();
      });
    } else {
      next();
    }
  },
  [
    body('githubUrl')
      .optional()
      .isString()
      .trim()
      .notEmpty()
      .withMessage('githubUrl must be a non-empty string'),
    body('template')
      .optional()
      .isIn(['professional', 'opensource', 'minimal'])
      .withMessage('template must be professional, opensource, or minimal')
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation failed',
        details: errors.array().map(e => e.msg)
      });
    }

    const { runAnalysis } = require('../utils/analysisPipeline');
    const { generateReadme } = require('../utils/readmeGenerator');
    const { downloadRepo, extractZip, cleanupTempDir } = require('../utils/repoProcessor');
    const { emitProgress, emitStatus } = require('../utils/progressEvents');
    const { enabled: vectorEnabled, indexRepository } = require('../services/codebaseStore');

    const jobId = req.body.jobId || req.query.jobId || null;
    const onProgress = (message, percent) => {
      if (jobId) emitProgress(jobId, message, percent);
    };

    let projectPath = null;
    let isTempDir = false;

    try {
      // Determine input source
      if (req.file) {
        // ZIP upload
        onProgress('Extracting ZIP archive...', 3);
        const extracted = extractZip(req.file.path);
        projectPath = extracted.path;
        isTempDir = true;

        // Clean up uploaded ZIP
        try { fs.unlinkSync(req.file.path); } catch {}
      } else if (req.body.githubUrl) {
        // GitHub URL
        if (!isValidGitHubUrl(req.body.githubUrl)) {
          return res.status(400).json({
            error: 'Invalid URL',
            message: 'Must be a valid GitHub repository URL (e.g., https://github.com/owner/repo)'
          });
        }

        onProgress('Cloning repository...', 2);
        const cloned = await downloadRepo(req.body.githubUrl);
        projectPath = cloned.path;
        isTempDir = true;
      } else {
        return res.status(400).json({
          error: 'Missing input',
          message: 'Provide either githubUrl in JSON body or upload a ZIP file'
        });
      }

      // Run analysis
      const template = req.body.template || 'professional';
      let analysis;
      let llmError = null;

      try {
        analysis = await runAnalysis(projectPath, { onProgress });
      } catch (err) {
        if (err.message?.includes('429') || err.message?.includes('quota') || err.message?.includes('Too Many Requests')) {
          llmError = 'LLM API quota exhausted. README generated using deterministic analysis.';
          analysis = await runAnalysis(projectPath, { skipLlm: true, onProgress });
        } else {
          throw err;
        }
      }

      onProgress('Assembling README...', 92);
      const readme = require('../utils/secretRedaction').redactSecrets(generateReadme(analysis, template));

      // Source repository is available here, before the temporary checkout is removed.
      // Indexing is optional: documentation generation continues if Atlas is not configured.
      let codebase = null;
      let indexingWarning = null;
      if (vectorEnabled()) {
        try {
          onProgress('Indexing source code for semantic search...', 95);
          codebase = await indexRepository(projectPath, req.body.githubUrl || null);
        } catch (indexError) {
          console.error('Codebase indexing failed');
          indexingWarning = 'Codebase search unavailable; README generation succeeded.';
        }
      } else {
        indexingWarning = 'Configure MongoDB Atlas and Gemini embeddings to enable codebase Q&A.';
      }
      onProgress('Done', 100);
      if (jobId) emitStatus(jobId, 'done', 'Analysis complete');

      // Return results
      return res.status(200).json({
        success: true,
        readme,
        llmError,
        codebase,
        indexingWarning,
        analysis: {
          projectName: analysis.projectName,
          techStack: analysis.techStack,
          features: analysis.features,
          apiRoutes: analysis.apiRoutes,
          envVariables: analysis.envVariables,
          stats: analysis.stats,
          fileContext: analysis.fileContext
        }
      });

    } catch (error) {
      console.error('Analysis request failed');
      if (jobId) emitStatus(jobId, 'error', error.message || 'Analysis failed');
      return res.status(500).json({
        error: 'Analysis failed',
        message: error.message || 'An unexpected error occurred'
      });
    } finally {
      // Always clean up temp directory
      if (isTempDir && projectPath) {
        cleanupTempDir(projectPath);
      }
    }
  }
);

module.exports = router;