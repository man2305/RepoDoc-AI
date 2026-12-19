'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const AdmZip=require('adm-zip');
const {detectIntent}=require('../src/utils/chatModifier');
const {downloadRepo,extractZip,cleanupTempDir}=require('../src/utils/repoProcessor');

test('codebase explanation questions are not README edits',()=>{
 assert.equal(detectIntent('How do I change authentication?'),'question');
 assert.equal(detectIntent('Where is auth implemented?'),'question');
 assert.equal(detectIntent('Find the login middleware'),'question');
 assert.equal(detectIntent('Can you add an API section?'),'modification');
 assert.equal(detectIntent('Update the installation steps'),'modification');
});
test('rejects GitHub-like malicious hosts before cloning',async()=>{
 await assert.rejects(downloadRepo('https://github.com.evil.example/user/repo'),/Only GitHub repositories/);
 await assert.rejects(downloadRepo('http://github.com/user/repo'),/Only GitHub repositories/);
 await assert.rejects(downloadRepo('https://github.com@evil.example/user/repo'),/Only GitHub repositories/);
});
test('accepts a small valid ZIP and removes extracted files',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'repodoc-zip-test-'));
 let extracted;
 try{
  const zip=new AdmZip();
  zip.addFile('src/index.js',Buffer.from('export const ok = true;\n'));
  const archive=path.join(root,'sample.zip');
  zip.writeZip(archive);
  extracted=extractZip(archive);
  assert.equal(fs.readFileSync(path.join(extracted.path,'src','index.js'),'utf8'),'export const ok = true;\n');
 }finally{
  if(extracted)cleanupTempDir(extracted.path);
  fs.rmSync(root,{recursive:true,force:true});
 }
});
test('rejects excessive ZIP entry counts',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'repodoc-zip-test-'));
 try{
  const zip=new AdmZip();
  for(let i=0;i<1501;i++)zip.addFile('file'+i+'.txt',Buffer.from('x'));
  const archive=path.join(root,'many.zip');
  zip.writeZip(archive);
  assert.throws(()=>extractZip(archive),/too many entries/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
