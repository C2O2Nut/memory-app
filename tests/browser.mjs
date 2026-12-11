import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
const baseUrl = process.env.APP_URL || "http://localhost:3000";
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--no-sandbox"],
});
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
});
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
await page.goto(baseUrl);
await page.getByRole("heading", { name: "教材一覧", exact: true }).waitFor();
await page.screenshot({ path: "/tmp/memory-desktop.png", fullPage: true });
await page.getByRole("button", { name: "表示色を切り替える" }).last().click();
assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
await page.screenshot({ path: "/tmp/memory-dark.png", fullPage: true });
await page.reload();
assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
await page.getByRole("button", { name: "表示色を切り替える" }).last().click();
await page.getByRole("button", { name: "調整 ↗" }).first().click();
await page.getByText("○で絞る", { exact: true }).click();
await expect(page.getByText("○の数がいくつ以下")).toBeVisible();
assert.equal(
  await page.locator('input[name="filter"]:checked').inputValue(),
  "circle",
);
await page.getByRole("button", { name: "閉じる", exact: true }).click();

await page
  .getByRole("button", { name: "英単語の小さなノートを学習", exact: true })
  .click();
assert.equal(await page.locator("aside, nav").count(), 0);
const advance = page.locator(".study-advance");
const beforeReveal = await advance.boundingBox();
await page.getByRole("button", { name: "○3", exact: true }).click();
await page.getByRole("button", { name: "×4", exact: true }).click();
await expect(page.locator("main .circle .filled")).toHaveCount(3);
await expect(page.locator("main .cross .filled")).toHaveCount(4);
await advance.click();
const afterReveal = await advance.boundingBox();
assert.ok(Math.abs(beforeReveal.y - afterReveal.y) < 8);
assert.ok(await page.getByText("残り7問", { exact: true }).isVisible());
await page.getByRole("button", { name: "次の問題 →", exact: true }).click();
await page.getByRole("button", { name: "前の○×を編集", exact: true }).click();
await page.getByRole("button", { name: "前の問題の×2", exact: true }).click();
await expect(page.locator("dialog .cross .filled")).toHaveCount(2);
await page.getByRole("button", { name: "閉じる", exact: true }).click();
await page.getByRole("button", { name: "← 前の問題", exact: true }).click();
await expect(page.locator("main .cross .filled")).toHaveCount(2);
await page.getByRole("button", { name: "← 学習を中断", exact: true }).click();
await page.reload();
await page.getByRole("button", { name: "続きから", exact: true }).click();
await expect(page.locator("main .circle .filled")).toHaveCount(3);
await page.getByRole("button", { name: "← 学習を中断", exact: true }).click();
await page.getByRole("button", { name: "小テスト", exact: true }).click();
await page
  .getByRole("button", { name: "＋ テストを登録", exact: true })
  .click();
await page.getByLabel("テスト名", { exact: true }).fill("明日のテスト");
await page.getByLabel("英単語の小さなノート", { exact: true }).check();
await page
  .getByLabel("英単語の小さなノートの範囲", { exact: true })
  .fill("1-2, 5-6");
await page.getByRole("button", { name: "予定を保存", exact: true }).click();
await page.getByRole("button", { name: "学習する →", exact: true }).click();
await expect(page.locator("main .circle .filled")).toHaveCount(0);
assert.ok(await page.getByText("残り4問", { exact: true }).isVisible());
await page.getByRole("button", { name: "○2", exact: true }).click();
await page.getByRole("button", { name: "← 学習を中断", exact: true }).click();
await page.getByRole("button", { name: "⇄ データを移す", exact: true }).click();
await page
  .getByRole("button", { name: "○×の文字列を作る", exact: true })
  .click();
const code = await page.locator("#export-text").inputValue();
assert.ok(code.startsWith("YHK1."));
await page.getByRole("button", { name: "閉じる", exact: true }).click();
await page.getByRole("button", { name: "一覧", exact: true }).click();
await page.getByRole("button", { name: "＋ 教材を追加", exact: true }).click();
await page
  .getByRole("button", { name: "AIに渡す指示文を見る・コピーする →" })
  .click();
const aiGuide = await page.locator("#ai-guide").inputValue();
assert.ok(aiGuide.includes("coverage"));
assert.ok(aiGuide.includes("AI補足"));
assert.ok(aiGuide.includes("右ページ"));
await page.getByRole("button", { name: "教材を追加する", exact: true }).click();
await page
  .getByRole("button", { name: "JSONの見本を入れる", exact: true })
  .click();
