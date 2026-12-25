'use strict';
const {detectTechStack}=require('./techStackDetector');
const {buildProjectContext}=require('./codeContextExtractor');
const {detectApiRoutes}=require('./apiRouteDetector');
const {detectEnvVariables}=require('./envDetector');
const {getFolderTree}=require('./repoProcessor');
const {generateDocumentation}=require('./llmClient');
const {redactData}=require('./secretRedaction');

// One factual static analysis and one optional LLM request. Never infer security
// or business behavior from a filename, dependency or HTTP method alone.
async function runAnalysis(projectPath,{onProgress=()=>{},skipLlm=false}={}) {
  const start=Date.now();
  onProgress('Detecting technology and project files...',10);
  const techStack=detectTechStack(projectPath);
  const context=buildProjectContext(projectPath);
  onProgress('Scanning API routes and environment names...',25);
  const apiRoutes=detectApiRoutes(projectPath);
  const envVariables=detectEnvVariables(projectPath);
  const folderTree=getFolderTree(projectPath);

  const stacks=Object.values(techStack).flat().filter(Boolean);
  let overview=context.projectName+' contains '+context.totalFiles+' files. '+
    (stacks.length?'Detected technologies: '+stacks.join(', ')+'. ':'')+
    'See the source structure and detected routes below.';
  let features=[];
  if(apiRoutes.length)features.push({title:'API routes',description:apiRoutes.length+' route patterns detected by static analysis.'});
  if(context.modelFiles.length)features.push({title:'Model files',description:context.modelFiles.map(f=>f.path).join(', ')});
  if(context.routeFiles.length)features.push({title:'Route files',description:context.routeFiles.map(f=>f.path).join(', ')});

  // List only scripts actually declared in manifests, with their directories.
  let usage=Object.entries(context.configFiles).filter(([p])=>/(^|\/)package\.json$/.test(p))
    .flatMap(([path,content])=>{
      try {
        const scripts=Object.keys(JSON.parse(content).scripts||{});
        return scripts.length ? [path+': '+scripts.map(s=>'\`npm run '+s+'\`').join(', ')] : [];
      } catch {return [];}
    }).join('\n\n');
  let llmError=null;
  if(!skipLlm){
    onProgress('Generating documentation...',55);
    try {
      ({overview,features,usage}=await generateDocumentation(context,techStack,apiRoutes));
    } catch(error) {
      llmError=error.status===429
        ? 'AI quota exhausted; using static documentation.'
        : 'AI generation unavailable; using static documentation.';
    }
  }
  onProgress('Analysis complete',90);
  return redactData({
    projectName:context.projectName,overview,features,usage,techStack,apiRoutes,envVariables,folderTree,llmError,
    stats:{totalFiles:context.totalFiles,totalSize:context.totalSize,configFiles:Object.keys(context.configFiles).length,
      sourceFiles:context.sourceFiles.length,routeFiles:context.routeFiles.length,modelFiles:context.modelFiles.length,
      analysisTimeMs:Date.now()-start}
  });
}
module.exports={runAnalysis};
