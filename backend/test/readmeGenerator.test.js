'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { generateReadme } = require('../src/utils/readmeGenerator');

test('generateReadme omits empty sections and empty tech-stack groups', () => {
  const readme = generateReadme({
    projectName: 'demo',
    overview: 'A demo service.',
    techStack: { backend: ['Node.js'], frontend: [], other: 'not-a-list' },
  });

  assert.match(readme, /^# demo\n\n## Overview\n\nA demo service\./);
  assert.match(readme, /## Tech Stack\n\n- \*\*backend:\*\* Node\.js/);
  assert.doesNotMatch(readme, /frontend|Features|Detected API Routes|Usage/);
});

test('generateReadme escapes pipes and flattens newlines in table cells', () => {
  const readme = generateReadme({
    projectName: 'demo',
    apiRoutes: [{ method: 'GET', endpoint: '/a|b', file: 'src/a.js\nsrc/b.js' }],
    envVariables: [{ name: 'MODE', purpose: 'fast | slow' }],
  });

  assert.match(readme, /\| GET \| \/a\\\|b \| src\/a\.js src\/b\.js \|/);
  assert.match(readme, /\| MODE \| fast \\\| slow \|/);
});

test('generateReadme renders features, usage and a fenced folder tree', () => {
  const readme = generateReadme({
    projectName: 'demo',
    features: [{ title: 'Health', description: 'Reports health.' }],
    folderTree: 'src/\n  index.js',
    usage: 'npm start',
  });

  assert.match(readme, /## Features\n\n- \*\*Health:\*\* Reports health\./);
  assert.match(readme, /## Project Structure\n\n```text\nsrc\/\n {2}index\.js\n```/);
  assert.match(readme, /## Usage\n\nnpm start$/);
});

test('generateReadme truncates a long folder tree to 5000 characters', () => {
  const readme = generateReadme({ projectName: 'demo', folderTree: 'x'.repeat(6000) });
  const tree = readme.match(/```text\n(x+)\n```/)[1];

  assert.equal(tree.length, 5000);
});
