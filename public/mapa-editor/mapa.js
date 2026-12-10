'use strict';
// Mapa raster para avaliação local: somente os quadrados visíveis, sem baixar áreas em lote.
function routeForwardBearing(origin,points){
  if(!origin||!Array.isArray(points)||points.length<2)return null;
  const rad=Math.PI/180,scale=111320*Math.cos(origin.lat*rad);
  const xy=p=>[(p.lon-origin.lon)*scale,(p.lat-origin.lat)*111195];
  let nearest=null;
  for(let i=1;i<points.length;i++){
    const [ax,ay]=xy(points[i-1]),[bx,by]=xy(points[i]),dx=bx-ax,dy=by-ay,l2=dx*dx+dy*dy;
    if(!(l2>0))continue;
    const t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/l2)),x=ax+t*dx,y=ay+t*dy,d=Math.hypot(x,y);
    if(!nearest||d<nearest.d)nearest={i,x,y,d};
  }
  if(!nearest||nearest.d>55)return null;
  let {x,y}=nearest;
  for(let i=nearest.i;i<points.length;i++){
    const [bx,by]=xy(points[i]),dx=bx-x,dy=by-y;
    if(Math.hypot(dx,dy)>2)return (Math.atan2(dx,dy)/rad+360)%360;
    x=bx;y=by;
  }
  return null;
}
// Look along the blue line as the on-screen marker moves, not only when GPS reports a new heading.
function routeCameraGuide(points){
  if(!Array.isArray(points)||points.length<2||points.some(p=>!Number.isFinite(p?.lat)||!Number.isFinite(p?.lon)))return null;
  const start=points[0],scale=111320*Math.cos(start.lat*Math.PI/180);
  const xy=p=>({x:(p.lon-start.lon)*scale,y:(p.lat-start.lat)*111195});
  const path=points.map(xy),segments=[];
  let length=0;
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
    if(len<.1)continue;
    segments.push({a,dx,dy,len,start:length});length+=len;
  }
  const at=d=>{
    d=Math.max(0,Math.min(length,d));
    const q=segments.find(q=>d<=q.start+q.len)??segments.at(-1);
    const t=(d-q.start)/q.len;
    return {x:q.a.x+q.dx*t,y:q.a.y+q.dy*t};
  };
  return p=>{
    if(!segments.length)return null;
    const q=xy(p);let progress=0,best=Infinity;
    for(const {a,dx,dy,len,start} of segments){
      const t=Math.max(0,Math.min(1,((q.x-a.x)*dx+(q.y-a.y)*dy)/(len*len)));
      const distance=(q.x-a.x-dx*t)**2+(q.y-a.y-dy*t)**2;
      if(distance<best){best=distance;progress=start+len*t;}
    }
    if(best>18**2)return null;
    const a=at(progress-14),b=at(progress+16),dx=b.x-a.x,dy=b.y-a.y;
    return Math.hypot(dx,dy)>2?(Math.atan2(dx,dy)*180/Math.PI+360)%360:null;
  };
}
function navigationCompass(update){
  let heading=null,enabled=false,attempt=0;
  const read=e=>{
    if(document.hidden)return;
    const h=Number.isFinite(e.webkitCompassHeading)?(e.webkitCompassAccuracy===-1?null:e.webkitCompassHeading):e.absolute&&Number.isFinite(e.alpha)?360-e.alpha:null;
    if(h===null)return;
    const angle=Number.isFinite(window.screen?.orientation?.angle)?window.screen.orientation.angle:0;
    heading=(h+angle+360)%360;update();
  };
  return {get heading(){return heading;},async start(){
    if(enabled||!window.DeviceOrientationEvent)return;
    const run=++attempt;
    try{
      const request=window.DeviceOrientationEvent.requestPermission;
      if(typeof request==='function'&&await request.call(window.DeviceOrientationEvent)!=='granted')return;
      if(enabled||run!==attempt)return;
      enabled=true;window.addEventListener('deviceorientation',read);window.addEventListener('deviceorientationabsolute',read);
    }catch{}
  },stop(){attempt++;enabled=false;heading=null;window.removeEventListener('deviceorientation',read);window.removeEventListener('deviceorientationabsolute',read);}};
}
// Rumo em graus no sentido horário. Ignora ruído parado e amostras imprecisas.
function rumoDeNavegacao(){
  let referencia=null,rumo=null;
  const graus=n=>((n%360)+360)%360;
  function atualizar(valor){
    const proximo=graus(valor);
    if(rumo===null){rumo=proximo;return;}
    const delta=((proximo-rumo+540)%360)-180;
    if(Math.abs(delta)>=4)rumo=graus(rumo+delta*(Math.abs(delta)>=60?1:.65));
  }
  return {
    observe({lat,lon,accuracy,heading,speed,at}){
      if(![lat,lon,accuracy,at].every(Number.isFinite)||accuracy<0||accuracy>35)return;
      if(referencia&&at<=referencia.at)return;
      const atual={lat,lon,accuracy,at};
      if(Number.isFinite(speed)&&speed>=0&&speed<1.5){referencia=atual;return;}
      if(Number.isFinite(heading)&&heading>=0&&heading<=360&&Number.isFinite(speed)&&speed>=1.5){
        atualizar(heading);referencia=atual;return;
      }
      const anterior=referencia;
      if(!anterior||at-anterior.at>20000){referencia=atual;return;}
      const dy=(lat-anterior.lat)*111195,dx=(lon-anterior.lon)*111320*Math.cos(lat*Math.PI/180);
      const metros=Math.hypot(dx,dy);
      if(metros<Math.max(8,(anterior.accuracy+accuracy)*.65))return;
      referencia=atual;
      const mps=metros*1000/(at-anterior.at);
      if(mps<1.5||mps>40)return;
      atualizar(Math.atan2(dx,dy)*180/Math.PI);
    },
    bearing(observado,compasso){
      return rumo??(Number.isFinite(observado)?graus(observado):null)??(Number.isFinite(compasso)?graus(compasso):null);
    },
    reset(){referencia=null;rumo=null;}
  };
}
function mapaDestino({ surface, tiles, onChange, onCoverage, onDraw = () => {}, onPan = () => {}, smoothZoom = false, liveMotion = false, continuous = false, zoomMaximo = 19, canZoom = () => true, onGesture = () => {} }) {
  const limites = { minLat: -4.30, maxLat: -4.15, minLon: -44.55, maxLon: -44.36 };
  const tileSize = 256;
  let center = { lat: -4.210869, lon: -44.4509456 }, zoom = 17, active = false, drag = null,bearing=0,pinch=null;
  const pointers=new Map();
  let touchPinch=null,webkitPinch=null,navPoint=null,navY=.5;
  let tilesOnScreen = new Map(), fallbackTiles = new Map(), tileLevel = null, frame = 0;
  let tracked=null,positionTween=null,cameraTween=null,turnTween=null;
  let roadGuide=null,guidePath=null,guideFallback=null,guideAt=null,guideMoving=false;
  const recentTiles=new Map();
  const angleDelta=(to,from)=>(to-from+540)%360-180;
  if(smoothZoom||liveMotion)tiles.style.isolation='isolate';
  const scaleTiles=smoothZoom||liveMotion;
  const clock=()=>performance.now();
  const reduced=()=>typeof window.matchMedia==='function'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const same=(a,b)=>a?.lat===b?.lat&&a?.lon===b?.lon;
  const blend=(a,b,t)=>({lat:a.lat+(b.lat-a.lat)*t,lon:a.lon+(b.lon-a.lon)*t});
  const ease=(n,start,ms)=>{const t=Math.max(0,Math.min(1,(n-start)/ms));return t*t*(3-2*t);};
  function clearGuide(){roadGuide=null;guidePath=null;guideAt=null;guideMoving=false;}
  const stopCamera=()=>{navPoint=null;cameraTween=null;turnTween=null;clearGuide();};
  function animate(now){
    if(positionTween){
      const t=reduced()?1:continuous?Math.max(0,Math.min(1,(now-positionTween.at)/positionTween.ms)):ease(now,positionTween.at,positionTween.ms);
      tracked=blend(positionTween.from,positionTween.to,t);
      if(t===1)positionTween=null;
      if(navPoint)navPoint=tracked;
    }
    if(cameraTween){
      const t=reduced()?1:ease(now,cameraTween.at,550);
      center=blend(cameraTween.from,cameraTween.to,t);zoom=cameraTween.z0+(cameraTween.z1-cameraTween.z0)*t;
      if(t===1)cameraTween=null;
    }
    if(turnTween){
      const t=reduced()?1:ease(now,turnTween.at,430);
      bearing=(turnTween.from+turnTween.delta*t+360)%360;
      if(t===1)turnTween=null;
    }
    guideMoving=false;
    if(roadGuide&&navPoint&&tracked){
      const hint=roadGuide(tracked);
      const target=hint!==null&&(!Number.isFinite(guideFallback)||Math.abs(angleDelta(hint,guideFallback))<=105)?hint:guideFallback;
      if(Number.isFinite(target)){
        const dt=Math.max(1,Math.min(45,now-(guideAt??(now-17))));
        const delta=angleDelta(target,bearing);
        guideMoving=!reduced()&&Math.abs(delta)>.25;
        bearing=guideMoving?(bearing+delta*(1-Math.exp(-dt/55))+360)%360:target;
      }
      guideAt=now;
    }
  }
  function track(p,{immediate=false,duration=650}={}){
    if(!p||!Number.isFinite(p.lat)||!Number.isFinite(p.lon)){
      if(tracked||positionTween){tracked=null;positionTween=null;navPoint=null;schedule();}
      return;
    }
    const to={lat:p.lat,lon:p.lon};
    if(!immediate&&same(positionTween?.to??tracked,to))return;
    const delta=tracked?Math.hypot((tracked.lat-to.lat)*111195,(tracked.lon-to.lon)*110900):Infinity;
    // Never animate a stale jump across several blocks, or invent movement after the last fix.
    if(!immediate&&delta<.6&&!positionTween)return;
    if(!liveMotion||immediate||reduced()||delta>150||delta<.6){tracked=to;positionTween=null;if(navPoint)navPoint=tracked;}
    else positionTween={from:tracked,to,at:clock(),ms:Math.min(1300,Math.max(180,duration))};
    schedule();
  }
  const clamp = (n,min,max) => Math.max(min,Math.min(max,n));
  const sin = Math.sin;
  const scale = () => tileSize * 2**zoom;
  function pixel(p) {
    const y = sin(p.lat * Math.PI / 180);
    return { x: (p.lon+180)/360*scale(), y: (.5-Math.log((1+y)/(1-y))/(4*Math.PI))*scale() };
  }
  function point(p) {
    const a = Math.PI*(1-2*p.y/scale());
    return {lat: Math.atan(Math.sinh(a))*180/Math.PI, lon: p.x/scale()*360-180};
  }
  function bounded({lat,lon}) {
    return {lat:clamp(lat,limites.minLat,limites.maxLat),lon:clamp(lon,limites.minLon,limites.maxLon)};
  }
  function draw(now) {
    frame=0;
    if (!active) return;
    if(liveMotion)animate(now??clock());
    const w=surface.clientWidth,h=surface.clientHeight;
    if (!w || !h) return;
    if(navPoint){
      const p=pixel(navPoint),d=undoTurn(0,h*(navY-.5));
      center=bounded(point({x:p.x-d.x,y:p.y-d.y}));
    }
    const middle=pixel(center), left=middle.x-w/2, top=middle.y-h/2;
    const theta=-bearing*Math.PI/180,c=Math.cos(theta),s=Math.sin(theta);
    const halfW=(Math.abs(c)*w+Math.abs(s)*h)/2,halfH=(Math.abs(s)*w+Math.abs(c)*h)/2;
    tiles.style.transform=bearing?'rotate('+(-bearing)+'deg)':'';
    const level=Math.min(19,Math.floor(zoom+1e-9)), step=tileSize*2**(zoom-level);
    const next=new Map();
    function place(img,x,y,size){
      img.style.left=(x*size-left)+'px';img.style.top=(y*size-top)+'px';
      if(scaleTiles)img.style.width=img.style.height=size+'px';
    }
    if(scaleTiles&&tileLevel!==null&&tileLevel!==level){
      // Keep the previous imagery visible while the new detail loads.
      if([...tilesOnScreen.values()].some(img=>img.complete&&img.naturalWidth>0)){
        for(const img of fallbackTiles.values())img.remove();
        fallbackTiles=new Map([...tilesOnScreen].filter(([,img])=>img.complete&&img.naturalWidth>0));
      }
      for(const [k,img] of tilesOnScreen)if(fallbackTiles.get(k)!==img)img.remove();
      tilesOnScreen=new Map();
    }
    tileLevel=level;
    const centerKey=level+'/'+Math.floor(middle.x/step)+'/'+Math.floor(middle.y/step);
    function notifyIfCentral(key,img){
      const current=pixel(center),z=Math.floor(zoom+1e-9),size=tileSize*2**(zoom-z);
      const currentKey=z+'/'+Math.floor(current.x/size)+'/'+Math.floor(current.y/size);
      if(active&&key===currentKey)onCoverage(img.complete&&img.naturalWidth>0,img.complete);
    }
    for(let x=Math.floor((middle.x-halfW)/step);x<=Math.floor((middle.x+halfW-1)/step);x++){
      for(let y=Math.floor((middle.y-halfH)/step);y<=Math.floor((middle.y+halfH-1)/step);y++){
        const key=level+'/'+x+'/'+y;
        let img=tilesOnScreen.get(key);
        if(!img&&recentTiles.has(key)){
          img=recentTiles.get(key);recentTiles.delete(key);
          img.style.visibility='';
        }
        if(!img&&fallbackTiles.has(key)){img=fallbackTiles.get(key);fallbackTiles.delete(key);}
        if(!img){
          img=document.createElement('img');img.alt='';img.draggable=false;if(liveMotion)img.decoding='async';
          for(const evt of ['load','error'])img.addEventListener(evt,()=>{notifyIfCentral(key,img);if(fallbackTiles.size)schedule();});
          img.src='https://tile.openstreetmap.org/'+key+'.png';
          tiles.append(img);
        }
        if(scaleTiles)img.style.zIndex='1';
        place(img,x,y,step);
        next.set(key,img);
      }
    }
    for(const [key,img] of tilesOnScreen)if(!next.has(key)){
      if(liveMotion){img.style.visibility='hidden';recentTiles.set(key,img);}else img.remove();
    }
    // Retain only recently shown tiles across turns; no speculative network requests.
    while(recentTiles.size>16){
      const [key,img]=recentTiles.entries().next().value;
      img.remove();recentTiles.delete(key);
    }
    tilesOnScreen=next;
    if(fallbackTiles.size){
      const settled=[...next.values()].every(img=>img.complete&&img.naturalWidth>0);
      for(const [k,img] of fallbackTiles){
        if(settled){img.remove();fallbackTiles.delete(k);continue;}
        const [z,x,y]=k.split('/').map(Number);
        img.style.zIndex='0';place(img,x,y,tileSize*2**(zoom-z));
      }
    }
    const centerTile=tilesOnScreen.get(centerKey);
    if(centerTile)notifyIfCentral(centerKey,centerTile);
    onDraw(p=>{const q=pixel(p),x=q.x-middle.x,y=q.y-middle.y;return {x:w/2+x*c-y*s,y:h/2+x*s+y*c};},tracked,{center:{...center},zoom,bearing});
    if(positionTween||cameraTween||turnTween||guideMoving)schedule();
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(draw);}
  function change(p){center=bounded(p);schedule();}
  function undoTurn(x,y){
    const t=bearing*Math.PI/180,c=Math.cos(t),s=Math.sin(t);
    return {x:x*c-y*s,y:x*s+y*c};
  }
  function move(dx,dy){
    const p=pixel(center),d=undoTurn(dx,dy);
    change(point({x:p.x+d.x,y:p.y+d.y}));
  }
  const pointerDistance=()=>{
    const [a,b]=pointers.values();return a&&b?Math.hypot(a.x-b.x,a.y-b.y):0;
  };
  function beginDrag(id,x,y){drag={id,x,y,p:pixel(center),moved:false};}
  function local(x,y){
    const b=surface.getBoundingClientRect();
    return {x:x-b.left,y:y-b.top};
  }
  function midpoint(){
    const [a,b]=pointers.values();return local((a.x+b.x)/2,(a.y+b.y)/2);
  }
  function screenDelta(x,y){return undoTurn(x-surface.clientWidth/2,y-surface.clientHeight/2);}
  function at(x,y){
    const middle=pixel(center),delta=screenDelta(x,y);
    return point({x:middle.x+delta.x,y:middle.y+delta.y});
  }
  function anchorZoom(next,anchor,x,y){
    zoom=clamp(next,11,zoomMaximo);
    const p=pixel(anchor),d=screenDelta(x,y);
    change(point({x:p.x-d.x,y:p.y-d.y}));
  }
  function beginPointer(e){
    if(!active||e.button!==0||e.target?.closest('a,button,[data-map-control]')||pointers.size>=2||touchPinch)return;
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});surface.setPointerCapture(e.pointerId);
    if(pointers.size===2){
      if(liveMotion){stopCamera();onPan();}
      let anchor=null;
      if(smoothZoom){const m=midpoint();anchor=at(m.x,m.y);}
      pinch={start:Math.max(1,pointerDistance()),zoom,anchor};drag=null;
    }else beginDrag(e.pointerId,e.clientX,e.clientY);
  }
  surface.addEventListener('pointerdown',beginPointer);
  if(smoothZoom)surface.addEventListener('wheel',e=>{
    if(!active||e.target.closest('a,button,[data-map-control]'))return;
    e.preventDefault();
    if(!canZoom()||pinch)return;
    const units=e.deltaMode===1?16:e.deltaMode===2?surface.clientHeight:1;
    const dz=-clamp(e.deltaY*units,-100,100)/180;
    if(!Number.isFinite(dz)||!dz)return;
    if(liveMotion){stopCamera();onPan();}
    const m=local(e.clientX,e.clientY);
    anchorZoom(zoom+dz,at(m.x,m.y),m.x,m.y);
    if(drag){const p=pointers.get(drag.id);if(p)beginDrag(drag.id,p.x,p.y);}
  },{passive:false});
  surface.addEventListener('pointermove',e=>{
    if(!active||!pointers.has(e.pointerId)||touchPinch)return;
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pinch){
      const dz=Math.log2(Math.max(1,pointerDistance())/pinch.start);
      if(smoothZoom){
        const m=midpoint();anchorZoom(pinch.zoom+dz,pinch.anchor,m.x,m.y);return;
      }
      const next=clamp(pinch.zoom+Math.round(dz),15,zoomMaximo);
      if(zoom!==next){zoom=next;schedule();}
      return;
    }
    if(!drag||drag.id!==e.pointerId)return;
    if(!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>3){drag.moved=true;stopCamera();onPan();}
    if(drag.moved){
      const d=undoTurn(drag.x-e.clientX,drag.y-e.clientY);
      change(point({x:drag.p.x+d.x,y:drag.p.y+d.y}));
    }
  });
  function release(e){
    if(!pointers.delete(e.pointerId))return;
    if(pinch){
      pinch=null;
      if(pointers.size===1){const [id,p]=pointers.entries().next().value;beginDrag(id,p.x,p.y);}
    }else if(drag?.id===e.pointerId){const moved=drag.moved;drag=null;if(moved)onChange({...center});}
  }
  if(smoothZoom){
    const lock=e=>{if(e.cancelable)e.preventDefault();};
    const touchGeometry=ts=>{
      const [a,b]=ts;
      return {...local((a.clientX+b.clientX)/2,(a.clientY+b.clientY)/2),distance:Math.max(1,Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY))};
    };
    function startTouchPinch(e){
      if(!active||e.touches.length<2)return;
      lock(e);
      if(touchPinch)return;
      if(liveMotion){stopCamera();onPan();}
      onGesture();webkitPinch=null;pinch=null;drag=null;pointers.clear();
      const {x,y,distance}=touchGeometry(e.touches);
      touchPinch={anchor:at(x,y),zoom,distance};
    }
    surface.addEventListener('touchstart',startTouchPinch,{passive:false,capture:true});
    surface.addEventListener('touchmove',e=>{
      if(!active||e.touches.length<2){if(touchPinch)lock(e);return;}
      if(!touchPinch)startTouchPinch(e);
      if(!touchPinch)return;
      lock(e);
      const {x,y,distance}=touchGeometry(e.touches);
      anchorZoom(touchPinch.zoom+Math.log2(distance/touchPinch.distance),touchPinch.anchor,x,y);
    },{passive:false,capture:true});
    for(const name of ['touchend','touchcancel'])surface.addEventListener(name,e=>{
      if(!touchPinch)return;
      lock(e);
      if(!e.touches.length)touchPinch=null;
    },{passive:false,capture:true});
    // Safari and trackpads can also emit a native page-zoom gesture.
    surface.addEventListener('gesturestart',e=>{
      if(!active)return;
      lock(e);
      if(touchPinch||pinch)return;
      const m=Number.isFinite(e.clientX)&&Number.isFinite(e.clientY)?local(e.clientX,e.clientY):{x:surface.clientWidth/2,y:surface.clientHeight/2};
      if(liveMotion){stopCamera();onPan();}
      onGesture();webkitPinch={...m,anchor:at(m.x,m.y),zoom};
    },{passive:false});
    surface.addEventListener('gesturechange',e=>{
      if(!active)return;
      lock(e);
      if(!touchPinch&&!pinch&&webkitPinch&&e.scale>0){
        const {anchor,x,y,zoom:start}=webkitPinch;
        anchorZoom(start+Math.log2(e.scale),anchor,x,y);
      }
    },{passive:false});
    surface.addEventListener('gestureend',e=>{if(active)lock(e);webkitPinch=null;},{passive:false});
  }
  surface.addEventListener('pointerup',release);
  surface.addEventListener('pointercancel',release);
  surface.addEventListener('lostpointercapture',release);
  surface.addEventListener('keydown',e=>{
    const dirs={ArrowLeft:[-20,0],ArrowRight:[20,0],ArrowUp:[0,-20],ArrowDown:[0,20]};
    if(e.target!==surface || !active || !dirs[e.key])return;
    e.preventDefault();stopCamera();onPan();move(...dirs[e.key]);onChange({...center});
  });
  window.addEventListener('resize',schedule);
  return {
    show(p){active=true;stopCamera();tracked=null;positionTween=null;navY=.5;change(p);},
    hide(){active=false;stopCamera();if(liveMotion)bearing=0;tracked=null;positionTween=null;navY=.5;drag=null;pinch=null;touchPinch=null;webkitPinch=null;pointers.clear();},
    redraw(){schedule();},
    track,
    focusNavigation(p,options){
      active=true;cameraTween=null;zoom=liveMotion?18.7:18;navY=options?.anchorY??.5;
      if(liveMotion)track(p,{immediate:true});
      navPoint=liveMotion?tracked:(navY===.5?null:p);change(p);
    },
    followPosition(p){
      active=true;
      if(liveMotion){track(p);navPoint=tracked;cameraTween=null;schedule();}
      else{navPoint=navY===.5?null:p;change(p);}
    },
    guideRoute(path,fallback){
      if(!liveMotion)return;
      if(path!==guidePath){guidePath=path;roadGuide=routeCameraGuide(path);}
      if(!roadGuide){this.setBearing(fallback);return;}
      if(Number.isFinite(fallback))guideFallback=(fallback%360+360)%360;else guideFallback=null;
      turnTween=null;schedule();
    },
    setBearing(n){
      clearGuide();
      if(!Number.isFinite(n))return;
      const to=(n%360+360)%360,delta=(to-bearing+540)%360-180;
      if(!liveMotion||!active||reduced()){turnTween=null;bearing=to;}
      else if(Math.abs(delta)<.5){turnTween=null;bearing=to;}
      else if(turnTween?.to===to)return;
      else turnTween={to,from:bearing,delta,at:clock()};
      schedule();
    },
    fit(points,{bottom=0,top=0,maxZoom=17,animated=false}={}){
      if(!points.length)return;
      const wasActive=active;active=true;navPoint=null;clearGuide();navY=.5;
      const w=surface.clientWidth,h=surface.clientHeight;
      if(!w||!h)return;
      const prior=zoom;
      const areaWidth=Math.max(70,w-70),areaHeight=Math.max(90,h-top-bottom-65);
      for(zoom=maxZoom;zoom>11;zoom-=(liveMotion&&maxZoom!==17?.25:1)){
        const xs=points.map(p=>pixel(p).x),ys=points.map(p=>pixel(p).y);
        if(Math.max(...xs)-Math.min(...xs)<=areaWidth&&Math.max(...ys)-Math.min(...ys)<=areaHeight)break;
      }
      zoom=Math.max(11,zoom);
      const xs=points.map(p=>pixel(p).x),ys=points.map(p=>pixel(p).y);
      const offset=liveMotion?clamp(bottom-top,-h*.52,h*.52):bottom-top;
      const to=bounded(point({x:(Math.max(...xs)+Math.min(...xs))/2,y:(Math.max(...ys)+Math.min(...ys)+offset)/2}));
      if(liveMotion&&animated&&wasActive&&!reduced()){
        const z1=zoom;zoom=prior;
        if(same(cameraTween?.to??center,to)&&(cameraTween?.z1??zoom)===z1)return;
        cameraTween={from:center,to,z0:prior,z1,at:clock()};schedule();
      }else{cameraTween=null;change(to);}
    },

    pointAt(x,y){
      return bounded(at(x,y));
    },
    resumePointer(e){if(smoothZoom)beginPointer({...e,button:0});},
    retry(){
      for(const tileSet of [tilesOnScreen,fallbackTiles,recentTiles]){for(const img of tileSet.values())img.remove();tileSet.clear();}
      schedule();
    },
    zoom(n){if(active&&canZoom()){if(liveMotion){stopCamera();onPan();}zoom=clamp(zoom+n,smoothZoom?11:15,zoomMaximo);schedule();}}
  };
}
