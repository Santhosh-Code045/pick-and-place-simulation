// One invocation of the ladder controller represents 50 ms of plant time.
globalThis.CellPLC = (() => {
  const scanMs = 50, capacity = 8, transit = 56
  const steps = ['Feed carton','Stop belt','Check readiness','Approach carton','Grip carton',
    'Load pallet','Release carton','Return home','Release next carton']
  const inputs = ['Present','Stopped','Ready','AtPick','Gripped','AtTray','Placed','Home','Age','Phase',
    'Photoeye','Red','Blue','Green','Weight','PalletPresent','Full','Force','Loaded']
  const outputs = ['Belt','Permit','Clamp','Transfer','ReturnHome','NextPhase','Fault','RightLane','Dispatch','Beacon']
  const bits = outputs.filter(n => !['NextPhase','Fault'].includes(n))
  const markers = ['M1','M2','M3','M4'], timers = ['T1','T2','T3','T4']
  const words = ['Age','Phase','Weight','Force','Loaded']
  const read = [...inputs,...markers,...timers], write = [...outputs,...markers,...timers]
  const registers = [...inputs,...outputs,'RequestId','ReplyId']
  const faults = ['','Motion timeout','Grip confirmation timeout','Part sensor timeout']
  const colors = ['Red','Blue','Green']
  const comparisons = {
    NO: a=>a===1, NC: a=>a===0, '=':(a,b)=>a===b, '<>':(a,b)=>a!==b,
    '>':(a,b)=>a>b, '<':(a,b)=>a<b, '>=':(a,b)=>a>=b, '<=':(a,b)=>a<=b
  }
  const contact = (tag,op='NO',value=0) => ({tag,op,value})
  const phase = n=>contact('Phase','=',n)
  const rung = (label,series,out,value=1)=>({label,branches:[series],out,value})
  const standard = [
    rung('Run until the part reaches the stop',[phase(0),contact('Present','NC')],'Belt'),
    rung('Prefer the right lane for red cartons',[contact('Red')],'RightLane'),
    rung('Light the beacon for heavy cartons',[contact('Weight','>=',900)],'Beacon'),
    rung('Carton at the pick station',[phase(0),contact('Present')],'NextPhase',1),
    rung('Confirm belt stop',[phase(1),contact('Stopped')],'NextPhase',2),
    rung('Check robot and pallet',[phase(2),contact('Ready'),contact('PalletPresent')],'NextPhase',3),
    rung('Permit robot approach',[phase(3),contact('Stopped')],'Permit'),
    rung('Tool at pick position',[phase(3),contact('AtPick')],'NextPhase',4),
    {...rung('Hold during pick or transfer',[],'Clamp'),branches:[[phase(4)],[phase(5)]]},
    rung('Check grip feedback',[phase(4),contact('Gripped')],'NextPhase',5),
    rung('Move the load',[phase(5),contact('Gripped')],'Transfer'),
    rung('Arrived at pallet',[phase(5),contact('AtTray')],'NextPhase',6),
    rung('Confirm release',[phase(6),contact('Placed')],'NextPhase',7),
    rung('Return to standby',[phase(7)],'ReturnHome'),
    rung('Home confirmed',[phase(7),contact('Home')],'NextPhase',8),
    rung('Send the full pallet out',[phase(8),contact('Full'),contact('Home')],'Dispatch'),
    rung('Wait before next feed',[phase(8)],'T1',300),
    rung('Start a new cycle',[contact('T1'),contact('PalletPresent'),contact('Full','NC')],'NextPhase',0),
    rung('Step watchdog',[contact('Age','>=',90)],'Fault',1),
    rung('No grip after 1 second',[phase(4),contact('Age','>=',20)],'Fault',2),
    rung('Missing part after 3.5 seconds',[phase(0),contact('Age','>=',70)],'Fault',3)
  ]
  const blank = ()=>Object.fromEntries(outputs.map(n=>[n,0]))
  function validate(program) {
    const issues = [], writers = new Map()
    function report(i,message,level='error'){ issues.push({i,message,level}) }
    if(!program.length)report(-1,'Empty program. Add a rung or restore the default.')
    program.forEach(({branches,out,value},i)=>{
      if(!write.includes(out))report(i,'Choose an output coil or instruction.')
      if(!branches.length)report(i,'Add a branch.')
      branches.forEach((branch,b)=>{
        if(!branch.length)report(i,'Branch '+(b+1)+' has no contacts. Add a contact or delete the branch.')
        for(const c of branch){
          if(!read.includes(c.tag))report(i,'Choose an input for each contact.')
          if(!Object.hasOwn(comparisons,c.op))report(i,'Invalid contact type.')
          const binary = ['NO','NC'].includes(c.op)
          if(binary && words.includes(c.tag))report(i,c.tag+' needs a numeric comparison.')
          if(!binary && (!Number.isInteger(c.value)||c.value<0||c.value>32767))report(i,'Enter a whole comparison value from 0 to 32767.')
          if(c.tag==='Phase' && c.value>8)report(i,'Phase must be 0–8.')
          if(branch.some(a=>a.tag===c.tag&&a.op==='NC')&&c.op==='NO')report(i,c.tag+' cannot be both open and closed in series.')
        }
      })
      if(out==='NextPhase'&&(!Number.isInteger(value)||value<0||value>8))report(i,'Target phase must be 0–8.')
      if(out==='Fault'&&(!Number.isInteger(value)||value<1||value>32767))report(i,'Fault code must be 1–32767.')
      if(timers.includes(out)&&(!Number.isInteger(value)||value<50||value>30000||value%50))report(i,'Timer must be 50–30000 ms in 50 ms steps.')
      if(writers.has(out)&&!['NextPhase','Fault'].includes(out))
        report(i,out+' is already written on rung '+(writers.get(out)+1)+'. Use a parallel branch there.')
      writers.set(out,i)
    })
    program.forEach((r,i)=>{
      for(const c of r.branches.flat()){
        if([...markers,...timers].includes(c.tag)&&!(writers.get(c.tag)<i))
          report(i,'Define '+c.tag+' on a rung above this contact.')
      }
    })
    for(const tag of ['Belt','Permit','Clamp','Transfer','ReturnHome','Dispatch','NextPhase']){
      if(!writers.has(tag))report(-1,'Missing '+tag+'. Automatic operation may stop.','warn')
    }
    return issues
  }
  function controller(program) {
    const issue = validate(program).find(x=>x.level==='error')
    if(issue) throw Error(issue.message)
    const time = {}
    return input=>{
      const v = {...input,...blank(),NextPhase:input.Phase}
      const trace = [], writers = {}
      program.forEach(({branches,out,value},i)=>{
        const paths = branches.map(branch=>{
          let power = true
          return branch.map(c=>power=power&&comparisons[c.op](v[c.tag],c.value))
        })
        const power = paths.some(path=>path.at(-1))
        if(timers.includes(out)){
          time[out] = power ? Math.min(value+scanMs,(time[out]||0)+scanMs) : 0
          v[out] = +(time[out]>value)
        }else if(['NextPhase','Fault'].includes(out)){
          if(power)v[out]=value
        }else v[out]=+power
        if(power)writers[out]=i
        trace.push({paths,power:timers.includes(out)?!!v[out]:power})
      })
      return {...v,trace,writers}
    }
  }

  function fresh(index=0,load=[],choice='Mixed'){
    return {phase:0,age:0,t:0,index,load,feed:0,pose:0,grip:false,placed:false,closing:0,
      q:blank(),fault:'',inject:'',done:false,carton:{color:choice==='Mixed'?colors[index%3]:choice,
      weight:[450,1050,650,900,550][index%5]},slot:null,travel:0,shipped:false}
  }
  function signals(s){
    const seen=s.feed===42&&!s.grip&&!s.placed
    return {
      Present:+(seen&&s.inject!=='sensor'),Stopped:+!s.q.Belt,Ready:+(!s.pose&&!s.q.Belt&&!s.grip),
      AtPick:+(s.pose===20),Gripped:+s.grip,AtTray:+(s.pose===52),Placed:+s.placed,Home:+!s.pose,
      Age:s.age, Phase:s.phase,Photoeye:+(s.feed>=10&&s.feed<=17),
      ...Object.fromEntries(colors.map(n=>[n,+(seen&&s.carton.color===n)])),
      Weight:seen?s.carton.weight:0,PalletPresent:+!s.travel,Full:+(s.load.length===capacity),
      Force:s.grip?32:Math.min(25,s.closing*5),Loaded:s.load.length
    }
  }
  // Even slots are left, odd slots are right. Fill the back before the front.
  function slotFor(load,right){
    const free = [0,2,4,6,1,3,5,7].map(n=>right?n^1:n)
    return free.find(n=>!load.some(c=>c.slot===n))
  }
  function trip(s,message,rung=-1){ s.fault=message;s.badRung=rung;s.q=blank() }
  function scan(s,cmd,safe=true){
    if(!safe||s.fault){s.q=blank();return}
    const v=signals(s),p=s.phase
    const fail=(tag,message)=>trip(s,message,cmd.writers?.[tag]??-1)
    s.t++
    if(cmd.Fault)return fail('Fault',faults[cmd.Fault]||'PLC fault '+cmd.Fault)
    for(const k of bits)if(![0,1].includes(cmd[k]))return fail(k,'Invalid '+k+' output')
    if(cmd.Belt&&(s.pose||cmd.Permit||v.Present||p!==0))return fail('Belt','Belt interlock · feed only in phase 0 before detection')
    if(cmd.Permit&&(p!==3||!v.Stopped||!v.Present))return fail('Permit','Pick interlock · require phase 3, a stopped belt and a part')
    if(cmd.Transfer&&(!s.grip||p!==5||!v.PalletPresent))return fail('Transfer','Transfer interlock · require phase 5, grip and pallet')
    if(cmd.ReturnHome&&(!s.placed||p!==7))return fail('ReturnHome','Return interlock · confirm placement in phase 7')
    if(cmd.Clamp&&![4,5].includes(p))return fail('Clamp','Clamp interlock · use only in phases 4 and 5')
    if(cmd.Dispatch&&(!v.Full||p!==8||!v.Home))return fail('Dispatch','Dispatch interlock · require full pallet and home in phase 8')
    if(!cmd.Clamp&&s.grip&&!v.AtTray)return trip(s,'Dropped carton · keep Clamp on during transfer')
    const next=cmd.NextPhase
    const allow=[v.Present,v.Stopped,v.Ready&&v.PalletPresent&&!v.Full,v.AtPick,v.Gripped,v.AtTray,v.Placed,v.Home,s.placed&&!v.Full&&v.PalletPresent]
    if(next!==p&&(next!==(p+1)%9||!allow[p]))return fail('NextPhase','Sequence interlock · invalid transition '+p+' → '+next)
    s.q=Object.fromEntries(outputs.map(k=>[k,cmd[k]]))
    if(cmd.Belt)s.feed=Math.min(42,s.feed+1)
    if(s.inject!=='stall'){
      if(cmd.Permit)s.pose=Math.min(20,s.pose+1)
      if(cmd.Transfer)s.pose=Math.min(52,s.pose+1)
      if(cmd.ReturnHome&&s.pose)s.pose=s.pose>=71?0:s.pose+1
    }
    if(cmd.Clamp&&v.AtPick&&s.inject!=='miss'&&!s.grip){
      if(++s.closing>=6){s.grip=true;s.slot=slotFor(s.load,cmd.RightLane)}
    }else s.closing=0
    if(!cmd.Clamp&&s.grip){
      s.grip=false;s.placed=true
      s.load.push({...s.carton,slot:s.slot})
    }
    if(cmd.Dispatch&&++s.travel>=transit){
      s.load=[];s.travel=0;s.shipped=true
    }
    s.age=next===p?s.age+1:0;s.phase=next
    if(p===8&&next===0)s.done=true
    if(s.t>1200)trip(s,'Cell timed out after 60 s · check phase '+p)
  }
  function runTests(program){
    const rows=[]
    function check(ok,text){rows.push((ok?'PASS  ':'FAIL  ')+text)}
    function cycle(s){
      const plc=controller(program)
      while(!s.done&&!s.fault)scan(s,plc(signals(s)))
      return s
    }
    for(const [inj,want] of [['',''],['miss',faults[2]],['sensor',faults[3]],['stall',faults[1]]]){
      const s=cycle({...fresh(),inject:inj})
      check(s.fault===want,(inj||'cycle')+' · '+(s.t/20).toFixed(2)+' s'+(s.fault===want?'':' · '+(s.fault||'no fault')))
    }
    let s=fresh();scan(s,{...blank(),Permit:1})
    check(s.fault.startsWith('Pick interlock'),'pick interlock')
    s=fresh();scan(s,{...blank(),Belt:1},false)
    check(!s.feed&&!s.q.Belt,'safety override')
    let load=[]
    for(let n=0;n<capacity;n++){
      s=cycle(fresh(n,load));load=s.load
      if(!s.done)break
    }
    check(s.done&&s.shipped&&!s.load.length,'full pallet exchange')
    return rows.join('\n')
  }
  // Check a copy, never the running cell. A deliberate wait can be useful
  // in a student program, so these are advisory rather than compile errors.
  function trial(program){
    const run=controller(program)
    let load=[]
    for(let index=0;index<capacity;index++){
      const s=fresh(index,load)
      while(!s.done&&!s.fault)scan(s,run(signals(s)))
      if(s.fault){
        const warnings=[{i:s.badRung,level:'warn',message:'Trial carton '+(index+1)+' ('+
          s.carton.color+'), phase '+s.phase+' · '+s.fault}]
        const command=['Belt','','','Permit','Clamp','Transfer','','ReturnHome',s.load.length===capacity?'Dispatch':''][s.phase]
        const coil=program.findIndex(r=>r.out===command)
        if(coil>=0&&coil!==s.badRung)warnings.push({i:coil,level:'warn',message:'Check '+command+' and the phase advance conditions.'})
        return warnings
      }
      load=s.load
    }
    return []
  }
  // Emit equivalent scan-based ST for the optional external runtime.
  function exportST(program){
    const decl=registers.map((n,i)=>'  '+n+' AT %MW'+i+' : INT;')
    const code=outputs.map(n=>n+' := '+(n==='NextPhase'?'Phase':'0')+';')
    for(const n of [...markers,...timers])decl.push('  '+n+' : INT := 0;')
    for(const t of timers)decl.push('  '+t+'Elapsed : INT := 0;')
    program.forEach(({branches,out,value},i)=>{
      const test=branches.map(b=>'('+b.map(c=>
        '('+c.tag+' '+(c.op==='NO'?'= 1':c.op==='NC'?'= 0':c.op+' '+c.value)+')'
      ).join(' AND ')+')').join(' OR ')
      code.push('(* Rung '+(i+1)+' *)')
      if(timers.includes(out)){
        code.push('IF '+test+' THEN',
          '  IF '+out+'Elapsed < '+value+' THEN '+out+'Elapsed := '+out+'Elapsed + 50; '+out+' := 0; ELSE '+out+' := 1; END_IF;',
          'ELSE '+out+'Elapsed := 0; '+out+' := 0; END_IF;')
      }else if(['NextPhase','Fault'].includes(out))code.push('IF '+test+' THEN '+out+' := '+value+'; END_IF;')
      else code.push('IF '+test+' THEN '+out+' := 1; ELSE '+out+' := 0; END_IF;')
    })
    return ['PROGRAM Cell','VAR',...decl,'END_VAR','IF RequestId <> ReplyId THEN',...code,
      'ReplyId := RequestId;','END_IF;','END_PROGRAM','','CONFIGURATION Config0',' RESOURCE Res0 ON PLC',
      ' TASK MainTask(INTERVAL := T#10ms, PRIORITY := 0);',' PROGRAM MainInstance WITH MainTask : Cell;',
      ' END_RESOURCE','END_CONFIGURATION'].join('\n')
  }
  return {steps,inputs,outputs,markers,timers,words,read,write,registers,colors,contact,rung,standard,
    fresh,signals,scan,trip,validate,controller,runTests,trial,exportST,capacity,scanMs,transit,blank,slotFor}
})()
