'use strict';
const assert=require('node:assert/strict');
const SITE='https://repo-doc-ai.vercel.app';
const API='https://repodoc-ai-1.onrender.com';
function ts(n){return AbortSignal.timeout(n);}
async function main(){
 const ui=await fetch(SITE,{redirect:'follow',signal:ts(30000)});
 console.log('Vercel homepage:',ui.status,'final URL:',ui.url);
 assert.equal(ui.status,200,'Vercel site is not publicly reachable');
 const html=await ui.text();
 assert.match(html,/<html[\s>]/i,'Vercel homepage is not HTML');
 const script=html.match(/<script[^>]+src=["']([^"']+\.js(?:\?[^"']*)?)["']/i);
 assert.ok(script,'No built JavaScript asset found in HTML');
 const jsURL=new URL(script[1],ui.url).toString();
 const asset=await fetch(jsURL,{signal:ts(30000)});
 console.log('Vercel JS bundle:',asset.status);
 assert.equal(asset.status,200);
 const js=await asset.text();
 console.log('Frontend bundle points to Render API:',js.includes(API));
 assert.ok(js.includes(API),'Published Vercel build lacks the backend API URL; update deployment or VITE_API_URL');
 const health=await fetch(API+'/api/health',{headers:{Origin:SITE},signal:ts(30000)});
 console.log('Render health with Vercel Origin:',health.status,'allowed origin:',health.headers.get('access-control-allow-origin'));
 assert.equal(health.status,200);
 assert.equal(health.headers.get('access-control-allow-origin'),SITE,'CORS blocked the Vercel site');
 const preflight=await fetch(API+'/api/analyze',{method:'OPTIONS',headers:{Origin:SITE,'Access-Control-Request-Method':'POST'},signal:ts(30000)});
 console.log('POST preflight status:',preflight.status,'allowed origin:',preflight.headers.get('access-control-allow-origin'));
 assert.equal(preflight.status,204);
 assert.equal(preflight.headers.get('access-control-allow-origin'),SITE);
 console.log('VERCEL LIVE INTEGRATION PASSED');
}
main().catch(e=>{console.error('VERCEL LIVE INTEGRATION FAILED:',e.message);process.exitCode=1});
