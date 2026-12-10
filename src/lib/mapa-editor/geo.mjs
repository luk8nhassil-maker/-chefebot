/* Geometria compartilhada com public/mapa-editor/bairros-geometria.js. */
import polygonClipping from './polygon-clipping.cjs';
const ChefeZones=(()=>{
 const extent=p=>p&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&p.lat>=-4.30&&p.lat<=-4.15&&p.lon>=-44.55&&p.lon<=-44.36;
 const cross=(a,b,c)=>(b.lon-a.lon)*(c.lat-a.lat)-(b.lat-a.lat)*(c.lon-a.lon);
 const sign=n=>Math.abs(n)<1e-13?0:Math.sign(n);
 const distance=(p,a,b)=>{
   const x=111320*Math.cos(p.lat*Math.PI/180), y=111195;
   const ax=(a.lon-p.lon)*x, ay=(a.lat-p.lat)*y, dx=(b.lon-a.lon)*x,dy=(b.lat-a.lat)*y;
   const t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/(dx*dx+dy*dy||1)));
   return Math.hypot(ax+t*dx,ay+t*dy);
 };
 const edges=poly=>poly.map((p,i)=>[p,poly[(i+1)%poly.length]]);
 function inside(p,poly){
   let result=false;
   for(const [a,b] of edges(poly)){
     if((a.lat>p.lat)!==(b.lat>p.lat)&&p.lon<(b.lon-a.lon)*(p.lat-a.lat)/(b.lat-a.lat)+a.lon)result=!result;
   }
   return result;
 }
 const margin=(p,poly)=>Math.min(...edges(poly).map(([a,b])=>distance(p,a,b)));
 const crossed=(a,b,c,d)=>{
   const s=sign(cross(a,b,c)),t=sign(cross(a,b,d)),u=sign(cross(c,d,a)),v=sign(cross(c,d,b));
   return s*t<0&&u*v<0;
 };
 function contourIssue(points){
   const result=(kind,segments=[],markers=[])=>({kind,segments,markers});
   if(!Array.isArray(points)||points.length<3||points.length>80)return result('point-count');
   if(!points.every(extent))return result('outside',[],points.filter(p=>p&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&!extent(p)));
   const poly=points.map(p=>({lat:+p.lat.toFixed(6),lon:+p.lon.toFixed(6)})),side=edges(poly);
   const tooClose=side.filter(([a,b])=>distance(a,b,b)<2);
   if(tooClose.length)return result('short-edge',tooClose,tooClose.flat());
   for(let i=0;i<side.length;i++)for(let j=i+2;j<side.length;j++){
     if(i===0&&j===side.length-1)continue;
     const [a,b]=side[i],[c,d]=side[j];
     if(crossed(a,b,c,d)){
       const t=cross(c,d,a)/(cross(c,d,a)-cross(c,d,b));
       return result('crossed',[side[i],side[j]],[{lat:a.lat+(b.lat-a.lat)*t,lon:a.lon+(b.lon-a.lon)*t}]);
     }
     const pairs=[[a,c,d],[b,c,d],[c,a,b],[d,a,b]];
     const near=pairs.find(([p,q,r])=>distance(p,q,r)<.15);
     if(near)return result('crossed',[side[i],side[j]],[near[0]]);
   }
   const area=Math.abs(side.reduce((sum,[a,b])=>sum+cross(poly[0],a,b),0))*111195*111000/2;
   if(area<100)return result('small-area',side,[]);
   if(area>20_000_000)return result('large-area',side,[]);
   return null;
 }
 function clean(points){
   return contourIssue(points)?null:points.map(p=>({lat:+p.lat.toFixed(6),lon:+p.lon.toFixed(6)}));
 }
 function overlap(a,b){
   const strict=(p,poly)=>inside(p,poly)&&margin(p,poly)>.15;
   if(a.some(p=>strict(p,b))||b.some(p=>strict(p,a)))return true;
   for(const [p,q] of edges(a))for(const [r,s] of edges(b)){
     if(crossed(p,q,r,s))return true;
     const pa={lat:(p.lat+q.lat)/2,lon:(p.lon+q.lon)/2},pb={lat:(r.lat+s.lat)/2,lon:(r.lon+s.lon)/2};
     if(strict(pa,b)||strict(pb,a))return true;
     if(distance(pa,r,s)<.15&&distance(pb,p,q)<.15){
       // Edges may be shared by neighbors, but not enclose area on the same side.
       const dl=q.lat-p.lat,dn=q.lon-p.lon,len=Math.hypot(dl,dn);
       for(const n of [-.000006,.000006]){
         const spot={lat:pa.lat+n*dn/len,lon:pa.lon-n*dl/len};
         if(strict(spot,a)&&strict(spot,b))return true;
       }
     }
   }
   return false;
 }
 function identify(p,zones){
   if(!extent(p)||!Array.isArray(zones))return null;
   const accuracy=p.accuracy;
   const radius=Number.isFinite(accuracy)?Math.max(12,accuracy):12;
   let result=null,border=false;
   for(const {bairro,points} of zones){
     if(!Array.isArray(points)||points.length<3)continue;
     const within=inside(p,points), m=margin(p,points);
     if(m<=radius||(within&&Number.isFinite(accuracy)&&accuracy>35)){border=true;continue;}
     if(within){if(result)return {uncertain:true};result={bairro};}
   }
   return border?{uncertain:true}:result;
 }
 // Collapse only sub-2 m edges. Try both ends, keeping the smallest
 // valid result first and never accepting a repaired cut inside its neighbors.
 function collapseShortEdges(points,allowed=()=>true,rebuild=false){
   const queue=[points],seen=new Set();
   for(let k=0;k<queue.length&&k<96;k++){
     const ring=queue[k],key=ring.map(pointKey).join(';');
     if(seen.has(key))continue;
     seen.add(key);
     const issue=contourIssue(ring);
     if(!issue){const valid=clean(ring);if(allowed(valid))return valid;continue;}
     if(issue.kind!=='short-edge'||ring.length<=3)continue;
     const i=edges(ring).findIndex(([a,b])=>distance(a,b,b)<2);
     if(i<0)continue;
     const j=(i+1)%ring.length,prev=ring[(i+ring.length-1)%ring.length],next=ring[(j+1)%ring.length];
     const a=ring[i],b=ring[j];
     const options=[i,j].map(index=>({
       ring:ring.filter((_,i)=>i!==index),
       error:index===i?distance(a,prev,b):distance(b,a,next)
     }));
     if(rebuild){
       // The short edge can be wedged between two neighbors. Deleting
       // either end can make the new edge pass through one of them.
       const swap=replacement=>i<j
         ?[...ring.slice(0,i),...replacement,...ring.slice(j+1)]
         :[...replacement,...ring.slice(1,i)];
       const round=p=>({lat:+p.lat.toFixed(6),lon:+p.lon.toFixed(6)});
       const push=(replacement,error)=>options.push({ring:swap(replacement.map(round)),error:error+2});
       const u={lon:a.lon-prev.lon,lat:a.lat-prev.lat},v={lon:next.lon-b.lon,lat:next.lat-b.lat};
       const det=u.lon*v.lat-u.lat*v.lon;
       if(Math.abs(det)>1e-15){
         const t=((b.lon-a.lon)*v.lat-(b.lat-a.lat)*v.lon)/det;
         const tip={lon:a.lon+t*u.lon,lat:a.lat+t*u.lat};
         if(Math.max(meters(tip,a),meters(tip,b))<=5.8)push([tip],.01+Math.min(meters(tip,a),meters(tip,b)));
       }
       // Make a short bridge across the offending corner, without
       // changing either distant endpoint of the adjoining lines.
       const along=(p,q,d)=>{
         const t=d/meters(p,q);
         return {lat:p.lat+(q.lat-p.lat)*t,lon:p.lon+(q.lon-p.lon)*t};
       };
       for(const d of [2.35,3.2,4.3,5.25]){
         const left=meters(a,prev),right=meters(b,next);
         if(left>d+2.1&&right>d+2.1)push([along(a,prev,d),along(b,next,d)],d);
         if(left>d+2.1&&meters(along(a,prev,d),b)>=2.1)push([along(a,prev,d),b],d+.1);
         if(right>d+2.1&&meters(a,along(b,next,d))>=2.1)push([a,along(b,next,d)],d+.1);
       }
       // At a junction with three contours, try a local replacement on
       // either side. Full overlap and topology checks still apply.
       const mid={lat:(a.lat+b.lat)/2,lon:(a.lon+b.lon)/2};
       for(const d of [.28,.65,1.15,2,3.2])for(let k=0;k<12;k++){
         const angle=k*Math.PI/6;
         push([{lat:mid.lat+d*Math.sin(angle)/111195,lon:mid.lon+d*Math.cos(angle)/110900}],d+.2);
       }
     }
     for(const {ring:next} of options.sort((a,b)=>a.error-b.error)){
       // Test complete candidates immediately so one difficult corner
       // doesn't use the whole queue budget before other corners are reached.
       const fixed=clean(next);
       if(fixed&&allowed(fixed))return fixed;
       if(!fixed&&queue.length<96&&contourIssue(next)?.kind==='short-edge'&&
         edges(next).filter(([a,b])=>distance(a,b,b)<2).length<issue.segments.length)queue.push(next);
     }
   }
   return null;
 }
 function adjustBoundary(points,others,clipping=globalThis.polygonClipping,repair=false){
   const current=clean(points);
   if(!current)return {error:'Ajuste os pontos antes de concluir o contorno.',issue:contourIssue(points)};
   const neighbors=others.filter(z=>Array.isArray(z.points)&&z.points.length>=3);
   const conflicting=neighbors.filter(n=>overlap(current,n.points));
   if(!conflicting.length)return {points:current,changed:false};
   const conflictNames=zones=>[...new Set(zones.map(n=>n.label??n.bairro).filter(n=>typeof n==='string'&&n))];
   const fail=(error,kind,detail={},zones=conflicting)=>({error,issue:{
     kind,segments:[],markers:[],...detail,neighbors:conflictNames(zones),
     shapes:overlapHighlight(current,zones,clipping)
   }});
   if(!clipping)return fail('O ajuste da divisa não carregou. Recarregue antes de concluir.','unavailable');
   const encode=poly=>[poly.map(p=>[p.lon,p.lat])];
   try{
     const diff=clipping.difference(encode(current),...neighbors.map(n=>encode(n.points)));
     if(!diff.length)return fail('A área ficou toda dentro de outro bairro.','covered');
     if(diff.length!==1||diff[0].length!==1)return fail(diff.length!==1?'O recorte deixaria partes separadas.':'O recorte abriria um buraco.','split-or-hole');
     const raw=diff[0][0].slice(0,-1);
     const rounded=([lon,lat])=>({lon:+lon.toFixed(6),lat:+lat.toFixed(6)});
     const same=(a,b)=>a.lon===b.lon&&a.lat===b.lat;
     const dedupe=ring=>ring.filter((p,i)=>!same(p,ring[(i+ring.length-1)%ring.length]));
     let candidate=dedupe(raw.map(rounded));
     const intersects=poly=>neighbors.some(n=>overlap(poly,n.points));
     let fixed=clean(candidate);
     if(fixed&&intersects(fixed)){
       // A sloped boundary intersection can round onto the neighbor's side of
       // the 6-decimal GPS grid. Prefer the nearest grid point on our side.
       const invades=p=>neighbors.some(n=>inside(p,n.points)&&margin(p,n.points)>0.00001);
       const snapped=raw.map(pair=>{
         const initial=rounded(pair);
         if(!invades(initial))return initial;
         const [lon,lat]=pair;
         let best=initial,nearest=Infinity;
         for(let x=Math.floor(lon*1e6)-1;x<=Math.ceil(lon*1e6)+1;x++){
           for(let y=Math.floor(lat*1e6)-1;y<=Math.ceil(lat*1e6)+1;y++){
             const p={lon:x/1e6,lat:y/1e6};
             const delta=Math.hypot((p.lon-lon)*110900,(p.lat-lat)*111195);
             // Keep the correction below two grid ticks and inside the old
             // outline except for the necessary sub-meter quantization.
             if(delta>=nearest||delta>0.22||invades(p)||(!inside(p,current)&&margin(p,current)>0.15))continue;
             best=p;nearest=delta;
           }
         }
         return best;
       });
       candidate=dedupe(snapped);
       fixed=clean(candidate);
     }
     if(!fixed&&repair)fixed=collapseShortEdges(candidate,poly=>!intersects(poly),true);
     if(!fixed){
       const issue=contourIssue(candidate);
       return fail('O encaixe automático não formou um contorno válido.',issue?.kind??'invalid-cut',issue??{});
     }
     if(intersects(fixed)){
       const remaining=neighbors.filter(n=>overlap(fixed,n.points));
       return fail('O encaixe ainda invade a divisa vizinha.','residual-overlap',{},remaining);
     }
     return {points:fixed,changed:true};
   }catch{
     return fail('Não deu para ajustar essa divisa automaticamente.','clipping-error');
   }
 }
 function neighborContours(areas,own){
   return Object.entries(areas).flatMap(([bairro,record])=>{
     if(bairro===own)return [];
     const contours=[];
     if(record.active)contours.push({...record.active,bairro});
     if(record.draft&&JSON.stringify(record.draft)!==JSON.stringify(record.active))contours.push({...record.draft,bairro});
     return contours;
   });
 }
 function restoration(record){
   if(record.active&&JSON.stringify(record.active)!==JSON.stringify(record.draft))return record.active;
   return record.previousActive??record.active;
 }
 const aliases=new Map([['Ville','Residencial Ville'],['Jerumenha','Gerumenha'],['Barro Preto','Barro preto']]);
 const canonicalDistrict=name=>aliases.get(name)??name;
 function inferAddress(p,data,zones,known){
   const fromZone=identify(p,zones);
   if(fromZone?.uncertain)return {edge:true};
   const zone=fromZone?.bairro||'';
   if(!data?.ways)return zone?{district:zone,street:'',zone:true}:null;
   const scaleX=111320*Math.cos(p.lat*Math.PI/180),scaleY=111195;
   const candidates=new Map();
   for(const [name,district,points] of data.ways){
     let distance=Infinity;
     for(let i=1;i<points.length;i++){
       const [ax,ay]=[(points[i-1][0]-p.lon)*scaleX,(points[i-1][1]-p.lat)*scaleY];
       const [bx,by]=[(points[i][0]-p.lon)*scaleX,(points[i][1]-p.lat)*scaleY];
       const dx=bx-ax,dy=by-ay;
       const t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/(dx*dx+dy*dy||1)));
       distance=Math.min(distance,Math.hypot(ax+t*dx,ay+t*dy));
     }
     const prev=candidates.get(name);
     if(!prev||distance<prev.distance)candidates.set(name,{name,district,distance});
   }
   const ranked=[...candidates.values()].sort((a,b)=>a.distance-b.distance);
   const closest=ranked[0];
   if(!closest||closest.distance>30||p.accuracy>35)return zone?{district:zone,street:'',zone:true}:null;
   const radius=Math.max(9,Math.min(22,p.accuracy??9));
   const nearby=ranked.filter(x=>x.distance<=closest.distance+radius);
   const district=closest.district&&known(canonicalDistrict(closest.district))&&nearby.every(x=>x.district===closest.district)?closest.district:'';
   return {district:zone||district,street:nearby.length===1&&(!zone||!district||canonicalDistrict(district)===zone)?closest.name:'',zone:!!zone};
 }
 function sharedEdgeFee(p,activeBoundaries){
   if(Number.isFinite(p.accuracy)&&p.accuracy>35)return null;
   const radius=Math.max(12,p.accuracy??12), sx=111320*Math.cos(p.lat*Math.PI/180),sy=111195;
   const nearby=activeBoundaries.filter(z=>Array.isArray(z.points)&&z.points.length>=3&&
     (inside(p,z.points)||margin(p,z.points)<=radius));
   const fee=nearby[0]?.fee;
   if(nearby.length<2||!Number.isFinite(fee)||nearby.some(z=>z.fee!==fee))return null;
   const candidates=nearby.map(z=>{
     const ring=z.points.map(v=>({x:(v.lon-p.lon)*sx,y:(v.lat-p.lat)*sy}));
     const edges=ring.map((a,i)=>{
       const b=ring[(i+1)%ring.length],dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
       if(!len)return null;
       const x=dx/len,y=dy/len,t=-a.x*x-a.y*y;
       const k=Math.max(0,Math.min(len,t));
       return {x,y,t,len,gap:Math.hypot(a.x+k*x,a.y+k*y),u:a.x+t*x,v:a.y+t*y};
     });
     // Require one uninterrupted edge across the whole GPS uncertainty area.
     // Junctions, outer edges and gaps remain a manual choice without an estimate.
     const touching=edges.filter(e=>e&&e.gap<=radius);
     if(touching.length!==1)return null;
     const [e]=touching;
     if(e.t<radius||e.len-e.t<radius)return null;
     const side=offset=>inside({lat:p.lat+(e.v+e.x*offset)/sy,lon:p.lon+(e.u-e.y*offset)/sx},z.points);
     const left=side(1),right=side(-1);
     return left===right?null:{...e,side:left?1:-1,bairro:z.bairro};
   }).filter(Boolean);
   // Only show a shared rate if two distinct mapped polygons cover opposite
   // sides of the same mapped edge. Do not round a near miss into a match.
   return candidates.some((a,i)=>candidates.slice(i+1).some(b=>{
     const dot=a.x*b.x+a.y*b.y;
     return a.bairro!==b.bairro&&Math.abs(a.x*b.y-a.y*b.x)<1e-9&&
       Math.hypot(a.u-b.u,a.v-b.v)<1e-6&&a.side!==b.side*Math.sign(dot);
   }))?fee:null;
 }
 function rateAt(p,data,stable,zones){
     const rates=new Map(stable.map(d=>[d.name,{label:d.label??d.name,fee:d.fee}]));
     for(const z of zones)rates.set(z.bairro,{label:z.label??z.bairro,fee:z.fee});
     const found=inferAddress(p,data,zones,name=>rates.has(name));
     if(found?.edge){
       const fee=sharedEdgeFee(p,zones);
       return {kind:'edge',...(Number.isFinite(fee)?{fee}:{})};
     }
     const district=canonicalDistrict(found?.district),rate=rates.get(district);
     return rate&&Number.isFinite(rate.fee)?{kind:'rate',bairro:district,...rate,source:found.zone?'area':'street'}:{kind:'unknown'};
 }
 function compareRates(p,data,{areas,districts,bairro,draft}){
   const live=Object.entries(areas).flatMap(([name,rec])=>rec.active?[{bairro:name,...rec.active}]:[]);
   const stable=districts.filter(d=>!areas[d.name]?.custom&&!areas[d.name]?.suspended);
   const today=rateAt(p,data,stable,live);
   if(!draft)return {today,preview:{kind:'no-draft'}};
   const adjustment=adjustBoundary(draft.points,neighborContours(areas,bairro));
   if(adjustment.error)return {today,preview:{kind:'blocked'},note:adjustment.error};
   return {today,preview:rateAt(p,data,stable,[...live.filter(z=>z.bairro!==bairro),{...draft,bairro,points:adjustment.points}]),
     ...(adjustment.changed?{note:'A prévia usa a divisa encaixada.'}:{})};
 }
 function measureCoverage(data,zones){
   const gaps=[];
   if(!Array.isArray(data?.ways))return gaps;
   for(const [, ,line] of data.ways){
     if(!Array.isArray(line)||line.length<2)continue;
     let run=[];
     const flush=()=>{if(run.length>1)gaps.push(run);run=[];};
     for(let i=1;i<line.length;i++){
       const [lon1,lat1]=line[i-1],[lon2,lat2]=line[i];
       const a={lat:lat1,lon:lon1},b={lat:lat2,lon:lon2};
       if(!extent(a)||!extent(b)){flush();continue;}
       const length=Math.hypot((lon2-lon1)*110900,(lat2-lat1)*111195);
       const steps=Math.max(1,Math.ceil(length/10));
       for(let j=0;j<steps;j++){
         const pointAt=t=>({lat:lat1+(lat2-lat1)*t,lon:lon1+(lon2-lon1)*t});
         const from=pointAt(j/steps),to=pointAt((j+1)/steps);
         const uncovered=[from,pointAt((j+.5)/steps),to].every(p=>!identify(p,zones));
         if(uncovered){if(!run.length)run.push(from);run.push(to);}else flush();
       }
     }
     flush();
   }
   return gaps;
 }
 function searchMap(query,districts,roads){
   const key=value=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
     .replace(/[^a-z0-9]+/g,' ').trim().replace(/^r (?=.)/,'rua ');
   const q=key(query);
   if(q.length<2)return [];
   const words=q.split(' '),match=(title,extra='')=>{
     const a=key(title),b=key(extra),base=(a+' '+b).trim();
     if(a===q)return 0;
     if(a.startsWith(q))return 1;
     if(words.every(x=>base.includes(x)))return 2;
     return Infinity;
   };
   const byName=new Map(districts.map(d=>[d.name,d]));
   const items=[];
   for(const d of districts){
     const score=match(d.label,d.name);
     if(Number.isFinite(score))items.push({kind:'bairro',...d,score});
   }
   const grouped=new Map();
   for(const [name,rawDistrict,line] of roads?.ways??[]){
     const district=canonicalDistrict(rawDistrict),area=byName.get(district);
     const extra=area?.label??(!rawDistrict?'':district);
     const score=match(name,extra);
     if(!Number.isFinite(score)||!Array.isArray(line))continue;
     const path=line.map(([lon,lat])=>({lat,lon})).filter(extent);
     if(path.length<2)continue;
     const id=key(name)+':'+key(district);
     if(!grouped.has(id))grouped.set(id,{kind:'rua',label:name,area:extra,paths:[],score});
     grouped.get(id).paths.push(path);
   }
   items.push(...grouped.values());
   return items.sort((a,b)=>a.score-b.score||Number(a.kind==='rua')-Number(b.kind==='rua')||a.label.localeCompare(b.label,'pt-BR')).slice(0,20);
 }
 function overlapHighlight(points,neighbors,clipping=globalThis.polygonClipping){
   const contour=clean(points);
   if(!contour||!clipping)return [];
   const bounds=poly=>[Math.min(...poly.map(p=>p.lon)),Math.max(...poly.map(p=>p.lon)),Math.min(...poly.map(p=>p.lat)),Math.max(...poly.map(p=>p.lat))];
   const [left,right,bottom,top]=bounds(contour);
   const eligible=neighbors.filter(n=>{
     if(!Array.isArray(n.points)||n.points.length<3)return false;
     const [l,r,b,t]=bounds(n.points);
     return left<r&&l<right&&bottom<t&&b<top;
   });
   if(!eligible.length)return [];
   const encode=poly=>[poly.map(p=>[p.lon,p.lat])];
   const area=ring=>{
     const [x0,y0]=ring[0];
     return Math.abs(ring.slice(1).reduce((sum,[x,y],i)=>sum+(ring[i][0]-x0)*(y-y0)-(ring[i][1]-y0)*(x-x0),0))*110900*111195/2;
   };
   try{
     // Union avoids double tint where two neighboring drafts overlap each other.
     const combined=clipping.union(...eligible.map(n=>encode(n.points)));
     return clipping.intersection(encode(contour),combined)
       .filter(poly=>poly.length&&area(poly[0])-poly.slice(1).reduce((sum,ring)=>sum+area(ring),0)>.5)
       .map(poly=>poly.map(ring=>ring.slice(0,-1).map(([lon,lat])=>({lon,lat}))));
   }catch{return [];}
 }
 const pointKey=p=>p.lat.toFixed(6)+','+p.lon.toFixed(6);
 const meters=(a,b)=>Math.hypot((a.lon-b.lon)*110900,(a.lat-b.lat)*111195);
 function nearestBoundary(p,neighbors,maxMeters=6){
   if(!extent(p)||!(maxMeters>0))return null;
   const sx=111320*Math.cos(p.lat*Math.PI/180),sy=111195;
   let best=null;
   for(const neighbor of neighbors){
     const ring=neighbor.points;
     if(!Array.isArray(ring)||ring.length<3)continue;
     for(let i=0;i<ring.length;i++){
       const a=ring[i],b=ring[(i+1)%ring.length];
       const ax=(a.lon-p.lon)*sx,ay=(a.lat-p.lat)*sy,dx=(b.lon-a.lon)*sx,dy=(b.lat-a.lat)*sy;
       if(!dx&&!dy)continue;
       const t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/(dx*dx+dy*dy)));
       const gap=Math.hypot(ax+t*dx,ay+t*dy);
       if(gap>maxMeters||(best&&gap>=best.distance-.0001))continue;
       best={point:{lat:a.lat+(b.lat-a.lat)*t,lon:a.lon+(b.lon-a.lon)*t},distance:gap,ring,i,t,edge:[a,b]};
     }
   }
   return best;
 }
 function followNearbyBoundary(points,neighbors,manual=new Set()){
   const original=clean(points);
   if(!original)return null;
   const near=original.map(p=>manual.has(pointKey(p))?null:nearestBoundary(p,neighbors,.25));
   const path=(from,to)=>{
     if(from.i===to.i&&from.t<=to.t)return [];
     const line=[];
     for(let i=(from.i+1)%from.ring.length;i!==to.i;i=(i+1)%from.ring.length)line.push(from.ring[i]);
     line.push(from.ring[to.i]);
     return line;
   };
   const fitted=[];
   for(let i=0;i<original.length;i++){
     const j=(i+1)%original.length,a=original[i],b=original[j],from=near[i],to=near[j];
     fitted.push(a);
     if(!from||!to||from.ring!==to.ring)continue;
     const valid=[];
     for(const raw of [path(from,to),path(to,from).reverse()]){
       const arc=raw.filter(p=>meters(p,a)>=2&&meters(p,b)>=2);
       if(arc.length>6||arc.some(p=>distance(p,a,b)>6))continue;
       const sequence=[a,...arc,b];
       let length=0;
       for(let k=1;k<sequence.length;k++)length+=meters(sequence[k-1],sequence[k]);
       if(length<=meters(a,b)*1.25+1)valid.push({arc,length});
     }
     if(valid.length)fitted.push(...valid.sort((x,y)=>x.length-y.length)[0].arc);
   }
   return clean(fitted)??original;
 }
 // Explicit one-click repair for the selected draft. Fill only narrow,
 // unambiguous shared seams; leave the anchor contours intact.
 function autoFitContour(points,anchors,neighbors,manual=new Set()){
   const limit=6,original=clean(points)??(contourIssue(points)?.kind==='short-edge'
     ?collapseShortEdges(points.map(p=>({lat:+p.lat.toFixed(6),lon:+p.lon.toFixed(6)}))):null);
   if(!original)return {error:'Ajuste os cantos marcados.',issue:contourIssue(points)};
   const hits=original.map(p=>{
     if(manual.has(pointKey(p)))return null;
     const choices=anchors.map(anchor=>nearestBoundary(p,[anchor],limit)).filter(Boolean).sort((a,b)=>a.distance-b.distance);
     return choices[0]&&!choices.slice(1).some(other=>meters(other.point,choices[0].point)>.3)?choices[0]:null;
   });
   const moved=new Set();
   for(let i=0;i<original.length;i++){
     const j=(i+1)%original.length,a=hits[i],b=hits[j],from=original[i],to=original[j];
     if(!a||!b||a.ring!==b.ring||meters(a.point,b.point)<2)continue;
     const steps=Math.max(5,Math.ceil(meters(from,to)/limit));
     // Distance to a boundary is 1-Lipschitz. Dense samples also reject
     // straight chords across a missing/bent part of the neighboring edge.
     if(Array.from({length:steps-1},(_,k)=>(k+1)/steps).every(t=>
       margin({lat:from.lat+(to.lat-from.lat)*t,lon:from.lon+(to.lon-from.lon)*t},a.ring)<=limit)){
       moved.add(i);moved.add(j);
     }
   }
   const snapped=clean(original.map((p,i)=>{
     if(!moved.has(i))return p;
     const {point,edge}=hits[i];
     return edge.find(v=>meters(v,point)<.25)??point;
   }));
   const keep=new Set(snapped?.filter((_,i)=>!moved.has(i)).map(pointKey)??[]);
   const fitted=snapped?followNearbyBoundary(snapped,anchors,keep):original;
   let adjustment=adjustBoundary(fitted,neighbors,globalThis.polygonClipping,true);
   if(adjustment.error){
     // Fitting several near edges at a busy junction can introduce a
     // collision that wasn't there. Retry only on the unchanged contour.
     if(JSON.stringify(fitted)===JSON.stringify(original))return adjustment;
     const retry=adjustBoundary(original,neighbors,globalThis.polygonClipping,true);
     if(retry.error||!retry.changed)return adjustment;
     adjustment=retry;
   }
   const within=(a,b)=>edges(a).every(([p,q])=>{
     const steps=Math.max(1,Math.ceil(meters(p,q)/limit));
     for(let i=0;i<steps;i++){
       const t=i/steps, sample={lat:p.lat+(q.lat-p.lat)*t,lon:p.lon+(q.lon-p.lon)*t};
       if(margin(sample,b)>limit+.25)return false;
     }
     return true;
   });
   if(!within(original,adjustment.points)||!within(adjustment.points,original))return {
     error:'O ajuste mudaria mais de 6 m da divisa. Nenhum ponto foi alterado.',
     issue:{kind:'wide-change',segments:[],markers:[]}
   };
   return {points:adjustment.points,changed:adjustment.changed||JSON.stringify(adjustment.points.map(pointKey))!==JSON.stringify(points.map(pointKey))};
 }
 // At startup use a distance on the ground, independent of the zoom.
 function fitNearbyDrafts(areas,skip=[]){
   const result=new Map(), blocked=new Set(skip);
   const entries=Object.entries(areas).filter(([,r])=>!r.removed).sort(([a],[b])=>a<b?-1:a>b?1:0);
   for(let k=0;k<entries.length;k++){
     const [name,r]=entries[k], original=clean(r.draft?.points);
     if(!original||blocked.has(name)||r.autoFitDone||JSON.stringify(r.active?.points)===JSON.stringify(r.draft.points))continue;
     // Published geometry is authoritative. Between unpublished drafts the
     // stable ordering leaves one anchor in place instead of moving both.
     const anchors=entries.flatMap(([,other],i)=>i===k?[]:other.active?[other.active]:i<k&&other.draft?[result.get(entries[i][0])??other.draft]:[]);
     const neighbors=entries.flatMap(([id,other])=>id===name?[]:[other.active,result.get(id)??other.draft].filter(Boolean));
     const hits=original.map(p=>nearestBoundary(p,anchors));
     const move=new Set();
     for(let i=0;i<original.length;i++){
       const j=(i+1)%original.length,a=hits[i],b=hits[j];
       if(!a||!b||a.ring!==b.ring)continue;
       const from=original[i],to=original[j];
       const covered=[.2,.4,.6,.8].every(t=>margin({lat:from.lat+(to.lat-from.lat)*t,lon:from.lon+(to.lon-from.lon)*t},a.ring)<=6);
       if(covered){move.add(i);move.add(j);}
     }
     if(![...move].some(i=>hits[i].distance>.15))continue;
     const snapped=clean(original.map((p,i)=>{
       if(!move.has(i))return p;
       const {point,edge}=hits[i];
       return edge.find(v=>meters(v,point)<.2)??point;
     }));
     if(!snapped)continue;
     const keep=new Set(snapped.filter((_,i)=>!move.has(i)).map(pointKey));
     const fitted=followNearbyBoundary(snapped,anchors,keep);
     if(!fitted||neighbors.some(n=>overlap(fitted,n.points))||JSON.stringify(fitted)===JSON.stringify(original))continue;
     result.set(name,{...r.draft,points:fitted});
   }
   return result;
 }
 function cleanSharedLine(raw){
   if(!Array.isArray(raw)||raw.length<2||raw.length>30||!raw.every(extent))return null;
   const line=raw.map(p=>({lat:+p.lat.toFixed(6),lon:+p.lon.toFixed(6)}));
   for(let i=1;i<line.length;i++){
     const a=line[i-1],b=line[i];
     if(meters(a,b)<2)return null;
     for(let j=1;j<i-1;j++){
       const c=line[j-1],d=line[j];
       if(crossed(a,b,c,d)||Math.min(distance(a,c,d),distance(b,c,d),distance(c,a,b),distance(d,a,b))<.15)return null;
     }
   }
   return line;
 }
 function sharedPreview(areas,anchors,line){
   if(anchors?.length!==2||!cleanSharedLine(line)||anchors[0].name===anchors[1].name)return null;
   const result=[];
   for(const anchor of anchors){
     const record=areas[anchor.name], current=(record?.active??record?.draft)?.points;
     if(!current||!anchor.points.every((p,i)=>pointKey(p)===pointKey(current[anchor.start+i]??{lat:0,lon:0})))return null;
     const middle=anchor.reverse?[...line].reverse():line;
     const points=clean([...current.slice(0,anchor.start),...middle,...current.slice(anchor.start+anchor.points.length)]);
     if(!points)return null;
     result.push({name:anchor.name,points});
   }
   if(overlap(result[0].points,result[1].points))return null;
   const other=Object.entries(areas).flatMap(([name,record])=>result.some(r=>r.name===name)?[]:record.active?[record.active.points]:[]);
   return result.some(r=>other.some(line=>overlap(r.points,line)))?null:result;
 }
 const pendingDrafts=areas=>Object.entries(areas)
   .filter(([,r])=>r.draft&&!r.removed&&(r.suspended||JSON.stringify(r.draft)!==JSON.stringify(r.active)))
   .map(([bairro])=>bairro);
 function publicationImpact(areas,activeZones,base,data,bairro,draft){
   const replacement=[...activeZones.filter(z=>z.bairro!==bairro),{...draft,bairro}];
   return publicationImpactBetween(areas,activeZones,replacement,base,data,[bairro]);
 }
 function publicationImpactBetween(areas,activeZones,replacement,base,data,published=[]){
   const stable=base.filter(row=>!areas[row.name]?.removed&&!areas[row.name]?.suspended);
   const candidateStable=base.filter(row=>published.includes(row.name)||(!areas[row.name]?.removed&&!areas[row.name]?.suspended));
   const changes=[];
   for(const [district,row] of Object.entries(areas)){
     for(const p of row.testPoints??[]){
       const before=rateAt(p,data,stable,activeZones),after=rateAt(p,data,candidateStable,replacement);
       const amount=x=>Number.isFinite(x.fee)?x.fee:null;
       if(amount(before)===amount(after))continue;
       changes.push({label:p.label,district:row.draft?.label??row.active?.label??row.custom?.label??district,before,after});
     }
   }
   return changes;
 }
 return {clean,contourIssue,overlap,identify,inside,margin,adjustBoundary,neighborContours,restoration,canonicalDistrict,inferAddress,compareRates,measureCoverage,searchMap,overlapHighlight,nearestBoundary,followNearbyBoundary,autoFitContour,fitNearbyDrafts,sharedPreview,cleanSharedLine,pendingDrafts,publicationImpact,publicationImpactBetween,sharedEdgeFee,pointKey,meters};
})();

export default ChefeZones;
