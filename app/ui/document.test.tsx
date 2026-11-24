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
    expect(html).toMatch(/id="studyDesktopActions"[^>]*aria-label="当前节点动作"[^>]*hidden[^>]*><\/section><div class="panel-top">/);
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
