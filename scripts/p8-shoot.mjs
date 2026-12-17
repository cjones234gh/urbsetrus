// One-off helper (phase 8): the remaining acceptance frames for the Done list.
import { spawnSync } from "node:child_process";

const G = {
  s1: "eyJ2IjoxLCJzZWVkIjoxLCJncm93dGgiOjU1LCJlY29ub215IjoiYmFsYW5jZWQiLCJnb3Zlcm5tZW50IjoibXVuaWNpcGFsIiwiYXJjaGl0ZWN0dXJlIjoiZWNsZWN0aWMiLCJuYXR1cmUiOjQ1LCJ0cmFuc3BvcnQiOiJ0cmFuc2l0IiwiaG91c2luZyI6Im1peGVkIn0",
  glass:
    "eyJ2IjoxLCJzZWVkIjoxLCJncm93dGgiOjYwLCJlY29ub215Ijoia25vd2xlZGdlIiwiZ292ZXJubWVudCI6Im11bmljaXBhbCIsImFyY2hpdGVjdHVyZSI6ImN1cnRhaW5fd2FsbCIsIm5hdHVyZSI6NTUsInRyYW5zcG9ydCI6InRyYW5zaXQiLCJob3VzaW5nIjoic29jaWFsX2RlbnNlIn0",
  garden:
    "eyJ2IjoxLCJzZWVkIjoxLCJncm93dGgiOjQwLCJlY29ub215IjoidG91cmlzbSIsImdvdmVybm1lbnQiOiJsb2NhbGlzdCIsImFyY2hpdGVjdHVyZSI6InRpbWJlciIsIm5hdHVyZSI6ODUsInRyYW5zcG9ydCI6IndhbGthYmxlIiwiaG91c2luZyI6ImdhcmRlbiJ9",
};

const jobs = [
  ["p8-y1-harbor", `?g=${G.s1}&at=1&shot=harbor`],
  ["p8-glass-skyline", `?g=${G.glass}&at=170&shot=skyline`],
  ["p8-garden-skyline", `?g=${G.garden}&at=170&shot=skyline`],
];

for (const [name, q] of jobs) {
  console.log(`[p8] ${name}`);
  const r = spawnSync(
    "node",
    ["scripts/shoot.mjs", `http://localhost:4173/${q}`, `artifacts/screenshots/${name}.png`, "1280", "720"],
    { stdio: "inherit" },
  );
  if (r.status !== 0) console.log(`[p8] ${name} FAILED`);
}
console.log("[p8] done");
