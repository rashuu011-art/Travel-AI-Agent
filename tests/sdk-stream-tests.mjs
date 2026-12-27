import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import { build } from "esbuild";
import { mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const buildDir=resolve(".wrangler/sdk-test-"+crypto.randomUUID());
await mkdir(buildDir,{recursive:true});
try {
await build({entryPoints:["src/index.ts","src/hotel-mcp.ts"],outdir:buildDir,bundle:true,platform:"browser",format:"esm",outExtension:{".js":".mjs"},logLevel:"silent"});
const worker=(await import(pathToFileURL(resolve(buildDir,"index.mjs")).href)).default;
const mcp=(await import(pathToFileURL(resolve(buildDir,"hotel-mcp.mjs")).href)).default;
const db=new DatabaseSync(':memory:');
const DB={prepare(sql){let args=[];const stmt=db.prepare(sql);const w={bind(...a){args=a;return w},async run(){return stmt.run(...args)},async first(){return stmt.get(...args)??null},async all(){return {results:stmt.all(...args)}}};return w}};
let nextTool=null, calls=0, responseNo=0, generalGate=null;
const enc=new TextEncoder();
globalThis.fetch=async req=>{
 assert.match(req.url,/openrouter\.ai\/api\/v1\/responses/);
 calls++;
 const body=await req.json();
 const tool=nextTool;nextTool=null;
 const output=tool?[{type:'function_call',id:'fc_'+calls,call_id:'call_'+calls,name:tool.name,arguments:JSON.stringify(tool.args),status:'completed'}]:[{type:'message',id:'msg_'+calls,role:'assistant',status:'completed',content:[{type:'output_text',text:'Pack light.',annotations:[]}]}];
 const response={id:'resp_'+(++responseNo),object:'response',created_at:1,completed_at:2,error:null,frequency_penalty:0,incomplete_details:null,instructions:null,metadata:null,model:body.model,output,parallel_tool_calls:false,presence_penalty:0,status:'completed',temperature:0,tool_choice:'auto',tools:body.tools??[],top_p:1};
 const item=output[0],event=e=>enc.encode('event: '+e.type+'\ndata: '+JSON.stringify(e)+'\n\n');
 if(!tool && generalGate) {
  const gate=generalGate;generalGate=null;
  return new Response(new ReadableStream({async start(c){
   c.enqueue(event({type:'response.output_text.delta',sequence_number:1,output_index:0,content_index:0,item_id:item.id,logprobs:[],delta:'Pack '}));
   await gate;
   c.enqueue(event({type:'response.output_text.delta',sequence_number:2,output_index:0,content_index:0,item_id:item.id,logprobs:[],delta:'light.'}));
   c.enqueue(event({type:'response.output_item.done',sequence_number:3,output_index:0,item}));
   c.enqueue(event({type:'response.completed',sequence_number:4,response}));
   c.enqueue(enc.encode('data: [DONE]\n\n'));c.close();
  }}),{headers:{'Content-Type':'text/event-stream'}});
 }
 const events=output.map((item,i)=>({type:'response.output_item.done',sequence_number:i+1,output_index:i,item}));
 events.push({type:'response.completed',sequence_number:events.length+1,response});
 return new Response(events.map(e=>'event: '+e.type+'\ndata: '+JSON.stringify(e)+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
};
const env={DB,HOTEL_MCP:{fetch:req=>mcp.fetch(req)},OPENROUTER_API_KEY:'mock-test-key',MODEL:'openrouter/free',AMARA_PASSWORD:'OnlyMockPasswordAmara',BEN_PASSWORD:'OnlyMockPasswordBen'};
const login=await worker.fetch(new Request('http://local.test/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({customerId:'cust-amara',password:env.AMARA_PASSWORD})}),env);
const cookie=login.headers.get('set-cookie').split(';')[0];
const headers={'content-type':'application/json',cookie};
const chatReq=message=>worker.fetch(new Request('http://local.test/api/chat',{method:'POST',headers,body:JSON.stringify({conversationId:'test-sdk',message})}),env);
async function chat(message,tool,args){
 nextTool={name:tool,args};
 const r=await chatReq(message);
 const events=(await r.text()).split('\n\n').filter(x=>x.startsWith('data: ')).map(x=>JSON.parse(x.slice(6)));
 assert(events.some(e=>e.type==='audit'&&e.entry.event==='MODEL_TOOL_CALL'),JSON.stringify(events));
 return events;
}
assert((await chat('Search flights from London to Paris','search_flights',{from:'LHR',to:'CDG'})).some(e=>e.type==='search_results'));
const saved=await chat('Save FL-103 with HT-1','save_trip',{flightId:'FL-103',hotelId:'HT-1'});
const tripId=saved.find(e=>e.type==='trip_saved').trip.tripId;
const approval=await chat('Book '+tripId,'book_trip',{tripId});
assert.equal(approval.find(e=>e.type==='approval_card').data.total,242);
assert.equal(db.prepare('SELECT status FROM trips WHERE id=?').get(tripId).status,'pending_approval');
console.log('PASS actual SDK search/save/book callbacks with mock provider');
let release; generalGate=new Promise(r=>release=r);
const response=await chatReq('Give me one packing tip.');
const reader=response.body.getReader();let buffer='';
try {
 for(;;){const result=await Promise.race([reader.read(),new Promise((_,reject)=>setTimeout(()=>reject(Error('No live delta before release')),3000))]);if(result.done)throw Error('closed too soon');buffer+=new TextDecoder().decode(result.value);if(buffer.includes('"type":"token","text":"Pack "'))break;}
 assert(!buffer.includes('"text":"light."'));
 console.log('PASS first model text delta reached UI before provider completed');
}finally{release();}
while(true){const item=await reader.read();if(item.done)break;buffer+=new TextDecoder().decode(item.value)}
assert(buffer.includes('"text":"light."'));assert(buffer.includes('FINAL_REPLY'));console.log('PASS complete model stream and final reply audited');

} finally { await rm(buildDir,{recursive:true,force:true}); }
