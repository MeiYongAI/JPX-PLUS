'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'HentaiVerse-Chinese.user.js'), 'utf8');

test('origin dates, Clear Bonus, world_text, option plain text, and Isekai debuff tooltips', async () => {
    const browser = await chromium.launch();
    try {
        // 1. Equipment origin dates + Clear Bonus + <option> plain text
        const equipPage = await browser.newPage();
        const equipHtml = `<!doctype html><html><body>
            <div id="world_text"><p>Currently playing on Persistent</p><p>Click to switch to Isekai</p></div>
            <div id="showequip">
                <div id="clear">Rewarded as a Clear Bonus to <span>绯红月蚀</span> on 2026-11-19</div>
                <div id="shrine">Rewarded from Snowflake's Shrine to <span>绯红月蚀</span> on 2026-11-19</div>
                <div id="isekai">Transferred from Isekai by <span>绯红月蚀</span> on 2026-11-19</div>
                <div id="dropped">Dropped by Legendary Shotacon Elemental for <a href="#owner">Charlotte1</a> on 2026-12-09</div>
                <select id="sel"><option value="Legendary">Legendary</option><option value="Magnificent">Magnificent</option></select>
            </div>
        </body></html>`;
        await equipPage.route('**/*', r => r.request().isNavigationRequest()
            ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: equipHtml })
            : r.abort());
        await equipPage.goto('https://hentaiverse.org/equip/123/abc');
        await equipPage.addScriptTag({ content: source });
        await equipPage.waitForFunction(() => document.querySelector('#clear').textContent.includes('通关奖励'));
        await equipPage.evaluate(() => new Promise(r => setTimeout(r, 150)));
        assert.equal(await equipPage.locator('#clear').textContent(), '作为通关奖励给予 绯红月蚀，获得时间: 2026-11-19');
        assert.equal(await equipPage.locator('#shrine').textContent(), '作为雪花祭坛献祭奖励给予 绯红月蚀，获得时间: 2026-11-19');
        assert.equal(await equipPage.locator('#isekai').textContent(), '从异世界中转移获得 绯红月蚀，获得时间: 2026-11-19');
        assert.equal(await equipPage.locator('#dropped').textContent(), '掉落于 "Legendary Shotacon Elemental",获得者 Charlotte1 掉落时间: 2026-12-09 ');
        assert.deepEqual(
            await equipPage.locator('#world_text hv-source-text').evaluateAll(els => els.map(el => el.getAttribute('data-hv-source-display'))),
            ['你当前在永久区中', '点击切换到异世界']
        );
        assert.equal(await equipPage.locator('#world_text').textContent(), 'Currently playing on PersistentClick to switch to Isekai');
        assert.equal(await equipPage.locator('#sel option mark').count(), 0);
        assert.deepEqual(await equipPage.locator('#sel option').allTextContents(), ['✪传奇✪', '☆史诗☆']);
        await equipPage.close();

        // 2. Isekai battle URL without &ss: Theft debuffs + descriptions
        const isekaiPage = await browser.newPage();
        const isekaiHtml = `<!doctype html><html><body>
            <div id="vt">Vital Theft</div>
            <div id="et">Ether Theft</div>
            <div id="st">Spirit Theft</div>
            <div id="vtd">Siphons off the target's life essence over time. This causes a damage-over-time effect, and returns a small amount of health to the player.</div>
            <div id="etd">Siphons off the target's mana over time. This returns a small amount of mana to the player.</div>
            <div id="std">Siphons off the target's spirit over time. This returns a small amount of spirit to the player.</div>
        </body></html>`;
        await isekaiPage.route('**/*', r => r.request().isNavigationRequest()
            ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: isekaiHtml })
            : r.abort());
        await isekaiPage.goto('https://hentaiverse.org/isekai/?s=Battle');
        await isekaiPage.addScriptTag({ content: source });
        await isekaiPage.waitForFunction(() => document.querySelector('#vt').textContent === '生命吸窃');
        assert.equal(await isekaiPage.locator('#et').textContent(), '魔力吸窃');
        assert.equal(await isekaiPage.locator('#st').textContent(), '灵力吸窃');
        assert.match(await isekaiPage.locator('#vtd').textContent(), /持续抽取目标的生命精髓/);
        assert.match(await isekaiPage.locator('#etd').textContent(), /持续抽取目标的魔力值/);
        assert.match(await isekaiPage.locator('#std').textContent(), /持续抽取目标的灵力值/);
        await isekaiPage.close();

        // 3. Battle log fast-path coverage from real samples
        const battleLines = [
            'You block and parry the attack from Yoshitaka Nene.',
            'Dont Search Loli On Pornhub hits you; you partially parry the attack, and take 122 points of Crushing damage.',
            'Replenishment restores 10 points of magic.',
            'Ether Tap restores 42 points of magic.',
            'You partially block and parry the attack from Yoshitaka Nene.',
            'Dont Search Loli On Pornhub glances you; you partially block and partially parry the attack, and take 119 points of Crushing damage.',
            'Initializing Item World (Round 1 / 5) ...',
            'Initializing arena challenge #105 (Round 1 / 1) ...',
            'Initializing The Tower (Floor 10) ...',
            'Resists: 25%',
            'Boss dropped [Arena Token]',
            'A pouch on your Legendary Agile Shade Gauntlets of the Fleet was damaged. The charm is now exposed!',
            'You gain 1,234 Credits!',
            'You gain 500 Credits and 1,200 EXP.',
            'You gain one Mastery point.',
            'You gain one Skill point.',
            'You miss the attack against Spicy Chicken.',
            'You have been defeated.',
            'You are Victorious!',
            'You gain 0.001 points of staff proficiency.',
            'You received a [Lesser Fatality Charm]',
            'Ceiling Horse dropped [6x Crystal of Corruption]',
            'Spark of Life fails due to insufficient Spirit!'
        ];
        const battlePage = await browser.newPage();
        const rows = battleLines.map((l, i) => `<tr><td class="tl" id="r${i}">${l}</td></tr>`).join('');
        await battlePage.route('**/*', r => r.request().isNavigationRequest()
            ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html><body><div id="pane_log"><table id="textlog">${rows}</table></div></body></html>` })
            : r.abort());
        await battlePage.goto('https://hentaiverse.org/?s=Battle');
        await battlePage.addScriptTag({ content: source });
        await battlePage.waitForFunction(() => document.querySelector('#r0 hv-battle-text'));
        await battlePage.evaluate(() => new Promise(r => setTimeout(r, 150)));
        const missed = await battlePage.evaluate((count) => {
            const out = [];
            for (let i = 0; i < count; i++) {
                const td = document.getElementById('r' + i);
                if (!td.querySelector('hv-battle-text')) out.push(td.textContent);
            }
            return out;
        }, battleLines.length);
        assert.deepEqual(missed, []);
        await battlePage.close();

        // 4. HVUT Monster Lab Power Level Effects table (.hvut-ml-plc-table) and calculator labels
        const mlPage = await browser.newPage();
        const mlHtml = `<!doctype html><html><body>
            <div id="mlpa">Primary Attributes</div>
            <div id="mler">Elemental Mitigations</div>
            <table class="hvut-ml-plc-table"><tbody>
                <tr><td id="mlh">Power<br> Level</td><td id="mle">Effects</td></tr>
                <tr><td>25</td><td id="ml25">Unlocks naming and becomes active in battles once named</td></tr>
                <tr><td>250</td><td id="ml250">Can no longer be deleted<br>Morale drain reduced by 2x</td></tr>
                <tr><td>251</td><td id="ml251">Requires Monster Edibles instead of Monster Chow as Food</td></tr>
                <tr><td>1499</td><td id="ml1499">Mid-Grade materials can no longer be gifts (100% are High-Grade)</td></tr>
                <tr><td>2250</td><td id="ml2250">Power Level cap reached<br>Morale drain reduced by 6x</td></tr>
            </tbody></table>
        </body></html>`;
        await mlPage.route('**/*', r => r.request().isNavigationRequest()
            ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: mlHtml })
            : r.abort());
        await mlPage.goto('https://hentaiverse.org/?s=Bazaar&ss=ml');
        await mlPage.addScriptTag({ content: source });
        await mlPage.waitForFunction(() => document.querySelector('#mlh').textContent.includes('战力'));
        assert.equal(await mlPage.locator('#mlpa').textContent(), '主属性');
        assert.equal(await mlPage.locator('#mler').textContent(), '元素减伤');
        assert.equal(await mlPage.locator('#mlh').textContent().then(t => t.replace(/\s+/g, ' ').trim()), '战力 等级');
        assert.equal(await mlPage.locator('#mle').textContent(), '效果');
        assert.equal(await mlPage.locator('#ml25').textContent(), '解锁命名，命名后即可在战斗中激活');
        assert.equal(await mlPage.locator('#ml251').textContent(), '食物需求由怪物饲料变为怪物食品');
        assert.equal(await mlPage.locator('#ml1499').textContent(), '不再出现中级材料（100% 高级）');
        assert.match(await mlPage.locator('#ml2250').textContent(), /战力等级已达上限.*士气衰减降低为 1\/6/);
        await mlPage.close();

        // 5. HVUT Random Encounter button states (top bar & battle #csp > div)
        const rePage = await browser.newPage();
        const reHtml = `<!doctype html><html><body>
            <div id="hvut-top"><div id="re-top">Ready [3]</div><div id="re-exp">Expired [5]</div></div>
            <div id="csp"><div id="re-ba">Ready [0]</div><div id="re-chk">Checking...</div><div id="re-ld">Loading...</div></div>
            <div id="popup_box"><div>Popup Box</div><div id="re-err">Failed to generate a new Random Encounter key</div></div>
        </body></html>`;
        await rePage.route('**/*', r => r.request().isNavigationRequest()
            ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: reHtml })
            : r.abort());
        await rePage.goto('https://hentaiverse.org/?s=Battle');
        await rePage.addScriptTag({ content: source });
        await rePage.waitForFunction(() => document.querySelector('#re-top').textContent === '就绪 [3]');
        assert.equal(await rePage.locator('#re-exp').textContent(), '已过期 [5]');
        assert.equal(await rePage.locator('#re-ba').textContent(), '就绪 [0]');
        assert.equal(await rePage.locator('#re-chk').textContent(), '检查中...');
        assert.equal(await rePage.locator('#re-ld').textContent(), '加载中...');
        assert.equal(await rePage.locator('#re-err').textContent(), '生成新的遭遇战密钥失败');
        await rePage.close();
    } finally {
        await browser.close();
    }
});
