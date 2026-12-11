'use strict';
(() => {
 const $=id=>document.getElementById(id);
 const funds=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
 const map=$('map'), svg=$('overlay'), ns='http://www.w3.org/2000/svg';
 const query=window.location?.search?new URLSearchParams(window.location.search):null;
 let ref=null,refs={};
 let areas={},bairros=[],revision=0,points=[],mode='overview',tested=null,busy=false,dirty=false,viewProject,lastTap=null,touches=new Set();
 let areaFilter=null,creatingDistrict=false,submittingDistrict=false,loaded=false;
 let backupSelection=null,backupRun=0,backupRestoring=false;
 let protectedDelete=false,deletingTarget=null,deletingBusy=false,trashRows=[],recoveringTrash=false;
 let boundaryOpen=false,boundaryPair='centro',boundaryReference={},boundaryLines={},showBoundaryOriginal=false,boundaryDrag=null,boundaryTracing=false,boundaryFill=null,boundaryPlans={},boundarySaving=false;
 const boundaryPairs={
   centro:{label:'Tucum e Centro',names:['Tucum','Centro'],note:'Avenida Rodoviária do lado do Centro. Prévia, não publicada.'},
   santo:{label:'Tucum e Santo Antônio',names:['Tucum','Santo Antonio'],note:'Prévia, não publicada.'}
 };
 let snapPreview=null,lastSnapped=null,manualSnap=new Set(),cutIssue=null;
 let hoveredArea=null,batchReview=null,batchCommit=false;
 let limitFlow={step:'start',revision:null,issues:[],message:'',ok:false};
 let limitTarget=null,failedLimits=new Set();
 const limitKey=i=>JSON.stringify([i?.kind,i?.label,i?.line]);
 const selectableShapes=new Map(),overviewLabels=new Map();
 let searchRun=0,searchFocus=null,overlapCache={key:null,shapes:[]};
 let selectedTestPoint="",testPointKey="",pendingPoint=null;
 let testRoads=null,coverageEnabled=false,coverageData=null,coverageVersion=-1,coverageRoads=[];
 const filters=['all','active','missing'];
 let label='',price=NaN,drag=null,history=[],future=[],guidePointer=null,drawingNew=false,nextAutoSave=false,autoTimer=null,autoSaving=false,cornerFocus=false,selectedCorner=null;
 let backupKey=null,backupBase='',pendingLocal=null,localConflict=false,reconnecting=false;
 let sharedSegments=new Map();
 const currentSegment=()=>sharedSegments.get(boundaryPair);
 const boundaryLine=()=>boundaryLines[boundaryPair]??boundaryPlans[boundaryPair]?.points??boundaryReference[boundaryPair]?.points??[];

 const inBoundaryPreview=()=>boundaryOpen&&mode==='overview';
 const online=()=>window.navigator?.onLine!==false;
 const cache=(()=>{
   if(typeof ZoneDraftCache==='undefined')return null;
   try{
     let writer=window.crypto?.randomUUID?.()??Math.random().toString(36).slice(2);
     try{
       const key='chefe-bairros:editor-tab';
       const existing=window.sessionStorage?.getItem(key);
       if(existing)writer=existing;else window.sessionStorage?.setItem(key,writer);
     }catch{}
     return ZoneDraftCache.create(window.localStorage,writer);
   }catch{return null;}
 })();
 const drawStackCache=(()=>{
   if(typeof DrawHistoryCache==='undefined')return null;
   try{return DrawHistoryCache.create(window.sessionStorage);}catch{return null;}
 })();
 function keepDrawHistory(currentPoints=points){
   if(!drawStackCache||!district()||localConflict||(!history.length&&!future.length))return;
   drawStackCache.save(district(),DrawHistoryCache.version(current(),currentPoints),{history,future});
 }
 function loadDrawHistory(){
   if(!drawStackCache||!district()||pendingLocal)return;
   const stacks=drawStackCache.load(district(),DrawHistoryCache.version(current(),points));
   if(stacks){history=stacks.history;future=stacks.future;}
 }
 const baseOf=record=>typeof ZoneDraftCache==='undefined'?'':ZoneDraftCache.version(record);
 function stashLocal(bairro=$('district').dataset.previous){
   if(!cache||!bairro||!dirty)return false;
   const key=cache.put({bairro,base:backupBase,label,fee:price,points,drawingNew});
   if(!key)return false;
   if(backupKey&&backupKey!==key)cache.remove(backupKey);
   backupKey=key;return true;
 }
 function resetLocal(record=null){
   backupKey=null;backupBase=baseOf(record);pendingLocal=null;localConflict=false;
 }
 function loadLocal(copy){
   backupKey=copy.key;backupBase=copy.base;dirty=true;
   points=structuredClone(copy.points);label=copy.label;price=copy.fee;drawingNew=Boolean(copy.drawingNew);
 }
 function retainOnDevice(){
   if(!stashLocal()){notice('Sem conexão e não foi possível guardar neste aparelho. Não feche a tela.','error');return;}
   notice('Salvo neste aparelho. O rascunho será enviado quando voltar a conexão.');
 }
 function setCornerFocus(on){
   cornerFocus=on;
   if(on)document.body.dataset.cornerFocus='yes';
   else delete document.body.dataset.cornerFocus;
 }
 function pauseAutosave(){
   const waiting=autoTimer!==null;
   if(waiting){window.clearTimeout(autoTimer);autoTimer=null;}
   return waiting;
 }
 function flushAutosave(){
   if(!pauseAutosave()||!dirty||!district())return Promise.resolve(false);
   return act('draft',true);
 }
 function queueAutosave(){
   pauseAutosave();stashLocal();keepDrawHistory();
   if(localConflict){notice('Existe uma versão mais nova. Revise a cópia do aparelho antes de enviar.','error');buttons();return;}
   if(!online()){retainOnDevice();buttons();return;}
   if(points.length<3){
     if(current().draft||current().active)notice('O último rascunho válido foi mantido. Marque pelo menos três pontos.','error');
     else notice(backupKey?'Salvo neste aparelho. Marque pelo menos três pontos.':'');
     buttons();return;
   }
   if(!ChefeZones.clean(points)){
     showCutIssue({error:'O contorno não é válido.',issue:ChefeZones.contourIssue(points)});return;
   }
   notice('Salvando rascunho…');
   autoTimer=window.setTimeout(flushAutosave,420);
   buttons();
 }
 const remember=(previous=points)=>{history.push(structuredClone(previous));if(history.length>45)history.shift();future=[];lastSnapped=null;};
 function magnetNeighbors(){
   return Object.entries(areas).flatMap(([bairro,record])=>{
     const polygon=record.active??record.draft;
     return bairro!==district()&&polygon?.points?.length>=3?[polygon]:[];
   });
 }
 function pickSnap(p,nearby=[]){
   if(mode!=='draw')return null;
   const candidate=ChefeZones.nearestBoundary(p,magnetNeighbors());
   if(!candidate||nearby.some(v=>v&&ChefeZones.meters(candidate.point,v)<2))return null;
   if(viewProject){
     const a=viewProject(p),b=viewProject(candidate.point);
     if(Math.hypot(a.x-b.x,a.y-b.y)>16)return null;
   }
   return candidate;
 }
 function paintSnap(){
   const el=$('snap-guide');el.hidden=mode!=='draw'||!viewProject||!snapPreview;
   if(el.hidden)return;
   const [a,b]=snapPreview.edge.map(viewProject),p=viewProject(snapPreview.point),line=$('snap-line'),dot=$('snap-dot');
   for(const [k,v] of Object.entries({x1:a.x,y1:a.y,x2:b.x,y2:b.y}))line.setAttribute(k,v);
   dot.setAttribute('cx',p.x);dot.setAttribute('cy',p.y);
 }
 function resetSnap(){lastSnapped=null;snapPreview=null;manualSnap=new Set();}
 function drawGuide(){
   const el=$('draw-guide');
   el.hidden=!viewProject||mode!=='draw'||!drawingNew||points.length===0;
   if(el.hidden)return;
   const start=viewProject(points[0]),last=viewProject(points.at(-1));
   const line=(id,a,b)=>{
     const node=$(id);node.style.display=b?'':'none';
     if(!b)return;
     node.setAttribute('x1',a.x);node.setAttribute('y1',a.y);node.setAttribute('x2',b.x);node.setAttribute('y2',b.y);
   };
   line('guide-close',last,points.length>1?start:null);
   line('guide-cursor',last,drag?null:guidePointer);
 }
 function centerOf(poly){
   const a=poly[0];let area=0,x=0,y=0;
   for(let i=0;i<poly.length;i++){
     const p=poly[i],q=poly[(i+1)%poly.length],px=p.lon-a.lon,py=p.lat-a.lat,qx=q.lon-a.lon,qy=q.lat-a.lat;
     const f=px*qy-qx*py;area+=f;x+=(px+qx)*f;y+=(py+qy)*f;
   }
   const aim=Math.abs(area)>1e-15?{lat:a.lat+y/(3*area),lon:a.lon+x/(3*area)}:a;
   if(ChefeZones.inside(aim,poly))return aim;
   const lat=poly.map(p=>p.lat),lon=poly.map(p=>p.lon),y0=Math.min(...lat),y1=Math.max(...lat),x0=Math.min(...lon),x1=Math.max(...lon);
   let best=a,score=0;
   for(let i=1;i<7;i++)for(let j=1;j<7;j++){
     const p={lat:y0+(y1-y0)*i/7,lon:x0+(x1-x0)*j/7};
     if(ChefeZones.inside(p,poly)){const d=ChefeZones.margin(p,poly);if(d>score){best=p;score=d;}}
   }
   return best;
 }
 function screenPoint(e){
   const b=map.getBoundingClientRect();return engine.pointAt(e.clientX-b.left,e.clientY-b.top);
 }
 function moveVertex(i,p){points[i]=p;dirty=true;}
 function startVertex(e,i,bairro){
   if(busy||e.button!==0||drag||mode==='test'||e.pointerType==='touch'&&touches.size)return;
   e.preventDefault();e.stopPropagation();lastTap=null;touches.clear();
   const fromOverview=mode==='overview';
   if(fromOverview&&!selectDistrict(bairro,{keepView:true}))return;
   if(!points[i])return;
   selectedCorner=null;
   drag={id:e.pointerId,index:i,from:structuredClone(points),x:e.clientX,y:e.clientY,moved:false,fromOverview,wasQueued:pauseAutosave()};
   setCornerFocus(true);document.body.dataset.dragging='yes';
   map.setPointerCapture(e.pointerId);buttons();
 }
 function keyVertex(e,i,bairro){
   const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
   if(!viewProject||mode==='test'||busy)return;
   if(e.key==='Enter'||e.key===' '){
     e.preventDefault();e.stopPropagation();
     if(mode==='overview'&&!selectDistrict(bairro,{keepView:true}))return;
     if(drawingNew&&i===0&&ChefeZones.clean(points)){void finishDrawing();return;}
     if(points[i]){selectedCorner=i;setCornerFocus(true);buttons();if(points.length>3)$('remove-corner').focus?.();}
     return;
   }
   if(!delta)return;
   if(mode==='overview'&&!selectDistrict(bairro,{keepView:true}))return;
   if(!points[i])return;
   e.preventDefault();e.stopPropagation();setCornerFocus(true);remember();const {x,y}=viewProject(points[i]),step=e.shiftKey?12:4;
   moveVertex(i,engine.pointAt(x+delta[0]*step,y+delta[1]*step));queueAutosave();
   svg.querySelector('[data-vertex="'+i+'"]')?.focus();
 }
 const district=()=>$('district').value;
 const fee=()=>price;
 const formFee=()=>{const raw=$('fee').value.trim().replace(',','.');return /^\d+(\.\d{1,2})?$/.test(raw)?Number(raw):NaN;};
 const active=()=>Object.entries(areas).flatMap(([bairro,v])=>v.active?[{bairro,...v.active}]:[]);
 const saved=()=>Object.entries(areas).flatMap(([bairro,v])=>{
   const area=v.draft??v.active;
   const isActive=v.active&&(!v.draft||JSON.stringify(v.active)===JSON.stringify(v.draft));
   return area?.points?.length>=3?[{bairro,...area,state:isActive?'active':'draft'}]:[];
 });
 const rateName=(area)=>area.label??area.bairro;
 const hasDraftChanges=record=>Boolean(record.draft&&JSON.stringify(record.draft)!==JSON.stringify(record.active));
 function areaPickingAllowed(){
   return !busy&&!drag&&!inBoundaryPreview()&&(mode==='overview'||mode==='view'||(mode==='draw'&&!drawingNew));
 }
 function areaAt(p){
   if(!areaPickingAllowed()||!Number.isFinite(p?.lat)||!Number.isFinite(p?.lon))return null;
   if(district()&&points.length>=3&&ChefeZones.inside(p,points))return null;
   const candidates=saved().filter(a=>a.bairro!==district()).reverse();
   const inside=candidates.find(a=>ChefeZones.inside(p,a.points));
   if(inside)return inside.bairro;
   if(!viewProject||mode==='draw')return null;
   const cursor=viewProject(p);
   let best=null,closest=4;
   for(const area of candidates){
     const ring=area.points.map(viewProject);
     for(let i=0;i<ring.length;i++){
       const a=ring[i],b=ring[(i+1)%ring.length],dx=b.x-a.x,dy=b.y-a.y;
       const t=Math.max(0,Math.min(1,((cursor.x-a.x)*dx+(cursor.y-a.y)*dy)/(dx*dx+dy*dy||1)));
       const d=Math.hypot(cursor.x-a.x-t*dx,cursor.y-a.y-t*dy);
       if(d<closest){closest=d;best=area.bairro;}
     }
   }
   return best;
 }
 function paintAreaHover(bairro,force=false){
   if(!areaPickingAllowed())bairro=null;
   if(!force&&hoveredArea===bairro)return;
   for(const group of [selectableShapes,overviewLabels]){
     group.get(hoveredArea)?.setAttribute('data-area-hover','no');
     group.get(bairro)?.setAttribute('data-area-hover','yes');
   }
   hoveredArea=bairro;
   if(bairro)map.dataset.areaHover='yes';else delete map.dataset.areaHover;
 }
 function editAreaFromMap(bairro){
   if(!bairro||bairro===district()||!areaPickingAllowed())return false;
   paintAreaHover(null);
   return selectDistrict(bairro,{keepView:true});
 }
 function mapGutters(){
   const h=map.clientHeight;
   const top=$('floating-top').getBoundingClientRect();
   const bottom=$('floating-bottom').getBoundingClientRect();
   const mapBounds=map.getBoundingClientRect();
   const t=Math.max(0,Math.min(top.bottom-mapBounds.top,h*.46));
   const b=Math.max(0,Math.min(mapBounds.bottom-bottom.top,h*.36));
   map.style.setProperty('--map-top',Math.ceil(t)+'px');
   return {top:t,bottom:b};
 }
 function fitMap(all){
   if(all.length)engine.fit(all,mapGutters());
   else{mapGutters();engine.show({lat:-4.210869,lon:-44.4509456});}
 }
 function placeCard(x,y,lowX,highX,lowY,highY,width,height,placed){
   const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
   if(lowX>highX||lowY>highY)return null;
   const shiftX=width+8,shiftY=height+8;
   const xs=[clamp(x,lowX,highX),lowX,highX],ys=[clamp(y,lowY,highY),lowY,highY];
   for(const q of placed){
     xs.push(clamp(q.x-shiftX,lowX,highX),clamp(q.x+shiftX,lowX,highX));
     ys.push(clamp(q.y-shiftY,lowY,highY),clamp(q.y+shiftY,lowY,highY));
   }
   let best=null,dist=Infinity;
   for(const px of new Set(xs))for(const py of new Set(ys)){
     const d=(px-x)**2+(py-y)**2;
     if(d>=dist||placed.some(q=>Math.abs(px-q.x)<shiftX-.01&&Math.abs(py-q.y)<shiftY-.01))continue;
     best={x:px,y:py};dist=d;
   }
   return best;
 }
 const current=()=>areas[district()]??{};
 const notice=(text,tone='')=>{$('notice').textContent=text;$('notice').dataset.tone=tone;};
 function cutLocations(issue){
   return [...(issue.markers??[]),...(issue.shapes??[]).flat(2),...(issue.segments??[]).flat()];
 }
 function showCutIssue(adjustment,automatic=false){
   pauseAutosave();
   const issue=adjustment.issue??{kind:'unknown'};
   const places=cutLocations(issue);
   const names=(issue.neighbors??[]).join(', ');
   const message={
     'short-edge':'Dois cantos ficaram a menos de 2 m. Use Ajustar automático ou afaste um ponto junto à marca vermelha.',
     crossed:'Duas linhas cruzam ou quase se tocam. Mova um canto no trecho vermelho até separar as linhas.',
     'small-area':'Depois do encaixe, a área ficou pequena demais. Aumente o contorno no trecho indicado.',
     'large-area':'A área ficou grande demais. Reduza o contorno indicado.',
     'point-count':'O contorno precisa ter entre 3 e 80 cantos. Revise os pontos.',
     outside:'Há um canto fora da área do mapa. Traga o ponto de volta para a cidade.',
     covered:'Todo o desenho ficou dentro de outra área. Mova o contorno para fora do destaque.',
     'split-or-hole':adjustment.error+' Mova um canto para evitar o trecho sombreado.',
     'wide-change':adjustment.error,
     'residual-overlap':'As áreas ainda se sobrepõem. Arraste um canto para fora do trecho vermelho.'
   }[issue.kind]??(places.length?'Não foi possível encaixar neste trecho. Ajuste um canto perto do destaque.':adjustment.error);
   cutIssue={...issue,bairro:district(),key:JSON.stringify(points)};
   const feedback=automatic?(issue.kind==='wide-change'?adjustment.error:
     'Não encontrei um encaixe seguro para este trecho. O desenho foi mantido.'):message;
   notice(feedback+(names?' Divisa com '+names+'.':'')+' Nenhuma área publicada mudou.','error');
   buttons();
 }
 $('show-cut-location').onclick=()=>{
   if(!cutIssue)return;
   const locations=cutIssue.markers?.length?cutIssue.markers:cutLocations(cutIssue);
   if(locations.length)fitMap(locations);
 };
 function drawShapes(project){
   viewProject=project;svg.replaceChildren();selectableShapes.clear();overviewLabels.clear();
   const shape=(poly,css,closed)=>{
     if(!poly.length)return;
     const el=document.createElementNS(ns,closed?'polygon':'polyline');
     el.setAttribute('class',css);el.setAttribute('points',poly.map(p=>{const {x,y}=project(p);return x+','+y;}).join(' '));svg.append(el);return el;
   };
   const circle=(p,css,r)=>{
     const {x,y}=project(p),el=document.createElementNS(ns,'circle');
     el.setAttribute('class',css);el.setAttribute('cx',x);el.setAttribute('cy',y);el.setAttribute('r',r);svg.append(el);
   };
   const savedAreas=saved();
   if(mode==='overview'&&coverageEnabled&&!inBoundaryPreview()){
     const confirmed=active();
     for(const a of confirmed){
       const start=a.points[0],offset=12/(111320*Math.cos(start.lat*Math.PI/180));
       const width=Math.max(3,2*Math.abs(project({...start,lon:start.lon+offset}).x-project(start).x));
       const el=document.createElementNS(ns,'polygon');
       el.setAttribute('class','coverage-edge-band');
       el.setAttribute('stroke-width',String(width));
       el.setAttribute('points',a.points.map(p=>{const {x,y}=project(p);return x+','+y;}).join(' '));svg.append(el);
     }
     if(coverageData){
       if(coverageVersion!==revision){coverageRoads=ChefeZones.measureCoverage(coverageData,confirmed);coverageVersion=revision;}
       for(const section of coverageRoads)shape(section,'coverage-unmapped-road',false);
     }
   }
   for(const area of savedAreas){
     if(inBoundaryPreview()&&!currentSegment()){
       if(showBoundaryOriginal&&boundaryPairs[boundaryPair].names.includes(area.bairro))shape(area.points,'boundary-current',true);
       continue;
     }
     if(mode!=='overview'&&area.bairro===district()&&area.state==='draft')continue;
     const outline=area.state==='active'?'outline-live':'coverage-draft';
     const polygon=shape(area.points,outline+(cornerFocus&&area.bairro!==district()?' outline-muted':''),true);
     if(polygon&&area.bairro!==district()&&areaPickingAllowed())selectableShapes.set(area.bairro,polygon);
   }
   if(mode==='overview'&&!inBoundaryPreview()&&limitFlow.revision===revision){
     for(const issue of limitFlow.issues)if(issue.line?.length)
       shape(issue.line,issue.overlap?'limit-overlap':'limit-gap',!!issue.ring);
   }
   const labels=$('all-area-labels');labels.replaceChildren();
   if(mode==='overview'&&(!inBoundaryPreview()||currentSegment())){
     const placed=[],width=Math.min(172,map.clientWidth-16),height=46;
     const gutters=mapGutters();
     const x0=width/2+8,x1=map.clientWidth-width/2-8;
     const y0=gutters.top+height/2+6,y1=map.clientHeight-gutters.bottom-height/2-6;
     for(const area of [...savedAreas].sort((a,b)=>Number(b.state==='active')-Number(a.state==='active'))){
       const {x,y}=project(centerOf(area.points));
       if(x<0||x>map.clientWidth||y<0||y>map.clientHeight)continue;
       const position=placeCard(x,y,x0,x1,y0,y1,width,height,placed);
       if(!position)continue;
       const {x:px,y:py}=position;
       placed.push(position);
       if(Math.abs(py-y)>10||Math.abs(px-x)>10){
         const line=document.createElementNS(ns,'line');line.setAttribute('x1',x);line.setAttribute('y1',y);
         line.setAttribute('x2',px);line.setAttribute('y2',py);line.setAttribute('stroke','#8a7043');line.setAttribute('stroke-width','1');svg.append(line);
       }
       const wrap=document.createElement('div'),b=document.createElement('button'),action=document.createElement('button');
       const name=document.createElement('strong'),price=document.createElement('span');
       wrap.className='overview-label';wrap.dataset.state=area.state;wrap.style.left=px+'px';wrap.style.top=py+'px';wrap.style.width=width+'px';
       wrap.setAttribute('data-map-control','');
       overviewLabels.set(area.bairro,wrap);
       wrap.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse')paintAreaHover(area.bairro);});
       name.textContent=rateName(area);price.textContent=funds.format(area.fee);
       b.type='button';b.className='overview-open';
       b.setAttribute('aria-label',rateName(area)+', '+price.textContent+(area.state==='active'?', área ativa':', rascunho')+'. Editar contorno.');
       b.append(name,price);b.onclick=()=>editAreaFromMap(area.bairro);
       const isDraft=area.state==='draft';
       const actionName=(isDraft?'Publicar área e taxa de ':'Editar nome e taxa de ')+rateName(area);
       action.type='button';action.className=isDraft?'map-publish':'overview-pencil';
       action.disabled=busy;action.setAttribute('aria-label',actionName);action.setAttribute('title',actionName);
       const icon=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
       icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');
       path.setAttribute('d',isDraft?'m5 12 4 4 10-10':'m14 6 4 4M4 20l4.5-1L20 7.5 16.5 4 5 15.5 4 20Z');
       icon.append(path);action.append(icon);
       action.onclick=()=>isDraft?quickPublish(area.bairro):selectDistrict(area.bairro,{onSelected:()=>openMeta()});
       const controls=document.createElement('div');controls.className='badge-actions';
       controls.setAttribute('role','group');controls.setAttribute('aria-label','Ações do bairro');
       const trash=document.createElement('button');trash.type='button';trash.className='delete-area';trash.disabled=busy;
       trash.setAttribute('aria-label','Excluir bairro '+rateName(area));trash.setAttribute('title','Excluir bairro');
       const bin=document.createElementNS(ns,'svg'),binPath=document.createElementNS(ns,'path');
       bin.setAttribute('viewBox','0 0 24 24');bin.setAttribute('aria-hidden','true');
       binPath.setAttribute('d','M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m5 4v6m4-6v6');
       bin.append(binPath);trash.append(bin);trash.onclick=()=>openDelete(area.bairro,rateName(area));
       controls.append(action,trash);wrap.append(b,controls);labels.append(wrap);
     }
   }
   paintAreaHover(selectableShapes.has(hoveredArea)?hoveredArea:null,true);
   if(inBoundaryPreview()){
     const line=boundaryLine();
     if(boundaryFill&&!showBoundaryOriginal)for(const [i,fill] of boundaryFill.entries())shape(fill.points,'boundary-side side-'+i,true);
     shape(line,'boundary-proposal',false);
     line.forEach((p,i)=>{
       circle(p,'boundary-point',4);
       if(currentSegment()&&i!==1)return;
       const {x,y}=project(p),hit=document.createElementNS(ns,'circle');
       for(const [k,v] of Object.entries({cx:x,cy:y,r:15,class:'boundary-hit',tabindex:0,role:'button','data-boundary-point':i,'aria-label':'Ajustar ponto '+(i+1)+' da prévia com as setas'}))hit.setAttribute(k,v);
       hit.addEventListener('pointerdown',e=>{
         if(e.button!==0||boundaryDrag)return;
         e.preventDefault();e.stopPropagation();lastTap=null;
         boundaryDrag={id:e.pointerId,index:i,from:line};
         map.setPointerCapture?.(e.pointerId);
       });
       hit.addEventListener('keydown',e=>{
         const step={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
         if(!step)return;
         e.preventDefault();e.stopPropagation();
         moveBoundaryPoint(i,engine.pointAt(x+step[0]*3,y+step[1]*3));
         svg.querySelector?.('[data-boundary-point="'+i+'"]')?.focus?.();
       });
       svg.append(hit);
     });
   }
   if(!cornerFocus&&ref&&district()===ref.bairro)shape(ref.points,'reference-outline',true);
   const sketch=mode==='draw'&&drawingNew;
   shape(points,sketch?'outline-sketch':'outline-draft',!sketch&&points.length>=3);
   if(mode==='draw'&&points.length>=3){
     const key=revision+':'+district()+':'+JSON.stringify(points);
     if(overlapCache.key!==key)overlapCache={key,shapes:ChefeZones.overlapHighlight(points,ChefeZones.neighborContours(areas,district()))};
     for(const polygon of overlapCache.shapes){
       const path=document.createElementNS(ns,'path');
       const d=polygon.map(ring=>ring.map((p,i)=>{
         const {x,y}=project(p);return (i?'L':'M')+x+' '+y;
       }).join(' ')+' Z').join(' ');
       path.setAttribute('class','overlap-highlight');
       path.setAttribute('d',d);path.setAttribute('fill-rule','evenodd');svg.append(path);
     }
   }
   if(mode==='draw'&&cutIssue){
     for(const polygon of cutIssue.shapes??[]){
       const path=document.createElementNS(ns,'path');
       path.setAttribute('class','cut-conflict-area');
       path.setAttribute('d',polygon.map(ring=>ring.map((p,i)=>{
         const q=project(p);return (i?'L':'M')+q.x+' '+q.y;
       }).join(' ')+' Z').join(' '));
       path.setAttribute('fill-rule','evenodd');svg.append(path);
     }
     for(const segment of cutIssue.segments??[])shape(segment,'cut-conflict-edge',false);
     for(const point of cutIssue.markers??[])circle(point,'cut-conflict-marker',11);
   }
   if(searchFocus&&mode!=='test')for(const path of searchFocus)shape(path,'map-found-street',false);
   drawGuide();paintSnap();
   if(!cornerFocus&&ref&&district()===ref.bairro)for(const segment of ref.sections)shape(segment.points,'reference-street',false);
   if(tested)circle(tested,'test-dot',6);
   const handles=mode==='overview'&&!inBoundaryPreview()?savedAreas:mode==='draw'?[{bairro:district(),points}]:[];
   for(const area of handles)area.points.forEach((p,i)=>{
     circle(p,mode==='overview'?'vertex overview-vertex':sketch&&i===0?'vertex vertex-start':'vertex',sketch&&i===0?7:mode==='overview'?4:5);
     const {x,y}=project(p),hit=document.createElementNS(ns,'circle');
     hit.setAttribute('cx',x);hit.setAttribute('cy',y);hit.setAttribute('r',mode==='overview'?'14':'17');
     hit.setAttribute('class','vertex-hit');hit.setAttribute('tabindex','0');hit.setAttribute('role','button');
     hit.setAttribute('data-area',area.bairro);hit.setAttribute('data-vertex',i);
     hit.setAttribute('aria-label',sketch&&i===0&&points.length>=3?'Primeiro ponto. Pressione Enter para fechar o contorno.':area.bairro+' · Ajustar canto '+(i+1)+' com as setas');
     hit.addEventListener('pointerdown',e=>startVertex(e,i,area.bairro));
     hit.addEventListener('keydown',e=>keyVertex(e,i,area.bairro));svg.append(hit);
   });
   const popup=$('corner-actions');
   const chosen=mode==='draw'&&!drag&&Number.isInteger(selectedCorner)?points[selectedCorner]:null;
   popup.hidden=!chosen;
   if(chosen){
     circle(chosen,'corner-selected',6);
     const {x,y}=project(chosen);
     popup.style.left=Math.min(map.clientWidth-50,Math.max(6,x+9))+'px';
     popup.style.top=Math.max(8,Math.min(map.clientHeight-50,y-50))+'px';
     $('remove-corner').disabled=busy||points.length<=3;
     $('remove-corner').title=points.length<=3?'O contorno precisa de pelo menos três pontos.':'Excluir ponto';
   }
   const badge=$('area-label');
   badge.hidden=points.length<3||!district()||mode==='test'||(drawingNew&&!ChefeZones.clean(points));
   if(!badge.hidden){
     const {x,y}=project(centerOf(points));
     badge.style.left=x+'px';badge.style.top=y+'px';
     $('area-label-name').textContent=label;
     $('area-label-fee').textContent=Number.isFinite(fee())?funds.format(fee()):'Definir taxa';
   }
 }
 const engine=mapaDestino({surface:map,tiles:$('tiles'),smoothZoom:true,canZoom:()=>!drag&&!boundaryDrag,onGesture:()=>{lastTap=null;cancelCornerGesture();},onChange(){},onDraw:drawShapes,onCoverage(ok,settled){
   if(!ok&&settled)noteMap('Mapa indisponível. Recarregue antes de desenhar.');
   else if(ok&&$('test-result').dataset.mapError==='true')noteMap('');
 }});
 function noteMap(text){$('test-result').dataset.mapError=String(!!text);$('test-result').textContent=text||'Use o modo de teste para conferir o contorno.';}
 function updateTestPointControls(){
   const saved=current().testPoints??[],show=mode==='test',select=$('saved-test-points');
   const key=district()+':'+JSON.stringify(saved);
   if(key!==testPointKey){
     select.replaceChildren();
     const prompt=document.createElement('option');prompt.value='';prompt.textContent='Pontos guardados';select.append(prompt);
     for(const p of saved){
       const option=document.createElement('option');option.value=p.id;option.textContent=p.label;select.append(option);
     }
     testPointKey=key;
   }
   if(!saved.some(p=>p.id===selectedTestPoint))selectedTestPoint='';
   select.value=selectedTestPoint;select.disabled=busy;
   $('test-point-controls').hidden=!show||(!tested&&!saved.length);
   $('test-points-label').hidden=!saved.length;
   $('save-test-point').hidden=!tested||Boolean(selectedTestPoint);
   $('save-test-point').disabled=busy||saved.length>=12;
   $('remove-test-point').hidden=!selectedTestPoint;
   $('remove-test-point').disabled=busy;
 }
 function buttons(){
   const record=current(),ready=!!district()&&!busy&&mode!=='overview';
   if(cutIssue&&(mode!=='draw'||cutIssue.bairro!==district()||cutIssue.key!==JSON.stringify(points)))cutIssue=null;
   $('show-cut-location').hidden=!cutIssue||!cutLocations(cutIssue).length;
   $('show-cut-location').disabled=busy||!!drag;
   $('map-coverage-tools').hidden=mode!=='overview'||!loaded;
   const pendingCount=ChefeZones.pendingDrafts(areas).length,batchButton=$('open-publish-drafts');
   if(limitFlow.revision!==null&&limitFlow.revision!==revision){
     limitFlow={step:'start',revision:null,issues:[],message:'',ok:false};limitTarget=null;failedLimits.clear();renderLimitIssues();
   }
   const showLimits=loaded&&mode==='overview'&&!inBoundaryPreview();
   $('limit-flow').hidden=!showLimits;
   const limitAction=$('limit-action');
   limitAction.hidden=limitFlow.step==='clear';
   limitAction.disabled=busy;
   limitAction.textContent={start:'Verificar limites e unir',again:'Verificar de novo',review:'Ver pendências'}[limitFlow.step]??'Verificar de novo';
   $('limit-target').hidden=limitTarget===null||limitFlow.step!=='review';
   $('limit-target-name').textContent=limitTarget?.label??'';
   $('limit-resolve').disabled=busy||!Number.isInteger(limitTarget?.id)||failedLimits.has(limitKey(limitTarget));
   const limitStatus=$('limit-status');
   limitStatus.hidden=!limitFlow.message;
   limitStatus.textContent=limitFlow.message;
   limitStatus.dataset.tone=limitFlow.ok?'ok':'';
   batchButton.hidden=!showLimits||!pendingCount||limitFlow.step!=='clear';
   batchButton.disabled=busy;
   batchButton.textContent='Publicar';
   $('boundary-preview').hidden=!inBoundaryPreview();
   $('open-boundary-preview').setAttribute('aria-expanded',String(inBoundaryPreview()));
   $('boundary-original').setAttribute('aria-pressed',String(showBoundaryOriginal));
   $('boundary-reset').hidden=!boundaryLines[boundaryPair]&&!boundaryPlans[boundaryPair];
   const plan=boundaryPlans[boundaryPair];
   $('boundary-joint').hidden=!inBoundaryPreview()||boundaryPair!=='centro'||!plan||
     plan.appliedAt>=plan.confirmedAt||JSON.stringify(ChefeZones.cleanSharedLine(boundaryLine()))!==JSON.stringify(plan.points);
   $('boundary-joint').disabled=busy||boundarySaving;
   $('boundary-rollback').hidden=!inBoundaryPreview()||boundaryPair!=='centro'||!plan?.lastJoint||!plan.appliedAt;
   $('boundary-rollback').disabled=busy||boundarySaving;
   const shared=currentSegment();
   $('boundary-save-shared').hidden=!inBoundaryPreview()||!shared;
   $('boundary-save-shared').disabled=busy||boundarySaving||!boundaryFill;
   $('boundary-confirm').hidden=Boolean(shared);
   $('boundary-confirm').disabled=busy||boundarySaving||boundaryTracing||!ChefeZones.cleanSharedLine(boundaryLine())||
     JSON.stringify(ChefeZones.cleanSharedLine(boundaryLine()))===JSON.stringify(boundaryPlans[boundaryPair]?.points);
   $('coverage-legend').hidden=!coverageEnabled||mode!=='overview'||inBoundaryPreview();
   const editing=mode==='draw'&&!!district();
   $('leave-draw').hidden=!editing;$('leave-draw').disabled=busy||!!drag;
   $('editor-title').textContent=editing?(drawingNew?'Desenhar ':'Editar ')+(label||district()):'Bairros e taxas';
   const editingPoints=editing&&points.length>0;
   const canActivate=hasDraftChanges(record);
   $('undo').hidden=mode!=='draw'||history.length===0;
   $('undo').disabled=!ready||$('undo').hidden;
   $('keep-unsnapped').hidden=mode!=='draw'||!lastSnapped;
   $('keep-unsnapped').disabled=!ready;
   $('redo').hidden=mode!=='draw'||future.length===0;
   $('redo').disabled=!ready||$('redo').hidden;
   $('auto-fit-corners').hidden=!editingPoints||points.length<3;
   $('auto-fit-corners').disabled=!ready||!!drag||localConflict;
   $('finish-corners').hidden=!editingPoints;
   $('finish-corners').disabled=busy||!!drag||points.length<3;
   $('finish-corners').textContent=drawingNew?'Concluir desenho':'Concluir ajuste';
   $('clear').hidden=!editingPoints;$('clear').disabled=!ready||!editingPoints;
   $('edit-meta').hidden=canActivate&&mode==='view'&&!dirty;
   $('edit-meta').disabled=!ready;
   $('quick-publish-area').hidden=!canActivate||mode!=='view'||dirty;
   $('quick-publish-area').disabled=!ready;
   $('delete-area').hidden=!(record.active||record.draft)||mode!=='view';
   $('delete-area').disabled=!ready||$('delete-area').hidden;
   $('new-area').hidden=mode==='draw'||mode==='test'||!loaded;
   $('new-area').disabled=busy;
   const canSaveDraft=dirty&&points.length>=3&&Number.isFinite(fee())&&Boolean(ChefeZones.clean(points));
   $('save').hidden=!canSaveDraft||autoTimer!==null||autoSaving;
   $('save').disabled=!ready||!canSaveDraft||localConflict;
   $('recover-local').hidden=!(district()&&pendingLocal);
   $('recover-local').disabled=busy||reconnecting;
   const drawingUnfinished=drawingNew&&mode==='draw';
   const publishInEditor=editing&&!drawingUnfinished&&(canActivate||dirty);
   $('publish').hidden=editing?!publishInEditor:dirty||!canActivate;
   $('publish').disabled=!ready||!!drag||localConflict||
     (editing?(!publishInEditor||!Number.isFinite(fee())||!ChefeZones.clean(points)):(dirty||!canActivate));
   $('deactivate').hidden=!record.active;$('deactivate').disabled=!ready;
   const restore=ChefeZones.restoration(record);
   $('restore-published').hidden=!restore||JSON.stringify(restore)===JSON.stringify(record.draft);
   $('restore-published').disabled=!ready||mode==='draw'||localConflict;
   $('open-history').hidden=mode==='draw'||!(record.active||record.draft||record.history?.length);
   $('open-history').disabled=!ready;
   $('more').hidden=cornerFocus||mode==='overview'||!district()||
     (!editingPoints&&!record.active&&$('restore-published').hidden&&$('open-history').hidden);
   if($('more').hidden)$('more').open=false;
   $('center-add').hidden=cornerFocus||mode==='overview'||mode==='view';$('center-add').disabled=!ready;
   $('draw').disabled=busy||mode==='overview';
   $('test').hidden=!district()||!(record.active||record.draft)||mode==='draw';
   $('test').disabled=busy||$('test').hidden;
   $('center-add').textContent=mode==='draw'?'Marcar no centro':'Testar no centro';
   $('district').disabled=busy||!bairros.length;
   $('fee').disabled=$('zone-name').disabled=!ready;
   $('draw').textContent=drawingUnfinished&&points.length?'Desenhando':editing&&points.length?'Só visualizar':points.length?'Editar contorno':'Desenhar área';
   const meta=bairros.find(b=>b.name===district());
   const status=$('area-status');status.dataset.state=record.active?'active':'';
   status.textContent=mode==='overview'?'Clique em uma área para editar · Amarelo: rascunho · Verde: área ativa':record.active?'Área ativa'+(dirty?' · edição não salva':canActivate?' · rascunho pendente':''):dirty?'Edição não salva':record.draft?'Rascunho salvo · não ativo':meta?.mapped?'Falta mapear · algumas ruas reconhecidas':meta?'Falta mapear a área':'';
   updateTestPointControls();mapGutters();
   if(viewProject)drawShapes(viewProject);
 }
 function selectDistrict(value,options={}){
   const previous=$('district').dataset.previous;
   if(busy||drag){$('district').value=previous;return false;}
   if(value!==previous&&autoTimer!==null){
     $('district').value=previous;
     void flushAutosave().then(ok=>{if((ok||backupKey)&&district()===previous)selectDistrict(value,options);});
     return false;
   }
   if(value!==previous&&dirty&&!stashLocal(previous)&&!window.confirm('Descartar o desenho ainda não salvo deste bairro?')){
     $('district').value=$('district').dataset.previous;return;
   }
   $('district').value=value;$('district').dataset.previous=value;searchFocus=null;
   selectedCorner=null;setCornerFocus(false);
   if(value!==previous||options.keepView){
     if(value)choose(options);else overview();
   }
   options.onSelected?.();
   return true;
 }
 function renderChecklist(){
   const ul=$('coverage-rows');ul.replaceChildren();
   const currentLabel=district()?(label||district()):'Todas as áreas';
   $('coverage-title').textContent=areaFilter==='missing'?'A mapear':currentLabel;
   $('coverage-title').setAttribute('title',currentLabel);
   $('overview').hidden=areaFilter!==null;
   $('open-trash').hidden=areaFilter!==null;
   $('map-backup-menu').hidden=areaFilter!==null;
   $('create-district').hidden=areaFilter===null;
   $('new-area-dismiss').hidden=$('coverage-filters').hidden=areaFilter===null;
   $('new-area').setAttribute('aria-expanded',String(areaFilter!==null));
   for(const v of filters)$('filter-'+v).setAttribute('aria-pressed',String(areaFilter===v));
   for(const option of $('district').options??[]){
     const n=option.value,meta=bairros.find(b=>b.name===n);
     option.textContent=n?(areas[n]?.draft?.label??areas[n]?.active?.label??meta?.label??n)+(!areas[n]?.draft&&!areas[n]?.active?' · falta mapear':''):'Todos os bairros';
   }
   const status=n=>areas[n]?.active?'active':areas[n]?.draft?'draft':'missing';
   const priority={active:0,draft:1,missing:2};
   const rows=[...bairros].sort((a,b)=>priority[status(a.name)]-priority[status(b.name)]||(a.label??a.name).localeCompare(b.label??b.name,'pt-BR'));
   const activeCount=rows.filter(b=>status(b.name)==='active').length,draftCount=rows.filter(b=>status(b.name)==='draft').length;
   $('coverage-count').textContent=activeCount+' ativos · '+draftCount+' rascunhos · '+(rows.length-activeCount-draftCount)+' a mapear';
   const visible=rows.filter(b=>areaFilter===null?status(b.name)!=='missing':areaFilter==='all'||status(b.name)===areaFilter);
   const empty=$('coverage-empty');
   empty.hidden=visible.length>0;
   empty.textContent=empty.hidden?'':areaFilter===null?'Nenhuma área mapeada. Use o + amarelo para começar.':areaFilter==='active'?'Nenhuma área ativa.':areaFilter==='missing'?'Nenhum bairro pendente.':'Nenhum bairro cadastrado.';
   ul.scrollTop=0;
   for(const item of visible){
     const n=item.name,s=status(n);
     const li=document.createElement('li'),b=document.createElement('button');
     b.type='button';b.className='coverage-row';b.dataset.status=s;b.setAttribute('aria-current',String(n===district()));
     const mark=document.createElement('span'),label=document.createElement('span'),state=document.createElement('small');
     mark.className='check-mark';mark.setAttribute('aria-hidden','true');mark.textContent=s==='missing'?'○':'✓';
     label.textContent=areas[n]?.draft?.label??areas[n]?.active?.label??item.label??n;
     if(s==='missing')label.setAttribute('title',label.textContent);
     state.textContent={active:'Área ativa',draft:'Rascunho pronto',missing:'Falta mapear'}[s];
     b.append(mark,label,state);
     const startDrawing=areaFilter!==null&&s==='missing';
     const pick=(edit=false,keepMap=false)=>{
       const recenter=n===district()&&mode==='view'&&!dirty;
       return selectDistrict(n,{keepView:keepMap&&n!==district(),onSelected(){
         $('coverage-list').open=false;
         if(areaFilter!==null){areaFilter=null;renderChecklist();}
         if(recenter&&!edit&&!startDrawing)choose();
         if(startDrawing&&!edit)setMode('draw');
         if(edit)openMeta();else map.focus?.({preventScroll:true});
       }});
     };
     b.onclick=()=>pick();li.append(b);
     if(s==='missing'){
       li.className='coverage-editable';
       const pen=document.createElement('button');
       pen.type='button';pen.className='coverage-pencil';pen.setAttribute('aria-label','Editar nome e taxa de '+(item.label??n));
       pen.textContent='✎';pen.onclick=()=>pick(true);li.append(pen);
       const mapButton=document.createElement('button');
       mapButton.type='button';mapButton.className='coverage-map-action';
       mapButton.setAttribute('aria-label','Mapear '+label.textContent);
       const icon=document.createElementNS(ns,'svg'),outline=document.createElementNS(ns,'path');
       icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');
       outline.setAttribute('d','M5 6 18 4 20 17 7 20Z');icon.append(outline);
       for(const [x,y] of [[5,6],[18,4],[20,17],[7,20]]){
         const corner=document.createElementNS(ns,'circle');
         corner.setAttribute('cx',x);corner.setAttribute('cy',y);corner.setAttribute('r','2');icon.append(corner);
       }
       mapButton.append(icon);
       mapButton.onclick=()=>pick(false,true);li.append(mapButton);
     }
     ul.append(li);
   }
 }
 function overview({keepView=false}={}){
   resetLocal();resetSnap();ref=null;points=[];history=[];future=[];guidePointer=null;tested=null;dirty=false;drag=null;drawingNew=false;nextAutoSave=false;
   $('tucum-reference').hidden=true;$('more').open=false;notice('');
   const all=saved().flatMap(a=>a.points);
   setMode('overview');
   if(!keepView)fitMap(all);
   renderChecklist();
 }
 function choose({keepView=false}={}){
   resetSnap();ref=refs[district()]??null;
   $('street-reference').open=false;
   const list=$('tucum-streets');list.replaceChildren();
   if(ref){
     $('tucum-reference-title').textContent='Referência de '+ref.bairro+'. Não é divisa oficial.';
     $('reference-municipal').setAttribute('href','https://www.cmaltoalegredomaranhao.ma.gov.br/requerimentos/388/PDL_23_2025_0000001.pdf#page='+ref.page);
     for(const row of ref.sections){
       const li=document.createElement('li');li.textContent=row.name+' · '+row.description;list.append(li);
     }
   }
   const meta=bairros.find(b=>b.name===district()),rec=current(),entry=rec.draft??rec.active;
   points=structuredClone(entry?.points??[]);dirty=false;tested=null;history=[];future=[];guidePointer=null;drag=null;drawingNew=!entry;nextAutoSave=false;
   label=entry?.label??meta?.label??meta?.name??'';
   price=entry?.fee??meta?.fee??NaN;
   resetLocal(rec);
   const copies=cache?.list(district())??[];
   if(copies.length===1&&copies[0].base===backupBase)loadLocal(copies[0]);
   else if(copies.length)pendingLocal=copies[0];
   loadDrawHistory();
   const showRef=!!ref&&district()===ref.bairro;
   $('tucum-reference').hidden=!showRef;
   const toFit=showRef?[...points,...ref.points]:points;
   $('more').open=false;
   setMode(keepView||dirty?'draw':'view');notice('');buttons();
   if(!keepView)fitMap(toFit);renderChecklist();
   if(pendingLocal)notice('Há uma cópia no aparelho para revisar.');
   else if(dirty)queueAutosave();
 }
 async function api(d,keepalive=false){
   let r,q;
   const uncertain=(message,status)=>Object.assign(Error(message),{status,uncertain:true});
   try{
     r=await fetch('/api/atendimento/mapa/zonas',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(d),keepalive});
   }catch{throw uncertain('A conexão com o mapa caiu. Tente novamente.',0);}
   try{q=await r.json();}
   catch{
     if(r.redirected||r.status===401||r.status===403)
       throw Object.assign(Error('Reabra o painel para entrar de novo e retomar o mapa.'),{status:r.status,needsSignIn:true});
     throw uncertain('O mapa não recebeu a resposta esperada. Tente novamente.',r.status);
   }
   if(!q||typeof q!=='object'||Array.isArray(q))throw uncertain('O mapa não recebeu a resposta esperada. Tente novamente.',r.status);
   if(!r.ok){const error=Error(q.error||'Não foi possível carregar o painel.');error.status=r.status;error.impacts=q.impacts;error.uncertain=r.status>=500;throw error;}
   return q;
 }
 const describeRate=rate=>Number.isFinite(rate.fee)?funds.format(rate.fee)+(rate.kind==='edge'?' (confirme o bairro)':''):rate.kind==='edge'?'Escolher bairro':'Sem taxa sugerida';
 function reviewImpact(impacts,actionLabel='Publicar mesmo assim'){
   const dialog=$('publish-impact'),list=$('publish-impact-list');
   $('publish-impact-confirm').textContent=actionLabel;
   list.replaceChildren();
   for(const impact of impacts){
     const row=document.createElement('li'),name=document.createElement('strong'),values=document.createElement('span');
     name.textContent=impact.label+' · '+impact.district;values.textContent=describeRate(impact.before)+' → '+describeRate(impact.after);
     row.append(name,values);list.append(row);
   }
   return new Promise(resolve=>{
     let done=false;
     const finish=(ok)=>{if(done)return;done=true;dialog.close();resolve(ok);};
     $('publish-impact-cancel').onclick=()=>finish(false);
     $('publish-impact-confirm').onclick=()=>finish(true);
     dialog.oncancel=e=>{e.preventDefault();finish(false);};
     dialog.onclose=()=>{if(!done){done=true;resolve(false);}};
     dialog.showModal();$('publish-impact-cancel').focus?.();
   });
 }
 function batchRows(id,rows){
   const list=$(id);list.replaceChildren();
   for(const [title,detail] of rows){
     const li=document.createElement('li'),name=document.createElement('strong'),value=document.createElement('span');
     name.textContent=title;value.textContent=detail;li.append(name,value);list.append(li);
   }
 }
 const batchStatus=(value,error=false)=>{
   $('publish-drafts-status').textContent=value;
   $('publish-drafts-status').dataset.tone=error?'error':'';
 };
 function pendingDeviceEdits(){
   return dirty||autoTimer!==null||autoSaving||localConflict||pendingLocal||
     (cache?.list()??[]).some(copy=>bairros.some(b=>b.name===copy.bairro));
 }
 function renderLimitIssues(){
   const details=$('limit-issues'),list=$('limit-issue-list');
   details.hidden=!limitFlow.issues.length;
   $('limit-issue-count').textContent=limitFlow.issues.length+' trecho(s) para revisar';
   list.replaceChildren();
   for(const issue of limitFlow.issues){
     const row=document.createElement('li'),b=document.createElement('button');
     b.type='button';b.textContent=issue.label;b.disabled=!issue.line?.length;
     b.onclick=()=>focusLimit(issue);row.append(b);list.append(row);
   }
 }
 $('limit-action').onclick=async()=>{
   if(!loaded||busy||mode!=='overview'||inBoundaryPreview()||limitFlow.step==='clear')return;
   if(pendingDeviceEdits()){limitFlow.message='Salve as edições abertas antes de verificar os limites.';buttons();return;}
   if(limitFlow.step==='review'){
     $('limit-issues').open=true;
     const first=limitFlow.issues.find(i=>i.line?.length&&!failedLimits.has(limitKey(i)))??limitFlow.issues.find(i=>i.line?.length);
     if(first)focusLimit(first);
     return;
   }
   limitTarget=null;failedLimits.clear();
   busy=true;
   limitFlow.message='Verificando os limites…';
   buttons();
   try{
     const q=await api({action:'verify-map-limits',revision});
     limitFlow={step:q.clear?'clear':q.checked?'review':'again',revision:q.revision,issues:q.issues,ok:q.clear,
       message:q.clear?'✓ Tudo OK. Nenhum vão ou sobreposição detectado.':
       q.checked?'Abra as pendências para resolver um trecho por vez.':'Não foi possível verificar todos os limites.'};
   }catch(e){
     if(e.status===409)try{
       const q=await api({action:'list'});({revision,areas,bairros}=q);renderChecklist();
     }catch{}
     limitFlow={step:'again',revision,issues:[],ok:false,message:e.message};
   }finally{busy=false;renderLimitIssues();buttons();if(viewProject)drawShapes(viewProject);}
 };
 function focusLimit(issue){
   limitTarget=issue;
   buttons();
   if(issue.line?.length)fitMap(issue.line);
 }
 $('limit-resolve').onclick=async()=>{
   const issue=limitTarget;
   if(!issue||!Number.isInteger(issue.id)||limitFlow.step!=='review'||limitFlow.revision!==revision||busy||inBoundaryPreview()||failedLimits.has(limitKey(issue)))return;
   if(pendingDeviceEdits()){limitFlow.message='Salve as edições abertas primeiro.';buttons();return;}
   busy=true;limitFlow.message='Resolvendo este trecho no rascunho…';buttons();
   let next=null;
   try{
     const q=await api({action:'resolve-map-limit',revision,issue:issue.id});
     ({revision,areas,bairros}=q);limitTarget=null;
     limitFlow={step:q.clear?'clear':'review',revision,issues:q.issues,ok:q.clear,
       message:q.clear?'✓ Tudo OK. Nenhum vão ou sobreposição detectado.':'Trecho resolvido no rascunho. Próxima pendência:'};
     renderChecklist();
     next=q.issues.find(x=>x.line?.length&&!failedLimits.has(limitKey(x)))??q.issues.find(x=>x.line?.length);
   }catch(e){
     if(e.uncertain||e.status===409){
       try{const q=await api({action:'list'});({revision,areas,bairros}=q);renderChecklist();}catch{}
       limitTarget=null;failedLimits.clear();
       limitFlow={step:'again',revision,issues:[],ok:false,message:'Verifique de novo antes de resolver outro trecho.'};
     }else{
       if(e.status===422)failedLimits.add(limitKey(issue));
       limitFlow.message=e.message;
     }
   }finally{busy=false;renderLimitIssues();buttons();if(next)focusLimit(next);else if(viewProject)drawShapes(viewProject);}
 };
 function closeBatch(){
   if(batchCommit)return;
   batchReview=null;busy=false;
   const dialog=$('publish-drafts-dialog');
   if(dialog.open)dialog.close();
   buttons();
   if(!$('open-publish-drafts').hidden)$('open-publish-drafts').focus?.();
   else map.focus?.({preventScroll:true});
 }
 $('publish-drafts-cancel').onclick=closeBatch;
 $('publish-drafts-dialog').oncancel=e=>{e.preventDefault();closeBatch();};
 $('open-publish-drafts').onclick=async()=>{
   const names=ChefeZones.pendingDrafts(areas);
   if(busy||!names.length||$('open-publish-drafts').hidden)return false;
   const run={revision,plan:null};
   $('batch-result').hidden=true;batchReview=run;busy=true;buttons();
   const confirm=$('publish-drafts-confirm'),dialog=$('publish-drafts-dialog');
   confirm.disabled=true;
   $('publish-drafts-impact').hidden=true;
   batchRows('publish-drafts-list',names.map(n=>[areas[n].draft.label??n,funds.format(areas[n].draft.fee)]));
   batchStatus('Conferindo as divisas e as taxas…');
   dialog.showModal();$('publish-drafts-cancel').focus?.();
   if(pendingDeviceEdits()){
     batchStatus('Há edições ainda não salvas no servidor. Conclua ou revise esses rascunhos antes de publicar.',true);return false;
   }
   try{
     const q=await api({action:'preview-publish-drafts',revision:run.revision,verifiedLimits:true});
     if(batchReview!==run)return false;
     batchRows('publish-drafts-list',q.rows.map(row=>{
       const proposed=funds.format(row.fee);
       return [row.label,Number.isFinite(row.beforeFee)&&row.beforeFee!==row.fee
         ?funds.format(row.beforeFee)+' → '+proposed:proposed];
     }));
     batchRows('publish-drafts-impact-list',q.impacts.map(x=>[x.label+' · '+x.district,describeRate(x.before)+' → '+describeRate(x.after)]));
     $('publish-drafts-impact').hidden=!q.impacts.length;
     run.plan=q;confirm.disabled=false;batchStatus('');
     return true;
   }catch(e){if(batchReview===run)batchStatus(e.message,true);return false;}
 };
 $('publish-drafts-confirm').onclick=async()=>{
   const plan=batchReview?.plan,button=$('publish-drafts-confirm'),cancel=$('publish-drafts-cancel');
   if(!plan||batchCommit||button.disabled)return false;
   if(pendingDeviceEdits()){button.disabled=true;batchStatus('Há edições que ainda não foram salvas. Revise os rascunhos antes de publicar.',true);return false;}
   batchCommit=true;button.disabled=cancel.disabled=true;batchStatus('Publicando os rascunhos…');
   try{
     const q=await api({action:'publish-drafts',revision:plan.revision,verifiedLimits:true,names:plan.rows.map(row=>row.name),
       confirm:true,impactConfirmed:plan.impacts.length>0});
     ({areas,bairros,revision}=q);backupBase=baseOf(current());renderChecklist();
     const message=q.published===1?'1 rascunho publicado para os clientes da loja.':q.published+' rascunhos publicados para os clientes da loja.';
     $('batch-result').textContent=message;$('batch-result').hidden=false;
     batchCommit=false;closeBatch();
     return true;
   }catch(e){batchStatus(e.message,true);return false;}
   finally{batchCommit=false;cancel.disabled=false;}
 };
 async function publishChecked(payload){
   try{return await api(payload);}
   catch(e){
     if(!e.impacts?.length)throw e;
     if(!await reviewImpact(e.impacts))return null;
     return api({...payload,impactConfirmed:true});
   }
 }
 async function act(action,auto=false){
   if(busy||drag||localConflict)return false;
   if(action==='draft'&&!online()){retainOnDevice();buttons();return false;}
   if(action==='draft'&&!ChefeZones.clean(points)){notice('Contorno inválido. Marque pelo menos três pontos sem cruzar as linhas.','error');return;}
   if(action==='activate'&&!window.confirm('Publicar a área e a taxa de '+label+' na loja? A área e a taxa poderão mudar para os próximos pedidos.'))return;
   if(action==='deactivate'&&!window.confirm('Desativar este contorno na loja? Isso muda o mapa de entrega para os próximos pedidos. O rascunho será mantido.'))return;
   if(action==='restore'&&!window.confirm('Substituir o rascunho pela versão publicada anterior? A taxa atual do cliente não muda.'))return;
   if(action==='draft')stashLocal();
   busy=true;autoSaving=auto;nextAutoSave=false;buttons();
   let ok=false;
   try{
     const payload={action,bairro:district(),revision,points,fee:fee(),label,...(['activate','deactivate'].includes(action)?{confirm:true}:{})};
     const q=action==='activate'?await publishChecked(payload):await api(payload,auto);
     if(!q)return false;
     ({areas,revision}=q);dirty=nextAutoSave;ok=true;
     if(action==='restore'){
       const restored=current().draft;
       points=structuredClone(restored.points);label=restored.label??district();price=restored.fee;
       tested=null;history=[];future=[];setMode('view');
     }
     const oldKey=backupKey;
     backupBase=baseOf(current());
     if(action==='draft'||action==='restore'){
       if(!dirty){cache?.remove(oldKey);resetLocal(current());if(action==='draft')keepDrawHistory(current().draft.points);}
       else stashLocal();
     }
     renderChecklist();
     if(!nextAutoSave)notice({draft:auto?'✓ Rascunho salvo':'Rascunho salvo. A taxa do cliente não mudou.',activate:'Área e taxa publicadas na loja.',deactivate:'Contorno desativado na loja.',restore:'Versão restaurada como rascunho. A taxa atual não mudou.'}[action]);
     return true;
   }catch(e){
     if(action==='draft'&&stashLocal()&&(!e.status||e.status>=500))notice('Salvo neste aparelho. O servidor ainda não recebeu o rascunho.');
     else notice((backupKey?'Cópia no aparelho preservada. ':'')+e.message,'error');
     return false;
   }
   finally{
     const pending=ok&&nextAutoSave;
     busy=false;autoSaving=false;nextAutoSave=false;
     if(pending)queueAutosave();else buttons();
   }
 }
 function insertAtClosestSide(p){
   if(drawingNew||points.length<3||(!current().draft&&!current().active)){points.push(p);return points.length-1;}
   let side=0,best=Infinity;
   const scale=Math.cos(p.lat*Math.PI/180);
   for(let i=0;i<points.length;i++){
     const a=points[i],b=points[(i+1)%points.length];
     const ax=(a.lon-p.lon)*scale,ay=a.lat-p.lat,dx=(b.lon-a.lon)*scale,dy=b.lat-a.lat;
     const t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/(dx*dx+dy*dy||1)));
     const d=(ax+t*dx)**2+(ay+t*dy)**2;
     if(d<best){best=d;side=i;}
   }
   points.splice(side+1,0,p);return side+1;
 }
 function loadMapRoads(){
   if(!testRoads)testRoads=fetch('/api/atendimento/mapa/ruas').then(r=>{if(!r.ok)throw Error();return r.json();}).catch(()=>{testRoads=null;return null;});
   return testRoads;
 }
 $('show-coverage').onclick=async()=>{
   if(mode!=='overview'||!loaded)return;
   coverageEnabled=!coverageEnabled;
   $('show-coverage').setAttribute('aria-pressed',String(coverageEnabled));buttons();
   if(!coverageEnabled)return;
   $('coverage-map-note').textContent='Carregando ruas do mapa…';
   const data=await loadMapRoads();if(!coverageEnabled)return;
   coverageData=data;coverageVersion=-1;
   $('coverage-map-note').textContent=data?'Mostra só ruas conhecidas pelo mapa. Não indica falta de entrega.':'Ruas indisponíveis. Só as divisas das áreas ativas são mostradas.';
   buttons();
 };
 function showRate(id,result){
   const main=$(id),detail=$(id+'-area');
   main.textContent=result.kind==='rate'?funds.format(result.fee):{
     loading:'Calculando…',edge:'Escolher bairro',unknown:'Sem taxa sugerida','no-draft':'Sem novo rascunho',blocked:'Não dá para publicar'
   }[result.kind];
   detail.textContent=result.kind==='rate'?result.label:result.kind==='edge'?'Perto da divisa':result.kind==='unknown'?'A escolha do bairro define o valor':'';
   detail.hidden=!detail.textContent;
 }
 async function compareTap(p,id=''){
   tested=p;selectedTestPoint=id;$('test-comparison').hidden=false;$('test-result').textContent='Toque em outro ponto para comparar.';
   $('rate-comparison-note').hidden=true;
   showRate('rate-today',{kind:'loading'});showRate('rate-preview',{kind:'loading'});buttons();
   const bairro=district();
   const roads=await loadMapRoads();
   if(tested!==p||mode!=='test'||district()!==bairro)return;
   const entry=dirty||hasDraftChanges(current())?{points,fee:fee(),label}:null;
   const comparison=ChefeZones.compareRates(p,roads,{areas,districts:bairros,bairro,draft:entry});
   showRate('rate-today',comparison.today);showRate('rate-preview',comparison.preview);
   const note=$('rate-comparison-note');
   note.textContent=comparison.note??(roads?'':'Ruas indisponíveis. A comparação usa apenas os contornos.');
   note.hidden=!note.textContent;
   buttons();
 }
 function savedPointChanged(){
   const point=(current().testPoints??[]).find(p=>p.id===$('saved-test-points').value);
   if(!point||mode!=='test')return;
   const p={lat:point.lat,lon:point.lon};
   fitMap([p]);void compareTap(p,point.id);map.focus?.({preventScroll:true});
 }
 $('saved-test-points').addEventListener('change',savedPointChanged);
 $('save-test-point').onclick=()=>{
   if(busy||mode!=='test'||!tested)return;
   pendingPoint={bairro:district(),point:{...tested}};
   $('test-point-name').value='';$('test-point-error').textContent='';$('test-point-dialog').showModal();
 };
 $('test-point-cancel').onclick=()=>{if(!busy)$('test-point-dialog').close();};
 $('test-point-dialog').addEventListener('cancel',e=>{if(busy)e.preventDefault();});
 $('test-point-form').addEventListener('submit',async e=>{
   e.preventDefault();
   const label=$('test-point-name').value.trim();
   if(busy||!pendingPoint||pendingPoint.bairro!==district()||!label)return;
   const bairro=pendingPoint.bairro,point=pendingPoint.point;
   busy=true;$('test-point-submit').disabled=$('test-point-cancel').disabled=true;buttons();
   try{
     const q=await api({action:'save-test-point',bairro,revision,label,point});
     ({areas,revision}=q);
     selectedTestPoint=areas[bairro].testPoints.at(-1).id;
     pendingPoint=null;$('test-point-dialog').close();notice('Ponto guardado. Nenhuma taxa foi alterada.');
   }catch(error){$('test-point-error').textContent=error.message;}
   finally{busy=false;$('test-point-submit').disabled=$('test-point-cancel').disabled=false;buttons();}
 });
 $('remove-test-point').onclick=async()=>{
   if(busy||mode!=='test'||!selectedTestPoint||!window.confirm('Remover este ponto de teste guardado? O contorno e a taxa não mudam.'))return;
   busy=true;buttons();
   try{
     const q=await api({action:'remove-test-point',bairro:district(),revision,id:selectedTestPoint});
     ({areas,revision}=q);selectedTestPoint='';notice('Ponto de teste removido.');
   }catch(error){notice(error.message,'error');}
   finally{busy=false;buttons();}
 };
 function tap(p,{allowSwitch=false}={}){
   if(inBoundaryPreview()){
     if(boundaryTracing&&boundaryLine().length<30){
       boundaryLines[boundaryPair]=[...boundaryLine(),p];refreshBoundary();buttons();
     }
     return;
   }
   if(allowSwitch||mode==='overview'){
     const target=areaAt(p);
     if(target){editAreaFromMap(target);return;}
   }
   if(mode==='overview')return;
   if(!district()||(busy&&!(autoSaving&&drawingNew&&mode==='draw'))||mode==='view')return;
   if(mode==='test'){
     void compareTap(p);return;
   }else{
     if(points.length>=80){notice('Limite de 80 pontos por área.','error');return;}
     selectedCorner=null;remember();
     const snap=pickSnap(p,points);
     const index=insertAtClosestSide(snap?.point??p);
     if(snap&&snap.distance>.015){
       if(points.length>=3&&!ChefeZones.clean(points))points[index]=p;
       else lastSnapped={index,raw:p};
     }
     snapPreview=null;dirty=true;
     if(busy){nextAutoSave=true;stashLocal();keepDrawHistory();buttons();return;}
     if(!drawingNew&&(current().draft||current().active))setCornerFocus(true);
     queueAutosave();return;
   }
   buttons();
 }
 $('district').addEventListener('change',()=>selectDistrict(district()));
 function openMeta(create=false){
   if(busy||(!create&&!district()))return;
   creatingDistrict=create;
   $('meta-title').textContent=create?'Cadastrar bairro':'Nome e taxa';
   $('meta-submit').textContent=create?'Continuar para o mapa':'Aplicar';
   $('zone-name').disabled=false;$('fee').disabled=false;
   $('zone-name').value=create?'':label;
   $('fee').value=!create&&Number.isFinite(fee())?fee().toFixed(2).replace('.',','):'';
   $('meta-error').textContent='';$('meta-dialog').showModal();
 }
 $('edit-meta').onclick=()=>openMeta();
 $('create-district').onclick=()=>openMeta(true);
 function searchView(query){
   const searching=areaFilter===null&&query.length>0;
   $('map-search-results').hidden=!searching;
   $('map-search-status').hidden=!searching;
   $('coverage-rows').hidden=searching;
   $('overview').hidden=areaFilter!==null||searching;
   $('open-trash').hidden=areaFilter!==null||searching;
   $('map-backup-menu').hidden=areaFilter!==null||searching;
   if(searching)$('coverage-empty').hidden=true;
 }
 function resetSearch(){
   searchRun++;
   $('map-search').value='';
   $('map-search-results').replaceChildren();
   $('map-search-status').textContent='';
   searchView('');
 }
 function fitFoundStreet(item){
   searchFocus=item.paths;
   $('coverage-list').open=false;resetSearch();
   notice(item.label+' · trecho no mapa.');
   fitMap(item.paths.flat());
   map.focus?.({preventScroll:true});
 }
 async function runSearch(){
   const run=++searchRun,q=$('map-search').value.trim();
   const results=$('map-search-results'),status=$('map-search-status');
   results.replaceChildren();
   searchView(q);
   if(!q){renderChecklist();return;}
   if(q.length<2){status.textContent='Digite pelo menos duas letras.';return;}
   status.textContent='Buscando…';
   const data=await loadMapRoads();
   if(run!==searchRun||areaFilter!==null||!$('coverage-list').open)return;
   const catalog=bairros.map(b=>{
     const area=areas[b.name],record=area?.draft??area?.active;
     return {name:b.name,label:record?.label??b.label??b.name,mapped:Boolean(record?.points?.length),hasRef:Boolean(refs[b.name]?.points?.length)};
   });
   const found=ChefeZones.searchMap(q,catalog,data);
   status.textContent=found.length?(data?'':'Só bairros: ruas indisponíveis.'):(data?'Nenhum resultado no mapa.':'Nenhum bairro encontrado. Ruas indisponíveis.');
   status.hidden=!status.textContent;
   for(const item of found){
     const li=document.createElement('li'),button=document.createElement('button'),name=document.createElement('span'),info=document.createElement('small');
     button.type='button';button.className='map-search-result';name.textContent=item.label;
     info.textContent=item.kind==='rua'?(item.area?'Rua · '+item.area:'Rua · trecho mapeado'):(item.mapped?'Bairro · ver área':item.hasRef?'Bairro · ver referência':'Bairro · falta mapear');
     button.disabled=item.kind==='bairro'&&!item.mapped&&!item.hasRef;
     button.append(name,info);li.append(button);results.append(li);
     button.onclick=()=>{
       if(item.kind==='rua'){fitFoundStreet(item);return;}
       const recenter=district()===item.name&&!dirty&&mode==='view';
       selectDistrict(item.name,{onSelected(){
         $('coverage-list').open=false;resetSearch();
         if(recenter)choose();else map.focus?.({preventScroll:true});
       }});
     };
   }
 }
 $('map-search').addEventListener('input',()=>void runSearch());
 function fitSearchPanel(){
   const input=$('map-search'),panel=$('coverage-panel'),v=window.visualViewport;
   const limit=v&&document.activeElement===input&&$('coverage-list').open?
     Math.floor(v.height+v.offsetTop-panel.getBoundingClientRect().top-12):0;
   panel.style.setProperty('--search-panel-max',limit>100?Math.min(475,limit)+'px':'');
 }
 $('map-search').addEventListener('focus',fitSearchPanel);$('map-search').addEventListener('blur',fitSearchPanel);
 window.visualViewport?.addEventListener('resize',fitSearchPanel);
 window.visualViewport?.addEventListener('scroll',fitSearchPanel);
 $('coverage-summary').onclick=e=>{
   e.preventDefault();
   const list=$('coverage-list'),show=areaFilter!==null||!list.open;
   areaFilter=null;resetSearch();renderChecklist();list.open=show;
 };
 function closeNewArea(){
   if(areaFilter===null)return;
   areaFilter=null;$('coverage-list').open=false;renderChecklist();
   $('new-area').focus?.({preventScroll:true});
 }
 $('new-area-dismiss').onclick=e=>{e.stopPropagation();closeNewArea();};
 for(const type of ['touchstart','touchmove'])$('new-area-dismiss').addEventListener(type,e=>{
   if(e.touches.length>1&&e.cancelable)e.preventDefault();
 },{passive:false});
 $('coverage-list').addEventListener('keydown',e=>{
   if(e.key!=='Escape'||!$('coverage-list').open)return;
   e.preventDefault();e.stopPropagation();
   if(areaFilter!==null)closeNewArea();
   else {$('coverage-list').open=false;resetSearch();renderChecklist();$('coverage-summary').focus?.({preventScroll:true});}
 });
 for(const v of filters)$('filter-'+v).onclick=()=>{
   if(areaFilter===null)return;
   areaFilter=v;renderChecklist();
 };
 $('new-area').onclick=()=>{
   areaFilter='missing';renderChecklist();$('coverage-list').open=true;
   $('filter-missing').focus?.({preventScroll:true});
 };
 function setDeleteDialog(){
   const setup=!protectedDelete,form=$('delete-form');
   form.dataset.setup=String(setup);
   $('delete-title').textContent=setup?'Criar senha de exclusão':'Mover para a lixeira';
   $('delete-explanation').textContent=setup?
     'Crie uma senha do editor com pelo menos 10 caracteres. Configurar a senha não exclui nenhum bairro.':
     'Mover “'+deletingTarget.name+'” para a lixeira retira o bairro do editor e, se estiver disponível, da lista de entrega da loja. Você pode recuperar o desenho e a taxa como rascunho.';
   $('delete-password-label').textContent=setup?'Nova senha':'Senha de exclusão';
   $('delete-password').autocomplete=setup?'new-password':'current-password';
   $('delete-repeat-row').hidden=!setup;$('delete-repeat').required=setup;
   $('delete-password').value='';$('delete-repeat').value='';
   $('delete-error').textContent='';$('delete-submit').textContent=setup?'Criar senha':'Mover para a lixeira';
   $('delete-submit').dataset.danger=String(!setup);
 }
 function openDelete(id,name){
   if(!id||busy||drag||deletingBusy||!(areas[id]?.draft||areas[id]?.active))return;
   deletingTarget={id,name};setDeleteDialog();$('delete-dialog').showModal();
 }
 $('delete-area').onclick=()=>openDelete(district(),label);
 $('delete-cancel').onclick=()=>{if(!deletingBusy)$('delete-dialog').close();};
 $('delete-dialog').addEventListener('cancel',e=>{if(deletingBusy)e.preventDefault();});
 $('delete-dialog').addEventListener('close',()=>{
   deletingTarget=null;$('delete-password').value='';$('delete-repeat').value='';
 });
 $('delete-form').addEventListener('submit',async e=>{
   e.preventDefault();if(deletingBusy||busy||!deletingTarget)return;
   const setup=!protectedDelete,pw=$('delete-password').value;
   const target=deletingTarget,err=$('delete-error');
   if(pw.trim().length<10||pw.length>128){err.textContent='Use uma senha com pelo menos 10 caracteres.';return;}
   if(setup&&pw!==$('delete-repeat').value){err.textContent='As duas senhas precisam ser iguais.';return;}
   const controls=['delete-password','delete-repeat','delete-submit','delete-cancel'].map($);
   deletingBusy=true;controls.forEach(el=>el.disabled=true);err.textContent='';
   try{
     if(autoTimer!==null&&!await flushAutosave())throw Error('Salve o ajuste atual antes de continuar.');
     const result=await api(setup?{action:'set-delete-password',revision,password:pw}:
       {action:'delete',bairro:target.id,revision,password:pw,confirm:true});
     revision=result.revision;protectedDelete=result.protectedDelete===true;
     if(setup){setDeleteDialog();return;}
     ({areas,bairros}=result);trashRows=result.trash??[];
     for(const copy of cache?.list(target.id)??[])cache.remove(copy.key);
     const currentSelection=district();
     $('delete-dialog').close();
     if(currentSelection===target.id||!currentSelection){populateDistricts('');overview();}
     else {populateDistricts(currentSelection);renderChecklist();buttons();}
     notice('Bairro movido para a lixeira.');map.focus?.({preventScroll:true});
   }catch(error){err.textContent=error.message;$('delete-password').value='';$('delete-repeat').value='';}
   finally{deletingBusy=false;controls.forEach(el=>el.disabled=false);}
 });
 function renderTrash(){
   const list=$('trash-rows');list.replaceChildren();
   $('trash-empty').hidden=trashRows.length!==0;
   $('trash-close').disabled=recoveringTrash;
   for(const entry of trashRows){
     const row=document.createElement('li'),text=document.createElement('span'),button=document.createElement('button');
     text.textContent=entry.label+(Number.isFinite(entry.fee)?' · '+funds.format(entry.fee):'');
     button.type='button';button.textContent='Recuperar';button.setAttribute('aria-label','Recuperar '+entry.label);
     button.disabled=recoveringTrash;button.onclick=()=>recoverTrash(entry);
     row.append(text,button);list.append(row);
   }
 }
 $('open-trash').onclick=()=>{
   if(!loaded||busy||drag)return;
   $('coverage-list').open=false;$('trash-error').textContent='';
   renderTrash();$('trash-dialog').showModal();
 };
 $('trash-close').onclick=()=>{if(!recoveringTrash)$('trash-dialog').close();};
 $('trash-dialog').addEventListener('cancel',e=>{if(recoveringTrash)e.preventDefault();});
 $('trash-dialog').addEventListener('close',()=>$('coverage-summary').focus?.({preventScroll:true}));
 async function recoverTrash(entry){
   if(recoveringTrash||busy||drag)return;
   recoveringTrash=true;renderTrash();$('trash-error').textContent='';
   try{
     if(autoTimer!==null&&!await flushAutosave())throw Error('Salve o ajuste atual antes de recuperar outro bairro.');
     const selected=district();
     busy=true;
     const result=await api({action:'recover-trash',bairro:entry.name,revision});
     ({areas,bairros,revision}=result);trashRows=result.trash??[];
     populateDistricts(selected);
     if(!selected)overview({keepView:true});else{renderChecklist();buttons();}
     $('trash-dialog').close();
     notice('Bairro recuperado como rascunho. A taxa não foi publicada.');
   }catch(e){$('trash-error').textContent=e.message;}
   finally{busy=false;recoveringTrash=false;buttons();renderTrash();}
 }
 $('meta-cancel').onclick=()=>{if(!submittingDistrict)$('meta-dialog').close();};
 $('meta-dialog').addEventListener('cancel',e=>{if(submittingDistrict)e.preventDefault();});
 async function createDistrict(name,amount){
   if(submittingDistrict||busy)return;
   submittingDistrict=true;
   const submit=$('meta-submit'),cancel=$('meta-cancel'),error=$('meta-error');
   submit.disabled=cancel.disabled=true;error.textContent='';
   try{
     if(autoTimer!==null&&!await flushAutosave())throw Error('Salve o ajuste atual antes de cadastrar outro bairro.');
     if(dirty&&!window.confirm('Descartar o ajuste não salvo e cadastrar outro bairro?'))return;
     busy=true;
     const q=await api({action:'create',label:name,fee:amount,revision});
     ({bairros,areas,revision}=q);
     const previous=district();
     dirty=false;busy=false;areaFilter=null;
     $('coverage-list').open=false;$('meta-dialog').close();
     populateDistricts(previous);
     if(selectDistrict(q.created)){
       setMode('draw');
       notice('Bairro cadastrado. Desenhe o contorno: o rascunho salva sozinho.');
       map.focus?.({preventScroll:true});
     }
   }catch(e){error.textContent=e.message;}
   finally{
     submittingDistrict=false;busy=false;submit.disabled=cancel.disabled=false;buttons();
     if($('meta-dialog').open){$('zone-name').disabled=false;$('fee').disabled=false;}
   }
 }
 $('meta-form').addEventListener('submit',e=>{
   e.preventDefault();const name=$('zone-name').value.trim(),amount=formFee();
   if(!name||!Number.isFinite(amount)||amount>1000){$('meta-error').textContent='Confira o nome e informe uma taxa válida.';return;}
   if(creatingDistrict)return createDistrict(name,amount);
   if(name!==label||amount!==fee()){label=name;price=amount;dirty=true;stashLocal();}
   $('meta-dialog').close();buttons();renderChecklist();
 });
 function historyStep(from,to){
   if(busy||drag||!from.length||mode!=='draw')return;
   selectedCorner=null;lastSnapped=null;to.push(structuredClone(points));points=from.pop();dirty=true;
   queueAutosave();
 }
 $('undo').onclick=()=>historyStep(history,future);
 $('redo').onclick=()=>historyStep(future,history);
 $('keep-unsnapped').onclick=()=>{
   if(busy||drag||mode!=='draw'||!lastSnapped)return;
   const {index,raw}=lastSnapped;
   remember();manualSnap.add(ChefeZones.pointKey(raw));moveVertex(index,raw);
   snapPreview=null;queueAutosave();
 };
 $('clear').onclick=()=>{selectedCorner=null;pauseAutosave();remember();points=[];dirty=true;stashLocal();keepDrawHistory();notice('');buttons();};
 $('remove-corner').onclick=()=>{
   if(busy||drag||mode!=='draw'||!Number.isInteger(selectedCorner)||!points[selectedCorner]||points.length<=3)return;
   remember();points.splice(selectedCorner,1);selectedCorner=null;dirty=true;
   if(current().draft||current().active)queueAutosave();else buttons();
 };
 async function quickPublish(bairro){
   if(!bairro||busy||drag||dirty||autoTimer!==null||mode==='draw')return false;
   const record=areas[bairro];
   if(!record||!hasDraftChanges(record))return false;
   const name=record.draft.label??bairro,amount=funds.format(record.draft.fee);
   if(!window.confirm('Publicar '+name+' na loja com a taxa de '+amount+'? A área e a taxa poderão mudar para os próximos pedidos.'))return false;
   busy=true;buttons();
   try{
     const q=await publishChecked({action:'activate',bairro,revision,adjust:true,confirm:true});
     if(!q)return false;
     ({areas,revision}=q);
     if(bairro===district()){
       points=structuredClone(areas[bairro].active.points);tested=null;history=[];future=[];
     }
     renderChecklist();
     notice(name+' publicado na loja · '+amount+(q.adjusted?' · limite ajustado':'')+'.');
     return true;
   }catch(e){notice(e.message,'error');return false;}
   finally{busy=false;buttons();}
 }
 $('quick-publish-area').onclick=()=>quickPublish(district());
 async function finishDrawing(autoFit=false){
   if(busy||drag||localConflict||mode!=='draw'||points.length<3)return false;
   const original=ChefeZones.clean(points), neighbors=ChefeZones.neighborContours(areas,district());
   if(!autoFit&&!original){showCutIssue({error:'O contorno não é válido.',issue:ChefeZones.contourIssue(points)});return false;}
   const fitted=autoFit?null:ChefeZones.followNearbyBoundary(points,magnetNeighbors(),manualSnap);
   const magnetized=!autoFit&&JSON.stringify(fitted)!==JSON.stringify(original);
   const adjustment=autoFit?ChefeZones.autoFitContour(points,magnetNeighbors(),neighbors,manualSnap)
     :ChefeZones.adjustBoundary(fitted,neighbors);
   if(adjustment.error){showCutIssue(adjustment,autoFit);return false;}
   cutIssue=null;
   if(adjustment.changed||magnetized){pauseAutosave();remember();points=adjustment.points;dirty=true;}
   if(dirty){
     const saved=await (autoTimer!==null?flushAutosave():act('draft',true));
     if(!saved||dirty)return false;
   }
   drawingNew=false;guidePointer=null;selectedCorner=null;snapPreview=null;setCornerFocus(false);
   if(autoFit&&!adjustment.changed){
     notice('Nenhum ajuste pequeno encontrado. O contorno ficou como estava.');
     setMode('draw');
     return true;
   }
   notice((adjustment.changed||magnetized?'Divisa ajustada no rascunho. ':'Rascunho salvo. ')+
     'Continue ajustando os pontos ou publique quando estiver pronto.');
   setMode('draw');
   return true;
 }
 async function publishFromEditor(){
   if(mode!=='draw')return act('activate');
   if(drawingNew||!await finishDrawing()||!hasDraftChanges(current()))return false;
   const published=await act('activate');
   if(published){
     selectedCorner=null;setCornerFocus(false);
     setMode('view');
   }
   return Boolean(published);
 }
 $('finish-corners').onclick=()=>finishDrawing();
 $('auto-fit-corners').onclick=()=>finishDrawing(true);
 const backupDate=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Fortaleza'});
 const backupStatus=s=>$('map-backup-status').textContent=s;
 const cash=v=>Number.isFinite(v)?funds.format(v):'sem taxa';
 async function inspectBackup(version){
   const token=++backupRun;
   backupSelection=null;$('map-backup-download').disabled=true;$('map-backup-restore').disabled=true;
   $('map-backup-explain').hidden=true;$('map-backup-diff').replaceChildren();
   backupStatus('Carregando cópia…');
   try{
     const q=await api({action:'get-map-backup',version});
     if(token!==backupRun)return;
     backupSelection=q;
     const difference=MapBackupCompare.diff(q.current.map,q.snapshot.map);
     for(const item of difference.changes){
       const node=document.createElement('li'),{before,after}=item;
       let what=item.type==='added'?'Não está no cadastro atual':item.type==='removed'?'Não existia nesta cópia':
         [item.nameChanged&&'nome',item.boundaryChanged&&'contorno',item.statusChanged&&'status'].filter(Boolean).join(', ');
       if(item.feeChanged)what+=(what?' · ':'')+cash(before?.fee)+' → '+cash(after?.fee);
       node.textContent=(after?.name??before?.name??item.id)+': '+what;
       $('map-backup-diff').append(node);
     }
     if(difference.boundaryPlansChanged){
       const row=document.createElement('li');row.textContent='As sugestões de divisa também eram diferentes. A restauração de rascunhos não as substitui.';
       $('map-backup-diff').append(row);
     }
     const prior=q.current.revision!==q.snapshot.revision;
     const canRestore=difference.changes.some(x=>x.before&&x.after?.hasBoundary&&x.before.status!=='suspended'&&x.after.status!=='suspended');
     backupStatus(prior?(difference.changes.length?difference.changes.length+' bairro(s) com diferença entre o mapa atual e esta cópia.':'Os bairros são iguais ao mapa atual.'):'Cópia atual do mapa.');
     $('map-backup-explain').hidden=!prior;
     $('map-backup-download').disabled=false;$('map-backup-restore').disabled=!prior||!canRestore;
   }catch(e){if(token===backupRun)backupStatus(e.message);}
 }
 async function openMapBackups(){
   if(busy||dirty||drag)return;
   const token=++backupRun;
   const field=$('map-backup-version');field.replaceChildren();field.disabled=true;
   $('map-backup-menu').open=false;$('coverage-list').open=false;$('map-backup-dialog').showModal();
   backupSelection=null;$('map-backup-download').disabled=true;$('map-backup-restore').disabled=true;
   $('map-backup-explain').hidden=true;$('map-backup-diff').replaceChildren();backupStatus('Carregando versões…');
   try{
     const {versions}=await api({action:'list-map-backups'});
     if(token!==backupRun)return;
     for(const v of versions){
       const opt=document.createElement('option');opt.value=String(v.revision);
       opt.textContent=(v.latest?'Cópia atual':'Versão '+v.revision)+(v.at?' · '+backupDate.format(v.at):'');
       field.append(opt);
     }
     field.disabled=false;field.value=String(versions[0].revision);await inspectBackup(versions[0].revision);
   }catch(e){if(token===backupRun)backupStatus(e.message);}
 }
 $('open-map-backups').onclick=openMapBackups;
 $('map-backup-dialog').addEventListener('close',()=>{backupRun++;});
 $('map-backup-close').onclick=()=>$('map-backup-dialog').close();
 $('map-backup-version').addEventListener('change',()=>void inspectBackup(Number($('map-backup-version').value)));
 $('map-backup-download').onclick=()=>{
   if(!backupSelection)return;
   const {revision,at,map}=backupSelection.snapshot;
   const url=URL.createObjectURL(new Blob([JSON.stringify({format:'chefebot-mapa-v1',revision,at,map},null,2)],{type:'application/json'}));
   const link=document.createElement('a');link.href=url;link.download='mapa-bairros-versao-'+revision+'.json';link.click();
   window.setTimeout(()=>URL.revokeObjectURL(url),1500);
 };
 $('map-backup-restore').onclick=async()=>{
   if(!backupSelection||backupRestoring||$('map-backup-restore').disabled||
     !window.confirm('Restaurar os contornos e taxas da cópia como rascunhos? Isso pode substituir os rascunhos atuais desses bairros. Nada será publicado.'))return;
   backupRestoring=true;
   $('map-backup-restore').disabled=true;$('map-backup-version').disabled=true;
   try{
     const q=await api({action:'restore-map-drafts',version:backupSelection.snapshot.revision,revision:backupSelection.current.revision,confirm:true});
     ({areas,bairros,revision}=q);
     populateDistricts('');overview();
     backupStatus(q.restored+' rascunho(s) restaurado(s). Nenhuma taxa publicada mudou.'+(q.skipped?' '+q.skipped+' bairro(s) não puderam ser restaurados.':''));
     backupSelection=null;
     $('map-backup-download').disabled=true;
   }catch(e){backupStatus(e.message);}
   finally{$('map-backup-version').disabled=false;backupRestoring=false;}
 };
 const historyDate=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Fortaleza'});
 const historyNames={published:'Área publicada','published-change':'Área atualizada',deactivated:'Área desativada',trash:'Movido para a lixeira',recovered:'Recuperado como rascunho'};
 $('open-history').onclick=()=>{
   if(!district()||busy)return;
   $('more').open=false;
   $('history-subtitle').textContent=label;
   const rows=$('history-rows');rows.replaceChildren();
   const events=(current().history??[]).filter(e=>historyNames[e.action]&&Number.isFinite(e.at)).slice(-20).reverse();
   $('history-empty').hidden=events.length>0;
   for(const e of events){
     const li=document.createElement('li'),head=document.createElement('strong'),at=document.createElement('time'),details=document.createElement('small');
     head.textContent=historyNames[e.action];
     at.textContent=historyDate.format(e.at);
     const changes=[];
     if(Number.isFinite(e.fromFee)&&Number.isFinite(e.toFee))changes.push(funds.format(e.fromFee)+' → '+funds.format(e.toFee));
     else if(Number.isFinite(e.toFee))changes.push('Taxa: '+funds.format(e.toFee));
     else if(Number.isFinite(e.fromFee))changes.push('Taxa anterior: '+funds.format(e.fromFee));
     if(e.divisa)changes.push('Divisa alterada');
     if(e.fromLabel&&e.toLabel)changes.push(e.fromLabel+' → '+e.toLabel);
     details.textContent=changes.join(' · ');details.hidden=!changes.length;
     li.append(head,at,details);rows.append(li);
   }
   $('history-dialog').showModal();
 };
 $('history-close').onclick=()=>$('history-dialog').close();
 $('restore-published').onclick=()=>act('restore');
 $('save').onclick=()=>act('draft');$('publish').onclick=publishFromEditor;$('deactivate').onclick=()=>act('deactivate');
 function setMode(v){
   if(v!=='overview'){boundaryOpen=false;boundaryDrag=null;boundaryTracing=false;}
   mode=v;if(v!=='draw'){snapPreview=null;lastSnapped=null;}if(v!=='test'){tested=null;selectedTestPoint='';$('test-comparison').hidden=true;}if(v!=='draw')selectedCorner=null;document.body.dataset.mapMode=v;$('overview').setAttribute('aria-pressed',String(v==='overview'));$('draw').setAttribute('aria-pressed',String(v==='draw'));$('test').setAttribute('aria-pressed',String(v==='test'));
   $('test-result').textContent=v==='overview'?'Arraste um canto para ajustar.':v==='view'?'':v==='draw'?(drawingNew?'Marque os cantos em sequência. Toque no primeiro ponto para fechar.':'Arraste os cantos para ajustar. Clique em outro bairro para trocar; Shift + clique marca um ponto.'):'Toque para conferir a taxa. Isso não altera a área.';
   buttons();
 }
 $('leave-draw').onclick=()=>{
   if(mode!=='draw'||busy||drag)return;
   if(dirty&&!ChefeZones.clean(points)){
     if(points.length&&!window.confirm('Sair e descartar só os pontos não salvos?'))return;
     pauseAutosave();if(backupKey)cache?.remove(backupKey);
     if(drawStackCache)drawStackCache.remove(district(),DrawHistoryCache.version(current(),points));
     dirty=false;
   }
   selectDistrict('',{onSelected(){
     areaFilter=null;$('coverage-list').open=false;renderChecklist();
     $('coverage-summary').focus?.({preventScroll:true});
   }});
 };
 $('overview').onclick=()=>{
   if(areaFilter!==null)return;
   const close=()=>{$('coverage-list').open=false;$('coverage-summary').focus?.({preventScroll:true});};
   if(!district()&&!busy&&!drag){overview();close();return;}
   selectDistrict('',{onSelected:close});
 };
 $('draw').onclick=()=>{
   if(!district()||busy)return;
   if(mode==='draw'&&drawingNew&&points.length){void finishDrawing();return;}
   setMode(mode==='draw'?'view':'draw');
 };
 $('test').onclick=()=>{if(district()){$('more').open=false;setMode(mode==='test'?'view':'test');}};
 $('center-add').onclick=()=>{if(!$('center-add').hidden&&!$('center-add').disabled)tap(engine.pointAt(map.clientWidth/2,map.clientHeight/2));};
 $('zoom-in').onclick=()=>engine.zoom(1);$('zoom-out').onclick=()=>engine.zoom(-1);
 let resizeFrame=0,previousWidth=map.clientWidth,previousHeight=map.clientHeight;
 window.addEventListener('resize',()=>{
   if(resizeFrame)window.cancelAnimationFrame(resizeFrame);
   resizeFrame=window.requestAnimationFrame(()=>{
     resizeFrame=0;
     const changed=Math.abs(map.clientWidth-previousWidth)>24||Math.abs(map.clientHeight-previousHeight)>80;
     previousWidth=map.clientWidth;previousHeight=map.clientHeight;
     if(mode==='overview'&&changed)fitMap(saved().flatMap(a=>a.points));
     else mapGutters();
   });
 });
 map.addEventListener('pointerdown',e=>{
   if(!drag||e.pointerId===drag.id)return;
   if(e.pointerType!=='touch'||e.target.closest('a,button,[data-map-control]')){
     e.preventDefault();e.stopPropagation();return;
   }
   // A second finger converts a pending corner drag into a map gesture.
   const d=cancelCornerGesture();
   if(!d)return;
   touches.add(d.id);
   engine.resumePointer({pointerId:d.id,clientX:d.lastX??d.x,clientY:d.lastY??d.y});
 },true);
 function cancelCornerGesture(){
   if(!drag)return null;
   const d=drag;drag=null;points=d.from;lastTap=null;selectedCorner=null;snapPreview=null;
   delete document.body.dataset.dragging;
   if(d.fromOverview){
     $('district').value='';$('district').dataset.previous='';
     setCornerFocus(false);overview({keepView:true});
   }else if(d.wasQueued)queueAutosave();
   else {setCornerFocus(false);buttons();}
   return d;
 }
 map.addEventListener('pointerdown',e=>{
   if(e.button!==0||e.target.closest('button,a,[data-map-control]')||drag)return;
   touches.add(e.pointerId);
   if(touches.size>1)paintAreaHover(null);
   lastTap=touches.size===1?{id:e.pointerId,x:e.clientX,y:e.clientY}:null;
 });
 map.addEventListener('pointermove',e=>{
   if(boundaryDrag?.id===e.pointerId){moveBoundaryPoint(boundaryDrag.index,screenPoint(e));return;}
   if(drag?.id===e.pointerId){
     drag.lastX=e.clientX;drag.lastY=e.clientY;
     if(!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>2){drag.moved=true;}
     if(drag.moved){
       const raw=screenPoint(e);
       snapPreview=pickSnap(raw,points.filter((_,i)=>i!==drag.index));
       points[drag.index]=snapPreview?.point??raw;
       if(snapPreview&&!ChefeZones.clean(points)){points[drag.index]=raw;snapPreview=null;}
       if(viewProject)drawShapes(viewProject);
     }
     return;
   }
   if(lastTap?.id===e.pointerId&&Math.hypot(e.clientX-lastTap.x,e.clientY-lastTap.y)>3){lastTap=null;paintAreaHover(null);}
   if(e.pointerType==='mouse'&&!touches.size){
     const overControl=e.target?.closest?.('a,button,[data-map-control]');
     if(!overControl)paintAreaHover(!e.shiftKey&&areaPickingAllowed()?areaAt(screenPoint(e)):null);
   }
   if(mode==='draw'&&e.pointerType==='mouse'&&!touches.size){
     if(hoveredArea){snapPreview=null;guidePointer=null;drawGuide();paintSnap();return;}
     const b=map.getBoundingClientRect();
     snapPreview=pickSnap(screenPoint(e),points);
     if(drawingNew)guidePointer=snapPreview&&viewProject?viewProject(snapPreview.point):{x:e.clientX-b.left,y:e.clientY-b.top};
     drawGuide();paintSnap();
   }
 });
 map.addEventListener('pointerleave',()=>{paintAreaHover(null);guidePointer=null;snapPreview=null;drawGuide();paintSnap();});
 map.addEventListener('pointerup',e=>{
   touches.delete(e.pointerId);
   if(boundaryDrag?.id===e.pointerId){boundaryDrag=null;return;}
   if(drag?.id===e.pointerId){
     const close= drawingNew&&!drag.moved&&drag.index===0&&Boolean(ChefeZones.clean(points));
     const reschedule=drag.moved||drag.wasQueued;
     selectedCorner=drag.moved?null:drag.index;
     if(drag.moved){
       const index=drag.index,raw=screenPoint(e),snap=pickSnap(raw,points.filter((_,i)=>i!==index));
       remember(drag.from);moveVertex(index,snap?.point??raw);
       if(snap&&!ChefeZones.clean(points))moveVertex(index,raw);
       else if(snap?.distance>.015)lastSnapped={index,raw};
     }
     drag=null;snapPreview=null;delete document.body.dataset.dragging;
     if(reschedule)queueAutosave();else buttons();
     if(close)void finishDrawing();
     return;
   }
   if(lastTap?.id!==e.pointerId)return;
   lastTap=null;tap(screenPoint(e),{allowSwitch:!e.shiftKey});
 });
 for(const type of ['pointercancel','lostpointercapture'])map.addEventListener(type,e=>{
   if(boundaryDrag?.id===e.pointerId){boundaryLines[boundaryPair]=boundaryDrag.from;boundaryDrag=null;refreshBoundary();buttons();}
   touches.delete(e.pointerId);if(lastTap?.id===e.pointerId)lastTap=null;
   if(drag?.id===e.pointerId){
     const reschedule=drag.wasQueued;points=drag.from;drag=null;snapPreview=null;delete document.body.dataset.dragging;
     if(reschedule)queueAutosave();else buttons();
   }
 });
 async function reconnect(){
   if(reconnecting||busy||drag||!online()||!cache)return;
   const bairro=district();
   if(!bairro){
     const pending=cache.list().find(e=>bairros.some(b=>b.name===e.bairro));
     if(pending)selectDistrict(pending.bairro);
     return;
   }
   if(!dirty||!backupKey||localConflict)return;
   reconnecting=true;buttons();
   try{
     const q=await api({action:'list'});
     if(district()!==bairro||busy||drag||!dirty)return;
     if(!q.bairros.some(b=>b.name===bairro)){
       localConflict=true;notice('Este bairro foi removido. A cópia ficou no aparelho.','error');return;
     }
     ({areas,revision,bairros}=q);
     if(baseOf(current())!==backupBase){
       stashLocal();pendingLocal=cache.list(bairro).find(e=>e.key===backupKey);
       localConflict=true;notice('Existe uma versão mais nova. Revise a cópia do aparelho antes de enviar.','error');return;
     }
     if(ChefeZones.clean(points))queueAutosave();
     else notice('Cópia no aparelho recuperada. Termine de desenhar para enviar.');
   }catch{retainOnDevice();}
   finally{reconnecting=false;buttons();}
 }
 $('recover-local').onclick=async()=>{
   if(!pendingLocal||busy||drag||!online()||reconnecting)return;
   if(!window.confirm('Usar a cópia deste aparelho como rascunho? A área publicada não será alterada.'))return;
   const copy=pendingLocal,bairro=district();reconnecting=true;buttons();
   try{
     const q=await api({action:'list'});
     if(district()!==bairro||busy||drag)return;
     if(!q.bairros.some(b=>b.name===bairro)){notice('Este bairro foi removido. A cópia continua no aparelho.','error');return;}
     ({areas,revision,bairros}=q);
     loadLocal(copy);backupBase=baseOf(current());pendingLocal=null;localConflict=false;
     selectedCorner=null;history=[];future=[];setCornerFocus(false);setMode('draw');queueAutosave();
   }catch{notice('Sem conexão para revisar a cópia. Ela continua no aparelho.','error');}
   finally{reconnecting=false;buttons();}
 };
 window.addEventListener('online',()=>void reconnect());
 window.addEventListener('offline',()=>{if(dirty){pauseAutosave();retainOnDevice();buttons();}});
 document.addEventListener('visibilitychange',()=>{if(document.hidden){stashLocal();if(autoTimer!==null)void flushAutosave();}});
 window.addEventListener('pagehide',()=>{stashLocal();if(autoTimer!==null)void flushAutosave();});
 engine.show({lat:-4.210869,lon:-44.4509456});
 function moveBoundaryPoint(index,point){
   if(currentSegment()&&index!==1)return;
   if(!inBoundaryPreview()||!Number.isFinite(point?.lat)||!Number.isFinite(point?.lon))return;
   boundaryLines[boundaryPair]=boundaryLine().map((p,i)=>i===index?point:p);
   refreshBoundary();buttons();
 }
 function refreshBoundary(){
   const line=boundaryLine(),ref=boundaryReference[boundaryPair];
   const segment=currentSegment();
   if(segment){
     const check=line[1]?ChefeZones.adjustSharedSegment(areas,segment,line[1]):null;
     boundaryFill=check?.polygons??null;
     $('boundary-trace').hidden=true;
     $('boundary-note').textContent=boundaryFill?'Pronto para salvar nos dois rascunhos. Nada será publicado.':
       boundaryLines[boundaryPair]&&check?.error?check.error:'Arraste o ponto no meio da linha. O limite externo não muda.';
     return;
   }
   boundaryFill=ChefeZones.sharedPreview(areas,boundaryPlans[boundaryPair]?.appliedAnchors??ref?.anchors,line);
   $('boundary-trace').hidden=!!ref?.points?.length;
   $('boundary-trace').textContent=boundaryTracing?'Concluir prévia':'Traçar prévia';
   $('boundary-note').textContent=boundaryTracing?'Toque no mapa para marcar os pontos. Nada é publicado.':
     boundaryPlans[boundaryPair]?.appliedAt>=boundaryPlans[boundaryPair]?.confirmedAt&&!boundaryLines[boundaryPair]?'Divisa aplicada aos dois bairros.':
     boundaryPlans[boundaryPair]&&JSON.stringify(ChefeZones.cleanSharedLine(line))===JSON.stringify(boundaryPlans[boundaryPair].points)?'Sugestão confirmada. Áreas e taxas continuam iguais.':
     boundaryLines[boundaryPair]?'Prévia ajustada. Nenhuma área ou taxa mudou.':
     line.length?(ref?.note||boundaryPairs[boundaryPair].note):(ref?.note||'Ainda não há contornos suficientes para sugerir a linha.');
 }
 function showBoundary(){
   const line=boundaryLine();
   const names=currentSegment()?.names??boundaryPairs[boundaryPair].names;
   const surrounding=saved().filter(a=>names.includes(a.bairro));
   refreshBoundary();buttons();
   if(boundaryPair==='santo'&&line.length&&surrounding.length>1)fitMap([...line,...surrounding.flatMap(a=>a.points)]);
   else if(line.length)fitMap(line);else if(surrounding.length)fitMap(surrounding.flatMap(a=>a.points));
 }
 function closeBoundary(){
   if(!boundaryOpen)return;
   boundaryOpen=false;boundaryDrag=null;boundaryTracing=false;buttons();
   fitMap(saved().flatMap(a=>a.points));
 }
 function loadBoundaryChoices(){
   const select=$('boundary-pair');
   select.replaceChildren();
   for(const [id,pair] of Object.entries(boundaryPairs)){
     const option=document.createElement('option');option.value=id;option.textContent=pair.label;select.append(option);
   }
   if(typeof ChefeZones.editableSharedSegments==='function'){
     sharedSegments=new Map(ChefeZones.editableSharedSegments(areas).map((segment,i)=>['shared:'+i,segment]));
     for(const [key,segment] of sharedSegments){
       const option=document.createElement('option');option.value=key;
       option.textContent=segment.labels.join(' e ')+' · trecho '+(Number(key.slice(7))+1);
       select.append(option);
       const [a,b]=segment.line;
       boundaryReference[key]={points:[a,{lat:(a.lat+b.lat)/2,lon:(a.lon+b.lon)/2},b]};
       delete boundaryLines[key];
     }
   }
   if(!boundaryPairs[boundaryPair]&&!sharedSegments.has(boundaryPair))boundaryPair='centro';
   select.value=boundaryPair;
 }
 loadBoundaryChoices();
 $('open-boundary-preview').onclick=()=>{
   if(boundaryOpen){closeBoundary();return;}
   loadBoundaryChoices();$('coverage-list').open=false;areaFilter=null;renderChecklist();boundaryOpen=true;showBoundary();
 };
 $('close-boundary-preview').onclick=closeBoundary;
 $('boundary-pair').addEventListener('change',()=>{boundaryPair=$('boundary-pair').value;boundaryTracing=false;showBoundary();});
 $('boundary-original').onclick=()=>{showBoundaryOriginal=!showBoundaryOriginal;buttons();};
 $('boundary-trace').onclick=()=>{
   boundaryTracing=!boundaryTracing;
   if(boundaryTracing)showBoundaryOriginal=true;
   refreshBoundary();buttons();
 };
 $('boundary-reset').onclick=()=>{
   boundaryLines[boundaryPair]=boundaryReference[boundaryPair]?.points??[];
   boundaryTracing=false;showBoundary();
 };
 $('boundary-save-shared').onclick=async()=>{
   const segment=currentSegment(),line=boundaryLine();
   if(!segment||!boundaryFill||busy||boundarySaving)return;
   if(pendingDeviceEdits()){$('boundary-note').textContent='Conclua a edição em aberto antes de salvar os dois bairros.';return;}
   const kept=line;
   boundarySaving=true;busy=true;buttons();
   try{
     const q=await api({action:'save-shared-segment',revision,segment:segment.id,middle:line[1]});
     ({areas,bairros,revision}=q);
     boundaryPair='centro';loadBoundaryChoices();closeBoundary();renderChecklist();
     fitMap(kept);notice('Divisa salva nos dois rascunhos. Nada foi publicado.');
   }catch(e){$('boundary-note').textContent=e.message;}
   finally{boundarySaving=false;busy=false;buttons();}
 };
 $('boundary-confirm').onclick=async()=>{
   const line=ChefeZones.cleanSharedLine(boundaryLine());
   if(!inBoundaryPreview()||boundarySaving||busy||boundaryTracing||!line)return;
   boundarySaving=true;buttons();
   try{
     const q=await api({action:'confirm-boundary-preview',revision,pair:boundaryPair,points:line});
     ({revision,boundaryPlans}=q);
     refreshBoundary();
   }catch(e){$('boundary-note').textContent=e.message;}
   finally{boundarySaving=false;buttons();}
 };
 async function changeJoint(rollback=false){
   if(!inBoundaryPreview()||$(rollback?'boundary-rollback':'boundary-joint').hidden||boundarySaving||busy)return;
   const pair=boundaryPair;
   boundarySaving=true;busy=true;buttons();
   try{
     const kind=rollback?'rollback':'boundary';
     const review=await api({action:'preview-joint-'+kind,pair,revision});
     const ok=review.impacts.length?await reviewImpact(review.impacts,rollback?'Restaurar os dois limites':'Aplicar a divisa aos dois'):
       window.confirm(rollback?'Voltar à divisa anterior de Tucum e Centro na loja? Os valores cadastrados não mudam, mas um endereço pode passar a cair em outro bairro.':'Publicar a nova divisa de Tucum e Centro na loja? Os valores cadastrados não mudam, mas um endereço pode passar a cair em outro bairro.');
     if(!ok)return;
     const q=await api({action:'apply-joint-'+kind,pair,revision:review.revision,confirm:true,impactConfirmed:review.impacts.length>0});
     ({areas,bairros,revision,boundaryPlans}=q);
     delete boundaryLines[pair];renderChecklist();refreshBoundary();
     if(rollback)$('boundary-note').textContent='Divisa anterior restaurada nos dois bairros.';
   }catch(e){$('boundary-note').textContent=e.message;}
   finally{boundarySaving=false;busy=false;buttons();}
 }
 $('boundary-joint').onclick=()=>changeJoint(false);
 $('boundary-rollback').onclick=()=>changeJoint(true);
 const reference=fetch('/mapa-editor/bairros-referencias.json').then(r=>r.ok?r.json():{}).catch(()=>({}));
 function populateDistricts(selected){
   bairros.sort((a,b)=>Number(a.mapped)-Number(b.mapped)||(a.label??a.name).localeCompare(b.label??b.name,'pt-BR'));
   $('district').replaceChildren();
   const all=document.createElement('option');all.value='';all.textContent='Todos os bairros';$('district').append(all);
   for(const row of bairros){
     const option=document.createElement('option');option.value=row.name;option.textContent=row.name+(!areas[row.name]?.draft&&!areas[row.name]?.active?' · falta mapear':'');$('district').append(option);
   }
   $('district').value=bairros.some(b=>b.name===selected)?selected:'';
   $('district').dataset.previous=district();
 }
 Promise.all([api({action:'list'}),reference]).then(async ([q,suggestion])=>{
   ({areas,bairros,revision}=q);protectedDelete=q.protectedDelete===true;trashRows=q.trash??[];refs=suggestion||{};boundaryReference=refs.sharedBoundaries??{};boundaryPlans=q.boundaryPlans??{};
   const copies=cache?.list()??[];
   const skip=copies.map(e=>e.bairro);
   let fitted=0;
   if(online()&&ChefeZones.fitNearbyDrafts(areas,skip).size){
     try{({areas,revision,fitted}=await api({action:'fit-nearby-drafts',revision,skip}));}
     catch(e){
       if(e.status===409){
         const latest=await api({action:'list'});
         ({areas,bairros,revision}=latest);protectedDelete=latest.protectedDelete===true;trashRows=latest.trash??[];
       }
     }
   }
   loaded=true;
   const pending=copies.find(e=>bairros.some(b=>b.name===e.bairro));
   populateDistricts(query?.get('bairro')??pending?.bairro);
   if(district())choose();else overview();
   if(fitted&&!pending&&!dirty)notice('Limite ajustado automaticamente. Salvo como rascunho.');
 }).catch(e=>{notice(e.message,'error');buttons();});
})();
