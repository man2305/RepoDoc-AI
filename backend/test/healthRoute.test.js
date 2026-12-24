'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const route=require('../src/routes/health');

test('health route reports ok with timestamp and uptime',async()=>{
 const app=express();app.use('/api',route);
 const server=app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 try{
  const res=await fetch('http://127.0.0.1:'+server.address().port+'/api/health');
  assert.equal(res.status,200);
  const body=await res.json();
  assert.equal(body.status,'ok');
  assert.ok(!Number.isNaN(Date.parse(body.timestamp)));
  assert.equal(typeof body.uptime,'number');
 }finally{
  await new Promise(resolve=>server.close(resolve));
 }
});
