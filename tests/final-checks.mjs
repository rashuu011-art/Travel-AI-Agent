// Final requirements: total quote, full reply trace, MCP handshake. Demo-only.
try{process.loadEnvFile(".dev.vars")}catch{}
const base=process.env.BASE||"http://127.0.0.1:8787";
const conv="final-check-"+crypto.randomUUID();
let pass=0,fail=0;
function check(name,ok){console.log((ok?"PASS ":"FAIL ")+name);ok?pass++:fail++}
async function request(path,body,headers={"content-type":"application/json"}){
 const res=await fetch(base+path,{method:"POST",headers,body:JSON.stringify(body)});
 return {status:res.status,body:await res.json().catch(()=>null),cookie:res.headers.get("set-cookie")};
}
const log=await request("/api/login",{customerId:"cust-amara",password:process.env.AMARA_PASSWORD});
if(log.status!==200)throw Error("Login failed");
const headers={"content-type":"application/json",cookie:log.cookie.split(";")[0]};
const chat=await fetch(base+"/api/chat",{method:"POST",headers,body:JSON.stringify({conversationId:conv,message:"Search flights from London to Paris with a hotel in Paris"})});
const events=(await chat.text()).split("\n\n").filter(s=>s.startsWith("data: ")).map(s=>JSON.parse(s.slice(6)));
const final=events.filter(e=>e.type==="token").map(e=>e.text).join("");
check("chat uses SSE and emits complete reply",chat.headers.get("content-type").includes("text/event-stream")&&!!final&&events.some(e=>e.type==="done"));
check("full final reply recorded",events.some(e=>e.type==="audit"&&e.entry.event==="FINAL_REPLY"&&e.entry.detail===final));
const result=events.find(e=>e.type==="search_results");
check("MCP returns two Paris hotels",result?.hotels?.length===2);
const saved=await request("/api/trips/new/save",{flightId:"FL-102",hotelId:"HT-1",conversationId:conv},headers);
const id=saved.body.tripId;
const approval=await request("/api/trips/"+id+"/approve-request",{conversationId:conv},headers);
const card=approval.body;
check("approval total equals flight plus one hotel night",card.total===card.flight.price+card.hotel.nightly&&!!card.approvalToken);
const booked=await request("/api/trips/"+id+"/book",{conversationId:conv,approvalToken:card.approvalToken},headers);
check("booking confirms exactly approved total",booked.body.status==="booked"&&booked.body.total===card.total);
const init=await request("/mcp",{jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-06-18",capabilities:{},clientInfo:{name:"test",version:"1.0.0"}}});
check("MCP initialization negotiates protocol",init.body.result?.protocolVersion==="2025-06-18");
const notify=await request("/mcp",{jsonrpc:"2.0",method:"notifications/initialized"});
check("MCP initialized notification accepted",notify.status===202);
const list=await request("/mcp",{jsonrpc:"2.0",id:2,method:"tools/list"});
check("MCP lists the hotel tool only",list.body.result?.tools?.length===1&&list.body.result.tools[0].name==="search_hotels");
const invalid=await request("/mcp",{jsonrpc:"2.0",id:3,method:"tools/call",params:{name:"search_hotels",arguments:{city:123}}});
check("MCP rejects malformed tool argument",invalid.body.error?.code===-32602);
await request("/api/logout",{},headers);
console.log("\n"+pass+" passed, "+fail+" failed");process.exitCode=fail?1:0;
