/* Pilot only: shortest mapped permitted roadway; no live traffic or legal navigation assurance. */
const meters=(p,q)=>Math.hypot((p[1]-q[1])*110900,(p[0]-q[0])*111195);
const maxSnap=65;
function project(p,a,b){
 const dy=b[0]-a[0],dx=(b[1]-a[1])*.9973;
 const t=Math.max(0,Math.min(1,((p[0]-a[0])*dy+(p[1]-a[1])*.9973*dx)/(dx*dx+dy*dy)));
 const q=[a[0]+t*dy,a[1]+t*(b[1]-a[1])];
 return {t,q,d:meters(p,q)};
}
class Queue{
 constructor(){this.data=[];}
 push(v){const a=this.data;let i=a.length;a.push(v);while(i>0){const p=(i-1)>>1;if(a[p][0]<=v[0])break;a[i]=a[p];i=p;}a[i]=v;}
 pop(){const a=this.data;if(!a.length)return;const h=a[0],v=a.pop();if(!a.length)return h;let i=0;while(2*i+1<a.length){let k=2*i+1;if(k+1<a.length&&a[k+1][0]<a[k][0])k++;if(a[k][0]>=v[0])break;a[i]=a[k];i=k;}a[i]=v;return h;}
}
export function makeRouter(graph){
 const {bbox,nodes,edges,rules}=graph, adj=nodes.map(()=>[]), rule=new Map();
 const neighbors=nodes.map(()=>new Set());
 const seg=edges.map(([a,b,w,dir])=>({a,b,w,dir,m:meters(nodes[a],nodes[b])}));
 seg.forEach(e=>{neighbors[e.a].add(e.b);neighbors[e.b].add(e.a);if(e.dir>=0)adj[e.a].push([e.b,e.w,e.m]);if(e.dir<=0)adj[e.b].push([e.a,e.w,e.m]);});
 for(const [v,f,t,only] of rules){const key=v+':'+f,list=rule.get(key)??[];list.push([t,only]);rule.set(key,list);}
 const ok=(v,f,t)=>!(rule.get(v+':'+f)??[]).some(([way,only])=>only?way!==t:way===t);
 const inside=p=>p.every(Number.isFinite)&&p[1]>=bbox[0]&&p[1]<=bbox[2]&&p[0]>=bbox[1]&&p[0]<=bbox[3];
 function near(p,radius,count){
   const picks=[],margin=radius/110900+.00004;
   for(let i=0;i<seg.length;i++){const e=seg[i],a=nodes[e.a],b=nodes[e.b];
     if(p[0]<Math.min(a[0],b[0])-margin||p[0]>Math.max(a[0],b[0])+margin||p[1]<Math.min(a[1],b[1])-margin||p[1]>Math.max(a[1],b[1])+margin)continue;
     const x=project(p,a,b);if(x.d<=radius)picks.push({...x,e,i});
   }
   picks.sort((a,b)=>a.d-b.d);
   const result=[];
   for(const p of picks){
     if(result.some(x=>x.e.w===p.e.w&&meters(x.q,p.q)<3))continue;
     result.push(p);if(result.length===count)break;
   }
   return result;
 }
 function solve(a,b){
   let best=null,answer=Infinity;
   if(a.i===b.i&&((b.t>=a.t&&a.e.dir>=0)||(b.t<=a.t&&a.e.dir<=0))){answer=Math.abs(b.t-a.t)*a.e.m;best=['same',a.q,b.q];}
   const queue=new Queue(), scores=new Map(), prev=new Map(), locations=new Map();
   const push=(node,way,dist,back)=>{const key=node+':'+way;if(dist>=(scores.get(key)??Infinity))return;
      scores.set(key,dist);prev.set(key,back);locations.set(key,node);queue.push([dist,node,way,key]);};
   if(a.e.dir>=0)push(a.e.b,a.e.w,(1-a.t)*a.e.m,null);
   if(a.e.dir<=0)push(a.e.a,a.e.w,a.t*a.e.m,null);
   if(a.t<.000001)push(a.e.a,-1,0,null);
   if(a.t>1-.000001)push(a.e.b,-1,0,null);
   while(true){
     const item=queue.pop();if(!item||item[0]>answer)break;
     const [cost,v,w,key]=item;if(cost!==scores.get(key))continue;
     if((v===b.e.a&&b.t<.000001)||(v===b.e.b&&b.t>1-.000001)){if(cost<answer){answer=cost;best=['node',key];}}
     if((v===b.e.a&&b.e.dir>=0||v===b.e.b&&b.e.dir<=0)&&ok(v,w,b.e.w)){
       const d=cost+(v===b.e.a?b.t:1-b.t)*b.e.m;
       if(d<answer){answer=d;best=['node',key];}
     }
     for(const [u,way,dist] of adj[v])if(ok(v,w,way))push(u,way,cost+dist,key);
   }
   if(!best)return null;
   const path=[{p:b.q}];
   if(best[0]!=='same'){let key=best[1];while(key){const id=locations.get(key);path.push({p:nodes[id],junction:neighbors[id].size>=3});key=prev.get(key);}}
   path.push({p:a.q});path.reverse();
   const clean=[];
   for(const entry of path){
     const last=clean.at(-1);
     if(last&&meters(last.p,entry.p)<.2){last.junction=last.junction||entry.junction;continue;}
     clean.push(entry);
   }
   return {kind:'local',km:Math.round(answer)/1000,shape:clean.map(({p:[lat,lon]})=>[lon,lat]),junctions:clean.flatMap((p,n)=>p.junction?[n]:[]),origin_offset:Math.round(a.d),destination_offset:Math.round(b.d)};
 }
 return (origin,dest,{suggestion=false}={})=>{
   const p=[origin?.lat,origin?.lon],q=[dest?.lat,dest?.lon];
   if(!inside(p)||!inside(q))return null;
   const [a]=near(p,maxSnap,1);if(!a)return null;
   for(const b of near(q,suggestion?160:maxSnap,12)){const route=solve(a,b);if(route)return route;}
   return null;
 };
}
