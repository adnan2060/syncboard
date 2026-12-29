/**
 * Captures the README screenshots by driving two real browser clients against a
 * running server, so every picture shows behaviour that actually happened:
 * one client adds and moves cards, the other sees it arrive.
 *
 *   node server/index.js &
 *   node scripts/screenshots.mjs
 */
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync } from 'node:fs';

const URL = process.env.URL || 'http://localhost:3000';
const OUT = 'docs/screenshots';
const CHROME =
  process.env.CHROME_PATH ||
  [
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].find((candidate) => existsSync(candidate));
mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb'],
});

async function openClient(name) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
  await page.goto(URL, { waitUntil: 'networkidle0' });
  await page.evaluate((value) => window.localStorage.setItem('syncboard:name', value), name);
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.card');
  return page;
}

async function addCard(page, columnTitle, title) {
  const index = await page.evaluate((columnTitle) => {
    const columns = [...document.querySelectorAll('.column')];
    return columns.findIndex((column) => column.querySelector('h2').textContent.trim().toLowerCase() === columnTitle.toLowerCase());
  }, columnTitle);
  const columns = await page.$$('.column');
  await (await columns[index].$('.add-button')).click();
  await page.type(`.column:nth-of-type(${index + 1}) .add-form input`, title, { delay: 12 });
  await page.keyboard.press('Enter');
  await sleep(350);
}

async function dragCard(page, cardTitle, columnTitle) {
  await page.evaluate(
    (cardTitle, columnTitle) => {
      const card = [...document.querySelectorAll('.card')].find((el) => el.innerText.includes(cardTitle));
      const column = [...document.querySelectorAll('.column')].find(
        (el) => el.querySelector('h2').textContent.trim().toLowerCase() === columnTitle.toLowerCase()
      );
      const dataTransfer = new DataTransfer();
      card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer }));
      const box = column.getBoundingClientRect();
      const options = { bubbles: true, dataTransfer, clientX: box.left + box.width / 2, clientY: box.bottom - 40 };
      column.dispatchEvent(new DragEvent('dragover', options));
      column.dispatchEvent(new DragEvent('drop', options));
    },
    cardTitle,
    columnTitle
  );
  await sleep(400);
}

const aarav = await openClient('Aarav');
const meera = await openClient('Meera');
await sleep(600);

// Two people edit the same board. Neither window ever refreshes.
await addCard(aarav, 'Backlog', 'Show who is on the board');
await addCard(aarav, 'In progress', 'Reconnect and resync the board');
await addCard(meera, 'Backlog', 'Colour the activity feed by person');
await dragCard(aarav, 'Persist every change to SQLite', 'Done');
await sleep(500);

await meera.screenshot({ path: `${OUT}/live-update.png` });
console.log('live-update.png');

// Meera opens a card: Aarav sees "Meera is editing..." on that card in real time.
await meera.evaluate(() => {
  const card = [...document.querySelectorAll('.card')].find((el) => el.innerText.includes('Wire up presence'));
  card.click();
});
await sleep(600);
await meera.screenshot({ path: `${OUT}/card-editor.png` });
await aarav.screenshot({ path: `${OUT}/live-editing.png` });
console.log('card-editor.png, live-editing.png');

await meera.keyboard.press('Escape');
await sleep(400);

await aarav.screenshot({ path: `${OUT}/board.png` });
console.log('board.png');

await browser.close();
