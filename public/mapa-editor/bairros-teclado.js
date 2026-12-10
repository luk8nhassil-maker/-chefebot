'use strict';
(() => {
 const dialogs=[...new Set(['meta-dialog','delete-dialog','test-point-dialog'].map(id=>document.getElementById(id)).filter(Boolean))],viewport=window.visualViewport;
 if(!dialogs.length)return;
 let frame=0,restHeight=0,restWidth=0;
 const ids=new Set(['zone-name','fee','delete-password','delete-repeat','test-point-name']);
 function adjust(){
   frame=0;
   const field=document.activeElement, dialog=dialogs.find(d=>d.open);
   for(const d of dialogs)if(d!==dialog)d.removeAttribute('data-keyboard');
   const editing=Boolean(dialog&&ids.has(field?.id));
   const layoutHeight=Math.max(window.innerHeight,document.documentElement.clientHeight);
   const height=viewport?.height??window.innerHeight,width=viewport?.width??window.innerWidth;
   const top=Math.max(0,viewport?.offsetTop??0),scale=viewport?.scale??1;
   if(Math.abs(scale-1)>.05){dialog?.removeAttribute('data-keyboard');return;}
   if(!restHeight||Math.abs(width-restWidth)>48||!editing&&height>=layoutHeight-65){
     restHeight=height;restWidth=width;
   }
   const open=editing&&Math.max(restHeight,layoutHeight)-height>75;
   if(open){
     dialog.style.setProperty('--meta-top',Math.ceil(top+8)+'px');
     dialog.style.setProperty('--meta-visible',Math.max(1,Math.floor(height-16))+'px');
   }
   dialog?.toggleAttribute('data-keyboard',open);
   if(!editing)return;
   const input=field.getBoundingClientRect(), box=dialog.getBoundingClientRect();
   const low=Math.min(box.bottom,top+height)-10,high=Math.max(box.top,top)+10;
   if(low<=high)return;
   if(input.bottom>low)dialog.scrollTop+=Math.ceil(input.bottom-low);
   else if(input.top<high)dialog.scrollTop-=Math.ceil(high-input.top);
 }
 function queue(){if(!frame)frame=window.requestAnimationFrame(adjust);}
 for(const event of ['focusin','focusout'])document.addEventListener(event,queue);
 for(const dialog of dialogs)dialog.addEventListener('close',queue);
 window.addEventListener('resize',queue);
 viewport?.addEventListener('resize',queue);viewport?.addEventListener('scroll',queue);
 queue();
})();
