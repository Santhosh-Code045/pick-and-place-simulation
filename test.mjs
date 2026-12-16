import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import net from 'node:net'
import assert from 'node:assert/strict'
const code=readFileSync('app.js','utf8').split('const db=')[0]
const report=vm.runInNewContext(code+'\nrunTests(compile(standard))')
console.log(report)
assert(!report.includes('FAIL'))
if(process.argv.includes('--bridge')){
 const regs=Array(19).fill(0)
 const mock=net.createServer(sock=>sock.on('data',buf=>{
  const fn=buf[7],start=buf.readUInt16BE(8),n=buf.readUInt16BE(10)
  const res=Buffer.alloc(fn===3?9+2*n:12)
  buf.copy(res,0,0,12);res.writeUInt16BE(res.length-6,4)
  if(fn===16){
   for(let i=0;i<n;i++)regs[start+i]=buf.readUInt16BE(13+2*i)
   if(start===17){regs[10]=1-regs[0];regs[18]=regs[17]}
  }else{
   res[8]=2*n
   for(let i=0;i<n;i++)res.writeUInt16BE(regs[start+i],9+i*2)
  }
  sock.write(res)
 }))
 mock.listen(1502,'127.0.0.1')
 try{
 const origin='http://127.0.0.1:8080'
 for(const present of [0,1]){
 const r=await fetch(origin+'/scan',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify([present,1,1,0,0,0,0,1,0,0])})
 assert.deepEqual(await r.json(),[1-present,0,0,0,0,0,0])
 }
 console.log('PASS Modbus bridge')
 }finally{mock.close()}
}
