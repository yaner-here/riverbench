/** @jsxImportSource remix/component */
import type { ScriptEntry } from "remix/assets";
import type { Handle } from "remix/component";
import { ImportMap } from "remix/component/server";
import { WorkbenchNavigation } from "../client/navigation.tsx";
import { AnalyzePage } from "./analyze.tsx";
import { PracticePage } from "./practice.tsx";
import { StudyPage } from "./study.tsx";
import { ToolsPage } from "./tools.tsx";
import { WorkbenchGuide } from "./guide.tsx";
import { WorkbenchPlay } from "./play.tsx";
import { guides, isGuideGroup } from "../client/guide-content.ts";

export type WorkbenchPage = "home" | "study" | "practice" | "analyze" | "tools";

export interface WorkbenchDocumentProps {
  page?: WorkbenchPage;
  subpage?: string;
  styles?: string;
  scriptEntry?: ScriptEntry;
  nonce?: string;
}

const titles = {
  home: "对局大厅",
  study: "策略研究",
  practice: "学习与训练",
  analyze: "牌谱分析",
  tools: "权益与 ICM",
} satisfies Record<WorkbenchPage, string>;

function WorkbenchFooter() {
  return () => (
    <footer class="shell footer flex flex-wrap items-center justify-between gap-1.5">
      <span>RIVER WORKBENCH · 0.6</span>
      <span>仅用于离线学习与赛后复盘。与 River Workbench 无关联。</span>
      <span id="globalNote" role="status"></span>
    </footer>
  );
}

export function WorkbenchDocument(handle: Handle<WorkbenchDocumentProps>) {
  return () => {
    const {
      page = "study",
      subpage = "",
      styles = "/assets/workbench.css",
      nonce,
      scriptEntry,
    } = handle.props;
    const guide = subpage === "guide" && isGuideGroup(page) ? page : null;
    return (
      <html lang="zh-CN">
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width,initial-scale=1" />
          <meta
            name="description"
            content="独立、离线的德州扑克策略研究与训练。"
          />
          <title>{(guide ? guides[guide].title : titles[page]) + " · River Workbench"}</title>
          <link rel="stylesheet" href={styles} />
          {scriptEntry && (
            <>
              <ImportMap value={scriptEntry.importMap} nonce={nonce} />
              {scriptEntry.preloads.map((href) => (
                <link
                  key={href}
                  rel="modulepreload"
                  href={href}
                  nonce={nonce}
                />
              ))}
              <script
                type="module"
                src={scriptEntry.href}
                nonce={nonce}
              ></script>
            </>
          )}
          <script type="module" src="/app.js" nonce={nonce}></script>
        </head>
        <body
          class="min-h-screen"
          data-initial-page={page}
          data-initial-subpage={subpage}
        >
          <WorkbenchNavigation page={page} subpage={subpage} />
          <main class="shell mx-auto min-w-0">
            <section
              id="home"
              data-view="home"
              hidden={page !== "home"}
              class="rwp-play" aria-label="对局大厅"
            >
              <WorkbenchPlay />
            </section>
            <StudyPage active={!guide && page === "study"} />
            <PracticePage active={!guide && page === "practice"} />
            <AnalyzePage active={!guide && page === "analyze"} />
            <ToolsPage active={page === "tools"} />
            <WorkbenchGuide active={guide} />
          </main>
          <WorkbenchFooter />
        </body>
      </html>
    );
  };
}
