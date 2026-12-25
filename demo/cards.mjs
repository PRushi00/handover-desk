// The video's own pictures, in the sites' safety-sign look and their own font (Archivo, OFL):
// title card, end card and one transparent caption picture per cue.
//
//   node demo/cards.mjs [folder]      draws the two cards there (default tools/.tmp/video/cards) to look at
import { chromium } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FONT = readFileSync(path.join(HERE, "../sites/client-desk/fonts/archivo-latin.woff2")).toString("base64");
export const COLOURS = { yellow: "0xffc814", ink: "0x14130f" }; // as the sites' styles.css, for ffmpeg
const escape = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const sheet = (body, background = "#ffc814") => `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:Archivo;src:url(data:font/woff2;base64,${FONT}) format("woff2");font-weight:100 900;font-stretch:62% 125%}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1920px;height:1080px;overflow:hidden;background:${background};color:#14130f;font-family:Archivo,Arial,sans-serif}
h1,h2,.head{font-weight:850;font-stretch:125%;letter-spacing:-.02em;line-height:1.02}
.abs{position:absolute}
.logo{display:flex;align-items:center;gap:22px;font-size:44px}
.tile{position:absolute;width:560px;height:250px;border-radius:14px;background:#14130f;color:#ffc814;padding:28px 36px;font-size:32px;font-weight:700}
.tile b{position:absolute;left:36px;bottom:14px;font-size:136px;font-weight:850;font-stretch:125%;line-height:1}
.gap{background:none;border:6px dashed #14130f}
.fallen{background:#fff;color:#d3230f;transform:rotate(7deg)}
</style>${body}`;

const logo = `<svg viewBox="0 0 30 30" width="60" height="60" fill="#14130f"><rect y="4" width="8" height="22" rx="1.5"/><rect x="10" y="4" width="8" height="22" rx="1.5"/><rect x="20.5" y="4" width="8" height="22" rx="1.5" fill="#d3230f" transform="rotate(12 24.5 15)"/></svg>`;
const tile = (x, y, label, number, cls = "") => `<div class="tile ${cls}" style="left:${x}px;top:${y}px">${label}<b>${number}</b></div>`;

// 103 is already out of its place: the first frame says what is wrong.
const title = sheet(`
<div class="abs logo head" style="left:96px;top:56px">${logo}Handover Desk</div>
<h1 class="abs" style="left:92px;top:170px;font-size:128px;width:1760px">They said the backup<br>plan works. Test it.</h1>
${tile(96, 520, "Came back", "101")}${tile(680, 520, "Came back", "102")}
<div class="tile gap" style="left:1264px;top:520px"></div>
${tile(1290, 630, "Missing", "103", "fallen")}
<p class="abs" style="left:96px;top:850px;font-size:46px;font-weight:650">The example companies and accounts are made up.</p>`);

// The story's happy end: all three accounts back.
const end = sheet(`
<div class="abs logo head" style="left:96px;top:56px;font-size:76px;gap:30px">${logo.replaceAll('"60"', '"96"')}Handover Desk</div>
<h1 class="abs" style="left:92px;top:200px;font-size:88px;width:1760px">Test the plan before you sign.</h1>
<p class="abs head" style="left:92px;top:340px;font-size:60px;white-space:nowrap;margin-top:-16px">handover-client-desk.vercel.app</p>
${tile(96, 430, "Came back", "101")}${tile(680, 430, "Came back", "102")}${tile(1264, 430, "Came back", "103")}
<p class="abs" style="left:96px;top:708px;width:1728px;font-size:44px;line-height:1.4;font-weight:600">Recovery steps adapted from the plan GitLab publishes for its own databases (MIT licence, Copyright GitLab, Inc.).<br>The companies and accounts are made up.</p>`);

/** Words for the yellow band at the bottom (y 936 to 1080). `chip` sits in the band above the caption line, `note` top right. */
const caption = (text, kind, top = 858) => sheet(kind === "note"
  ? `<p class="abs" style="right:24px;top:80px;background:#d3230f;color:#fff;font-size:30px;font-weight:700;padding:10px 18px;border-radius:6px">${escape(text)}</p>`
  : kind === "chip"
    ? `<p class="abs" style="left:50%;top:${top}px;transform:translateX(-50%);white-space:nowrap;background:#14130f;color:#fff;font-size:44px;font-weight:700;padding:8px 22px;border-radius:6px">${escape(text)}</p>`
    : `<div class="abs" style="left:0;bottom:0;width:1920px;height:144px;display:flex;align-items:center;justify-content:center;text-align:center;padding:0 60px;font-size:54px;line-height:1.14;font-weight:750;text-wrap:balance">${escape(text)}</div>`, "transparent");

/** Draws pictures with one browser: await draw(html, file). */
export async function painter() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  return {
    async draw(html, file) {
      await page.setContent(html);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: file, omitBackground: true });
    },
    close: () => browser.close(),
  };
}
// YouTube thumbnail, drawn at 1920x1080 and scaled to 1280x720.
const thumb = sheet(`
<div class="abs logo head" style="left:96px;top:56px;font-size:64px">${logo}Handover Desk</div>
<h1 class="abs" style="left:88px;top:196px;font-size:164px;width:1800px">Test the plan<br>before you sign.</h1>
${tile(96, 640, "Came back", "101")}${tile(680, 640, "Came back", "102")}
<div class="tile gap" style="left:1264px;top:640px"></div>
${tile(1290, 750, "Missing", "103", "fallen")}`);
export { title, end, caption, thumb };

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dir = path.resolve(process.argv[2] ?? "tools/.tmp/video/cards");
  mkdirSync(dir, { recursive: true });
  const p = await painter();
  await p.draw(title, path.join(dir, "title.png"));
  await p.draw(end, path.join(dir, "end.png"));
  await p.draw(thumb, path.join(dir, "thumbnail-1080.png")); // scale to 1280x720 for YouTube
  await p.close();
  console.log(`cards in ${dir}`);
}
