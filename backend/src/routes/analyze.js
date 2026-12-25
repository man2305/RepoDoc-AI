/**
 * Analyze Routes
 * POST /api/analyze — accepts a GitHub URL for full documentation generation
 */

const express = require('express');
const { body, validationResult } = require('express-validator');

const router = express.Router();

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
 * Accepts JSON body with { githubUrl }
 * Runs full analysis pipeline and returns generated README
 */
router.post('/analyze',
  (req, res, next) => {
    if (!req.is('application/json')) {
      return res.status(415).json({
        error: 'Unsupported content type',
        message: 'Send a GitHub repository URL in a JSON body'
      });
    }
    next();
  },
  [
    body('githubUrl')
      .isString()
      .bail()
      .trim()
      .notEmpty()
      .withMessage('githubUrl must be a non-empty string')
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
    const { downloadRepo, cleanupTempDir } = require('../utils/repoProcessor');
    const { emitProgress, emitStatus } = require('../utils/progressEvents');
    const { enabled: vectorEnabled, indexRepository } = require('../services/codebaseStore');

    const jobId = req.body.jobId || req.query.jobId || null;
    const onProgress = (message, percent) => {
      if (jobId) emitProgress(jobId, message, percent);
    };

    let projectPath = null;

    try {
      if (!isValidGitHubUrl(req.body.githubUrl)) {
        return res.status(400).json({
          error: 'Invalid URL',
          message: 'Must be a valid GitHub repository URL (e.g., https://github.com/owner/repo)'
        });
      }

      onProgress('Cloning repository...', 2);
      const cloned = await downloadRepo(req.body.githubUrl);
      projectPath = cloned.path;

      // Run analysis
      const analysis = await runAnalysis(projectPath, { onProgress });
      const { llmError } = analysis;

      onProgress('Assembling README...', 92);
      const readme = require('../utils/secretRedaction').redactSecrets(generateReadme(analysis));

      // Source repository is available here, before the temporary checkout is removed.
      // Indexing is optional: documentation generation continues if Atlas is not configured.
      let codebase = null;
      let indexingWarning = null;
      if (vectorEnabled()) {
        try {
          onProgress('Indexing source code for semantic search...', 95);
          codebase = await indexRepository(projectPath, req.body.githubUrl);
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
          stats: analysis.stats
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
      if (projectPath) {
        cleanupTempDir(projectPath);
      }
    }
  }
);

module.exports = router;
