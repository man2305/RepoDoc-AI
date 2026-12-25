'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {redactSecrets,SENSITIVE_PATH} = require('./secretRedaction');

const DEFAULT_MAX_CHUNKS = 120;
const MAX_CHUNK_CHARS = 3600;
const EXTENSIONS = new Set(['.js','.jsx','.ts','.tsx','.py','.java','.go','.rs','.cpp','.cc','.c','.h','.hpp','.cs','.rb','.php','.vue','.svelte','.md','.json','.yaml','.yml']);
// evaluation/ is excluded so benchmark questions and results are not indexed
// as if they were application code (retrieval pollution and answer leakage).
const IGNORED = new Set(['.git','node_modules','dist','build','.next','coverage','vendor','target','.venv','venv','__pycache__','.idea','.cache','out','evaluation']);
const BOUNDARY = /^\s*(?:export\s+)?(?:async\s+)?(?:function|class|interface|type|def|async\s+def|public\s+class|private\s+class)\b|^\s*(?:export\s+)?(?:const|let)\s+\w+\s*=\s*(?:async\s*)?\(|^\s*(?:app|router)\.(?:get|post|put|patch|delete)\s*\(/;

function collectSourceFiles(root, options = {}) {
  const maxFiles = Math.min(Number(options.maxFiles) || 400, 1000);
  const maxBytes = Math.min(Number(options.maxBytes) || 2 * 1024 * 1024, 10 * 1024 * 1024);
  const maxFileBytes = 80 * 1024;
  let consumed = 0;
  const files = [];
  const visit = (dir, depth) => {
    if (depth > 12 || files.length >= maxFiles || consumed >= maxBytes) return;
    let entries;
    try { entries = fs.readdirSync(dir, {withFileTypes: true}).sort((a,b)=>a.name.localeCompare(b.name)); }
    catch { return; }
    for (const entry of entries) {
      if (files.length >= maxFiles || consumed >= maxBytes) break;
      if (entry.isSymbolicLink()) continue;
      const absolute = path.join(dir, entry.name);
      const relative = path.relative(root, absolute).split(path.sep).join('/');
      if (entry.isDirectory()) {
        if (!IGNORED.has(entry.name)) visit(absolute,depth+1);
        continue;
      }
      if (!entry.isFile() || SENSITIVE_PATH.test(relative) || /^(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)$/i.test(entry.name)) continue;
      if (!EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
      let stat;
      try { stat=fs.statSync(absolute); } catch { continue; }
      if (stat.size>maxFileBytes || stat.size===0 || consumed+stat.size>maxBytes) continue;
      let content;
      try { content=fs.readFileSync(absolute,'utf8'); } catch { continue; }
      if (content.includes('\0')) continue;
      content = redactSecrets(content);
      consumed += stat.size;
      files.push({ path: relative, content, language: path.extname(relative).slice(1), hash: crypto.createHash('sha256').update(content).digest('hex') });
    }
  };
  visit(root,0);
  return files;
}

function chunkSourceFile(file, options = {}) {
  // 60-line chunks: on the benchmark repo this raised labelled-evidence
  // coverage at cap 120 from 22/32 to 28/32 versus 45-line chunks.
  const maxLines = Math.max(18,Math.min(Number(options.maxLines)||60,100));
  const overlap = Math.max(0, Math.min(Number.isFinite(Number(options.overlapLines)) ? Math.floor(Number(options.overlapLines)) : 8,Math.floor(maxLines/4)));
  const lines = file.content.replace(/\r\n/g,'\n').split('\n');
  const chunks = [];
  let start=0;
  while(start<lines.length) {
    // Keep each chunk within the evidence/embedding budget, not just a line count.
    let end=start, chars=0;
    while(end<lines.length && end-start<maxLines){
      const size=lines[end].length+(end>start?1:0);
      if(end>start && chars+size>MAX_CHUNK_CHARS)break;
      chars+=size;
      end++;
    }
    if(end<lines.length){
      const begin=Math.max(start+15,end-12);
      for(let i=end-1;i>=begin;i--){
        if(BOUNDARY.test(lines[i])){end=i;break;}
      }
    }
    if(end<=start) end=Math.min(lines.length,start+maxLines);
    const content=lines.slice(start,end).join('\n').slice(0,MAX_CHUNK_CHARS);
    if(content.trim().length>=16) {
      chunks.push({ path:file.path,language:file.language, startLine:start+1,endLine:end,
        content, fileHash:file.hash, hash:crypto.createHash('sha256').update(file.path+':'+(start+1)+':'+content).digest('hex') });
    }
    if(end===lines.length)break;
    start=end-Math.min(overlap,Math.floor((end-start)/4));
  }
  return chunks;
}

function buildCodeChunks(root, options={}) {
  const maxChunks=Math.min(Number(options.maxChunks)||DEFAULT_MAX_CHUNKS,300);
  const result=[];
  // Under a chunk cap, application source is indexed before tests, docs and
  // data files, which otherwise crowd out the code questions are about.
  const priority=filePath=>{
    if(/\.(?:md|json|ya?ml)$/.test(filePath))return 3;
    if(/(?:^|\/)(?:tests?|__tests__|evaluation|docs?|examples?)\//.test(filePath)||/\.(?:test|spec)\./.test(filePath))return 2;
    if(/(?:^|\/)(?:src|app|lib|server|client)\//.test(filePath))return 0;
    return 1;
  };
  const groups=collectSourceFiles(root,options)
    .sort((a,b)=>priority(a.path)-priority(b.path))
    .map(file=>chunkSourceFile(file,options));
  // Give each file a first chunk before taking additional chunks from long files.
  for(let round=0;groups.some(group=>round<group.length);round++){
    for(const group of groups){
      if(group[round]) result.push(group[round]);
      if(result.length>=maxChunks)return result;
    }
  }
  return result;
}
module.exports={collectSourceFiles,chunkSourceFile,buildCodeChunks,DEFAULT_MAX_CHUNKS,MAX_CHUNK_CHARS};
