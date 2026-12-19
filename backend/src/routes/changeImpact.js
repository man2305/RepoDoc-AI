'use strict';
const express=require('express');
const router=express.Router();
const {URL}=require('node:url');

function parseGitHubRepo(url){
 let parsed;
 try{parsed=new URL(url);}catch{return null;}
 if(parsed.protocol!=='https:'||parsed.hostname!=='github.com'||parsed.port||parsed.username||parsed.password)return null;
 const match=parsed.pathname.match(/^\/([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+?)(?:\.git)?\/?$/);
 if(!match)return null;
 return {owner:match[1],repo:match[2]};
}
function recommendSections(files){
 const areas=new Map();
 const add=(section,why,file)=>{
  const key=section+'|'+why;
  if(!areas.has(key))areas.set(key,{section,reason:why,paths:[]});
  areas.get(key).paths.push(file);
 };
 for(const file of files){
  const p=file.filename||file;
  if(/(^|\/)(routes?|controllers?|api|endpoints?)\//i.test(p)||/openapi|swagger/i.test(p)){
   add('API Documentation','API routes or contracts may have changed',p);
  }
  if(/(^|\/)(models?|schemas?|entities|migrations?)\//i.test(p)){
   add('Architecture / Data Model','Data models may have changed',p);
  }
  if(/package\.json$|requirements\.txt$|pyproject\.toml$|Dockerfile$|compose.*\.ya?ml$|\.env\.example$/.test(p)){
   add('Installation / Configuration','Dependencies, setup or environment may have changed',p);
  }
  if(/(^|\/)(src|lib|services|utils|components)\//i.test(p)){
   add('Features / Architecture','Application behavior may have changed',p);
  }
  if(/(^|\/)README\.md$/i.test(p)){
   add('README','README was edited and may need verification',p);
  }
 }
 return [...areas.values()].map(x=>({...x,paths:[...new Set(x.paths)].slice(0,8)}));
}

async function getGitHubJSON(path){
 const resp=await fetch('https://api.github.com'+path,{headers:{Accept:'application/vnd.github+json','User-Agent':'RepoDoc-AI'},signal:AbortSignal.timeout(12000)});
 if(!resp.ok){
  const error=new Error(resp.status===403?'GitHub API rate limit or permission error':'GitHub API returned '+resp.status);
  error.status=resp.status===404?404:503;throw error;
 }
 return resp.json();
}

router.post('/change-impact',async(req,res)=>{
 const repoInfo=parseGitHubRepo(req.body?.githubUrl);
 if(!repoInfo)return res.status(400).json({error:'Provide a valid public GitHub repository URL'});
 try{
  const endpoint='/repos/'+encodeURIComponent(repoInfo.owner)+'/'+encodeURIComponent(repoInfo.repo);
  const commits=await getGitHubJSON(endpoint+'/commits?per_page=2');
  if(!Array.isArray(commits)||commits.length<2){
   return res.status(200).json({success:true,changedFiles:[],recommendations:[],message:'Not enough commits to compare'});
  }
  const newer=commits[0].sha,older=commits[1].sha;
  const compare=await getGitHubJSON(endpoint+'/compare/'+older+'...'+newer);
  const changedFiles=(compare.files||[]).slice(0,100).map(f=>({path:f.filename,status:f.status,additions:f.additions,deletions:f.deletions}));
  return res.json({success:true,base:older,head:newer,changedFiles,recommendations:recommendSections(changedFiles.map(x=>({filename:x.path}))),message:'Suggested sections are heuristic; review the Git diff before applying updates.'});
 }catch(error){
  console.error('Change impact failed:',error.message);
  return res.status(error.status||503).json({error:'Unable to retrieve GitHub changes. Check the repository visibility and try again.'});
 }
});
module.exports={router,parseGitHubRepo,recommendSections};
