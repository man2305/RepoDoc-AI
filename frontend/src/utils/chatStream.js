// Read the server's SSE protocol across arbitrary network chunk boundaries.
// A final answer is accepted only when the server sends a completion event.
export async function consumeChatStream(body, onEvent) {
  const reader=body.getReader()
  const decoder=new TextDecoder()
  let buffer=''
  try {
    while (true) {
      const {done,value}=await reader.read()
      if (done) throw new Error('The AI response was interrupted. Please try again.')
      buffer+=decoder.decode(value,{stream:true})
      let idx
      while ((idx=buffer.indexOf('\n\n'))!==-1) {
        const frame=buffer.slice(0,idx).trim()
        buffer=buffer.slice(idx+2)
        if(!frame.startsWith('data:'))continue
        const data=JSON.parse(frame.slice(5).trim())
        if(data.error)throw new Error(data.error)
        onEvent(data)
        if(data.done)return
      }
    }
  } finally {
    await reader.cancel().catch(()=>{})
    reader.releaseLock()
  }
}
