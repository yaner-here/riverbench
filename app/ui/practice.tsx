/** @jsxImportSource remix/component */
import type { Handle } from "remix/component";

export function PracticePage(handle: Handle<{ active: boolean }>) {
  return () => (
    <section id="practice" data-view="practice" hidden={!handle.props.active}>
      <div
        id="practiceTools"
        class="toolbar practice-tools flex flex-wrap items-center justify-end"
      >
        <button id="liveHistoryButton" type="button">
          连贯训练历史
        </button>
        <button id="returnLiveButton" type="button" hidden>
          返回连贯训练
        </button>
      </div>
      <div id="classicPractice" class="min-w-0"></div>
      <div id="livePractice" class="min-w-0" hidden></div>
    </section>
  );
}
