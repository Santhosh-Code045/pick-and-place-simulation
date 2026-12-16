'use strict'
const $=id=>document.getElementById(id)
const P=CellPLC
const activeKey='cell01.ladder'
let active=JSON.parse(localStorage.getItem(activeKey)||'null')||P.standard
let plc=P.controller(active),s=P.fresh(),trace
let paused=false,guard=false,estop=false,locked=false,remote=false,connected=false
let tab=0,count=0,shipped=0,last='—',faults=0,recovery=null,elapsed=0,epoch=0,busy=false
let view,editor,motion,library
const hdb=indexedDB.open('cell01',1)
hdb.onupgradeneeded=()=>hdb.result.createObjectStore('events',{autoIncrement:true})
const pending=[]
hdb.onsuccess=()=>{while(pending.length)save(pending.shift());if(tab===3)list();library?.refresh()}
hdb.onerror=()=>terminal('error','Cannot open history database. Check browser storage.')
function save(e){
  if(hdb.readyState!=='done'){pending.push(e);return}
  if(!hdb.result)return
  const tx=hdb.result.transaction('events','readwrite')
  tx.objectStore('events').add(e)
  tx.onerror=()=>terminal('error','History storage failed. Check available browser storage.')
  tx.oncomplete=()=>{if(tab===3)list();if(e.ladder)library?.saved(e)}
}
function download(name,data){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([data],{type:'text/plain'}));a.download=name
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
function list(exportAll=false){
  if(hdb.readyState!=='done'||!hdb.result)return
  const req=hdb.result.transaction('events').objectStore('events').getAll()
  req.onsuccess=()=>{
    const rows=req.result.filter(e=>!e.trashed)
    if(exportAll)return download('history.json',JSON.stringify(rows,null,2))
    const root=$('historyList');root.replaceChildren()
    for(const e of rows.reverse()){
      const row=document.createElement('div'),date=document.createElement('small')
      date.textContent=e.date+' · '+e.mode
      row.append(date,e.text+(e.name?' · '+e.name:'')+' ')
      if(e.ladder||e.source){
        const b=document.createElement('button')
        b.textContent=e.ladder?'Restore':'Download legacy ST'
        b.onclick=()=>e.ladder?library.open(e):download('legacy.st',e.source)
        row.append(b)
      }
      root.append(row)
    }
  }
}
function eventLog(text,record=false){
  const date=new Date().toLocaleString(),line=document.createElement('div')
  line.textContent=(s.t/20).toFixed(2)+'s · '+text
  $('log').prepend(line)
  if($('log').childElementCount>100)$('log').lastChild.remove()
  if(record)save({date,text,mode:remote?'OpenPLC':'Browser',phase:s.phase,seconds:s.t/20,injection:s.inject})
}
function select(i){
  tab=i
  document.querySelectorAll('.panel').forEach((x,j)=>x.hidden=i!==j)
  Array.from($('tabs').children).forEach((x,j)=>x.className=i===j?'active':'')
  if(i===3)list()
  if(i===2)$('log').parentNode.scrollTop=0
}
Array.from($('tabs').children).forEach((b,i)=>b.onclick=()=>select(i))
$('allIO').onclick=()=>{select(1);$('workspace').scrollIntoView({block:'nearest'})}
function terminal(level,text,rung=-1){
  const log=$('terminal'),line=document.createElement(rung>=0?'button':'div')
  line.textContent=(rung>=0?'R'+String(rung+1).padStart(2,'0')+' ↗  ':level.toUpperCase()+'  ')+text
  line.className=level
  if(rung>=0)line.onclick=()=>editor.jump(rung)
  log.append(line)
  if(log.childElementCount>150)log.firstChild.remove()
  log.scrollTop=log.scrollHeight
}
$('clear').onclick=()=>$('terminal').replaceChildren()
function reset(msg){
  epoch++;eventLog(msg,true)
  s=P.fresh(0,[],$('color').value);paused=locked
  motion=null
  plc=P.controller(active);trace=null
  terminal('info',msg)
}
editor=createEditor(active,program=>{
  active=program;localStorage.setItem(activeKey,JSON.stringify(active))
  remote=connected=false
  reset('Ladder saved · browser PLC active')
  library.store(active,'Saved & run')
},terminal,select,ladder=>library.store(ladder,'Autosave'))
library=createLibrary({db:hdb,save,editor,terminal,download,historyChanged:()=>{if(tab===3)list()}})
$('download').onclick=()=>list(true)
$('test').onclick=()=>{
  const result=P.runTests(active)
  terminal('info','Tests · saved browser ladder')
  for(const line of result.split('\n'))terminal(line.startsWith('PASS')?'ok':'error',line)
  eventLog(result,true)
  $('terminal').scrollIntoView({block:'nearest'})
}
$('pause').onclick=()=>{
  if(locked||s.fault)return
  paused=!paused;epoch++;motion=null
  eventLog(paused?'Paused':'Resumed',true)
}
$('reset').onclick=()=>reset('Cell reset')
$('color').onchange=()=>eventLog('Next carton · '+$('color').value,true)
for(const id of ['miss','sensor','stall'])$(id).onclick=()=>{
  if(s.fault)return
  if((id==='miss'&&(s.grip||s.phase>4))||(id==='sensor'&&s.phase>0)||
    (id==='stall'&&(s.phase===8||s.phase===7&&!s.pose)))s.next=id
  else{s.inject=id;s.next=''}
  const message=$(id).textContent+(s.next?' queued for next cycle':' injected')
  eventLog(message,true);terminal('warn',message)
}
function safety(key){
  if(key==='stop')estop=!estop
  else guard=!guard
  locked=paused=true;epoch++;s.q=P.blank();trace=null;motion=null
  const msg=$(key).textContent.trim()+' · safety stop'
  eventLog(msg,true);terminal('warn',msg)
}
$('stop').onclick=()=>safety('stop')
$('guard').onclick=()=>safety('guard')
$('ack').onclick=()=>{
  if(guard||estop||!locked)return
  locked=false;paused=true
  eventLog('Safety reset · manual resume required',true)
  terminal('info','Safety reset. Press Resume.')
}
$('exportST').onclick=()=>{
  const st=editor.exportST()
  if(st)download('Cell.st',st)
}
if(!['127.0.0.1','localhost'].includes(location.hostname)){
  $('connect').disabled=true
  $('local').disabled=true
  $('connect').closest('.panel').querySelector('p').textContent='This shared simulator runs the ladder in your browser. Export the code here. Live OpenPLC connections require the local Node server.'
}
function mode(useRemote){
  remote=useRemote;connected=false
  editor.setRemote(remote)
  reset(remote?'Connecting to OpenPLC…':'Browser PLC selected')
}
$('connect').onclick=()=>mode(true)
$('local').onclick=()=>mode(false)
async function exchange(v){
  const res=await fetch('/scan',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(P.inputs.map(k=>v[k])),signal:AbortSignal.timeout(2000)})
  if(!res.ok)throw Error('OpenPLC unavailable. Check bridge, register map and runtime.')
  const values=await res.json()
  if(!Array.isArray(values)||values.length!==P.outputs.length)throw Error('OpenPLC response length mismatch')
  return Object.fromEntries(P.outputs.map((k,i)=>[k,values[i]]))
}
async function tick(){
  if(busy||paused||locked||s.fault)return
  const old=s.phase,key=epoch,placed=s.placed,sent=s.shipped
  busy=true
  try{
    const input=P.signals(s),cmd=remote?await exchange(input):plc(input)
    if(key!==epoch)return
    if(remote&&!connected){connected=true;terminal('ok','OpenPLC responding')}
    motion={pose:s.pose,feed:s.feed,travel:s.travel,index:s.index}
    P.scan(s,cmd,!locked);elapsed++;trace=cmd.trace
    if(old!==s.phase)eventLog(P.steps[s.phase])
    if(!placed&&s.placed){
      count++
      eventLog(s.carton.color+' carton · '+(s.slot%2?'right':'left')+' lane · slot '+(s.slot+1),true)
    }
    if(!sent&&s.shipped){
      shipped++;eventLog('Full pallet sent · new carrier docked',true)
      terminal('ok','Pallet '+shipped+' dispatched · eight cartons')
    }
    if(s.done){
      last=(s.t/20).toFixed(2)+' s'
      eventLog('Cycle complete · '+last+(recovery!==null?' · recovery '+((elapsed-recovery)/20).toFixed(2)+' s':''),true)
      recovery=null
      const next=s.next
      s=P.fresh(s.index+1,s.load,$('color').value)
      s.inject=next||''
    }
  }catch(e){
    if(key===epoch){P.trip(s,e.message);connected=false}
  }finally{busy=false}
  if(key===epoch&&s.fault){
    faults++;recovery=elapsed
    eventLog(s.fault,true)
    const unshown=editor.dirty&&s.badRung>=0
    terminal('error',(unshown?'Saved rung '+(s.badRung+1)+' · ':'')+s.fault+' · phase '+s.phase,unshown?-1:s.badRung)
  }
}
const sensorNames=['Proximity','Photoeye','Color reader','Load cell','Grip force','Pallet dock']
const sensorRows=sensorNames.map(name=>{
  const row=document.createElement('div')
  row.innerHTML='<i></i>'+name+'<b></b>';$('sensors').append(row)
  return row
})
const ioRows=[...P.inputs,...P.outputs].map((n,i)=>{
  const tr=document.createElement('tr')
  tr.innerHTML='<td>'+(i<P.inputs.length?'IN':'OUT')+'</td><td>%MW'+i+'</td><td>'+n+'</td><td></td>'
  $('io').append(tr);return tr
})
$('steps').innerHTML=P.steps.map((st,i)=>'<span title="'+i+' · '+st+'"></span>').join('')
function put(id,text){if($(id).textContent!==String(text))$(id).textContent=text}
let previous=''
function draw(fraction){
  const v=P.signals(s)
  const halted=locked||!!s.fault
  if(view){
    let visual=s
    if(motion?.index===s.index&&!halted&&!paused&&!remote){
      const between=(a,b)=>a+(b-a)*fraction
      const end=motion.pose===71&&s.pose===0?72:s.pose
      visual={...s,pose:between(motion.pose,end),feed:between(motion.feed,s.feed),
        travel:s.travel?between(motion.travel,s.travel):0}
    }
    view.render(visual,v,halted)
  }
  const key=[epoch,s.t,s.index,tab,s.fault,locked,paused,s.inject,s.next,connected,editor.dirty].join('/')
  if(key===previous)return
  previous=key
  put('badge',locked?'Safety stop':s.fault?'Fault':paused?'Paused':'Running')
  $('badge').className=halted?'halt':paused?'paused':''
  put('mode',remote?connected?'OpenPLC':'OpenPLC offline':'Browser PLC')
  put('linkState',remote?connected?'Connected to OpenPLC':s.fault||'Waiting for OpenPLC':'Browser PLC is active')
  put('pause',paused?'▶  Resume':'Ⅱ  Pause')
  $('pause').disabled=halted
  put('stop',estop?'Release E-stop':'◉  E-stop')
  put('guard',guard?'Close guard':'Open guard')
  $('ack').disabled=guard||estop||!locked
  put('safety',locked?(estop?'Release stop. ':'')+(guard?'Close guard. ':'')+'Reset required':'Clear')
  put('notice',s.fault?s.fault+' · Reset cell to retry.':s.next?$(s.next).textContent+' queued':s.inject?$(s.inject).textContent+' active':'')
  put('phase',locked?'Safety stop':s.fault?s.fault:s.travel?'Exchanging full pallet':P.steps[s.phase])
  put('stepCount','Step '+(s.phase+1)+' / '+P.steps.length)
  put('lane',s.travel?'Carrier in transit':s.slot===null?(s.carton.color+' carton'):(s.slot%2?'Right':'Left')+' lane · layer '+(1+Math.floor(s.slot/4)))
  Array.from($('steps').children).forEach((el,i)=>el.className=i===s.phase?'on':i<s.phase?'passed':'')
  put('elapsed',(s.t/20).toFixed(2)+' s');put('last',last);put('count',count)
  put('load',s.travel?'—':s.load.length+' / 8');put('sent',shipped)
  put('faultCount',faults+' fault'+(faults===1?'':'s'))
  const color=P.colors.find(k=>v[k])
  const values=[v.Present?'On':'Off',v.Photoeye?'Blocked':'Clear',color||'—',v.Weight+' g',v.Force+' N',v.PalletPresent?'Docked':'Away']
  const lit=[v.Present,v.Photoeye,color,v.Weight,v.Force,v.PalletPresent]
  sensorRows.forEach((row,i)=>{
    row.firstChild.className=lit[i]?'lit':''
    row.firstChild.style.background=i===2&&color?{Red:'#df4336',Blue:'#1974d2',Green:'#0ba982'}[color]:''
    row.lastChild.textContent=values[i]
  })
  if(tab===0)editor.power(trace)
  if(tab===1)Object.entries({...v,...s.q}).forEach(([,value],i)=>{
    ioRows[i].lastChild.textContent=value
    ioRows[i].className=value?'live':''
  })
}
try{view=createCellView($('cell'))}
catch(e){
  $('renderError').hidden=false
  put('renderError','3D view unavailable. Enable WebGL in the browser and reload.')
  terminal('error',e.message)
}
for(const b of document.querySelectorAll('[data-view]'))b.onclick=()=>view?.view(b.dataset.view)
if(!localStorage.legacySaved&&(localStorage.activePLC||localStorage.draftPLC)){
  for(const key of ['activePLC','draftPLC'])if(localStorage[key])
    save({date:new Date().toLocaleString(),text:'Previous '+key,mode:'Browser',source:localStorage[key]})
  localStorage.legacySaved='1'
}
eventLog('Started session',true)
terminal('info','Browser PLC · 50 ms scan · '+active.length+' saved rungs')
// Keep every 50 ms PLC scan even when a slow GPU draws fewer frames.
// Cap catch-up after backgrounding a tab. External scans wait for a reply.
let previousFrame=performance.now(),budget=0
function frame(now){
  const delta=Math.min(250,now-previousFrame)
  previousFrame=now
  if(paused||locked||s.fault||busy)budget=0
  else budget+=delta*parseFloat($('speed').value)
  while(budget>=P.scanMs){
    budget-=P.scanMs
    tick()
    if(busy||s.fault){budget=0;break}
  }
  draw(budget/P.scanMs)
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
