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
 function adjustBoundary(points,others,clipping=polygonClipping,repair=false){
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
 function overlapHighlight(points,neighbors,clipping=polygonClipping){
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
 function followNearbyBoundary(points,neighbors,manual=new Set(),maxArc=6){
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
       if(arc.length>6||arc.some(p=>distance(p,a,b)>maxArc))continue;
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
 function repairCloselySpacedCorners(points,neighbors=[]){
   const valid=clean(points);
   if(valid)return {points:valid,changed:false};
   const issue=contourIssue(points);
   if(issue?.kind!=='short-edge')return {error:'Ajuste os cantos marcados.',issue};
   const normalized=points.map(p=>({lat:+p.lat.toFixed(6),lon:+p.lon.toFixed(6)}));
   // Prefer a repair that avoids all neighbors. A close-corner draft may
   // still be saved for manual review; activation validates the overlap.
   const fixed=collapseShortEdges(normalized,ring=>!neighbors.some(n=>overlap(ring,n.points)),true)
     ??collapseShortEdges(normalized,()=>true,true);
   return fixed?{points:fixed,changed:true}:{error:'Não consegui corrigir os dois cantos juntos. Arraste um dos pontos em vermelho.',issue};
 }
 function autoFitContour(points,anchors,neighbors,manual=new Set(),limit=6){
   const repair=repairCloselySpacedCorners(points,neighbors);
   if(repair.error)return repair;
   const original=repair.points;
   const onlyCorners=extra=>repair.changed?{...repair,onlyCorners:true,pendingIssue:extra.issue}:extra;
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
   const fitted=snapped?followNearbyBoundary(snapped,anchors,keep,limit):original;
   let adjustment=adjustBoundary(fitted,neighbors,polygonClipping,true);
   if(adjustment.error){
     // Fitting several near edges at a busy junction can introduce a
     // collision that wasn't there. Retry only on the unchanged contour.
     if(JSON.stringify(fitted)===JSON.stringify(original))return onlyCorners(adjustment);
     const retry=adjustBoundary(original,neighbors,polygonClipping,true);
     if(retry.error||!retry.changed)return onlyCorners(adjustment);
     adjustment=retry;
   }
   const within=(a,b)=>edges(a).every(([p,q])=>{
     const steps=Math.max(1,Math.ceil(meters(p,q)));
     for(let i=0;i<steps;i++){
       const t=i/steps, sample={lat:p.lat+(q.lat-p.lat)*t,lon:p.lon+(q.lon-p.lon)*t};
       if(margin(sample,b)>limit)return false;
     }
     return true;
   });
   if(!within(original,adjustment.points)||!within(adjustment.points,original))return onlyCorners({
     error:'O ajuste mudaria mais de '+limit+' m da divisa. Nenhum ponto foi alterado.',
     issue:{kind:'wide-change',segments:[],markers:[]}
   });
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
 // Match straight or nearly parallel shared spans, including partial edges.
 // Contested junctions and spans with a third neighbor stay untouched.
 function previewSharedGaps(areas,maxGap=6,target,scanOnly=false,focused=false){
   const rows=Object.entries(areas).filter(([,r])=>!r.removed&&!r.suspended)
     .map(([name,r])=>({name,points:clean((r.draft??r.active)?.points)})).filter(r=>r.points);
   const box=points=>({top:Math.max(...points.map(p=>p.lat)),bottom:Math.min(...points.map(p=>p.lat)),left:Math.min(...points.map(p=>p.lon)),right:Math.max(...points.map(p=>p.lon))});
   const nearBoxes=(a,b,d)=>a.left<=b.right+d&&b.left<=a.right+d&&a.bottom<=b.top+d&&b.bottom<=a.top+d;
   const rings=rows.map(r=>r.points), boxes=rings.map(box);
   const winding=rings.map(p=>Math.sign(edges(p).reduce((n,[a,b])=>n+cross(p[0],a,b),0)));
   const matches=[],found=new Map(),close=1.01*maxGap/110900;
   const mid=(a,b)=>({lat:+((a.lat+b.lat)/2).toFixed(6),lon:+((a.lon+b.lon)/2).toFixed(6)});
   const allShared=[];
   const mix=(a,b,t)=>({lat:a.lat+(b.lat-a.lat)*t,lon:a.lon+(b.lon-a.lon)*t});
   const vec=(a,b)=>[(b.lon-a.lon)*110900,(b.lat-a.lat)*111195];
   const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
   const clamp=t=>Math.max(0,Math.min(1,t));
   const span=(a,b,c,d)=>{
     const u=vec(a,b),v=vec(c,d),lu=Math.hypot(...u),lv=Math.hypot(...v);
     if(!lu||!lv||dot(u,v)/(lu*lv)<(focused?.94:.985))return null;
     const aT=dot(vec(a,c),u)/(lu*lu),bT=dot(vec(a,d),u)/(lu*lu);
     const start=Math.max(0,aT),end=Math.min(1,bT);
     if((end-start)*lu<(focused?5:12))return null;
     const left=mix(a,b,start),right=mix(a,b,end);
     const s=clamp(dot(vec(c,left),v)/(lv*lv)),t=clamp(dot(vec(c,right),v)/(lv*lv));
     const leftB=mix(c,d,s),rightB=mix(c,d,t);
     const gap=Math.max(meters(left,leftB),meters(right,rightB));
     if(gap<.16||gap>maxGap||(end-start)*lu<gap*(focused?1:2)||t<=s)return null;
     const line=[mid(left,leftB),mid(right,rightB)];
     if(!line.every(extent)||meters(...line)<2)return null;
     return {line,strip:scanOnly?[left,right,rightB,leftB]:null,a0:start*lu>=2.25,a1:(1-end)*lu>=2.25,b0:s*lv>=2.25,b1:(1-t)*lv>=2.25};
   };
   const replace=(ring,a,b,line,keepA,keepB)=>{
     const ia=ring.findIndex(p=>pointKey(p)===pointKey(a)),ib=ring.findIndex(p=>pointKey(p)===pointKey(b));
     if(ia<0||ib!==(ia+1)%ring.length)return null;
     return ring.flatMap((p,k)=>k===ia?[...(keepA?[p]:[]),...line]:k===ib&&!keepB?[]:[p]);
   };
   for(let i=0;i<rings.length;i++)for(let j=i+1;j<rings.length;j++){
     if(!nearBoxes(boxes[i],boxes[j],close))continue;
     for(let a=0;a<rings[i].length;a++)for(let b=0;b<rings[j].length;b++){
       const aa=(a+1)%rings[i].length,bb=(b+1)%rings[j].length;
       const A=rings[i][a],B=rings[i][aa],C=rings[j][b],D=rings[j][bb];
       const reverse=winding[i]===winding[j],c=reverse?D:C,d=reverse?C:D;
       if(pointKey(A)===pointKey(c)&&pointKey(B)===pointKey(d)){
         allShared.push({names:[rows[i].name,rows[j].name],line:[A,B]});
         continue;
       }
       if(target&&!target(rows[i].name,a,rows[j].name,b))continue;
       const part=span(A,B,c,d);
       if(!part)continue;
       const keys=[i+':'+a,i+':'+aa,j+':'+b,j+':'+bb];
       for(const key of keys)found.set(key,(found.get(key)??0)+1);
       matches.push({i,j,A,B,C,D,reverse,keys,...part});
     }
   }
   if(scanOnly){
     // Nearby edges can enclose an already assigned strip, especially after one
     // side has more vertices. Report only the genuinely uncovered footprint.
     const pack=ring=>[ring.map(p=>[p.lon,p.lat])];
     const covered=rings.map(pack);
     const ringArea=ring=>{
       const [x,y]=ring[0];
       return Math.abs(ring.slice(1).reduce((sum,[u,v],i)=>{
         const [a,b]=ring[i];return sum+(a-x)*(v-y)-(u-x)*(b-y);
       },0))*110900*111195/2;
     };
     return {remaining:matches.flatMap(m=>{
       const pair=[[m.i,m.A],[m.j,m.C]].map(([k,p])=>({name:rows[k].name,index:rings[k].findIndex(q=>pointKey(p)===pointKey(q))}));
       const base={line:m.line,names:pair.map(r=>r.name),pair};
       try{
         const bounds=box(m.strip),near=covered.filter((_,k)=>nearBoxes(bounds,boxes[k],0));
         const open=polygonClipping.difference(pack(m.strip),...near);
         return open.filter(([outer,...holes])=>ringArea(outer)-holes.reduce((sum,h)=>sum+ringArea(h),0)>.05)
           .map(([outer])=>({...base,ring:outer.slice(0,-1).map(([lon,lat])=>({lon,lat}))}));
       }catch{return [base];}
     })};
   }
   const changes=new Set(),lines=[...allShared];let skipped=0;
   for(const {i,j,A,B,C,D,reverse,keys,line,a0,a1,b0,b1} of matches){
     if(keys.some(k=>found.get(k)>1)){skipped++;continue;}
     const first=replace(rings[i],A,B,line,a0,a1);
     const second=reverse?replace(rings[j],C,D,[line[1],line[0]],b1,b0):replace(rings[j],C,D,line,b0,b1);
     const x=clean(first),y=clean(second);
     if(!x||!y||overlap(x,y)||rings.some((z,k)=>k!==i&&k!==j&&
       (nearBoxes(box(x),boxes[k],0)&&overlap(x,z)||nearBoxes(box(y),boxes[k],0)&&overlap(y,z)))){skipped++;continue;}
     // Don't unstick another already shared edge at a junction.
     if(allShared.some(l=>[rows[i].name,rows[j].name].some(name=>l.names.includes(name))&&l.line.some(p=>
       ([...(a0?[]:[A]),...(a1?[]:[B]),...(b0?[]:[reverse?D:C]),...(b1?[]:[reverse?C:D])]).some(q=>pointKey(p)===pointKey(q)&&!line.some(v=>pointKey(v)===pointKey(q)))))){skipped++;continue;}
     rings[i]=x;rings[j]=y;boxes[i]=box(x);boxes[j]=box(y);changes.add(i);changes.add(j);
     lines.push({names:[rows[i].name,rows[j].name],line});
   }
   return {lines,remaining:matches.map(m=>({line:m.line,names:[rows[m.i].name,rows[m.j].name]})),joined:lines.length-allShared.length,already:allShared.length,skipped,changes:[...changes].map(i=>({name:rows[i].name,points:rings[i]}))};
 }
 // Find uncovered road points between two facing neighborhood boundaries.
 // Candidates without a safe splice stay visible for review.
 function roadGapCandidates(areas,data,max=120){
   const rows=Object.entries(areas).filter(([,r])=>!r.removed&&!r.suspended)
     .map(([name,r])=>({name,points:clean((r.draft??r.active)?.points)})).filter(r=>r.points);
   const out=new Map(),box=(points)=>[Math.min(...points.map(p=>p.lat)),Math.min(...points.map(p=>p.lon)),Math.max(...points.map(p=>p.lat)),Math.max(...points.map(p=>p.lon))];
   const bounds=rows.map(r=>box(r.points)),pad=max/110800;
   for(const [street,,coordinates] of data?.ways??[]){
     if(!street||coordinates.length<2)continue;
     for(let i=1;i<coordinates.length;i++){
       const [ax,ay]=coordinates[i-1],[bx,by]=coordinates[i],a={lat:ay,lon:ax},b={lat:by,lon:bx};
       const steps=Math.max(1,Math.ceil(meters(a,b)/8));
       for(let k=0;k<=steps;k++){
         const t=k/steps,p={lat:ay+(by-ay)*t,lon:ax+(bx-ax)*t};
         const nearby=rows.filter((r,j)=>{const [lo,x,hi,y]=bounds[j];return p.lat>=lo-pad&&p.lat<=hi+pad&&p.lon>=x-pad&&p.lon<=y+pad;});
         if(nearby.some(r=>inside(p,r.points)||margin(p,r.points)<.3))continue;
         const hits=nearby.map(r=>({name:r.name,hit:nearestBoundary(p,[r],max)})).filter(r=>r.hit)
           .sort((a,b)=>a.hit.distance-b.hit.distance);
         const [u,v]=hits;
         if(!v||u.hit.distance+v.hit.distance>max)continue;
         const d=(q)=>[(q.lon-p.lon)*110900,(q.lat-p.lat)*111195];
         const A=d(u.hit.point),B=d(v.hit.point);
         if(A[0]*B[0]+A[1]*B[1]>-.75*Math.hypot(...A)*Math.hypot(...B))continue;
         const pair=[u,v].sort((a,b)=>a.name<b.name?-1:1),key=pair.map(r=>r.name+':'+r.hit.i).join('|');
         const width=meters(u.hit.point,v.hit.point);
         if(!out.has(key)||out.get(key).width<width)out.set(key,{street,point:p,line:[u.hit.point,v.hit.point],width,pair:pair.map(r=>({name:r.name,index:r.hit.i}))});
       }
     }
   }
   return [...out.values()].sort((a,b)=>b.width-a.width);
 }
 function joinRoadGaps(areas,data,blocked=new Set(),max=30,includePending=true){
   const working=structuredClone(areas),changed=new Set();
   for(let pass=0;pass<4;pass++){
     const candidates=roadGapCandidates(working,data,max);
     const targets=new Set(candidates.filter(c=>c.pair.every(r=>!blocked.has(r.name))).map(c=>c.pair.map(r=>r.name+':'+r.index).join('|')));
     if(!targets.size)break;
     const key=(a,i,b,j)=>[a+':'+i,b+':'+j].sort().join('|');
     let plan=previewSharedGaps(working,max,(a,i,b,j)=>targets.has(key(a,i,b,j)));
     if(!plan.changes.length)for(const candidate of [...targets].slice(0,8)){
       plan=previewSharedGaps(working,max,(a,i,b,j)=>candidate===key(a,i,b,j));
       if(plan.changes.length)break;
     }
     if(!plan.changes.length)break;
     for(const {name,points} of plan.changes){
       const r=working[name];r.draft={...(r.draft??r.active),points};changed.add(name);
     }
   }
   return {changes:[...changed].map(name=>({name,points:working[name].draft.points})),pending:includePending?roadGapCandidates(working,data):[]};
 }
 // Enclosed holes do not need an arbitrary distance cutoff. Assign the
 // triangles to the neighboring edges, and reject invalid topology atomically.
 function fillEnclosedGaps(areas,blocked=new Set(),clipping=polygonClipping,scanOnly=false,targetRing=null){
   const rows=Object.entries(areas).filter(([,r])=>!r.removed&&!r.suspended)
     .map(([name,r])=>({name,points:clean((r.draft??r.active)?.points)})).filter(r=>r.points);
   const empty={changes:[],closed:0,unresolved:0,issues:[],checked:false};
   if(rows.length<2||!clipping)return empty;
   const pack=ring=>[ring.map(p=>[p.lon,p.lat])];
   const unpack=ring=>ring.slice(0,-1).map(([lon,lat])=>({lon,lat}));
   const center=(a,b,t=.5)=>({lon:a.lon+(b.lon-a.lon)*t,lat:a.lat+(b.lat-a.lat)*t});
   const edgeId=(p,q)=>[pointKey(p),pointKey(q)].sort().join('/');
   const area=ring=>Math.abs(edges(ring).reduce((s,[a,b])=>s+cross(ring[0],a,b),0))*111195*110900/2;
   function simplify(raw){
     let ring=raw.map(p=>({lat:+p.lat.toFixed(6),lon:+p.lon.toFixed(6)}));
     ring=ring.filter((p,i)=>pointKey(p)!==pointKey(ring[(i+ring.length-1)%ring.length]));
     let changed=true;
     while(changed&&ring.length>3){
       changed=false;
       for(let i=0;i<ring.length;i++){
         const a=ring[(i+ring.length-1)%ring.length],b=ring[(i+1)%ring.length],p=ring[i];
         if(distance(p,a,b)<.001){ring.splice(i,1);changed=true;break;}
       }
     }
     return ring;
   }
   function triangles(ring){
     const remaining=ring.slice(),out=[];
     const sign=Math.sign(edges(ring).reduce((sum,[a,b])=>sum+cross(ring[0],a,b),0));
     while(remaining.length>3){
       let ear=-1;
       for(let i=0;i<remaining.length;i++){
         const a=remaining[(i+remaining.length-1)%remaining.length],b=remaining[i],c=remaining[(i+1)%remaining.length];
         if(sign*cross(a,b,c)<=1e-15)continue;
         if(remaining.some(p=>p!==a&&p!==b&&p!==c&&
           [cross(a,b,p),cross(b,c,p),cross(c,a,p)].every(v=>sign*v>=-1e-15)))continue;
         out.push([a,b,c]);ear=i;break;
       }
       if(ear<0)return null;
       remaining.splice(ear,1);
     }
     out.push(remaining);return out;
   }
   try{
     const union=clipping.union(...rows.map(r=>pack(r.points)));
     const gaps=union.flatMap(poly=>poly.slice(1).map(unpack))
       .map(raw=>({raw,ring:simplify(raw)})).filter(g=>g.ring.length>=3).sort((a,b)=>area(b.ring)-area(a.ring));
     if(scanOnly){
       // Ignore only floating-point/rounding slivers smaller than the geometry
       // solver's own residual-area tolerance. Larger real holes still show.
       const issues=gaps.filter(g=>area(g.raw)>.5).map(({ring,raw})=>({ring,squareMeters:Math.round(area(raw))}));
       return {...empty,issues,unresolved:issues.length,checked:true};
     }
     const changed=new Set(),issues=[];let closed=0;
     for(const {raw,ring} of gaps){
       if(targetRing&&JSON.stringify(ring)!==JSON.stringify(targetRing))continue;
       const report=(reason,names=[])=>issues.push({reason,names,ring,squareMeters:Math.round(area(ring))});
       const mesh=triangles(ring);
       if(!mesh){report('Pontos do contorno precisam de revisão');continue;}
       const boundary=new Set(edges(ring).map(([a,b])=>edgeId(a,b)));
       const owners=new Set(),contacts=new Map();const adjacency=new Map(),labels=new Map(),queue=[];
       let unresolved=false;
       for(const [i,tri] of mesh.entries()){
         const contact=new Map();
         for(const [a,b] of edges(tri)){
           const id=edgeId(a,b),near=adjacency.get(id)??[];near.push(i);adjacency.set(id,near);
           if(!boundary.has(id))continue;
           // Collinear input vertices can disappear in the union. Sample
           // the span so its full boundary still contributes to ownership.
           const length=meters(a,b),n=Math.max(3,Math.ceil(length/8));
           for(let k=0;k<n;k++){
             const p=center(a,b,(k+.5)/n),neighbors=rows.map(r=>({name:r.name,distance:margin(p,r.points)}))
               .filter(r=>r.distance<.18).sort((a,b)=>a.distance-b.distance||(a.name<b.name?-1:1));
             if(!neighbors.length){unresolved=true;break;}
             const name=neighbors[0].name;owners.add(name);contact.set(name,(contact.get(name)??0)+length/n);contacts.set(name,(contacts.get(name)??0)+length/n);
           }
         }
         if(contact.size){
           const owner=[...contact].sort((a,b)=>b[1]-a[1]||(a[0]<b[0]?-1:1))[0][0];
           labels.set(i,owner);queue.push(i);
         }
       }
       const names=[...owners];
       if(names.some(n=>blocked.has(n))){report('Um bairro desse vão está em conflito',names);continue;}
       if(unresolved||owners.size<2){report('A borda do vão é ambígua',names);continue;}
       for(let k=0;k<queue.length;k++)for(const [a,b] of edges(mesh[queue[k]])){
         for(const j of adjacency.get(edgeId(a,b))??[])if(!labels.has(j)){labels.set(j,labels.get(queue[k]));queue.push(j);}
       }
       if(labels.size!==mesh.length){report('Não encontrei uma linha contínua',names);continue;}
       let patched=new Map();
       const used=[...new Set(labels.values())];
       function add(name,pieces){
         const row=rows.find(r=>r.name===name);
         const out=clipping.union(pack(row.points),...pieces.map(pack));
         if(out.length!==1||out[0].length!==1)return null;
         const candidate=simplify(unpack(out[0][0]));
         return clean(candidate)??(targetRing?repairCloselySpacedCorners(candidate).points:null);
       }
       function safe(candidate){
         if(!candidate.size)return false;
         const next=rows.map(r=>({...r,points:candidate.get(r.name)??r.points}));
         if(next.some((r,i)=>candidate.has(r.name)&&next.some((o,j)=>i!==j&&overlap(r.points,o.points))))return false;
         const observed=clipping.difference(pack(raw),...next.map(r=>pack(r.points)));
         const remains=observed.reduce((sum,poly)=>sum+area(unpack(poly[0]))-poly.slice(1).reduce((n,r)=>n+area(unpack(r)),0),0);
         return remains<=.5;
       }
       for(const name of used){
         const points=add(name,mesh.filter((_,i)=>labels.get(i)===name));
         if(!points)break;
         patched.set(name,points);
       }
       if(patched.size!==used.length||!safe(patched)){
         patched=new Map();
         // For an enclosed gap, try the strongest adjacent boundary when
         // a split would create a broken contour. External rings never change.
         for(const [name] of [...contacts].sort((a,b)=>b[1]-a[1])){
           const points=add(name,[ring]);
           const candidate=points?new Map([[name,points]]):new Map();
           if(safe(candidate)){patched=candidate;break;}
         }
         if(!patched.size){report('Não encaixou sem deformar a divisa',names);continue;}
       }
       for(const [name,points] of patched){rows.find(r=>r.name===name).points=points;changed.add(name);}
       closed++;
     }
     return {changes:rows.filter(r=>changed.has(r.name)),closed,unresolved:issues.length,issues,checked:true};
   }catch{return empty;}
 }
 function largestPendingOverlap(areas,pending){
   const area=ring=>Math.abs(edges(ring).reduce((sum,[a,b])=>sum+cross(ring[0],a,b),0))*111195*110900/2;
   let best=null;
   for(const row of pending){
     const record=areas[row.name],points=clean(record?.draft?.points);
     if(!points)continue;
     for(const [name,other] of Object.entries(areas)){
       if(name===row.name||other.removed||other.suspended)continue;
       const neighbor=clean((other.active??other.draft)?.points);
       if(!neighbor||!overlap(points,neighbor))continue;
       const shapes=overlapHighlight(points,[{points:neighbor}]);
       for(const shape of shapes){
         const squareMeters=area(shape[0])-shape.slice(1).reduce((sum,ring)=>sum+area(ring),0);
         if(!best||squareMeters>best.squareMeters)best={
           name:row.name,label:record.draft.label??row.label??row.name,neighbor:other.active?.label??other.draft?.label??name,shape,squareMeters
         };
       }
     }
   }
   return best;
 }
 function editableSharedSegments(areas){
   const active=Object.entries(areas).filter(([,r])=>!r.removed&&!r.suspended)
     .map(([name,r])=>({name,label:(r.draft??r.active)?.label??name,points:clean((r.draft??r.active)?.points)})).filter(r=>r.points);
   const key=p=>pointKey(p);
   const idFor=(a,b,p,q)=>JSON.stringify([a,b,...[key(p),key(q)].sort()]);
   const winding=p=>Math.sign(edges(p).reduce((sum,[a,b])=>sum+cross(p[0],a,b),0));
   const common=[],seen=new Set(),ranks=active.map(r=>winding(r.points));
   for(let i=0;i<active.length;i++)for(let j=i+1;j<active.length;j++){
     const A=active[i],B=active[j];
     for(const [a,b] of edges(A.points))for(const [c,d] of edges(B.points)){
       const ca=ranks[i]===ranks[j]?d:c,da=ranks[i]===ranks[j]?c:d;
       const ax=b.lon-a.lon,ay=b.lat-a.lat,bx=da.lon-ca.lon,by=da.lat-ca.lat,scale=ax*ax+ay*ay;
       if(ax*bx+ay*by<=0)continue;
       const ends=[a,b,ca,da].filter(p=>distance(p,a,b)<.035&&distance(p,ca,da)<.035)
         .sort((p,q)=>((p.lon-q.lon)*ax+(p.lat-q.lat)*ay)/scale);
       if(ends.length<2)continue;
       const p=ends[0],q=ends.at(-1);
       if(meters(p,q)<6)continue;
       const id=idFor(A.name,B.name,p,q);if(seen.has(id))continue;seen.add(id);
       common.push({id,names:[A.name,B.name],labels:[A.label,B.label],line:[p,q],edges:[[a,b],[c,d]],reverse:ranks[i]===ranks[j]});
     }
   }
   return common;
 }
 function adjustSharedSegment(areas,segment,middle,clipping=polygonClipping){
   const fail=error=>({error});
   if(!segment||!extent(middle)||!clipping)return fail('Selecione uma divisa válida.');
   const [p,q]=segment.line;
   const midpoint={lat:+middle.lat.toFixed(6),lon:+middle.lon.toFixed(6)},line=[p,midpoint,q];
   if(!cleanSharedLine(line)||marginToSegment(midpoint,p,q)>120)return fail('Mova o ponto para perto da divisa.');
   if(marginToSegment(midpoint,p,q)<.16)return fail('Arraste a linha para um dos lados antes de salvar.');
   const pointsOf=name=>clean((areas[name]?.draft??areas[name]?.active)?.points);
   const source=segment.names.map(pointsOf);
   const changed=source.map((ring,i)=>{
     const [a,b]=segment.edges[i],start=ring.findIndex(x=>pointKey(x)===pointKey(a)),end=(start+1)%ring.length;
     if(start<0||pointKey(ring[end])!==pointKey(b))return null;
     const path=i===1&&segment.reverse?[...line].reverse():line;
     return clean(ring.flatMap((v,k)=>k===start?[...(pointKey(a)!==pointKey(path[0])?[a]:[]),...path]:k===end&&pointKey(b)===pointKey(path.at(-1))?[]:[v]));
   });
   if(changed.some(p=>!p)||overlap(...changed))return fail('Esse movimento deixaria um contorno inválido ou sobreposto.');
   for(const [name,row] of Object.entries(areas)){
     if(segment.names.includes(name)||row.removed||row.suspended)continue;
     if([row.active,row.draft].some(other=>other?.points&&changed.some(p=>overlap(p,other.points))))return fail('Esse movimento esbarra em outro bairro.');
   }
   const asPoly=ring=>[ring.map(r=>[r.lon,r.lat])];
   try{
     const old=clipping.union(...source.map(asPoly)),next=clipping.union(...changed.map(asPoly));
     const size=multi=>multi.reduce((s,poly)=>s+poly.reduce((a,ring,i)=>{
       const x=ring[0],sum=ring.reduce((v,y,k)=>{const z=ring[(k+1)%ring.length];return v+(y[0]-x[0])*(z[1]-x[1])-(z[0]-x[0])*(y[1]-x[1]);},0);
       return a+(i===0?1:-1)*Math.abs(sum)*111195*110900/2;
     },0),0);
     if(size(clipping.difference(old,next))+size(clipping.difference(next,old))>.5)return fail('Esse movimento mexeria no limite externo.');
   }catch{return fail('Não consegui validar a linha. Nenhum contorno foi salvo.');}
   return {polygons:segment.names.map((name,i)=>({name,points:changed[i]}))};
 }
 const marginToSegment=(p,a,b)=>distance(p,a,b);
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
 return {clean,contourIssue,overlap,identify,inside,margin,adjustBoundary,neighborContours,restoration,canonicalDistrict,inferAddress,compareRates,measureCoverage,searchMap,overlapHighlight,nearestBoundary,followNearbyBoundary,autoFitContour,fitNearbyDrafts,repairCloselySpacedCorners,collapseShortEdges,previewSharedGaps,roadGapCandidates,joinRoadGaps,fillEnclosedGaps,largestPendingOverlap,editableSharedSegments,adjustSharedSegment,sharedPreview,cleanSharedLine,pendingDrafts,publicationImpact,publicationImpactBetween,sharedEdgeFee,pointKey,meters};
})();

export default ChefeZones;
