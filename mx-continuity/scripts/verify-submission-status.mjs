import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const source=fs.readFileSync(new URL("../assets/submission-status.js",import.meta.url),"utf8");
function run(receipt){
  const elements=Object.fromEntries(["heading","mark","detail","reference","next","return"].map(k=>[k,{textContent:k==="heading"?"No confirmed submission":"",hidden:true,focus(){}}]));
  vm.runInNewContext(source,{sessionStorage:{getItem:()=>JSON.stringify(receipt)},document:{getElementById:id=>elements[id]},Date});
  return elements;
}
const now=Date.now();
assert.equal(run(null).heading.textContent,"No confirmed submission");
assert.equal(run({kind:"support",ref:"TKT-ABC1234567",at:now-3600000}).heading.textContent,"No confirmed submission");
assert.equal(run({kind:"support",ref:"fake",at:now}).heading.textContent,"No confirmed submission");
const support=run({kind:"support",ref:"TKT-ABC1234567",at:now});
assert.equal(support.heading.textContent,"Support request successfully sent");
assert.equal(support.reference.textContent,"Tracking reference: TKT-ABC1234567");
assert.equal(support.return.href,"app/");
const inquiry=run({kind:"inquiry",ref:"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",at:now});
assert.equal(inquiry.heading.textContent,"Project inquiry successfully sent");
for(const [kind,ref] of [["support","TKT-ABC1234567"],["inquiry","bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"]]){
  const test=run({kind,ref,at:now,qa:true});
  assert.match(test.heading.textContent,/^Test /);
  assert.match(test.detail.textContent,/Sandbox test only/);
  assert.ok(test.reference.textContent.includes(ref));
  for(const bad of [{ref:[ref]},{qa:"true"},{at:now+60000}]){
    assert.equal(run({kind,ref,at:now,...bad}).heading.textContent,"No confirmed submission");
  }
}
console.log("Full-page confirmation: PASS");
