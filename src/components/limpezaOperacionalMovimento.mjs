/* Um gesto breve por cena. O JPG/WebP aprovado não muda e fica como alternativa. */
export const gestos = {
  pix:       [.75,.48,.15,.30, .006,-.013,-.085],
  novo:      [.44,.29,.17,.23, .015,-.018, .052],
  cozinha:   [.49,.57,.23,.25, .019,-.006, .024],
  cozRetira: [.58,.62,.24,.23, .013, .014,-.018],
  cozSalao:  [.52,.57,.22,.26, .020,-.008, .015],
  rota:      [.53,.51,.24,.23, .021, .002, .023],
  retirada:  [.48,.58,.22,.27,-.019, .002,-.022],
  salao:     [.50,.61,.24,.24, .007, .018,-.016],
  cancelar:  [.60,.62,.18,.22, .009, .011, .040],
  problema:  [.64,.43,.19,.25, .004,-.016,-.043],
  avisar:    [.34,.51,.18,.24, .006,-.016,-.049],
};
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
export function intensidade(t) {
  const a=Math.sin(Math.PI*clamp(t,0,1));
  return a*a;
}
export function zona([x,y,rx,ry,dx,dy,giro],w,h) {
  const cx=x*w,cy=y*h,a=rx*w,b=ry*h;
  const x0=Math.max(0,Math.floor(cx-a)),y0=Math.max(0,Math.floor(cy-b));
  const width=Math.min(w,Math.ceil(cx+a))-x0,height=Math.min(h,Math.ceil(cy+b))-y0;
  const mx=new Float32Array(width*height),my=new Float32Array(width*height);
  for(let j=0,i=0;j<height;j++)for(let k=0;k<width;k++,i++){
    const ox=x0+k-cx,oy=y0+j-cy;
    const q=Math.max(0,1-(ox/a)**2-(oy/b)**2),f=q*q;
    mx[i]=(dx*w-oy*giro)*f;my[i]=(dy*h+ox*giro)*f;
  }
  return {x0,y0,width,height,mx,my};
}
function deformar(original,destino,z,w,h,m){
  const {x0,y0,width,height,mx,my}=z;
  for(let y=0,j=0;y<height;y++)for(let x=0;x<width;x++,j++){
    const sx=clamp(x0+x-m*mx[j],0,w-1),sy=clamp(y0+y-m*my[j],0,h-1),ix=Math.floor(sx),iy=Math.floor(sy);
    const tx=sx-ix,ty=sy-iy,l=(iy*w+ix)*4,r=l+(ix<w-1?4:0),b=iy<h-1?w*4:0,k=j*4;
    for(let c=0;c<4;c++){
      const a=original[l+c]*(1-tx)+original[r+c]*tx;
      const d=original[l+b+c]*(1-tx)+original[r+b+c]*tx;
      destino[k+c]=a*(1-ty)+d*ty;
    }
  }
}
export function animarIlustracao(img) {
  const gesto=gestos[img?.dataset.ilustracao],pouco=window.matchMedia?.('(prefers-reduced-motion: reduce)');
  if(!gesto||pouco?.matches||document.hidden)return;
  const iniciar=()=>{
    if(!img.isConnected||!img.naturalWidth||pouco?.matches||document.hidden)return;
    const camada=document.createElement('canvas');
    camada.className='story-arte cena-animada';camada.setAttribute('aria-hidden','true');
    const w=480,h=Math.max(1,Math.round(w*img.naturalHeight/img.naturalWidth));
    camada.width=w;camada.height=h;
    const ctx=camada.getContext('2d',{willReadFrequently:true});
    if(!ctx)return;
    try{
      ctx.drawImage(img,0,0,w,h);
      const original=ctx.getImageData(0,0,w,h).data;
      const z=zona(gesto,w,h),saida=ctx.createImageData(z.width,z.height);
      const inicio=performance.now();
      let ultimo=-Infinity;
      img.after(camada);img.classList.add('cena-em-movimento');
      const terminar=()=>{img.classList.remove('cena-em-movimento');camada.remove();};
      const desenhar=agora=>{
        const t=(agora-inicio)/1040;
        if(t>=1||!img.isConnected||pouco?.matches||document.hidden){terminar();return;}
        if(agora-ultimo>=30){
          ultimo=agora;
          deformar(original,saida.data,z,w,h,intensidade(t));
          ctx.putImageData(saida,z.x0,z.y0);
        }
        requestAnimationFrame(desenhar);
      };
      requestAnimationFrame(desenhar);
    }catch{/* Imagem estática continua disponível. */}
  };
  if(img.complete)iniciar();else img.addEventListener('load',iniciar,{once:true});
}
