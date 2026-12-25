'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {collectSourceFiles,chunkSourceFile,buildCodeChunks}=require('../src/utils/codeChunks');

test('filters symlinks and secret files before indexing',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'repodoc-test-'));
 try {
  fs.writeFileSync(path.join(root,'.env'),'SECRET=abc');
  fs.writeFileSync(path.join(root,'good.js'),'function useful(){return 123;}');
  fs.mkdirSync(path.join(root,'node_modules'));
  fs.writeFileSync(path.join(root,'node_modules','ignore.js'),'ignore me');
  fs.symlinkSync(path.join(root,'good.js'),path.join(root,'linked.js'));
  assert.deepEqual(collectSourceFiles(root).map(f=>f.path),['good.js']);
 } finally {fs.rmSync(root,{recursive:true,force:true});}
});
test('keeps source line numbers for each chunk',()=>{
 const file={path:'api.js',language:'js',hash:'x',content:Array.from({length:115},(_,i)=>'const line'+i+' = '+i+';').join('\n')};
 const chunks=chunkSourceFile(file,{maxLines:40,overlapLines:4});
 assert.ok(chunks.length>=3);
 assert.equal(chunks[0].startLine,1);
 assert.equal(chunks[0].endLine,40);
 assert.ok(chunks[1].startLine<chunks[0].endLine);
 assert.ok(chunks.every(c=>c.endLine>=c.startLine));
});
test('chunking is deterministic and capped',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'repodoc-test-'));
 try {
  fs.writeFileSync(path.join(root,'app.ts'),Array.from({length:300},(_,i)=>'function f'+i+'() { return '+i+'; }').join('\n'));
  const a=buildCodeChunks(root,{maxChunks:2});
  const b=buildCodeChunks(root,{maxChunks:2});
  assert.ok(a.length>0 && a.length<=2, 'chunk limit is respected');
  assert.deepEqual(a,b);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('chunk cap indexes application source before tests and docs',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'repodoc-priority-'));
 try{
  fs.mkdirSync(path.join(root,'docs'));fs.mkdirSync(path.join(root,'src'));
  fs.writeFileSync(path.join(root,'docs','guide.md'),'# Guide\n'.repeat(20));
  fs.writeFileSync(path.join(root,'src','main.js'),'function main(){return 1;}\n'.repeat(20));
  const chunks=buildCodeChunks(root,{maxChunks:1});
  assert.equal(chunks[0].path,'src/main.js');
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('chunk character budget preserves the original line range and late evidence',()=>{
 const {MAX_CHUNK_CHARS}=require('../src/utils/codeChunks');
 const lines=Array.from({length:90},(_,i)=>'const value'+i+' = "'+'x'.repeat(100)+'";');
 const chunks=chunkSourceFile({path:'long.js',language:'js',hash:'x',content:lines.join('\n')});
 assert.ok(chunks.every(c=>c.content.length<=MAX_CHUNK_CHARS));
 for(const chunk of chunks)assert.equal(chunk.content,lines.slice(chunk.startLine-1,chunk.endLine).join('\n'));
 assert.equal(chunks.at(-1).endLine,90);
});
