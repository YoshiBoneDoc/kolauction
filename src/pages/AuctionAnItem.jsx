import { formatCompactMeat } from '../lib/formatMeat';
import HostMessage from '../components/HostMessage';
import BarterSymbol from '../components/BarterSymbol';
import { writeBarter } from '../lib/barter';
import MarketPrice from '../components/MarketPrice';
import MrAPaymentOptions from '../components/MrAPaymentOptions';
import { canViewRaffles } from '../lib/raffleVisibility';
import SpecialAuctionNavigation from '../components/SpecialAuctionNavigation';
import RaffleEditor from '../components/RaffleEditor';
import useEscrowFeePreview from '../hooks/useEscrowFeePreview';
import ListingPriceInputs from '../components/ListingPriceInputs';
import useListingPrice from '../hooks/useListingPrice';
import { canRelist, relistDraft } from '../lib/relistAuction';
import { marketPrices as coverPrices } from '../lib/marketPriceService';
import BundleMarketPrice from '../components/BundleMarketPrice';
import BundleContents from '../components/BundleContents';
import { prepareBundle, bundleCover, bundleTitle, normalizeBundleTitle, MAX_BUNDLE_ITEMS, MAX_BUNDLE_TITLE_LENGTH } from '../lib/bundles';
import { effectiveFeePercent, feeLabel } from '../lib/feeDisplay';
import TradeTypeBadge from '../components/TradeTypeBadge';
import { useState, useContext, useDeferredValue, useEffect, useMemo, useRef, useCallback } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AuctionsContext } from '../context/AuctionsContext';
import { UserContext } from '../context/UserContext';
import { supabase } from '../lib/supabase';
import { createItemCatalogService, itemImageUrl, isAuctionableItem } from '../lib/itemCatalog';
import { parseAuctionAmount, parseMeatAmount, normalizeAuctionAmount } from '../lib/auctionInputs';
import useKolIdentity from '../hooks/useKolIdentity';
import EscrowProtection from '../components/EscrowProtection';
import DirectTradeHelp from '../components/DirectTradeHelp';
import { auctionNow } from '../lib/auctionClock';
import { customAuctionEnd, localDateTimeInput, formatAuctionEnd, MAX_AUCTION_DURATION_MS } from '../lib/auctionSchedule';

const catalog = createItemCatalogService(supabase, () => import('../data/items.json').then(module => module.default));
const resultLimit = 100;
const fieldClass = 'mb-4 block min-h-11 w-full min-w-0 rounded border border-gray-400 bg-white p-3 text-base text-gray-900';

