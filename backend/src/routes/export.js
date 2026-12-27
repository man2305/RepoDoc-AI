/**
 * Export Routes
 * POST /api/export — creates a branch, commits README.md, and opens a PR on GitHub
 */
const express = require('express');
const { randomUUID } = require('node:crypto');
const router = express.Router();

const GITHUB_API = 'https://api.github.com';

async function ghFetch(token, url, options = {}) {
  const resp = await fetch(GITHUB_API + url, {
    ...options,
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
  });
  const data = await resp.json().catch(() => ({}));
  return { resp, data };
}

router.post('/export', async (req, res) => {
  const { token, owner, repo, readme, baseBranch, commitMessage } = req.body || {};
  const validName = value => typeof value === 'string' && /^[A-Za-z0-9_.-]+$/.test(value) && value !== '.' && value !== '..';
  if (typeof token !== 'string' || !token.trim() || !validName(owner) || !validName(repo)) {
    return res.status(400).json({ error: 'Valid token, owner, and repo are required' });
  }
  if (typeof readme !== 'string' || readme.trim().length < 10 || readme.length > 120000) {
    return res.status(400).json({ error: 'Invalid README content' });
  }
  if ((baseBranch != null && typeof baseBranch !== 'string') ||
      (commitMessage != null && typeof commitMessage !== 'string')) {
    return res.status(400).json({ error: 'Invalid branch or commit message' });
  }

  const repoPath = '/repos/' + encodeURIComponent(owner) + '/' + encodeURIComponent(repo);
  let branchName;
  try {
    const { resp: userResp } = await ghFetch(token, '/user');
    if (!userResp.ok) {
      return res.status(401).json({ error: 'Could not authenticate with GitHub.' });
    }

    const { resp: repoResp, data: repoData } = await ghFetch(token, repoPath);
    if (!repoResp.ok) {
      return res.status(404).json({ error: 'Repository not found or token lacks access.' });
    }

    const base = baseBranch?.trim() || repoData.default_branch || 'main';
    // Encode each branch segment, retaining slashes in branch names.
    if (base.split('/').some(part => !part || part === '.' || part === '..')) {
      return res.status(400).json({ error: 'Invalid base branch' });
    }
    const encodedBase = base.split('/').map(encodeURIComponent).join('/');
    const { resp: refResp, data: refData } = await ghFetch(token, repoPath + '/git/ref/heads/' + encodedBase);
    if (!refResp.ok || !refData.object?.sha) {
      return res.status(400).json({ error: 'Could not resolve base branch.' });
    }

    // An update requires the existing README blob SHA; a new file does not.
    const { resp: existingResp, data: existing } = await ghFetch(token, repoPath + '/contents/README.md?ref=' + encodeURIComponent(refData.object.sha));
    if (existingResp.status !== 404 && (!existingResp.ok || !existing.sha || existing.type !== 'file')) {
      return res.status(400).json({ error: 'Could not read the existing README.' });
    }

    const candidate = 'repodoc-readme-' + randomUUID();
    const { resp: branchResp } = await ghFetch(token, repoPath + '/git/refs', {
      method: 'POST',
      body: JSON.stringify({ ref: 'refs/heads/' + candidate, sha: refData.object.sha }),
    });
    if (!branchResp.ok) {
      return res.status(400).json({ error: 'Failed to create branch.' });
    }
    branchName = candidate;

    const message = commitMessage?.trim() || 'docs: update README via RepoDoc AI';
    const { resp: putResp } = await ghFetch(token, repoPath + '/contents/README.md', {
      method: 'PUT',
      body: JSON.stringify({
        message,
        content: Buffer.from(readme).toString('base64'),
        branch: branchName,
        ...(existingResp.ok ? { sha: existing.sha } : {}),
      }),
    });
    if (!putResp.ok) {
      return res.status(400).json({ error: 'Failed to commit README.', branch: branchName });
    }

    const { resp: prResp, data: prData } = await ghFetch(token, repoPath + '/pulls', {
      method: 'POST',
      body: JSON.stringify({
        title: message,
        head: branchName,
        base,
        body: 'This README was generated with **RepoDoc AI**. Review the changes and merge if they look good.',
      }),
    });
    if (!prResp.ok || typeof prData.html_url !== 'string' || !Number.isInteger(prData.number)) {
      return res.status(400).json({ error: 'Failed to create pull request.', branch: branchName });
    }

    return res.status(200).json({
      success: true,
      prUrl: prData.html_url,
      branch: branchName,
      prNumber: prData.number,
    });
  } catch {
    console.error('Export request failed');
    return res.status(500).json({ error: 'Export failed', ...(branchName ? { branch: branchName } : {}) });
  }
});

module.exports = router;
