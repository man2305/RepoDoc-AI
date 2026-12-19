'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {isAllowedOrigin,OFFICIAL_FRONTEND,OFFICIAL_VERCEL_FRONTEND}=require('../src/utils/corsOrigins');

test('official frontend can call the backend',()=>{
 assert.equal(isAllowedOrigin(OFFICIAL_FRONTEND),true);
 assert.equal(isAllowedOrigin('https://unrelated.onrender.com'),false);
 assert.equal(isAllowedOrigin('https://repodoc-ai-frontend.onrender.com.evil.example'),false);
});
test('preserves configured Vercel and local origins exactly',()=>{
 const configured='https://my-project.vercel.app,http://localhost:5173';
 assert.equal(isAllowedOrigin('https://my-project.vercel.app',configured),true);
 assert.equal(isAllowedOrigin('http://localhost:5173',configured),true);
 assert.equal(isAllowedOrigin('https://other-project.vercel.app',configured),false);
 assert.equal(isAllowedOrigin('https://evil.com',configured),false);
 assert.equal(isAllowedOrigin('https://my-project.vercel.app/path',configured),false);
 assert.equal(isAllowedOrigin(undefined,configured),true);
});

test('exact Vercel production domain is allowed while lookalikes are denied',()=>{
  assert.equal(isAllowedOrigin(OFFICIAL_VERCEL_FRONTEND),true);
  assert.equal(isAllowedOrigin('https://repo-doc-ai.vercel.app.evil.example'),false);
  assert.equal(isAllowedOrigin('https://repo-doc-ai.vercel.app.attacker.org'),false);
  assert.equal(isAllowedOrigin('https://other-project.vercel.app'),false);
});
