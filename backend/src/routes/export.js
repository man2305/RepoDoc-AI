/**
 * Export Routes
 * POST /api/export — creates a branch, commits README.md, and opens a PR on GitHub
 */

const express = require('express');
const router = express.Router();

const GITHUB_API = 'https://api.github.com';

const headers = (token) => ({
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'Content-Type': 'application/json',
});

async function ghFetch(token, url, options = {}) {
  const resp = await fetch(`${GITHUB_API}${url}`, {
    ...options,
    headers: headers(token),
  });
  const data = await resp.json().catch(() => ({}));
  return { resp, data };
}

function isError(data) {
  return data && (data.message || data.documentation_url);
}

router.post('/export', async (req, res) => {
  const { token, owner, repo, readme, baseBranch, commitMessage } = req.body;

  if (!token || !owner || !repo) {
    return res.status(400).json({ error: 'token, owner, and repo are required' });
  }
  if (!readme || readme.length < 10) {
    return res.status(400).json({ error: 'Invalid README content' });
  }

  try {
    // 1. Verify token + get repo info
    const { resp: userResp, data: userData } = await ghFetch(token, '/user');
    if (!userResp.ok) {
      return res.status(401).json({ error: 'Invalid GitHub token. Create one at https://github.com/settings/tokens with repo scope.' });
    }

    const { resp: repoResp, data: repoData } = await ghFetch(token, `/repos/${owner}/${repo}`);
    if (!repoResp.ok) {
      return res.status(404).json({ error: `Repository ${owner}/${repo} not found or token lacks access.` });
    }

    const base = baseBranch || repoData.default_branch || 'main';

    // 2. Get base branch ref sha
    const { data: refData } = await ghFetch(token, `/git/ref/heads/${base}`);
    if (!refData || !refData.object) {
      return res.status(400).json({ error: `Could not resolve base branch "${base}".` });
    }
    const baseSha = refData.object.sha;

    // 3. Create a new branch
    const branchName = `repodoc-readme-${Date.now()}`;
    const { resp: branchResp, data: branchData } = await ghFetch(token, '/git/refs', {
      method: 'POST',
      body: JSON.stringify({ ref: `refs/heads/${branchName}`, sha: baseSha }),
    });
    if (!branchResp.ok && !(branchData.message || '').includes('already exists')) {
      return res.status(400).json({ error: `Failed to create branch: ${branchData.message || 'unknown error'}` });
    }

    // 4. Create/update README.md
    const content = Buffer.from(readme).toString('base64');
    const { data: putData } = await ghFetch(token, `/repos/${owner}/${repo}/contents/README.md`, {
      method: 'PUT',
      body: JSON.stringify({
        message: commitMessage || 'docs: update README via RepoDoc AI',
        content,
        branch: branchName,
      }),
    });
    if (isError(putData)) {
      return res.status(400).json({ error: `Failed to commit README: ${putData.message}` });
    }

    // 5. Open PR
    const { resp: prResp, data: prData } = await ghFetch(token, `/repos/${owner}/${repo}/pulls`, {
      method: 'POST',
      body: JSON.stringify({
        title: commitMessage || 'docs: update README via RepoDoc AI',
        head: branchName,
        base,
        body: `This README was generated with **RepoDoc AI**. Review the changes and merge if they look good.`,
      }),
    });

    if (!prResp.ok && !isError(prData)) {
      return res.status(400).json({ error: 'Failed to create pull request.' });
    }

    return res.status(200).json({
      success: true,
      prUrl: prData.html_url,
      branch: branchName,
      prNumber: prData.number,
    });
  } catch (err) {
    console.error('Export error:', err.message);
    return res.status(500).json({ error: 'Export failed', message: err.message });
  }
});

module.exports = router;
