import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--enable-unsafe-swiftshader"],
});
const url = process.env.PREVIEW_URL || "http://127.0.0.1:3031";
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
  });
  if (process.env.LIVE_BASEMAP) {
    await page.goto(url);
    await page.waitForResponse(
      (r) =>
        r.url().startsWith("https://tile.openstreetmap.org/") &&
        r.status() === 200,
      { timeout: 25000 },
    );
    await page.waitForTimeout(1500);
    await page.screenshot({ path: "/tmp/saansplan-live.png" });
  }
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Exercise the network failure path without requesting third-party tiles during camera tests.
  await page.route("https://tile.openstreetmap.org/**", (r) => r.abort());
  await page.goto(url);
  await page.locator(".maplibregl-canvas").waitFor();
  await page
    .getByText("Street map unavailable. Showing cached pollution data.")
    .waitFor();
  await page.emulateMedia({colorScheme:"light"});
  const theme=page.getByRole("button",{name:"Dark mode",exact:true});
  await theme.click();
  assert.equal(await page.locator("html").getAttribute("data-theme"),"dark");
  await page.reload();
  await theme.waitFor();
  assert.equal(await theme.getAttribute("aria-pressed"),"true");
  await page.screenshot({path:"/tmp/saansplan-dark.png"});
  await theme.click();
  assert.equal(await page.locator("html").getAttribute("data-theme"),"light");
  const track=page.locator(".readings-track");
  const transform=await track.evaluate(el=>getComputedStyle(el).transform);
  await page.waitForFunction(value=>getComputedStyle(document.querySelector(".readings-track")).transform!==value,transform);
  await page.getByRole("button",{name:"Pause scrolling"}).click();
  assert.equal(await track.evaluate(el=>el.style.animationPlayState),"paused");
  await page.getByRole("button",{name:"Resume scrolling"}).click();
  await page.getByRole("button",{name:"Open locality bulletin"}).click();
  const bulletin=page.getByRole("dialog",{name:"Locality bulletin"});
  assert.equal(await bulletin.locator("tbody tr").count(),20);
  assert.ok(await bulletin.getByRole("link",{name:"Official CPCB dashboard"}).isVisible());
  await bulletin.getByRole("button",{name:"Close bulletin"}).click();
  const heading = page.locator(".detail h2");
  const canvas = page.locator(".maplibregl-canvas");
  await canvas.evaluate((c) => (c.dataset.instance = "original"));
  const pin = page.locator(".pin").filter({ hasText: "Anand Vihar" });
  const anchor = () => pin.evaluate((p) => p.parentElement.style.transform);
  const initial = await anchor();
  const debuggerSession = await page.context().newCDPSession(page);
  const canvasObject = await debuggerSession.send("Runtime.evaluate", {
    expression: "document.querySelector('.maplibregl-canvas')",
  });
  const listeners = async () => {
    const { listeners } = await debuggerSession.send(
      "DOMDebugger.getEventListeners",
      { objectId: canvasObject.result.objectId },
    );
    return listeners.map((l) => l.type).sort();
  };
  const initialListeners = await listeners();
  page.on("console", (msg) => {
    if (/layer.*already exists|duplicate layer/i.test(msg.text()))
      errors.push(msg.text());
  });

  for (let i = 0; i < 3; i++) {
    await page.getByRole("button", { name: "tomorrow", exact: true }).click();
    assert.equal(await page.locator(".reading strong").innerText(), "246");
    await page.getByRole("button", { name: "today", exact: true }).click();
  }
  assert.equal(await anchor(), initial);
  assert.deepEqual(await listeners(), initialListeners);
  const beforeWidth = (await canvas.boundingBox()).width;
  await page.getByRole("button", { name: "Hide insights" }).click();
  await page.waitForFunction(
    (w) => document.querySelector(".maplibregl-canvas").clientWidth > w,
    beforeWidth,
  );
  await page.getByRole("button", { name: "Show insights" }).click();
  await page.waitForFunction(
    (w) => document.querySelector(".maplibregl-canvas").clientWidth === w,
    beforeWidth,
  );
  await page.getByRole("button", { name: "Fullscreen", exact: true }).click();
  await page.waitForFunction(() => Boolean(document.fullscreenElement));
  assert.ok(await page.locator(".legend").isVisible());
  await page.getByRole("button", { name: "Fullscreen", exact: true }).click();
  await page.waitForFunction(() => !document.fullscreenElement);

  await page.getByRole("button", { name: "Map layers", exact: true }).click();
  const mapBox = await canvas.boundingBox();
  const clip = {
    x: Math.round(mapBox.x + mapBox.width * 0.45),
    y: Math.round(mapBox.y + mapBox.height * 0.55),
    width: 8,
    height: 8,
  };
  const beforeOpacity = await page.screenshot({ clip });
  await page.getByRole("slider").fill("0.68");
  await page.waitForTimeout(350);
  assert.notDeepEqual(await page.screenshot({ clip }), beforeOpacity);
  assert.equal(await page.getByRole("slider").inputValue(), "0.68");
  await page.getByRole("button", { name: "Close layers" }).click();
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await page.waitForFunction(
    (initial) =>
      document.querySelector(".chosen")?.parentElement.style.transform !==
      initial,
    initial,
  );
  await page.getByRole("button", { name: "Reset view" }).click();
  await page.getByRole("textbox", { name: "Search localities" }).fill("Dwarka");
  await page
    .locator(".results")
    .getByRole("button", { name: "Dwarka" })
    .click();
  assert.equal(await heading.innerText(), "Dwarka");
  await page.getByRole("button", { name: "View full forecast" }).click();
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Stations", exact: true }).click();
  await page.locator(".hotspots button").first().click();
  assert.equal(await heading.innerText(), "Anand Vihar");
  await page.getByRole("button", { name: "Surface", exact: true }).click();
  await page.getByRole("button", { name: "Reset view" }).click();
  await page.waitForFunction(
    () => Number(document.querySelector(".frame").dataset.zoom) === 9.5,
  );
  const region = await canvas.boundingBox();
  await page.mouse.click(
    region.x + region.width / 2,
    region.y + region.height / 2,
  );
  await page.getByRole("heading", { name: "Regional grid cell" }).waitFor();
  const todayCell = await page.locator(".reading strong").innerText();
  await page.getByRole("button", { name: "tomorrow", exact: true }).click();
  assert.notEqual(await page.locator(".reading strong").innerText(), todayCell);
  await page.getByRole("button", { name: "today", exact: true }).click();
  await page.getByRole("button", { name: "Zones", exact: true }).click();
  assert.equal(await canvas.getAttribute("data-instance"), "original");
  await page.getByRole("button", { name: "Reset view" }).click();
  await page.waitForFunction(
    () => Number(document.querySelector(".frame").dataset.zoom) === 9.5,
  );
  const box = await canvas.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  assert.ok(await heading.isVisible(), "center polygon must have area details");
  const centerArea = await heading.innerText();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    box.x + box.width / 2 + 72,
    box.y + box.height / 2 + 30,
    { steps: 16 },
  );
  await page.mouse.up();
  await page.mouse.click(
    box.x + box.width / 2 + 72,
    box.y + box.height / 2 + 30,
  );
  assert.equal(await heading.innerText(), centerArea);
  for (let i = 0; i < 9; i++) {
    const old = Number(await page.locator(".frame").getAttribute("data-zoom"));
    await page.getByRole("button", { name: "Zoom in", exact: true }).click();
    await page.waitForFunction(
      (old) => Number(document.querySelector(".frame").dataset.zoom) > old,
      old,
    );
  }
  assert.equal(
    Number(await page.locator(".frame").getAttribute("data-zoom")),
    18,
  );
  await page.getByRole("button", { name: "Reset view" }).click();
  await page.waitForFunction(
    () => Number(document.querySelector(".frame").dataset.zoom) === 9.5,
  );
  await page.mouse.click(box.x + 15, box.y + 100);
  await page
    .getByText("No reliable pollution estimate is available for this location.")
    .waitFor();
  await pin.click();
  assert.equal(await heading.innerText(), "Anand Vihar");
  await page.screenshot({ path: "/tmp/saansplan-desktop.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.getByRole("button", { name: "Dismiss area details" }).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: "/tmp/saansplan-mobile.png" });
  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  await mobile.route("https://tile.openstreetmap.org/**", (r) => r.abort());
  await mobile.goto(url);
  await mobile.locator(".pin").first().waitFor({ state: "attached" });
  const cdp = await mobile.context().newCDPSession(mobile);
  const touch = (type, touchPoints) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  const marker = mobile.locator(".chosen");
  const start = await marker.evaluate((p) => p.parentElement.style.transform);
  await touch("touchStart", [{ x: 160, y: 440 }]);
  await touch("touchMove", [{ x: 210, y: 460 }]);
  await touch("touchEnd", []);
  await mobile.waitForFunction(
    (start) =>
      document.querySelector(".chosen").parentElement.style.transform !== start,
    start,
  );
  await touch("touchStart", [
    { x: 145, y: 430 },
    { x: 205, y: 430 },
  ]);
  for (let i = 1; i <= 6; i++)
    await touch("touchMove", [
      { x: 145 - i * 7, y: 430 },
      { x: 205 + i * 7, y: 430 },
    ]);
  await touch("touchEnd", []);
  await mobile.waitForFunction(
    () => Number(document.querySelector(".frame").dataset.zoom) > 9.5,
  );
  await mobile.setViewportSize({ width: 844, height: 390 });
  await mobile.waitForFunction(
    () => document.querySelector(".maplibregl-canvas").clientWidth > 400,
  );
  await mobile
    .locator(".maplibregl-canvas")
    .evaluate((c) =>
      c.getContext("webgl2").getExtension("WEBGL_lose_context").loseContext(),
    );
  await mobile.locator("svg.offline").waitFor();
  await mobile.close();
  const fallback = await browser.newPage();
  await fallback.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type.includes("webgl") ? null : original.call(this, type, ...args);
    };
  });
  await fallback.goto(url);
  await fallback.locator("svg.offline").waitFor();
  await fallback
    .locator("svg.offline path[fill-rule]")
    .first()
    .dispatchEvent("click");
  assert.equal(
    await fallback.locator(".detail h2").innerText(),
    "Central Delhi",
  );
  await fallback.locator(".directory summary").click();
  assert.equal(await fallback.locator(".directory button").count(), 20);
  await fallback
    .locator(".directory button")
    .filter({ hasText: "ITO" })
    .click();
  assert.equal(await fallback.locator(".detail h2").innerText(), "ITO");
  const feed = await browser.newPage();
  await feed.route("https://tile.openstreetmap.org/**", (r) => r.abort());
  let unavailable = true;
  await feed.route("**/forecast.json", (r) =>
    unavailable
      ? r.fulfill({ status: 503, body: "" })
      : r.fulfill({
          json: {
            locations: [
              {
                id: "new",
                name: "Additional locality",
                coordinates: [77.2, 28.62],
                today: 65,
                tomorrow: null,
              },
            ],
            map_surfaces: null,
          },
        }),
  );
  await feed.goto(url);
  await feed.getByText("Forecast data is unavailable.").waitFor();
  unavailable = false;
  await feed.getByRole("button", { name: "Retry forecast" }).click();
  await feed
    .getByText("No supported surface available. Showing localities.")
    .waitFor();
  assert.equal(
    await feed.locator(".detail h2").innerText(),
    "Additional locality",
  );
  await feed.close();
  assert.deepEqual(errors, []);
  console.log(
    "Desktop, mobile width, forecast toggles, camera identity, opacity, search, station mode, hotspots, dialog, tile failure and WebGL fallback passed.",
  );
} finally {
  await browser.close();
}
