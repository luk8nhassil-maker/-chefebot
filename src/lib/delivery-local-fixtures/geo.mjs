// Funções de geolocalização do piloto privado, copiadas para validar a mesma regra no laboratório.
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
 function clean(points){
   if(!Array.isArray(points)||points.length<3||points.length>80||!points.every(extent))return null;
   const poly=points.map(p=>({lat:+p.lat.toFixed(6),lon:+p.lon.toFixed(6)}));
   const side=edges(poly), origin=poly[0];
   if(side.some(([a,b])=>distance(a,b,b)<2))return null;
   const area=Math.abs(side.reduce((sum,[a,b])=>sum+cross(origin,a,b),0))*111195*111000/2;
   if(area<100||area>20_000_000)return null;
   for(let i=0;i<side.length;i++)for(let j=i+2;j<side.length;j++){
     if(i===0&&j===side.length-1)continue;
     const [a,b]=side[i],[c,d]=side[j];
     if(crossed(a,b,c,d)||Math.min(distance(a,c,d),distance(b,c,d),distance(c,a,b),distance(d,a,b))<.15)return null;
   }
   return poly;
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

export {inferAddress, identify, clean, margin, inside};
