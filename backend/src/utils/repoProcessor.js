/**
 * Repository Processing Utilities
 * Handles cloning and cleaning up repository files
 */

const simpleGit = require('simple-git');
const fs = require('fs');
const path = require('path');
const os = require('os');

const TEMP_BASE = path.join(os.tmpdir(), 'repodoc');

/**
 * Folders to exclude from processing (common non-essential directories)
 */
const EXCLUDED_FOLDERS = [
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  '.next',
  'out',
  'target',
  'vendor',
  '__pycache__',
  '.venv',
  'venv',
  '.env',
  '.idea',
  '.vscode',
  '*.min.js',
  '*.min.css'
];

/**
 * Creates a unique temporary directory for processing
 * @param {string} prefix - Prefix for the directory name
 * @returns {string} Full path to the created temporary directory
 * @throws {Error} If directory creation fails
 */
function createTempDir(prefix = 'repo') {
  const dirName = `${prefix}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  const dirPath = path.join(TEMP_BASE, dirName);
  
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    return dirPath;
  } catch (error) {
    throw new Error(`Failed to create temp directory: ${error.message}`);
  }
}

/**
 * Downloads/clones a GitHub repository into a temporary directory
 * @param {string} url - GitHub repository URL (https://github.com/owner/repo)
 * @returns {Promise<{path: string, name: string}>} Path to cloned repo and repo name
 * @throws {Error} If URL is invalid or clone fails
 */
async function downloadRepo(url) {
  let repoPath;
  
  try {
    // Validate URL format
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.host !== 'github.com' || parsed.username || parsed.password || !/^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?\/?$/.test(parsed.pathname)) {
      throw new Error('Only GitHub repositories are supported');
    }

    // Extract repo name from URL
    const pathParts = parsed.pathname.split('/').filter(Boolean);
    if (pathParts.length < 2) {
      throw new Error('Invalid GitHub URL format');
    }
    const repoName = pathParts[pathParts.length - 1].replace(/\.git$/, '');

    // Create temp directory
    repoPath = createTempDir(repoName);

    // Clone the repository (shallow clone for speed, with Windows long path support)
    const git = simpleGit();
    await git.clone(url, repoPath, [
      '--depth', '1',
      '-c', 'core.longpaths=true'
    ]);

    // Do not let an untrusted clone point file readers outside its own directory.
    const removeSymlinks = dir => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '.git') continue;
        const file = path.join(dir, entry.name);
        if (entry.isSymbolicLink()) fs.unlinkSync(file);
        else if (entry.isDirectory()) removeSymlinks(file);
      }
    };
    removeSymlinks(repoPath);
    return { path: repoPath, name: repoName };
  } catch (error) {
    // Clean up on error
    if (repoPath && fs.existsSync(repoPath)) {
      cleanupTempDir(repoPath);
    }
    throw new Error(`Failed to download repository: ${error.message}`);
  }
}

/**
 * Recursively removes a temporary directory and all its contents
 * @param {string} dirPath - Path to the directory to remove
 * @throws {Error} If removal fails (logs warning but doesn't throw)
 */
function cleanupTempDir(dirPath) {
  try {
    if (fs.existsSync(dirPath)) {
      fs.rmSync(dirPath, { recursive: true, force: true });
      console.log(`Cleaned up temp directory: ${dirPath}`);
    }
  } catch (error) {
    console.error(`Warning: Failed to clean up temp directory ${dirPath}: ${error.message}`);
  }
}

/**
 * Checks if a file/folder should be excluded from processing
 * @param {string} name - Name of the file or folder
 * @returns {boolean} true if the item should be excluded
 */
function isExcluded(name) {
  return EXCLUDED_FOLDERS.some(excluded => {
    if (excluded.startsWith('*')) {
      return name.endsWith(excluded.slice(1));
    }
    return name === excluded;
  });
}

/**
 * Gets a clean folder tree structure with classic tree characters
 * @param {string} dirPath - Root directory to scan
 * @param {string} prefix - Tree prefix for formatting
 * @param {boolean} isLast - Whether this is the last item in its parent
 * @param {number} maxDepth - Maximum recursion depth (default 3)
 * @param {number} maxItems - Maximum items per directory (default 25)
 * @returns {string} Formatted tree string
 */
function getFolderTree(dirPath, prefix = '', isLast = true, maxDepth = 3, maxItems = 25) {
  let result = '';

  try {
    const items = fs.readdirSync(dirPath);
    const filteredItems = items.filter(item => !isExcluded(item));

    const dirs = [];
    const files = [];
    for (const item of filteredItems) {
      try {
        if (fs.statSync(path.join(dirPath, item)).isDirectory()) {
          dirs.push(item);
        } else {
          files.push(item);
        }
      } catch {
        files.push(item);
      }
    }

    const sorted = [...dirs.sort(), ...files.sort()].slice(0, maxItems);

    sorted.forEach((item, index) => {
      const isItemLast = index === sorted.length - 1;
      const connector = isItemLast ? '└── ' : '├── ';
      const itemPath = path.join(dirPath, item);

      try {
        const isDir = fs.statSync(itemPath).isDirectory();

        if (isDir) {
          result += `${prefix}${connector}${item}/\n`;
          if (maxDepth > 1) {
            const newPrefix = prefix + (isItemLast ? '    ' : '│   ');
            result += getFolderTree(itemPath, newPrefix, isItemLast, maxDepth - 1, maxItems);
          }
        } else {
          result += `${prefix}${connector}${item}\n`;
        }
      } catch {
        result += `${prefix}${connector}${item}\n`;
      }
    });

    if (filteredItems.length > maxItems) {
      const more = filteredItems.length - maxItems;
      result += `${prefix}└── ...(${more} more)\n`;
    }
  } catch (error) {
    result += `${prefix}${isLast ? '└── ' : '├── '}[error]\n`;
  }

  return result;
}

module.exports = {
  downloadRepo,
  cleanupTempDir,
  getFolderTree,
  isExcluded,
  createTempDir,
  EXCLUDED_FOLDERS
};