import type {NextRequest} from 'next/server'

export function origemDiagnosticoDev(req:NextRequest){
  if(req.headers.get('sec-fetch-site')==='cross-site')return false
  try{
    // O endereço interno do Next pode diferir do host público do navegador.
    const origem=new URL(req.headers.get('origin')??'')
    const host=(req.headers.get('host')??req.nextUrl.host).toLowerCase()
    const local=process.env.NODE_ENV!=='production'&&['localhost','127.0.0.1','[::1]'].includes(origem.hostname)
    return origem.host===host&&(origem.protocol==='https:'||(origem.protocol==='http:'&&local))
  }catch{return false}
}
