import http from 'node:http';
import {createReadStream,existsSync,statSync} from 'node:fs';
import path from 'node:path';
const root=path.resolve('dist');
const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.woff2':'font/woff2','.ico':'image/x-icon','.txt':'text/plain'};
http.createServer((req,res)=>{
  let file;
  try { file=path.resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname)); } catch {return res.writeHead(400).end();}
  if(file!==root && !file.startsWith(root+path.sep)) return res.writeHead(403).end();
  if(existsSync(file)&&statSync(file).isDirectory()) file=path.join(file,'index.html');
  if(!existsSync(file)||!statSync(file).isFile()) return res.writeHead(404).end();
  res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});
  createReadStream(file).pipe(res);
}).listen(Number(process.env.PORT||3000),'127.0.0.1',()=>console.log('PokeDecks http://127.0.0.1:'+(process.env.PORT||3000)));

