import './plc.js'
import http from 'node:http'
import net from 'node:net'
import {readFile} from 'node:fs/promises'
import {setTimeout as sleep} from 'node:timers/promises'
const port=Number(process.env.PORT||8080),base=Number(process.env.MW_BASE||0)
const {inputs,outputs}=globalThis.CellPLC
const requestWord=inputs.length+outputs.length
const maxValues={Phase:8,Age:1201,Weight:30000,Force:1000,Loaded:8}
let transaction=0,active=false
function request(socket,fn,start,n,words=[]){
 const packet=Buffer.alloc(12+(words.length?1+2*n:0))
 const id=transaction=(transaction+1)%65536
 packet.writeUInt16BE(id);packet.writeUInt16BE(packet.length-6,4)
 packet[6]=1;packet[7]=fn;packet.writeUInt16BE(base+start,8);packet.writeUInt16BE(n,10)
 if(words.length){packet[12]=2*n;words.forEach((v,i)=>packet.writeUInt16BE(v,13+i*2))}
 return new Promise((resolve,reject)=>{
  let data=Buffer.alloc(0)
  function close(){reject(Error('Disconnected'))}
  function read(chunk){
   data=Buffer.concat([data,chunk])
   if(data.length<7||data.length<6+data.readUInt16BE(4))return
   socket.off('data',read);socket.off('close',close)
   if(data.readUInt16BE()!==id||data[7]!==fn||data.length!==(fn===3?9+2*n:12))return reject(Error('Modbus response'))
   resolve(fn===3?Array.from({length:n},(_,i)=>data.readUInt16BE(9+i*2)):[])
  }
  socket.once('close',close);socket.on('data',read);socket.write(packet)
 })
}
async function exchange(words){
 const socket=net.connect(Number(process.env.PLC_PORT||1502),'127.0.0.1')
 socket.on('error',()=>socket.destroy())
 const timer=setTimeout(()=>socket.destroy(),1200)
 try{
 const read=(start,n)=>request(socket,3,start,n)
 const write=(start,v)=>request(socket,16,start,v.length,v)
 const [req,ack]=await read(requestWord,2)
 if(req!==ack)throw Error('PLC not ready')
 const seq=ack%32000+1
 await write(0,words);await write(requestWord,[seq])
 for(let i=0;i<50;i++){
  await sleep(5)
  const v=await read(inputs.length,outputs.length+2)
  if(v.at(-1)===seq)return v.slice(0,outputs.length)
 }
 throw Error('No acknowledgement')
 }finally{clearTimeout(timer);socket.destroy()}
}
const pages={'/':'index.html'}
for(const file of ['index.html','app.js','plc.js','ladder.js','programs.js','scene.js','style.css','vendor/three.min.js'])pages['/'+file]=file
http.createServer(async(req,res)=>{
 if(req.headers.host!=='127.0.0.1:'+port&&req.headers.host!=='localhost:'+port)return res.writeHead(403).end()
 if(req.method==='GET'&&Object.hasOwn(pages,req.url)){
  res.setHeader('Content-Type',req.url.endsWith('.js')?'text/javascript':req.url.endsWith('.css')?'text/css':'text/html; charset=utf-8')
  return res.end(await readFile(new URL(pages[req.url],import.meta.url)))
 }
 if(req.url!=='/scan'||req.method!=='POST'||req.headers.origin!=='http://'+req.headers.host||req.headers['content-type']!=='application/json'||active)return res.writeHead(403).end()
 active=true
 try{
  let body=''
  for await(const chunk of req){body+=chunk;if(body.length>128)throw Error()}
  const v=JSON.parse(body)
  if(!Array.isArray(v)||v.length!==inputs.length||v.some((x,i)=>!Number.isInteger(x)||x<0||x>(maxValues[inputs[i]]??1)))throw Error()
  res.end(JSON.stringify(await exchange(v)))
 }catch{res.writeHead(503).end()}finally{active=false}
}).listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port))
