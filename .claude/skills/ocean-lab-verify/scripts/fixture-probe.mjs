// Node --import for the two standalone probes. Both create their own browser and page
// without a Playwright test fixture. Scope this adapter to the probe process.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { useLaboratory } from './fixture.mjs';

const { chromium } = createRequire(resolve('package.json'))('playwright');
const launch = chromium.launch.bind(chromium);
chromium.launch = async (...options) => {
  const browser = await launch(...options);
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (...args) => {
    const page = await newPage(...args);
    await useLaboratory(page);
    return page;
  };
  return browser;
};
