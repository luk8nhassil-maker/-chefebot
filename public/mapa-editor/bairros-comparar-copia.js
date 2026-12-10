'use strict';
const MapBackupCompare=(()=>{
 const own=(object,key)=>Object.hasOwn(object??{},key)?object[key]:undefined;
 const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?
   Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
 const same=(a,b)=>JSON.stringify(canonical(a??null))===JSON.stringify(canonical(b??null));
 const pointKey=p=>JSON.stringify([p.lat,p.lon]);
 // A polygon is unchanged if the same perimeter is saved starting at another vertex,
 // or if the vertices are traversed in reverse.
 function perimeter(points){
   if(!Array.isArray(points)||!points.length)return null;
   const keys=points.map(pointKey);
   if(keys.length>1&&keys[0]===keys.at(-1))keys.pop();
   let best;
   for(const order of [keys,[...keys].reverse()])for(let i=0;i<order.length;i++){
     const key=JSON.stringify([...order.slice(i),...order.slice(0,i)]);
     if(best===undefined||key<best)best=key;
   }
   return best??null;
 }
 function info(id,area,district){
   if(area?.removed||(!district&&!area?.custom&&!area?.draft&&!area?.active))return null;
   const side=(version,withBoundary=false)=>version?{
     name:version.label??area?.custom?.label??district?.label??id,
     fee:version.fee??district?.fee??null,
     ...(withBoundary?{hasBoundary:!!version.points?.length}:{})
   }:null;
   const active=side(area?.active,true),draft=side(area?.draft,true),registered=side(area?.custom??district);
   const selected=draft??active??registered;
   return {id,name:selected?.name??id,fee:selected?.fee??null,
     status:area?.suspended?'suspended':active?'active':draft?'draft':'unmapped',
     hasBoundary:!!(draft?.hasBoundary||active?.hasBoundary),active,draft,
     registered};
 }
 const boundaries=area=>({active:perimeter(area?.active?.points),draft:perimeter(area?.draft?.points)});
 const labels=side=>side&&[side.name,side.active?.name,side.draft?.name,side.registered?.name];
 const fees=side=>side&&[side.fee,side.active?.fee,side.draft?.fee,side.registered?.fee];
 const statuses=side=>side&&[side.status,!!side.active,!!side.draft];
 function diff(current={},snapshot={}){
   const index=rows=>new Map((rows??[]).map(row=>[row.name,row]));
   const existing=index(current.districts),target=index(snapshot.districts);
   const ids=new Set([...existing.keys(),...target.keys(),...Object.keys(current.areas??{}),...Object.keys(snapshot.areas??{})]);
   const changes=[],counts={added:0,removed:0,changed:0};
   for(const id of [...ids].sort()){
     const a=own(current.areas,id),b=own(snapshot.areas,id);
     const before=info(id,a,existing.get(id)),after=info(id,b,target.get(id));
     if(!before&&!after)continue;
     const from=before?boundaries(a):boundaries(null),to=after?boundaries(b):boundaries(null);
     const boundaryChanged=!same(from,to);
     const nameChanged=!same(labels(before),labels(after)),feeChanged=!same(fees(before),fees(after));
     const statusChanged=!same(statuses(before),statuses(after));
     if(!boundaryChanged&&!nameChanged&&!feeChanged&&!statusChanged)continue;
     const type=!before?'added':!after?'removed':'changed';
     counts[type]++;
     changes.push({id,type,before,after,boundaryChanged,nameChanged,feeChanged,statusChanged});
   }
   const currentPlans=current.boundaryPlans??{},targetPlans=snapshot.boundaryPlans??{};
   const planPoints=plan=>plan?plan.points??plan:null;
   const boundaryPlanChanges=[...new Set([...Object.keys(currentPlans),...Object.keys(targetPlans)])].sort().flatMap(id=>{
     const before=planPoints(own(currentPlans,id)),after=planPoints(own(targetPlans,id));
     return same(before,after)?[]:[{id,type:before===null?'added':after===null?'removed':'changed'}];
   });
   return {changes,counts,boundaryPlansChanged:boundaryPlanChanges.length>0,boundaryPlanChanges};
 }
 return {diff};
})();
