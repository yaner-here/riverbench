"""Optional interaction tests for the local Study web application."""
from playwright.sync_api import expect, sync_playwright


def check_browser(url, chromium):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=chromium, args=["--no-sandbox"])
        page = browser.new_page()
        errors, posts = [], []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("request", lambda req: posts.append(req.url) if req.url.endswith("/api/solve") else None)
        page.goto(url)
        expect(page.locator("#pot")).to_have_text("3")
        expect(page.locator("#players .seat")).to_have_count(3)
        page.locator("#raises").select_option("0")
        page.locator("#iterations").fill("2")
        page.locator("#mode").select_option("cfr_plus")
        page.locator("#source").select_option("only")
        page.locator("#solve").click()
        expect(page.locator("#resultStatus")).to_have_text("离线缓存未命中")
        assert len(posts) == 0
        page.locator("#source").select_option("skip")
        page.locator("#solve").click()
        expect(page.locator("#resultStatus")).to_contain_text("本地计算")
        expect(page.locator("#result")).to_contain_text("NashConv")
        assert len(posts) == 1
        for source in ("only", "prefer"):
            page.locator("#source").select_option(source)
            page.locator("#solve").click()
            expect(page.locator("#resultStatus")).to_contain_text("离线缓存")
            assert len(posts) == 1
        page.get_by_role("button", name="跟注", exact=True).click()
        expect(page.locator("#actor")).to_contain_text("座位 1")
        page.get_by_role("button", name="跟注", exact=True).click()
        expect(page.locator("#actor")).to_contain_text("座位 2")
        page.get_by_role("button", name="过牌", exact=True).click()
        expect(page.locator("#deal")).to_be_visible()
        page.locator("#newcards").fill("2c 3d 7h")
        page.locator("#deal").click()
        expect(page.locator("#street")).to_have_text("翻牌")
        expect(page.locator("#board .card")).to_have_count(3)
        expect(page.locator("#pot")).to_have_text("6")
        page.locator("#mode").select_option("compact")
        page.locator("#source").select_option("skip")
        page.locator("#solve").click()
        expect(page.locator("#resultStatus")).to_contain_text("unsupported_mode")
        page.locator("#mode").select_option("single")
        page.locator("#solve").click()
        expect(page.locator("#resultStatus")).to_contain_text("翻后单街")
        expect(page.locator("#result")).to_contain_text("2 名对手")
        page.locator("#undo").click()
        expect(page.locator("#street")).to_have_text("翻前")
        expect(page.locator("#deal")).to_be_visible()
        page.locator("#seats").select_option("2")
        expect(page.locator("#players .seat")).to_have_count(2)
        expect(page.locator("#pot")).to_have_text("3")
        assert not errors, errors
        print(f"PASS Chromium {browser.version} Study actions, undo, seat selector, local solve, cache hit/miss/bypass, unsupported Compact")
        browser.close()
