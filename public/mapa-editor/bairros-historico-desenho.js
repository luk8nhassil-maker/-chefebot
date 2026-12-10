'use strict';
const DrawHistoryCache=(()=>{
 const prefix='chefe-bairros:draw-history:v1:',maxSteps=45,maxPoints=80;
 // Include the persisted neighborhood and the currently displayed geometry (which
 // can differ if a local draft was recovered). Do not use a global map revision:
 // unrelated edits would make this district's own undo history disappear.
 const version=(record,points)=>JSON.stringify([
   record?.removed===true,record?.suspended===true,record?.custom??null,
   record?.active??null,record?.draft??null,
   points?.map(p=>[p.lat,p.lon])??null
 ]);
 const validKey=(id,v)=>typeof id==='string'&&id.length>0&&id.length<=200&&typeof v==='string'&&v.length>0&&v.length<=40000;
 const cleanStack=stack=>{
   if(!Array.isArray(stack))return null;
   const cleaned=[];
   for(const frame of stack.slice(-maxSteps)){
     if(!Array.isArray(frame)||frame.length>maxPoints)return null;
     const next=[];
     for(const point of frame){
       if(!point||!Number.isFinite(point.lat)||Math.abs(point.lat)>90||
          !Number.isFinite(point.lon)||Math.abs(point.lon)>180)return null;
       next.push({lat:point.lat,lon:point.lon});
     }
     cleaned.push(next);
   }
   return cleaned;
 };
 function create(storage){
   const key=id=>prefix+encodeURIComponent(id);
   function read(id,v){
     try{
       if(!validKey(id,v))return null;
       const data=JSON.parse(storage.getItem(key(id)));
       if(!data||data.version!==v)return null;
       const history=cleanStack(data.history),future=cleanStack(data.future);
       return history&&future?{history,future}:null;
     }catch{return null;}
   }
   return {
     load:read,
     save(id,v,stacks){
       try{
         if(!validKey(id,v))return false;
         const history=cleanStack(stacks?.history),future=cleanStack(stacks?.future);
         if(!history||!future)return false;
         storage.setItem(key(id),JSON.stringify({version:v,history,future}));
         return true;
       }catch{return false;}
     },
     remove(id,v){
       try{
         if(!read(id,v))return false;
         storage.removeItem(key(id));
         return true;
       }catch{return false;}
     }
   };
 }
 return {create,version};
})();
