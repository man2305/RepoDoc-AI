'use strict';
const {complete}=require('../services/groqClient');
const {documentationMessages}=require('./prompts');

// Reject malformed output; deterministic documentation is still available.
function parseDocumentation(text) {
  const parsed=JSON.parse(text.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));
  if (!parsed || typeof parsed!=='object' || Array.isArray(parsed)) throw new Error('Invalid documentation JSON');
  const clean=value=>typeof value==='string' ? value.trim() : '';
  const features=Array.isArray(parsed.features) ? parsed.features
    .filter(f=>f && typeof f.title==='string' && typeof f.description==='string' && f.title.trim() && f.description.trim())
    .slice(0,12).map(f=>({title:clean(f.title),description:clean(f.description)})) : [];
  const overview=clean(parsed.overview), usage=clean(parsed.usage);
  if (!overview || !features.length || !usage) throw new Error('Incomplete documentation JSON');
  return {overview,features,usage};
}
async function generateDocumentation(context,techStack,apiRoutes) {
  return parseDocumentation(await complete(documentationMessages(context,techStack,apiRoutes)));
}
module.exports={generateDocumentation,parseDocumentation};
