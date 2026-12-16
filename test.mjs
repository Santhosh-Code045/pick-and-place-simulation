import net from 'node:net'
import assert from 'node:assert/strict'
import './plc.js'
const P=globalThis.CellPLC
const report=P.runTests(P.standard)
console.log(report)
assert(!report.includes('FAIL'))
function simulate(plc,state){
  const inputsSeen=new Set()
  while(!state.done&&!state.fault){
    const signals=P.signals(state)
    for(const k of Object.keys(signals))if(signals[k])inputsSeen.add(k)
    P.scan(state,plc(signals))
    if(state.q.Beacon)inputsSeen.add('Beacon')
  }
  return inputsSeen
}
const program=structuredClone(P.standard)
const run=P.controller(program)
let load=[]
for(let i=0;i<8;i++){
  const state=P.fresh(i,load)
  const signals=simulate(run,state)
  for(const k of ['Photoeye','Present',state.carton.color,'Weight','Force','PalletPresent'])assert(signals.has(k))
  assert.equal(signals.has('Beacon'),state.carton.weight>=900)
  assert.equal(state.fault,'')
  assert.equal(state.shipped,i===7)
  assert.equal(state.load.length,(i+1)%8)
  assert.equal(new Set(state.load.map(c=>c.slot)).size,state.load.length)
  if(i<6)assert.equal(state.slot%2,Number(state.carton.color==='Red'))
  if(i<7)assert.equal(state.t,136)
  if(i===7)assert(signals.has('Full'))
  load=state.load
}
assert.equal(P.slotFor([1,3,5,7].map(slot=>({slot})),true),0)
console.log('PASS  sensor readings, stack placement and capacity overflow')
program[1].branches[0][0].tag='Blue'
program.find(r=>r.out==='T1').value=1300
for(const color of P.colors){
  const state=P.fresh(0,[],color)
  simulate(P.controller(program),state)
  assert.equal(state.slot%2,Number(color==='Blue'))
  assert.equal(state.t,156)
}
const st=P.exportST(program)
assert.match(st,/IF \(\(Blue = 1\)\) THEN RightLane := 1/)
assert.match(st,/T1Elapsed < 1300/)
assert.match(st,/ReplyId AT %MW30/)
console.log('PASS  alternate color routing, timer change, ST generation')
program.push(P.rung('Either',[P.contact('Blue')],'M1'))
program.at(-1).branches.push([P.contact('Red')])
program.push(P.rung('Filtered',[P.contact('M1'),P.contact('Weight','>=',500)],'M2'))
const marker=P.controller(program)
for(const color of P.colors){
  assert.equal(marker({[color]:1,Weight:500}).M2,Number(color!=='Green'))
  assert.equal(marker({[color]:1,Weight:250}).M2,0)
}
program.push(P.rung('Duplicate',[P.contact('Red')],'Belt'))
program[2].branches=[[]]
program.find(r=>r.out==='T1').value=14
const errors=P.validate(program).filter(i=>i.level==='error')
assert.deepEqual(errors.map(e=>e.i),[2,16,program.length-1])
assert.throws(()=>P.controller(program))
const invalid=structuredClone(P.standard)
invalid[0].branches=[[P.contact('Present')]]
const failed=P.fresh()
simulate(P.controller(invalid),failed)
assert.equal(failed.badRung,20)
assert.deepEqual(P.trial(invalid).map(w=>w.i),[20,0])
assert.deepEqual(P.trial(P.standard),[])
console.log('PASS  AND/OR, internal coils and rung diagnostics')
if(process.argv.includes('--bridge')){
  const regs=Array(P.registers.length).fill(0)
  const request=regs.length-2
  const mock=net.createServer(sock=>sock.on('data',buf=>{
    const fn=buf[7],start=buf.readUInt16BE(8),n=buf.readUInt16BE(10)
    const res=Buffer.alloc(fn===3?9+2*n:12)
    buf.copy(res,0,0,12);res.writeUInt16BE(res.length-6,4)
    if(fn===16){
      for(let i=0;i<n;i++)regs[start+i]=buf.readUInt16BE(13+2*i)
      if(start===request){
        const v=Object.fromEntries(P.inputs.map((k,i)=>[k,regs[i]]))
        const output=P.controller(P.standard)(v)
        P.outputs.forEach((k,i)=>regs[i+P.inputs.length]=output[k])
        regs[request+1]=regs[request]
      }
    }else{
      res[8]=2*n
      for(let i=0;i<n;i++)res.writeUInt16BE(regs[start+i],9+i*2)
    }
    sock.write(res)
  }))
  await new Promise((resolve,reject)=>mock.on('error',reject).listen(1502,'127.0.0.1',resolve))
  try{
    const origin='http://127.0.0.1:'+(process.env.PORT||8080)
    for(const present of [0,1]){
      const input={...P.signals(P.fresh()),Present:present,Red:present,Weight:present*1100}
      const resp=await fetch(origin+'/scan',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(P.inputs.map(n=>input[n]))})
      assert.equal(resp.status,200)
      const expected=P.controller(P.standard)(input)
      assert.deepEqual(await resp.json(),P.outputs.map(k=>expected[k]))
    }
    console.log('PASS  Modbus bridge, extended register map')
  }finally{mock.close()}
}

import './programs.js'
const copy={name:'Color test · नीला',ladder:P.standard}
const code=await ProgramFile.encode(copy)
assert.deepEqual(await ProgramFile.decode(code),copy)
assert(code.length<2000)
await assert.rejects(ProgramFile.decode('broken!'))
assert.throws(()=>ProgramFile.clean({name:'Broken',ladder:[{label:1}]}))
const draft={name:'Incomplete',ladder:[P.rung('WIP',[P.contact('')],'')]}
assert.deepEqual(await ProgramFile.decode(await ProgramFile.encode(draft)),draft)
console.log('PASS  share links, UTF-8, incomplete drafts and rejected malformed files')
