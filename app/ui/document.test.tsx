/** @jsxImportSource remix/component */
import { expect, test } from "bun:test";
import { renderToStream } from "remix/component/server";
import { WorkbenchDocument, type WorkbenchPage } from "./document.tsx";

const pages: WorkbenchPage[] = [
  "home",
  "study",
  "practice",
  "analyze",
  "tools",
];
const scripts = {
  href: "/assets/app/client/runtime.ts",
  preloads: ["/assets/npm/remix/component.js"],
  importMap: {
    imports: { "remix/component": "/assets/npm/remix/component.js" },
  },
};
const resolveClientEntry = async (
  _id: string,
  component: { name: string },
) => ({
  href: "/assets/app/client/navigation.tsx",
  exportName: component.name,
  preloads: [],
  importMap: { imports: {} },
});

test("all server routes expose exactly one workspace and preserve legacy island mounts", async () => {
  for (const page of pages) {
    const stream = renderToStream(
      <WorkbenchDocument page={page} subpage="example" />,
      { resolveClientEntry },
    );
    const html = await new Response(stream).text();
    expect(html).toContain(`data-initial-page="${page}"`);
    expect(html).toContain('data-initial-subpage="example"');
    for (const other of pages) {
      const section = html.match(
        new RegExp(`<section id="${other}"[^>]*>`),
      )?.[0];
      expect(section).toBeDefined();
      expect(section?.includes(" hidden")).toBe(other !== page);
    }
    for (const id of [
      "solver",
      "studyTabs",
      "studyDesktopContext",
      "studyDesktopActions",
      "turnStudy",
      "flopStudy",
      "classicPractice",
      "livePractice",
      "analysisImportDrawer",
      "analysisImportNote",
      "historyInput",
      "analysisRows",
      "analysisHandsSearch",
      "analysisSavedPanel",
      "analysisSaveFilter",
      "analysisApplyFilter",
      "equity",
      "icm",
      "globalNote",
    ])
      expect(html.match(new RegExp(`id="${id}"`, "g"))?.length).toBe(1);
    expect(html).toMatch(/<dialog[^>]*id="analysisImportDrawer"[^>]*aria-labelledby="analysisImportTitle"[^>]*>/);
    expect(html).not.toMatch(/<dialog[^>]*id="analysisImportDrawer"[^>]*\sopen[\s=>]/);
    expect(html).toMatch(/id="detailTabs"[^>]*>[\s\S]*?<div[^>]*id="studyDesktopContext"[^>]*hidden[^>]*><\/div><section[^>]*id="studyDesktopActions"[^>]*aria-label="当前节点动作"[^>]*hidden[^>]*><\/section><div(?=[^>]*class="detail-pad")(?=[^>]*id="detailBody")[^>]*>/);
    expect(html).toMatch(/<input name="board"[^>]*value="As Kd 7c 4h 2s"/);
    expect(html).toMatch(/<textarea name="oop"[^>]*>AKs, AKo, AQs,/);
  }
});

test("server document bootstraps the Remix client runtime before legacy islands", async () => {
  const stream = renderToStream(
    <WorkbenchDocument page="study" scriptEntry={scripts} nonce="fixture" />,
    { resolveClientEntry },
  );
  const html = await new Response(stream).text();
  expect(html).toContain('href="/assets/workbench.css"');
  expect(html).toContain('type="importmap" nonce="fixture"');
  expect(html).toContain(
    'rel="modulepreload" href="/assets/npm/remix/component.js"',
  );
  expect(html.indexOf('src="/assets/app/client/runtime.ts"')).toBeGreaterThan(
    0,
  );
  expect(html.indexOf('src="/app.js"')).toBeGreaterThan(
    html.indexOf('src="/assets/app/client/runtime.ts"'),
  );
  expect(html).toContain('src="/app.js" nonce="fixture"');
});

test("each Guide deep link renders standalone help and same-origin next steps before hydration", async () => {
  const { router } = await import("../router.ts");
  const groups = {
    study: ["研究指南", "/study/study", "选择局面、读取范围"],
    practice: ["训练指南", "/practice/trainer", "给范围里的牌型填写频率"],
    analyze: ["牌谱分析指南", "/analyze/hands", "导入牌谱并选择分析模型"],
  } as const;
  for (const page of Object.keys(groups) as Array<keyof typeof groups>) {
    const [title, backlink, step] = groups[page];
    const response = await router.fetch(new Request(`http://127.0.0.1/${page}/guide`));
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('data-initial-subpage="guide"');
    expect(html).toContain(`<title>${title} · River Workbench</title>`);
    expect(html).toContain('id="workbenchGuides">');
    const articles = [...html.matchAll(/<article[^>]*data-guide-group="([^"]+)"[^>]*>/g)];
    expect(articles.filter(([tag]) => !tag.includes(" hidden")).map((match) => match[1])).toEqual([page]);
    expect(html).toMatch(new RegExp(`<section id="${page}"[^>]* hidden`));
    expect(html).toContain(`id="guide-title-${page}" tabindex="-1">${title}</h1>`);
    const article = html.match(new RegExp(`<article[^>]*data-guide-group="${page}"[\\s\\S]+?</article>`))?.[0];
    expect(article).toContain(`data-guide-route="true" href="${backlink}"`);
    expect(article).toContain(step);
    expect((await router.fetch(new Request(`http://127.0.0.1${backlink}`))).status).toBe(200);
  }
  const asset = await router.fetch(new Request("http://127.0.0.1/assets/app/client/guide-content.ts"));
  expect(asset.status).toBe(200);
  expect(await asset.text()).toContain("isGuideGroup");
});

test("every local import of the workspace bootstrap is served by the real Remix router", async () => {
  const { router } = await import("../router.ts");
  const base = "http://127.0.0.1";
  const script = await router.fetch(new Request(base + "/app.js"));
  expect(script.status).toBe(200);
  const imports = [...(await script.text()).matchAll(/\bfrom\s*['"](\/[^'"]+)['"]/g)].map((match) => match[1]);
  expect(imports).toContain("/assets/app/client/analyze/review-notes.js");
  expect(imports).toContain("/assets/app/client/study/compare-ev.ts");
  for (const path of imports) {
    const response = await router.fetch(new Request(base + path));
    expect({ path, status: response.status }).toEqual({ path, status: 200 });
    expect(response.headers.get("content-type")).toMatch(/javascript/);
    await response.text();
  }
});
