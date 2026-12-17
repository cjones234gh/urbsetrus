import puppeteer from "puppeteer-core";
const browser = await puppeteer.launch({
  executablePath: "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  headless: true,
  args: ["--disable-gpu", "--enable-unsafe-swiftshader", "--no-default-browser-check"],
});
const page = await browser.newPage();
await page.setViewport({ width: 900, height: 500 });
page.on("pageerror", (e) => console.log("[pageerror]", String(e)));
await page.goto("http://localhost:4173/?shot=aerial", { waitUntil: "networkidle2" });
await page.waitForFunction("window.__urbReady === true", { timeout: 120000, polling: 250 });
const info = await page.evaluate(() => {
  const w = window.__urb;
  const kids = w.scene.children.map((c) => ({
    type: c.type,
    name: c.name,
    mat: c.material ? c.material.type : null,
    ro: c.renderOrder,
    vis: c.visible,
    pos: c.position ? [c.position.x | 0, c.position.y | 0, c.position.z | 0] : null,
    uni: c.material && c.material.uniforms ? Object.keys(c.material.uniforms).slice(0, 6) : null,
  }));
  const info2 = w.renderer.info.render;
  return {
    cam: [w.camera.position.x | 0, w.camera.position.y | 0, w.camera.position.z | 0],
    camValid: [w.camera.position.x, w.camera.position.y, w.camera.position.z].every(Number.isFinite),
    fov: w.camera.fov,
    near: w.camera.near,
    far: w.camera.far,
    kids,
    calls: info2.calls,
    tris: info2.triangles,
    geoVertCount: (() => {
      const t = w.scene.children.find((c) => c.isMesh && c.geometry && c.geometry.index);
      return t ? t.geometry.attributes.position.count : -1;
    })(),
  };
});
console.log(JSON.stringify(info, null, 1));

// A/B the canvas buffer itself: hide the terrain, re-render, hash both frames.
const ab = await page.evaluate(() => {
  const w = window.__urb;
  const cv = document.getElementById("view");
  const before = cv.toDataURL().length;
  const beforeHash = (() => {
    const s = cv.toDataURL();
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return h;
  })();
  const t = w.scene.children.find((c) => c.isMesh && c.material.uniforms && c.material.uniforms.uFields);
  t.visible = false;
  w.renderer.render(w.scene, w.camera);
  const afterHash = (() => {
    const s = cv.toDataURL();
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return h;
  })();
  const infoA = w.renderer.info.render;
  return { before, beforeHash, afterHash, same: beforeHash === afterHash, calls: infoA.calls, tris: infoA.triangles };
});
console.log("AB:", JSON.stringify(ab));
await browser.close();