const importData = JSON.parse(
  await page.locator("#import-form textarea").inputValue(),
);
importData.warnings = ["No. 3の解説が読めません"];
importData.decks[0].cards[0].explanation = "右ページの詳しい説明\n".repeat(30);
await page.locator("#import-form textarea").fill(JSON.stringify(importData));
await page.getByRole("button", { name: "内容を確認", exact: true }).click();
await expect(page.getByText("No. 3の解説が読めません")).toBeVisible();
await page
  .getByRole("button", { name: "この内容で取り込む", exact: true })
  .click();
await page
  .getByRole("heading", { name: "自分の単語帳", exact: true })
  .waitFor();
await page.getByRole("button", { name: "＋ 教材を追加", exact: true }).click();
const partial = {
  version: 1,
  type: "decks",
  decks: [
    {
      id: "separate-page",
      name: "追加分",
      mode: "flash",
      coverage: { start: 2, end: 2, pages: "p.13" },
      cards: [
        { id: "word-002", number: 2, question: "second", answer: "２番" },
      ],
    },
  ],
};
await page.locator("#import-form textarea").fill(JSON.stringify(partial));
await page
  .locator('#import-form select[name="target"]')
  .selectOption("my-book-001");
await page.getByRole("button", { name: "内容を確認", exact: true }).click();
await expect(page.getByText("追加 1問 · 同じ問題 0問")).toBeVisible();
await page
  .getByRole("button", { name: "この内容で取り込む", exact: true })
  .click();
await page
  .getByRole("button", { name: "自分の単語帳を学習", exact: true })
  .click();
await expect(page.getByText("残り2問", { exact: true })).toBeVisible();
await page.getByRole("button", { name: "← 学習を中断", exact: true }).click();

const other = await browser.newContext();
const otherPage = await other.newPage();
await otherPage.goto(baseUrl);
await otherPage
  .getByRole("button", { name: "⇄ データを移す", exact: true })
  .click();
await otherPage.locator("#marks-form textarea").fill(code);
await otherPage
  .getByRole("button", { name: "取り込み内容を確認", exact: true })
  .click();
await otherPage.getByRole("button", { name: "取り込む", exact: true }).click();
await otherPage
  .getByRole("button", { name: "英単語の小さなノートを学習", exact: true })
  .click();
await expect(otherPage.locator("main .circle .filled")).toHaveCount(3);
await otherPage
  .getByRole("button", { name: "← 学習を中断", exact: true })
  .click();
await otherPage.getByRole("button", { name: "小テスト", exact: true }).click();
await otherPage
  .getByRole("button", { name: "学習する →", exact: true })
  .click();
await expect(otherPage.locator("main .circle .filled")).toHaveCount(2);
await other.close();
await page
  .getByRole("button", { name: "英文法の基礎を学習", exact: true })
  .click();
await page.getByRole("button", { name: "goes", exact: true }).click();
await expect(
  page.getByRole("heading", { name: "goes", exact: true }),
).toBeVisible();
await expect(page.locator("main .circle .filled")).toHaveCount(0);
await page.getByRole("button", { name: "← 学習を中断", exact: true }).click();
await page.evaluate(() => navigator.serviceWorker.ready);
await context.setOffline(true);
await page.reload();
await page.getByRole("heading", { name: "教材一覧", exact: true }).waitFor();
await page
  .getByRole("button", { name: "自分の単語帳を学習", exact: true })
  .click();
await page.getByRole("button", { name: "タップして答えを見る" }).click();
await page.getByRole("heading", { name: "例", exact: true }).waitFor();
assert.ok(
  await page
    .locator(".answer")
    .evaluate((element) => element.scrollHeight > element.clientHeight),
);
await page.setViewportSize({ width: 390, height: 844 });
await page.screenshot({ path: "/tmp/memory-mobile.png", fullPage: true });
assert.ok(
  await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
);
await page.getByRole("button", { name: "← 学習を中断", exact: true }).click();
await page
  .getByRole("button", { name: "教材設定", exact: true })
  .last()
  .click();
await page.getByRole("button", { name: "教材を削除", exact: true }).click();
await expect(
  page.getByText("この教材の問題、○×、学習途中の記録を削除します。"),
).toBeVisible();
await page.getByRole("button", { name: "教材を削除する", exact: true }).click();
await expect(
  page.getByRole("heading", { name: "自分の単語帳", exact: true }),
).toHaveCount(0);
assert.deepEqual(errors, []);
await browser.close();
console.log(
  "Browser checks passed: marks, history, resume, disjoint test, isolation, import/export, offline, mobile.",
);
