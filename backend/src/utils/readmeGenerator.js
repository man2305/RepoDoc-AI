'use strict';
const tableCell=value=>String(value??'').replace(/\|/g,'\\|').replace(/[\r\n]+/g,' ');
const section=(title,body)=>body?'## '+title+'\n\n'+body:'';

function generateReadme(data) {
  const {projectName,overview,features=[],techStack={},apiRoutes=[],envVariables=[],folderTree,usage}=data;
  const stack=Object.entries(techStack).filter(([,items])=>Array.isArray(items)&&items.length)
    .map(([name,items])=>'- **'+name+':** '+items.join(', ')).join('\n');
  const featureList=features.map(f=>'- **'+f.title+':** '+f.description).join('\n');
  const routes=apiRoutes.length?['| Method | Endpoint | Source file |','| --- | --- | --- |',
    ...apiRoutes.map(r=>'| '+[r.method,r.endpoint,r.file].map(tableCell).join(' | ')+' |')].join('\n'):'';
  const env=envVariables.length?['| Variable | Description |','| --- | --- |',
    ...envVariables.map(v=>'| '+[v.name,v.purpose].map(tableCell).join(' | ')+' |')].join('\n'):'';
  return [
    '# '+projectName,
    section('Overview',overview),
    section('Features',featureList),
    section('Tech Stack',stack),
    section('Project Structure',folderTree?'\`\`\`text\n'+folderTree.slice(0,5000)+'\n\`\`\`':''),
    section('Detected API Routes',routes),
    section('Environment Variables',env),
    section('Usage',usage)
  ].filter(Boolean).join('\n\n');
}
module.exports={generateReadme};
