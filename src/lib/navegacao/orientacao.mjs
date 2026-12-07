'use strict';
function pilotMeters(a,b){
 const mid=(a[1]+b[1])*.5*Math.PI/180;
 return Math.hypot((b[0]-a[0])*Math.cos(mid)*111195,(b[1]-a[1])*111195);
}
export function pilotGuidance(route,accuracy,origin){
 const shape=route?.shape??[], junctions=new Set(route?.junctions??[]);
 if(shape.length<2||!Number.isFinite(accuracy)||accuracy<0||accuracy>35||(!origin&&route.origin_offset>Math.max(20,accuracy))){
   return {title:'Siga a linha azul',detail:'GPS sem precisão suficiente para indicar uma curva.'};
 }
 const distances=[0];
 for(let i=1;i<shape.length;i++)distances.push(distances.at(-1)+pilotMeters(shape[i-1],shape[i]));
 let progress=0;
 if(origin){
   const factor=Math.cos(origin.lat*Math.PI/180)*111195;
   let nearest=Infinity;
   for(let i=1;i<shape.length;i++){
     const [a,b]=[shape[i-1],shape[i]];
     const x=(a[0]-origin.lon)*factor,y=(a[1]-origin.lat)*111195;
     const dx=(b[0]-a[0])*factor,dy=(b[1]-a[1])*111195,ss=dx*dx+dy*dy;
     if(ss<.01)continue;
     const t=Math.max(0,Math.min(1,-(x*dx+y*dy)/ss));
     const gap=Math.hypot(x+t*dx,y+t*dy);
     if(gap<nearest){nearest=gap;progress=distances[i-1]+t*(distances[i]-distances[i-1]);}
   }
   if(nearest>Math.min(30,Math.max(14,accuracy+6)))return {title:'Confira o trajeto',detail:'GPS fora da linha. Sem indicação de curva.'};
 }
 const near=Math.max(10,Math.ceil(accuracy/10)*10);
 const format=m=>{const step=accuracy>20?25:10;return Math.max(step,Math.round(m/step)*step)+' m';};
 for(let i=1;i<shape.length-1;i++){
   const remaining=distances[i]-progress;
   if(!junctions.has(i)||remaining<-3)continue;
   let l=i-1,r=i+1;
   while(l>0&&distances[i]-distances[l]<12)l--;
   while(r<shape.length-1&&distances[r]-distances[i]<12)r++;
   if(distances[i]-distances[l]<4||distances[r]-distances[i]<4)continue;
   const [a,b,c]=[shape[l],shape[i],shape[r]],k=Math.cos(b[1]*Math.PI/180);
   const u=[(b[0]-a[0])*k,b[1]-a[1]],v=[(c[0]-b[0])*k,c[1]-b[1]];
   const angle=Math.atan2(u[0]*v[1]-u[1]*v[0],u[0]*v[0]+u[1]*v[1])*180/Math.PI;
   if(Math.abs(angle)<42)continue;
   if(remaining>150)return {title:'Siga em frente',detail:'Próxima mudança em cerca de '+format(remaining)+'.'};
   if(Math.abs(angle)>150)return {title:'Confira a próxima mudança',detail:'Há uma mudança de direção à frente.'};
   const direction=angle>0?'left':'right',title=direction==='left'?'Vire à esquerda':'Vire à direita';
   const meters=Math.max(0,remaining);
   return {title,detail:meters<=near?'Na próxima esquina.':'Em cerca de '+format(meters)+'.',
     distance:meters<=near?'Na próxima esquina':format(meters),direction,meters,corner:b,
     speech:meters<=near?title+' na próxima esquina.':'Em cerca de '+format(meters).replace(' m',' metros')+', '+title.toLowerCase()+'.'};
 }
 return {title:'Siga a linha azul',detail:'Até o fim do trecho mapeado.'};
}


export function pilotVoice(button,{host=window,onUnavailable=()=>{},onToggle=()=>{},now=()=>Date.now()}={}){
 const synth=host.speechSynthesis,Utterance=host.SpeechSynthesisUtterance;
 const supported=Boolean(synth&&typeof Utterance==='function'&&typeof synth.speak==='function'&&typeof synth.cancel==='function');
 let enabled=false,active=null,cue=null,spoken=[],lastAt=-Infinity;
 const label=()=>{
   button.setAttribute('aria-pressed',String(enabled));
   button.textContent=enabled?'Voz ligada':'Voz desligada';
   button.disabled=!supported;
   button.hidden=!supported;
 };
 const cancel=()=>{if(active){active=null;synth.cancel();}};
 function say(text){
   if(!enabled||!text)return;
   const message=new Utterance(text);
   message.lang='pt-BR';message.rate=.98;
   const voices=typeof synth.getVoices==='function'?synth.getVoices():[];
   const local=voices.find(v=>v.localService&&v.lang.toLowerCase()==='pt-br');
   if(local)message.voice=local;
   message.onend=()=>{if(active===message)active=null;};
   const failure=()=>{if(active===message){active=null;enabled=false;label();onUnavailable();}};
   message.onerror=failure;
   active=message;
   try{synth.speak(message);}catch{failure();}
 }
 function announce(){
   if(!enabled||!cue?.speech||cue.meters>115||now()-lastAt<2800||
       spoken.some(p=>p.direction===cue.direction&&pilotMeters(p.corner,cue.corner)<22))return false;
   cancel();spoken=[...spoken.slice(-11),{corner:cue.corner,direction:cue.direction}];
   lastAt=now();say(cue.speech);return true;
 }
 const toggle=()=>{
   if(!supported)return;
   enabled=!enabled;label();onToggle();
   if(!enabled){cancel();return;}
   if(!announce())say('Orientação por voz ativada.');
 };
 button.addEventListener('click',toggle);
 label();
 return {
   update(next){
     if(!next?.speech){cue=null;cancel();return;}
     cue=next;announce();
   },
   suspend(){cue=null;cancel();},
   reset(){cue=null;spoken=[];lastAt=-Infinity;cancel();},
   close(){cue=null;enabled=false;spoken=[];lastAt=-Infinity;cancel();label();button.removeEventListener('click',toggle);}
 };
}
