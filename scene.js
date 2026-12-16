// Cell dimensions are in metres. The robot has base yaw, two fixed-length
// links and a leveling wrist. The pallet slots share the controller's IDs.
globalThis.createCellView = function(canvas){
  const T=THREE, scene=new T.Scene()
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'})
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.6))
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  scene.background=new T.Color(0xe0e7ee)
  const camera=new T.OrthographicCamera(-6,6,4,-4,.05,75)
  const light=new T.DirectionalLight(0xfff5e6,2.45)
  light.position.set(4,10,5)
  light.castShadow=true
  Object.assign(light.shadow.camera,{left:-7,right:7,top:6,bottom:-5,near:.1,far:30})
  light.shadow.mapSize.set(1024,1024)
  light.shadow.normalBias=.018
  scene.add(light,new T.HemisphereLight(0xf6fbff,0xcccfd6,1.96))
  const rim=new T.DirectionalLight(0xdceaff,1.45)
  rim.position.set(-4,6,-7);scene.add(rim)
  const sky=0x148ad1, steel=0x8294a8, bright=0xd6e0e9, dark=0x243649,
    rubber=0x152332, yellow=0xffab09, gold=0xf3820c, wood=0xd69a58
  const hues={Red:0xd94840,Blue:0x2475da,Green:0x0d9f82}
  const materials=new Map()
  function mat(c){
    if(typeof c==='object')return c
    if(!materials.has(c))materials.set(c,new T.MeshStandardMaterial({color:c,metalness:[bright,steel].includes(c)?.42:.09,roughness:.58}))
    return materials.get(c)
  }
  function glow(c){return new T.MeshBasicMaterial({color:c})}
  function group(parent,x=0,y=0,z=0){
    const obj=new T.Group();obj.position.set(x,y,z);parent.add(obj);return obj
  }
  const cube=new T.BoxGeometry(1,1,1), round=new T.CylinderGeometry(1,1,1,32)
  function mesh(parent,geometry,c,x,y,z){
    const m=new T.Mesh(geometry,mat(c))
    m.position.set(x,y,z);parent.add(m);m.castShadow=true;m.receiveShadow=true
    return m
  }
  function box(parent,c,x,y,z,w,h,d){
    const m=mesh(parent,cube,c,x,y,z);m.scale.set(w,h,d);return m
  }
  function cyl(parent,c,x,y,z,r,h,axis='y'){
    const m=mesh(parent,round,c,x,y,z);m.scale.set(r,h,r)
    if(axis==='z')m.rotation.x=Math.PI/2
    if(axis==='x')m.rotation.z=Math.PI/2
    return m
  }
  function decal(parent,text,x,y,z,w,h,color='#33475a',floor=false){
    const surface=document.createElement('canvas')
    surface.width=512;surface.height=96
    const ctx=surface.getContext('2d')
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 68px Arial';ctx.fillStyle=color
    ctx.fillText(text,256,50,502)
    const map=new T.CanvasTexture(surface);map.colorSpace=T.SRGBColorSpace
    const face=mesh(parent,new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map,transparent:true,depthWrite:false}),x,y,z)
    face.castShadow=false;if(floor)face.rotation.x=-Math.PI/2
    return face
  }
  const ground=box(scene,0xb8c3cc,0,-.07,0,60,.14,60)
  ground.castShadow=false
  const grid=new T.GridHelper(50,50,0xa3b0bf,0xa3b0bf)
  grid.position.y=.003;grid.material.transparent=true;grid.material.opacity=.43;scene.add(grid)
  for(const z of [-2.52,2.35])box(scene,0xfafcff,-.4,.007,z,10,.012,.042)
  for(const x of [-5.4,4.6])box(scene,0xfafcff,x,.007,-.085,.042,.012,4.97)
  for(let i=0;i<14;i++)box(scene,yellow,-4.9+i*.68,.011,-2.43,.38,.012,.09)
  for(const x of [.46,3.08])box(scene,dark,x,.01,.73,.045,.015,2.4)
  for(let i=0;i<4;i++){
    for(const sign of [-1,1])box(scene,0x728698,3.36+i*.33,.016,.7+.105*sign,.065,.014,.27).rotation.y=sign*-.68
  }
  decal(scene,'01    INFEED',-3.36,.021,1.98,2.02,.35,'#53687b',true)
  decal(scene,'02    LOAD',1.79,.021,2.05,1.88,.32,'#53687b',true)

  // Conveyor legs, side rails, rollers, belt and a pair of photoelectric posts.
  for(const x of [-4.7,-1.55]){
    for(const z of [.19,1.21]){
      box(scene,steel,x,.48,z,.13,.91,.13)
      box(scene,dark,x,.055,z,.26,.11,.25)
    }
    box(scene,steel,x,.28,.7,.1,.105,1.05)
  }
  box(scene,rubber,-3.05,1,.7,4.28,.205,1.07)
  const belt=[]
  for(let i=0;i<22;i++)belt.push(box(scene,0x425665,0,1.11,.7,.175,.024,1.03))
  for(const z of [.1,1.30]){
    box(scene,steel,-3.05,.965,z,4.46,.33,.115)
    box(scene,bright,-3.05,1.118,z,4.51,.056,.142)
    for(let i=0;i<13;i++)cyl(scene,dark,-5.13+i*.35,.98,z+.063,.033,.018,'z')
  }
  for(const x of [-5.19,-.91])cyl(scene,dark,x,1,.7,.122,1.07,'z')
  box(scene,sky,-1.6,.785,1.31,1.07,.13,.18)
  box(scene,0x35485d,-1.6,.653,1.31,.92,.135,.16)
  for(const z of [.085,1.325]){
    box(scene,dark,-3.74,1.27,z,.155,.56,.135)
    box(scene,sky,-3.74,1.49,z,.165,.16,.168)
  }
  const beam=box(scene,glow(0xff4957),-3.74,1.48,.7,.018,.018,1.28)
  const reader=glow(0x2ad9ce),prox=glow(0x294450)
  box(scene,dark,-1.6,1.29,.064,.28,.7,.15)
  box(scene,bright,-1.6,1.64,.064,.32,.29,.24)
  cyl(scene,reader,-1.6,1.64,.205,.096,.06,'z')
  box(scene,dark,-1.22,1.21,1.32,.19,.39,.16)
  cyl(scene,prox,-1.22,1.315,1.409,.063,.026,'z')
  // Stack light and cabinet.
  box(scene,0x9aabb8,-1.43,.58,-1.4,.78,1.16,.75)
  box(scene,bright,-1.43,.6,-1.005,.7,1,.05)
  box(scene,dark,-1.43,.71,-.974,.41,.29,.04)
  box(scene,sky,-1.43,.71,-.947,.34,.22,.02)
  cyl(scene,steel,-1.43,1.68,-1.4,.037,1.12)
  const lamps=[glow(0x08d89d),glow(yellow),glow(0xff4943)]
  lamps.forEach((c,i)=>{cyl(scene,c,-1.43,2.17+i*.17,-1.4,.107,.154)})
  cyl(scene,dark,-1.43,2.63,-1.4,.11,.075)

  // Mobile pallet carrier with fork openings, timber runners and top boards.
  const carrier=group(scene)
  for(const x of [-.72,.72])for(const z of [-.82,.82]){
    cyl(carrier,rubber,x,.177,z,.177,.15,'z')
    cyl(carrier,steel,x,.177,z,.102,.166,'z')
  }
  box(carrier,0x174d77,0,.34,0,2.13,.35,1.75)
  box(carrier,sky,0,.408,0,2.2,.235,1.82)
  box(carrier,dark,0,.54,0,2.23,.08,1.86)
  for(const x of [-.85,.85])box(carrier,glow(0x7bfff3),x,.4,.918,.28,.065,.025)
  decal(carrier,'AGV   01',0,.42,.923,.72,.17,'#ffffff')
  for(const x of [-.94,0,.94]){
    box(carrier,wood,x,.619,0,.25,.078,1.92)
    for(const z of [-.85,0,.85])box(carrier,0xb27a44,x,.738,z,.25,.16,.22)
  }
  for(let i=0;i<7;i++)box(carrier,i%2?0xe6b979:0xdca967,0,.857,(i-3)*.277,2.17,.078,.25)
  const palletLight=glow(0x33ffc7)
  box(scene,dark,2.99,.35,-.34,.11,.7,.13)
  box(scene,palletLight,2.99,.72,-.34,.13,.075,.14)

  function carton(parent){
    const g=group(parent)
    g.body=box(g,hues.Red,0,.315,0,.82,.63,.74)
    box(g,0xffdfad,0,.635,0,.135,.012,.738)
    box(g,0xffdfad,0,.535,.372,.135,.2,.012)
    box(g,0xf9fafa,-.15,.256,.375,.32,.205,.012)
    for(let j=0;j<7;j++)box(g,dark,-.278+j*.038,.26,.383,j%3===0?.024:.012,.123,.006)
    return g
  }
  const stock=Array.from({length:8},()=>carton(carrier)),moving=carton(scene)
  function slot(n){return [(n%2?1:-1)*.51,.896+Math.floor(n/4)*.642,(Math.floor(n/2)%2?1:-1)*.47]}

  // A two-link arm rotates around the vertical axis of its pedestal.
  const baseZ=-1.15, shoulder=1.51, L1=1.96, L2=1.93
  box(scene,dark,0,.092,baseZ,1.4,.184,1.39)
  for(const x of [-.59,.59])for(const z of [-.59,.59])cyl(scene,steel,x,.195,z+baseZ,.062,.064)
  cyl(scene,steel,0,.56,baseZ,.53,.77)
  cyl(scene,rubber,0,.95,baseZ,.55,.16)
  cyl(scene,yellow,0,1.07,baseZ,.53,.17)
  const turret=group(scene,0,shoulder,baseZ)
  box(turret,yellow,0,-.166,0,.76,.52,.66)
  function joint(parent,r,width){
    cyl(parent,gold,0,0,0,r,width,'x')
    cyl(parent,dark,0,0,0,r*.77,width+.045,'x')
    cyl(parent,steel,0,0,0,r*.52,width+.068,'x')
    cyl(parent,rubber,0,0,0,r*.34,width+.08,'x')
  }
  joint(turret,.4,.79)
  function link(length,w){
    const g=group(turret)
    box(g,yellow,0,0,length*.5,w,w*.88,length)
    box(g,gold,0,-w*.38,length*.5,w*.82,w*.21,length*.87)
    box(g,dark,0,w*.46,length*.53,w*.41,.053,length*.58)
    for(const k of [.31,.7])box(g,0x36414c,0,w*.47,length*k,w*.65,.067,.079)
    return g
  }
  const upper=link(L1,.52),fore=link(L2,.405),elbow=group(turret),wrist=group(turret)
  joint(elbow,.35,.65);joint(wrist,.235,.475)
  const hand=group(scene)
  cyl(hand,rubber,0,-.114,0,.176,.215)
  cyl(hand,bright,0,-.243,0,.153,.091)
  box(hand,dark,0,-.336,0,.39,.135,1.01)
  box(hand,steel,0,-.417,0,.29,.046,.99)
  const jaws=[-1,1].map(sign=>{
    const jaw=group(hand)
    box(jaw,bright,0,-.616,0,.23,.401,.058)
    box(jaw,rubber,0,-.712,-sign*.039,.212,.181,.025)
    return jaw
  })
  const ease=t=>{t=Math.min(1,Math.max(0,t));return t*t*(3-2*t)}
  const blend=(a,b,t)=>a.map((k,i)=>k+(b[i]-k)*ease(t))
  function pose(t,n){
    const home=[-.66,2.88,.34],pick=[-1.6,2.253,.7],above=[-1.6,3.46,.7]
    const [x,y,z]=slot(n??0),place=[1.77+x,y+1.131,.7+z],over=[place[0],3.46,place[2]]
    if(t<=10)return blend(home,above,t/10)
    if(t<=20)return blend(above,pick,(t-10)/10)
    if(t<=27)return blend(pick,above,(t-20)/7)
    if(t<=45)return blend(above,over,(t-27)/18)
    if(t<=52)return blend(over,place,(t-45)/7)
    if(t<=60)return blend(place,over,(t-52)/8)
    return blend(over,home,(t-60)/12)
  }
  function positionArm([x,y,z]){
    hand.position.set(x,y,z)
    const radius=Math.hypot(x,z-baseZ),dy=y-shoulder
    const bend=Math.acos(T.MathUtils.clamp((radius*radius+dy*dy-L1*L1-L2*L2)/(2*L1*L2),-1,1))
    const a=Math.atan2(dy,radius)+Math.atan2(L2*Math.sin(bend),L1+L2*Math.cos(bend))
    turret.rotation.y=Math.atan2(x,z-baseZ)
    upper.rotation.x=-a
    elbow.position.set(0,L1*Math.sin(a),L1*Math.cos(a))
    fore.position.copy(elbow.position);fore.rotation.x=bend-a
    wrist.position.set(0,dy,radius)
  }
  let yaw=.29,pitch=.46,zoom=1,dirty=true
  function updateCamera(){
    const aspect=canvas.clientWidth/Math.max(1,canvas.clientHeight)
    const h=Math.max(6.48,11.85/aspect)/zoom
    const target=new T.Vector3(-.38,1.64,.08)
    Object.assign(camera,{left:-h*aspect/2,right:h*aspect/2,top:h/2,bottom:-h/2})
    camera.position.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)).multiplyScalar(19).add(target)
    camera.lookAt(target);camera.updateProjectionMatrix();dirty=true
  }
  new ResizeObserver(()=>{
    if(!canvas.clientWidth)return
    renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);updateCamera()
  }).observe(canvas)
  let drag=null
  canvas.onpointerdown=e=>{drag=e;canvas.setPointerCapture(e.pointerId)}
  canvas.onpointermove=e=>{
    if(!drag)return
    yaw-=(e.clientX-drag.clientX)*.009
    pitch=T.MathUtils.clamp(pitch+(e.clientY-drag.clientY)*.008,.08,1.55)
    drag=e;updateCamera()
  }
  canvas.onlostpointercapture=()=>drag=null
  function view(action){
    if(action==='home'){yaw=.29;pitch=.46;zoom=1}
    if(action==='top'){yaw=0;pitch=1.55;zoom=1}
    if(action==='in'||action==='out')zoom=T.MathUtils.clamp(zoom*(action==='in'?1.15:1/1.15),.63,2.6)
    updateCamera()
  }
  canvas.ondblclick=()=>view('home')
  let lastKey=''
  function render(s,v,halted){
    const key=[s.index,s.feed,s.pose,s.grip,s.placed,s.travel,s.load.length,s.closing,s.carton.color,s.q.Beacon,v.Present,halted].join('/')
    if(key===lastKey&&!dirty)return
    lastKey=key;dirty=false
    const tool=pose(s.pose,s.slot);positionArm(tool)
    const gap=s.grip?.421:.476-.055*Math.min(1,s.closing/6)
    jaws[0].position.z=-gap;jaws[1].position.z=gap
    moving.visible=!s.placed
    moving.body.material=mat(hues[s.carton.color])
    const distance=s.feed*(3.13/42)
    if(s.grip)moving.position.set(tool[0],tool[1]-1.131,tool[2])
    else moving.position.set(-4.73+distance,1.122,.7)
    belt.forEach((m,i)=>m.position.x=-5.15+(i*.19+distance)%4.18)
    const t=s.travel/CellPLC.transit
    carrier.position.set(1.77+9*ease(2*Math.min(t,1-t)),0,.7)
    stock.forEach((item,i)=>{
      const c=s.load[i];item.visible=!!c&&t<.5
      if(item.visible){item.position.set(...slot(c.slot));item.body.material=mat(hues[c.color])}
    })
    prox.color.set(v.Present?0x18fdac:0x294450)
    beam.visible=!v.Photoeye
    reader.color.set(v.Weight?hues[s.carton.color]:0x2ad9ce)
    palletLight.color.set(v.PalletPresent?0x33ffc7:0xe95949)
    lamps[0].color.set(halted?0x264b47:0x11e3a5)
    lamps[1].color.set(s.q.Beacon?0xffbd21:0x926926)
    lamps[2].color.set(halted?0xff3222:0x812e31)
    renderer.render(scene,camera)
  }
  return {render,view}
}
