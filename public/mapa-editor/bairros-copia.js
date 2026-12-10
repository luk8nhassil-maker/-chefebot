'use strict';
const ZoneDraftCache=(()=>{
 const prefix='chefe-bairros:pending:v1:';
 const version=record=>JSON.stringify([record?.active??null,record?.draft??null]);
 function create(storage,writer){
   const key=bairro=>prefix+encodeURIComponent(bairro)+':'+writer;
   const valid=e=>e&&typeof e.bairro==='string'&&typeof e.base==='string'&&
     typeof e.label==='string'&&e.label.length<=60&&Number.isFinite(e.fee)&&
     Array.isArray(e.points)&&e.points.length<=80&&e.points.every(p=>p&&Number.isFinite(p.lat)&&Number.isFinite(p.lon));
   function list(bairro){
     try{
       const found=[];
       for(let i=0;i<storage.length;i++){
         const id=storage.key(i);
         if(!id?.startsWith(prefix))continue;
         let parsed;try{parsed=JSON.parse(storage.getItem(id));}catch{continue;}
         if(valid(parsed)&&(!bairro||parsed.bairro===bairro))found.push({...parsed,key:id});
       }
       return found.sort((a,b)=>b.stamp-a.stamp);
     }catch{return [];}
   }
   return {list,put(data){
     try{
       if(!valid(data))return null;
       const id=key(data.bairro),serialized=JSON.stringify({...data,stamp:Date.now()});
       storage.setItem(id,serialized);return id;
     }catch{return null;}
   },remove(id){try{if(id?.startsWith(prefix))storage.removeItem(id);}catch{}}};
 }
 return {create,version};
})();