export default function AuctionAnItem() {
    const { addAuction } = useContext(AuctionsContext);
    const { currentUser } = useContext(UserContext);
    const kolIdentity = useKolIdentity();
    const navigate = useNavigate();
    const { hash, search, state, key: locationKey } = useLocation();
    const relistHandled = useRef(null);
    const [catalogItems, setCatalogItems] = useState([]);
    useEffect(() => {
        let active = true;
        catalog.load().then(updated => { if (active) setCatalogItems(updated); });
        return () => { active = false; };
    }, []);
    const sortedItems = useMemo(() => catalogItems.filter(isAuctionableItem)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(item => ({ ...item, searchName: item.name.toLocaleLowerCase() })), [catalogItems]);
    const [itemSearch, setItemSearch] = useState('');
    const [selectedItem, setSelectedItem] = useState('');
    const selectedCatalogItem = catalogItems.find(item => String(item.id) === selectedItem);
    const [hostMessage, setHostMessage] = useState('');
    const [quantity, setQuantity] = useState('1');
    const [showBuyout, setShowBuyout] = useState(false);
    const buyoutInput = useRef(null);
    const [auctionTime, setAuctionTime] = useState('24');
    const [autoRelist, setAutoRelist] = useState(false);
    const [relistCount, setRelistCount] = useState('3');
    const [relistPricing, setRelistPricing] = useState('reduce');
    const [relistReduction, setRelistReduction] = useState('5');
    const [customDuration, setCustomDuration] = useState(false);
    const durationInput = useRef(null);
    const [customEndTime, setCustomEndTime] = useState('');
    const endingTimeInput = useRef(null);
    const [escrowMode, setEscrowMode] = useState(() => new URLSearchParams(search).get('kind') !== 'barter');
    const [mrAEnabled, setMrAEnabled] = useState(false);
    const [mrARate, setMrARate] = useState(null);
    const changeMrAPayment = useCallback((enabled, rate) => { setMrAEnabled(enabled); setMrARate(rate); }, []);
    const [auctionKind, setAuctionKind] = useState(() => {
        const kind = new URLSearchParams(search).get('kind');
        return ['buy', 'barter'].includes(kind) ? kind : 'sell';
    });
    const [deliveryMode, setDeliveryMode] = useState('immediate');
    const isBarter = auctionKind === 'barter';
    const isBuy = auctionKind === 'buy';
    const isBundle = auctionKind === 'bundle';
    const minimumPricing = useListingPrice(isBundle ? '1' : quantity, isBuy ? 'item' : 'whole');
    const buyoutPricing = useListingPrice(isBundle ? '1' : quantity, 'whole');
    const { canonical: minBidMeat, setCanonical: setMinBidMeat } = minimumPricing;
    const { canonical: instantPrice, setCanonical: setInstantPrice } = buyoutPricing;
    const [bundleEntries, setBundleEntries] = useState([]);
    const [bundleImageItemId, setBundleImageItemId] = useState(null);
    const [bundleTitleText, setBundleTitleText] = useState('');
    const [bundlePrices, setBundlePrices] = useState(new Map());
    const bundlePriceIds = bundleEntries.map(entry => Number(entry.id)).sort((a, b) => a - b).join(',');
    useEffect(() => {
        let active = true;
        if (bundlePriceIds) coverPrices.load(bundlePriceIds.split(',').map(Number)).then(prices => { if (active) setBundlePrices(prices); });
        return () => { active = false; };
    }, [bundlePriceIds]);
    const [bundleTitleConflict, setBundleTitleConflict] = useState(false);
    const bundleTitleInput = useRef(null);
    const [preview, setPreview] = useState(null);
    const { fee: previewFee, quote: feeQuote } = useEscrowFeePreview(preview?.minBidMeat, Boolean(preview?.escrowMode), { kind: preview?.auctionKind === 'buy' ? 'buy' : 'sell', quantity: preview?.auctionKind === 'buy' ? preview.quantity : 1 });
    const previewFunding = feeQuote?.funding_required ? { purchase: preview.minBidMeat * preview.quantity, feeReserve: Number(feeQuote.reserve), total: Number(feeQuote.funding_required) } : null;
    const [giveaway, setGiveaway] = useState(false);
    const [raffle, setRaffle] = useState(false);
    const [giveawayCondition, setGiveawayCondition] = useState('last_bid');
    const [giveawayTitle, setGiveawayTitle] = useState('Meat Stack Mania');
    useEffect(() => {
        const select = durationInput.current;
        if (!select) return;
        let lastStep = -Infinity;
        function scrollDuration(event) {
            if (customDuration || !event.deltaY || event.ctrlKey) return;
            event.preventDefault();
            if (performance.now() - lastStep < 160) return;
            lastStep = performance.now();
            const options = [...(giveaway ? ['1'] : []), '6', '12', '24', '72', '168', '336', '720'];
            setAuctionTime(current => options[Math.max(0, Math.min(options.length - 1, options.indexOf(current) + (event.deltaY > 0 ? 1 : -1)))]);
        }
        select.addEventListener('wheel', scrollDuration, { passive: false });
        return () => select.removeEventListener('wheel', scrollDuration);
    }, [customDuration, preview, giveaway, raffle]);
    const [error, setError] = useState('');
    const [pending, setPending] = useState(false);
    const previewHeading = useRef(null);
    const publishDialog = useRef(null);
    const submitting = useRef(false);
    const barterPublication = useRef(null);
    const protectionSection = useRef(null);
    const protectionLinkHandled = useRef(null);
    const protectionLink = hash === '#escrow-protection';
    useEffect(() => {
        if (state?.relist || protectionLink) return;
        const kind = new URLSearchParams(search).get('kind');
        if (kind !== 'buy' && kind !== 'sell' && kind !== 'barter') return;
        setAuctionKind(kind);
        setGiveaway(false);
        setPreview(null);
        setError('');
        if (kind === 'buy') { setEscrowMode(true); setCustomDuration(false); }
        if (kind === 'barter') setEscrowMode(false);
    }, [search, locationKey, state, protectionLink]);
    useEffect(() => {
        if (!protectionLink) { protectionLinkHandled.current = null; return; }
        const viewer = currentUser?.id || 'guest';
        if (protectionLinkHandled.current === viewer) return;
        if (isBuy || !escrowMode || preview) {
            setAuctionKind('sell');
            setEscrowMode(true);
            setPreview(null);
            return;
        }
        const section = protectionSection.current;
        if (!section) return;
        const details = section.querySelector('details');
        if (details) details.open = true;
        section.scrollIntoView({ block: 'start' });
        protectionLinkHandled.current = viewer;
    }, [protectionLink, isBuy, escrowMode, preview, currentUser?.id]);
    useEffect(() => {
        if (relistHandled.current === locationKey || !canRelist(state?.relist || {}, currentUser)) return;
        relistHandled.current = locationKey;
        const draft = relistDraft(state.relist);
        setHostMessage(state.relist.hostMessage || '');
        setAuctionKind(draft.kind);
        if (draft.kind === 'barter') setGiveaway(false);
        setSelectedItem(draft.itemId); setItemSearch(draft.kind === 'bundle' ? '' : draft.itemSearch);
        setQuantity(draft.quantity); setMinBidMeat(draft.minimum);
        setInstantPrice(draft.buyout); setShowBuyout(Boolean(draft.buyout));
        setEscrowMode(draft.escrow); setDeliveryMode(draft.delivery);
        setMrAEnabled(draft.acceptMrA === true); setMrARate(null);
        const preset = [6, 12, 24, 72, 168, 336, 720].includes(draft.hours);
        setAuctionTime(String(preset ? draft.hours : 24));
        setCustomDuration(!preset);
        setCustomEndTime(preset ? '' : localDateTimeInput(auctionNow() + draft.hours * 3600000));
        setBundleEntries(draft.entries); setBundleTitleText(draft.title); setBundleImageItemId(draft.cover);
        setPreview(null); setError(''); setBundleTitleConflict(false);
    }, [locationKey, state, currentUser, setMinBidMeat, setInstantPrice]);
    const deferredSearch = useDeferredValue(itemSearch);
    const hasItemSearch = Boolean(itemSearch.trim());
    const matchingItems = useMemo(() => {
        const query = deferredSearch.trim().toLocaleLowerCase();
        if (!query) return [];
        return sortedItems.filter((item) => item.searchName.includes(query));
    }, [deferredSearch, sortedItems]);
    const searchResults = matchingItems.slice(0, resultLimit);
    const quantityValue = parseAuctionAmount(quantity, 5000000000);
    const minimumValue = parseMeatAmount(minBidMeat);
    const nextRelistMinimum = minimumValue != null && minimumValue > 0 && /^(?:[1-9]|[1-9][0-9])$/.test(relistReduction)
        ? ((BigInt(minimumValue) * BigInt(100 - Number(relistReduction))) / 100n || 1n)
        : null;

    function stepQuantity(change) {
        setQuantity((value) => {
            const count = value.trim() ? parseAuctionAmount(value, 5000000000) : 0;
            if (count === null) return value;
            return String(Math.min(5000000000, Math.max(1, count + change)));
        });
    }

    function showPreview(event) {
        event.preventDefault();
        if ([...hostMessage.trim()].length > 250) { setError('Host message must be 250 characters or fewer.'); return; }
        if (mrAEnabled && !isBuy && !giveaway && (!Number.isSafeInteger(mrARate) || mrARate <= 0)) {
            setError('Choose a valid Mr. A valuation from a fresh market quote.'); return;
        }
        if (!isBundle && ((minimumPricing.message && !minBidMeat) || (buyoutPricing.message && !instantPrice && !isBuy))) { setError(minimumPricing.message || buyoutPricing.message); return; }
        const item = catalogItems.find(entry => String(entry.id) === selectedItem && isAuctionableItem(entry));
        const count = parseAuctionAmount(quantity, 5000000000);
        const minimum = isBarter && !minBidMeat.trim() ? null : parseMeatAmount(minBidMeat);
        const purchasePrice = !isBuy && instantPrice.trim() ? parseMeatAmount(instantPrice) : null;
        if (!isBundle && !isBuy && (buyoutPricing.whole.trim() || buyoutPricing.item.trim()) && !instantPrice.trim()) { setError(buyoutPricing.message || 'Enter a valid positive buyout price in Meat.'); return; }
        let contents = null;
        let customTitle = '';
        if (isBundle) {
            try { contents = prepareBundle(bundleEntries, catalogItems); customTitle = normalizeBundleTitle(bundleTitleText); }
            catch (failure) { setError(failure.message); return; }
        }
        if (!isBundle && !item) { setError('Please select an item to auction.'); return; }
        if (!isBundle && count === null) { setError('Quantity must be a whole number between 1 and 5 billion.'); return; }
        if (minimum === null && !(isBarter && !minBidMeat.trim())) { setError(isBuy ? 'Enter a valid positive price per item in Meat.' : 'Enter a valid positive minimum bid in Meat.'); return; }
        if (!isBuy && instantPrice.trim() && (purchasePrice === null || purchasePrice < minimum)) {
            setError('Buyout price must be a valid Meat amount at least as large as the minimum bid.'); return;
        }
        if (isBuy && BigInt(minimum) * BigInt(count) > 20000000000n) { setError('A buy order cannot exceed 20 billion Meat including its fee reserve.'); return; }
        let customEndAt = null;
        if (!isBuy && customDuration) {
            try { customEndAt = customAuctionEnd(customEndTime); }
            catch (failure) { setError(failure.message); return; }
        }
        // One hour uses the existing fixed-deadline overload; normal presets start on deposit.
        if (giveaway && !customDuration && auctionTime === '1') customEndAt = new Date(auctionNow() + 3600000).toISOString();
        if (giveaway && (isBuy || isBundle)) { setError('Giveaways use a single sell item.'); return; }
        if (giveaway && giveawayCondition !== 'last_bid' && !escrowMode) { setError('This win condition requires Escrow delivery.'); return; }
        if (giveaway && !giveawayTitle.trim()) { setError('Enter a giveaway title.'); return; }
        const relisting = escrowMode && !isBuy && !giveaway && autoRelist;
        if (relisting && relistPricing === 'reduce' && !/^(?:[1-9]|[1-9][0-9])$/.test(relistReduction)) {
            setError('Enter a reduction from 1 to 99 percent.'); return;
        }
        if (isBarter) barterPublication.current = crypto.randomUUID();
        setPreview({ hostMessage: hostMessage.trim(), ...(mrAEnabled && !isBuy && !giveaway ? { mrARate } : {}), ...(relisting ? { autoRelist: true, relistCount: Number(relistCount), relistReduction: relistPricing === 'reduce' ? Number(relistReduction) : 0 } : {}), ...(giveaway ? { giveawayTitle: giveawayTitle.trim(), giveawayWinCondition: giveawayCondition } : {}), item: contents ? bundleTitle(contents, customTitle) : item.name, itemId: contents ? contents[0].id : item.id, quantity: contents ? 1 : count, ...(contents ? { bundleItems: contents, bundleTitle: customTitle || null, bundleImageItemId: contents.some(entry => entry.id === bundleImageItemId) ? bundleImageItemId : null } : {}), minBidMeat: minimum, instantPurchasePrice: purchasePrice, auctionTime, escrowMode, ...(customEndAt ? { customEndAt } : {}),
            image: contents ? bundleCover(contents, bundleImageItemId, bundlePrices).image : itemImageUrl(item.image), ...(isBuy ? { auctionKind, deliveryMode } : isBarter ? { auctionKind: 'barter' } : {}) });
        setError('');
        setBundleTitleConflict(false);
        requestAnimationFrame(() => previewHeading.current?.focus());
    }

    async function confirm() {
        if (submitting.current || !preview) return;
        if (preview.auctionKind === 'buy' && (!previewFunding || previewFunding.total > 20000000000)) { setError('Wait for a valid funding quote below 20 billion Meat.'); return; }
        submitting.current = true;
        setPending(true);
        setError('');
        try {
            const id = preview.auctionKind === 'barter' ? preview.hostMessage ? await writeBarter('create_listing_with_message', { p_listing: { ...preview, requestId: barterPublication.current } }) : await writeBarter('create_barter_auction', {
                p_item_id: preview.itemId, p_quantity: preview.quantity, p_minimum: preview.minBidMeat,
                p_duration: Number(preview.auctionTime), p_end: preview.customEndAt || null, p_request: barterPublication.current,
            }) : await addAuction(preview);
            publishDialog.current?.close();
            navigate(preview.auctionKind === 'barter' ? `/barter/${id}` : id ? `/auction/${id}` : '/auctions');
        } catch (failure) {
            setError(failure.message);
            if (failure.code === 'PBT01') {
                publishDialog.current?.close();
                setPreview(null);
                setBundleTitleConflict(true);
                requestAnimationFrame(() => bundleTitleInput.current?.focus());
            }
        } finally {
            submitting.current = false;
            setPending(false);
        }
    }

    if (!currentUser) return (
        <main className="site-page-background flex-1 bg-gray-50 p-4">
            <div className="mx-auto mt-12 max-w-lg space-y-4 text-center">
                <h1 className="text-2xl font-bold text-red-700">You must be logged in to create an auction.</h1>
                <Link to="/login" className="inline-flex min-h-11 items-center text-lg text-blue-700 underline">Log In</Link>
                <p>Don’t have an account? <Link to="/register" className="text-blue-700 underline">Register</Link></p>
                {protectionLink && <section id="escrow-protection" ref={protectionSection} className="scroll-mt-4 text-left">
                    <EscrowProtection />
                </section>}
            </div>
        </main>
    );

    function selectGiveaway() {
        const meat = catalogItems.find(item => item.name === 'dense meat stack');
        setRaffle(false); setGiveaway(true); setPreview(null); setError('');
        setAuctionKind('sell'); setEscrowMode(true);
        setSelectedItem(String(meat?.id || '')); setItemSearch('dense meat stack');
        setQuantity('1000'); setMinBidMeat('1'); setShowBuyout(false); setInstantPrice('');
        setGiveawayTitle('Meat Stack Mania'); setGiveawayCondition('last_bid');
        setAuctionTime('1'); setCustomDuration(false); setCustomEndTime(''); setAutoRelist(false);
    }
    function selectRaffle() {
        setRaffle(true); setGiveaway(false); setPreview(null); setError('');
    }
    function standardAuction() {
        setRaffle(false); setGiveaway(false); setPreview(null); setError('');
        setAuctionKind('sell'); setEscrowMode(true); setAuctionTime('24');
        setCustomDuration(false); setCustomEndTime(''); setShowBuyout(false); setInstantPrice('');
        setSelectedItem(''); setItemSearch(''); setQuantity('1'); setMinBidMeat(''); setAutoRelist(false);
    }
    if (raffle && currentUser?.isAdmin && canViewRaffles(currentUser)) return <main className="auction-create-page site-page-background flex-1 p-4 sm:p-6"><div className="auction-create-shell"><h1 className="special-create-title mb-5 text-center text-3xl font-bold">Create Raffle</h1><div className="auction-create-content"><RaffleEditor items={sortedItems} onExit={standardAuction} onGiveaway={selectGiveaway} /></div></div></main>;

    const removeBuyoutControl = <button type="button" aria-label="Remove buyout price" onClick={() => { setInstantPrice(''); setShowBuyout(false); }} className="shrink-0 rounded px-1 py-0.5 text-xs font-normal text-gray-500 hover:text-gray-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 dark:text-gray-400 dark:hover:text-gray-200"><span aria-hidden="true" className="mr-1 text-sm">×</span>Remove</button>;

    return (
        <main className="auction-create-page site-page-background flex-1 p-4 sm:p-6">
            <div className={`auction-create-shell ${!preview && !giveaway ? 'auction-create-has-switch' : ''}`}>
            <div className="auction-create-header mb-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
            <h1 className={`flex-1 text-center text-3xl font-bold text-blue-600 sm:text-4xl ${giveaway ? 'special-create-title' : ''}`}>{giveaway ? 'Create Giveaway' : isBarter ? 'Create Barter' : 'Create Auction'}</h1>
            {!preview && !giveaway && <div className="barter-switch-position">
                <button type="button" aria-label={isBarter ? 'Go back' : 'Barter Instead'} onClick={() => {
                    setAuctionKind(isBarter ? 'sell' : 'barter'); setEscrowMode(isBarter);
                    setMrAEnabled(false); setMrARate(null); setShowBuyout(false); setInstantPrice('');
                    setAutoRelist(false); setError('');
                }} className="barter-switch inline-flex min-h-9 items-center gap-1 bg-transparent text-xs font-semibold">
                    {!isBarter && <BarterSymbol />}
                    <span>{isBarter ? 'Go back' : 'Barter Instead'}</span>
                </button>
            </div>}
            </div>
            {!preview && !giveaway && kolIdentity && !kolIdentity.kol_player_id && <p className="mx-auto mb-4 max-w-lg text-sm text-gray-700">First <Link to="/profile" className="text-blue-700 underline">link your KoL account</Link>.</p>}
            <div className="auction-create-content">
                {!preview && !giveaway && !isBarter && <div className="mb-5">
                    <div role="group" aria-label="Auction type" className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
                        {[['buy','Buy Items'],['sell','Sell Items']].map(([value,label]) => {
                            const selected = value === 'buy' ? isBuy : !isBuy;
                            return <button key={value} type="button" aria-pressed={selected}
                                onClick={() => { if (value === 'buy') { setAuctionKind('buy'); setGiveaway(false); setEscrowMode(true); setCustomDuration(false); } else if (isBuy) setAuctionKind('sell'); setError(''); }}
                                className={`min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold ${selected ? 'border-blue-200 bg-white text-blue-800 shadow-sm' : 'border-transparent bg-transparent text-slate-500'}`}>{label}</button>;
                        })}
                    </div>
                    {!isBuy && <fieldset aria-label="Sale type" className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-sm">
                        <legend className="sr-only">Sale type</legend>
                        <span aria-hidden="true" className="font-semibold text-gray-700">Sale type:</span>
                        <div className="listing-shape-control inline-flex w-44 max-w-full shrink-0 rounded-lg border border-[#EADBD3] bg-[#FFFAF7] p-0.5">
                            {[['sell', 'Single item'], ['bundle', 'Bundle']].map(([value, label]) => <label key={value} className="inline-flex min-w-0 flex-1 cursor-pointer">
                                <input type="radio" name="sell-auction-type" value={value} checked={auctionKind === value}
                                    onChange={() => { setAuctionKind(value); if (value === 'bundle') { setGiveaway(false); } setError(''); }} className="peer sr-only" />
                                <span data-selected={auctionKind === value} className={`listing-shape-option w-full rounded-md px-2 py-1 text-center text-xs font-semibold transition-colors peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-blue-600 ${auctionKind === value ? 'bg-[#E8EEFF] text-[#2454D8]' : 'text-[#647084] hover:bg-[#FFF0E8]'}`}>{label}</span>
                            </label>)}
                        </div>
                    </fieldset>}
                </div>}
                {error && <p id="listing-error" role="alert" className="mb-4 break-words font-semibold text-red-700">{error}</p>}
                {preview ? <section aria-label={isBarter ? 'Preview barter' : 'Preview auction'}>
                    <h2 ref={previewHeading} tabIndex={-1} className="text-xl font-bold text-gray-900">{isBarter ? 'Preview Barter' : 'Preview Auction'}</h2>
                    <p className="mt-1 text-sm text-gray-500">{isBarter ? 'Review your barter listing before publishing.' : 'Review your listing details before publishing.'}</p>
                    {preview.bundleItems ? <>
                        <div className="bundle-preview-summary my-4 rounded-xl border border-[#EADBD3] bg-[#FFF7F2] p-4">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div>
                                    <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#647084]">Bundle auction</p>
                                    <h3 className="mt-1 break-words text-lg font-semibold leading-snug text-gray-900">{(preview.bundleTitle ? preview.item : null) || `One listing · ${preview.bundleItems.length} item types`}</h3>
                                    {preview.bundleTitle && <p className="mt-1 text-xs text-gray-600">One listing · {preview.bundleItems.length} item types</p>}
                                </div>
                                <span className="bundle-preview-badge rounded-full border border-[#E9BFA9] bg-[#FFFAF7] px-3 py-1 text-xs font-semibold text-[#7C5140]">Sold together</span>
                            </div>
                        </div>
                        <BundleContents items={preview.bundleItems} variant="preview" />
                        <div className="mb-3"><BundleMarketPrice items={preview.bundleItems} /></div>
                        <p className="-mt-2 mb-3 text-xs leading-relaxed text-gray-600">Minimum bid and buyout apply to the full bundle.</p>
                    </> : <div className="my-4 flex min-w-0 items-center gap-3 rounded-lg border border-gray-100 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-800">
                        {preview.image && <img src={preview.image} alt={preview.item} className="h-24 w-24 shrink-0 object-contain [image-rendering:pixelated]" />}
                        <div className="min-w-0">
                            <p className="mb-1 text-xs text-gray-500 dark:text-gray-400">Item</p>
                            <h3 className="break-words text-lg font-semibold leading-snug text-gray-900 dark:text-gray-100">{preview.item}</h3>
                        </div>
                    </div>}
                    {preview.giveawayTitle && <p className="mb-3 font-bold text-red-700">Giveaway: {preview.giveawayTitle}</p>}
                    {preview.mrARate && <p className="my-3 text-sm">Accept Mr. A&apos;s at {preview.mrARate.toLocaleString()} Meat each, fixed for this auction.</p>}
                    <HostMessage message={preview.hostMessage} />
                    <dl className="divide-y divide-gray-100 text-sm">
                        {!preview.bundleItems && <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] items-baseline gap-3 py-2.5">
                            <dt className="text-gray-500">Quantity</dt>
                            <dd className="min-w-0 break-words text-right font-medium tabular-nums text-gray-900">{preview.quantity.toLocaleString('en-US')}</dd>
                        </div>}
                        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] items-baseline gap-3 py-2.5">
                            <dt className="text-gray-500">Trading method</dt>
                            <dd className="text-right"><TradeTypeBadge escrow={preview.escrowMode} short /></dd>
                        </div>
                        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] items-baseline gap-3 py-2.5">
                            <dt className="text-gray-500">{isBarter ? 'Minimum Bid Market Value' : preview.auctionKind === 'buy' ? 'Price per item' : `Minimum bid${preview.bundleItems ? '' : ' (whole listing)'}`}</dt>
                            <dd className="min-w-0 break-words text-right font-medium tabular-nums text-gray-900">{preview.minBidMeat == null ? 'No minimum' : `${preview.minBidMeat.toLocaleString('en-US')} Meat`}</dd>
                        </div>
                        {!isBarter && <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] items-baseline gap-3 py-2.5">
                            <dt className="text-gray-500">{preview.auctionKind === 'buy' ? 'Delivery' : `Buyout price${preview.bundleItems ? '' : ' (whole listing)'}`}</dt>
                            <dd className="min-w-0 break-words text-right font-medium tabular-nums text-gray-900">{preview.auctionKind === 'buy' ? (preview.deliveryMode === 'immediate' ? 'As acquired' : 'When order ends') : preview.instantPurchasePrice ? `${preview.instantPurchasePrice.toLocaleString('en-US')} Meat` : 'Not offered'}</dd>
                        </div>}
                        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] items-baseline gap-3 py-2.5">
                            <dt className="text-gray-500">{preview.customEndAt ? 'Ending time' : 'Duration'}</dt>
                            <dd className="min-w-0 break-words text-right font-medium tabular-nums text-gray-900">{preview.customEndAt ? formatAuctionEnd(preview.customEndAt) : `${preview.auctionTime} hours`}</dd>
                        </div>
                        {preview.autoRelist && <div className="flex justify-between gap-3 py-2.5"><dt className="text-gray-500">Relist if unsold</dt><dd className="text-right">Up to {preview.relistCount} times · {preview.relistReduction ? `Reduce minimum bid ${preview.relistReduction}% each time` : 'Keep the same price'}</dd></div>}
                        {preview.auctionKind === 'buy' && previewFunding && <>{[['Purchase funds',previewFunding.purchase],[`Commission reserve (${effectiveFeePercent(previewFunding.feeReserve, BigInt(preview.minBidMeat) * BigInt(preview.quantity))})`,previewFunding.feeReserve],['Required deposit, including fee reserve',previewFunding.total]].map(([label,value]) => <div key={label} className="flex justify-between gap-3 py-3"><dt>{label}</dt><dd className="text-right font-semibold">{value.toLocaleString('en-US')} Meat</dd></div>)}</>}
                    {preview.mrARate && preview.escrowMode && <p className="py-2 text-xs text-gray-600">Commission uses the full winning value, is collected only from Meat, and any shortfall is permanently waived. Every Mr. A goes to the seller.</p>}
                    {preview.auctionKind !== 'buy' && preview.escrowMode && previewFee !== null && <div className={`${preview.bundleItems ? 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3' : 'flex justify-between gap-3'} py-3`}><dt>{preview.bundleItems ? <>Estimated fee <span className="block text-xs font-normal text-gray-500">At minimum bid · {effectiveFeePercent(previewFee, preview.minBidMeat)}</span></> : `Estimated ${feeLabel(previewFee, preview.minBidMeat, false)} at minimum bid`}</dt><dd className="shrink-0 text-right font-semibold tabular-nums">{previewFee.toLocaleString('en-US')} Meat</dd></div>}
                    </dl>
                    {preview.auctionKind === 'buy' && !previewFunding && <p role="status" className="text-xs text-gray-500">Waiting for the server funding estimate…</p>}
                    {preview.auctionKind === 'buy' && previewFunding?.total > 20000000000 && <p role="alert" className="text-sm text-red-700">Required funding exceeds 20 billion Meat. Reduce the quantity or price.</p>}
                    {preview.auctionKind === 'buy' && <p className="text-xs text-gray-500">The reserve safely covers partial fulfillments and rounds up to whole Meat. Actual fees are rounded down per fulfillment; unused reserve is refunded.</p>}
                    <div className={preview.bundleItems
                        ? 'bundle-preview-footer -mx-4 -mb-4 mt-5 grid grid-cols-1 gap-2 rounded-b-lg border-t border-[#EADBD3] bg-[#FFF7F2] p-4 dark:border-gray-700 dark:bg-gray-800/60 sm:-mx-8 sm:-mb-8 sm:grid-cols-[0.85fr_1.15fr] sm:gap-3 sm:p-5'
                        : 'mt-4 grid grid-cols-2 gap-3 border-t border-gray-100 pt-4'}>
                        <button type="button" onClick={() => { setPreview(null); setError(''); }} disabled={pending} className={preview.bundleItems
                            ? 'bundle-preview-back min-h-12 rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm font-semibold text-gray-700 transition-colors hover:border-gray-400 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800'
                            : 'min-h-12 rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm font-semibold text-gray-700 transition-colors hover:border-gray-400 hover:bg-gray-50 disabled:opacity-50'}>Back to Edit</button>
                        <button type="button" aria-haspopup="dialog" aria-controls="publish-auction-dialog" onClick={() => { setError(''); publishDialog.current.showModal(); }} disabled={pending} className={preview.bundleItems
                            ? 'button-green min-h-12 rounded-lg border border-green-700 bg-green-700 px-3 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:border-green-800 hover:bg-green-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2 disabled:opacity-50'
                            : 'button-green min-h-12 rounded-lg border border-green-700 bg-green-700 px-3 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-50'}>{pending ? 'Saving…' : 'Continue to Publish'}</button>
                    </div>
                    <dialog ref={publishDialog} id="publish-auction-dialog" aria-labelledby="publish-auction-title" aria-describedby="publish-auction-description"
                        onCancel={event => { if (submitting.current) event.preventDefault(); }}
                        className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-xl border-0 bg-white p-6 text-gray-800 shadow-xl backdrop:bg-black/40">
                        <h2 id="publish-auction-title" className="text-xl font-bold">Please review the following before publishing your auction.</h2>
                        <div id="publish-auction-description" className="mt-4 space-y-4 text-sm leading-6">
                            {isBarter ? <><p>Offers contain the exact Meat and item quantities shown. Market values are estimates; no assets are collected or verified by kHub.</p><p>Review offers before the deadline. Only an offer you accept becomes the current highest bid. The last accepted offer at the deadline is the winning Direct barter, even if its estimated value is lower than an earlier accepted offer.</p><p>You and the winning bidder must honor the exact agreed exchange. Barters are listed only in Barter Corner.</p></> : preview.auctionKind === 'buy' ? <p>Deposit the required Meat within 24 hours. Your timer starts when funding is accepted. You may cancel the unfilled portion at any time; completed purchases and their fees are final. Unused funds and fee reserve are refunded.</p> : <><p>You may cancel your auction at any time without penalty, provided no bids have been accepted.</p>
                            <p>Once an accepted bid meets or exceeds your minimum bid, <strong>you are obligated to honor the sale</strong> and can no longer cancel or withdraw from the auction.</p>
                            <p className="text-red-600">Failure to honor a completed auction is a violation of kHub policy and will result in a temporary or permanent ban. Don’t auction items you don’t own or aren’t prepared to part with.</p></>}
                        </div>
                        {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
                        <div className="mt-6 flex flex-wrap justify-end gap-3">
                            <button type="button" disabled={pending} onClick={() => publishDialog.current.close()} className="min-h-11 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm text-gray-700 disabled:opacity-50">Cancel</button>
                            <button type="button" disabled={pending || (preview.auctionKind === 'buy' && (!previewFunding || previewFunding.total > 20000000000))} onClick={confirm} className="button-green min-h-11 rounded-lg border border-green-700 bg-green-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{pending ? 'Publishing…' : 'Publish Auction'}</button>
                        </div>
                    </dialog>
                </section> : <form className={`auction-create-form ${giveaway ? 'giveaway-editor' : ''}`} onSubmit={showPreview}>
                    {giveaway && <><SpecialAuctionNavigation mode="giveaway" onRaffle={selectRaffle} onGiveaway={selectGiveaway} onStandard={standardAuction} />{giveaway && <label className="mt-3 block text-sm font-bold">Title<input id="giveaway-title" value={giveawayTitle} maxLength={80} onChange={event => setGiveawayTitle(event.target.value)} className={fieldClass} /></label>}{giveaway && <fieldset className="mt-2 flex flex-wrap gap-3 text-xs"><legend className="sr-only">Win Condition</legend>{[['last_bid', 'Last Bid'], ['random_draw', 'Random Draw'], ['split', 'Split'], ['surprise', 'Surprise Me']].map(([value, label]) => <label key={value} className="flex items-center gap-1"><input type="radio" name="giveaway-condition" checked={giveawayCondition === value} onChange={() => { setGiveawayCondition(value); if (value !== 'last_bid') setEscrowMode(true); }} />{label}</label>)}</fieldset>}</>}

                    {!giveaway && <fieldset className="mb-3 min-w-0">
                        <legend className="mb-2 text-sm font-bold">Trading Method</legend>
                        <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
                            {[[true, 'Escrow'], [false, 'Direct']].map(([value, label]) => <button
                                key={label} type="button" disabled={(isBuy && !value) || (isBarter && value)} aria-pressed={escrowMode === value}
                                onClick={() => { if ((isBuy && !value) || (isBarter && value)) return; setEscrowMode(value); setError(''); }}
                                className={`min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-1 ${escrowMode === value
                                    ? 'border-blue-200 bg-white text-blue-800 shadow-sm hover:border-blue-300 hover:bg-blue-50'
                                    : 'border-transparent bg-transparent text-slate-500 hover:border-transparent hover:bg-white/70 hover:text-slate-800'}`}>
                                {label}
                            </button>)}
                        </div>
                        {isBuy && <p className="mt-2 text-xs text-gray-600">For now, creating a Buy auction is limited to Escrow</p>}
                        {isBarter && <p className="mt-2 text-xs text-gray-600">For now, creating a barter is limited to Direct Trades</p>}
                    </fieldset>}
                    {!giveaway && <div id="escrow-protection" ref={protectionSection} className={`${escrowMode && !isBuy ? 'mb-2' : 'mb-5'} scroll-mt-4`}>
                        {escrowMode ? <EscrowProtection forListing buy={isBuy} minimumPrice={minimumValue} /> : <DirectTradeHelp forListing />}
                        {!escrowMode && <p className="mt-2 text-xs leading-[1.4] text-red-600">Failure to honor a valid, completed auction is a violation of kHub policy and will likely get you banned. We take these very seriously.</p>}
                    </div>}
                    {isBundle && <>
                        <label htmlFor="bundleTitle" className="mb-2 block text-sm font-bold">Bundle title <span className="font-normal text-gray-600">(optional)</span></label>
                        <input ref={bundleTitleInput} id="bundleTitle" type="text" value={bundleTitleText} maxLength={MAX_BUNDLE_TITLE_LENGTH} autoComplete="off"
                            onChange={event => { setBundleTitleText(event.target.value); if (bundleTitleConflict) { setBundleTitleConflict(false); setError(''); } }} onBlur={() => setBundleTitleText(value => value.trim())}
                            placeholder="e.g. The Mime Science Collection" aria-invalid={bundleTitleConflict || undefined}
                            aria-describedby={`bundle-title-help${bundleTitleConflict ? ' listing-error' : ''}`} className={fieldClass} />
                        <p id="bundle-title-help" className="-mt-2 mb-4 text-xs text-gray-600">Leave blank for an automatic title. Up to {MAX_BUNDLE_TITLE_LENGTH} characters.</p>
                    </>}
                    {isBarter && <p className="mb-2 text-xs text-gray-600">Trade items for items and/or Meat. If a market price is available, the listing must be worth at least 40m Meat.</p>}
                    <div className="auction-create-form barter-offer-item-editor">
                    <div className="auction-item-quantity-grid"><div className="auction-item-search-field">
                    <label htmlFor="listing-item-search" className="mb-2 block text-sm font-bold">Item</label>
                    <input id="listing-item-search" type="search" value={itemSearch} onChange={(event) => setItemSearch(event.target.value)} placeholder="Start typing an item name…" aria-describedby={hasItemSearch ? 'listing-search-help' : undefined} className={fieldClass} />
                    </div>
                    <div className="auction-quantity-row">
                    <label htmlFor="quantity" className="text-sm font-bold">Quantity</label>
                    <div className="auction-quantity-stepper">
                        <button type="button" aria-label="Decrease quantity" disabled={quantityValue === null || quantityValue <= 1} onClick={() => stepQuantity(-1)}>−</button>
                        <input id="quantity" type="text" inputMode="decimal" required={!isBundle} autoComplete="off" value={quantity}
                            role="spinbutton" aria-valuemin={1} aria-valuemax={5000000000} aria-valuenow={quantityValue ?? undefined}
                            onChange={(event) => setQuantity(event.target.value)}
                            onBlur={() => setQuantity(value => normalizeAuctionAmount(value))}
                            onKeyDown={(event) => {
                                if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                                    event.preventDefault();
                                    stepQuantity(event.key === 'ArrowUp' ? 1 : -1);
                                }
                            }}
                            className="barter-item-quantity block w-full min-w-0 rounded border border-gray-400 bg-white text-base text-gray-900 h-9 px-3 py-1.5 leading-5" />
                        <button type="button" aria-label="Increase quantity" title="Increase quantity by 1"
                            disabled={quantityValue === 5000000000 || (quantityValue === null && quantity.trim() !== '')}
                            onClick={() => stepQuantity(1)} className={`h-9 min-w-11 shrink-0 rounded border border-gray-400 bg-white px-3 text-gray-900 disabled:opacity-40`}>+</button>
                    </div></div>
                    </div>
                    {(hasItemSearch || selectedItem) && <>
                    <label htmlFor="item" className="mb-2 block text-sm font-bold">Select an Item:</label>
                    <div className="barter-selected-item-row mb-4 grid min-w-0 grid-cols-[minmax(0,1fr)_80px] items-end gap-6">
                    <select id="item" required={!isBundle} value={selectedItem} onChange={(event) => setSelectedItem(event.target.value)} aria-describedby={hasItemSearch ? 'listing-search-help' : undefined} className="block w-full min-w-0 flex-1 border border-gray-400 text-gray-900">
                        <option value="" disabled>Select an item</option>
                        {selectedItem && !searchResults.some(item => String(item.id) === selectedItem)
                            && catalogItems.some(item => String(item.id) === selectedItem && isAuctionableItem(item))
                            && <option value={selectedItem}>{catalogItems.find(item => String(item.id) === selectedItem).name}</option>}
                        {searchResults.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                    {selectedCatalogItem?.image && <img key={selectedCatalogItem.id} src={itemImageUrl(selectedCatalogItem.image)} alt={selectedCatalogItem.name} width="36" height="36" className="mx-auto h-9 w-9 rounded-md bg-white object-contain p-0.5 [image-rendering:pixelated]" />}
                    </div>
                    {selectedCatalogItem && <div className="-mt-2 mb-4"><MarketPrice itemId={selectedCatalogItem.id} /></div>}
                    </>}
                    {hasItemSearch && <p id="listing-search-help" className="-mt-3 mb-3 text-xs text-gray-600">{itemSearch !== deferredSearch ? 'Searching items…' : matchingItems.length > resultLimit ? `Showing the first ${resultLimit} of ${matchingItems.length.toLocaleString('en-US')} matches. Keep typing to narrow the list.` : `${matchingItems.length} matching items.`}</p>}
                    {hasItemSearch && itemSearch === deferredSearch && searchResults.length === 0 && <p role="status" className="mb-4 text-sm text-gray-600">No items match your search.{selectedItem ? ' Your previous selection is still selected.' : ''}</p>}
                    </div>
                    {isBundle && <section aria-label="Build your bundle" className="bundle-builder-panel mb-5 rounded-xl border border-[#EADBD3] bg-[#FFFAF7] p-3 sm:p-4">
                        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                            <div>
                                <h2 className="text-sm font-semibold text-gray-900">Bundle contents</h2>
                                <p className="mt-1 text-xs leading-relaxed text-gray-700">Choose 2–{MAX_BUNDLE_ITEMS} different items. Buyers bid on the complete lot.</p>
                            </div>
                            <span className="bundle-count-badge rounded-full bg-[#FFF0E6] px-2.5 py-1 text-xs font-semibold tabular-nums text-[#593D31]">{bundleEntries.length} / {MAX_BUNDLE_ITEMS}</span>
                        </div>
                        <button type="button" disabled={bundleEntries.length >= MAX_BUNDLE_ITEMS} onClick={() => {
                            const item = catalogItems.find(entry => String(entry.id) === selectedItem && isAuctionableItem(entry));
                            const count = parseAuctionAmount(quantity, 5000000000);
                            if (!item || count === null) { setError('Select an item and enter a valid quantity before adding it.'); return; }
                            if (bundleEntries.some(entry => entry.id === item.id)) { setError('That item is already in your bundle. Adjust its quantity below.'); return; }
                            setBundleEntries(entries => [...entries, { id: item.id, quantity: String(count) }]);
                            setSelectedItem(''); setItemSearch(''); setQuantity('1'); setError('');
                        }} className="bundle-add-button min-h-10 w-full rounded-lg border border-blue-300 bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-900 transition-colors hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-90">{selectedItem ? 'Add selected item' : 'Select an item above to add'}</button>
                        {bundleEntries.length > 0 ? <ul className="mt-3 space-y-2">
                            {bundleEntries.map(entry => {
                                const item = catalogItems.find(candidate => candidate.id === entry.id);
                                return <li key={entry.id} className="bundle-builder-item flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-[#EEE1DA] bg-white px-2.5 py-2">
                                    {item?.image && <img src={itemImageUrl(item.image)} alt="" className="h-8 w-8 shrink-0 object-contain [image-rendering:pixelated]" />}
                                    <span className="min-w-0 flex-1 break-words text-sm font-medium leading-snug text-gray-900">{item?.name || `Item #${entry.id}`}</span>
                                    <button type="button" aria-label={`Use ${item?.name || entry.id} as bundle image`} aria-pressed={bundleImageItemId === entry.id}
                                        onClick={() => setBundleImageItemId(entry.id)} className="bundle-image-choice rounded border border-gray-300 px-1.5 py-1 text-[11px] text-gray-700 hover:bg-blue-50" title="Use this item as the bundle image">{bundleImageItemId === entry.id ? '✓ Selected' : 'Use img'}</button>
                                    <label className="flex shrink-0 items-center gap-1.5 text-xs text-gray-700">
                                        Qty:
                                        <input aria-label={`Quantity of ${item?.name || entry.id}`} inputMode="decimal" value={entry.quantity}
                                        onChange={event => setBundleEntries(entries => entries.map(row => row.id === entry.id ? { ...row, quantity: event.target.value } : row))}
                                        className="bundle-quantity-input w-[4.5rem] rounded-md border border-gray-300 bg-[#FFFCFA] px-2 py-1.5 text-sm tabular-nums text-gray-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200" />
                                    </label>
                                    <span className="flex flex-col">
                                        {[1, -1].map(step => <button key={step} type="button" aria-label={`${step > 0 ? 'Increase' : 'Decrease'} quantity of ${item?.name || entry.id}`} className="rounded px-1.5 text-[10px] leading-4 text-gray-700 hover:bg-blue-50"
                                            onClick={() => setBundleEntries(entries => entries.map(row => {
                                                if (row.id !== entry.id) return row;
                                                const current = parseAuctionAmount(row.quantity, 5000000000);
                                                return current === null ? row : { ...row, quantity: String(Math.max(1, Math.min(5000000000, current + step))) };
                                            }))}>{step > 0 ? '▲' : '▼'}</button>)}
                                    </span>
                                    <button type="button" aria-label={`Remove ${item?.name || entry.id}`} onClick={() => setBundleEntries(entries => entries.filter(row => row.id !== entry.id))}
                                        className="bundle-remove-button min-h-9 rounded-md px-2 text-xs font-medium text-red-800 transition-colors hover:bg-red-50">Remove</button>
                                </li>;
                            })}
                        </ul> : <p className="bundle-empty-state mt-3 rounded-lg border border-dashed border-[#EADBD3] px-3 py-3 text-center text-xs text-gray-700">Your bundle is empty. Search for an item above and add it here.</p>}
                        {bundleEntries.length > 0 && <div className="mt-3" aria-live="polite"><BundleMarketPrice items={bundleEntries.map(entry => ({ id: Number(entry.id), quantity: parseAuctionAmount(String(entry.quantity), 5000000000) ?? 0 }))} /></div>}
                    </section>}
                    <hr className="mb-3 border-0 border-t border-[#ead8ce] dark:border-[#594337]" />
                    {!isBuy && !giveaway && !isBarter && <MrAPaymentOptions enabled={mrAEnabled} rate={mrARate} onChange={changeMrAPayment} />}
                    {isBundle ? <>
                    <label htmlFor="minBidMeat" className="mb-2 block text-sm font-bold">{isBuy ? 'Maximum purchase price per item (Meat):' : 'Minimum Bid (Meat, whole listing):'}</label>
                    <input id="minBidMeat" type="text" inputMode="decimal" required autoComplete="off" value={minBidMeat} onChange={(event) => setMinBidMeat(event.target.value)} onBlur={() => setMinBidMeat(value => normalizeAuctionAmount(value, { meat: true }))} placeholder="e.g. 1000, 10b, 4.53m, 50k" className={fieldClass} />
                    </> : <ListingPriceInputs id="minimum-price" label={isBuy ? 'Maximum purchase price (Meat):' : isBarter ? 'Minimum Bid Market Value (optional):' : 'Minimum Bid (Meat):'} pricing={minimumPricing} required={!isBarter} />}
                    {!isBuy && !giveaway && !isBarter && (showBuyout ? <section id="buyout-price-fields" className="mb-4 border-t border-[#ead8ce] pt-3 dark:border-[#594337]">
                        {isBundle ? <>
                        <div className="mb-2 flex items-center justify-between gap-2"><label htmlFor="instantPurchasePrice" className="text-sm font-bold">Buyout Price (Meat, whole listing, optional):</label>{removeBuyoutControl}</div>
                        <input ref={buyoutInput} id="instantPurchasePrice" type="text" inputMode="decimal" autoComplete="off" value={instantPrice}
                            onChange={(event) => setInstantPrice(event.target.value)}
                            onBlur={() => setInstantPrice(value => normalizeAuctionAmount(value, { meat: true }))}
                            placeholder="e.g. 1000, 10b, 4.53m, 50k" aria-describedby="instant-price-help" className={fieldClass} />
                        </> : <ListingPriceInputs id="buyout-price" label="Buyout Price (Meat, optional):" pricing={buyoutPricing} inputRef={buyoutInput} headingAction={removeBuyoutControl} />}
                        <p id="instant-price-help" className="mb-2 text-xs text-gray-600">The total price you will accept to end bidding early for this entire listing. A bid reaching this price also ends bidding at this amount.</p>
                    </section> : <button type="button" aria-expanded={false} onClick={() => {
                        setShowBuyout(true);
                        requestAnimationFrame(() => buyoutInput.current?.focus());
                    }} className="mb-4 min-h-11 w-full rounded border border-blue-600 bg-white px-4 py-3 font-semibold text-blue-700 transition-colors hover:border-blue-700 hover:bg-blue-100 hover:text-blue-800"><span className="inline-flex items-center gap-2"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d="M20 3H11L2 12l10 10 9-9V4a1 1 0 0 0-1-1Z" /><circle cx="16.5" cy="7.5" r="1" /></svg>Set Buyout Price (optional)</span></button>)}
                    {isBuy && <><label htmlFor="deliveryMode" className="mb-2 block text-sm font-bold">Item delivery:</label>
                        <select id="deliveryMode" value={deliveryMode} onChange={event => setDeliveryMode(event.target.value)} className={fieldClass}><option value="immediate">Immediate Delivery — as acquired</option><option value="finished">Delivery When Finished — when the order ends</option></select>
                        <div className="mb-4 space-y-3 text-xs text-gray-600">
                            <p className="text-[11px] text-gray-500 dark:text-gray-400">You must deposit the total purchase price plus a commission reserve before your auction begins. Fees apply only to completed purchases.</p>
                            <p className="text-[11px]"><strong>You may cancel the unfilled portion of your order at any time without penalty.</strong> Unspent Meat, including unused commission reserves, is refunded when your auction ends or is canceled.</p>
                            <details>
                                <summary className="w-fit cursor-pointer font-medium">A Note for Hardcore/Ronin Players</summary>
                                <p className="mt-2 text-[11px]">Gift packaging for Hardcore/Ronin players is covered by kHub. Immediate deliveries are combined until at least 1,000 items below 50 Meat each, 100 items at 50–999 Meat, or 10 items at 1,000–49,999 Meat have accumulated. Items priced at 50,000 Meat or more are sent immediately. Each delivery includes all accumulated items, and any remainder is delivered when your order ends.</p>
                            </details>
                        </div></>}
                    <label htmlFor="auctionTime" className="mb-2 block text-sm font-bold">Duration:</label>
                    <div className="mb-4 flex min-w-0 gap-2">
                        <select ref={durationInput} title="Scroll to adjust the duration, or click to choose." id="auctionTime" value={auctionTime} disabled={customDuration} onChange={(event) => setAuctionTime(event.target.value)} className="block min-h-11 w-full min-w-0 flex-1 rounded border border-gray-400 bg-white p-3 text-base text-gray-900 disabled:bg-gray-100 disabled:text-gray-500">
                            {giveaway && <option value="1">1 Hour</option>}<option value="6">6 Hours</option><option value="12">12 Hours</option>
                            <option value="24">1 Day</option><option value="72">3 Days</option>
                            <option value="168">7 Days</option><option value="336">14 Days</option>
                            <option value="720">1 Month</option>
                        </select>
                        {!isBuy && <button type="button" aria-pressed={customDuration} aria-expanded={customDuration} aria-controls="custom-auction-end-fields" onClick={() => {
                            if (!customDuration) {
                                if (!customEndTime) setCustomEndTime(localDateTimeInput(auctionNow() + Number(auctionTime) * 3600000));
                                requestAnimationFrame(() => endingTimeInput.current?.focus());
                            }
                            setCustomDuration(value => !value);
                            setError('');
                        }} className="auction-custom-duration shrink-0">Custom</button>}
                    </div>
                    {customDuration && <section id="custom-auction-end-fields" className="mb-4 min-w-0">
                        <label htmlFor="customEndTime" className="mb-2 block text-sm font-bold">Ending date and time:</label>
                        <input ref={endingTimeInput} id="customEndTime" type="datetime-local" required step="60" value={customEndTime}
                            min={localDateTimeInput(auctionNow() + 60000)} max={localDateTimeInput(auctionNow() + MAX_AUCTION_DURATION_MS)}
                            onChange={event => setCustomEndTime(event.target.value)} aria-describedby="custom-ending-help"
                            className="block min-h-11 w-full min-w-0 max-w-full rounded border border-gray-400 bg-white p-3 text-base text-gray-900" />
                        <p id="custom-ending-help" className="mt-2 text-xs text-gray-500">Your timezone: {Intl.DateTimeFormat().resolvedOptions().timeZone}. Choose a time within 30 days.{escrowMode && ' Deposit your items before the chosen ending time.'}</p>
                    </section>}
                    {escrowMode && !isBuy && !giveaway && <div className="auction-relist-panel mb-5 border border-stone-200 bg-[#fffaf6] text-sm">
                        <label className="auction-relist-toggle flex cursor-pointer items-center gap-2 text-gray-700">
                            <input type="checkbox" checked={autoRelist} onChange={event => setAutoRelist(event.target.checked)} aria-controls="auto-relist-options" aria-expanded={autoRelist} className="auction-relist-checkbox" />
                            Automatically relist if unsold
                        </label>
                        {autoRelist && <div id="auto-relist-options" className="ml-0 mt-3 flex flex-wrap items-end gap-x-2 gap-y-3 sm:ml-6">
                            <div className="flex flex-col gap-1"><label htmlFor="relist-count" className="text-xs text-stone-500">Relist up to</label>
                            <select id="relist-count" value={relistCount} onChange={event => setRelistCount(event.target.value)} className="min-h-10 rounded-full border border-stone-200 bg-transparent px-4 py-2 text-sm text-stone-800 focus:ring-2 focus:ring-stone-300">
                                {[1, 2, 3].map(count => <option key={count} value={count}>{count} times</option>)}
                            </select>
                            </div>
                            <div className="flex flex-col gap-1"><label htmlFor="relist-pricing" className="text-xs text-stone-500">Starting price</label>
                            <select id="relist-pricing" aria-label="Relisting price" value={relistPricing} onChange={event => setRelistPricing(event.target.value)} className="min-h-10 rounded-full border border-stone-200 bg-transparent px-4 py-2 text-sm text-stone-800 focus:ring-2 focus:ring-stone-300">
                                <option value="same">Keep the same</option><option value="reduce">Reduce</option>
                            </select>
                            </div>
                            {relistPricing === 'reduce' && <div className="flex flex-col gap-1 text-stone-500"><label htmlFor="relist-reduction" className="text-xs">By</label><div className="flex min-h-10 items-center gap-1.5">
                                <input id="relist-reduction" aria-label="Price reduction percentage" type="number" min="1" max="99" step="1" required value={relistReduction} onChange={event => { const value = event.target.value; if (value === '' || /^(?:[1-9]|[1-9][0-9])$/.test(value)) setRelistReduction(value); }} onKeyDown={event => { if (['e', 'E', '+', '-', '.'].includes(event.key)) event.preventDefault(); }} onBlur={() => { if (!relistReduction) setRelistReduction('1'); }} className="w-20 rounded-full border border-stone-200 bg-transparent px-3 py-1.5 text-sm text-stone-800 focus:ring-2 focus:ring-stone-300" /><span>%</span><span aria-live="polite" className="ml-1 whitespace-nowrap text-xs">{nextRelistMinimum != null && `(${formatCompactMeat(nextRelistMinimum)} Meat)`}</span>
                            </div></div>}
                            <p className="w-full text-xs leading-relaxed text-stone-500">{relistPricing === 'reduce' ? `Reduce the minimum bid by ${relistReduction || 1}% each time the auction is relisted.` : 'Keep the same starting price each time the auction is relisted.'}</p>
                        </div>}
                    </div>}
                    {currentUser?.isAdmin && canViewRaffles(currentUser) && !giveaway && auctionKind === 'sell' && escrowMode && <div className="mb-4"><div className="grid grid-cols-2 gap-2"><button type="button" aria-pressed={false} onClick={selectRaffle} className="raffle-mode-button raffle-mode-purple min-h-11 w-full rounded border border-violet-700 bg-violet-700 px-4 font-bold text-white transition-[background-color,box-shadow] duration-150 hover:bg-violet-600 hover:shadow-[0_0_14px_rgba(139,92,246,0.45)] motion-reduce:transition-none">Raffle</button><button type="button" aria-pressed={giveaway} onClick={selectGiveaway} className="raffle-mode-button raffle-mode-red min-h-11 w-full rounded border border-red-700 bg-red-700 px-4 font-bold text-white transition-[background-color,box-shadow] duration-150 hover:bg-red-600 hover:shadow-[0_0_14px_rgba(239,68,68,0.4)] motion-reduce:transition-none">Giveaway</button></div></div>}
                    <label htmlFor="host-message" className="mb-2 block text-sm font-bold">Host message (optional)</label>
                    <textarea id="host-message" rows={2} maxLength={250} value={hostMessage} onChange={event => setHostMessage(event.target.value)} aria-describedby="host-message-help" className={fieldClass} placeholder="Anything you would like bidders to know?" />
                    <p id="host-message-help" className="-mt-2 mb-4 text-xs text-gray-500">Public plain-text message · {hostMessage.length}/250 characters. Leave blank to hide.</p>
                    <button type="submit" className={`auction-preview-button ${giveaway ? 'special-preview-button giveaway-preview-button' : ''} min-h-11 w-full rounded bg-blue-600 px-4 py-3 font-bold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50`}>{giveaway ? 'Preview Giveaway' : isBarter ? 'Preview Barter' : 'Preview Auction'}</button>
                </form>}
            </div>
            </div>
        </main>
    );
}
