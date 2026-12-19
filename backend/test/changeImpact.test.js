'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {parseGitHubRepo,recommendSections}=require('../src/routes/changeImpact');
test('GitHub repository URL validation rejects redirect hosts and malicious URLs',()=>{
 assert.deepEqual(parseGitHubRepo('https://github.com/octocat/Hello-World'),{owner:'octocat',repo:'Hello-World'});
 assert.equal(parseGitHubRepo('https://github.com.evil.test/octocat/a'),null);
 assert.equal(parseGitHubRepo('http://github.com/octocat/a'),null);
 assert.equal(parseGitHubRepo('https://evil.test@github.com/octocat/a'),null);
});
test('change impact maps API modifications to documentation sections',()=>{
 const output=recommendSections([{filename:'backend/src/routes/auth.js'},{filename:'backend/package.json'}]);
 assert.ok(output.some(x=>x.section==='API Documentation'));
 assert.ok(output.some(x=>x.section==='Installation / Configuration'));
});
test('change impact does not invent missing changes',()=>assert.deepEqual(recommendSections([]),[]));
