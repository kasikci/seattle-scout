import {createServer} from 'node:http';
import {refresh} from './outage-index.mjs';
import {readFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {extname} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';

const types={'.html':'text/html','.css':'text/css','.mjs':'text/javascript','.txt':'text/plain','.json':'application/json'};
const port=Number(process.argv[2]||18744);
const delay=Number(process.argv[3]||0);
const directory=process.argv[4]||'docs';
// For a local review, warm versioned shapes on page visits only. The serving
// path always uses a complete file and never waits on the upstream service.
let refreshing=false, nextRefresh=0;
function warmIndex() {
  if (refreshing || Date.now()<nextRefresh) return;
  refreshing=true;
  nextRefresh=Date.now()+300000;
  refresh(directory+'/outage-index.json')
    .catch(error=>console.warn('Kept previous power index:',error.message))
    .finally(()=>{refreshing=false;});
}
createServer(async(req,res)=>{
  try {
    const route=req.url.split('?')[0];
    const path=route==='/'?'/index.html':
      route==='/eastside/' || route==='/eastside'?'/eastside/index.html':route;
    const type=types[extname(path)];
    if (!type || !/^\/[a-zA-Z0-9._/-]+$/.test(path) || path.includes('..')) throw Error();
    if (path==='/index.html' && process.argv.includes('--refresh')) warmIndex();
    // Regional search files and the bookmark redirect are generated at pack time.
    const root=directory==='docs' && (path==='/eastside/index.html'||path.startsWith('/places/'))?'dist':directory;
    const raw=await readFile(root+path);
    const gzip=/\bgzip\b/.test(req.headers['accept-encoding']);
    const body=gzip?gzipSync(raw):raw;
    if (delay) await wait(delay);
    res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Content-Length':body.length,
      'Cache-Control':delay?'public,max-age=600':'no-store','Vary':'Accept-Encoding',
      ...(gzip?{'Content-Encoding':'gzip'}:{})});
    res.end(body);
  } catch {res.writeHead(404);res.end();}
}).listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port+'/ · '+delay+'ms simulated origin delay'));
