/* Port das regras aprovadas no piloto, com armazenamento e sessão injetados. */
import ChefeZones from './geo.mjs';
import polygonClipping from './polygon-clipping.cjs';
const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff','x-robots-tag':'noindex, nofollow'}});
const random=()=>crypto.randomUUID().replaceAll('-','');
const pin=d=>[d?.lat,d?.lon].every(Number.isFinite)&&d.lat>=-4.30&&d.lat<=-4.15&&d.lon>=-44.55&&d.lon<=-44.36;

export function criarEditorBairros({readZones,saveState,baseFees,mappedRoads,references}) {
const feeDistricts=new Set(baseFees.map(x=>x.name));
const mapAliases={Ville:'Residencial Ville',Jerumenha:'Gerumenha','Barro Preto':'Barro preto'};
const mappedDistricts=new Set(mappedRoads.ways.map(([,bairro])=>mapAliases[bairro]??bairro).filter(x=>feeDistricts.has(x)));
const BACKUP_COUNT=8;
function backupMap(areas,boundaryPlans){
 const records=Object.fromEntries(Object.entries(areas).map(([name,entry])=>[name,Object.fromEntries(
   ['active','draft','previousActive','custom','removed','suspended'].filter(k=>Object.hasOwn(entry,k)).map(k=>[k,entry[k]])
 )]).filter(([,entry])=>Object.keys(entry).length));
 return {areas:records,districts:districtRegistry(areas),boundaryPlans};
}
function mapVersion(state){
 const map=backupMap(state.areas,state.boundaryPlans),key=JSON.stringify(map);
 return {revision:state.revision,at:state.backups[0]?.currentAt??null,map,key};
}
async function writeZones(revision,areas,protection,trash,boundaryPlans){
 const previous=await readZones();
 if(previous.revision!==revision)return false;
 const current=mapVersion(previous),next=backupMap(areas,boundaryPlans);
 let backups=previous.backups;
 if(current.key!==JSON.stringify(next)){
   const now=Date.now();
   backups=[{revision:current.revision,at:current.at??now,map:current.map,currentAt:now},
     ...backups.map(({currentAt,...item})=>item)].slice(0,BACKUP_COUNT-1);
   while(backups.length&&JSON.stringify(backups).length>360_000)backups.pop();
 }
 const assinatura = rows => JSON.stringify(Object.entries(rows).flatMap(([name,r]) =>
   suspended(r) ? [{name,removed:true}] : r.active ? [{name,active:r.active}] : []));
 const versaoPublicada = assinatura(previous.areas) !== assinatura(areas) ? previous.versaoPublicada+1 : previous.versaoPublicada;
 return saveState(revision,{revision:revision+1,versaoPublicada,areas,protection,trash,boundaryPlans,backups});
}
const changedError=()=>json({error:'A lista mudou em outra aba. Recarregue o painel antes de salvar.'},409);
const validPassword=p=>typeof p==='string'&&p.length>=10&&p.length<=128&&p.trim().length>=10;
async function protect(password,salt){
 const bytes=new TextEncoder();
 const key=await crypto.subtle.importKey('raw',bytes.encode(password),'PBKDF2',false,['deriveBits']);
 const derived=await crypto.subtle.deriveBits({name:'PBKDF2',salt:bytes.encode(salt),iterations:210000,hash:'SHA-256'},key,256);
 return Array.from(new Uint8Array(derived),c=>c.toString(16).padStart(2,'0')).join('');
}
function sameHash(a,b){
 if(typeof b!=='string'||a.length!==b.length)return false;
 let diff=0;
 for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
 return diff===0;
}
const suspended=record=>Boolean(record?.removed||record?.suspended);
const activeZones=areas=>Object.entries(areas).flatMap(([bairro,v])=>v.active&&!suspended(v)?[{bairro,...v.active}]:[]);
const trashRows=trash=>Object.entries(trash).map(([name,{record,deletedAt}])=>({
 name,label:record.draft?.label??record.active?.label??record.custom?.label??name,
 fee:record.draft?.fee??record.active?.fee??record.custom?.fee??baseFees.find(x=>x.name===name)?.fee??null,deletedAt
})).sort((a,b)=>b.deletedAt-a.deletedAt);
const cleanLabel=value=>typeof value==='string'?value.trim().replace(/\s+/g,' '):'';
const nameKey=value=>cleanLabel(value).normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('pt-BR');
const validFee=fee=>Number.isFinite(fee)&&fee>=0&&fee<=1000&&Math.abs(fee*100-Math.round(fee*100))<=.00001;
const districtRegistry=areas=>[
 ...baseFees.filter(x=>!areas[x.name]?.removed).map(x=>({...x,mapped:mappedDistricts.has(x.name)})),
 ...Object.entries(areas).flatMap(([name,z])=>z.custom&&!feeDistricts.has(name)?[{name,label:z.draft?.label??z.active?.label??z.custom.label,fee:z.draft?.fee??z.active?.fee??z.custom.fee,mapped:false}]:[])
];
function labelTaken(label,areas,except){
 const key=nameKey(label);
 return baseFees.some(x=>x.name!==except&&!areas[x.name]?.removed&&nameKey(x.name)===key)||
   Object.entries(areas).some(([id,z])=>id!==except&&[z.custom?.label,z.draft?.label,z.active?.label].some(x=>x&&nameKey(x)===key));
}
function recordZoneEvent(record,action,bairro,before=null,after=null){
 const item={at:Date.now(),action};
 if(before&&after){
   if(before.fee!==after.fee){item.fromFee=before.fee;item.toFee=after.fee;}
   if(JSON.stringify(before.points)!==JSON.stringify(after.points))item.divisa=true;
   if((before.label??bairro)!==(after.label??bairro)){item.fromLabel=before.label??bairro;item.toLabel=after.label??bairro;}
 }else if(after){item.toFee=after.fee;}
 else if(before){item.fromFee=before.fee;}
 record.history=[...(record.history??[]).slice(-19),item];
}
const jointReferences=references.sharedBoundaries??{};
function prepareJointBoundary(areas,plan,pair){
 if(pair!=='centro')return {error:'Ainda falta validar as duas bordas desta divisa.'};
 if(!plan?.points)return {error:'Confirme primeiro a sugestão da linha.'};
 if(plan.appliedAt&&plan.appliedAt>=plan.confirmedAt)return {error:'Esta linha já foi aplicada.'};
 const anchors=plan.appliedAnchors??jointReferences[pair]?.anchors;
 if(!anchors?.length)return {error:'Não há dois contornos de referência.'};
 for(const anchor of anchors){
   const record=areas[anchor.name];
   if(!record?.active||suspended(record))return {error:'Os dois bairros precisam ter contornos ativos.'};
   if(record.draft&&JSON.stringify(record.draft)!==JSON.stringify(record.active))return {error:'Há um rascunho pendente em '+(record.draft.label??anchor.name)+'. Resolva esse rascunho antes de aplicar a divisa conjunta.'};
 }
 const line=ChefeZones.cleanSharedLine(plan.points);
 const polygons=ChefeZones.sharedPreview(areas,anchors,line);
 if(!polygons)return {error:'A linha não encaixa nos contornos atuais sem conflito. Nenhuma área mudou.'};
 const centro=polygons.find(x=>x.name==='Centro'),tucum=polygons.find(x=>x.name==='Tucum');
 for(const [name,,axis] of mappedRoads.ways){
   if(name!=='Avenida Rodoviária')continue;
   for(let i=1;i<axis.length;i++){
     const a=axis[i-1],b=axis[i];
     for(let n=0;n<=8;n++){
       const q={lon:a[0]+(b[0]-a[0])*n/8,lat:a[1]+(b[1]-a[1])*n/8};
       if(q.lat<-4.217198||q.lat>-4.209757)continue;
       if(!ChefeZones.inside(q,centro.points)||ChefeZones.inside(q,tucum.points))return {error:'O ajuste deixaria parte da Avenida Rodoviária fora do Centro. Nenhuma área mudou.'};
     }
   }
 }
 const old=activeZones(areas);
 const replacement=[...old.filter(x=>!polygons.some(p=>p.name===x.bairro)),
   ...polygons.map(p=>({bairro:p.name,...areas[p.name].active,points:p.points}))];
 const impacts=ChefeZones.publicationImpactBetween(areas,old,replacement,baseFees,mappedRoads);
 return {line,polygons,anchors,impacts};
}
function prepareJointRollback(areas,plan,pair){
 if(pair!=='centro'||!plan?.lastJoint||!plan.appliedAt)return {error:'Não há divisa conjunta anterior para recuperar.'};
 const records=plan.lastJoint.borders;
 if(!Array.isArray(records)||records.length!==2)return {error:'Não há dois contornos anteriores.'};
 const polygons=[];
 for(const b of records){
   const record=areas[b.name];
   if(!record?.active||suspended(record)||JSON.stringify(record.active.points)!==JSON.stringify(b.applied)||
     (record.draft&&JSON.stringify(record.draft)!==JSON.stringify(record.active)))return {error:'Um dos bairros mudou depois da publicação conjunta. Revise antes de restaurar.'};
   const points=ChefeZones.clean(b.previous);
   if(!points)return {error:'O contorno anterior de um bairro não é válido.'};
   polygons.push({name:b.name,points});
 }
 const old=activeZones(areas),remaining=old.filter(z=>!polygons.some(p=>p.name===z.bairro));
 if(ChefeZones.overlap(polygons[0].points,polygons[1].points)||polygons.some(p=>remaining.some(o=>ChefeZones.overlap(p.points,o.points))))return {error:'Os contornos anteriores entram em outra área ativa. Nenhum bairro mudou.'};
 const replacement=[...remaining,...polygons.map(p=>({...areas[p.name].active,bairro:p.name,points:p.points}))];
 return {polygons,impacts:ChefeZones.publicationImpactBetween(areas,old,replacement,baseFees,mappedRoads)};
}
function prepareBatchPublication(areas){
 const names=ChefeZones.pendingDrafts(areas);
 if(!names.length)return {error:'Não há rascunhos pendentes para publicar.'};
 const proposed=[];
 for(const bairro of names){
   const {draft}=areas[bairro],label=draft.label??bairro;
   const known=feeDistricts.has(bairro)||Boolean(areas[bairro].custom);
   const points=ChefeZones.clean(draft.points);
   if(!known||!points||!validFee(draft.fee)||!cleanLabel(label)||label.length>60||labelTaken(label,areas,bairro))
     return {error:label+': confira o contorno, o nome e a taxa. Nenhuma área foi publicada.'};
   proposed.push({...draft,points,bairro});
 }
 const before=activeZones(areas),set=new Set(names),unchanged=before.filter(z=>!set.has(z.bairro));
 // Compare the final map, not a half-published intermediate map. Adjacent
 // edits to the same border can be safely applied together.
 for(let i=0;i<proposed.length;i++){
   const zone=proposed[i];
   const other=[...unchanged,...proposed.slice(0,i)].find(n=>ChefeZones.overlap(zone.points,n.points));
   if(other)return {error:'Os contornos de '+(zone.label??zone.bairro)+' e '+(other.label??other.bairro)+
     ' se sobrepõem. Corrija essa divisa antes de publicar o lote. Nenhuma área foi publicada.'};
 }
 const impacts=ChefeZones.publicationImpactBetween(areas,before,[...unchanged,...proposed],baseFees,mappedRoads,names);
 return {names,proposed,impacts};
}
const MAX_SHARED_MOVE=30;
// A verification reads the effective drawings, never the proposed repair.
function inspectMapLimits(areas){
 const rows=Object.entries(areas).filter(([,v])=>!v.removed&&!v.suspended&&(v.draft??v.active))
   .map(([name,v])=>({name,label:(v.draft??v.active).label??name,record:v.draft??v.active}));
 const gaps=ChefeZones.previewSharedGaps(areas,MAX_SHARED_MOVE,undefined,true);
 const holes=ChefeZones.fillEnclosedGaps(areas,undefined,undefined,true);
 const streets=ChefeZones.roadGapCandidates(areas,mappedRoads);
 const issues=[];
 for(const row of rows){
   if(ChefeZones.contourIssue(row.record.points)||!ChefeZones.clean(row.record.points))issues.push({label:row.label+' · contorno inválido',line:row.record.points,kind:'corner',names:[row.name]});
 }
 for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
   const a=rows[i],b=rows[j];
   if(!Array.isArray(a.record.points)||!Array.isArray(b.record.points)||!ChefeZones.overlap(a.record.points,b.record.points))continue;
   const shape=ChefeZones.overlapHighlight(a.record.points,[{points:b.record.points}])
     .map(poly=>poly[0]).sort((x,y)=>ringMagnitude(y)-ringMagnitude(x))[0];
   issues.push({label:a.label+' e '+b.label+' · sobreposição',line:shape??a.record.points,ring:Boolean(shape),overlap:true,kind:'overlap',names:[a.name,b.name]});
 }
 for(const x of holes.issues)issues.push({label:'Vão interno · '+x.squareMeters+' m²',line:x.ring,ring:true,kind:'hole'});
 for(const x of streets)issues.push({label:x.street+' · '+x.pair.map(r=>r.name).join(' e '),line:x.line,kind:'street',pair:x.pair});
 for(const x of gaps.remaining)issues.push({label:x.names.join(' e ')+' · vão na divisa',line:x.ring??x.line,ring:Boolean(x.ring),kind:'gap',pair:x.pair});
 const checked=mappedRoads.ways.length>0&&(rows.length<2||holes.checked);
 return {checked,clear:checked&&!issues.length,issues:issues.map((x,id)=>({...x,id}))};
}
function ringMagnitude(ring){
 const p=ring[0];
 return Math.abs(ring.reduce((sum,a,i)=>{const b=ring[(i+1)%ring.length];
   return sum+(a.lon-p.lon)*(b.lat-p.lat)-(b.lon-p.lon)*(a.lat-p.lat);},0));
}
function fixOneLimit(areas,issue){
 const effective=Object.entries(areas).filter(([,v])=>!v.removed&&!v.suspended&&(v.draft??v.active))
   .map(([name,v])=>({name,points:(v.draft??v.active).points}));
 const clip=polygonClipping;
 const pack=ring=>[ring.map(p=>[p.lon,p.lat])];
 const measure=multi=>multi.reduce((sum,[outer,...holes])=>{
   const area=r=>ringMagnitude(r.map(([lon,lat])=>({lon,lat})))*110900*111195/2;
   return sum+area(outer)-holes.reduce((n,h)=>n+area(h),0);
 },0);
 const take=name=>effective.find(x=>x.name===name);
 // One tick on the saved coordinate grid is about 11 cm. A long,
 // sub-tick rounding ribbon can exceed the ordinary area-only cap.
 const gridRibbon=parts=>parts.every(([ring,...holes])=>{
   if(holes.length||ring.length>161)return false;
   let a,b,length=0;
   for(const p of ring)for(const q of ring){
     const d=Math.hypot((p[0]-q[0])*110900,(p[1]-q[1])*111195);
     if(d>length){a=p;b=q;length=d;}
   }
   if(!length)return true;
   const x=(b[0]-a[0])*110900,y=(b[1]-a[1])*111195;
   return ring.every(p=>Math.abs(x*(p[1]-a[1])*111195-y*(p[0]-a[0])*110900)<=length*.08);
 });
 const addsNoIssues=changes=>{
   const working={...areas};
   for(const {name,points} of changes){const r=areas[name];working[name]={...r,draft:{...(r.draft??r.active),points}};}
   const old=inspectMapLimits(areas),next=inspectMapLimits(working);
   if(!old.checked||!next.checked)return false;
   if(issue.kind==='overlap'&&next.issues.some(x=>x.overlap&&issue.names.every(n=>x.names.includes(n))))return false;
   if(issue.kind==='gap'&&next.issues.filter(x=>x.kind===issue.kind&&x.label===issue.label).length>=old.issues.filter(x=>x.kind===issue.kind&&x.label===issue.label).length)return false;
   const budget=new Map(),key=x=>x.kind+'|'+x.label;
   for(const x of old.issues)budget.set(key(x),(budget.get(key(x))??0)+1);
   return next.issues.every(x=>{
     const k=key(x),count=budget.get(k)??0;budget.set(k,count-1);
     if(count>0)return true;
     if(issue.kind!=='gap'||x.kind!=='hole'||!issue.ring||!x.ring)return false;
     // Closing an open channel can reveal a smaller enclosed remainder.
     // Permit it only if the raw geometry proves it was already uncovered;
     // keep it marked so there is no premature green light or publication.
     try{
       const size=measure([pack(x.line)]),targetSize=measure([pack(issue.line)]);
       return size<targetSize*.25&&x.line.some(p=>ChefeZones.margin(p,issue.line)<3)&&
         measure(clip.intersection(pack(x.line),clip.union(...effective.map(r=>pack(r.points)))))<=.05;
     }catch{return false;}
   });
 };
 const valid=(changes,allowGrid=false)=>{
   if(!changes.length||changes.some(c=>!ChefeZones.clean(c.points)))return false;
   const changed=new Set(changes.map(c=>c.name));
   const after=effective.map(r=>changes.find(c=>c.name===r.name)??r);
   if(!clip)return false;
   try{
     // In single-overlap repair, another preexisting overlap must not block
     // an independent cut. The chosen pair must be clean, and all other
     // intersections may only stay where they were or shrink.
     for(let i=0;i<after.length;i++)for(let j=i+1;j<after.length;j++){
       const a=after[i],b=after[j];
       if((!changed.has(a.name)&&!changed.has(b.name))||!ChefeZones.overlap(a.points,b.points))continue;
       if(issue.kind!=='overlap'||(issue.names.includes(a.name)&&issue.names.includes(b.name)))return false;
       const oldA=effective[i].points,oldB=effective[j].points;
       if(!ChefeZones.overlap(oldA,oldB))return false;
       const previous=clip.intersection(pack(oldA),pack(oldB));
       const remaining=clip.intersection(pack(a.points),pack(b.points));
       if(!previous.length||measure(clip.difference(remaining,previous))>.05)return false;
     }
     const beforeShape=effective.map(r=>pack(r.points)),afterShape=after.map(r=>pack(r.points));
     const beforeChanged=effective.filter(r=>changed.has(r.name));
     const lost=clip.difference(clip.union(...beforeChanged.map(r=>pack(r.points))),...afterShape);
     if(measure(lost)>.5&&(!allowGrid||!gridRibbon(lost)))return false;
     if(issue.kind==='overlap'||issue.kind==='corner'){
       const gained=clip.difference(clip.union(...changes.map(r=>pack(r.points))),...beforeShape);
       if(measure(gained)>.5&&(!allowGrid||!gridRibbon(gained)))return false;
       return !allowGrid||(measure(lost)<=.5&&measure(gained)<=.5)||addsNoIssues(changes);
     }
     if(issue.ring){
       const remaining=clip.difference(pack(issue.line),...afterShape);
       return allowGrid?(measure(remaining)<=.05||gridRibbon(remaining))&&addsNoIssues(changes):
         measure(remaining)<=(issue.kind==='hole'?.5:.05);
     }
     return Array.from({length:9},(_,i)=>{
       const j=i/8,[a,b]=issue.line;
       return {lat:a.lat+(b.lat-a.lat)*j,lon:a.lon+(b.lon-a.lon)*j};
     }).every(p=>after.some(r=>ChefeZones.inside(p,r.points)||ChefeZones.margin(p,r.points)<.15));
   }catch{return false;}
 };
 if(issue.kind==='overlap'){
   // Keep the active contour as anchor when only one side has a draft.
   const ordered=[...issue.names].sort((a,b)=>Number(!!areas[b].draft)-Number(!!areas[a].draft)||(a<b?-1:a>b?1:0));
   for(const name of ordered){
     const neighbor=ordered.find(x=>x!==name),own=take(name),peer=take(neighbor);
     const proposal=ChefeZones.autoFitContour(own.points,[],[{...peer,bairro:neighbor}],new Set(),MAX_SHARED_MOVE);
     if(proposal.changed&&!proposal.onlyCorners&&valid([{name,points:proposal.points}]))return [{name,points:proposal.points}];
     // For an explicitly selected overlap, try the exact cut without the
     // automatic snap distance cap. Still require an intact shared envelope.
     const exact=ChefeZones.adjustBoundary(own.points,[{...peer,bairro:neighbor}],clip,true);
     if(exact.changed&&valid([{name,points:exact.points}],true))return [{name,points:exact.points}];
   }
 }
 if(issue.kind==='gap'||issue.kind==='street'){
   const [a,b]=issue.pair;
   const matches=(x,i,y,j)=>(x===a.name&&i===a.index&&y===b.name&&j===b.index)||(x===b.name&&i===b.index&&y===a.name&&j===a.index);
   const plan=ChefeZones.previewSharedGaps(areas,issue.kind==='street'?120:MAX_SHARED_MOVE,matches);
   if(valid(plan.changes))return plan.changes;
   const focused=ChefeZones.previewSharedGaps(areas,issue.kind==='street'?120:MAX_SHARED_MOVE,matches,false,true);
   if(valid(focused.changes))return focused.changes;
   if(issue.kind==='gap'&&issue.ring&&clip){
     // Use the measured uncovered footprint, not the midpoint of full edges.
     // Merge on either side and trim quantized corners against its neighbors.
     for(const anchor of [a,b]){
       const own=take(anchor.name);
       const neighbors=effective.filter(x=>x.name!==own.name).map(x=>({...x,bairro:x.name}));
       try{
         const united=clip.union(pack(own.points),pack(issue.line));
         if(united.length!==1||united[0].length!==1)continue;
         const outline=united[0][0].slice(0,-1).map(([lon,lat])=>({lat:+lat.toFixed(6),lon:+lon.toFixed(6)}));
         const distinct=outline.filter((p,k)=>ChefeZones.meters(p,outline[(k+outline.length-1)%outline.length])>0);
         const cornerFix=ChefeZones.clean(distinct)??ChefeZones.repairCloselySpacedCorners(distinct,neighbors).points;
         if(!cornerFix)continue;
         const recut=ChefeZones.adjustBoundary(cornerFix,neighbors,clip,true);
         if(!recut.points)continue;
         const local=[{name:own.name,points:recut.points}];
         if(valid(local,true))return local;
         const working={...areas,[own.name]:{...areas[own.name],draft:{...(areas[own.name].draft??areas[own.name].active),points:recut.points}}};
         const holes=ChefeZones.fillEnclosedGaps(working,undefined,undefined,true).issues
           .filter(h=>h.ring.some(p=>ChefeZones.margin(p,issue.line)<2));
         for(const h of holes){
           const closed=ChefeZones.fillEnclosedGaps(working,undefined,undefined,false,h.ring);
           for(const fix of closed.changes){
             const item=working[fix.name];
             working[fix.name]={...item,draft:{...(item.draft??item.active),points:fix.points}};
             const i=local.findIndex(x=>x.name===fix.name);
             if(i<0)local.push(fix);else local[i]=fix;
           }
         }
         if(valid(local,true))return local;
         // The first geometrically valid corner is not always usable at a
         // shared junction. Test alternate rounded corners with the full
         // map checks, instead of accepting the first local shape.
         let tested=0,accepted=null;
         ChefeZones.collapseShortEdges(distinct,points=>{
           if(++tested>36)return false;
           const cut=ChefeZones.adjustBoundary(points,neighbors,clip,true);
           if(cut.points&&valid([{name:own.name,points:cut.points}],true)){
             accepted=cut.points;return true;
           }
           return false;
         },true);
         if(accepted)return [{name:own.name,points:accepted}];
       }catch{}
     }
   }
   if(issue.kind==='street'){
     // Two already joined contours may diverge like a V at the next street.
     // Close just that wedge: do not extrapolate past the shorter edge.
     const ends=({name,index})=>{const r=take(name).points;return [r[index],r[(index+1)%r.length]];};
     const A=ends(a),B=ends(b);
     const interpolate=(p,q,t)=>({lat:p.lat+(q.lat-p.lat)*t,lon:p.lon+(q.lon-p.lon)*t});
     for(const i of [0,1])for(const j of [0,1]){
       const shared=A[i];
       if(ChefeZones.meters(shared,B[j])>.16)continue;
       const lengthA=ChefeZones.meters(shared,A[1-i]),lengthB=ChefeZones.meters(B[j],B[1-j]);
       const length=Math.min(lengthA,lengthB);
       if(length<6||!lengthA||!lengthB)continue;
       const headA=interpolate(shared,A[1-i],length/lengthA),headB=interpolate(B[j],B[1-j],length/lengthB);
       if(ChefeZones.meters(headA,headB)>120)continue;
       for(const option of [a,b]){
         try{
           const united=clip.union(pack(take(option.name).points),pack([shared,headA,headB]));
           if(united.length!==1||united[0].length!==1)continue;
           const outline=united[0][0].slice(0,-1).map(([lon,lat])=>({lat:+lat.toFixed(6),lon:+lon.toFixed(6)}));
           const deduped=outline.filter((p,k)=>ChefeZones.meters(p,outline[(k+outline.length-1)%outline.length])>0);
           const points=ChefeZones.clean(deduped)??ChefeZones.repairCloselySpacedCorners(deduped).points;
           if(points&&valid([{name:option.name,points}]))return [{name:option.name,points}];
         }catch{}
       }
     }
   }
 }
 if(issue.kind==='hole'){
   const plan=ChefeZones.fillEnclosedGaps(areas,undefined,undefined,false,issue.line);
   if(valid(plan.changes))return plan.changes;
   // A shared junction can arrive one GPS grid tick apart on two contours.
   // Align the touching vertices together, then solve only the same hole.
   const sites=effective.flatMap(r=>r.points).filter(p=>issue.line.some(q=>ChefeZones.meters(p,q)<=.20));
   for(const reverse of [false,true]){
     const working=structuredClone(areas),changed=new Set();
     const sorted=sites.slice().sort((a,b)=>a.lat-b.lat||a.lon-b.lon);
     if(reverse)sorted.reverse();
     for(const {name,points} of effective){
       let moved=points.map(p=>{
         if(!issue.line.some(q=>ChefeZones.meters(p,q)<=.20))return p;
         return sorted.find(q=>ChefeZones.meters(p,q)<=.16)??p;
       });
       moved=moved.filter((p,i)=>ChefeZones.meters(p,moved[(i+moved.length-1)%moved.length])>0);
       if(moved.length>=3&&ChefeZones.clean(moved)&&JSON.stringify(moved)!==JSON.stringify(points)){
         working[name].draft={...(working[name].draft??working[name].active),points:moved};changed.add(name);
       }
     }
     if(!changed.size)continue;
     try{
       const patchedHoles=ChefeZones.fillEnclosedGaps(working,undefined,undefined,true);
       const originalSize=measure([pack(issue.line)]);
       const ranked=patchedHoles.issues.map(x=>({x,shared:measure(clip.intersection(pack(x.ring),pack(issue.line)))}))
         .sort((a,b)=>b.shared-a.shared);
       // A rounded junction can transfer a thin part of the same gap from
       // one side to the other. Match by common footprint and then demand
       // the original gap be filled without creating another pending area.
       const target=ranked[0]?.shared>=originalSize*.75&&(!ranked[1]||ranked[0].shared>ranked[1].shared*2)?ranked[0].x:null;
       if(target){
         const solution=ChefeZones.fillEnclosedGaps(working,undefined,undefined,false,target.ring);
         for(const {name,points} of solution.changes){working[name].draft={...(working[name].draft??working[name].active),points};changed.add(name);}
       }
       const batch=[...changed].map(name=>({name,points:working[name].draft.points}));
       if(valid(batch)&&addsNoIssues(batch))return batch;
     }catch{}
   }
 }
 if(issue.kind==='corner'){
   const [name]=issue.names;
   const fix=ChefeZones.repairCloselySpacedCorners(take(name).points);
   if(fix.points&&fix.changed&&valid([{name,points:fix.points}]))return [{name,points:fix.points}];
 }
 return [];
}
async function zonesAdmin(d){
 const state=await readZones();
 const {revision,areas,protection,trash,boundaryPlans,backups}=state;
 const configured=Boolean(protection);
 if(d.action==='list')return json({revision,areas,bairros:districtRegistry(areas),protectedDelete:configured,trash:trashRows(trash),boundaryPlans});
 if(d.action==='save-shared-segment'){
   if(!Number.isInteger(d.revision)||d.revision!==revision)return changedError();
   if(typeof d.segment!=='string'||d.segment.length>370)return json({error:'Divisa inválida.'},422);
   const segment=ChefeZones.editableSharedSegments(areas).find(s=>s.id===d.segment);
   const result=ChefeZones.adjustSharedSegment(areas,segment,d.middle);
   if(result.error)return json({error:result.error},409);
   for(const {name,points} of result.polygons){
     const record=areas[name],old=record.draft??record.active;
     record.draft={...old,points};record.autoFitDone=true;
   }
   if(!await writeZones(revision,areas,protection,trash,boundaryPlans))return changedError();
   return json({revision:revision+1,areas,bairros:districtRegistry(areas),saved:result.polygons.length});
 }
 if(d.action==='verify-map-limits'){
   if(!Number.isInteger(d.revision)||d.revision!==revision)return changedError();
   return json({revision,...inspectMapLimits(areas)});
 }
 if(d.action==='resolve-map-limit'){
   if(!Number.isInteger(d.revision)||d.revision!==revision)return changedError();
   const current=inspectMapLimits(areas),issue=current.issues[d.issue];
   if(!current.checked||!Number.isInteger(d.issue)||!issue)return json({error:'Verifique o mapa antes de resolver este trecho.'},422);
   const changes=fixOneLimit(areas,issue);
   if(!changes.length)return json({error:'Não encontrei um ajuste seguro para este trecho. Nenhum contorno foi alterado.'},422);
   for(const {name,points} of changes){
     const r=areas[name];r.draft={...(r.draft??r.active),points};r.autoFitDone=true;
   }
   const after=inspectMapLimits(areas);
   if(!after.checked)return json({error:'Não foi possível conferir o resultado. Nenhum contorno foi alterado.'},422);
   if(!await writeZones(revision,areas,protection,trash,boundaryPlans))return changedError();
   return json({revision:revision+1,areas,bairros:districtRegistry(areas),...after});
 }
 if(d.action==='preview-publish-drafts'||d.action==='publish-drafts'){
   if(!Number.isInteger(d.revision)||d.revision!==revision)return changedError();
   if(d.verifiedLimits===true&&!inspectMapLimits(areas).clear)return json({error:'Há pendências nos limites. Confira o mapa antes de publicar.'},409);
   const plan=prepareBatchPublication(areas);
   if(plan.error)return json({error:plan.error},409);
   if(d.action==='preview-publish-drafts'){
     const rows=plan.proposed.map(z=>({name:z.bairro,label:z.label??z.bairro,fee:z.fee,
       beforeFee:suspended(areas[z.bairro])?null:areas[z.bairro].active?.fee??null}));
     return json({revision,rows,impacts:plan.impacts});
   }
   const confirmed=Array.isArray(d.names)&&d.names.length===plan.names.length&&
     new Set(d.names).size===plan.names.length&&plan.names.every(n=>d.names.includes(n));
   if(!confirmed||d.confirm!==true||(plan.impacts.length&&d.impactConfirmed!==true))
     return json({error:'Revise a lista e confirme a publicação de todos os rascunhos.'},409);
   for(const {bairro,...draft} of plan.proposed){
     const record=areas[bairro],before=record.active;
     if(before&&!suspended(record))record.previousActive=before;
     recordZoneEvent(record,before&&!suspended(record)?'published-change':'published',bairro,before,draft);
     record.active=record.draft=draft;
     delete record.suspended;
   }
   if(!await writeZones(revision,areas,protection,trash,boundaryPlans))return changedError();
   return json({revision:revision+1,areas,bairros:districtRegistry(areas),published:plan.names.length});
 }
 if(['list-map-backups','get-map-backup','restore-map-drafts'].includes(d.action)){
   const latest=mapVersion(state);
   const current={revision,at:latest.at,map:latest.map};
   const versions=[current,...backups];
   if(d.action==='list-map-backups')return json({versions:versions.map((v,i)=>({revision:v.revision,at:v.at,latest:!i}))});
   const found=versions.find(v=>v.revision===d.version);
   if(!found)return json({error:'Essa cópia não está mais disponível.'},404);
   const snapshot={revision:found.revision,at:found.at,map:found.map};
   if(d.action==='get-map-backup')return json({current,snapshot});
   if(d.confirm!==true||!Number.isInteger(d.revision)||d.revision!==revision)return changedError();
   let restored=0,skipped=0;
   // Restoring a copy only seeds drafts. Do not recreate deleted districts,
   // unpublish anything, overwrite the trash, or alter live delivery rules.
   for(const [name,record] of Object.entries(found.map.areas)){
     const candidate=record.draft??record.active;
     if(record.removed||!candidate)continue;
     const now=areas[name],exists=Boolean(now?.custom||feeDistricts.has(name));
     if(!exists||now?.removed||now?.suspended){skipped++;continue;}
     const points=ChefeZones.clean(candidate.points),label=candidate.label??name;
     if(!points||!validFee(candidate.fee)||labelTaken(label,areas,name)){skipped++;continue;}
     const draft={points,fee:candidate.fee,...(candidate.label?{label:candidate.label}:{})};
     if(JSON.stringify(now?.draft??now?.active)===JSON.stringify(draft))continue;
     const target=areas[name]??={};
     target.draft=draft;
     target.autoFitDone=true;
     restored++;
   }
   if(restored&&!await writeZones(revision,areas,protection,trash,boundaryPlans))return changedError();
   return json({restored,skipped,revision:revision+(restored?1:0),areas,bairros:districtRegistry(areas)});
 }
 if(['preview-joint-boundary','apply-joint-boundary','preview-joint-rollback','apply-joint-rollback'].includes(d.action)){
   if(!Number.isInteger(d.revision)||d.revision!==revision)return changedError();
   if(!['centro','santo'].includes(d.pair))return json({error:'Divisa desconhecida.'},422);
   const rollback=d.action.endsWith('rollback'),plan=boundaryPlans[d.pair];
   const prepared=rollback?prepareJointRollback(areas,plan,d.pair):prepareJointBoundary(areas,plan,d.pair);
   if(prepared.error)return json({error:prepared.error},409);
   const {line,polygons,anchors,impacts}=prepared;
   if(d.action.startsWith('preview-'))return json({revision,impacts,bairros:polygons.map(p=>p.name)});
   if(d.confirm!==true||(impacts.length&&d.impactConfirmed!==true))return json({error:'Confirme a mudança antes de aplicar a divisa.'},409);
   const borders=polygons.map(p=>({name:p.name,previous:areas[p.name].active.points,applied:p.points}));
   for(const p of polygons){
     const record=areas[p.name],before=record.active,next={...before,points:p.points};
     record.previousActive=before;
     record.active=next;
     record.draft=next;
     recordZoneEvent(record,'published-change',p.name,before,next);
   }
   const appliedAt=Math.max(Date.now(),plan.confirmedAt);
   if(rollback){
     const {appliedAt:oldDate,lastJoint,appliedAnchors,...prior}=plan;
     boundaryPlans[d.pair]={...prior,appliedAnchors:lastJoint.anchors,revertedAt:Date.now()};
   }else boundaryPlans[d.pair]={...plan,appliedAt,appliedAnchors:anchors.map(a=>({...a,points:a.reverse?[...line].reverse():line})),lastJoint:{anchors,borders}};
   if(!await writeZones(revision,areas,protection,trash,boundaryPlans))return changedError();
   return json({revision:revision+1,areas,bairros:districtRegistry(areas),boundaryPlans});
 }
 if(d.action==='confirm-boundary-preview'){
   if(!Number.isInteger(d.revision)||d.revision!==revision)return changedError();
   const line=ChefeZones.cleanSharedLine(d.points);
   if(!['centro','santo'].includes(d.pair)||!line)return json({error:'Marque uma linha válida, sem cruzar os pontos, antes de confirmar.'},422);
   boundaryPlans[d.pair]={...boundaryPlans[d.pair],points:line,confirmedAt:Math.max(Date.now(),(boundaryPlans[d.pair]?.appliedAt??0)+1)};
   if(!await writeZones(revision,areas,protection,trash,boundaryPlans))return changedError();
   return json({revision:revision+1,boundaryPlans});
 }
 if(d.action==='fit-nearby-drafts'){
   if(!Number.isInteger(d.revision)||d.revision!==revision)return changedError();
   const skip=Array.isArray(d.skip)?d.skip.filter(n=>typeof n==='string'&&Object.hasOwn(areas,n)):[];
   const fitted=ChefeZones.fitNearbyDrafts(areas,skip);
   if(!fitted.size)return json({revision,areas,fitted:0});
   for(const [name,draft] of fitted){
     areas[name].draft=draft;areas[name].autoFitDone=true;
   }
   if(!await writeZones(revision,areas,protection,trash,boundaryPlans))return changedError();
   return json({revision:revision+1,areas,fitted:fitted.size});
 }
 if(['activate','deactivate'].includes(d.action)&&d.confirm!==true)return json({error:'Confirme a mudança que vai valer na loja.'},409);
 const create=d.action==='create',setup=d.action==='set-delete-password',deleting=d.action==='delete',recovering=d.action==='recover-trash';
 if(typeof d.bairro!=='undefined'&&(typeof d.bairro!=='string'||d.bairro.length>120||['__proto__','constructor','prototype'].includes(d.bairro)))return json({error:'Bairro inválido.'},422);
 const known=(feeDistricts.has(d.bairro)&&!areas[d.bairro]?.removed)||(Object.hasOwn(areas,d.bairro)&&Boolean(areas[d.bairro].custom));
 if(!create&&!setup&&!recovering&&(!known||!['draft','activate','deactivate','delete','restore','save-test-point','remove-test-point'].includes(d.action)))return json({error:'Bairro ou ação inválida.'},422);
 if(!Number.isInteger(d.revision)||d.revision!==revision)return changedError();
 if(setup){
   if(configured)return json({error:'A senha de exclusão já foi configurada.'},409);
   if(!validPassword(d.password))return json({error:'Crie uma senha com pelo menos 10 caracteres.'},422);
   const salt=random(),hash=await protect(d.password,salt);
   if(!await writeZones(revision,areas,{salt,hash},trash,boundaryPlans))return changedError();
   return json({revision:revision+1,protectedDelete:true});
 }
 if(deleting){
   if(!configured)return json({error:'Configure a senha de exclusão antes de continuar.'},403);
   if(d.confirm!==true||!validPassword(d.password)||!sameHash(await protect(d.password,protection.salt),protection.hash))return json({error:'Senha incorreta ou exclusão não confirmada.'},403);
   const archived=structuredClone(areas[d.bairro]??{});
   recordZoneEvent(archived,'trash',d.bairro);
   trash[d.bairro]={record:archived,deletedAt:Date.now()};
   if(feeDistricts.has(d.bairro))areas[d.bairro]={removed:true};
   else delete areas[d.bairro];
   if(!await writeZones(revision,areas,protection,trash,boundaryPlans))return changedError();
   return json({revision:revision+1,areas,bairros:districtRegistry(areas),protectedDelete:true,trash:trashRows(trash)});
 }
 if(recovering){
   if(!Object.hasOwn(trash,d.bairro))return json({error:'Este bairro não está na lixeira.'},404);
   if(known)return json({error:'Já existe um bairro na lista com este cadastro.'},409);
   const record=structuredClone(trash[d.bairro].record);
   const draft=record.draft??record.active;
   const label=draft?.label??record.custom?.label??d.bairro;
   if([d.bairro,label,record.custom?.label].some(n=>n&&labelTaken(n,areas,d.bairro)))return json({error:'Já existe outro bairro com esse nome. Renomeie o bairro da lista antes de recuperar.'},409);
   if(record.active)record.previousActive=record.active;
   delete record.active;
   delete record.removed;
   if(draft)record.draft=draft;
   record.suspended=true;
   recordZoneEvent(record,'recovered',d.bairro);
   areas[d.bairro]=record;
   delete trash[d.bairro];
   if(!await writeZones(revision,areas,protection,trash,boundaryPlans))return changedError();
   return json({revision:revision+1,areas,bairros:districtRegistry(areas),trash:trashRows(trash)});
 }
 let created=null,adjusted=false;
 if(create){
   const label=cleanLabel(d.label);
   if(!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .’'\-]{1,59}$/u.test(label))return json({error:'Digite um nome de bairro válido, com 2 a 60 caracteres.'},422);
   if(labelTaken(label,areas))return json({error:'Já existe um bairro com esse nome.'},409);
   if(!validFee(d.fee))return json({error:'Digite uma taxa válida.'},422);
   created='bairro-'+random();
   areas[created]={custom:{label,fee:d.fee}};
 }else{
   const record=areas[d.bairro]??={};
   if(d.action==='save-test-point'){
     const label=cleanLabel(d.label);
     if(!label||label.length>40||!pin(d.point))return json({error:'Informe um nome de até 40 caracteres e um ponto dentro da área do mapa.'},422);
     const saved=record.testPoints??[];
     if(saved.length>=12)return json({error:'Limite de 12 pontos por bairro. Remova um ponto para guardar outro.'},422);
     if(saved.some(p=>nameKey(p.label)===nameKey(label)))return json({error:'Já há um ponto guardado com esse nome.'},409);
     record.testPoints=[...saved,{id:random(),label,lat:+d.point.lat.toFixed(6),lon:+d.point.lon.toFixed(6)}];
   }else if(d.action==='remove-test-point'){
     const saved=record.testPoints??[];
     if(!saved.some(p=>p.id===d.id))return json({error:'Ponto de teste não encontrado.'},404);
     record.testPoints=saved.filter(p=>p.id!==d.id);
   }else if(d.action==='draft'){
     const points=ChefeZones.clean(d.points),fee=d.fee;
     const label=cleanLabel(d.label??record.custom?.label??d.bairro);
     if(!label||label.length>60||labelTaken(label,areas,d.bairro))return json({error:'Use um nome distinto para este bairro.'},422);
     if(!points)return json({error:'Contorno inválido. Use de 3 a 80 pontos, sem cruzar linhas.'},422);
     if(!validFee(fee))return json({error:'Digite uma taxa válida.'},422);
     record.draft={points,fee,...(label!==d.bairro?{label}:{})};
   }else if(d.action==='activate'){
     if(!record.draft)return json({error:'Salve o rascunho primeiro.'},422);
     if(d.adjust===true){
       const adjustment=ChefeZones.adjustBoundary(record.draft.points,ChefeZones.neighborContours(areas,d.bairro));
       if(adjustment.error)return json({error:adjustment.error+' A área continua em rascunho.'},409);
       if(adjustment.changed){record.draft={...record.draft,points:adjustment.points};adjusted=true;}
     }
     const conflict=activeZones(areas).find(zone=>zone.bairro!==d.bairro&&ChefeZones.overlap(record.draft.points,zone.points));
     if(conflict)return json({error:'O contorno invade '+(conflict.label??conflict.bairro)+'. Ajuste a divisa antes de ativar.'},409);
     if(d.impactConfirmed!==true){
       const impacts=ChefeZones.publicationImpact(areas,activeZones(areas),baseFees,mappedRoads,d.bairro,record.draft);
       if(impacts.length)return json({error:'Revise as mudanças de taxa antes de publicar.',impacts},409);
     }
     if(JSON.stringify(record.active)!==JSON.stringify(record.draft)){
       if(record.active)record.previousActive=record.active;
       recordZoneEvent(record,record.active?'published-change':'published',d.bairro,record.active,record.draft);
     }
     record.active=record.draft;
     delete record.suspended;
   }else if(d.action==='restore'){
     const candidate=ChefeZones.restoration(record);
     if(!candidate||JSON.stringify(candidate)===JSON.stringify(record.draft))return json({error:'Não há uma versão publicada diferente para restaurar.'},422);
     if(labelTaken(candidate.label??d.bairro,areas,d.bairro))return json({error:'Outro bairro já usa esse nome. A versão atual foi mantida.'},409);
     record.draft=structuredClone(candidate);
   }else{
     if(record.active){
       record.previousActive=record.active;
       recordZoneEvent(record,'deactivated',d.bairro,record.active);
     }
     delete record.active;
   }
 }
 if(!await writeZones(revision,areas,protection,trash,boundaryPlans))return changedError();
 return json({revision:revision+1,areas,...(adjusted?{adjusted:true}:{}),...(created?{created,bairros:districtRegistry(areas)}:{})});
}

return zonesAdmin;
}
