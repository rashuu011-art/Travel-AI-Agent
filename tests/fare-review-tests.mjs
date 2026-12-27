// Run on a disposable demo database. No real bookings or payment.
try { process.loadEnvFile(".dev.vars"); } catch {}
const base=process.env.BASE||"http://localhost:8787";
const conv="review-test-"+crypto.randomUUID();
let pass=0,fail=0;
function check(label,value){console.log((value?"PASS ":"FAIL ")+label);value?pass++:fail++}
async function login(customerId,password){
 const r=await fetch(base+"/api/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({customerId,password})});
 if(!r.ok)throw Error("Login failed: "+r.status);
 return {"content-type":"application/json",cookie:r.headers.get("set-cookie").split(";")[0]};
}
const a=await login("cust-amara",process.env.AMARA_PASSWORD);
const b=await login("cust-ben",process.env.BEN_PASSWORD);
async function post(path,data={},headers=a){const r=await fetch(base+path,{method:"POST",headers,body:JSON.stringify({conversationId:conv,...data})});return {status:r.status,body:await r.json()}}
const save=()=>post("/api/trips/new/save",{flightId:"FL-102",hotelId:"HT-1"});
const review=id=>post("/api/trips/"+id+"/approve-request");
const refresh=(id,q,headers=a)=>post("/api/trips/"+id+"/review-updated-fare",{expectedPrice:q.newPrice,expectedVersion:q.fareVersion},headers);
const book=(id,token)=>post("/api/trips/"+id+"/book",{approvalToken:token});
const move=delta=>post("/api/simulate-fare-change",{flightId:"FL-102",delta});
const s=await save(),id=s.body.tripId;
const original=await review(id);
check("original review has token",!!original.body.approvalToken);
await move(40);
const changed=await book(id,original.body.approvalToken);
check("old approval blocked at increased fare",changed.status===409&&changed.body.tripId===id&&changed.body.newPrice===s.body.flight.price+40&&!changed.body.approvalToken);
check("another customer cannot review updated fare",(await refresh(id,changed.body,b)).status===404);
check("missing quote rejected",(await post("/api/trips/"+id+"/review-updated-fare")).status===400);
await move(-20);
const stale=await refresh(id,changed.body);
check("changed quote must be reviewed again",stale.status===409&&stale.body.newPrice===changed.body.newPrice-20&&!stale.body.approvalToken);
const fresh=await refresh(id,stale.body);
check("same trip receives fresh approval at current fare",fresh.status===200&&fresh.body.tripId===id&&fresh.body.flight.price===stale.body.newPrice&&!!fresh.body.approvalToken&&fresh.body.approvalToken!==original.body.approvalToken);
check("old approval still invalid",(await book(id,original.body.approvalToken)).status===403);
check("updated fare cannot book without explicit approval",(await book(id)).status===403);
const booked=await book(id,fresh.body.approvalToken);
check("fresh approval books same trip",booked.status===200&&booked.body.tripId===id&&booked.body.status==="booked");
check("cannot refresh a confirmed trip",(await refresh(id,stale.body)).status===409);
check("new approval also single use",(await book(id,fresh.body.approvalToken)).status===403);
const audit=await (await fetch(base+"/api/audit?conversationId="+conv,{headers:a})).json();
check("updated fare review is audited",audit.some(x=>x.event==="UPDATED_FARE_REVIEWED"));
const s2=await save(); await move(-20); const drop=await review(s2.body.tripId);
check("decrease before review shows new quote",drop.status===409&&drop.body.newPrice===s2.body.flight.price-20);
const d=await refresh(s2.body.tripId,drop.body);
check("decrease creates fresh approval on same trip",d.body.tripId===s2.body.tripId&&d.body.flight.price===drop.body.newPrice&&!!d.body.approvalToken);
check("decrease booking succeeds after approval",(await book(s2.body.tripId,d.body.approvalToken)).body.status==="booked");
console.log("\n"+pass+" passed, "+fail+" failed");process.exitCode=fail?1:0;
