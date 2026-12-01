// Run against the two-service preview. Set GEMINI_API_KEY="" when starting it
// to exercise rule-based advice/chat without an external generation request.
import assert from "node:assert/strict";
import {chromium} from "playwright-core";
const url=process.env.PREVIEW_URL || "http://127.0.0.1:3000";
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--disable-gpu"]});
try {
  const page=await browser.newPage({viewport:{width:1100,height:820}});
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  const forecastResponse=await page.request.get(url+"/api/engine/forecast",{timeout:65000});
  assert.equal(forecastResponse.status(),200);
  const f=await forecastResponse.json();
  assert.equal(f.location,"delhi");
  assert(["live_model","historical_replay"].includes(f.mode));
  assert(f.pm25.lower<=f.pm25.point && f.pm25.point<=f.pm25.upper);
  const evaluation=await (await page.request.get(url+"/api/engine/evaluation")).json();
  await page.goto(url+"/forecast");
  await page.getByRole("heading",{name:"Delhi city forecast"}).waitFor();
  const panel=page.locator("section").filter({has:page.getByRole("heading",{name:"Delhi city forecast"})});
  for(const metric of [f.aqi,f.pm25]) {
    await panel.getByText(metric.point+" "+metric.unit,{exact:true}).waitFor();
    await panel.getByText("90% prediction interval · "+metric.lower+"–"+metric.upper).waitFor();
  }
  await page.goto(url);
  const predictions = page.locator(".city-predictions");
  for (const [label, value] of [
    ["Predicted PM2.5", f.pm25.point+" "+f.pm25.unit],
    ["Predicted AQI", String(f.aqi.point)],
  ]) {
    const metric = predictions.locator("div").filter({hasText:label});
    await metric.locator("dd").waitFor();
    assert.equal((await metric.locator("dd").innerText()).trim(), value);
  }
  await page.getByTitle("Change area").click();
  await page.getByRole("dialog").getByRole("textbox").fill("Sirifort");
  await page.getByRole("dialog").getByRole("button",{name:/Sirifort/}).first().click();
  await page.locator(".weather-location").getByText(/Sirifort/).waitFor();
  assert.match(await page.locator(".forecast-glass").innerText(),/Delhi city/);
  await page.goto(url+"/trust");
  await page.getByText(String(evaluation.models.pm25.lightgbm.mae),{exact:true}).first().waitFor();
  if (f.mode==="live_model"){
    await page.goto(url+"/alerts");
    await page.getByText(new RegExp("Delhi city · "+f.target_date)).waitFor();
  }
  await page.goto(url+"/routine");
  await page.getByRole("button",{name:"Plan my day"}).click();
  await page.getByRole("heading",{name:/Delhi city ·/}).waitFor({timeout:65000});
  await page.getByRole("button",{name:"Ask SaansPlan"}).click();
  const dialog=page.getByRole("dialog",{name:"Ask SaansPlan"});
  await dialog.getByRole("textbox").fill("What is the Delhi city AQI forecast?");
  await dialog.getByRole("button",{name:"Send message"}).click();
  await dialog.getByText(/^Delhi city ·/).waitFor({timeout:65000});
  // The city service can return a dated replay when observations become old.
  await page.route("**/api/engine/forecast",r=>r.fulfill({json:{...f,mode:"historical_replay",target_date:"2025-12-14"}}));
  await page.goto(url+"/forecast");
  await page.getByText(/Historical replay ·/).waitFor();
  await page.unroute("**/api/engine/forecast");
  await page.route("**/api/engine/forecast",r=>r.fulfill({status:503,json:{error:"offline"}}));
  await page.goto(url+"/forecast");
  await page.getByRole("button",{name:"Retry forecast"}).waitFor();
  await page.unroute("**/api/engine/forecast");
  await page.getByRole("button",{name:"Retry forecast"}).click();
  await page.getByText(f.pm25.point+" "+f.pm25.unit,{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log("City forecast, intervals, locality isolation, scorecard, alerts, advice, chat, replay and outage recovery passed.",f.mode,f.target_date,"AQI",f.aqi.point,"PM2.5",f.pm25.point);
} finally {await browser.close();}
