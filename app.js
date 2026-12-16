'use strict'
const $=id=>document.getElementById(id)
const steps=['Feed part','Stop conveyor','Wait for robot','Permit pick','Confirm grip','Transfer to tray','Release part','Return home','Release next part']
const inputs=['Present','Stopped','Ready','AtPick','Gripped','AtTray','Placed','Home','Age','Phase']
const outputs=['Belt','Permit','Clamp','Transfer','ReturnHome','NextPhase','Fault']
const names=[...inputs,...outputs]
const standard=`Belt := 0;
Permit := 0;
Clamp := 0;
Transfer := 0;
ReturnHome := 0;
NextPhase := Phase;
Fault := 0;

IF Phase = 0 AND Present = 0 THEN Belt := 1; END_IF;
IF Phase = 0 AND Present = 1 THEN NextPhase := 1; END_IF;
IF Phase = 1 AND Stopped = 1 THEN NextPhase := 2; END_IF;
IF Phase = 2 AND Ready = 1 THEN NextPhase := 3; END_IF;

IF Phase = 3 THEN Permit := 1; END_IF;
IF Phase = 3 AND AtPick = 1 THEN NextPhase := 4; END_IF;
IF Phase = 4 OR Phase = 5 THEN Clamp := 1; END_IF;
IF Phase = 4 AND Gripped = 1 THEN NextPhase := 5; END_IF;
IF Phase = 5 AND Gripped = 1 THEN Transfer := 1; END_IF;
IF Phase = 5 AND AtTray = 1 THEN NextPhase := 6; END_IF;
IF Phase = 6 AND Placed = 1 THEN NextPhase := 7; END_IF;
IF Phase = 7 THEN ReturnHome := 1; END_IF;
IF Phase = 7 AND Home = 1 THEN NextPhase := 8; END_IF;
IF Phase = 8 AND Age >= 6 THEN NextPhase := 0; END_IF;

IF Age >= 90 THEN Fault := 1; END_IF;
IF Phase = 4 AND Age >= 20 THEN Fault := 2; END_IF;
IF Phase = 0 AND Age >= 70 THEN Fault := 3; END_IF;`
// Parse a deliberately small language without evaluating user JavaScript.
function compile(src){
 const vars=new Map(names.map(n=>[n.toUpperCase(),n]))
 const rules=[]
 src.split('\n').forEach((line,index)=>{
  if(!line.trim())return
  const tokens=line.toUpperCase().match(/[A-Z_]+|\d+|:=|<>|>=|<=|\S/g)
  let i=0
  function fail(){throw Error('Line '+(index+1)+' near '+(tokens[i]||'end')+' — check syntax and signal names')}
  function eat(t){if(tokens[i]===t){i++;return true}return false}
  function need(t){if(!eat(t))fail()}
  function value(){
   const n=vars.get(tokens[i])
   if(n){i++;return v=>v[n]}
   if(/^\d+$/.test(tokens[i])&&+tokens[i]<=32767){const x=+tokens[i++];return ()=>x}
   fail()
  }
  function comparison(){
   if(eat('(')){const f=or();need(')');return f}
   const a=value(),op=tokens[i]
   if(!['=','<>','>','<','>=','<='].includes(op))fail()
   i++;const b=value()
   return v=>({'=':a(v)===b(v),'<>':a(v)!==b(v),'>':a(v)>b(v),'<':a(v)<b(v),'>=':a(v)>=b(v),'<=':a(v)<=b(v)})[op]
  }
  function and(){let f=comparison();while(eat('AND')){const a=f,b=comparison();f=v=>a(v)&&b(v)}return f}
  function or(){let f=and();while(eat('OR')){const a=f,b=and();f=v=>a(v)||b(v)}return f}
  const cond=eat('IF')?or():null
  if(cond)need('THEN')
  const dst=vars.get(tokens[i])
  if(!outputs.includes(dst))fail()
  i++;need(':=');const rhs=value();need(';')
  if(cond){need('END_IF');need(';')}
  if(i!==tokens.length)fail()
  rules.push(v=>{if(!cond||cond(v))v[dst]=rhs(v)})
 })
 if(!rules.length)throw Error('Empty program')
 return v=>{rules.forEach(f=>f(v));return v}
}
const blank=()=>Object.fromEntries(outputs.map(k=>[k,0]))
function fresh(){return {phase:0,age:0,t:0,x:30,pose:0,grip:false,placed:false,closing:0,q:blank(),fault:'',inject:'',done:false}}
function signals(s){
 return {Present:+(s.x===320&&s.inject!=='sensor'&&!s.grip),Stopped:+!s.q.Belt,Ready:+(!s.pose&&!s.q.Belt&&!s.grip),AtPick:+(s.pose===20),Gripped:+s.grip,AtTray:+(s.pose===52),Placed:+s.placed,Home:+!s.pose,Age:s.age,Phase:s.phase}
}
function trip(s,msg){s.fault=msg;s.q=blank()}
function scan(s,cmd,safe=true){
 if(!safe||s.fault){s.q=blank();return}
 let v=signals(s),p=s.phase
 s.t++
 if(cmd.Fault)return trip(s,(['','Motion timeout','Grip confirmation timeout','Part sensor timeout'][cmd.Fault]||'PLC fault '+cmd.Fault))
 if(outputs.slice(0,5).some(k=>![0,1].includes(cmd[k])))return trip(s,'Invalid actuator value')
 if(cmd.Belt&&(s.pose||cmd.Permit||v.Present||p!==0))return trip(s,'Belt interlock')
 if(cmd.Permit&&(p!==3||!v.Stopped||!v.Present))return trip(s,'Pick interlock')
 if(cmd.Transfer&&(!s.grip||p!==5))return trip(s,'Transfer interlock')
 if(cmd.ReturnHome&&(!s.placed||p!==7))return trip(s,'Return interlock')
 if(cmd.Clamp&&![4,5].includes(p))return trip(s,'Clamp interlock')
 if(!cmd.Clamp&&s.grip&&!v.AtTray)return trip(s,'Dropped part')
 const next=cmd.NextPhase
 if(next!==p&&(next!==(p+1)%9||![v.Present,v.Stopped,v.Ready,v.AtPick,v.Gripped,v.AtTray,v.Placed,v.Home,s.placed][p]))return trip(s,'Sequence interlock')
 s.q=Object.fromEntries(outputs.map(k=>[k,cmd[k]]))
 if(cmd.Belt)s.x=Math.min(320,s.x+7)
 if(s.inject!=='stall'){
  if(cmd.Permit)s.pose=Math.min(20,s.pose+1)
  if(cmd.Transfer)s.pose=Math.min(52,s.pose+1)
  if(cmd.ReturnHome&&s.pose)s.pose=s.pose>=71?0:s.pose+1
 }
 if(cmd.Clamp&&v.AtPick&&s.inject!=='miss'){if(++s.closing>=6)s.grip=true}
 else s.closing=0
 if(!cmd.Clamp&&s.grip){s.grip=false;s.placed=true;s.x=730}
 s.age=next===p?s.age+1:0;s.phase=next
 if(p===8&&next===0)s.done=true
 if(s.t>1200)trip(s,'Simulation watchdog')
}
function runTests(plc){
 const rows=[]
 for(const [inj,want] of [['','complete'],['miss','Grip confirmation timeout'],['sensor','Part sensor timeout'],['stall','Motion timeout']]){
  let s=fresh();s.inject=inj
  while(!s.done&&!s.fault)scan(s,plc({...signals(s),...blank(),NextPhase:s.phase}))
  rows.push(((s.fault||'complete')===want?'PASS ':'FAIL ')+(inj||'cycle')+' '+(s.t*.05).toFixed(2)+'s')
 }
 let s=fresh();scan(s,{...blank(),Permit:1})
 rows.push((s.fault==='Pick interlock'?'PASS ':'FAIL ')+'pick blocked')
 s=fresh();scan(s,{...blank(),Belt:1},false)
 rows.push((s.x===30&&!s.q.Belt?'PASS ':'FAIL ')+'safety override')
 return rows.join('\n')
}
const db=indexedDB.open('cell01',1)
db.onupgradeneeded=()=>db.result.createObjectStore('events',{autoIncrement:true})
const pending=[]
db.onsuccess=()=>{while(pending.length)save(pending.shift());list()}
function save(e){
 if(db.readyState!=="done"){pending.push(e);return}
 const tx=db.result.transaction('events','readwrite')
 tx.objectStore('events').add(e)
 tx.onerror=()=>alert('History storage failed. Check browser storage.')
 tx.oncomplete=()=>{if(tab===3)list()}
}
function list(exportAll=false){
 const req=db.result.transaction('events').objectStore('events').getAll()
 req.onsuccess=()=>{
  if(exportAll)return download('history.json',JSON.stringify(req.result,null,2))
  const root=$('historyList');root.replaceChildren()
  for(const e of req.result.reverse()){
   const p=document.createElement('p');p.textContent=e.date+' · '+e.text+' '
   if(e.source){const b=document.createElement('button');b.textContent='Restore';b.onclick=()=>{draft(e.source);select(1)};p.append(b)}
   root.append(p)
  }
 }
}
function download(name,data){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:'text/plain'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
let tab=0,s=fresh(),source=localStorage.activePLC||standard,plc=compile(source),paused=false,guard=false,estop=false,locked=false,remote=false,epoch=0,busy=false,count=0,last='—',faults=0,recovery=null,elapsed=0
function eventLog(text,record=false,program){
 const date=new Date().toLocaleString(),line=document.createElement('div')
 line.textContent=(s.t/20).toFixed(2)+'s · '+text
 $('log').prepend(line);if($('log').childElementCount>100)$('log').lastChild.remove()
 if(record)save({date,text,source:program,mode:remote?'OpenPLC':'Browser',phase:s.phase,seconds:s.t/20,injection:s.inject})
}
function select(i){
 tab=i;document.querySelectorAll('.panel').forEach((x,j)=>x.hidden=i!==j)
 Array.from($('tabs').children).forEach((x,j)=>x.className=i===j?'active':'')
 if(i===3)list()
}
;['Event log','PLC editor','I/O','History','OpenPLC'].forEach((name,i)=>{
 const b=document.createElement('button');b.textContent=name;b.onclick=()=>select(i);$('tabs').append(b)
})
select(0)
function draft(src){$('code').value=localStorage.draftPLC=src}
draft(localStorage.draftPLC??source)
$('code').oninput=()=>localStorage.draftPLC=$('code').value
$('standard').onclick=()=>draft(standard)
$('download').onclick=()=>list(true)
function reset(msg){epoch++;eventLog(msg,true);s=fresh();paused=locked;draw()}
$('apply').onclick=()=>{
 try{
 const src=$('code').value,f=compile(src)
 plc=f;source=localStorage.activePLC=src;remote=false;reset('Browser program applied')
 eventLog('Saved PLC version',true,src);$('error').textContent='Saved. Browser PLC active.'
 }catch(e){$('error').textContent=e.message}
}
$('test').onclick=()=>{
 const result=runTests(plc);$('results').hidden=false;$('results').textContent='Saved browser PLC\n'+result;eventLog(result,true)
}
$('pause').onclick=()=>{if(locked||s.fault)return;paused=!paused;epoch++;eventLog(paused?'Paused':'Resumed',true);draw()}
$('reset').onclick=()=>reset('Cell reset')
for(const id of ['miss','sensor','stall'])$(id).onclick=()=>{
 if(s.fault)return
 if((id==='miss'&&(s.grip||s.phase>4))||(id==='sensor'&&s.phase>0)||id==='stall'&&(s.phase===8||s.phase===7&&!s.pose))s.next=id
 else{s.inject=id;s.next=''}
 eventLog('Injected '+$(id).textContent+(s.next?' next cycle':''),true);draw()
}
function safety(key){
 if(key==='stop')estop=!estop;else guard=!guard
 locked=paused=true;epoch++;s.q=blank();eventLog($(key).textContent+' · motion inhibited',true);draw()
}
$('stop').onclick=()=>safety('stop')
$('guard').onclick=()=>safety('guard')
$('ack').onclick=()=>{if(!guard&&!estop&&locked){locked=false;paused=true;eventLog('Safety reset · manual resume required',true);draw()}}
function pose(t){
 if(t<=20)return [465-145*t/20,104+76*t/20]
 if(t<=52){const a=(t-20)/32;return [320+410*a,180-115*Math.sin(Math.PI*a)]}
 const a=(t-52)/20;return [730-265*a,180-76*a-40*Math.sin(Math.PI*a)]
}
function move(id,x,y){$(id).setAttribute('transform','translate('+x+' '+y+')')}
$('steps').innerHTML=steps.map((n,i)=>'<div>'+i+'　'+n+'</div>').join('')
function draw(){
 let [x,y]=pose(s.pose),dx=x-510
 // Upper elbow follows a continuous bent path over the base.
 const ex=510+dx*0.45,ey=55+Math.abs(dx)*0.08
 $('arm').setAttribute('d',`M510 220L${ex} ${ey}L${x} ${y}`)
 move('joint',ex,ey);move('hand',x,y);move('box',s.grip?x:s.x,s.grip?y+34:214)
 const w=s.grip?32:39
 $('fingers').setAttribute('d',`M-${w} 27v30M${w} 27v30`)
 $('belt').setAttribute('stroke-dashoffset',s.x)
 $('eye').setAttribute('fill',signals(s).Present?'#4affc2':'#263849')
 $('badge').textContent=locked?'Safety stop':s.fault?'Fault':paused?'Paused':'● Running'
 $('mode').textContent=remote?'OpenPLC':'Browser PLC'
 $('pause').textContent=paused?'▶ Resume':'Ⅱ Pause'
 $('stop').textContent=estop?'Release E-stop':'◉ E-stop'
 $('guard').textContent=guard?'Close guard':'Open guard'
 $('safety').textContent=locked?(estop?'Release E-stop. ': '')+(guard?'Close guard. ':'')+'Motion blocked until safety reset.':'Guard closed · E-stop clear'
 $('notice').textContent=s.fault?s.fault+' · Reset cell to retry.':s.next?$(s.next).textContent+' queued':s.inject?$(s.inject).textContent+' active':''
 $('checks').textContent=s.fault||'Pick requires a stopped belt and a part. Transfer requires a confirmed grip.'
 Array.from($('steps').children).forEach((el,i)=>el.className=i===s.phase?'on':'')
 $('stats').innerHTML=['Cycle time','Last cycle','Parts placed','Faults'].map((n,i)=>'<div><small>'+n+'</small><strong>'+[(s.t/20).toFixed(2)+' s',last,count,faults][i]+'</strong></div>').join('')
 if(tab===2){const v={...signals(s),...s.q};$('io').innerHTML='<tr><th>PLC</th><th>Word</th><th>Signal</th><th>Value</th></tr>'+names.map((n,i)=>'<tr><td>'+(i<10?'IN':'OUT')+'</td><td>%MW'+i+'</td><td>'+n+'</td><td>'+v[n]+'</td></tr>').join('')}
}
async function tick(){
 if(busy||paused||locked||s.fault)return
 const input=signals(s),old=s.phase,key=epoch
 busy=true
 try{
 const cmd=remote?await exchange(input):plc({...input,...blank(),NextPhase:s.phase})
 if(key!==epoch)return
 scan(s,cmd,!locked);elapsed++
 if(old!==s.phase)eventLog(steps[s.phase])
 if(s.done){
  count++;last=(s.t/20).toFixed(2)+' s'
  eventLog('Sequence complete · '+last+(recovery!==null?' · recovery '+((elapsed-recovery)/20).toFixed(2)+' s':''),true)
  recovery=null;const next=s.next;s=fresh();s.inject=next||''
 }
 }catch(e){if(key===epoch)trip(s,e.message)}
 finally{busy=false}
 if(s.fault){faults++;recovery=elapsed;eventLog(s.fault,true)}
 draw()
}
$('connect').onclick=()=>{remote=true;reset('OpenPLC selected')}
$('local').onclick=()=>{remote=false;reset('Browser PLC selected')}
async function exchange(v){
 const res=await fetch('/scan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(inputs.map(k=>v[k])),signal:AbortSignal.timeout(2000)})
 if(!res.ok)throw Error('OpenPLC unavailable. Check bridge and runtime.')
 const values=await res.json()
 return Object.fromEntries(outputs.map((k,i)=>[k,values[i]]))
}
$('exportST').onclick=()=>{
 try{
 const src=$('code').value;compile(src)
 const defs=[...names,'RequestId','ReplyId'].map((n,i)=>'  '+n+' AT %MW'+i+' : INT;').join('\n')
 download('Cell.st',`PROGRAM Cell
VAR
${defs}
END_VAR
IF RequestId <> ReplyId THEN
${outputs.map(n=>n+' := '+(n==='NextPhase'?'Phase':'0')+';').join('\n')}
${src}
ReplyId := RequestId;
END_IF;
END_PROGRAM

CONFIGURATION Config0
 RESOURCE Res0 ON PLC
 TASK MainTask(INTERVAL := T#10ms, PRIORITY := 0);
 PROGRAM MainInstance WITH MainTask : Cell;
 END_RESOURCE
END_CONFIGURATION`)
 $('error').textContent='Exported editor contents.'
 }catch(e){$('error').textContent=e.message}
}
eventLog('Started session',true,source);draw()
function loop(){tick();setTimeout(loop,50/parseFloat($('speed').value))}
loop()
