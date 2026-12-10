/* Port das regras aprovadas no piloto, com armazenamento e sessão injetados. */
import ChefeZones from './geo.mjs';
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
async function zonesAdmin(d){
 const state=await readZones();
 const {revision,areas,protection,trash,boundaryPlans,backups}=state;
 const configured=Boolean(protection);
 if(d.action==='list')return json({revision,areas,bairros:districtRegistry(areas),protectedDelete:configured,trash:trashRows(trash),boundaryPlans});
 if(d.action==='preview-publish-drafts'||d.action==='publish-drafts'){
   if(!Number.isInteger(d.revision)||d.revision!==revision)return changedError();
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
