import assert from "node:assert/strict";

export async function checkCorrectionPage({
  command,
  waitFor,
  evaluate,
  resize,
  signIn,
  reviewerCookie,
  url,
}) {
  const has = (text) => "document.body?.innerText.includes(" + JSON.stringify(text) + ")";
  const click = async (text) => {
    const button =
      '[...document.querySelectorAll("button")].find(b=>b.innerText===' +
      JSON.stringify(text) +
      "&&b.matches(':enabled'))";
    await waitFor("!!" + button);
    await evaluate(button + ".click()");
  };
  const fill = (name, value) =>
    evaluate(`(()=>{
 const el=document.querySelector('[name="${name}"]');
 Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,${JSON.stringify(value)});
 el.dispatchEvent(new Event("input",{bubbles:true}));
 })()`);
  await command("Page.navigate", { url });
  await click("Request correction");
  await fill("amount", "23.501");
  await fill("reason", "Browser recount");
  await click("Submit request");
  await waitFor(has("USD allows"));
  await fill("amount", "23.50");
  // Simulate a conflict, then lose the response after the next successful commit.
  await evaluate(`(()=>{
 const original=window.fetch;
 let count=0;
 window.fetch=async function(input,options){
 if(String(input).includes("/bff/corrections/")&&options?.method==="POST"){
 if(++count===1)return new Response(null,{status:409});
 const result=await original(input,options);
 if(count===2&&result.ok)throw Error("Lost response");
 return result;
 }
 return original(input,options);
 };
 })()`);
  await click("Submit request");
  await waitFor(has("gift or wedding changed"));
  await click("Refresh gift");
  await click("Submit request");
  await click("Retry same action");
  await waitFor(has("independent, authorized reviewer"));
  assert.equal(await evaluate(has("Approve correction")), false);
  await signIn(reviewerCookie);
  await command("Page.navigate", { url });
  await waitFor(has("Approve correction"));
  for (const width of [375, 1600]) {
    await resize(width);
    assert.equal(
      await evaluate("document.documentElement.scrollWidth<=innerWidth"),
      true,
      "Correction overflow " + width,
    );
    for (const text of ["Original", "Proposed", "12.50 USD", "23.50 USD", "Browser recount"])
      assert.ok(await evaluate(has(text)), text);
  }
  await click("Reject correction");
  await waitFor(has("Enter a reason"));
  await click("Approve correction");
  await waitFor(has("APPROVED"));
  await waitFor('document.querySelector(".gift-view h2")?.innerText.includes("23.50 USD")');
  console.log(
    "PASS WG-S7-06 desktop and mobile comparison, validation, conflict, lost response and independent approval",
  );
}
