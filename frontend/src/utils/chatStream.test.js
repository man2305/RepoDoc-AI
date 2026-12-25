import test from 'node:test'
import assert from 'node:assert/strict'
import {consumeChatStream} from './chatStream.js'
const body=parts=>new ReadableStream({start(controller){
  parts.forEach(part=>controller.enqueue(new TextEncoder().encode(part)))
  controller.close()
}})

test('reads SSE events split across arbitrary chunks with citations',async()=>{
  const events=[]
  await consumeChatStream(body(['data: {"sources":[{"path":"a.js"}]}\n','\ndata: {"token":"Answer"}\n\n','data: {"done":true}\n\n']),event=>events.push(event))
  assert.deepEqual(events,[{sources:[{path:'a.js'}]},{token:'Answer'},{done:true}])
})
test('reports provider error instead of showing an incomplete answer',async()=>{
  await assert.rejects(consumeChatStream(body(['data: {"error":"AI unavailable"}\n\n']),()=>assert.fail()),/AI unavailable/)
})
test('rejects uncompleted and malformed streams',async()=>{
  await assert.rejects(consumeChatStream(body(['data: {"token":"partial"}\n\n']),()=>{}),/interrupted/)
  await assert.rejects(consumeChatStream(body(['data: invalid\n\n']),()=>{}),SyntaxError)
})
