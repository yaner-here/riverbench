import { expect, test } from 'bun:test';
import { router } from '../app/router.ts';

const visit = (route: string) => router.fetch(new Request('http://127.0.0.1'+route));

function section(html: string, id: string) {
  return html.match(new RegExp(`<section id="${id}"[^>]*>[\\s\\S]*?</section>`))?.[0] ?? '';
}

test('global Play exposes a distinct SSR lobby and three native radio previews', async () => {
  const response = await visit('/play');
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain('<title>对局大厅 · River Workbench</title>');
  expect(html).toMatch(/href="\/play"[^>]*aria-current="page"/);
  const play = section(html,'home');
  expect(play).toMatch(/^<section id="home" data-view="home"[^>]*class="rwp-play"/);
  expect(play).toContain('<legend class="visually-hidden">查看对局模式</legend>');
  for (const mode of ['competitive','casual','friends']) {
    expect(play).toMatch(new RegExp(`<input type="radio" name="play-mode" value="${mode}"`));
  }
  const selected = Array.from(play.matchAll(/<input type="radio"[^>]* checked[^>]*>/g));
  expect(selected).toHaveLength(1);
  expect(selected[0]?.[0]).toContain('value="competitive"');
  expect(play).toContain('此版本仅供离线训练，不提供在线匹配、好友房或排行榜。');
  expect(play).toMatch(/<button[^>]*disabled[^>]*aria-describedby="play-offline-note"[^>]*>Leaderboard<\/button>/);
  expect(play).not.toMatch(/https?:|<iframe|Practice Poker/);
});

test('local Play links reach genuine workflows without JavaScript; Practice Play remains separate', async () => {
  const play = section(await (await visit('/play')).text(),'home');
  expect(play).toMatch(/href="\/practice\/trainer"[^>]*class="rwp-play-start"[^>]*><span>开始本地训练<\/span>/);
  expect(play).toContain('href="/practice/sessions" aria-label="Match History：本地训练会话"');
  for (const subpage of ['trainer','sessions','play']) {
    const response = await visit('/practice/'+subpage);
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain('data-initial-page="practice"');
    expect(html).toContain(`data-initial-subpage="${subpage}"`);
    expect(section(html,'home')).toMatch(/^<section id="home" data-view="home" hidden/);
  }
});
