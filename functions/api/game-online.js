// Count only connected game characters; website visitors do not create players.
export async function onRequest({ request, env }) {
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (request.method !== 'GET') return Response.json({ error: 'Method not allowed' }, { status: 405, headers: { ...headers, Allow: 'GET' } });
    try {
        const id = env.PUBLIC_AUCTION_CACHE.idFromName('game-online-v1');
        return await env.PUBLIC_AUCTION_CACHE.get(id).fetch(new Request('https://cache.internal/game-online'));
    } catch {
        return Response.json({ error: 'Presence unavailable' }, { status: 503, headers: { ...headers, 'Retry-After': '30' } });
    }
}
