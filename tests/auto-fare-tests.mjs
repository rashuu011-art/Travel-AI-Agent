// Run only against a fresh disposable demo DB with AUTO_FARE_DEMO=on.
// Does not delete data. Uses Amara's configured demo password.
try { process.loadEnvFile(".dev.vars"); } catch {}
const base=process.env.BASE||"http://localhost:8787";
const password=process.env.AMARA_PASSWORD;
if(!password) throw Error("Configure AMARA_PASSWORD first");
const health=await (await fetch(base+"/api/health")).json();
if(!health.autoFareDemo) throw Error("Set AUTO_FARE_DEMO=on and restart Wrangler");
const login=await fetch(base+"/api/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({customerId:"cust-amara",password})});
if(!login.ok) throw Error("Login failed");
const cookie=login.headers.get("set-cookie").split(";")[0];
const headers={"content-type":"application/json",cookie};
const conv="auto-test-"+crypto.randomUUID();
let pass=0,fail=0;
function check(label,value){console.log((value?"PASS ":"FAIL ")+label);value?pass++:fail++}
async function post(path,data={}){const r=await fetch(base+path,{method:"POST",headers,body:JSON.stringify({conversationId:conv,...data})});return {status:r.status,body:await r.json()}}
async function save(flightId){return post("/api/trips/new/save",{flightId,hotelId:"HT-1"})}
async function review(id){return post("/api/trips/"+id+"/approve-request")}
async function book(id,approvalToken){return post("/api/trips/"+id+"/book",{approvalToken})}
for(const [id,delta] of [["FL-103",40],["FL-101",-20],["FL-102",0]]){
 const saved=await save(id);if(!saved.body.tripId)throw Error(JSON.stringify(saved));
 const old=saved.body.flight.price;
 const first=await review(saved.body.tripId);
 if(delta){
   check(id+" first review automatically changes fare by "+delta,first.status===409&&first.body.error==="FARE_CHANGED"&&first.body.oldPrice===old&&first.body.newPrice===old+delta&&!first.body.approvalToken);
   const rejected=await book(saved.body.tripId,"fake");
   check(id+" stale trip cannot book",rejected.status===403);
   const fresh=await save(id);
   check(id+" fresh trip uses current fare",fresh.body.flight?.price===old+delta);
   const current=await review(fresh.body.tripId);
   check(id+" fresh review has approval token",!!current.body.approvalToken);
   const booked=await book(fresh.body.tripId,current.body.approvalToken);
   check(id+" fresh booking succeeds after explicit approval",booked.body.status==="booked");
 }else{
   check(id+" unchanged fare issues approval",first.body.flight?.price===old&&!!first.body.approvalToken);
   const booked=await book(saved.body.tripId,first.body.approvalToken);
   check(id+" unchanged fare books after approval",booked.body.status==="booked");
 }
}
const audit=await (await fetch(base+"/api/audit?conversationId="+conv,{headers})).json();
check("automatic fare decisions are audited",audit.filter(x=>x.event==="AUTO_DEMO_FARE").length===3);
await post("/api/logout");
console.log("\n"+pass+" passed, "+fail+" failed");process.exitCode=fail?1:0;
