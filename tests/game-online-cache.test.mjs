import test from 'node:test';
import assert from 'node:assert/strict';
import site from '../workers/site/index.js';
import { PublicAuctionCache } from '../workers/public-auction-cache/index.js';

test('game presence shares one on-demand refresh and bounds stale fallback', async t => {
    let now = 100_000;
    let calls = 0;
    let fail = false;
    t.mock.method(Date, 'now', () => now);
    t.mock.method(globalThis, 'fetch', async url => {
        assert.equal(url, 'https://maincloud.spacetimedb.com/v1/database/legacy-of-ages/route/online-count');
        calls++;
        return fail ? new Response(null, { status: 503 }) : Response.json({ count: calls, ignored: true });
    });
    const storage = new Map();
    let initialized;
    const cache = new PublicAuctionCache({
        blockConcurrencyWhile(run) { initialized = run(); },
        storage: { get: async key => storage.get(key), put: async (key, value) => {
            if (typeof key === 'string') storage.set(key, value);
            else for (const [name, data] of Object.entries(key)) storage.set(name, data);
        } },
        waitUntil() { assert.fail('Presence must refresh on demand only'); },
    }, {});
    await initialized;
    const env = { PUBLIC_AUCTION_CACHE: {
        idFromName(name) { assert.equal(name, 'game-online-v1'); return name; },
        get() { return cache; },
    } };
    const get = visitor => site.fetch(new Request('https://khub.test/api/game-online?visitor=' + visitor), env);
    for (const expected of [1, 2]) {
        const responses = await Promise.all(Array.from({ length: 10 }, (_, i) => get(i)));
        assert.equal(calls, expected);
        for (const response of responses) {
            assert.equal(response.headers.get('X-Khub-Cache'), 'MISS');
            assert.deepEqual(await response.json(), { count: expected });
        }
        now += 59_999;
        const hit = await get('another');
        assert.equal(hit.headers.get('X-Khub-Cache'), 'HIT');
        assert.equal(hit.headers.get('X-Khub-Snapshot-Age'), '59');
        assert.equal(calls, expected);
        now++;
    }
    fail = true;
    const stale = await get('stale');
    assert.equal(stale.headers.get('X-Khub-Cache'), 'STALE');
    assert.deepEqual(await stale.json(), { count: 2 });
    await get('cooldown');
    assert.equal(calls, 3);
    now += 240_001;
    const expired = await get('expired');
    assert.equal(expired.status, 503);
    assert.equal(expired.headers.get('Retry-After'), '30');
    assert.deepEqual(await expired.json(), { error: 'Presence unavailable' });
    assert.equal(calls, 4);
});
