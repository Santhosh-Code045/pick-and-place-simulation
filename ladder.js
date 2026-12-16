globalThis.createEditor = function(active,onRun,terminal,openTab,onEdit){
  const $=id=>document.getElementById(id)
  const P=CellPLC, clone=structuredClone
  const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
  const fmt=i=>String(i+1).padStart(2,'0')
  let draft=JSON.parse(localStorage.ladderDraft||'null')||clone(active)
  let dirty=false, external=false, working, index, isNew, rendered=[]
  const undo=[]
  const actionNames={Belt:'Run conveyor',Permit:'Approach carton',Transfer:'Move to pallet',Clamp:'Close gripper',
    ReturnHome:'Return home',Dispatch:'Send full pallet',RightLane:'Prefer right stack',Beacon:'Amber lamp',
    NextPhase:'Move to phase',Fault:'Trigger fault'}
  const descriptions={
    Age:'Age counts 50 ms scans since this phase started.',Force:'Grip force in newtons.',
    Weight:'Scale reading in grams at the pick station.',Phase:'Step number from 0 to 8.',
    Photoeye:'Beam broken on the infeed.',Present:'Proximity switch at the end of the belt.',
    Red:'Red carton at the reader.',Green:'Green carton at the reader.',Blue:'Blue carton at the reader.',
    AtTray:'Tool at the target pallet slot.',PalletPresent:'Carrier docked.',Full:'All eight slots occupied.',
    Loaded:'Cartons on this pallet.',RightLane:'Sampled on grip confirmation. The opposite side takes any overflow.',
    Beacon:'Amber light on the signal tower.',Fault:'1 = motion, 2 = grip, 3 = part detection. Higher codes are custom faults.',
    NextPhase:'MOV writes the target step when the rung passes. The machine checks every transition.'
  }
  function options(items,selected){
    return items.map(([v,label])=>'<option value="'+esc(v)+'"'+(v===selected?' selected':'')+'>'+esc(label)+'</option>').join('')
  }
  function wire(tag,symbol,sub,contact=false,out=false){
    return '<div class="wire'+(out?' out':'')+'"><b>'+esc(tag)+'</b><span'+(contact?' class="contact"':'')+'>'+esc(symbol)+'</span><small>'+esc(sub)+'</small></div>'
  }
  function display(r,i){
    const paths=r.branches.map(branch=>{
      const lines=branch.map(c=>{
        if(c.op==='NO'||c.op==='NC')return wire(c.tag||'?',c.op==='NO'?'│ │':'│/│',c.op,true)
        return wire(c.tag||'?',c.op+' '+(c.value??'?'),'')
      }).join('')
      return '<div class="path">'+(lines||wire('Empty','?',''))+'</div>'
    }).join('')
    const timer=P.timers.includes(r.out),mov=['NextPhase','Fault'].includes(r.out)
    const output=wire(r.out||'?',timer?'TON':mov?'MOV':'( )',timer?(r.value??'?')+' ms':mov?'→ '+(r.value??'?'):'Coil',!timer&&!mov,true)
    return '<span class="number">'+fmt(i)+'</span><div class="rungBody"><div class="caption"><span>'+esc(r.label||actionNames[r.out]||'New rung')+
      '</span><i aria-hidden="true">✎</i></div><div class="network"><div class="paths">'+paths+'</div>'+output+'</div></div>'
  }
  function refresh(){
    dirty=JSON.stringify(active)!==JSON.stringify(draft)
    $('draftState').textContent=dirty?'Draft':external?'Local copy':'● Live power'
    $('draftState').className=dirty?'draft':''
    $('undo').disabled=!undo.length
    const root=$('ladder'),scroll=root.scrollTop
    root.innerHTML=draft.map((r,i)=>'<button class="rung" aria-label="Edit rung '+(i+1)+' · '+esc(r.label)+'">'+display(r,i)+'</button>').join('')
    rendered=Array.from(root.children,(el,i)=>{
      el.onclick=()=>edit(i)
      const paths=Array.from(el.querySelectorAll('.path'),path=>({path,wires:path.querySelectorAll('.wire')}))
      return {el,paths,output:el.querySelector('.out'),group:el.querySelector('.paths')}
    })
    root.scrollTop=scroll
  }
  function power(trace){
    if(dirty||external)return
    rendered.forEach(({paths,output,group},i)=>{
      const tr=trace?.[i]
      paths.forEach(({path,wires},b)=>{
        const p=tr?.paths[b]
        path.classList.toggle('hot',!!p?.at(-1))
        wires.forEach((w,j)=>w.classList.toggle('hot',!!p?.[j]))
      })
      group.classList.toggle('hot',!!tr?.paths.some(p=>p.at(-1)))
      output.classList.toggle('hot',!!tr?.power)
    })
  }
  function check(verbose=true,simulate=false){
    const issues=P.validate(draft)
    const errors=issues.filter(e=>e.level==='error')
    if(!errors.length&&simulate){
      const trial=P.trial(draft)
      if(!trial.length)terminal('ok','Trial passed · 8 mixed cartons and pallet exchange')
      issues.push(...trial)
    }
    const warnings=issues.length-errors.length
    $('errors').textContent=errors.length+' error'+(errors.length===1?'':'s')+(warnings?' · '+warnings+' warnings':'')
    $('errors').className=issues.length?'issue':''
    rendered.forEach(({el},i)=>el.classList.toggle('err',issues.some(e=>e.i===i)))
    for(const issue of issues)terminal(issue.level,issue.message,issue.i)
    if(verbose&&!errors.length)terminal(warnings?'warn':'ok',draft.length+' rungs checked · '+warnings+' warnings')
    return !errors.length
  }
  function replace(program,remember=true,autosave=true){
    if(remember){undo.push(draft);if(undo.length>40)undo.shift()}
    draft=clone(program);localStorage.ladderDraft=JSON.stringify(draft)
    refresh();check(false)
    if(autosave)onEdit(draft)
  }
  function edit(i){
    index=i;isNew=i===draft.length
    working=isNew?P.rung('',[P.contact('')],''):clone(draft[i])
    $('rungTitle').textContent=isNew?'Add rung':'Edit rung '+fmt(i)
    $('rungLabel').value=working.label
    $('delete').hidden=isNew
    $('up').disabled=isNew||i===0
    $('down').disabled=isNew||i===draft.length-1
    renderForm()
    $('edit').showModal();$('edit').scrollTop=0
  }
  function preview(){
    $('preview').innerHTML='<div class="rung">'+display(working,index)+'</div>'
    const copy=draft.slice();copy[index]=working
    $('editErrors').textContent=P.validate(copy).filter(x=>x.i===index).map(x=>x.message).join(' ')
    const out=working.out
    $('editHelp').textContent=descriptions[out]||(P.timers.includes(out)?
      'On-delay timer. Read '+out+' below this rung. Set milliseconds in multiples of 50.':
      P.markers.includes(out)?'Use this internal coil as a contact below this rung.':'')
  }
  function button(text,fn,cls=''){
    const el=document.createElement('button');el.textContent=text;el.onclick=fn;el.className=cls;return el
  }
  function picker(items,selected,title,change){
    const el=document.createElement('select')
    el.setAttribute('aria-label',title);el.innerHTML=options(items,selected);el.onchange=()=>change(el.value)
    return el
  }
  function number(obj,title){
    const el=document.createElement('input');el.type='number';el.value=obj.value??'';el.min=0
    el.setAttribute('aria-label',title);el.oninput=()=>{obj.value=el.value===''?null:Number(el.value);preview()}
    return el
  }
  function renderForm(){
    const area=$('branches');area.replaceChildren()
    working.branches.forEach((branch,b)=>{
      const block=document.createElement('div')
      const path=document.createElement('div');path.className='row'
      path.innerHTML='<b>'+(b?'OR · Branch '+(b+1):'Main path')+'</b>'
      if(working.branches.length>1)path.append(button('Remove path',()=>{working.branches.splice(b,1);renderForm()},'link push'))
      block.append(path)
      branch.forEach((c,j)=>{
        const row=document.createElement('div');row.className='row'
        const signals=[['','Choose input…'],...P.read.map(n=>[n,n])]
        const tag=picker(signals,c.tag,'Contact signal',value=>{
          c.tag=value;c.op=P.words.includes(value)?'=':'NO';c.value=0;renderForm()
        })
        tag.title=descriptions[c.tag]||c.tag
        for(const opt of tag.options)opt.title=descriptions[opt.value]||opt.value
        const choices=P.words.includes(c.tag)?[]:[['NO','Normally open'],['NC','Normally closed']]
        for(const op of ['=','<>','>','<','>=','<='])choices.push([op,op==='<>' ? '≠':op])
        row.append(tag,picker(choices,c.op,'Contact type',op=>{c.op=op;renderForm()}))
        if(!['NO','NC'].includes(c.op)){
          if(c.tag==='Phase')row.append(picker(P.steps.map((s,k)=>[k,k+' · '+s]),c.value,'Step',v=>{c.value=Number(v);preview()}))
          else row.append(number(c,'Compare value'))
        }
        const del=button('✕',()=>{branch.splice(j,1);renderForm()},'danger')
        del.setAttribute('aria-label','Remove contact');row.append(del);block.append(row)
      })
      block.append(button('＋ Contact (AND)',()=>{branch.push(P.contact(''));renderForm()},'link'))
      area.append(block)
    })
    const out=$('action')
    out.replaceChildren(picker([['','Choose output…'],...P.write.map(n=>[n,n+' · '+(actionNames[n]||(P.timers.includes(n)?'On-delay timer':'Internal coil'))])],
      working.out,'Output',n=>{working.out=n;working.value=P.timers.includes(n)?300:1;renderForm()}))
    if(P.timers.includes(working.out))out.append(number(working,'Timer delay'),'ms')
    if(working.out==='NextPhase')out.append(picker(P.steps.map((n,i)=>[i,i+' · '+n]),working.value,'Target phase',v=>{working.value=Number(v);preview()}))
    if(working.out==='Fault')out.append(number(working,'Fault code'),'Fault code')
    preview()
  }
  $('rungLabel').oninput=()=>{working.label=$('rungLabel').value;preview()}
  $('branch').onclick=()=>{working.branches.push([P.contact('')]);renderForm()}
  function commit(move=0,remove=false){
    const next=draft.slice()
    if(!isNew)next.splice(index,1)
    if(!remove)next.splice(index+move,0,working)
    $('edit').close();replace(next)
    rendered[index+move]?.el.scrollIntoView({block:'nearest'})
  }
  $('keep').onclick=()=>commit()
  $('up').onclick=()=>commit(-1)
  $('down').onclick=()=>commit(1)
  $('delete').onclick=()=>commit(0,true)
  $('add').onclick=()=>edit(draft.length)
  $('undo').onclick=()=>{if(undo.length)replace(undo.pop(),false)}
  $('standard').onclick=()=>{replace(P.standard);terminal('info','Default ladder loaded. Save & run to apply.')}
  $('check').onclick=()=>check(true,true)
  $('apply').onclick=()=>{
    if(!check(true,true))return terminal('warn','Fix the marked rungs. The running program has not changed.')
    active=clone(draft);external=false;refresh();onRun(active)
  }
  $('guide').onclick=()=>$('helpDialog').showModal()
  $('stepGuide').innerHTML=P.steps.map((s,i)=>'<div>'+i+' · '+s+'</div>').join('')
  document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close())
  refresh();check()
  return {
    power,check,
    restore(program){openTab(0);replace(program,true,false);terminal('info','Version restored to draft. Save & run to apply.')},
    jump(i){openTab(0);if(rendered[i]){rendered[i].el.scrollIntoView({block:'nearest'});edit(i)}},
    exportST(){if(check())return P.exportST(draft)},
    setRemote(b){external=b;refresh()},
    snapshot(){return clone(draft)},
    get dirty(){return dirty}
  }
}
